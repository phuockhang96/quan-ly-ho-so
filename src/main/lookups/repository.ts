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
    subjectName: asText(row.subject_name),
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

function cellValue(row: ExcelJS.Row, index: number): string | null {
  return asText(row.getCell(index).text || row.getCell(index).value)
}

function findHeader(headers: string[], choices: readonly string[]): number | null {
  const normalizedChoices = choices.map(normalizeHeader)
  const exactIndex = headers.findIndex((header) => normalizedChoices.includes(normalizeHeader(header)))
  if (exactIndex >= 0) return exactIndex + 1
  const partialIndex = headers.findIndex((header) =>
    normalizedChoices.some((choice) => choice.length > 2 && normalizeHeader(header).includes(choice))
  )
  return partialIndex >= 0 ? partialIndex + 1 : null
}

function moduleHeaders(module: LookupModule): string[] {
  if (module === 'gdt') return ['input_mst', 'name', 'output_mst', 'extra_info', 'status', 'fetch_date']
  if (module === 'mst') return ['id', 'ket_qua', 'fetch_date', 'status']
  return ['ma_the', 'ho_ten', 'ngay_sinh', 'ket_qua_1', 'fetch_date', 'status']
}

export class LookupRepository {
  constructor(private readonly appDb: AppDatabase) {}

