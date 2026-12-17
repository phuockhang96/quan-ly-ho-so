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
  getPathForFile: (file: File) => webUtils.getPathForFile(file)
}

contextBridge.exposeInMainWorld('api', api)
