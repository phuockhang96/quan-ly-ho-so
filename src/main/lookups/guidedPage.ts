import type { LookupSubjectInput } from '@shared/types'

export function gdtField(key: string): string {
  // GDT provides a separate CMND/CCCD field. Personal identification numbers
  // (9 or 12 digits) belong there; conventional tax numbers use the MST field.
  return /^(?:\d{9}|\d{12})$/.test(key.trim()) ? 'input[name="cmt"]' : 'input[name="mst"], #mst'
}
export function guidedFields(input: LookupSubjectInput): string[][] {
  const key = input.subjectKey.trim()
  return input.module === 'gdt'
    ? [[gdtField(key), key]]
    : [['#txtHoTen', input.subjectName ?? ''], ['#txtNgaySinh', input.birthDate ?? ''], ['#txtMaThe', key]]
}

/** Observe only the user's normal submit event, never the CAPTCHA value/token. */
export function guidedSubmitObserver(module: 'gdt' | 'bhyt'): string {
  const selector = module === 'gdt' ? 'form[name="myform"] input.subBtn' : '#btnTraCuu'
  return `
    window.__wellcomSubmitted = false;
    const submitButton = document.querySelector(${JSON.stringify(selector)});
    if (submitButton) submitButton.addEventListener('click', event => {
      if (event.isTrusted) window.__wellcomSubmitted = true;
    }, true);
    const form = submitButton?.closest('form');
    if (form) form.addEventListener('submit', event => {
      if (event.isTrusted) window.__wellcomSubmitted = true;
    }, true);
  `
}

export function guidedPageScript(input: LookupSubjectInput): string {
  return `const input = ${JSON.stringify(input)}; const field = ${JSON.stringify(gdtField(input.subjectKey))};` + String.raw`
    const norm = value => String(value || '').trim().replace(/\s+/g, ' ').toLocaleLowerCase('vi');
    const digits = value => String(value || '').replace(/\D/g, '');
    const visible = el => Boolean(el && el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden');
    const submit = Boolean(window.__wellcomSubmitted);
    const waiting = message => ({state:'waiting', message, submitted:submit});
    const review = (message, reason) => ({state:'review', message, reason});
    const ready = draft => ({state:'ready', draft});
    const body = document.body?.innerText || '';
    const title = document.title || '';
    const rate = /too many requests|quá nhiều yêu cầu|hệ thống đang bận|quá tải|vui lòng thử lại sau/i;
    const block = /access denied|truy cập bị từ chối|verify (?:that )?you are human|just a moment|xác minh bạn là người/i;
    const captchaError = /(?:mã xác nhận|mã bảo mật|captcha)[^\n.!?]{0,65}(?:không đúng|không hợp lệ|bị sai|hết hạn|chưa đúng|không chính xác|sai)/i;
    const noData = /không (?:tìm thấy|có) (?:người nộp thuế|kết quả|thông tin|dữ liệu|thẻ|mã số)/i;
    if (block.test(title + ' ' + body.slice(0, 1200))) return review('Website đang yêu cầu xác minh hoặc chặn truy cập.', 'verification');
    if (rate.test(body)) return review('Hệ thống đang bận hoặc giới hạn truy cập. Sẽ tự thử lại sau.', 'rate_limit');
    if (captchaError.test(body)) {
      window.__wellcomSubmitted = false;
      return review('Mã xác nhận không hợp lệ hoặc đã hết hạn. Hãy nhập mã mới rồi tra cứu.', 'verification');
    }
    if (input.module === 'gdt') {
      const entered = document.querySelector(field)?.value.trim();
      if (entered !== input.subjectKey.trim()) return waiting('Chờ đúng mã trên biểu mẫu GDT…');
      const rows = Array.from(document.querySelectorAll('table.ta_border tr'))
        .filter(visible)
        .map(row=>Array.from(row.querySelectorAll('td'),td=>td.innerText.trim()));
      const matches=rows.filter(cells=>cells.length>=3 && /^[0-9][0-9-]{8,20}$/.test(cells[1]));
      if(matches.length===1) {
        const [,resultPrimary,resultSecondary,agency,status]=matches[0];
        return ready({resultPrimary,resultSecondary,extraInfo:[agency,status].filter(Boolean).join(' | ')});
      }
      if(matches.length>1)return review('GDT trả nhiều kết quả; cần kiểm tra hồ sơ chính xác.', 'ambiguous');
      if(rows.some(cells=>noData.test(cells.join(' ')))) return ready({resultPrimary:'KHÔNG CÓ KẾT QUẢ'});
      return waiting(submit?'Đang chờ kết quả GDT…':'Chờ nhập mã xác nhận và bấm Tra cứu trên trang GDT.');
    }
    if (document.querySelector('#txtMaThe')?.value.trim() !== input.subjectKey.trim() ||
        norm(document.querySelector('#txtHoTen')?.value) !== norm(input.subjectName) ||
        digits(document.querySelector('#txtNgaySinh')?.value) !== digits(input.birthDate)) {
      return waiting('Chờ đúng mã thẻ, họ tên và ngày sinh BHYT…');
    }
    const el=document.querySelector('.ketqua-tracuu');
    const text=visible(el)?el.innerText.trim():'';
    if(text && rate.test(text))return review('BHYT đang bận. Sẽ tự thử lại sau.', 'rate_limit');
    if(text && noData.test(text))return ready({resultPrimary:text});
    if(text && !/đang tra cứu|mã xác nhận|captcha/i.test(text) &&
       /giá trị sử dụng|có giá trị|hạn thẻ|hết hạn|thời hạn|thời điểm đủ|nơi đăng ký|mã thẻ/i.test(text) &&
       (/\d{1,2}[\/-]\d{1,2}[\/-]\d{4}/.test(text) || /hết hạn|không có giá trị/i.test(text))) return ready({resultPrimary:text});
    return waiting(submit?'Đang chờ kết quả BHYT…':'Chờ xác minh và bấm Tra cứu trên trang BHYT.');
  `
}
