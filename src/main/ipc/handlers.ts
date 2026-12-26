import fs from 'node:fs'
import path from 'node:path'
import { app, BrowserWindow, dialog, ipcMain, safeStorage, shell } from 'electron'
import type { BankColumn, CustomerUpdateField } from '@shared/columns'
import type { SaveMailAccountInput, SendMode } from '@shared/mailerTypes'
import type {
  ContractFilter,
  CreateInteractionInput,
  LookupDraft,
  LookupModule,
  LookupSubjectInput,
  SaveLookupResultInput,
  UpdateInteractionInput
} from '@shared/types'
import type { AppDatabase } from '../db/database'
import { RecordsRepository } from '../db/repository'
import { LookupRepository } from '../lookups/repository'
import { MstQueueRunner } from '../lookups/mstQueue'
import { automatedLookupResult } from '../lookups/lookupResult'
import type { EmbeddedWorkspaceManager } from '../workspaceManager'
import { exportContractsToExcel } from '../import/exporter'
import { importExcelBatch, inspectExcelFile } from '../import/importer'
import { ImapBounceChecker } from '../mailer/bounceChecker'
import { MailerCoordinator } from '../mailer/mailerService'
import {
  exportSampleXlsx,
  exportSendReportCsv,
  exportSendReportXlsx
} from '../mailer/recipientIo'
import { FileCredentialVault, MailerConfigStore } from '../mailer/store'

