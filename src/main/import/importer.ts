import path from 'node:path'
import ExcelJS from 'exceljs'
import type { SqlValue } from 'sql.js'
import { BANK_COLUMNS, matchBankColumn, type BankColumn } from '@shared/columns'
import type {
  HeaderInspectionResult,
  ImportExecutionResult,
  ImportRowError
} from '@shared/types'
import type { AppDatabase } from '../db/database'
import { extractIndexedFields } from '../db/repository'
import { extractPrimitiveCellValue, parseRowWithMapping } from './parser'

function readHeaderRow(sheet: ExcelJS.Worksheet): Array<{ colIndex: number; header: string }> {
  const headerRow = sheet.getRow(1)
  const headers: Array<{ colIndex: number; header: string }> = []
  const maxCol = Math.max(headerRow.cellCount, sheet.columnCount)
  for (let c = 1; c <= maxCol; c++) {
    const raw = extractPrimitiveCellValue(headerRow.getCell(c).value)
    if (raw !== null) {
      const text = String(raw).trim()
      if (text.length > 0) {
        headers.push({ colIndex: c, header: text })
      }
    }
  }
  return headers
}

export async function inspectExcelFile(filePath: string): Promise<HeaderInspectionResult> {
  const workbook = new ExcelJS.Workbook()
  await workbook.xlsx.readFile(filePath)
  const sheet = workbook.worksheets[0]
  if (!sheet) {
    throw new Error('Tệp Excel không có trang tính nào.')
  }

  const rawHeaders = readHeaderRow(sheet)
  const autoMapping: Record<string, BankColumn | null> = {}
  const matchedSet = new Set<BankColumn>()
  const unknownHeaders: string[] = []
  const fileHeaders: string[] = []

  for (const { header } of rawHeaders) {
    fileHeaders.push(header)
    const matched = matchBankColumn(header)
    if (matched && !matchedSet.has(matched)) {
      autoMapping[header] = matched
      matchedSet.add(matched)
    } else {
      autoMapping[header] = null
      unknownHeaders.push(header)
    }
  }

  const missingColumns = BANK_COLUMNS.filter((col) => !matchedSet.has(col))

  return {
    filePath,
    filename: path.basename(filePath),
    sheetName: sheet.name,
    rowCountEstimate: Math.max(0, sheet.actualRowCount - 1),
    fileHeaders,
    autoMapping,
    missingColumns,
    unknownHeaders,
    needsManualMapping: missingColumns.length > 0 || unknownHeaders.length > 0
  }
}

function queryScalar(appDb: AppDatabase, sql: string, params: SqlValue[] = []): SqlValue {
  const stmt = appDb.raw.prepare(sql)
  try {
    stmt.bind(params)
    if (stmt.step()) {
      const row = stmt.get()
      return row[0] ?? null
    }
    return null
  } finally {
    stmt.free()
  }
}

export interface ImportBatchOptions {
  filePath: string
  label: string
  columnMapping?: Record<string, BankColumn | null>
  /** Test hook to simulate failure inside transaction for rollback testing */
  onBeforeCommit?: () => void
}

