import { setTimeout as delay } from 'node:timers/promises'
import type { LookupModule, LookupPageResult, LookupRecord, MstQueueState } from '@shared/types'

type Issue = 'transient' | 'verification' | 'rate_limit' | 'ambiguous'
export class MstLookupError extends Error {
  constructor(readonly reason: Issue, message: string) { super(message) }
}

export type QueueProgress = (phase: 'running' | 'verification', message: string) => void
export interface MstQueueDependencies<T = string> {
  module?: LookupModule
  records: () => LookupRecord[]
  lookup: (key: string, signal: AbortSignal, record: LookupRecord, progress: QueueProgress) => Promise<T>
  inspect: (key: string, record?: LookupRecord) => Promise<LookupPageResult>
  save: (id: number, result: T) => void
  retry: (id: number, reason?: string) => void
  publish: (state: MstQueueState) => void
  now?: () => number
  sleep?: (ms: number, signal: AbortSignal) => Promise<void>
}

export const initialMstQueueState: MstQueueState = {
  active: false, phase: 'idle', message: '', remaining: 0, completed: 0,
  currentKey: null, retryAt: null, revision: 0
}

/** Owns the entire job in the main process, independent of the renderer or selected tab. */
export class MstQueueRunner<T = string> {
  private controller: AbortController | null = null
  private task: Promise<void> | null = null
  private state = { ...initialMstQueueState }
  private manual = new Set<number>()
  private retryAt = new Map<number, number>()
  private attempts = new Map<number, number>()
  private globalBlockedUntil = 0
  private failureStreak = 0
  private now: () => number
  private sleep: (ms: number, signal: AbortSignal) => Promise<void>

  constructor(private readonly deps: MstQueueDependencies<T>) {
    this.now = deps.now ?? Date.now
    this.sleep = deps.sleep ?? ((ms, signal) => delay(ms, undefined, { signal }))
  }

  snapshot(): MstQueueState { return { ...this.state } }
  private update(patch: Partial<MstQueueState>): void {
    this.state = { ...this.state, ...patch, revision: this.state.revision + 1 }
    this.deps.publish(this.snapshot())
  }
  start(): MstQueueState {
    if (this.controller) return this.snapshot()
    const remaining = this.pending().length
    if (!remaining) {
      this.update({ active: false, phase: 'completed', message: 'Danh sách đã hoàn tất.', remaining: 0, completed: 0, currentKey: null, retryAt: null })
      return this.snapshot()
    }
    this.manual.clear()
    this.retryAt.clear()
    this.attempts.clear()
    this.globalBlockedUntil = 0
    this.failureStreak = 0
    const controller = new AbortController()
    this.controller = controller
    this.update({ active: true, phase: 'running', message: 'Đang bắt đầu tra cứu nền…', remaining, completed: 0, currentKey: null, retryAt: null })
    this.task = this.loop(controller.signal).catch(cause => {
      if (!controller.signal.aborted) {
        this.update({ active: false, phase: 'error', message: cause instanceof Error ? cause.message : 'Không thể tiếp tục do lỗi nội bộ.', currentKey: null, retryAt: null })
      }
    }).finally(() => {
      this.controller = null
      this.task = null
      if (controller.signal.aborted) this.update({ active: false, phase: 'stopped', message: 'Đã dừng theo yêu cầu. Kết quả đã lưu được giữ nguyên.', currentKey: null, retryAt: null })
    })
    return this.snapshot()
  }
  stop(): void {
    if (!this.controller) return
    this.update({ phase: 'stopping', message: 'Đang dừng…', retryAt: null })
    this.controller.abort()
  }
  retryManual(): void {
    // Do not override provider verification or rate limits.
    if (this.state.phase !== 'review') return
    this.manual.clear()
    this.attempts.clear()
    this.retryAt.clear()
    this.update({ phase: 'running', message: 'Đang thử lại các hồ sơ cần kiểm tra.' })
  }
  async settled(): Promise<void> { await this.task }

