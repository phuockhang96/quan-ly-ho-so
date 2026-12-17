import ExcelJS from 'exceljs'
import { BANK_COLUMNS } from '@shared/columns'
import type { ContractSummary } from '@shared/types'

export async function exportContractsToExcel(
  contracts: ContractSummary[],
  outputPath: string
): Promise<number> {
  const workbook = new ExcelJS.Workbook()
  workbook.created = new Date()
  const sheet = workbook.addWorksheet('Hồ sơ')

  const headers = [...BANK_COLUMNS, 'TRẠNG THÁI HỒ SƠ', 'ĐỢT GẦN NHẤT']
  const headerRow = sheet.addRow(headers)
  headerRow.font = { bold: true }

  for (const contract of contracts) {
    const statusLabel =
      contract.status === 'dang_xu_ly' ? 'Đang xử lý' : 'Không còn trong đợt mới'
    const rowValues = [
      ...BANK_COLUMNS.map((col) => contract.bankData[col] ?? ''),
      statusLabel,
      contract.lastBatchLabel
    ]
    sheet.addRow(rowValues)
  }

  sheet.columns.forEach((col) => {
    col.width = 18
  })

  await workbook.xlsx.writeFile(outputPath)
  return contracts.length
}