export function registerIpcHandlers(
  appDb: AppDatabase,
  getMainWindow: () => BrowserWindow | null,
  workspaceManager: EmbeddedWorkspaceManager
): { mailer: MailerCoordinator; lookupQueues: Record<LookupModule, MstQueueRunner<LookupDraft>> } {
  const repo = new RecordsRepository(appDb)
  const lookupRepo = new LookupRepository(appDb)
  const saveLookupResult = (input: SaveLookupResultInput) => {
    const saved = lookupRepo.saveResult(input)
    if (saved.module === 'mst') {
      const win = getMainWindow()
      if (win && !win.isDestroyed() && !win.webContents.isDestroyed()) {
        win.webContents.send('contracts:mstChanged', saved.subjectKey)
      }
    }
    return saved
  }
  const makeQueue = (module: LookupModule): MstQueueRunner<LookupDraft> => new MstQueueRunner<LookupDraft>({
    module,
    records: () => lookupRepo.list(module),
    lookup: async (key, signal, record, progress) => {
      if (module === 'mst') return { resultPrimary: await workspaceManager.searchMst(key, signal) }
      return workspaceManager.searchGuided({ module, subjectKey: key, subjectName: record.subjectName, birthDate: record.birthDate }, signal, progress)
    },
    inspect: (key, record) => workspaceManager.readLookupResult({ module, subjectKey: key, subjectName: record?.subjectName, birthDate: record?.birthDate }),
    save: (id, draft) => { saveLookupResult(automatedLookupResult(lookupRepo.get(id), draft)) },
    retry: (id, reason) => { lookupRepo.retry(id, reason) },
    publish: state => {
      const win = getMainWindow()
      if (win && !win.isDestroyed() && !win.webContents.isDestroyed()) win.webContents.send('lookups:queueState', module, state)
    }
  })
  const lookupQueues = { gdt: makeQueue('gdt'), mst: makeQueue('mst'), bhyt: makeQueue('bhyt') }
  const queueFor = (module: LookupModule): MstQueueRunner<LookupDraft> => {
    if (module !== 'gdt' && module !== 'mst' && module !== 'bhyt') throw new Error('Loại tra cứu không hợp lệ.')
    return lookupQueues[module]
  }
  const assertLookupWritable = (recordId: number): void => {
    const state = queueFor(lookupRepo.get(recordId).module).snapshot()
    if (state.active && state.phase !== 'review') throw new Error('Hàng đợi đang chạy; hãy đợi hoặc dừng trước khi sửa kết quả.')
  }

  const mailerVault = new FileCredentialVault(appDb.userDataDir, safeStorage)
  const mailerStore = new MailerConfigStore(appDb.userDataDir)
  const bounceChecker = new ImapBounceChecker(mailerVault)
  const mailer = new MailerCoordinator(mailerStore, mailerVault, bounceChecker)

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
      const result = await importExcelBatch(appDb, params)
      const mstLookup = lookupRepo.addNineDigitCccdsFromBatch(result.batchId)
      return { ...result, mstLookup }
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

  ipcMain.handle(
    'contracts:saveFacebookLinks',
    (_event, params: { soHd: string; links: string[] }) => {
      return repo.saveContractFacebookLinks(params?.soHd, params?.links)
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

  ipcMain.handle('lookups:list', (_event, module: LookupModule) => lookupRepo.list(module))
  ipcMain.handle('lookups:stats', (_event, module: LookupModule) => lookupRepo.stats(module))
  ipcMain.handle('lookups:add', (_event, input: LookupSubjectInput) => lookupRepo.add(input))
  ipcMain.handle('lookups:saveResult', (_event, input: SaveLookupResultInput) => {
    assertLookupWritable(input.recordId)
    return saveLookupResult(input)
  })
  ipcMain.handle('lookups:retry', (_event, recordId: number) => {
    assertLookupWritable(recordId)
    return lookupRepo.retry(recordId)
  })
  ipcMain.handle('lookups:delete', (_event, recordId: number) => {
    assertLookupWritable(recordId)
    return lookupRepo.delete(recordId)
  })
  ipcMain.handle('lookups:clear', async (_event, module: LookupModule) => {
    if (module !== 'gdt' && module !== 'mst' && module !== 'bhyt') {
      throw new Error('Loại tra cứu không hợp lệ.')
    }
    if (queueFor(module).snapshot().active) throw new Error('Hãy dừng hàng đợi trước khi xóa danh sách.')
    const total = lookupRepo.stats(module).total
    if (!total) return { canceled: false, deleted: 0 }
    const label = { gdt: 'GDT', mst: 'Mã số thuế', bhyt: 'BHYT' }[module]
    const options = {
      type: 'warning' as const,
      title: 'Xóa toàn bộ danh sách ' + label,
      message: 'Bạn có chắc muốn xóa ' + total + ' hồ sơ trong tab ' + label + '?',
      detail: 'Lịch sử kết quả của các hồ sơ này cũng bị xóa. Ứng dụng sẽ tạo bản sao lưu trước khi xóa.',
      buttons: ['Hủy', 'Xóa toàn bộ'],
      defaultId: 0,
      cancelId: 0,
      noLink: true
    }
    const win = getMainWindow()
    const result = win ? await dialog.showMessageBox(win, options) : await dialog.showMessageBox(options)
    if (result.response !== 1) return { canceled: true, deleted: 0 }
    if (queueFor(module).snapshot().active) throw new Error('Hãy dừng hàng đợi trước khi xóa danh sách.')
    return { canceled: false, deleted: lookupRepo.clear(module) }
  })
  ipcMain.handle('lookups:history', (_event, recordId: number) => lookupRepo.history(recordId))

  ipcMain.handle('lookups:readResult', (_event, input: LookupSubjectInput) =>
    workspaceManager.readLookupResult(input)
  )
  ipcMain.handle('lookups:startQueue', (_event, module: LookupModule) => queueFor(module).start())
  ipcMain.handle('lookups:getQueueStates', () => ({
    gdt: lookupQueues.gdt.snapshot(),
    mst: lookupQueues.mst.snapshot(),
    bhyt: lookupQueues.bhyt.snapshot()
  }))
  ipcMain.handle('lookups:stopQueue', (_event, module: LookupModule) => queueFor(module).stop())
  ipcMain.handle('lookups:retryQueue', (_event, module: LookupModule) => queueFor(module).retryManual())

  ipcMain.handle('lookups:compareBHYT', async () => {
    const win = getMainWindow()
    const options = {
      title: 'Xuất các kết quả BHYT khác nhau',
      defaultPath: 'So_Sanh_Khac_Biet.xlsx',
      filters: [{ name: 'Bảng tính Excel', extensions: ['xlsx'] }]
    }
    const result = win ? await dialog.showSaveDialog(win, options) : await dialog.showSaveDialog(options)
    if (result.canceled || !result.filePath) return { canceled: true }
    const comparison = await lookupRepo.exportBHYTDifferences(result.filePath)
    return { canceled: false, filePath: result.filePath, ...comparison }
  })

  ipcMain.handle('lookups:downloadTemplate', async (_event, module: LookupModule) => {
    if (module !== 'gdt' && module !== 'mst' && module !== 'bhyt') {
      throw new Error('Loại tra cứu không hợp lệ.')
    }
    const fileName = 'Mau-' + module.toUpperCase() + '.xlsx'
    const resources = app.isPackaged ? process.resourcesPath : path.resolve(__dirname, '../../resources')
    const win = getMainWindow()
    const options = {
      title: 'Lưu mẫu nhập hồ sơ ' + module.toUpperCase(),
      defaultPath: path.join(app.getPath('downloads'), fileName),
      filters: [{ name: 'Bảng tính Excel', extensions: ['xlsx'] }]
    }
    const result = win ? await dialog.showSaveDialog(win, options) : await dialog.showSaveDialog(options)
    if (result.canceled || !result.filePath) return { canceled: true }
    await fs.promises.copyFile(path.join(resources, 'lookup-templates', fileName), result.filePath)
    return { canceled: false }
  })

  ipcMain.handle('lookups:importXlsx', async (_event, module: LookupModule) => {
    const win = getMainWindow()
    const options = {
      title: 'Chọn bảng tính tra cứu ' + module.toUpperCase(),
      properties: ['openFile'] as Array<'openFile'>,
      filters: [{ name: 'Bảng tính Excel', extensions: ['xlsx'] }]
    }
    const result = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options)
    if (result.canceled || result.filePaths.length === 0) return null
    return lookupRepo.importXlsx(module, result.filePaths[0])
  })

  ipcMain.handle('lookups:importDatabase', async (_event, module: LookupModule) => {
    const win = getMainWindow()
    const options = {
      title: 'Chọn ZIP hoặc SQLite của ' + module.toUpperCase(),
      properties: ['openFile'] as Array<'openFile'>,
      filters: [{ name: 'Dữ liệu cũ', extensions: ['zip', 'db', 'sqlite', 'sqlite3'] }]
    }
    const result = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options)
    if (result.canceled || result.filePaths.length === 0) return null
    return lookupRepo.importLegacyDatabase(module, result.filePaths[0])
  })

  ipcMain.handle('lookups:exportXlsx', async (_event, module: LookupModule) => {
    const win = getMainWindow()
    const options = {
      title: 'Xuất kết quả tra cứu',
      defaultPath: { gdt: 'KET_QUA_GDT.xlsx', mst: 'KQID_Export.xlsx', bhyt: 'KETQUA_Export.xlsx' }[module],
      filters: [{ name: 'Bảng tính Excel', extensions: ['xlsx'] }]
    }
    const result = win ? await dialog.showSaveDialog(win, options) : await dialog.showSaveDialog(options)
    if (result.canceled || !result.filePath) return { canceled: true }
    const rowCount = await lookupRepo.exportXlsx(module, result.filePath)
    return { canceled: false, filePath: result.filePath, rowCount }
  })

  // ------------------------------------------------------------------
  // Standalone Mailer IPC Channels
  // ------------------------------------------------------------------
  ipcMain.handle('mailer:getState', () => mailer.getBootstrapState())

  ipcMain.handle('mailer:saveAccount', (_event, input: SaveMailAccountInput) =>
    mailer.saveAccount(input)
  )

  ipcMain.handle(
    'mailer:toggleAccount',
    (_event, params: { accountId: string; enabled: boolean }) =>
      mailer.toggleAccount(params.accountId, params.enabled)
  )

  ipcMain.handle('mailer:deleteAccount', (_event, accountId: string) =>
    mailer.deleteAccount(accountId)
  )

  ipcMain.handle('mailer:testAccount', (_event, input: SaveMailAccountInput) =>
    mailer.testAccountConnection(input)
  )

  ipcMain.handle(
    'mailer:pickAndImportRecipients',
    async (_event, replaceExisting = true) => {
      const win = getMainWindow()
      const options = {
        title: 'Chọn tệp danh sách người nhận (Excel / CSV)',
        properties: ['openFile'] as Array<'openFile'>,
        filters: [{ name: 'Excel & CSV', extensions: ['xlsx', 'csv'] }]
      }
      const res = win
        ? await dialog.showOpenDialog(win, options)
        : await dialog.showOpenDialog(options)
      if (res.canceled || res.filePaths.length === 0) {
        return { ok: false, canceled: true }
      }
      return mailer.importRecipientsFromPath(res.filePaths[0], replaceExisting)
    }
  )

  ipcMain.handle(
    'mailer:importRecipientsFromPath',
    async (_event, params: { filePath: string; replaceExisting?: boolean }) => {
      if (!params?.filePath || !fs.existsSync(params.filePath)) {
        return { ok: false, error: 'Không tìm thấy tệp đã chọn.' }
      }
      return mailer.importRecipientsFromPath(
        params.filePath,
        params.replaceExisting ?? true
      )
    }
  )

  ipcMain.handle('mailer:exportSampleExcel', async () => {
    const win = getMainWindow()
    const options = {
      title: 'Lưu tệp Excel danh sách mẫu',
      defaultPath: 'mau_danh_sach_gui_mail.xlsx',
      filters: [{ name: 'Bảng tính Excel', extensions: ['xlsx'] }]
    }
    const saveRes = win
      ? await dialog.showSaveDialog(win, options)
      : await dialog.showSaveDialog(options)
    if (saveRes.canceled || !saveRes.filePath) {
      return { ok: false, canceled: true }
    }
    try {
      await exportSampleXlsx(saveRes.filePath)
      return { ok: true, path: saveRes.filePath }
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) }
    }
  })

  ipcMain.handle(
    'mailer:upsertRecipient',
    (
      _event,
      payload: {
        id?: string
        email: string
        fullName: string
        contractNumber: string
        columns: Record<string, string>
      }
    ) => mailer.upsertRecipient(payload)
  )

  ipcMain.handle('mailer:deleteRecipients', (_event, ids: string[]) =>
    mailer.deleteRecipients(ids ?? [])
  )

  ipcMain.handle('mailer:clearRecipients', () => mailer.clearRecipients())

  ipcMain.handle(
    'mailer:saveTemplate',
    (
      _event,
      payload: {
        subject: string
        body: string
        isHtml: boolean
        allowEmptyFallback: boolean
      }
    ) => mailer.saveTemplate(payload)
  )

  ipcMain.handle(
    'mailer:previewEmail',
    (
      _event,
      payload: {
        subject: string
        body: string
        isHtml: boolean
        allowEmptyFallback: boolean
        index: number
      }
    ) => mailer.previewEmail(payload)
  )

  ipcMain.handle(
    'mailer:startSending',
    (
      _event,
      payload: {
        mode: SendMode
        selectedAccountId: string
        delayMinSeconds: number
        delayMaxSeconds: number
        autoCheckBounce: boolean
        retryFailedOnly?: boolean
        template: {
          subject: string
          body: string
          isHtml: boolean
          allowEmptyFallback: boolean
        }
      }
    ) => mailer.startSending(payload)
  )

  ipcMain.handle('mailer:togglePause', () => mailer.togglePause())

  ipcMain.handle('mailer:cancelSending', () => mailer.cancelSending())

  ipcMain.handle('mailer:checkBouncesNow', () => mailer.checkBouncesNow())

  ipcMain.handle('mailer:getSendStatus', () => mailer.getSendStatus())

  ipcMain.handle('mailer:exportReport', async () => {
    const snapshot = mailer.getResultsSnapshot()
    if (snapshot.length === 0) {
      return { ok: false, error: 'Chưa có kết quả gửi để xuất báo cáo.' }
    }
    const win = getMainWindow()
    const stamp = new Date().toISOString().slice(0, 10)
    const options = {
      title: 'Xuất báo cáo gửi email',
      defaultPath: `bao-cao-gui-mail-${stamp}.xlsx`,
      filters: [
        { name: 'Bảng tính Excel', extensions: ['xlsx'] },
        { name: 'CSV UTF-8', extensions: ['csv'] }
      ]
    }
    const saveRes = win
      ? await dialog.showSaveDialog(win, options)
      : await dialog.showSaveDialog(options)
    if (saveRes.canceled || !saveRes.filePath) {
      return { ok: false, canceled: true }
    }
    try {
      if (saveRes.filePath.toLowerCase().endsWith('.csv')) {
        exportSendReportCsv(saveRes.filePath, snapshot)
      } else {
        await exportSendReportXlsx(saveRes.filePath, snapshot)
      }
      return { ok: true, path: saveRes.filePath }
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) }
    }
  })

  return { mailer, lookupQueues }
}
