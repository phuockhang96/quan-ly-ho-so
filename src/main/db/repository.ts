import fs from 'node:fs'
import path from 'node:path'
import type { SqlValue } from 'sql.js'
import { ALLOWED_UPDATE_FIELDS, type BankData, type CustomerUpdateField } from '@shared/columns'
import type {
  AttachmentRecord,
  BatchRecord,
  ContractFilter,
  ContractSnapshotRecord,
  ContractStatus,
  ContractSummary,
  CreateInteractionInput,
  CustomerDetailPayload,
  CustomerRecord,
  CustomerUpdateRecord,
  FilterFacetOptions,
  InteractionRecord,
  NoteRecord,
  SavedFilterRecord,
  UpdateInteractionInput
} from '@shared/types'
import type { AppDatabase } from './database'

export interface ExtractedContractFields {
  tenKh: string
  cccd: string | null
  dob: string | null
  sdtKh: string | null
  tongNo: number | null
  noGoc: number | null
  dpd: number | null
  khuVuc: string | null
  port: string | null
  nganHang: string | null
  tinhTrangTacDong: string | null
  ngayHenTt: string | null
  soTienHen: number | null
}

function asString(val: unknown): string | null {
  if (val === null || val === undefined) return null
  const str = String(val).trim()
  return str.length > 0 ? str : null
}

function asNumber(val: unknown): number | null {
  if (val === null || val === undefined || val === '') return null
  if (typeof val === 'number' && Number.isFinite(val)) return val
  const parsed = Number(val)
  return Number.isFinite(parsed) ? parsed : null
}

export function extractIndexedFields(bankData: BankData): ExtractedContractFields {
  const tenKh = asString(bankData['TÊN KH']) ?? asString(bankData['TÊN']) ?? ''
  const cccd = asString(bankData['CMND/CCCD']) ?? asString(bankData['CCCD NEW'])
  const dpdNum = asNumber(bankData['DPD'])
  return {
    tenKh,
    cccd,
    dob: asString(bankData['NGÀY SINH']),
    sdtKh: asString(bankData['SĐT KH']),
    tongNo: asNumber(bankData['TỔNG NỢ']),
    noGoc: asNumber(bankData['NỢ GỐC']),
    dpd: dpdNum !== null ? Math.round(dpdNum) : null,
    khuVuc: asString(bankData['KHU VỰC']),
    port: asString(bankData['PORT']),
    nganHang: asString(bankData['NGÂN HÀNG']),
    tinhTrangTacDong: asString(bankData['TÌNH TRẠNG TÁC ĐỘNG']),
    ngayHenTt: asString(bankData['NGÀY HẸN TT']),
    soTienHen: asNumber(bankData['SỐ TIỀN HẸN'])
  }
}

export function normalizeSearchText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'd')
    .toLowerCase()
    .trim()
}

function queryAll<T extends Record<string, SqlValue>>(
  appDb: AppDatabase,
  sql: string,
  params: SqlValue[] = []
): T[] {
  const stmt = appDb.raw.prepare(sql)
  try {
    stmt.bind(params)
    const rows: T[] = []
    while (stmt.step()) {
      rows.push(stmt.getAsObject() as T)
    }
    return rows
  } finally {
    stmt.free()
  }
}

function queryOne<T extends Record<string, SqlValue>>(
  appDb: AppDatabase,
  sql: string,
  params: SqlValue[] = []
): T | null {
  const rows = queryAll<T>(appDb, sql, params)
  return rows[0] ?? null
}

function lastInsertRowId(appDb: AppDatabase): number {
  const row = queryOne<{ id: number }>(appDb, 'SELECT last_insert_rowid() AS id')
  return Number(row?.id ?? 0)
}

function parseBankData(raw: string): BankData {
  try {
    return JSON.parse(raw) as BankData
  } catch {
    return {}
  }
}

function parseFacebookLinks(raw: string | number | null | undefined): string[] {
  if (raw === null || raw === undefined) return []
  return String(raw)
    .split(/\r?\n/)
    .map((link) => link.trim())
    .filter(Boolean)
}

function parseStoredFacebookLinks(raw: string): string[] {
  try {
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed.filter((link): link is string => typeof link === 'string')
  } catch {
    return []
  }
}

