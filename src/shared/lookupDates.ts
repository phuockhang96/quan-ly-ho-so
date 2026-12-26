// Legacy rows use day/month/year. Only parse a timestamp when it has an ISO time part.
export function lookupDate(value: string | null, includeTime = false): string {
  if (!value) return ''
  const local = /^(\d{1,2})[./-](\d{1,2})[./-](\d{4})(?:\s|$)/.exec(value)
  if (local) return [local[1].padStart(2, '0'), local[2].padStart(2, '0'), local[3]].join('/')
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:T|\s|$)/.exec(value)
  if (!iso) return value
  if (value.includes('T')) {
    const date = new Date(value)
    if (!Number.isNaN(date.getTime())) {
      if (includeTime) return date.toLocaleString('vi-VN')
      return [String(date.getDate()).padStart(2, '0'), String(date.getMonth() + 1).padStart(2, '0'),
        date.getFullYear()].join('/')
    }
  }
  return [iso[3].padStart(2, '0'), iso[2].padStart(2, '0'), iso[1]].join('/')
}