export async function importExcelBatch(
  appDb: AppDatabase,
  options: ImportBatchOptions
): Promise<ImportExecutionResult> {
  const label = options.label.trim()
  if (!label) {
    throw new Error('Tên đợt nhập (VD: Tháng 01/2027) không được để trống.')
  }

  const workbook = new ExcelJS.Workbook()
  await workbook.xlsx.readFile(options.filePath)
  const sheet = workbook.worksheets[0]
  if (!sheet) {
    throw new Error('Tệp Excel không có trang tính nào.')
  }

  const rawHeaders = readHeaderRow(sheet)
  const indexToColumn = new Map<number, BankColumn>()
  const usedTargets = new Set<BankColumn>()

  for (const { colIndex, header } of rawHeaders) {
    let target: BankColumn | null = null
    if (options.columnMapping && Object.prototype.hasOwnProperty.call(options.columnMapping, header)) {
      target = options.columnMapping[header] ?? null
    } else {
      target = matchBankColumn(header)
    }
    if (target && !usedTargets.has(target)) {
      indexToColumn.set(colIndex, target)
      usedTargets.add(target)
    }
  }

  if (!usedTargets.has('SỐ HĐ')) {
    throw new Error('Chưa ghép cột bắt buộc "SỐ HĐ". Vui lòng kiểm tra màn hình ghép cột.')
  }

  // Pre-parse all rows before starting the SQLite transaction
  interface PreparedRow {
    rowNumber: number
    soHd: string
    bankData: ReturnType<typeof parseRowWithMapping>['bankData']
  }

  const preparedRows: PreparedRow[] = []
  const errors: ImportRowError[] = []
  const seenSoHd = new Set<string>()
  const rowCount = sheet.rowCount

  for (let r = 2; r <= rowCount; r++) {
    const row = sheet.getRow(r)
    const parsed = parseRowWithMapping((colIdx) => row.getCell(colIdx).value, indexToColumn)
    if (parsed.isEmpty) continue

    if (!parsed.soHd) {
      errors.push({
        rowNumber: r,
        reason: parsed.errorReason ?? 'Dữ liệu dòng không hợp lệ'
      })
      continue
    }

    if (seenSoHd.has(parsed.soHd)) {
      errors.push({
        rowNumber: r,
        reason: 'Trùng số hợp đồng trong cùng tệp nhập'
      })
      continue
    }

    seenSoHd.add(parsed.soHd)
    preparedRows.push({
      rowNumber: r,
      soHd: parsed.soHd,
      bankData: parsed.bankData
    })
  }

  // Backup existing DB right before modifying
  appDb.createBackup()

  const filename = path.basename(options.filePath)
  const importedAt = new Date().toISOString()

  return appDb.runTransaction(() => {
    appDb.raw.run(
      'INSERT INTO batches (label, filename, imported_at, row_count) VALUES (?, ?, ?, ?)',
      [label, filename, importedAt, preparedRows.length]
    )
    const batchId = Number(queryScalar(appDb, 'SELECT last_insert_rowid()'))

    let insertedCount = 0
    let updatedCount = 0

    for (const item of preparedRows) {
      const indexed = extractIndexedFields(item.bankData)
      const jsonStr = JSON.stringify(item.bankData)

      const existingCustomerId = queryScalar(
        appDb,
        'SELECT customer_id FROM contracts WHERE so_hd = ?',
        [item.soHd]
      )

      if (existingCustomerId !== null) {
        const custId = Number(existingCustomerId)
        // Update customer's name/dob and backfill CCCD if previously null and not taken
        if (indexed.cccd) {
          const ownerOfCccd = queryScalar(
            appDb,
            'SELECT id FROM customers WHERE cccd = ?',
            [indexed.cccd]
          )
          if (ownerOfCccd === null) {
            appDb.raw.run(
              `UPDATE customers
               SET cccd = COALESCE(cccd, ?),
                   name = CASE WHEN ? <> '' THEN ? ELSE name END,
                   dob = COALESCE(?, dob)
               WHERE id = ?`,
              [indexed.cccd, indexed.tenKh, indexed.tenKh, indexed.dob, custId]
            )
          } else {
            appDb.raw.run(
              `UPDATE customers
               SET name = CASE WHEN ? <> '' THEN ? ELSE name END,
                   dob = COALESCE(?, dob)
               WHERE id = ?`,
              [indexed.tenKh, indexed.tenKh, indexed.dob, custId]
            )
          }
        } else {
          appDb.raw.run(
            `UPDATE customers
             SET name = CASE WHEN ? <> '' THEN ? ELSE name END,
                 dob = COALESCE(?, dob)
             WHERE id = ?`,
            [indexed.tenKh, indexed.tenKh, indexed.dob, custId]
          )
        }

        appDb.raw.run(
          `UPDATE contracts
           SET bank_data = ?, last_batch_id = ?, status = 'dang_xu_ly',
               ten_kh = ?, cccd = ?, sdt_kh = ?, tong_no = ?, no_goc = ?, dpd = ?,
               khu_vuc = ?, port = ?, ngan_hang = ?, tinh_trang_tac_dong = ?,
               ngay_hen_tt = ?, so_tien_hen = ?
           WHERE so_hd = ?`,
          [
            jsonStr,
            batchId,
            indexed.tenKh,
            indexed.cccd,
            indexed.sdtKh,
            indexed.tongNo,
            indexed.noGoc,
            indexed.dpd,
            indexed.khuVuc,
            indexed.port,
            indexed.nganHang,
            indexed.tinhTrangTacDong,
            indexed.ngayHenTt,
            indexed.soTienHen,
            item.soHd
          ]
        )
        updatedCount++
      } else {
        // New contract: group under existing customer if CCCD matches, otherwise create new customer
        let customerId: number | null = null
        if (indexed.cccd) {
          const found = queryScalar(
            appDb,
            'SELECT id FROM customers WHERE cccd = ?',
            [indexed.cccd]
          )
          if (found !== null) {
            customerId = Number(found)
          }
        }

        if (customerId === null) {
          appDb.raw.run('INSERT INTO customers (cccd, name, dob) VALUES (?, ?, ?)', [
            indexed.cccd,
            indexed.tenKh || item.soHd,
            indexed.dob
          ])
          customerId = Number(queryScalar(appDb, 'SELECT last_insert_rowid()'))
        }

        appDb.raw.run(
          `INSERT INTO contracts (
             so_hd, customer_id, bank_data, first_batch_id, last_batch_id, status,
             ten_kh, cccd, sdt_kh, tong_no, no_goc, dpd,
             khu_vuc, port, ngan_hang, tinh_trang_tac_dong, ngay_hen_tt, so_tien_hen
           ) VALUES (?, ?, ?, ?, ?, 'dang_xu_ly', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            item.soHd,
            customerId,
            jsonStr,
            batchId,
            batchId,
            indexed.tenKh,
            indexed.cccd,
            indexed.sdtKh,
            indexed.tongNo,
            indexed.noGoc,
            indexed.dpd,
            indexed.khuVuc,
            indexed.port,
            indexed.nganHang,
            indexed.tinhTrangTacDong,
            indexed.ngayHenTt,
            indexed.soTienHen
          ]
        )
        insertedCount++
      }

      appDb.raw.run(
        'INSERT OR REPLACE INTO contract_snapshots (so_hd, batch_id, bank_data) VALUES (?, ?, ?)',
        [item.soHd, batchId, jsonStr]
      )
    }

    let markedMissingCount = 0
    if (preparedRows.length > 0) {
      const beforeMissing = Number(
        queryScalar(
          appDb,
          `SELECT COUNT(*) FROM contracts
           WHERE last_batch_id <> ? AND status <> 'khong_con_trong_dot_moi'`,
          [batchId]
        ) ?? 0
      )
      appDb.raw.run(
        `UPDATE contracts
         SET status = 'khong_con_trong_dot_moi'
         WHERE last_batch_id <> ? AND status <> 'khong_con_trong_dot_moi'`,
        [batchId]
      )
      markedMissingCount = beforeMissing
    }

    if (options.onBeforeCommit) {
      options.onBeforeCommit()
    }

    return {
      batchId,
      label,
      totalRows: preparedRows.length + errors.length,
      insertedCount,
      updatedCount,
      markedMissingCount,
      errorCount: errors.length,
      errors
    }
  })
}
