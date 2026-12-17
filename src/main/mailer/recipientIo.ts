import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import ExcelJS from 'exceljs'
import {
  DEFAULT_MAILER_COLUMNS,
  type MailerRecipient,
  type SendResult
} from '@shared/mailerTypes'
import { extractPrimitiveCellValue } from '../import/parser'
import { normalizeMailerKey } from './templateEngine'
import { sanitizeCsvCell } from './validators'

const EMAIL_HEADER_ALIASES = new Set([
  'email',
  'mail',
  'e_mail',
  'dia_chi_email',
  'dia_chi_mail',
  'email_nhan',
  'email_nguoi_nhan',
  'email_kh',
  'email_khach_hang'
])

const NAME_HEADER_ALIASES = new Set([
  'ten',
  'ho_ten',
  'ho_va_ten',
  'ten_nguoi_nhan',
  'nguoi_nhan',
  'khach_hang',
  'ten_khach_hang',
  'ten_kh',
  'name',
  'full_name',
  'recipient_name'
])

const CONTRACT_HEADER_ALIASES = new Set([
  'so_hop_dong',
  'hop_dong',
  'ma_hop_dong',
  'so_hd',
  'ma_hd',
  'so_cmnd_cccd',
  'cmnd_cccd',
  'so_cccd',
  'so_cmnd',
  'cccd',
  'cmnd',
  'contract',
  'contract_number',
  'contract_no',
  'contract_id'
])

const CCCD_HEADER_ALIASES = new Set(['so_cmnd_cccd', 'cmnd_cccd', 'so_cccd', 'cccd'])

function formatCellAsText(raw: string | number | Date | null): string {
  if (raw === null || raw === undefined) return ''
  if (raw instanceof Date) {
    const d = String(raw.getUTCDate()).padStart(2, '0')
    const m = String(raw.getUTCMonth() + 1).padStart(2, '0')
    const y = raw.getUTCFullYear()
    return `${d}/${m}/${y}`
  }
  const text = typeof raw === 'number' && Number.isInteger(raw) ? String(raw) : String(raw).trim()
  if (text.toLowerCase().startsWith('mailto:')) {
    return text.slice(7).trim()
  }
  return text
}

function parseCsvRows(content: string): string[][] {
  const cleaned = content.replace(/^\uFEFF/, '')
  const rows: string[][] = []
  let currentRow: string[] = []
  let currentCell = ''
  let inQuotes = false

  for (let i = 0; i < cleaned.length; i++) {
    const ch = cleaned[i]
    if (inQuotes) {
      if (ch === '"') {
        if (cleaned[i + 1] === '"') {
          currentCell += '"'
          i++
        } else {
          inQuotes = false
        }
      } else {
        currentCell += ch
      }
    } else if (ch === '"') {
      inQuotes = true
    } else if (ch === ',') {
      currentRow.push(currentCell.trim())
      currentCell = ''
    } else if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && cleaned[i + 1] === '\n') i++
      currentRow.push(currentCell.trim())
      if (currentRow.some((c) => c.length > 0)) {
        rows.push(currentRow)
      }
      currentRow = []
      currentCell = ''
    } else {
      currentCell += ch
    }
  }
  currentRow.push(currentCell.trim())
  if (currentRow.some((c) => c.length > 0)) {
    rows.push(currentRow)
  }
  return rows
}

function buildRecipientsFromTable(rows: string[][]): {
  headers: string[]
  recipients: MailerRecipient[]
} {
  const nonEmpty = rows.filter((r) => r.some((c) => c.trim().length > 0))
  if (nonEmpty.length === 0) {
    return { headers: [], recipients: [] }
  }
  const rawHeaders = nonEmpty[0].map((h) => h.trim())
  const headers = rawHeaders.filter((h) => h.length > 0)
  const recipients: MailerRecipient[] = []

  for (let rIdx = 1; rIdx < nonEmpty.length; rIdx++) {
    const row = nonEmpty[rIdx]
    let email = ''
    let fullName = ''
    let contractNumber = ''
    const columns: Record<string, string> = {}

    for (let c = 0; c < rawHeaders.length; c++) {
      const cleanHeader = rawHeaders[c]
      if (!cleanHeader) continue
      const key = normalizeMailerKey(cleanHeader)
      if (!key) continue

      let val = (row[c] ?? '').trim()
      if (CCCD_HEADER_ALIASES.has(key) && /^\d{10,11}$/.test(val)) {
        val = val.padStart(12, '0')
      }
      if (val.toLowerCase().startsWith('mailto:')) {
        val = val.slice(7).trim()
      }
      columns[cleanHeader] = val

      if (EMAIL_HEADER_ALIASES.has(key) && !email) {
        email = val
      } else if (NAME_HEADER_ALIASES.has(key) && !fullName) {
        fullName = val
      } else if (CONTRACT_HEADER_ALIASES.has(key) && !contractNumber) {
        contractNumber = val
      }
    }

    if (Object.values(columns).some((v) => v.length > 0)) {
      recipients.push({
        id: crypto.randomUUID(),
        email,
        fullName,
        contractNumber,
        columns
      })
    }
  }

  return { headers, recipients }
}

