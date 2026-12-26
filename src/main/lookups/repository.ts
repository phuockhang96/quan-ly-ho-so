import { lookupDate } from '@shared/lookupDates'
import { readLegacyDatabase } from './legacyDatabase'
import fs from 'node:fs'
import path from 'node:path'
import ExcelJS from 'exceljs'
import initSqlJs, { type SqlValue } from 'sql.js'
import type {
  LookupHistoryRecord,
  LookupImportResult,
  LookupModule,
  LookupRecord,
  LookupStats,
  LookupStatus,
  LookupSubjectInput,
  SaveLookupResultInput
} from '@shared/types'
import type { AppDatabase } from '../db/database'
import { resolveSqlWasmPath } from '../db/database'

type DbRow = Record<string, SqlValue>

function asText(value: unknown): string | null {
  if (value === null || value === undefined) return null
  if (typeof value === 'object' && 'text' in value) {
    const text = String((value as { text: unknown }).text ?? '').trim()
    return text || null
  }
  const text = String(value).trim()
  return text || null
}

function normalizeHeader(value: unknown): string {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/gi, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '')
}

function normalizeStatus(value: unknown, hasResult: boolean): LookupStatus {
  const text = normalizeHeader(value)
  if (text === 'wait' || text === 'cho' || text === 'chotracuu') return 'wait'
  if (text.includes('retry') || text.includes('loi') || text.includes('error')) return 'retry'
  if (hasResult || text.includes('done') || text.includes('hoanthanh')) return 'done'
  return 'wait'
}

function queryAll<T extends DbRow>(appDb: AppDatabase, sql: string, params: SqlValue[] = []): T[] {
  const stmt = appDb.raw.prepare(sql)
  try {
    stmt.bind(params)
    const rows: T[] = []
    while (stmt.step()) rows.push(stmt.getAsObject() as T)
    return rows
  } finally {
    stmt.free()
  }
}

function queryOne<T extends DbRow>(appDb: AppDatabase, sql: string, params: SqlValue[] = []): T | null {
  return queryAll<T>(appDb, sql, params)[0] ?? null
}

function mapRecord(row: DbRow): LookupRecord {
  return {
    id: Number(row.id),
    module: String(row.module) as LookupModule,
    subjectKey: String(row.subject_key),
    subjectName: row.module === 'gdt' ? asText(row.result_secondary) ?? asText(row.subject_name) : asText(row.subject_name),
    birthDate: asText(row.birth_date),
    resultPrimary: asText(row.result_primary),
    resultSecondary: asText(row.result_secondary),
    extraInfo: asText(row.extra_info),
    status: String(row.status) as LookupStatus,
    createdAt: String(row.created_at),
    fetchedAt: asText(row.fetched_at)
  }
}

function assertModule(module: unknown): asserts module is LookupModule {
  if (module !== 'gdt' && module !== 'mst' && module !== 'bhyt') {
    throw new Error('Module tra cứu không hợp lệ.')
  }
}

function getRecord(appDb: AppDatabase, id: number): LookupRecord {
  const row = queryOne(appDb, 'SELECT * FROM lookup_records WHERE id = ?', [id])
  if (!row) throw new Error('Không tìm thấy hồ sơ tra cứu.')
  return mapRecord(row)
}