function mapContractRow(row: Record<string, SqlValue>): ContractSummary {
  const bankData = parseBankData(String(row.bank_data ?? '{}'))
  // Project the saved MST result onto the current contract, without changing
  // the bank's original imported data or historical snapshots.
  const mst = asString(row.mst_cc_new)
  if (mst && /^[0-9]{12}$/.test(mst)) bankData['CC NEW'] = mst
  if (typeof row.facebook_links_json === 'string') {
    bankData['LINK FACE'] = parseStoredFacebookLinks(row.facebook_links_json).join('\n')
  }

  return {
    soHd: String(row.so_hd),
    customerId: Number(row.customer_id),
    tenKh: String(row.ten_kh ?? ''),
    cccd: row.cccd !== null ? String(row.cccd) : null,
    sdtKh: row.sdt_kh !== null ? String(row.sdt_kh) : null,
    tongNo: row.tong_no !== null ? Number(row.tong_no) : null,
    noGoc: row.no_goc !== null ? Number(row.no_goc) : null,
    dpd: row.dpd !== null ? Number(row.dpd) : null,
    khuVuc: row.khu_vuc !== null ? String(row.khu_vuc) : null,
    port: row.port !== null ? String(row.port) : null,
    nganHang: row.ngan_hang !== null ? String(row.ngan_hang) : null,
    tinhTrangTacDong: row.tinh_trang_tac_dong !== null ? String(row.tinh_trang_tac_dong) : null,
    ngayHenTt: row.ngay_hen_tt !== null ? String(row.ngay_hen_tt) : null,
    soTienHen: row.so_tien_hen !== null ? Number(row.so_tien_hen) : null,
    firstBatchId: Number(row.first_batch_id),
    lastBatchId: Number(row.last_batch_id),
    lastBatchLabel: String(row.last_batch_label ?? ''),
    status: String(row.status) as ContractStatus,
    isPotential: row.potential_added_at !== null && row.potential_added_at !== undefined,
    potentialAddedAt:
      row.potential_added_at !== null && row.potential_added_at !== undefined
        ? String(row.potential_added_at)
        : null,
    bankData
  }
}

export class RecordsRepository {
  constructor(private readonly appDb: AppDatabase) {}

  public listBatches(): BatchRecord[] {
    const rows = queryAll(
      this.appDb,
      `SELECT id, label, filename, imported_at, row_count
       FROM batches
       ORDER BY imported_at DESC, id DESC`
    )
    return rows.map((r) => ({
      id: Number(r.id),
      label: String(r.label),
      filename: String(r.filename),
      importedAt: String(r.imported_at),
      rowCount: Number(r.row_count)
    }))
  }

  public getFilterFacets(): FilterFacetOptions {
    const batches = this.listBatches()
    const distinct = (col: 'khu_vuc' | 'port' | 'ngan_hang' | 'tinh_trang_tac_dong'): string[] =>
      queryAll<{ val: string }>(
        this.appDb,
        `SELECT DISTINCT ${col} AS val
         FROM contracts
         WHERE ${col} IS NOT NULL AND TRIM(${col}) <> ''
         ORDER BY ${col} ASC`
      ).map((r) => String(r.val))

    return {
      batches,
      khuVuc: distinct('khu_vuc'),
      port: distinct('port'),
      nganHang: distinct('ngan_hang'),
      tinhTrangTacDong: distinct('tinh_trang_tac_dong'),
      potentialCount: this.countPotentialContracts()
    }
  }

  public countPotentialContracts(): number {
    const row = queryOne<{ cnt: number }>(
      this.appDb,
      'SELECT COUNT(*) AS cnt FROM potential_list INNER JOIN contracts c ON c.so_hd = potential_list.so_hd'
    )
    return Number(row?.cnt ?? 0)
  }

  public setPotentialContract(
    soHd: string,
    isPotential: boolean
  ): { soHd: string; isPotential: boolean; potentialCount: number } {
    const exists = queryOne<{ so_hd: string }>(
      this.appDb,
      'SELECT so_hd FROM contracts WHERE so_hd = ?',
      [soHd]
    )
    if (!exists) {
      throw new Error('Không tìm thấy hợp đồng cần cập nhật danh sách tiềm năng.')
    }
    return this.appDb.runTransaction(() => {
      if (isPotential) {
        this.appDb.raw.run(
          'INSERT OR IGNORE INTO potential_list (so_hd, added_at) VALUES (?, ?)',
          [soHd, new Date().toISOString()]
        )
      } else {
        this.appDb.raw.run('DELETE FROM potential_list WHERE so_hd = ?', [soHd])
      }
      return {
        soHd,
        isPotential,
        potentialCount: this.countPotentialContracts()
      }
    })
  }