export async function importRecipientsFromFile(filePath: string): Promise<{
  headers: string[]
  recipients: MailerRecipient[]
}> {
  const ext = path.extname(filePath).toLowerCase()
  if (ext === '.csv') {
    const raw = fs.readFileSync(filePath, 'utf8')
    return buildRecipientsFromTable(parseCsvRows(raw))
  }

  const workbook = new ExcelJS.Workbook()
  await workbook.xlsx.readFile(filePath)
  const sheet = workbook.worksheets[0]
  if (!sheet) {
    throw new Error('Tệp Excel không có trang tính nào.')
  }

  const tableRows: string[][] = []
  const maxCol = sheet.columnCount
  for (let r = 1; r <= sheet.rowCount; r++) {
    const row = sheet.getRow(r)
    const cells: string[] = []
    for (let c = 1; c <= maxCol; c++) {
      const primitive = extractPrimitiveCellValue(row.getCell(c).value)
      cells.push(formatCellAsText(primitive))
    }
    if (cells.some((v) => v.length > 0)) {
      tableRows.push(cells)
    }
  }
  return buildRecipientsFromTable(tableRows)
}

export async function exportSampleXlsx(outputPath: string): Promise<void> {
  const workbook = new ExcelJS.Workbook()
  const sheet = workbook.addWorksheet('Danh sách mẫu')
  const headerRow = sheet.addRow([...DEFAULT_MAILER_COLUMNS])
  headerRow.font = { bold: true }

  sheet.addRow(['Nguyễn Văn A', 'HD-000123', 'nguyenvana.mau@example.com'])
  sheet.addRow(['Trần Thị B', 'HD-000456', 'tranthib.mau@example.com'])

  sheet.columns.forEach((col) => {
    col.width = 26
  })
  await workbook.xlsx.writeFile(outputPath)
}

export async function exportSendReportXlsx(
  outputPath: string,
  results: readonly SendResult[]
): Promise<void> {
  const workbook = new ExcelJS.Workbook()
  const sheet = workbook.addWorksheet('Báo cáo gửi mail')
  const headers = [
    'STT',
    'Email người nhận',
    'Họ và tên',
    'Số hợp đồng',
    'Tài khoản gửi',
    'Trạng thái',
    'Chi tiết / Lý do lỗi'
  ]
  const headerRow = sheet.addRow(headers)
  headerRow.font = { bold: true }

  results.forEach((res, idx) => {
    sheet.addRow([
      idx + 1,
      sanitizeCsvCell(res.recipientEmail),
      sanitizeCsvCell(res.recipientName),
      sanitizeCsvCell(res.contractNumber),
      sanitizeCsvCell(res.senderEmail),
      res.status,
      sanitizeCsvCell(res.errorMessage)
    ])
  })

  sheet.columns.forEach((col) => {
    col.width = 24
  })
  await workbook.xlsx.writeFile(outputPath)
}

export function exportSendReportCsv(outputPath: string, results: readonly SendResult[]): void {
  const escapeCsv = (val: string | number): string => {
    const str = typeof val === 'number' ? String(val) : sanitizeCsvCell(val)
    if (/[",\r\n]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`
    }
    return str
  }

  const lines = [
    ['STT', 'Email người nhận', 'Họ và tên', 'Số hợp đồng', 'Tài khoản gửi', 'Trạng thái', 'Chi tiết']
      .map(escapeCsv)
      .join(',')
  ]
  results.forEach((res, idx) => {
    lines.push(
      [
        idx + 1,
        res.recipientEmail,
        res.recipientName,
        res.contractNumber,
        res.senderEmail,
        res.status,
        res.errorMessage
      ]
        .map(escapeCsv)
        .join(',')
    )
  })
  fs.writeFileSync(outputPath, `\uFEFF${lines.join('\r\n')}`, 'utf8')
}
