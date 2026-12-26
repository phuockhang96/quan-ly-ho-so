import { setTimeout as delay } from 'node:timers/promises'
import type { LookupDraft, LookupPageResult, LookupSubjectInput } from '@shared/types'
import { WORKSPACE_CONFIGS } from '../workspacePolicy'

function site(module: LookupSubjectInput['module']): string {
  return WORKSPACE_CONFIGS[module === 'mst' ? 'masothue' : module].initialUrl
}

// Check the origin inside the document as well, in case navigation races the IPC call.
async function onPage<T>(
  contents: Electron.WebContents,
  module: LookupSubjectInput['module'],
  script: string
): Promise<T> {
  const origin = new URL(site(module)).origin
  if (contents.isDestroyed() || new URL(contents.getURL()).origin !== origin) {
    throw new Error('Hãy trở về trang tra cứu của dịch vụ đã chọn.')
  }
  return contents.executeJavaScript(`(() => {
    if (location.origin !== ${JSON.stringify(origin)}) throw new Error("Trang tra cứu đã thay đổi.")
    ${script}
  })()`)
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
  const result = await readMst(contents, input.subjectKey)
  return result === 'pause'
      ? { state: 'review', message: 'Trang Mã số thuế cần bạn kiểm tra thông báo hoặc chọn kết quả.' }
      : result ? { state: 'ready', draft: result } : { state: 'waiting', message: 'Đang chờ kết quả Mã số thuế…' }
}
async function readMst(contents: Electron.WebContents, subjectKey: string): Promise<LookupDraft | 'pause' | null> {
  const result = await onPage<LookupDraft | 'pause' | null>(contents, 'mst', `
    if (/attention required|cloudflare|verify you are human/i.test(document.title + ' ' + (document.body?.innerText || '').slice(0, 500))) return 'pause'
    const detailId = location.pathname.match(/^\\/(\\d{9,14})(?:-|\\/|$)/)?.[1]
    if (detailId && /masothue|mã số thuế/i.test(document.title)) return { resultPrimary: detailId }
    const enteredKey = document.querySelector('#search')?.value.trim()
    if (enteredKey && enteredKey !== ${JSON.stringify(subjectKey)}) return null
    const modal = document.querySelector('#modal-inform.in, #modal-inform.show')
    if (modal) {
      const message = modal.querySelector('.modal-body')?.innerText || ''
      if (/chưa có mã số thuế cá nhân/i.test(message)) return { resultPrimary: 'KHÔNG CÓ KẾT QUẢ' }
      return 'pause'
    }
    const ids = Array.from(document.querySelectorAll('td[itemprop="taxID"]'))
      .filter(el => el.getClientRects().length)
      .map(el => (el.querySelector('span.copy')?.innerText || el.innerText).trim()).filter(Boolean)
    if (!ids.length) return null
    return ids.length === 1 ? { resultPrimary: ids[0] } : 'pause'
  `)
  return result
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
    const status = await readLookup(contents, { module: 'mst', subjectKey })
    if (status.state === 'ready') return status.draft.resultPrimary
    if (status.state === 'review') throw new Error(status.message)
  }
  throw new Error('Chưa có kết quả sau 45 giây. Hãy kiểm tra kết nối và trang tra cứu trước khi thử lại.')
}