  public listContracts(filter: ContractFilter = {}): ContractSummary[] {
    const where: string[] = []
    const params: SqlValue[] = []

    if (filter.batchId !== undefined && filter.batchId !== null) {
      where.push(
        'EXISTS (SELECT 1 FROM contract_snapshots s WHERE s.so_hd = c.so_hd AND s.batch_id = ?)'
      )
      params.push(filter.batchId)
    }
    if (filter.dpdMin !== undefined && filter.dpdMin !== null) {
      where.push('c.dpd IS NOT NULL AND c.dpd >= ?')
      params.push(filter.dpdMin)
    }
    if (filter.dpdMax !== undefined && filter.dpdMax !== null) {
      where.push('c.dpd IS NOT NULL AND c.dpd <= ?')
      params.push(filter.dpdMax)
    }
    if (filter.tongNoMin !== undefined && filter.tongNoMin !== null) {
      where.push('c.tong_no IS NOT NULL AND c.tong_no >= ?')
      params.push(filter.tongNoMin)
    }
    if (filter.tongNoMax !== undefined && filter.tongNoMax !== null) {
      where.push('c.tong_no IS NOT NULL AND c.tong_no <= ?')
      params.push(filter.tongNoMax)
    }
    if (filter.khuVuc) {
      where.push('c.khu_vuc = ?')
      params.push(filter.khuVuc)
    }
    if (filter.port) {
      where.push('c.port = ?')
      params.push(filter.port)
    }
    if (filter.nganHang) {
      where.push('c.ngan_hang = ?')
      params.push(filter.nganHang)
    }
    if (filter.tinhTrangTacDong) {
      where.push('c.tinh_trang_tac_dong = ?')
      params.push(filter.tinhTrangTacDong)
    }
    if (filter.status && filter.status !== 'all') {
      where.push('c.status = ?')
      params.push(filter.status)
    }
    if (filter.onlyPotential) {
      where.push('p.so_hd IS NOT NULL')
    }

    const whereClause = where.length > 0 ? `WHERE ${where.join(' AND ')}` : ''
    const orderBy = filter.onlyPotential ? 'ORDER BY p.added_at DESC, c.so_hd ASC' : 'ORDER BY c.so_hd ASC'
    const rows = queryAll(
      this.appDb,
      `SELECT c.*, b.label AS last_batch_label, p.added_at AS potential_added_at,
              fl.links_json AS facebook_links_json, lr.result_primary AS mst_cc_new
       FROM contracts c
       LEFT JOIN batches b ON b.id = c.last_batch_id
       LEFT JOIN potential_list p ON p.so_hd = c.so_hd
       LEFT JOIN contract_facebook_links fl ON fl.so_hd = c.so_hd
       LEFT JOIN lookup_records lr ON lr.module = 'mst' AND lr.subject_key = c.cccd
       ${whereClause}
       ${orderBy}`,
      params
    )

    const summaries = rows.map(mapContractRow)
    const rawSearch = filter.search?.trim()
    if (!rawSearch) {
      return summaries
    }

    const needle = normalizeSearchText(rawSearch)
    return summaries.filter((item) => {
      const cccdNew = asString(item.bankData['CCCD NEW']) ?? ''
      const ccNew = asString(item.bankData['CC NEW']) ?? ''
      const haystack = normalizeSearchText(
        `${item.soHd} ${item.tenKh} ${item.sdtKh ?? ''} ${item.cccd ?? ''} ${cccdNew} ${ccNew}`
      )
      return haystack.includes(needle)
    })
  }

