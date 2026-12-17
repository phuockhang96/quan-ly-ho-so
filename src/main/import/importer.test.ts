import fs from 'node:fs'
import { builtinModules } from 'node:module'
import os from 'node:os'
import path from 'node:path'
import ExcelJS from 'exceljs'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { BANK_COLUMNS, matchBankColumn } from '@shared/columns'
import { AppDatabase } from '../db/database'
import { RecordsRepository } from '../db/repository'
import { exportContractsToExcel } from './exporter'
import { importExcelBatch, inspectExcelFile } from './importer'
import {
  excelSerialToYmd,
  extractPrimitiveCellValue,
  normalizePhoneValue,
  parseDateValue,
  parseMoneyValue
} from './parser'

async function writeSyntheticWorkbook(
  filePath: string,
  headers: string[],
  rows: Array<Array<string | number | Date | null>>
): Promise<void> {
  const wb = new ExcelJS.Workbook()
  const ws = wb.addWorksheet('Sheet1')
  ws.addRow(headers)
  for (const row of rows) {
    ws.addRow(row)
  }
  await wb.xlsx.writeFile(filePath)
}

function makeFullRow(
  overrides: Record<string, string | number | Date | null>
): Array<string | number | Date | null> {
  return BANK_COLUMNS.map((col) => (col in overrides ? overrides[col] : null))
}

describe('Excel parser utilities', () => {
  it('matches normalized Vietnamese headers case-insensitively and ignores extra spaces', () => {
    expect(matchBankColumn('  số   hđ  ')).toBe('SỐ HĐ')
    expect(matchBankColumn('GỐC + 10% LÃI')).toBe('GỐC + 10% Lãi')
    expect(matchBankColumn('TÌNH  TRẠNG   TÁC ĐỘNG')).toBe('TÌNH TRẠNG TÁC ĐỘNG')
    expect(matchBankColumn('CỘT KHÔNG TỒN TẠI')).toBeNull()
  })

  it('parses Excel serial numbers, Date objects, and dd/mm/yyyy strings', () => {
    expect(excelSerialToYmd(45321)).toBe('2024-01-30')
    expect(parseDateValue(45321)).toBe('2024-01-30')
    expect(parseDateValue('45321')).toBe('2024-01-30')
    expect(parseDateValue(new Date(Date.UTC(2026, 4, 15)))).toBe('2026-05-15')
    expect(parseDateValue('15/05/2026')).toBe('2026-05-15')
    expect(parseDateValue('5-1-2025')).toBe('2025-01-05')
    expect(parseDateValue('2026-12-01')).toBe('2026-12-01')
    expect(parseDateValue('invalid-text')).toBe('invalid-text')
    expect(parseDateValue(null)).toBeNull()
  })

  it('parses Vietnamese and US formatted money values', () => {
    expect(parseMoneyValue(15000000)).toBe(15000000)
    expect(parseMoneyValue('12.500.000')).toBe(12500000)
    expect(parseMoneyValue('12.500.000 đ')).toBe(12500000)
    expect(parseMoneyValue('12,500,000')).toBe(12500000)
    expect(parseMoneyValue('12,500,000.50')).toBe(12500000.5)
    expect(parseMoneyValue('1000,5')).toBe(1000.5)
    expect(parseMoneyValue('VND 25.000.000')).toBe(25000000)
    expect(parseMoneyValue('-')).toBeNull()
    expect(parseMoneyValue(null)).toBeNull()
  })

  it('normalizes Vietnamese phone numbers to 0xxxxxxxxx', () => {
    expect(normalizePhoneValue(901234567)).toBe('0901234567')
    expect(normalizePhoneValue('84912345678')).toBe('0912345678')
    expect(normalizePhoneValue('+84 987 654 321')).toBe('0987654321')
    expect(normalizePhoneValue('090-111-2222')).toBe('0901112222')
    expect(normalizePhoneValue('khong-ro')).toBe('khong-ro')
  })

  it('extracts primitive values from ExcelJS complex cells', () => {
    expect(extractPrimitiveCellValue({ richText: [{ text: 'Nguyễn ' }, { text: 'An' }] })).toBe(
      'Nguyễn An'
    )
    expect(extractPrimitiveCellValue({ formula: 'A1+B1', result: 500 })).toBe(500)
    expect(extractPrimitiveCellValue({ text: 'demo', hyperlink: 'https://example.invalid' })).toBe(
      'demo'
    )
    expect(extractPrimitiveCellValue(true)).toBe('TRUE')
    expect(extractPrimitiveCellValue({ error: '#N/A' })).toBeNull()
  })
})