  private pending(): LookupRecord[] {
    return this.deps.records().filter(row => row.module === (this.deps.module ?? 'mst') && row.status !== 'done')
  }
  private async loop(signal: AbortSignal): Promise<void> {
    while (!signal.aborted) {
      const rows = this.pending()
      if (!rows.length) {
        this.update({ active: false, phase: 'completed', remaining: 0, currentKey: null, retryAt: null, message: 'Đã hoàn tất toàn bộ danh sách.' })
        return
      }
      const now = this.now()
      if (this.globalBlockedUntil > now) {
        this.update({ phase: 'retrying', remaining: rows.length, currentKey: null, retryAt: this.globalBlockedUntil, message: 'Website đang lỗi hoặc giới hạn truy cập. Hàng đợi sẽ tự thử lại.' })
        await this.sleep(Math.min(5000, this.globalBlockedUntil - now), signal)
        continue
      }
      // Fresh rows go first; retried rows rotate to the end and cannot starve newer rows.
      const candidates = rows.filter(row => !this.manual.has(row.id))
      const ready = candidates.filter(row => (this.retryAt.get(row.id) ?? 0) <= now)
      const record = ready.find(row => row.status === 'wait') ?? ready[0]
      if (!record) {
        if (!candidates.length) {
          this.update({ phase: 'review', remaining: rows.length, currentKey: null, retryAt: null, message: 'Các hồ sơ còn lại cần kiểm tra. Bấm kính lúp để xem trang rồi lưu kết quả đúng; những hồ sơ đã hoàn tất được giữ nguyên.' })
          await this.sleep(3000, signal)
        } else {
          const next = Math.min(...candidates.map(row => this.retryAt.get(row.id) ?? now))
          this.update({ phase: 'retrying', remaining: rows.length, currentKey: null, retryAt: next, message: 'Đang chờ thời gian thử lại các hồ sơ lỗi. Không cần bấm chạy lại.' })
          await this.sleep(Math.max(250, Math.min(5000, next - now)), signal)
        }
        continue
      }
      this.update({ phase: 'running', message: 'Đang tra cứu ' + record.subjectKey, remaining: rows.length, currentKey: record.subjectKey, retryAt: null })
      let result: T
      try {
        result = await this.deps.lookup(record.subjectKey, signal, record, (phase, message) => {
          if (!signal.aborted && (this.state.phase !== phase || this.state.message !== message)) this.update({ phase, message })
        })
      } catch (cause) {
        if (signal.aborted) return
        // Storage failures are deliberately outside this catch; only lookup failures are retried.
        const stillPending = this.pending().find(row => row.id === record.id)
        if (!stillPending) continue
        const reason = cause instanceof MstLookupError ? cause.reason : 'transient'
        const attempt = (this.attempts.get(record.id) ?? 0) + 1
        this.attempts.set(record.id, attempt)
        const detail = cause instanceof Error ? cause.message : 'Lỗi tra cứu chưa xác định.'
        const needsReview = reason === 'ambiguous' || (reason === 'transient' && attempt >= 3)
        this.deps.retry(record.id, needsReview
          ? 'Cần kiểm tra: ' + (reason === 'transient' ? 'Đã thử 3 lần. ' : '') + detail
          : detail)
        if (reason === 'verification') {
          await this.waitForVerification(record, signal)
          this.retryAt.set(record.id, this.now() + 2000)
        } else if (reason === 'ambiguous') {
          this.manual.add(record.id)
          this.failureStreak = 0
          this.update({ message: 'Hồ sơ ' + record.subjectKey + ' cần kiểm tra; tiếp tục các hồ sơ khác.' })
        } else if (reason === 'transient' && attempt >= 3) {
          this.manual.add(record.id)
          this.update({ message: 'Hồ sơ ' + record.subjectKey + ' lỗi 3 lần. Đã chuyển sang cần kiểm tra; tiếp tục hồ sơ khác.' })
        } else {
          this.failureStreak++
          const period = reason === 'rate_limit' ? Math.min(600000, 60000 * 2 ** Math.min(attempt - 1, 4)) : Math.min(120000, 10000 * 2 ** Math.min(attempt - 1, 4))
          this.retryAt.set(record.id, this.now() + period)
          if (reason === 'rate_limit' || this.failureStreak >= 3) {
            const cooldown = reason === 'rate_limit' ? period : Math.min(60000, 2000 * 2 ** Math.min(this.failureStreak - 2, 5))
            this.globalBlockedUntil = this.now() + cooldown
          }
          this.update({ phase: 'retrying', message: (cause instanceof Error ? cause.message : 'Lỗi tra cứu.') + ' Sẽ tự thử lại.', retryAt: this.globalBlockedUntil > this.now() ? this.globalBlockedUntil : this.retryAt.get(record.id) ?? null })
        }
        await this.sleep(1000, signal)
        continue
      }
      signal.throwIfAborted()
      // Do not overwrite a manual/other completed result or a record deleted while loading.
      if (this.pending().some(row => row.id === record.id && row.subjectKey === record.subjectKey && row.subjectName === record.subjectName && row.birthDate === record.birthDate)) {
        this.deps.save(record.id, result)
        this.update({ completed: this.state.completed + 1, remaining: this.pending().length, message: 'Đã lưu kết quả. Đang tiếp tục…' })
      }
      this.attempts.delete(record.id)
      this.retryAt.delete(record.id)
      this.failureStreak = 0
      await this.sleep(1000, signal)
    }
  }

  private async waitForVerification(record: LookupRecord, signal: AbortSignal): Promise<void> {
    this.update({ phase: 'verification', currentKey: record.subjectKey, retryAt: null, message: 'Website yêu cầu xác minh. Mở trang tra cứu và xác minh trực tiếp; hàng đợi tự tiếp tục khi trang đã sẵn sàng.' })
    let clearChecks = 0
    // Inspect the existing document only. Never automate or bypass the challenge.
    while (!signal.aborted) {
      await this.sleep(3000, signal)
      try {
        const result = await this.deps.inspect(record.subjectKey, record)
        if (result.state === 'review' && result.reason === 'verification') {
          clearChecks = 0
          continue
        }
        if (result.state === 'review' && result.reason === 'rate_limit') {
          this.globalBlockedUntil = this.now() + 60000
          return
        }
        if (result.state === 'waiting' && result.message?.includes('Đang tải')) {
          clearChecks = 0
          continue
        }
        if (++clearChecks >= 2) return
      } catch {
        clearChecks = 0
      }
    }
  }
}