  public getCustomerDetail(soHd: string): CustomerDetailPayload | null {
    const activeRow = queryOne(
      this.appDb,
      `SELECT c.*, b.label AS last_batch_label, p.added_at AS potential_added_at,
              fl.links_json AS facebook_links_json, lr.result_primary AS mst_cc_new
       FROM contracts c
       LEFT JOIN batches b ON b.id = c.last_batch_id
       LEFT JOIN potential_list p ON p.so_hd = c.so_hd
       LEFT JOIN contract_facebook_links fl ON fl.so_hd = c.so_hd
       LEFT JOIN lookup_records lr ON lr.module = 'mst' AND lr.subject_key = c.cccd
       WHERE c.so_hd = ?`,
      [soHd]
    )
    if (!activeRow) return null
    const activeContract = mapContractRow(activeRow)

    const facebookLinks = parseFacebookLinks(activeContract.bankData['LINK FACE'])

    const customerRow = queryOne(
      this.appDb,
      'SELECT id, cccd, name, dob FROM customers WHERE id = ?',
      [activeContract.customerId]
    )
    if (!customerRow) return null
    const customer: CustomerRecord = {
      id: Number(customerRow.id),
      cccd: customerRow.cccd !== null ? String(customerRow.cccd) : null,
      name: String(customerRow.name),
      dob: customerRow.dob !== null ? String(customerRow.dob) : null
    }

    const contracts = queryAll(
      this.appDb,
      `SELECT c.*, b.label AS last_batch_label, p.added_at AS potential_added_at,
              fl.links_json AS facebook_links_json, lr.result_primary AS mst_cc_new
       FROM contracts c
       LEFT JOIN batches b ON b.id = c.last_batch_id
       LEFT JOIN potential_list p ON p.so_hd = c.so_hd
       LEFT JOIN contract_facebook_links fl ON fl.so_hd = c.so_hd
       LEFT JOIN lookup_records lr ON lr.module = 'mst' AND lr.subject_key = c.cccd
       WHERE c.customer_id = ?
       ORDER BY c.so_hd ASC`,
      [customer.id]
    ).map(mapContractRow)

    const snapshots: ContractSnapshotRecord[] = queryAll(
      this.appDb,
      `SELECT s.so_hd, s.batch_id, s.bank_data, b.label AS batch_label, b.imported_at
       FROM contract_snapshots s
       INNER JOIN batches b ON b.id = s.batch_id
       WHERE s.so_hd = ?
       ORDER BY b.imported_at ASC, b.id ASC`,
      [soHd]
    ).map((r) => ({
      soHd: String(r.so_hd),
      batchId: Number(r.batch_id),
      batchLabel: String(r.batch_label),
      importedAt: String(r.imported_at),
      bankData: parseBankData(String(r.bank_data))
    }))

    const updates: CustomerUpdateRecord[] = queryAll(
      this.appDb,
      `SELECT id, customer_id, field, value, source, created_at
       FROM customer_updates
       WHERE customer_id = ?
       ORDER BY created_at DESC, id DESC`,
      [customer.id]
    ).map((r) => ({
      id: Number(r.id),
      customerId: Number(r.customer_id),
      field: String(r.field) as CustomerUpdateField,
      value: String(r.value),
      source: 'khach_hang_cung_cap',
      createdAt: String(r.created_at)
    }))

    const notes: NoteRecord[] = queryAll(
      this.appDb,
      `SELECT id, customer_id, content, created_at
       FROM notes
       WHERE customer_id = ?
       ORDER BY created_at DESC, id DESC`,
      [customer.id]
    ).map((r) => ({
      id: Number(r.id),
      customerId: Number(r.customer_id),
      content: String(r.content),
      createdAt: String(r.created_at)
    }))

    const attachments: AttachmentRecord[] = queryAll(
      this.appDb,
      `SELECT id, customer_id, filename, stored_path, created_at
       FROM attachments
       WHERE customer_id = ?
       ORDER BY created_at DESC, id DESC`,
      [customer.id]
    ).map((r) => ({
      id: Number(r.id),
      customerId: Number(r.customer_id),
      filename: String(r.filename),
      storedPath: String(r.stored_path),
      createdAt: String(r.created_at)
    }))

    const interactions: InteractionRecord[] = queryAll(
      this.appDb,
      `SELECT id, so_hd, date, channel, result_code, promise_amount, promise_date, content, created_at
       FROM interactions
       WHERE so_hd = ?
       ORDER BY date DESC, id DESC`,
      [soHd]
    ).map((r) => ({
      id: Number(r.id),
      soHd: String(r.so_hd),
      date: String(r.date),
      channel: String(r.channel),
      resultCode: String(r.result_code),
      promiseAmount: r.promise_amount !== null ? Number(r.promise_amount) : null,
      promiseDate: r.promise_date !== null ? String(r.promise_date) : null,
      content: String(r.content),
      createdAt: String(r.created_at)
    }))

    return {
      customer,
      activeContract,
      contracts,
      facebookLinks,
      snapshots,
      updates,
      notes,
      attachments,
      interactions
    }
  }

