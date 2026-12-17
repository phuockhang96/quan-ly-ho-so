import fs from 'node:fs'
import path from 'node:path'
import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron'
import type { BankColumn, CustomerUpdateField } from '@shared/columns'
import type {
  ContractFilter,
  CreateInteractionInput,
  UpdateInteractionInput
} from '@shared/types'
import type { AppDatabase } from '../db/database'
import { RecordsRepository } from '../db/repository'
import { exportContractsToExcel } from '../import/exporter'
import { importExcelBatch, inspectExcelFile } from '../import/importer'

export function registerIpcHandlers(
  appDb: AppDatabase,
  getMainWindow: () => BrowserWindow | null
): void {
  const repo = new RecordsRepository(appDb)

  ipcMain.handle('dialog:selectExcelFile', async () => {
    const win = getMainWindow()
    const options = {
      title: 'Chọn tệp bảng tính ngân hàng',
      properties: ['openFile'] as Array<'openFile'>,
      filters: [{ name: 'Bảng tính Excel', extensions: ['xlsx'] }]
    }
    const result = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options)
    if (result.canceled || result.filePaths.length === 0) return null
    return result.filePaths[0]
  })

  ipcMain.handle('import:inspectExcel', async (_event, filePath: string) => {
    if (!filePath || typeof filePath !== 'string' || !fs.existsSync(filePath)) {
      throw new Error('Không tìm thấy tệp Excel đã chọn.')
    }
    return inspectExcelFile(filePath)
  })

  ipcMain.handle(
    'import:execute',
    async (
      _event,
      params: {
        filePath: string
        label: string
        columnMapping?: Record<string, BankColumn | null>
      }
    ) => {
      if (!params?.filePath || !fs.existsSync(params.filePath)) {
        throw new Error('Không tìm thấy tệp Excel cần nhập.')
      }
      return importExcelBatch(appDb, params)
    }
  )

  ipcMain.handle('contracts:list', (_event, filter: ContractFilter) => {
    return repo.listContracts(filter ?? {})
  })

  ipcMain.handle(
    'contracts:setPotential',
    (_event, params: { soHd: string; isPotential: boolean }) => {
      return repo.setPotentialContract(params.soHd, Boolean(params.isPotential))
    }
  )

  ipcMain.handle('contracts:potentialCount', () => {
    return repo.countPotentialContracts()
  })

  ipcMain.handle('contracts:facets', () => {
    return repo.getFilterFacets()
  })

  ipcMain.handle('customers:detail', (_event, soHd: string) => {
    if (!soHd || typeof soHd !== 'string') return null
    return repo.getCustomerDetail(soHd)
  })

  ipcMain.handle(
    'customers:saveUpdate',
    (_event, params: { customerId: number; field: CustomerUpdateField; value: string }) => {
      return repo.saveCustomerUpdate(params.customerId, params.field, params.value)
    }
  )

  ipcMain.handle('notes:add', (_event, params: { customerId: number; content: string }) => {
    return repo.addNote(params.customerId, params.content)
  })

  ipcMain.handle('notes:delete', (_event, noteId: number) => {
    repo.deleteNote(noteId)
  })

  ipcMain.handle('attachments:pickAndAdd', async (_event, customerId: number) => {
    const win = getMainWindow()
    const options = {
      title: 'Chọn tệp đính kèm',
      properties: ['openFile'] as Array<'openFile'>
    }
    const result = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options)
    if (result.canceled || result.filePaths.length === 0) return null
    return repo.addAttachment(customerId, result.filePaths[0])
  })

  ipcMain.handle('attachments:open', async (_event, attachmentId: number) => {
    const record = repo.getAttachment(attachmentId)
    if (!record) {
      throw new Error('Không tìm thấy tệp đính kèm.')
    }
    const resolvedDir = path.resolve(appDb.attachmentsDir)
    const resolvedFile = path.resolve(record.storedPath)
    if (!resolvedFile.startsWith(resolvedDir + path.sep) || !fs.existsSync(resolvedFile)) {
      throw new Error('Tệp đính kèm không hợp lệ hoặc đã bị xóa.')
    }
    const openErr = await shell.openPath(resolvedFile)
    if (openErr) {
      throw new Error(`Không mở được tệp đính kèm: ${openErr}`)
    }
  })

  ipcMain.handle('attachments:delete', (_event, attachmentId: number) => {
    repo.deleteAttachment(attachmentId)
  })

  ipcMain.handle('interactions:add', (_event, input: CreateInteractionInput) => {
    return repo.addInteraction(input)
  })

  ipcMain.handle('interactions:update', (_event, input: UpdateInteractionInput) => {
    return repo.updateInteraction(input)
  })

  ipcMain.handle('interactions:delete', (_event, id: number) => {
    repo.deleteInteraction(id)
  })

  ipcMain.handle('filters:list', () => {
    return repo.listSavedFilters()
  })

  ipcMain.handle('filters:save', (_event, params: { name: string; filter: ContractFilter }) => {
    return repo.saveFilter(params.name, params.filter)
  })

  ipcMain.handle('filters:delete', (_event, id: number) => {
    repo.deleteSavedFilter(id)
  })

  ipcMain.handle('contracts:export', async (_event, filter: ContractFilter) => {
    const win = getMainWindow()
    const stamp = new Date().toISOString().slice(0, 10)
    const options = {
      title: 'Xuất danh sách hồ sơ ra Excel',
      defaultPath: `ho-so-${stamp}.xlsx`,
      filters: [{ name: 'Bảng tính Excel', extensions: ['xlsx'] }]
    }
    const saveResult = win
      ? await dialog.showSaveDialog(win, options)
      : await dialog.showSaveDialog(options)
    if (saveResult.canceled || !saveResult.filePath) {
      return { canceled: true }
    }
    const contracts = repo.listContracts(filter ?? {})
    const rowCount = await exportContractsToExcel(contracts, saveResult.filePath)
    return {
      canceled: false,
      filePath: saveResult.filePath,
      rowCount
    }
  })

  ipcMain.handle('batches:list', () => {
    return repo.listBatches()
  })

  ipcMain.handle('batches:delete', (_event, batchId: number) => {
    repo.deleteBatch(batchId)
  })

  ipcMain.handle('app:info', () => {
    return {
      userDataPath: app.getPath('userData'),
      version: app.getVersion()
    }
  })
}