function upsertImported(
  appDb: AppDatabase,
  input: LookupSubjectInput,
  values: {
    resultPrimary?: string | null
    resultSecondary?: string | null
    extraInfo?: string | null
    fetchedAt?: string | null
    status?: LookupStatus
  }
): 'added' | 'updated' {
  const key = input.subjectKey.trim()
  const existing = queryOne<{ id: number }>(
    appDb,
    'SELECT id FROM lookup_records WHERE module = ? AND subject_key = ?',
    [input.module, key]
  )
  const status = values.status ?? normalizeStatus('', Boolean(values.resultPrimary))
  if (existing) {
    appDb.raw.run(
      `UPDATE lookup_records SET
        subject_name = COALESCE(?, subject_name),
        birth_date = COALESCE(?, birth_date),
        result_primary = COALESCE(?, result_primary),
        result_secondary = COALESCE(?, result_secondary),
        extra_info = COALESCE(?, extra_info),
        status = CASE WHEN ? = 'wait' THEN status ELSE ? END,
        fetched_at = COALESCE(?, fetched_at)
       WHERE id = ?`,
      [
        input.subjectName ?? null,
        input.birthDate ?? null,
        values.resultPrimary ?? null,
        values.resultSecondary ?? null,
        values.extraInfo ?? null,
        status,
        status,
        values.fetchedAt ?? null,
        Number(existing.id)
      ]
    )
    return 'updated'
  }
  appDb.raw.run(
    `INSERT INTO lookup_records
      (module, subject_key, subject_name, birth_date, result_primary, result_secondary,
       extra_info, status, created_at, fetched_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      input.module,
      key,
      input.subjectName ?? null,
      input.birthDate ?? null,
      values.resultPrimary ?? null,
      values.resultSecondary ?? null,
      values.extraInfo ?? null,
      status,
      new Date().toISOString(),
      values.fetchedAt ?? null
    ]
  )
  return 'added'
}

function cellValue(row: ExcelJS.Row, index: number | null): string | null {
  if (!index) return null
  const cell = row.getCell(index)
  const value = cell.type === ExcelJS.ValueType.Formula ? cell.result : cell.value
  if (value instanceof Date) return lookupDate(value.toISOString().slice(0, 10))
  if (typeof value === 'number' && /^0+$/.test(cell.numFmt)) {
    return String(value).padStart(cell.numFmt.length, '0')
  }
  if (value == null || cell.type === ExcelJS.ValueType.Error) return null
  return asText(cell.text || value)
}

function normalizeBirthDate(value: string | null): string | null {
  if (!value) return null
  if (/^\d{5}(?:\.\d+)?$/.test(value)) {
    const date = new Date(Date.UTC(1899, 11, 30) + Number(value) * 86400000)
    return lookupDate(date.toISOString().slice(0, 10))
  }
  return lookupDate(value)
}

function findHeader(headers: string[], choices: readonly string[]): number | null {
  for (const choice of choices) {
    const index = headers.indexOf(normalizeHeader(choice))
    if (index >= 0) return index + 1
  }
  return null
}

function moduleHeaders(module: LookupModule): string[] {
  if (module === 'gdt') return ['MST Đầu Vào', 'Tên Khách Hàng', 'MST Đầu Ra', 'Thông Tin Phụ', 'Trạng Thái', 'Ngày Lấy KQ']
  if (module === 'mst') return ['Mã Khách Hàng', 'Kết Quả', 'Ngày Lấy KQ', 'Trạng Thái']
  return ['Mã thẻ', 'Họ Tên', 'Ngày Sinh', 'Kết Quả', 'Ngày Lấy KQ', 'Trạng Thái']
}

function legacySheetName(module: LookupModule): string {
  return module === 'gdt' ? 'Ket Qua GDT' : 'Sheet1'
}

export class LookupRepository {
  constructor(private readonly appDb: AppDatabase) {}

  public list(module: LookupModule): LookupRecord[] {
    assertModule(module)
    return queryAll(this.appDb, 'SELECT * FROM lookup_records WHERE module = ? ORDER BY id ASC', [module])
      .map(mapRecord)
  }

  public get(id: number): LookupRecord {
    return getRecord(this.appDb, id)
  }

  public stats(module: LookupModule): LookupStats {
    assertModule(module)
    const row = queryOne(this.appDb, `
      SELECT COUNT(*) AS total,
        SUM(CASE WHEN status = 'wait' THEN 1 ELSE 0 END) AS pending,
        SUM(CASE WHEN status = 'retry' THEN 1 ELSE 0 END) AS retry,
        SUM(CASE WHEN status = 'done' THEN 1 ELSE 0 END) AS done
      FROM lookup_records WHERE module = ?`, [module])
    return {
      total: Number(row?.total ?? 0),
      pending: Number(row?.pending ?? 0),
      retry: Number(row?.retry ?? 0),
      done: Number(row?.done ?? 0)
    }
  }

  public add(input: LookupSubjectInput): LookupRecord {
    assertModule(input.module)
    const subjectKey = input.subjectKey.trim()
    if (!subjectKey) throw new Error('Mã tra cứu không được để trống.')
    this.appDb.runTransaction(() => {
      upsertImported(this.appDb, {
        ...input, subjectKey, birthDate: normalizeBirthDate(input.birthDate ?? null)
      }, {})
    })
    const row = queryOne(this.appDb,
      'SELECT * FROM lookup_records WHERE module = ? AND subject_key = ?',
      [input.module, subjectKey])
    if (!row) throw new Error('Không lưu được hồ sơ tra cứu.')
    return mapRecord(row)
  }

  public addNineDigitCccdsFromBatch(batchId: number): {
    candidateCount: number
    addedCount: number
    existingCount: number
  } {
    if (!Number.isSafeInteger(batchId) || batchId <= 0) throw new Error('Đợt nhập hồ sơ không hợp lệ.')
    const rows = queryAll<{ cccd: SqlValue; name: SqlValue }>(this.appDb, `
      SELECT DISTINCT contracts.cccd, COALESCE(NULLIF(contracts.ten_kh, ''), customers.name) AS name
      FROM contracts
      JOIN customers ON customers.id = contracts.customer_id
      WHERE contracts.last_batch_id = ? AND contracts.cccd IS NOT NULL`, [batchId])
    const candidates = new Map<string, string | null>()
    for (const row of rows) {
      const cccd = asText(row.cccd)
      if (!cccd || !/^[0-9]{9}$/.test(cccd)) continue
      const name = asText(row.name)
      if (!candidates.has(cccd) || (!candidates.get(cccd) && name)) candidates.set(cccd, name)
    }
    let addedCount = 0
    this.appDb.runTransaction(() => {
      for (const [cccd, name] of candidates) {
        const outcome = upsertImported(this.appDb, { module: 'mst', subjectKey: cccd, subjectName: name }, {})
        if (outcome === 'added') addedCount++
      }
    })
    return {
      candidateCount: candidates.size,
      addedCount,
      existingCount: candidates.size - addedCount
    }
  }

  public saveResult(input: SaveLookupResultInput): LookupRecord {
    const result = input.resultPrimary.trim()
    if (!result) throw new Error('Hãy nhập kết quả trước khi lưu.')
    const current = getRecord(this.appDb, input.recordId)
    const fetchedAt = new Date().toISOString()
    this.appDb.runTransaction(() => {
      const nextAttempt = Number(queryOne<{ attempt_no: number }>(
        this.appDb,
        'SELECT COALESCE(MAX(attempt_no), 0) + 1 AS attempt_no FROM lookup_history WHERE record_id = ?',
        [input.recordId]
      )?.attempt_no ?? 1)
      this.appDb.raw.run(
        `INSERT INTO lookup_history
          (record_id, attempt_no, result_primary, result_secondary, extra_info, fetched_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [input.recordId, nextAttempt, result, input.resultSecondary ?? null, input.extraInfo ?? null, fetchedAt]
      )
      this.appDb.raw.run(
        `UPDATE lookup_records SET result_primary = ?, result_secondary = ?, extra_info = ?,
          subject_name = CASE WHEN module = 'gdt' THEN ? ELSE subject_name END,
          status = 'done', fetched_at = ? WHERE id = ?`,
        [result, input.resultSecondary ?? null, input.extraInfo ?? null,
          input.resultSecondary ?? null, fetchedAt, input.recordId]
      )
    })
    return getRecord(this.appDb, current.id)
  }

  public retry(recordId: number, reason?: string): LookupRecord {
    getRecord(this.appDb, recordId)
    this.appDb.raw.run(
      "UPDATE lookup_records SET status = 'retry', extra_info = CASE WHEN module = 'mst' THEN ? ELSE extra_info END WHERE id = ?",
      [reason ?? null, recordId]
    )
    this.appDb.save()
    return getRecord(this.appDb, recordId)
  }

  public delete(recordId: number): void {
    this.appDb.raw.run('DELETE FROM lookup_records WHERE id = ?', [recordId])
    this.appDb.save()
  }

  public clear(module: LookupModule): number {
    assertModule(module)
    const total = Number(queryOne<{ total: number }>(
      this.appDb,
      'SELECT COUNT(*) AS total FROM lookup_records WHERE module = ?',
      [module]
    )?.total ?? 0)
    if (!total) return 0
    this.appDb.createBackup()
    this.appDb.runTransaction(() => {
      this.appDb.raw.run(
        'DELETE FROM lookup_history WHERE record_id IN (SELECT id FROM lookup_records WHERE module = ?)',
        [module]
      )
      this.appDb.raw.run('DELETE FROM lookup_records WHERE module = ?', [module])
    })
    return total
  }

  public history(recordId: number): LookupHistoryRecord[] {
    getRecord(this.appDb, recordId)
    return queryAll(this.appDb, `SELECT id, record_id, attempt_no, result_primary,
        result_secondary, extra_info, fetched_at FROM lookup_history
      WHERE record_id = ? ORDER BY attempt_no DESC`, [recordId]).map((row) => ({
      id: Number(row.id),
      recordId: Number(row.record_id),
      attemptNo: Number(row.attempt_no),
      resultPrimary: asText(row.result_primary),
      resultSecondary: asText(row.result_secondary),
      extraInfo: asText(row.extra_info),
      fetchedAt: String(row.fetched_at)
    }))
  }

  public async importXlsx(module: LookupModule, filePath: string): Promise<LookupImportResult> {
    assertModule(module)
    const bytes = await fs.promises.readFile(filePath)
    const headerBytes = bytes.subarray(0, 8).toString('ascii')
    if (headerBytes.startsWith('SCDSA')) {
      throw new Error('Tệp này được bảo vệ bằng SCDSA. Hãy xuất thành XLSX đọc được trước khi nhập.')
    }
    const workbook = new ExcelJS.Workbook()
    await workbook.xlsx.load(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer)
    // A template's guide may have been moved to the front. Never import its examples.
    const template = workbook.worksheets.find((ws) => /^Nhập liệu (GDT|MST|BHYT)$/i.test(ws.name))
    if (template && template.name.toUpperCase() !== 'NHẬP LIỆU ' + module.toUpperCase()) {
      throw new Error('Mẫu Excel thuộc tab khác. Hãy chọn đúng tab hoặc tải mẫu ' + module.toUpperCase() + '.')
    }
    const sheet = template ?? workbook.worksheets[0]
    if (!sheet) throw new Error('Tệp Excel không có trang tính.')
    if (sheet.name === 'Hướng dẫn') throw new Error('Thiếu trang nhập liệu. Hãy tải lại mẫu Excel.')
    const headerRow = sheet.getRow(1)
    const headers: string[] = []
    for (let column = 1; column <= Math.max(headerRow.cellCount, sheet.columnCount); column++) {
      headers.push(normalizeHeader(cellValue(headerRow, column)))
    }
    if (headers.includes(normalizeHeader('Cột cần nhập')) && headers.includes(normalizeHeader('Ví dụ minh họa'))) {
      throw new Error('Đây là trang hướng dẫn. Hãy chọn trang nhập liệu trong mẫu Excel.')
    }
    const column = (...labels: string[]): number | null => findHeader(headers, labels)
    const keyHeader = module === 'gdt'
      ? column('input_mst', 'mst dau vao', 'mst', 'ma so thue', 'id') ?? 1
      : module === 'mst'
        ? column('id', 'cccd / cmnd', 'cccd', 'cmnd', 'ma_so', 'ma khach hang') ?? 1
        : column('ma_the', 'ma the bhyt', 'ma bhyt', 'id', 'so the', 'so bhyt')
    if (!keyHeader) throw new Error('Thiếu cột ID hoặc Mã thẻ trong bảng tính BHYT.')
    const nameHeader = column('name', 'ho_ten', 'ten nguoi tham gia', 'ten khach hang', 'ten doanh nghiep')
    const birthHeader = column('ngay_sinh', 'dob')
    if (template && module === 'bhyt' && (!nameHeader || !birthHeader)) {
      throw new Error('Hãy giữ đủ các cột Mã thẻ, Họ tên và Ngày sinh trong mẫu BHYT.')
    }
    const primaryHeader = module === 'gdt'
      ? column('output_mst', 'mst dau ra', 'ket_qua', 'result')
      : module === 'mst'
        ? column('ket_qua', 'ma so thue', 'result')
        : column('ket_qua_1', 'ket_qua', 'thong tin', 'result', 'ket qua lan 1')
    const secondaryHeader = module === 'bhyt' ? column('ket_qua_2', 'ket qua lan 2') : null
    const extraHeader = column('extra_info', 'thong tin them', 'thong tin phu')
    const statusHeader = column('status', 'trang thai')
    const dateHeader = column('fetch_date', 'ngay lay', 'ngay lay kq', 'ngay tra cuu')
    let added = 0
    let updated = 0
    let skipped = 0
    let totalRows = 0
    this.appDb.createBackup()
    this.appDb.runTransaction(() => {
      for (let rowNumber = 2; rowNumber <= sheet.rowCount; rowNumber++) {
        const row = sheet.getRow(rowNumber)
        const key = cellValue(row, keyHeader)
        if (!row.actualCellCount) continue
        totalRows++
        if (!key || key.toLowerCase() === 'nan') {
          skipped++
          continue
        }
        const resultPrimary = cellValue(row, primaryHeader)
        const fetchedAt = cellValue(row, dateHeader)
        const status = normalizeStatus(cellValue(row, statusHeader), Boolean(resultPrimary && fetchedAt))
        const existing = queryOne<{
          id: number
          result_primary: string | null
          result_secondary: string | null
        }>(this.appDb,
        'SELECT id, result_primary, result_secondary FROM lookup_records WHERE module = ? AND subject_key = ?',
        [module, key])
        const subjectName = cellValue(row, nameHeader)
        const birthDate = module === 'bhyt' ? normalizeBirthDate(cellValue(row, birthHeader)) : null
        if (template && module === 'bhyt' && (!subjectName || !birthDate)) {
          skipped++
          continue
        }
        if (existing) {
          if (module === 'gdt') {
            skipped++
            continue
          }
          const retryableOldResult = !existing.result_primary ||
            /error|timeout|lỗi|captcha/i.test(existing.result_primary)
          const incomingSecondary = cellValue(row, secondaryHeader)
          if ((resultPrimary && retryableOldResult) || (incomingSecondary && !existing.result_secondary)) {
            this.appDb.raw.run(
              `UPDATE lookup_records SET
                result_primary = CASE WHEN ? THEN ? ELSE result_primary END,
                result_secondary = COALESCE(result_secondary, ?)
               WHERE id = ?`,
              [Boolean(resultPrimary && retryableOldResult) ? 1 : 0, resultPrimary,
                incomingSecondary, Number(existing.id)]
            )
            updated++
          } else skipped++
          continue
        }
        this.appDb.raw.run(
          `INSERT INTO lookup_records
            (module, subject_key, subject_name, birth_date, result_primary, result_secondary,
             extra_info, status, created_at, fetched_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [module, key, subjectName, birthDate, resultPrimary,
            module === 'gdt' ? subjectName : cellValue(row, secondaryHeader),
            cellValue(row, extraHeader), status, new Date().toISOString(), fetchedAt]
        )
        added++
      }
    })
    return { totalRows, added, updated, skipped }
  }

  public async importLegacyDatabase(module: LookupModule, filePath: string): Promise<LookupImportResult> {
    assertModule(module)
    const wasmPath = resolveSqlWasmPath()
    const SQL = await initSqlJs({ locateFile: () => wasmPath })
    const bytes = await readLegacyDatabase(module, filePath)
    const legacy = new SQL.Database(bytes)
    try {
      // WCLK marks a combined transfer file. A standalone legacy DB only imports its own tab.
      const combined = bytes.readUInt32BE(68) === 0x57434c4b
      const modules: LookupModule[] = combined ? ['gdt', 'mst', 'bhyt'] : [module]
      const counts: LookupImportResult = { totalRows: 0, added: 0, updated: 0, skipped: 0, modules }
      this.appDb.createBackup()
      this.appDb.runTransaction(() => {
        for (const source of modules) {
          const table = source + '_records'
          const exists = legacy.exec("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?", [table])
          if (!exists.length) throw new Error('Không tìm thấy bảng dữ liệu của ' + source.toUpperCase() + '.')
          const data = legacy.exec(`SELECT * FROM ${table} ORDER BY rowid`)[0]
          if (!data) continue
          const columns = data.columns.map(normalizeHeader)
          const keyColumn = { gdt: 'inputmst', mst: 'id', bhyt: 'mathe' }[source]
          if (!columns.includes(keyColumn)) throw new Error('Bảng ' + table + ' thiếu cột mã tra cứu.')
          for (const values of data.values) {
            counts.totalRows++
            const row = Object.fromEntries(columns.map((col, i) => [col, values[i]]))
            const key = asText(row[keyColumn])
            if (!key) {
              counts.skipped++
              continue
            }
            const existing = queryOne(this.appDb,
              'SELECT status, result_primary FROM lookup_records WHERE module = ? AND subject_key = ?',
              [source, key])
            if (existing && (existing.status === 'done' || existing.result_primary)) {
              counts.skipped++
              continue
            }
            const primary = asText(source === 'gdt' ? row.outputmst : source === 'mst' ? row.ketqua : row.ketqua1)
            const outcome = upsertImported(this.appDb, {
              module: source,
              subjectKey: key,
              subjectName: asText(source === 'gdt' ? row.name : row.hoten),
              birthDate: source === 'bhyt' ? normalizeBirthDate(asText(row.ngaysinh)) : null
            }, {
              resultPrimary: primary,
              resultSecondary: source === 'gdt' ? asText(row.name) : asText(row.ketqua2),
              extraInfo: asText(row.extrainfo),
              fetchedAt: asText(row.fetchdate),
              status: normalizeStatus(row.status, Boolean(primary))
            })
            counts[outcome]++
          }
        }
      })
      return counts
    } finally {
      legacy.close()
    }
  }

  public async exportXlsx(module: LookupModule, filePath: string): Promise<number> {
    assertModule(module)
    const workbook = new ExcelJS.Workbook()
    const sheet = workbook.addWorksheet(legacySheetName(module))
    const headers = moduleHeaders(module)
    sheet.addRow(headers).font = { bold: true }
    const records = this.list(module)
    for (const record of records) {
      let values: Array<string | null>
      if (module === 'gdt') {
        values = [record.subjectKey, record.subjectName ?? record.resultSecondary, record.resultPrimary,
          record.extraInfo, record.status, lookupDate(record.fetchedAt)]
      } else if (module === 'mst') {
        values = [record.subjectKey, record.resultPrimary, lookupDate(record.fetchedAt), record.status]
      } else {
        values = [record.subjectKey, record.subjectName, record.birthDate, record.resultPrimary,
          lookupDate(record.fetchedAt), record.status]
      }
      sheet.addRow(values.map((value) => value ?? ''))
    }
    sheet.columns.forEach((column) => {
      column.width = 22
      column.numFmt = '@'
    })
    if (module === 'gdt') {
      const redFill = { type: 'pattern' as const, pattern: 'solid' as const, fgColor: { argb: 'FFFF9999' } }
      const greenFill = { type: 'pattern' as const, pattern: 'solid' as const, fgColor: { argb: 'FF99FF99' } }
      records.forEach((record, index) => {
        const value = record.resultPrimary ?? ''
        const fill = /^\d{12}$/.test(value) ? greenFill : /KHONG/i.test(value) ? redFill : null
        if (fill) sheet.getRow(index + 2).eachCell((cell) => { cell.fill = fill })
      })
    }
    await workbook.xlsx.writeFile(path.resolve(filePath))
    return records.length
  }

  public async exportBHYTDifferences(filePath: string): Promise<{ compared: number; changed: number }> {
    const workbook = new ExcelJS.Workbook()
    const sheet = workbook.addWorksheet('Sheet1')
    sheet.addRow(['ma_the', 'ho_ten', 'ngay_sinh', 'ket_qua_1', 'ket_qua_2']).font = { bold: true }
    const records = this.list('bhyt').filter((record) =>
      record.resultPrimary !== null && record.resultSecondary !== null
    )
    const changed = records.filter((record) => record.resultPrimary !== record.resultSecondary)
    for (const record of changed) {
      sheet.addRow([
        record.subjectKey,
        record.subjectName ?? '',
        record.birthDate ?? '',
        record.resultPrimary ?? '',
        record.resultSecondary ?? ''
      ])
    }
    sheet.columns.forEach((column) => { column.width = 24; column.numFmt = '@' })
    await workbook.xlsx.writeFile(path.resolve(filePath))
    return { compared: records.length, changed: changed.length }
  }
}
