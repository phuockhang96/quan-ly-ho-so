import type { CellValue } from 'exceljs'
import {
  DATE_COLUMNS,
  MONEY_COLUMNS,
  NUMERIC_COLUMNS,
  PHONE_COLUMNS,
  type BankColumn,
  type BankData
} from '@shared/columns'

export function extractPrimitiveCellValue(value: CellValue): string | number | Date | null {
  if (value === null || value === undefined) return null
  if (typeof value === 'string') {
    const trimmed = value.trim()
    return trimmed.length > 0 ? trimmed : null
  }
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null
  }
  if (typeof value === 'boolean') {
    return value ? 'TRUE' : 'FALSE'
  }
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value
  }
  if (typeof value === 'object') {
    if ('result' in value && value.result !== undefined) {
      return extractPrimitiveCellValue(value.result as CellValue)
    }
    if ('richText' in value && Array.isArray(value.richText)) {
      const joined = value.richText.map((part) => part.text ?? '').join('').trim()
      return joined.length > 0 ? joined : null
    }
    if ('text' in value && typeof value.text === 'string') {
      const trimmed = value.text.trim()
      return trimmed.length > 0 ? trimmed : null
    }
    if ('hyperlink' in value && typeof value.hyperlink === 'string') {
      const trimmed = value.hyperlink.trim()
      return trimmed.length > 0 ? trimmed : null
    }
    if ('error' in value) {
      return null
    }
  }
  return null
}

function formatYmd(year: number, month: number, day: number): string | null {
  if (year < 1900 || year > 2200 || month < 1 || month > 12 || day < 1 || day > 31) {
    return null
  }
  const d = new Date(Date.UTC(year, month - 1, day))
  if (
    d.getUTCFullYear() !== year ||
    d.getUTCMonth() !== month - 1 ||
    d.getUTCDate() !== day
  ) {
    return null
  }
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

export function excelSerialToYmd(serial: number): string | null {
  if (!Number.isFinite(serial) || serial < 1 || serial > 100000) return null
  // Excel epoch 1899-12-30 accounts for the 1900 leap-year bug
  const utcMs = Date.UTC(1899, 11, 30) + Math.floor(serial) * 86400000
  const date = new Date(utcMs)
  if (Number.isNaN(date.getTime())) return null
  return formatYmd(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate())
}

export function parseDateValue(raw: string | number | Date | null): string | null {
  if (raw === null) return null
  if (raw instanceof Date) {
    return formatYmd(raw.getUTCFullYear(), raw.getUTCMonth() + 1, raw.getUTCDate())
  }
  if (typeof raw === 'number') {
    return excelSerialToYmd(raw)
  }

  const text = raw.trim()
  if (!text) return null

  // Pure numeric string representing Excel serial
  if (/^\d{4,5}(\.\d+)?$/.test(text)) {
    const asSerial = excelSerialToYmd(Number(text))
    if (asSerial) return asSerial
  }

  // ISO yyyy-mm-dd or yyyy/mm/dd (optionally with time)
  const isoMatch = text.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[T\s].*)?$/)
  if (isoMatch) {
    const formatted = formatYmd(Number(isoMatch[1]), Number(isoMatch[2]), Number(isoMatch[3]))
    if (formatted) return formatted
  }

  // Vietnamese dd/mm/yyyy or dd-mm-yyyy or dd.mm.yyyy (optionally with time)
  const dmyMatch = text.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})(?:\s.*)?$/)
  if (dmyMatch) {
    const day = Number(dmyMatch[1])
    const month = Number(dmyMatch[2])
    let year = Number(dmyMatch[3])
    if (year < 100) {
      year += year >= 30 ? 1900 : 2000
    }
    const formatted = formatYmd(year, month, day)
    if (formatted) return formatted
  }

  return text
}

