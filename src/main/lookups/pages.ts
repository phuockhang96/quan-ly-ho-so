import { setTimeout as delay } from 'node:timers/promises'
import type { LookupDraft, LookupSubjectInput } from '@shared/types'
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
    return elements.length
  `)
  if (!filled) throw new Error('Chưa thấy biểu mẫu. Kiểm tra trang và thử lại khi trang sẵn sàng.')
  return filled
}

export async function readLookup(
  contents: Electron.WebContents,
  input: LookupSubjectInput
): Promise<LookupDraft> {
  if (contents.isLoadingMainFrame()) throw new Error('Trang đang tải. Hãy chờ kết quả hiện ra.')
  const key = JSON.stringify(input.subjectKey.trim())
  let result: LookupDraft | null
  if (input.module === 'gdt') {
    result = await onPage(contents, 'gdt', `
      const value = document.querySelector('input[name="mst"], #mst')?.value.trim()
      if (value && value !== ${key}) return null
      const rows = Array.from(document.querySelectorAll('table.ta_border tr'))
        .filter(row => row.getClientRects().length)
        .map(row => Array.from(row.querySelectorAll('td'), td => td.innerText.trim()))
      const matches = rows.filter(cells => cells.length >= 3 && /^[0-9][0-9-]+$/.test(cells[1]))
      if (matches.length === 1) {
        const [, resultPrimary, resultSecondary, agency, status] = matches[0]
        return { resultPrimary, resultSecondary, extraInfo: [agency, status].filter(Boolean).join(' | ') }
      }
      if (rows.some(cells => cells.join(' ').toLowerCase().includes('không tìm thấy người nộp thuế'))) {
        return { resultPrimary: 'KHONG TIM THAY TREN GDT' }
      }
      return null
    `)
  } else if (input.module === 'bhyt') {
    result = await onPage(contents, 'bhyt', `
      if (document.querySelector('#txtMaThe')?.value.trim() !== ${key}) return null
      const el = document.querySelector('.ketqua-tracuu')
      const text = el?.getClientRects().length ? el.innerText.trim() : ''
      if (!text || /đang tra cứu|hệ thống đang bận|captcha|mã xác nhận/i.test(text)) return null
      return { resultPrimary: text }
    `)
  } else {
    result = await readMst(contents)
  }
  if (!result) throw new Error('Chưa xác định được một kết quả cho mã này. Kiểm tra lại trang hoặc nhập kết quả bằng tay.')
  return result
}

async function readMst(contents: Electron.WebContents): Promise<LookupDraft | null> {
  const result = await onPage<LookupDraft | 'pause' | null>(contents, 'mst', `
    const modal = document.querySelector('#modal-inform.in, #modal-inform.show')
    if (modal) {
      const message = modal.querySelector('.modal-body')?.innerText || ''
      if (/chưa có mã số thuế cá nhân/i.test(message)) return { resultPrimary: 'KHÔNG CÓ KẾT QUẢ' }
      return 'pause'
    }
    const ids = Array.from(document.querySelectorAll('td[itemprop="taxID"] span.copy'))
      .filter(el => el.getClientRects().length)
      .map(el => el.innerText.trim()).filter(Boolean)
    if (!ids.length) return null
    return ids.length === 1 ? { resultPrimary: ids[0] } : 'pause'
  `)
  if (result === 'pause') throw new Error('Cần kiểm tra thông báo hoặc chọn kết quả trên trang mã số thuế.')
  return result
}

export async function searchMst(
  contents: Electron.WebContents,
  subjectKey: string,
  signal: AbortSignal
): Promise<string> {
  await prepareLookup(contents, { module: 'mst', subjectKey }, signal)
  signal.throwIfAborted()
  const submitted = await onPage<boolean>(contents, 'mst', `
    const button = document.querySelector('button.btn-search-submit')
    if (!button || button.disabled || document.querySelector('td[itemprop="taxID"] span.copy')) return false
    if (document.querySelector('#search')?.value.trim() !== ${JSON.stringify(subjectKey)}) return false
    button.click()
    return true
  `)
  if (!submitted) throw new Error('Không thể gửi yêu cầu tra cứu. Hãy kiểm tra trang mã số thuế.')
  const deadline = Date.now() + 15000
  while (Date.now() < deadline) {
    await delay(400, undefined, { signal })
    if (contents.isLoadingMainFrame()) continue
    const result = await readMst(contents)
    if (result) return result.resultPrimary
  }
  throw new Error('Chưa có kết quả sau 15 giây. Hãy kiểm tra trang trước khi tiếp tục.')
}