describe('Excel batch importer & exporter', () => {
  let tmpDir: string
  let appDb: AppDatabase
  let repo: RecordsRepository

  beforeEach(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'qlhs-import-test-'))
    appDb = await AppDatabase.open(path.join(tmpDir, 'userData'))
    repo = new RecordsRepository(appDb)
  })

  afterEach(() => {
    appDb.close()
    fs.rmSync(tmpDir, { recursive: true, force: true })
  })

  it('inspects headers, detects missing/unknown columns, and supports manual mapping', async () => {
    const filePath = path.join(tmpDir, 'custom.xlsx')
    await writeSyntheticWorkbook(
      filePath,
      ['Ma Hop Dong', '  TÊN   KH  ', 'TỔNG NỢ', 'Cot La'],
      [['HD-999', 'Nguyễn Văn A', '5.000.000', 'abc']]
    )

    const inspection = await inspectExcelFile(filePath)
    expect(inspection.needsManualMapping).toBe(true)
    expect(inspection.unknownHeaders).toContain('Ma Hop Dong')
    expect(inspection.unknownHeaders).toContain('Cot La')
    expect(inspection.autoMapping['TÊN   KH']).toBe('TÊN KH')
    expect(inspection.missingColumns).toContain('SỐ HĐ')

    const res = await importExcelBatch(appDb, {
      filePath,
      label: 'Tháng 01/2027',
      columnMapping: {
        ...inspection.autoMapping,
        'Ma Hop Dong': 'SỐ HĐ'
      }
    })
    expect(res.insertedCount).toBe(1)
    expect(res.errorCount).toBe(0)
    const detail = repo.getCustomerDetail('HD-999')
    expect(detail?.activeContract.tenKh).toBe('Nguyễn Văn A')
    expect(detail?.activeContract.tongNo).toBe(5000000)
  })

  it('upserts across two batches, groups by CCCD, records snapshots, marks missing, and reports row errors without PII', async () => {
    const batch1File = path.join(tmpDir, 'batch1.xlsx')
    await writeSyntheticWorkbook(batch1File, [...BANK_COLUMNS], [
      makeFullRow({
        'SỐ HĐ': 'HD-001',
        'TÊN KH': 'Trần Minh An',
        'CMND/CCCD': '001090000001',
        'NGÀY SINH': '10/02/1990',
        'NGÀY GIẢI NGÂN': 45321,
        'NỢ GỐC': '10.000.000',
        'TỔNG NỢ': '12.000.000',
        DPD: 45,
        'KHU VỰC': 'Miền Nam',
        PORT: 'P1',
        'NGÂN HÀNG': 'Bank A',
        'SĐT KH': 901234567
      }),
      makeFullRow({
        'SỐ HĐ': 'HD-002',
        'TÊN KH': 'Trần Minh An',
        'CMND/CCCD': '001090000001',
        'TỔNG NỢ': 8000000,
        DPD: 30,
        'KHU VỰC': 'Miền Nam',
        PORT: 'P1',
        'NGÂN HÀNG': 'Bank A'
      }),
      makeFullRow({
        'SỐ HĐ': 'HD-003',
        'TÊN KH': 'Lê Thị Bình',
        'TỔNG NỢ': 3000000,
        DPD: 15,
        'KHU VỰC': 'Miền Bắc',
        PORT: 'P2',
        'NGÂN HÀNG': 'Bank B'
      }),
      makeFullRow({
        'TÊN KH': 'Bí Mật Không Được In',
        'TỔNG NỢ': 1000000
      }),
      makeFullRow({
        'SỐ HĐ': 'HD-003',
        'TÊN KH': 'Lê Thị Bình',
        'TỔNG NỢ': 3500000
      })
    ])

    const res1 = await importExcelBatch(appDb, {
      filePath: batch1File,
      label: 'Tháng 01/2027'
    })
    expect(res1.insertedCount).toBe(3)
    expect(res1.updatedCount).toBe(0)
    expect(res1.errorCount).toBe(2)
    expect(res1.errors.map((e) => e.rowNumber)).toEqual([5, 6])
    expect(JSON.stringify(res1.errors)).not.toContain('Bí Mật')

    const detail1 = repo.getCustomerDetail('HD-001')
    expect(detail1).not.toBeNull()
    expect(detail1!.contracts.map((c) => c.soHd)).toEqual(['HD-001', 'HD-002'])
    expect(detail1!.activeContract.sdtKh).toBe('0901234567')
    expect(detail1!.activeContract.bankData['NGÀY GIẢI NGÂN']).toBe('2024-01-30')

    repo.saveCustomerUpdate(detail1!.customer.id, 'sdt_moi', '0988777666')
    repo.addNote(detail1!.customer.id, 'Khách đề nghị thanh toán cuối tháng')

    const batch2File = path.join(tmpDir, 'batch2.xlsx')
    await writeSyntheticWorkbook(batch2File, [...BANK_COLUMNS], [
      makeFullRow({
        'SỐ HĐ': 'HD-001',
        'TÊN KH': 'Trần Minh An',
        'CMND/CCCD': '001090000001',
        'NỢ GỐC': 9500000,
        'TỔNG NỢ': 11500000,
        DPD: 75,
        'KHU VỰC': 'Miền Nam',
        PORT: 'P1',
        'NGÂN HÀNG': 'Bank A'
      }),
      makeFullRow({
        'SỐ HĐ': 'HD-004',
        'TÊN KH': 'Phạm Quốc Cường',
        'TỔNG NỢ': 4500000,
        DPD: 20,
        'KHU VỰC': 'Miền Trung',
        PORT: 'P3',
        'NGÂN HÀNG': 'Bank B'
      })
    ])

    const res2 = await importExcelBatch(appDb, {
      filePath: batch2File,
      label: 'Tháng 02/2027'
    })
    expect(res2.insertedCount).toBe(1)
    expect(res2.updatedCount).toBe(1)
    expect(res2.markedMissingCount).toBe(2)

    const updatedDetail = repo.getCustomerDetail('HD-001')!
    expect(updatedDetail.snapshots).toHaveLength(2)
    expect(updatedDetail.snapshots[0].bankData['TỔNG NỢ']).toBe(12000000)
    expect(updatedDetail.snapshots[1].bankData['TỔNG NỢ']).toBe(11500000)
    expect(updatedDetail.updates).toHaveLength(1)
    expect(updatedDetail.notes).toHaveLength(1)

    const dropped = repo.getCustomerDetail('HD-003')!
    expect(dropped.activeContract.status).toBe('khong_con_trong_dot_moi')

    const exportPath = path.join(tmpDir, 'exported.xlsx')
    const filtered = repo.listContracts({ status: 'dang_xu_ly' })
    const exportedCount = await exportContractsToExcel(filtered, exportPath)
    expect(exportedCount).toBe(2)
    const wb = new ExcelJS.Workbook()
    await wb.xlsx.readFile(exportPath)
    expect(wb.worksheets[0].rowCount).toBe(3)
  })

  it('rolls back entire transaction when an error occurs mid-import', async () => {
    const filePath = path.join(tmpDir, 'rollback.xlsx')
    await writeSyntheticWorkbook(filePath, [...BANK_COLUMNS], [
      makeFullRow({
        'SỐ HĐ': 'HD-ROLLBACK',
        'TÊN KH': 'Test Rollback',
        'TỔNG NỢ': 1000000
      })
    ])

    await expect(
      importExcelBatch(appDb, {
        filePath,
        label: 'Tháng 03/2027',
        onBeforeCommit: () => {
          throw new Error('Simulated DB failure')
        }
      })
    ).rejects.toThrow('Simulated DB failure')

    expect(repo.listBatches()).toHaveLength(0)
    expect(repo.listContracts()).toHaveLength(0)
  })

  it('produces self-contained main and preload bundles with zero external npm requires', () => {
    const mainBundle = path.resolve(process.cwd(), 'out/main/index.js')
    const preloadBundle = path.resolve(process.cwd(), 'out/preload/index.js')
    if (!fs.existsSync(mainBundle) || !fs.existsSync(preloadBundle)) {
      return
    }
    const allowed = new Set([
      ...builtinModules,
      ...builtinModules.map((m) => `node:${m}`),
      'electron',
      'sql.js'
    ])
    for (const bundlePath of [mainBundle, preloadBundle]) {
      const code = fs.readFileSync(bundlePath, 'utf8')
      const staticRequires = [...code.matchAll(/\brequire\s*\(\s*['"]([^'"]+)['"]\s*\)/g)].map(
        (m) => m[1]
      )
      const externalDeps = staticRequires.filter((req) => !allowed.has(req))
      expect(externalDeps).toEqual([])
    }
  })
})
