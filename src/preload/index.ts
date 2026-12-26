import { contextBridge, ipcRenderer, webUtils } from 'electron'
import type { DesktopApi } from '@shared/types'

const api: DesktopApi & { getPathForFile: (file: File) => string } = {
  selectExcelFile: () => ipcRenderer.invoke('dialog:selectExcelFile'),
  inspectExcelFile: (filePath) => ipcRenderer.invoke('import:inspectExcel', filePath),
  importExcelFile: (params) => ipcRenderer.invoke('import:execute', params),
  listContracts: (filter) => ipcRenderer.invoke('contracts:list', filter),
  setPotentialContract: (params) => ipcRenderer.invoke('contracts:setPotential', params),
  getPotentialCount: () => ipcRenderer.invoke('contracts:potentialCount'),
  getFilterFacets: () => ipcRenderer.invoke('contracts:facets'),
  getCustomerDetail: (soHd) => ipcRenderer.invoke('customers:detail', soHd),
  saveCustomerUpdate: (params) => ipcRenderer.invoke('customers:saveUpdate', params),
  saveContractFacebookLinks: (params) => ipcRenderer.invoke('contracts:saveFacebookLinks', params),
  addNote: (params) => ipcRenderer.invoke('notes:add', params),
  deleteNote: (noteId) => ipcRenderer.invoke('notes:delete', noteId),
  pickAndAddAttachment: (customerId) => ipcRenderer.invoke('attachments:pickAndAdd', customerId),
  openAttachment: (attachmentId) => ipcRenderer.invoke('attachments:open', attachmentId),
  deleteAttachment: (attachmentId) => ipcRenderer.invoke('attachments:delete', attachmentId),
  addInteraction: (input) => ipcRenderer.invoke('interactions:add', input),
  updateInteraction: (input) => ipcRenderer.invoke('interactions:update', input),
  deleteInteraction: (id) => ipcRenderer.invoke('interactions:delete', id),
  listSavedFilters: () => ipcRenderer.invoke('filters:list'),
  saveFilter: (params) => ipcRenderer.invoke('filters:save', params),
  deleteSavedFilter: (id) => ipcRenderer.invoke('filters:delete', id),
  exportFilteredContracts: (filter) => ipcRenderer.invoke('contracts:export', filter),
  listBatches: () => ipcRenderer.invoke('batches:list'),
  deleteBatch: (batchId) => ipcRenderer.invoke('batches:delete', batchId),
  getAppInfo: () => ipcRenderer.invoke('app:info'),
  listLookupRecords: (module) => ipcRenderer.invoke('lookups:list', module),
  getLookupStats: (module) => ipcRenderer.invoke('lookups:stats', module),
  addLookupSubject: (input) => ipcRenderer.invoke('lookups:add', input),
  saveLookupResult: (input) => ipcRenderer.invoke('lookups:saveResult', input),
  retryLookupRecord: (recordId) => ipcRenderer.invoke('lookups:retry', recordId),
  deleteLookupRecord: (recordId) => ipcRenderer.invoke('lookups:delete', recordId),
  clearLookupRecords: (module) => ipcRenderer.invoke('lookups:clear', module),
  getLookupHistory: (recordId) => ipcRenderer.invoke('lookups:history', recordId),
  downloadLookupTemplate: (module) => ipcRenderer.invoke('lookups:downloadTemplate', module),
  importLookupXlsx: (module) => ipcRenderer.invoke('lookups:importXlsx', module),
  importLookupDatabase: (module) => ipcRenderer.invoke('lookups:importDatabase', module),
  exportLookupXlsx: (module) => ipcRenderer.invoke('lookups:exportXlsx', module),
  compareBHYTResults: () => ipcRenderer.invoke('lookups:compareBHYT'),
  fillLookupForm: (input) => ipcRenderer.invoke('lookups:fillForm', input),
  readLookupResult: (input) => ipcRenderer.invoke('lookups:readResult', input),
  startLookupQueue: module => ipcRenderer.invoke('lookups:startQueue', module),
  getLookupQueueStates: () => ipcRenderer.invoke('lookups:getQueueStates'),
  retryLookupQueue: module => ipcRenderer.invoke('lookups:retryQueue', module),
  onMstChanged: callback => {
    const listener = (_event: Electron.IpcRendererEvent, subjectKey: string): void => callback(subjectKey)
    ipcRenderer.on('contracts:mstChanged', listener)
    return () => ipcRenderer.removeListener('contracts:mstChanged', listener)
  },
  onLookupQueueState: callback => {
    const listener = (_event: Electron.IpcRendererEvent, module: Parameters<typeof callback>[0], state: Parameters<typeof callback>[1]): void => callback(module, state)
    ipcRenderer.on('lookups:queueState', listener)
    return () => ipcRenderer.removeListener('lookups:queueState', listener)
  },
  stopLookupQueue: module => ipcRenderer.invoke('lookups:stopQueue', module),
  showWorkspace: (workspaceId, bounds) => ipcRenderer.invoke('workspace:show', workspaceId, bounds),
  resizeWorkspace: (workspaceId, bounds) => ipcRenderer.invoke('workspace:resize', workspaceId, bounds),
  hideWorkspace: (workspaceId) => ipcRenderer.invoke('workspace:hide', workspaceId),
  setWorkspaceVisible: (workspaceId, visible) => ipcRenderer.invoke('workspace:setVisible', workspaceId, visible),
  navigateWorkspace: (workspaceId, url) => ipcRenderer.invoke('workspace:navigate', workspaceId, url),
  workspaceGoBack: (workspaceId) => ipcRenderer.invoke('workspace:goBack', workspaceId),
  workspaceGoForward: (workspaceId) => ipcRenderer.invoke('workspace:goForward', workspaceId),
  workspaceReload: (workspaceId) => ipcRenderer.invoke('workspace:reload', workspaceId),
  openZaloExtensionTool: (tool) => ipcRenderer.invoke('zalo:openExtensionTool', tool),
  onWorkspaceState: (callback) => {
    const listener = (_event: Electron.IpcRendererEvent, state: Parameters<typeof callback>[0]): void =>
      callback(state)
    ipcRenderer.on('workspace:state', listener)
    return () => ipcRenderer.removeListener('workspace:state', listener)
  },
  mailerGetState: () => ipcRenderer.invoke('mailer:getState'),
  mailerSaveAccount: (input) => ipcRenderer.invoke('mailer:saveAccount', input),
  mailerToggleAccount: (params) => ipcRenderer.invoke('mailer:toggleAccount', params),
  mailerDeleteAccount: (accountId) => ipcRenderer.invoke('mailer:deleteAccount', accountId),
  mailerTestAccount: (input) => ipcRenderer.invoke('mailer:testAccount', input),
  mailerPickAndImportRecipients: (replaceExisting) =>
    ipcRenderer.invoke('mailer:pickAndImportRecipients', replaceExisting),
  mailerImportRecipientsFromPath: (params) =>
    ipcRenderer.invoke('mailer:importRecipientsFromPath', params),
  mailerExportSampleExcel: () => ipcRenderer.invoke('mailer:exportSampleExcel'),
  mailerUpsertRecipient: (payload) => ipcRenderer.invoke('mailer:upsertRecipient', payload),
  mailerDeleteRecipients: (ids) => ipcRenderer.invoke('mailer:deleteRecipients', ids),
  mailerClearRecipients: () => ipcRenderer.invoke('mailer:clearRecipients'),
  mailerSaveTemplate: (payload) => ipcRenderer.invoke('mailer:saveTemplate', payload),
  mailerPreviewEmail: (payload) => ipcRenderer.invoke('mailer:previewEmail', payload),
  mailerStartSending: (payload) => ipcRenderer.invoke('mailer:startSending', payload),
  mailerTogglePause: () => ipcRenderer.invoke('mailer:togglePause'),
  mailerCancelSending: () => ipcRenderer.invoke('mailer:cancelSending'),
  mailerCheckBouncesNow: () => ipcRenderer.invoke('mailer:checkBouncesNow'),
  mailerGetSendStatus: () => ipcRenderer.invoke('mailer:getSendStatus'),
  mailerExportReport: () => ipcRenderer.invoke('mailer:exportReport'),
  getPathForFile: (file: File) => webUtils.getPathForFile(file)
}

contextBridge.exposeInMainWorld('api', api)