  public saveContractFacebookLinks(soHd: string, links: string[]): string[] {
    if (!soHd || typeof soHd !== 'string') {
      throw new Error('Không tìm thấy hợp đồng cần cập nhật link Facebook.')
    }
    if (!Array.isArray(links)) {
      throw new Error('Danh sách link Facebook không hợp lệ.')
    }

    const exists = queryOne<{ so_hd: string }>(
      this.appDb,
      'SELECT so_hd FROM contracts WHERE so_hd = ?',
      [soHd]
    )
    if (!exists) {
      throw new Error('Không tìm thấy hợp đồng cần cập nhật link Facebook.')
    }

    const normalizedLinks = links
      .map((value) => {
        if (typeof value !== 'string') {
          throw new Error('Link Facebook không hợp lệ.')
        }
        const trimmed = value.trim()
        if (!trimmed) return ''
        const candidate = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`
        try {
          const parsed = new URL(candidate)
          if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') throw new Error()
        } catch {
          throw new Error(`Link không hợp lệ: ${trimmed}`)
        }
        return candidate
      })
      .filter(Boolean)

    this.appDb.runTransaction(() => {
      this.appDb.raw.run(
        `INSERT INTO contract_facebook_links (so_hd, links_json, updated_at)
         VALUES (?, ?, ?)
         ON CONFLICT(so_hd) DO UPDATE SET links_json = excluded.links_json, updated_at = excluded.updated_at`,
        [soHd, JSON.stringify(normalizedLinks), new Date().toISOString()]
      )
    })
    return normalizedLinks
  }

  public saveCustomerUpdate(
    customerId: number,
    field: CustomerUpdateField,
    value: string
  ): CustomerUpdateRecord {
    if (!ALLOWED_UPDATE_FIELDS.includes(field)) {
      throw new Error(`Trường cập nhật không hợp lệ: ${field}`)
    }
    const trimmed = value.trim()
    if (!trimmed) {
      throw new Error('Giá trị cập nhật không được để trống.')
    }
    const createdAt = new Date().toISOString()
    return this.appDb.runTransaction(() => {
      this.appDb.raw.run(
        `INSERT INTO customer_updates (customer_id, field, value, source, created_at)
         VALUES (?, ?, ?, 'khach_hang_cung_cap', ?)`,
        [customerId, field, trimmed, createdAt]
      )
      const id = lastInsertRowId(this.appDb)
      return {
        id,
        customerId,
        field,
        value: trimmed,
        source: 'khach_hang_cung_cap',
        createdAt
      }
    })
  }

  public addNote(customerId: number, content: string): NoteRecord {
    const trimmed = content.trim()
    if (!trimmed) {
      throw new Error('Nội dung ghi chú không được để trống.')
    }
    const createdAt = new Date().toISOString()
    return this.appDb.runTransaction(() => {
      this.appDb.raw.run(
        'INSERT INTO notes (customer_id, content, created_at) VALUES (?, ?, ?)',
        [customerId, trimmed, createdAt]
      )
      return {
        id: lastInsertRowId(this.appDb),
        customerId,
        content: trimmed,
        createdAt
      }
    })
  }

  public deleteNote(noteId: number): void {
    this.appDb.runTransaction(() => {
      this.appDb.raw.run('DELETE FROM notes WHERE id = ?', [noteId])
    })
  }

  public addAttachment(customerId: number, sourceFilePath: string): AttachmentRecord {
    if (!fs.existsSync(sourceFilePath)) {
      throw new Error('Không tìm thấy tệp đính kèm nguồn.')
    }
    const filename = path.basename(sourceFilePath)
    const safeName = `${Date.now()}-${filename.replace(/[^a-zA-Z0-9._-]/g, '_')}`
    const customerDir = path.join(this.appDb.attachmentsDir, String(customerId))
    fs.mkdirSync(customerDir, { recursive: true })
    const storedPath = path.join(customerDir, safeName)
    fs.copyFileSync(sourceFilePath, storedPath)

    const createdAt = new Date().toISOString()
    try {
      return this.appDb.runTransaction(() => {
        this.appDb.raw.run(
          `INSERT INTO attachments (customer_id, filename, stored_path, created_at)
           VALUES (?, ?, ?, ?)`,
          [customerId, filename, storedPath, createdAt]
        )
        return {
          id: lastInsertRowId(this.appDb),
          customerId,
          filename,
          storedPath,
          createdAt
        }
      })
    } catch (error) {
      fs.rmSync(storedPath, { force: true })
      throw error
    }
  }

  public getAttachment(attachmentId: number): AttachmentRecord | null {
    const row = queryOne(
      this.appDb,
      'SELECT id, customer_id, filename, stored_path, created_at FROM attachments WHERE id = ?',
      [attachmentId]
    )
    if (!row) return null
    return {
      id: Number(row.id),
      customerId: Number(row.customer_id),
      filename: String(row.filename),
      storedPath: String(row.stored_path),
      createdAt: String(row.created_at)
    }
  }

  public deleteAttachment(attachmentId: number): void {
    const existing = this.getAttachment(attachmentId)
    if (!existing) return
    this.appDb.runTransaction(() => {
      this.appDb.raw.run('DELETE FROM attachments WHERE id = ?', [attachmentId])
    })
    const resolvedDir = path.resolve(this.appDb.attachmentsDir)
    const resolvedFile = path.resolve(existing.storedPath)
    if (resolvedFile.startsWith(resolvedDir + path.sep) && fs.existsSync(resolvedFile)) {
      fs.rmSync(resolvedFile, { force: true })
    }
  }

  public addInteraction(input: CreateInteractionInput): InteractionRecord {
    const createdAt = new Date().toISOString()
    return this.appDb.runTransaction(() => {
      this.appDb.raw.run(
        `INSERT INTO interactions
         (so_hd, date, channel, result_code, promise_amount, promise_date, content, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          input.soHd,
          input.date,
          input.channel.trim(),
          input.resultCode.trim(),
          input.promiseAmount,
          input.promiseDate,
          input.content.trim(),
          createdAt
        ]
      )
      return {
        id: lastInsertRowId(this.appDb),
        ...input,
        channel: input.channel.trim(),
        resultCode: input.resultCode.trim(),
        content: input.content.trim(),
        createdAt
      }
    })
  }

  public updateInteraction(input: UpdateInteractionInput): InteractionRecord {
    return this.appDb.runTransaction(() => {
      this.appDb.raw.run(
        `UPDATE interactions
         SET date = ?, channel = ?, result_code = ?, promise_amount = ?, promise_date = ?, content = ?
         WHERE id = ? AND so_hd = ?`,
        [
          input.date,
          input.channel.trim(),
          input.resultCode.trim(),
          input.promiseAmount,
          input.promiseDate,
          input.content.trim(),
          input.id,
          input.soHd
        ]
      )
      const row = queryOne(
        this.appDb,
        `SELECT id, so_hd, date, channel, result_code, promise_amount, promise_date, content, created_at
         FROM interactions WHERE id = ?`,
        [input.id]
      )
      if (!row) {
        throw new Error('Không tìm thấy nhật ký tác động cần cập nhật.')
      }
      return {
        id: Number(row.id),
        soHd: String(row.so_hd),
        date: String(row.date),
        channel: String(row.channel),
        resultCode: String(row.result_code),
        promiseAmount: row.promise_amount !== null ? Number(row.promise_amount) : null,
        promiseDate: row.promise_date !== null ? String(row.promise_date) : null,
        content: String(row.content),
        createdAt: String(row.created_at)
      }
    })
  }

  public deleteInteraction(id: number): void {
    this.appDb.runTransaction(() => {
      this.appDb.raw.run('DELETE FROM interactions WHERE id = ?', [id])
    })
  }

  public listSavedFilters(): SavedFilterRecord[] {
    return queryAll(
      this.appDb,
      'SELECT id, name, json, created_at FROM saved_filters ORDER BY created_at DESC, id DESC'
    ).map((r) => ({
      id: Number(r.id),
      name: String(r.name),
      filter: JSON.parse(String(r.json)) as ContractFilter,
      createdAt: String(r.created_at)
    }))
  }

  public saveFilter(name: string, filter: ContractFilter): SavedFilterRecord {
    const trimmed = name.trim()
    if (!trimmed) {
      throw new Error('Tên bộ lọc không được để trống.')
    }
    const createdAt = new Date().toISOString()
    return this.appDb.runTransaction(() => {
      this.appDb.raw.run(
        'INSERT INTO saved_filters (name, json, created_at) VALUES (?, ?, ?)',
        [trimmed, JSON.stringify(filter), createdAt]
      )
      return {
        id: lastInsertRowId(this.appDb),
        name: trimmed,
        filter,
        createdAt
      }
    })
  }

  public deleteSavedFilter(id: number): void {
    this.appDb.runTransaction(() => {
      this.appDb.raw.run('DELETE FROM saved_filters WHERE id = ?', [id])
    })
  }

  public deleteBatch(batchId: number): void {
    this.appDb.runTransaction(() => {
      const affected = queryAll<{ so_hd: string }>(
        this.appDb,
        `SELECT DISTINCT so_hd FROM contract_snapshots WHERE batch_id = ?
         UNION
         SELECT so_hd FROM contracts WHERE first_batch_id = ? OR last_batch_id = ?`,
        [batchId, batchId, batchId]
      ).map((r) => String(r.so_hd))

      // Delete snapshots belonging to this batch first
      this.appDb.raw.run('DELETE FROM contract_snapshots WHERE batch_id = ?', [batchId])

      const latestRemainingBatch = queryOne<{ id: number }>(
        this.appDb,
        'SELECT id FROM batches WHERE id <> ? ORDER BY imported_at DESC, id DESC LIMIT 1',
        [batchId]
      )
      const latestRemainingId = latestRemainingBatch ? Number(latestRemainingBatch.id) : null

      for (const soHd of affected) {
        const remainingSnapshots = queryAll<{ batch_id: number; bank_data: string }>(
          this.appDb,
          `SELECT s.batch_id, s.bank_data
           FROM contract_snapshots s
           INNER JOIN batches b ON b.id = s.batch_id
           WHERE s.so_hd = ?
           ORDER BY b.imported_at ASC, b.id ASC`,
          [soHd]
        )

        if (remainingSnapshots.length === 0) {
          this.appDb.raw.run('DELETE FROM contracts WHERE so_hd = ?', [soHd])
        } else {
          const firstBatchId = Number(remainingSnapshots[0].batch_id)
          const latestSnap = remainingSnapshots[remainingSnapshots.length - 1]
          const lastBatchId = Number(latestSnap.batch_id)
          const bankData = parseBankData(String(latestSnap.bank_data))
          const indexed = extractIndexedFields(bankData)
          const status: ContractStatus =
            latestRemainingId !== null && lastBatchId === latestRemainingId
              ? 'dang_xu_ly'
              : 'khong_con_trong_dot_moi'

          this.appDb.raw.run(
            `UPDATE contracts
             SET bank_data = ?, first_batch_id = ?, last_batch_id = ?, status = ?,
                 ten_kh = ?, cccd = ?, sdt_kh = ?, tong_no = ?, no_goc = ?, dpd = ?,
                 khu_vuc = ?, port = ?, ngan_hang = ?, tinh_trang_tac_dong = ?,
                 ngay_hen_tt = ?, so_tien_hen = ?
             WHERE so_hd = ?`,
            [
              JSON.stringify(bankData),
              firstBatchId,
              lastBatchId,
              status,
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
              soHd
            ]
          )
        }
      }

      // Update status of remaining contracts if the deleted batch was the newest
      if (latestRemainingId !== null) {
        this.appDb.raw.run(
          `UPDATE contracts
           SET status = CASE WHEN last_batch_id = ? THEN 'dang_xu_ly' ELSE 'khong_con_trong_dot_moi' END`,
          [latestRemainingId]
        )
      }

      // Remove customers who have no remaining contracts
      this.appDb.raw.run(
        'DELETE FROM customers WHERE NOT EXISTS (SELECT 1 FROM contracts c WHERE c.customer_id = customers.id)'
      )

      // Finally remove the batch row
      this.appDb.raw.run('DELETE FROM batches WHERE id = ?', [batchId])
    })
  }
}