  public list(module: LookupModule): LookupRecord[] {
    assertModule(module)
    return queryAll(this.appDb, 'SELECT * FROM lookup_records WHERE module = ? ORDER BY id DESC', [module])
      .map(mapRecord)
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
      upsertImported(this.appDb, { ...input, subjectKey }, {})
    })
    const row = queryOne(this.appDb,
      'SELECT * FROM lookup_records WHERE module = ? AND subject_key = ?',
      [input.module, subjectKey])
    if (!row) throw new Error('Không lưu được hồ sơ tra cứu.')
    return mapRecord(row)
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
          status = 'done', fetched_at = ? WHERE id = ?`,
        [result, input.resultSecondary ?? null, input.extraInfo ?? null, fetchedAt, input.recordId]
      )
    })
    return getRecord(this.appDb, current.id)
  }

  public retry(recordId: number): LookupRecord {
    getRecord(this.appDb, recordId)
    this.appDb.raw.run("UPDATE lookup_records SET status = 'retry' WHERE id = ?", [recordId])
    this.appDb.save()
    return getRecord(this.appDb, recordId)
  }

  public delete(recordId: number): void {
    this.appDb.raw.run('DELETE FROM lookup_records WHERE id = ?', [recordId])
    this.appDb.save()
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
    const headerBytes = fs.readFileSync(filePath).subarray(0, 8).toString('ascii')
    if (headerBytes.startsWith('SCDSA')) {
      throw new Error('Tệp này được bảo vệ bằng SCDSA. Hãy xuất thành XLSX đọc được trước khi nhập.')
    }
    const workbook = new ExcelJS.Workbook()
    await workbook.xlsx.readFile(filePath)
    const sheet = workbook.worksheets[0]
    if (!sheet) throw new Error('Tệp Excel không có trang tính.')
    const headerRow = sheet.getRow(1)
    const headers: string[] = []
    for (let column = 1; column <= Math.max(headerRow.cellCount, sheet.columnCount); column++) {
      headers.push(cellValue(headerRow, column) ?? '')
    }
    const keyHeader = module === 'gdt'
      ? findHeader(headers, ['input_mst', 'mst', 'ma so thue'])
      : module === 'mst'
        ? findHeader(headers, ['id', 'cccd', 'cmnd'])
        : findHeader(headers, ['ma_the', 'ma the bhyt', 'ma bhyt'])
    if (!keyHeader) throw new Error(`Không tìm thấy cột mã tra cứu cho module ${module.toUpperCase()}.`)
    const nameHeader = findHeader(headers, ['name', 'ho_ten', 'ten nguoi tham gia'])
    const birthHeader = findHeader(headers, ['ngay_sinh', 'ngay sinh'])
    const primaryHeader = module === 'gdt'
      ? findHeader(headers, ['output_mst', 'mst dau ra', 'ket_qua'])
      : module === 'mst'
        ? findHeader(headers, ['ket_qua', 'ma so thue'])
        : findHeader(headers, ['ket_qua_1', 'ket_qua', 'thong tin'])
    const secondaryHeader = module === 'gdt' ? findHeader(headers, ['name', 'ten doanh nghiep']) : null
    const extraHeader = findHeader(headers, ['extra_info', 'thong tin them'])
    const statusHeader = findHeader(headers, ['status', 'trang thai'])
    const dateHeader = findHeader(headers, ['fetch_date', 'ngay lay', 'ngay tra cuu'])
    let added = 0
    let updated = 0
    let skipped = 0
    let totalRows = 0
    this.appDb.runTransaction(() => {
      for (let rowNumber = 2; rowNumber <= sheet.rowCount; rowNumber++) {
        const row = sheet.getRow(rowNumber)
        const key = cellValue(row, keyHeader)
        if (!key) {
          if (row.actualCellCount > 0) skipped++
          continue
        }
        totalRows++
        const resultPrimary = primaryHeader ? cellValue(row, primaryHeader) : null
        const outcome = upsertImported(this.appDb, {
          module,
          subjectKey: key,
          subjectName: nameHeader ? cellValue(row, nameHeader) : null,
          birthDate: birthHeader ? cellValue(row, birthHeader) : null
        }, {
          resultPrimary,
          resultSecondary: secondaryHeader ? cellValue(row, secondaryHeader) : null,
          extraInfo: extraHeader ? cellValue(row, extraHeader) : null,
          fetchedAt: dateHeader ? cellValue(row, dateHeader) : null,
          status: normalizeStatus(statusHeader ? cellValue(row, statusHeader) : null, Boolean(resultPrimary))
        })
        if (outcome === 'added') added++
        else updated++
      }
    })
    return { totalRows, added, updated, skipped }
  }

  public async importLegacyDatabase(module: LookupModule, filePath: string): Promise<LookupImportResult> {
    assertModule(module)
    const wasmPath = resolveSqlWasmPath()
    const SQL = await initSqlJs({ locateFile: () => wasmPath })
    const bytes = fs.readFileSync(filePath)
    const legacy = new SQL.Database(new Uint8Array(bytes))
    const tableName = `${module}_records`
    try {
      const result = legacy.exec(`SELECT * FROM ${tableName}`)[0]
      if (!result) throw new Error(`Không tìm thấy bảng ${tableName} trong database đã chọn.`)
      const rows = result.values.map((values) => {
        const row: Record<string, unknown> = {}
        result.columns.forEach((column, index) => {
          row[normalizeHeader(column)] = values[index]
        })
        return row
      })
      let added = 0
      let updated = 0
      let skipped = 0
      this.appDb.runTransaction(() => {
        for (const row of rows) {
          const key = asText(module === 'gdt' ? row.inputmst : module === 'mst' ? row.id : row.mathe)
          if (!key) {
            skipped++
            continue
          }
          const primary = asText(module === 'gdt' ? row.outputmst : module === 'mst' ? row.ketqua : row.ketqua1)
          const outcome = upsertImported(this.appDb, {
            module,
            subjectKey: key,
            subjectName: asText(module === 'gdt' ? row.name : row.hoten),
            birthDate: asText(row.ngaysinh)
          }, {
            resultPrimary: primary,
            resultSecondary: module === 'gdt' ? asText(row.name) : null,
            extraInfo: asText(row.extrainfo),
            fetchedAt: asText(row.fetchdate),
            status: normalizeStatus(row.status, Boolean(primary))
          })
          if (outcome === 'added') added++
          else updated++
        }
      })
      return { totalRows: rows.length, added, updated, skipped }
    } finally {
      legacy.close()
    }
  }

  public async exportXlsx(module: LookupModule, filePath: string): Promise<number> {
    assertModule(module)
    const workbook = new ExcelJS.Workbook()
    const sheet = workbook.addWorksheet(module.toUpperCase())
    const headers = moduleHeaders(module)
    sheet.addRow(headers).font = { bold: true }
    const records = this.list(module)
    for (const record of records) {
      let values: Array<string | null>
      if (module === 'gdt') {
        values = [record.subjectKey, record.resultSecondary ?? record.subjectName, record.resultPrimary,
          record.extraInfo, record.status, record.fetchedAt]
      } else if (module === 'mst') {
        values = [record.subjectKey, record.resultPrimary, record.fetchedAt, record.status]
      } else {
        values = [record.subjectKey, record.subjectName, record.birthDate, record.resultPrimary,
          record.fetchedAt, record.status]
      }
      sheet.addRow(values.map((value) => value ?? ''))
    }
    sheet.columns.forEach((column) => { column.width = 22 })
    await workbook.xlsx.writeFile(path.resolve(filePath))
    return records.length
  }
}