export function parseMoneyValue(raw: string | number | Date | null): number | null {
  if (raw === null || raw instanceof Date) return null
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? Math.round(raw * 100) / 100 : null
  }
  const cleaned = raw
    .replace(/đ|vnd|₫/gi, '')
    .replace(/\s+/g, '')
    .trim()
  if (!cleaned || cleaned === '-') return null

  let normalized = cleaned
  // VN thousands separator with dots: 12.500.000 or 12.500.000,50
  if (/^-?\d{1,3}(\.\d{3})+(,\d+)?$/.test(cleaned)) {
    normalized = cleaned.replace(/\./g, '').replace(',', '.')
  } else if (/^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(cleaned)) {
    // US thousands separator with commas: 12,500,000 or 12,500,000.50
    normalized = cleaned.replace(/,/g, '')
  } else if (/^-?\d+,\d{1,2}$/.test(cleaned)) {
    normalized = cleaned.replace(',', '.')
  } else {
    normalized = cleaned.replace(/,/g, '')
  }

  const parsed = Number(normalized)
  return Number.isFinite(parsed) ? Math.round(parsed * 100) / 100 : null
}

export function parseNumericValue(raw: string | number | Date | null): number | null {
  const num = parseMoneyValue(raw)
  return num !== null ? Math.round(num) : null
}

export function normalizePhoneValue(raw: string | number | Date | null): string | null {
  if (raw === null || raw instanceof Date) return null
  const text = typeof raw === 'number' ? String(Math.trunc(raw)) : raw.trim()
  if (!text) return null

  const stripped = text.replace(/[\s.\-()]/g, '')
  // Standard Vietnamese phone formats
  if (/^\+?84\d{9,10}$/.test(stripped)) {
    return '0' + stripped.replace(/^\+?84/, '')
  }
  if (/^0\d{9,10}$/.test(stripped)) {
    return stripped
  }
  // Excel commonly drops leading zero on 9-digit mobile numbers
  if (/^[35789]\d{8}$/.test(stripped)) {
    return '0' + stripped
  }
  return text
}

export function normalizeTextValue(raw: string | number | Date | null): string | null {
  if (raw === null) return null
  if (raw instanceof Date) {
    return parseDateValue(raw)
  }
  if (typeof raw === 'number') {
    return Number.isInteger(raw) ? String(raw) : String(raw)
  }
  const trimmed = raw.trim()
  return trimmed.length > 0 ? trimmed : null
}

export function parseColumnValue(
  column: BankColumn,
  raw: string | number | Date | null
): string | number | null {
  if (raw === null) return null
  if (DATE_COLUMNS.has(column)) {
    return parseDateValue(raw)
  }
  if (MONEY_COLUMNS.has(column)) {
    return parseMoneyValue(raw)
  }
  if (NUMERIC_COLUMNS.has(column)) {
    return parseNumericValue(raw)
  }
  if (PHONE_COLUMNS.has(column)) {
    return normalizePhoneValue(raw)
  }
  return normalizeTextValue(raw)
}

export interface ParsedRowResult {
  isEmpty: boolean
  soHd: string | null
  bankData: BankData
  errorReason?: string
}

export function parseRowWithMapping(
  getCell: (colIndex: number) => CellValue,
  indexToColumn: Map<number, BankColumn>
): ParsedRowResult {
  const bankData: BankData = {}
  let hasAnyValue = false

  for (const [colIdx, column] of indexToColumn.entries()) {
    const primitive = extractPrimitiveCellValue(getCell(colIdx))
    if (primitive !== null) {
      hasAnyValue = true
    }
    const parsed = parseColumnValue(column, primitive)
    bankData[column] = parsed
  }

  if (!hasAnyValue) {
    return { isEmpty: true, soHd: null, bankData: {} }
  }

  const rawSoHd = bankData['SỐ HĐ']
  const soHd = rawSoHd !== null && rawSoHd !== undefined ? String(rawSoHd).trim() : ''
  if (!soHd) {
    return {
      isEmpty: false,
      soHd: null,
      bankData,
      errorReason: 'Thiếu số hợp đồng (SỐ HĐ)'
    }
  }

  bankData['SỐ HĐ'] = soHd
  return { isEmpty: false, soHd, bankData }
}
