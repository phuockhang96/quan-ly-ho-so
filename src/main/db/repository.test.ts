import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import ExcelJS from 'exceljs'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { BANK_COLUMNS, type CustomerUpdateField } from '@shared/columns'
import { AppDatabase } from './database'
import { RecordsRepository } from './repository'
import { importExcelBatch } from '../import/importer'
import { exportContractsToExcel } from '../import/exporter'
import { LookupRepository } from '../lookups/repository'

async function createBatchXlsx(
  filePath: string,
  rows: Array<Record<string, string | number | null>>
): Promise<void> {
  const wb = new ExcelJS.Workbook()
  const ws = wb.addWorksheet('Data')
  ws.addRow([...BANK_COLUMNS])
  for (const r of rows) {
    ws.addRow(BANK_COLUMNS.map((c) => (c in r ? r[c] : null)))
  }
  await wb.xlsx.writeFile(filePath)
}

describe('AppDatabase & RecordsRepository', () => {
  let tmpDir: string
  let appDb: AppDatabase
  let repo: RecordsRepository

  beforeEach(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'qlhs-repo-test-'))
    appDb = await AppDatabase.open(path.join(tmpDir, 'userData'))
    repo = new RecordsRepository(appDb)
  })

  afterEach(() => {
    appDb.close()
    fs.rmSync(tmpDir, { recursive: true, force: true })
  })

  it('fills CC NEW from exact 12-digit MST results for the matching original ID only', async () => {
    const f1 = path.join(tmpDir, 'cc-new.xlsx')
    const originalId = '001000001'
    const ccNew = '000000000001'
    await createBatchXlsx(f1, [
      { 'SỐ HĐ': 'A', 'TÊN KH': 'Test A', 'CMND/CCCD': originalId, 'CC NEW': 'old', 'CCCD NEW': 'keep' },
      { 'SỐ HĐ': 'B', 'TÊN KH': 'Test A', 'CMND/CCCD': originalId },
      { 'SỐ HĐ': 'C', 'TÊN KH': 'Test C', 'CMND/CCCD': '001000002', 'CC NEW': 'original' },
      { 'SỐ HĐ': 'D', 'TÊN KH': 'Test D', 'CMND/CCCD': '001000003' },
      { 'SỐ HĐ': 'E', 'TÊN KH': 'Test E', 'CMND/CCCD': '001000004' },
      { 'SỐ HĐ': 'F', 'TÊN KH': 'Test F', 'CMND/CCCD': '001000005' }
    ])
    const lookup = new LookupRepository(appDb)
    // An existing result saved before the bank file was imported also works.
    const a = lookup.add({ module: 'mst', subjectKey: originalId })
    lookup.saveResult({ recordId: a.id, resultPrimary: ccNew })
    await importExcelBatch(appDb, { filePath: f1, label: 'Synthetic' })
    const save = (module: 'mst' | 'gdt' | 'bhyt', subjectKey: string, resultPrimary: string) => {
      lookup.saveResult({ recordId: lookup.add({ module, subjectKey }).id, resultPrimary })
    }
    save('mst', '001000002', '1234567890')
    save('mst', '001000003', '1234567890123')
    save('mst', '001000004', '12345678901X')
    save('gdt', '001000005', '000000000005')
    save('bhyt', '001000005', '000000000006')
    const rows = repo.listContracts()
    expect(rows.map(r => r.bankData['CC NEW'] ?? null)).toEqual([ccNew, ccNew, 'original', null, null, null])
    const detail = repo.getCustomerDetail('A')!
    expect(detail.activeContract.bankData['CC NEW']).toBe(ccNew)
    expect(detail.activeContract.bankData['CCCD NEW']).toBe('keep')
    expect(detail.activeContract.cccd).toBe(originalId)
    expect(detail.contracts.map(c => c.bankData['CC NEW'])).toEqual([ccNew, ccNew])
    expect(detail.snapshots[0].bankData['CC NEW']).toBe('old')
    expect(repo.listContracts({ search: ccNew }).map(c => c.soHd)).toEqual(['A', 'B'])
    // A newly saved result is visible without reimporting the hồ sơ.
    save('mst', '001000005', '000000000005')
    expect(repo.getCustomerDetail('F')!.activeContract.bankData['CC NEW']).toBe('000000000005')
    const file = path.join(tmpDir, 'export.xlsx')
    await exportContractsToExcel(repo.listContracts(), file)
    const exported = new ExcelJS.Workbook()
    await exported.xlsx.readFile(file)
    expect(exported.worksheets[0].getRow(2).getCell(BANK_COLUMNS.indexOf('CC NEW') + 1).value).toBe(ccNew)
    // Results are saved in SQLite and are available after restarting.
    appDb.close()
    appDb = await AppDatabase.open(path.join(tmpDir, 'userData'))
    repo = new RecordsRepository(appDb)
    expect(repo.getCustomerDetail('A')!.activeContract.bankData['CC NEW']).toBe(ccNew)
  })

  it('prunes backups to keep at most 10 files', () => {
    for (let i = 0; i < 13; i++) {
      const file = path.join(
        appDb.backupsDir,
        `data-20270101-000000-${String(i).padStart(3, '0')}.db`
      )
      fs.writeFileSync(file, 'placeholder')
    }
    appDb.createBackup()
    const files = fs.readdirSync(appDb.backupsDir).filter((f) => f.endsWith('.db'))
    expect(files.length).toBeLessThanOrEqual(10)
  })

  it('supports multi-condition filtering, Vietnamese search, facets, and saved filters', async () => {
    const f1 = path.join(tmpDir, 'b1.xlsx')
    await createBatchXlsx(f1, [
      {
        'SỐ HĐ': 'HD-100',
        'TÊN KH': 'Nguyễn Đặng Hương',
        'CMND/CCCD': '079090001111',
        'SĐT KH': '0901000111',
        'TỔNG NỢ': 15000000,
        DPD: 120,
        'KHU VỰC': 'HCM',
        PORT: 'PORT-A',
        'NGÂN HÀNG': 'VP',
        'TÌNH TRẠNG TÁC ĐỘNG': 'Hứa thanh toán'
      },
      {
        'SỐ HĐ': 'HD-200',
        'TÊN KH': 'Đỗ Văn Sơn',
        'CMND/CCCD': '079090002222',
        'SĐT KH': '0912000222',
        'TỔNG NỢ': 4000000,
        DPD: 25,
        'KHU VỰC': 'HN',
        PORT: 'PORT-B',
        'NGÂN HÀNG': 'FE',
        'TÌNH TRẠNG TÁC ĐỘNG': 'Không liên lạc được'
      }
    ])
    const b1 = await importExcelBatch(appDb, { filePath: f1, label: 'Tháng 01/2027' })

    expect(repo.listContracts({ search: 'dang huong' })).toHaveLength(1)
    expect(repo.listContracts({ search: '0912000222' })[0].soHd).toBe('HD-200')
    expect(repo.listContracts({ dpdMin: 100, dpdMax: 200 })).toHaveLength(1)
    expect(repo.listContracts({ tongNoMin: 1000000, tongNoMax: 5000000 })).toHaveLength(1)
    expect(repo.listContracts({ khuVuc: 'HCM', port: 'PORT-A', nganHang: 'VP' })).toHaveLength(1)
    expect(
      repo.listContracts({ batchId: b1.batchId, tinhTrangTacDong: 'Hứa thanh toán' })
    ).toHaveLength(1)

    const facets = repo.getFilterFacets()
    expect(facets.khuVuc).toEqual(['HCM', 'HN'])
    expect(facets.nganHang).toEqual(['FE', 'VP'])

    const saved = repo.saveFilter('Nợ cao HCM', { khuVuc: 'HCM', dpdMin: 90 })
    expect(repo.listSavedFilters()).toHaveLength(1)
    expect(repo.listSavedFilters()[0].name).toBe('Nợ cao HCM')
    repo.deleteSavedFilter(saved.id)
    expect(repo.listSavedFilters()).toHaveLength(0)
  })

  it('manages allowed customer updates, notes, attachments, and interactions CRUD', async () => {
    const f1 = path.join(tmpDir, 'b1.xlsx')
    await createBatchXlsx(f1, [
      { 'SỐ HĐ': 'HD-500', 'TÊN KH': 'Vũ Thanh Hải', 'TỔNG NỢ': 6000000, DPD: 40 }
    ])
    await importExcelBatch(appDb, { filePath: f1, label: 'Tháng 01/2027' })

    const detail = repo.getCustomerDetail('HD-500')!
    const customerId = detail.customer.id

    const upd = repo.saveCustomerUpdate(customerId, 'de_xuat_tra_no', 'Xin góp 1 triệu/tháng')
    expect(upd.source).toBe('khach_hang_cung_cap')

    expect(() =>
      repo.saveCustomerUpdate(customerId, 'bhxh_info' as CustomerUpdateField, 'invalid')
    ).toThrow()

    const note = repo.addNote(customerId, 'Đã gửi lịch trả góp')
    expect(repo.getCustomerDetail('HD-500')!.notes).toHaveLength(1)
    repo.deleteNote(note.id)
    expect(repo.getCustomerDetail('HD-500')!.notes).toHaveLength(0)

    const sampleDoc = path.join(tmpDir, 'bien-lai.txt')
    fs.writeFileSync(sampleDoc, 'noi dung bien lai')
    const att = repo.addAttachment(customerId, sampleDoc)
    expect(fs.existsSync(att.storedPath)).toBe(true)
    expect(repo.getAttachment(att.id)?.filename).toBe('bien-lai.txt')
    repo.deleteAttachment(att.id)
    expect(fs.existsSync(att.storedPath)).toBe(false)

    const inter = repo.addInteraction({
      soHd: 'HD-500',
      date: '2027-01-10',
      channel: 'Điện thoại',
      resultCode: 'PTP',
      promiseAmount: 1000000,
      promiseDate: '2027-01-20',
      content: 'Khách hẹn đóng 1tr'
    })
    const updatedInter = repo.updateInteraction({
      id: inter.id,
      soHd: 'HD-500',
      date: '2027-01-10',
      channel: 'Điện thoại',
      resultCode: 'PTP',
      promiseAmount: 1500000,
      promiseDate: '2027-01-25',
      content: 'Điều chỉnh hẹn đóng 1.5tr'
    })
    expect(updatedInter.promiseAmount).toBe(1500000)
    expect(repo.getCustomerDetail('HD-500')!.interactions).toHaveLength(1)
    repo.deleteInteraction(inter.id)
    expect(repo.getCustomerDetail('HD-500')!.interactions).toHaveLength(0)
  })

  it('reverts snapshots and cleans orphan contracts when deleting a batch', async () => {
    const f1 = path.join(tmpDir, 'b1.xlsx')
    const f2 = path.join(tmpDir, 'b2.xlsx')
    await createBatchXlsx(f1, [
      { 'SỐ HĐ': 'HD-A', 'TÊN KH': 'Khách A', 'TỔNG NỢ': 10000000, DPD: 30 },
      { 'SỐ HĐ': 'HD-B', 'TÊN KH': 'Khách B', 'TỔNG NỢ': 5000000, DPD: 20 }
    ])
    await createBatchXlsx(f2, [
      { 'SỐ HĐ': 'HD-A', 'TÊN KH': 'Khách A', 'TỔNG NỢ': 9000000, DPD: 60 },
      { 'SỐ HĐ': 'HD-C', 'TÊN KH': 'Khách C', 'TỔNG NỢ': 7000000, DPD: 10 }
    ])

    const b1 = await importExcelBatch(appDb, { filePath: f1, label: 'Tháng 01/2027' })
    const b2 = await importExcelBatch(appDb, { filePath: f2, label: 'Tháng 02/2027' })

    expect(repo.getCustomerDetail('HD-B')!.activeContract.status).toBe('khong_con_trong_dot_moi')
    expect(repo.getCustomerDetail('HD-A')!.activeContract.tongNo).toBe(9000000)

    repo.deleteBatch(b2.batchId)
    expect(repo.listBatches().map((b) => b.id)).toEqual([b1.batchId])
    expect(repo.getCustomerDetail('HD-C')).toBeNull()
    expect(repo.getCustomerDetail('HD-A')!.activeContract.tongNo).toBe(10000000)
    expect(repo.getCustomerDetail('HD-B')!.activeContract.status).toBe('dang_xu_ly')

    // Reopen persisted DB from disk to verify atomic persistence
    appDb.close()
    appDb = await AppDatabase.open(path.join(tmpDir, 'userData'))
    repo = new RecordsRepository(appDb)
    expect(repo.listContracts()).toHaveLength(2)
  })

  it('adds, filters, counts, and removes contracts in the potential list', async () => {
    const f1 = path.join(tmpDir, 'p1.xlsx')
    await createBatchXlsx(f1, [
      { 'SỐ HĐ': 'HD-P1', 'TÊN KH': 'Khách Tiềm Năng 1', 'TỔNG NỢ': 8000000, DPD: 15 },
      { 'SỐ HĐ': 'HD-P2', 'TÊN KH': 'Khách Thường 2', 'TỔNG NỢ': 5000000, DPD: 40 }
    ])
    await importExcelBatch(appDb, { filePath: f1, label: 'Tháng 01/2027' })

    expect(repo.countPotentialContracts()).toBe(0)
    expect(repo.listContracts({ onlyPotential: true })).toHaveLength(0)

    const added = repo.setPotentialContract('HD-P1', true)
    expect(added.isPotential).toBe(true)
    expect(added.potentialCount).toBe(1)
    expect(repo.getFilterFacets().potentialCount).toBe(1)

    const potentialRows = repo.listContracts({ onlyPotential: true })
    expect(potentialRows).toHaveLength(1)
    expect(potentialRows[0].soHd).toBe('HD-P1')
    expect(potentialRows[0].isPotential).toBe(true)
    expect(repo.getCustomerDetail('HD-P1')!.activeContract.isPotential).toBe(true)

    const removed = repo.setPotentialContract('HD-P1', false)
    expect(removed.isPotential).toBe(false)
    expect(removed.potentialCount).toBe(0)
    expect(repo.listContracts({ onlyPotential: true })).toHaveLength(0)
  })
})
