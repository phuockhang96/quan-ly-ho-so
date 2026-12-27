// The search site has two result layouts (list and detail) plus a modal.
// Evaluate only the current search, never tax IDs shown on the landing page.
export const MST_UNPARSED_RESULT_MESSAGE = 'Trang đã tải nhưng chưa có kết quả rõ ràng…'
export function mstPageScript(subjectKey: string): string {
  return `const key = ${JSON.stringify(subjectKey.trim())}; const unparsedMessage = ${JSON.stringify(MST_UNPARSED_RESULT_MESSAGE)};` + String.raw`
    const waiting = (message) => ({ state: 'waiting', message });
    const review = (message, reason) => ({ state: 'review', message, reason });
    const ready = (resultPrimary) => ({ state: 'ready', draft: { resultPrimary } });
    const visible = (el) => Boolean(el && el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden');
    const body = document.body?.innerText || '';
    // innerText may omit cards below a content-visibility viewport while this
    // WebContentsView is hidden. textContent still contains those DOM nodes.
    const fullText = body + '\n' + (document.body?.textContent || '');
    const title = document.title || '';
    const path = location.pathname;
    const query = new URLSearchParams(location.search).get('q')?.trim();
    const isSearch = /^\/search\/?$/i.test(path);
    const entered = document.querySelector('#search')?.value.trim();
    const noResult = /chưa có mã số thuế cá nhân|không (?:tìm thấy|có) (?:kết quả|thông tin|mã số thuế|dữ liệu)(?:\s|[.!:]|$)|no (?:results?|records?) found/i;
    const challenge = /attention required|just a moment|verify (?:that )?you are human|checking your browser|access denied|truy cập bị từ chối|temporarily blocked|tạm thời bị chặn|xác minh bạn là người|vui lòng (?:nhập|xác nhận) (?:mã captcha|mã xác nhận)/i;
    const rateLimit = /too many requests|quá nhiều yêu cầu/i;
    if (rateLimit.test(title + ' ' + body.slice(0, 1200))) {
      return review('Website đang giới hạn truy cập; sẽ chờ trước khi thử lại.', 'rate_limit');
    }
    if (challenge.test(title + ' ' + body.slice(0, 1200))) {
      return review('Website cần xác minh thủ công. Hãy mở trang để xác minh; hàng đợi sẽ tự tiếp tục.', 'verification');
    }
    if (document.readyState === 'loading') return waiting('Đang tải trang tra cứu…');
    if (isSearch && query !== key) return waiting('Đang chờ đúng hồ sơ tra cứu…');
    const modal = document.querySelector('#modal-inform.in, #modal-inform.show');
    if (visible(modal) && (isSearch || entered === key)) {
      const message = modal.querySelector('.modal-body')?.innerText || '';
      if (noResult.test(message)) return ready('KHÔNG CÓ KẾT QUẢ');
      if (challenge.test(message)) return review('Website cần xác minh thủ công.', 'verification');
      if (rateLimit.test(message)) return review('Website đang giới hạn truy cập.', 'rate_limit');
      return review('Trang Mã số thuế có thông báo cần kiểm tra.', 'ambiguous');
    }
    // Detail URLs may have a branch suffix. Never use a bare URL on a blank page.
    const detailId = path.match(/^\/(\d{9,14}(?:-\d{3})?)(?:-|\/|$)/)?.[1];
    if (detailId && /masothue|mã số thuế/i.test(title) && fullText.includes(detailId)) {
      return ready(detailId);
    }
    if (!isSearch) return waiting('Đang chờ trang kết quả Mã số thuế…');

    const fieldIds = Array.from(document.querySelectorAll(
      'td[itemprop="taxID"], [itemprop="taxID"], .tax-listing .tax-code, .tax-list .tax-code'
    )).map(el => {
      const text = (el.querySelector('span.copy')?.textContent || el.querySelector('a')?.textContent || el.textContent || '').trim();
      return text.match(/^(?:Mã số thuế\s*:\s*)?(\d{9,14}(?:-\d{3})?)$/i)?.[1];
    }).filter(Boolean);
    // Search also renders result cards without itemprop/taxID fields. Their
    // visible "Mã số thuế: <number>" labels are part of the current query only.
    const labelledIds = Array.from(fullText.matchAll(/Mã số thuế(?: cá nhân)?\s*[:：#]\s*(\d{9,14}(?:-\d{3})?)(?!\d)/gi), match => match[1]);
    const ids = [...new Set([...fieldIds, ...labelledIds])];
    if (ids.length > 1) return review('Trang trả nhiều mã số thuế (' + ids.slice(0, 5).join(', ') + '). Hãy kiểm tra và chọn đúng khách hàng.', 'ambiguous');
    if (ids.length === 1) return ready(ids[0]);
    if (noResult.test(body)) return ready('KHÔNG CÓ KẾT QUẢ');
    return waiting(fullText.trim() ? unparsedMessage : 'Trang tra cứu chưa trả nội dung…');
  `
}
