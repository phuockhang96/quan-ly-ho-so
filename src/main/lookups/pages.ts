import { setTimeout as delay } from 'node:timers/promises'
import type { LookupDraft, LookupPageResult, LookupSubjectInput } from '@shared/types'
import { WORKSPACE_CONFIGS } from '../workspacePolicy'
import { MST_UNPARSED_RESULT_MESSAGE, mstPageScript } from './mstPage'
import { MstLookupError, type QueueProgress } from './mstQueue'
import { guidedFields, guidedPageScript, guidedSubmitObserver } from './guidedPage'

function site(module: LookupSubjectInput['module']): string {
  return WORKSPACE_CONFIGS[module === 'mst' ? 'mstLookup' : module].initialUrl
}

// Check the origin inside the document as well, in case navigation races the IPC call.
async function onPage<T>(
  contents: Electron.WebContents,
  module: LookupSubjectInput['module'],
  script: string
): Promise<T> {
  const expectedOrigin = new URL(site(module)).origin
  const origin = contents.isDestroyed() ? '' : new URL(contents.getURL()).origin
  if (origin !== expectedOrigin && !(module === 'mst' && origin === 'https://www.masothue.com')) {
    throw new Error('Hãy trở về trang tra cứu của dịch vụ đã chọn.')
  }
  // A stalled page script should not freeze the entire queue.
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([
      contents.executeJavaScript(`(() => {
        if (location.origin !== ${JSON.stringify(origin)}) throw new Error("Trang tra cứu đã thay đổi.")
        ${script}
      })()`) as Promise<T>,
      new Promise<T>((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error('Trang tra cứu không phản hồi; sẽ thử lại.')), 10000)
      })
    ])
  } finally {
    clearTimeout(timer)
  }
}

export async function prepareLookup(
  contents: Electron.WebContents,
  input: LookupSubjectInput,
  signal?: AbortSignal
): Promise<number> {
  const key = input.subjectKey.trim()
  if (!key) throw new Error('Thiếu mã tra cứu.')
  if (input.module === 'bhyt' && (!input.subjectName?.trim() || !input.birthDate?.trim())) {
    throw new MstLookupError('ambiguous', 'BHYT thiếu họ tên hoặc ngày sinh. Cần bổ sung thông tin chính xác.')
  }
  const fields = input.module === 'mst' ? [['#search', key]] : guidedFields(input)

  // Always begin with a fresh document, so previous results cannot belong to the new key.
  signal?.throwIfAborted()
  const stop = (): void => { if (!contents.isDestroyed()) contents.stop() }
  const timer = setTimeout(stop, 30000)
  signal?.addEventListener('abort', stop, { once: true })
  try {
    await contents.loadURL(site(input.module))
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', stop)
  }
  signal?.throwIfAborted()
  const initial = await readLookup(contents, input)
  if (initial.state === 'review') {
    throw new MstLookupError(initial.reason ?? 'ambiguous', initial.message)
  }
  const filled = await onPage<number>(contents, input.module, `
    const fields = ${JSON.stringify(fields)}
    const elements = fields.map(([selector]) => document.querySelector(selector))
    if (elements.some(el => !el)) return 0
    elements.forEach((el, i) => {
      el.value = fields[i][1]
      el.dispatchEvent(new Event('input', { bubbles: true }))
      el.dispatchEvent(new Event('change', { bubbles: true }))
    })
    const first = document.querySelector('#captcha') || elements[0]
    first.scrollIntoView({ block: 'center' })
    first.focus()
    ${input.module !== 'mst' ? guidedSubmitObserver(input.module) : ''}
    if (${JSON.stringify(input.module)} === 'mst') {
      const button = document.querySelector('button.btn-search-submit')
      if (!button || button.disabled) return 0
      button.click()
    }
    return elements.length
  `)
  if (!filled) throw new Error('Chưa thấy biểu mẫu. Kiểm tra trang và thử lại khi trang sẵn sàng.')
  return filled
}

export async function readLookup(
  contents: Electron.WebContents,
  input: LookupSubjectInput
): Promise<LookupPageResult> {
  if (contents.isLoadingMainFrame()) return { state: 'waiting', message: 'Đang tải trang tra cứu…' }
  if (input.module !== 'mst') {
    return onPage<LookupPageResult>(contents, input.module, guidedPageScript(input))
  }
  return onPage<LookupPageResult>(contents, 'mst', mstPageScript(input.subjectKey))
}

