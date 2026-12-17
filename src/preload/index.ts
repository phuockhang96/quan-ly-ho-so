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
  showZaloWorkspace: (bounds) => ipcRenderer.invoke('zalo:showWorkspace', bounds),
  resizeZaloWorkspace: (bounds) => ipcRenderer.invoke('zalo:resizeWorkspace', bounds),
  hideZaloWorkspace: () => ipcRenderer.invoke('zalo:hideWorkspace'),
  navigateZaloWorkspace: (url) => ipcRenderer.invoke('zalo:navigateWorkspace', url),
  zaloWorkspaceGoBack: () => ipcRenderer.invoke('zalo:goBack'),
  zaloWorkspaceGoForward: () => ipcRenderer.invoke('zalo:goForward'),
  zaloWorkspaceReload: () => ipcRenderer.invoke('zalo:reload'),
  openZaloExtensionTool: (tool) => ipcRenderer.invoke('zalo:openExtensionTool', tool),
  onZaloWorkspaceState: (callback) => {
    const listener = (_event: Electron.IpcRendererEvent, state: Parameters<typeof callback>[0]): void =>
      callback(state)
    ipcRenderer.on('zalo:workspaceState', listener)
    return () => ipcRenderer.removeListener('zalo:workspaceState', listener)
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
