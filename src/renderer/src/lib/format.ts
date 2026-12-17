const VND_FORMATTER = new Intl.NumberFormat('vi-VN', {
  maximumFractionDigits: 0
})

export function formatMoney(value: number | string | null | undefined): string {
  if (value === null || value === undefined || value === '') return '—'
  const num = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(num)) return String(value)
  return `${VND_FORMATTER.format(num)} ₫`
}

export function formatDateVn(value: string | number | null | undefined): string {
  if (value === null || value === undefined || value === '') return '—'
  const str = String(value).trim()
  const ymd = str.match(/^(\d{4})-(\d{2})-(\d{2})$/)
  if (ymd) {
    return `${ymd[3]}/${ymd[2]}/${ymd[1]}`
  }
  const iso = str.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/)
  if (iso) {
    return `${iso[3]}/${iso[2]}/${iso[1]} ${iso[4]}:${iso[5]}`
  }
  return str
}

export function maskSensitiveValue(value: string | number | null | undefined): string {
  if (value === null || value === undefined || String(value).trim() === '') return '—'
  const str = String(value).trim()
  if (str.length <= 4) return '••••'
  return `${'•'.repeat(Math.min(8, str.length - 3))}${str.slice(-3)}`
}

export function getDefaultBatchLabel(): string {
  const now = new Date()
  const month = String(now.getMonth() + 1).padStart(2, '0')
  return `Tháng ${month}/${now.getFullYear()}`
}
