import { setTimeout as delay } from 'node:timers/promises'
import type { LookupPageResult, LookupSubjectInput } from '@shared/types'
import { WORKSPACE_CONFIGS } from '../workspacePolicy'
import { mstPageScript } from './mstPage'
import { MstLookupError } from './mstQueue'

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
  const fields = input.module === 'gdt'
    ? [['input[name="mst"], #mst', key]]
    : input.module === 'mst'
      ? [['#search', key]]
      : [['#txtHoTen', input.subjectName ?? ''], ['#txtNgaySinh', input.birthDate ?? ''], ['#txtMaThe', key]]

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
  if (input.module === 'mst') {
    const initial = await readLookup(contents, input)
    if (initial.state === 'review') {
      throw new MstLookupError(initial.reason ?? 'ambiguous', initial.message)
    }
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
  const key = JSON.stringify(input.subjectKey.trim())
  if (input.module === 'gdt') {
    return onPage(contents, 'gdt', `
      const value = document.querySelector('input[name="mst"], #mst')?.value.trim()
      if (value !== ${key}) return { state: 'waiting', message: 'Trang đang tải kết quả cho hồ sơ mới.' }
      const rows = Array.from(document.querySelectorAll('table.ta_border tr'))
        .filter(row => row.getClientRects().length)
        .map(row => Array.from(row.querySelectorAll('td'), td => td.innerText.trim()))
      const matches = rows.filter(cells => cells.length >= 3 && /^[0-9][0-9-]+$/.test(cells[1]))
      if (matches.length === 1) {
        const [, resultPrimary, resultSecondary, agency, status] = matches[0]
        return { state: 'ready', draft: { resultPrimary, resultSecondary, extraInfo: [agency, status].filter(Boolean).join(' | ') } }
      }
      if (matches.length > 1) return { state: 'review', message: 'Trang trả nhiều dòng kết quả. Hãy chọn kết quả phù hợp trên trang rồi thử đọc lại.' }
      if (rows.some(cells => cells.join(' ').toLowerCase().includes('không tìm thấy người nộp thuế'))) {
        return { state: 'review', message: 'Trang thuế không tìm thấy hồ sơ này.' }
      }
      const body = document.body?.innerText || ''
      if (/mã xác nhận|ma xac nhan|captcha/i.test(body) && /sai|không đúng|khong dung|chính xác|chinh xac/i.test(body)) {
        return { state: 'review', message: 'Trang báo mã xác nhận chưa đúng. Hãy kiểm tra lại mã trên trang.' }
      }
      return { state: 'waiting', message: 'Đang chờ bạn gửi biểu mẫu trên trang thuế…' }
    `)
  }
  if (input.module === 'bhyt') {
    return onPage(contents, 'bhyt', `
      if (document.querySelector('#txtMaThe')?.value.trim() !== ${key}) return { state: 'waiting', message: 'Đang chờ trang tra cứu BHYT…' }
      const el = document.querySelector('.ketqua-tracuu')
      const text = el?.getClientRects().length ? el.innerText.trim() : ''
      if (!text || /đang tra cứu|hệ thống đang bận|captcha|mã xác nhận/i.test(text)) return { state: 'waiting', message: 'Đang chờ kết quả BHYT…' }
      return { state: 'ready', draft: { resultPrimary: text } }
    `)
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
  }
  throw new MstLookupError('transient', 'Trang chưa trả kết quả sau 45 giây; sẽ tự thử lại.')
}
