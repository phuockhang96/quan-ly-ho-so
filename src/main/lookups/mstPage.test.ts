import { runInNewContext } from 'node:vm'
import { describe, expect, it } from 'vitest'
import type { LookupPageResult } from '@shared/types'
import { MST_UNPARSED_RESULT_MESSAGE, mstPageScript } from './mstPage'

const key = '000000001'
const searchUrl = 'https://masothue.com/Search/?q=' + key

type Options = { url?: string; title?: string; body?: string; fullText?: string; entered?: string; modal?: string; ids?: string[]; hidden?: string[] }
function inspect(options: Options = {}): LookupPageResult {
  const element = (innerText: string, isVisible = true) => ({
    innerText, textContent: innerText, getClientRects: () => isVisible ? [1] : [], querySelector: () => null
  })
  const modal = options.modal === undefined ? null : {
    ...element(options.modal), querySelector: () => element(options.modal ?? '')
  }
  const document = {
    title: options.title ?? 'Tra cứu chứng minh thư - MaSoThue',
    readyState: 'complete',
    body: { innerText: options.body ?? '', textContent: options.fullText ?? options.body ?? '' },
    querySelector: (selector: string) => selector === '#search' ? { value: options.entered ?? '' } : modal,
    querySelectorAll: () => [...(options.ids ?? []).map(id => element(id)), ...(options.hidden ?? []).map(id => element(id, false))]
  }
  return runInNewContext('(function(){' + mstPageScript(key) + '})()', {
    document, location: new URL(options.url ?? searchUrl), URLSearchParams,
    getComputedStyle: () => ({ visibility: 'visible' })
  }) as LookupPageResult
}

describe('MST result page', () => {
  it('keeps a blank /Search/ result pending rather than recording a false no-result', () => {
    expect(inspect()).toMatchObject({ state: 'waiting' })
    expect(inspect({ body: 'Tra cứu chứng minh thư' }))
      .toMatchObject({ state: 'waiting', message: MST_UNPARSED_RESULT_MESSAGE })
  })
  it('recognizes explicit no-result on the matching search URL or modal', () => {
    expect(inspect({ body: 'Không tìm thấy kết quả tra cứu.' })).toEqual({ state: 'ready', draft: { resultPrimary: 'KHÔNG CÓ KẾT QUẢ' } })
    expect(inspect({ modal: 'Chưa có mã số thuế cá nhân' })).toEqual({ state: 'ready', draft: { resultPrimary: 'KHÔNG CÓ KẾT QUẢ' } })
  })
  it('never records results belonging to a different search', () => {
    expect(inspect({ url: 'https://masothue.com/Search/?q=000000002', ids: ['1234567890'], body: 'Không tìm thấy kết quả' })).toMatchObject({ state: 'waiting' })
  })
  it('ignores unrelated listing IDs on the landing page', () => {
    expect(inspect({ url: 'https://masothue.com/', entered: key, ids: ['1234567890'] })).toMatchObject({ state: 'waiting' })
  })
  it('accepts one valid deduplicated result even while the site panel is hidden', () => {
    expect(inspect({ ids: ['1234567890', 'Mã số thuế: 1234567890', 'invalid'], hidden: ['1234567890'] })).toEqual({ state: 'ready', draft: { resultPrimary: '1234567890' } })
  })
  it('asks for human review when multiple results appear', () => {
    expect(inspect({ ids: ['1234567890', '1234567891'] })).toMatchObject({ state: 'review' })
  })
  it('reads search result cards with text labels and flags multiple candidates', () => {
    expect(inspect({ body: 'CÔNG TY A\n# Mã số thuế: 1201628928\nNguyễn A\n# Mã số thuế cá nhân: 1201602077' }))
      .toMatchObject({ state: 'review', reason: 'ambiguous' })
    expect(inspect({ body: 'Nguyễn A\n# Mã số thuế: 1201602077' }))
      .toEqual({ state: 'ready', draft: { resultPrimary: '1201602077' } })
  })
  it('reads cards below the rendered viewport from DOM text', () => {
    expect(inspect({ body: 'Tra cứu chứng minh thư', fullText: 'Tra cứu chứng minh thư\n# Mã số thuế: 1201602077' }))
      .toEqual({ state: 'ready', draft: { resultPrimary: '1201602077' } })
    expect(inspect({ body: '', fullText: '# Mã số thuế: 1201628928\n# Mã số thuế cá nhân: 1201602077' }))
      .toMatchObject({ state: 'review', reason: 'ambiguous' })
  })
  it('preserves a branch suffix in a verified detail page; ignores blank details', () => {
    const url = 'https://masothue.com/1234567890-001-test'
    expect(inspect({ url, body: 'Mã số thuế: 1234567890-001' })).toEqual({ state: 'ready', draft: { resultPrimary: '1234567890-001' } })
    expect(inspect({ url })).toMatchObject({ state: 'waiting' })
  })
  it('stops on a verification/rate limit even if another result is on the page', () => {
    expect(inspect({ title: 'Just a moment...', ids: ['1234567890'] })).toMatchObject({ state: 'review', reason: 'verification' })
    expect(inspect({ body: 'Too many requests' })).toMatchObject({ state: 'review', reason: 'rate_limit' })
    expect(inspect({ body: 'Access denied' })).toMatchObject({ state: 'review', reason: 'verification' })
    expect(inspect({ modal: 'Vui lòng xác nhận mã captcha' })).toMatchObject({ state: 'review' })
  })
  it('does not confuse mention of a CDN with an active verification', () => {
    expect(inspect({ body: 'Powered by Cloudflare', ids: ['1234567890'] })).toMatchObject({ state: 'ready' })
  })
})