export async function searchMst(
  contents: Electron.WebContents,
  subjectKey: string,
  signal: AbortSignal
): Promise<string> {
  await prepareLookup(contents, { module: 'mst', subjectKey }, signal)
  signal.throwIfAborted()
  const deadline = Date.now() + 45000
  let unparsedSince: number | null = null
  while (Date.now() < deadline) {
    await delay(400, undefined, { signal })
    if (contents.isLoadingMainFrame()) continue
    let status: LookupPageResult
    try {
      status = await readLookup(contents, { module: 'mst', subjectKey })
    } catch (cause) {
      // A navigation can replace the document between the loading check and script.
      // Only transient navigation failures may be ignored; security errors still stop.
      if (!contents.isDestroyed() && (contents.isLoadingMainFrame() ||
          (cause instanceof Error && /frame was disposed|execution context was destroyed|navigation was interrupted/i.test(cause.message)))) continue
      throw cause
    }
    signal.throwIfAborted()
    if (status.state === 'ready') return status.draft.resultPrimary
    if (status.state === 'review') throw new MstLookupError(status.reason ?? 'ambiguous', status.message)
    if (status.message === MST_UNPARSED_RESULT_MESSAGE) {
      unparsedSince ??= Date.now()
      if (Date.now() - unparsedSince >= 15000) {
        throw new MstLookupError('ambiguous', 'Trang tìm kiếm đã tải nhưng không xác định được kết quả. Hãy mở trang và kiểm tra hồ sơ này.')
      }
    } else {
      unparsedSince = null
    }
  }
  throw new MstLookupError('transient', 'Trang chưa trả kết quả sau 45 giây; sẽ tự thử lại.')
}


/**
 * GDT/BHYT use an official human verification step. Keep the prepared document
 * alive while the user verifies and submits; automatically collect the result,
 * then the queue prepares the next record. No CAPTCHA values are read or solved.
 */
export async function searchGuidedLookup(
  contents: Electron.WebContents,
  input: LookupSubjectInput & { module: 'gdt' | 'bhyt' },
  signal: AbortSignal,
  progress: QueueProgress
): Promise<LookupDraft> {
  await prepareLookup(contents, input, signal)
  signal.throwIfAborted()
  const label = input.module === 'gdt' ? 'GDT' : 'BHYT'
  let submittedAt: number | null = null
  const onNavigation = (_event: Electron.Event, _url: string, isInPlace: boolean, isMainFrame: boolean): void => {
    if (isMainFrame && !isInPlace) submittedAt ??= Date.now()
  }
  contents.on('did-start-navigation', onNavigation)
  try {
    progress('verification', 'Đã điền hồ sơ ' + label + '. Hãy xác minh và bấm Tra cứu; app sẽ tự lưu và chuyển hồ sơ tiếp.')
    while (!signal.aborted) {
      await delay(750, undefined, { signal })
      if (contents.isLoadingMainFrame()) {
        submittedAt ??= Date.now()
        if (Date.now() - submittedAt >= 60000) throw new MstLookupError('transient', 'Trang tải quá lâu; sẽ tự thử lại.')
        progress('running', 'Đang tải kết quả ' + label + '…')
        continue
      }
      let status: LookupPageResult
      try {
        status = await readLookup(contents, input)
      } catch (cause) {
        if (!contents.isDestroyed() && contents.isLoadingMainFrame()) continue
        throw cause
      }
      signal.throwIfAborted()
      if (status.state === 'ready') return status.draft
      if (status.state === 'review') {
        if (status.reason === 'verification') {
          submittedAt = null
          progress('verification', status.message)
          continue
        }
        throw new MstLookupError(status.reason ?? 'ambiguous', status.message)
      }
      if (status.submitted) {
        submittedAt ??= Date.now()
        progress('running', 'Đang chờ kết quả ' + label + '…')
      }
      if (submittedAt !== null && Date.now() - submittedAt >= 60000) {
        throw new MstLookupError('transient', 'Trang không trả kết quả sau khi gửi biểu mẫu; sẽ tự thử lại.')
      }
    }
    signal.throwIfAborted()
    throw new Error('Đã dừng tra cứu.')
  } finally {
    if (!contents.isDestroyed()) contents.removeListener('did-start-navigation', onNavigation)
  }
}
