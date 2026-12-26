import type { BankColumn, BankData, CustomerUpdateField } from './columns'
import type { MailerApi } from './mailerTypes'

export type ContractStatus = 'dang_xu_ly' | 'khong_con_trong_dot_moi'

export interface BatchRecord {
  id: number
  label: string
  filename: string
  importedAt: string
  rowCount: number
}

export interface CustomerRecord {
  id: number
  cccd: string | null
  name: string
  dob: string | null
}

export interface ContractSummary {
  soHd: string
  customerId: number
  tenKh: string
  cccd: string | null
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
  firstBatchId: number
  lastBatchId: number
  lastBatchLabel: string
  status: ContractStatus
  isPotential: boolean
  potentialAddedAt: string | null
  bankData: BankData
}

export interface ContractSnapshotRecord {
  soHd: string
  batchId: number
  batchLabel: string
  importedAt: string
  bankData: BankData
}

export interface CustomerUpdateRecord {
  id: number
  customerId: number
  field: CustomerUpdateField
  value: string
  source: 'khach_hang_cung_cap'
  createdAt: string
}

export interface NoteRecord {
  id: number
  customerId: number
  content: string
  createdAt: string
}

export interface AttachmentRecord {
  id: number
  customerId: number
  filename: string
  storedPath: string
  createdAt: string
}

export interface InteractionRecord {
  id: number
  soHd: string
  date: string
  channel: string
  resultCode: string
  promiseAmount: number | null
  promiseDate: string | null
  content: string
  createdAt: string
}

export interface SavedFilterRecord {
  id: number
  name: string
  filter: ContractFilter
  createdAt: string
}

export interface ContractFilter {
  search?: string
  batchId?: number | null
  dpdMin?: number | null
  dpdMax?: number | null
  tongNoMin?: number | null
  tongNoMax?: number | null
  khuVuc?: string | null
  port?: string | null
  nganHang?: string | null
  tinhTrangTacDong?: string | null
  status?: ContractStatus | 'all'
  onlyPotential?: boolean
}

export interface FilterFacetOptions {
  batches: BatchRecord[]
  khuVuc: string[]
  port: string[]
  nganHang: string[]
  tinhTrangTacDong: string[]
  potentialCount: number
}

export interface CustomerDetailPayload {
  customer: CustomerRecord
  activeContract: ContractSummary
  contracts: ContractSummary[]
  facebookLinks: string[]
  snapshots: ContractSnapshotRecord[]
  updates: CustomerUpdateRecord[]
  notes: NoteRecord[]
  attachments: AttachmentRecord[]
  interactions: InteractionRecord[]
}

export interface HeaderInspectionResult {
  filePath: string
  filename: string
  sheetName: string
  rowCountEstimate: number
  fileHeaders: string[]
  autoMapping: Record<string, BankColumn | null>
  missingColumns: BankColumn[]
  unknownHeaders: string[]
  needsManualMapping: boolean
}

export interface ImportRowError {
  rowNumber: number
  reason: string
}

export interface ImportExecutionResult {
  batchId: number
  label: string
  totalRows: number
  insertedCount: number
  updatedCount: number
  markedMissingCount: number
  errorCount: number
  errors: ImportRowError[]
  mstLookup?: {
    candidateCount: number
    addedCount: number
    existingCount: number
  }
}

export interface CreateInteractionInput {
  soHd: string
  date: string
  channel: string
  resultCode: string
  promiseAmount: number | null
  promiseDate: string | null
  content: string
}

export interface UpdateInteractionInput extends CreateInteractionInput {
  id: number
}

export interface ExportResult {
  canceled: boolean
  filePath?: string
  rowCount?: number
}

export interface OpenZaloWorkspaceResult {
  opened: true
  extensionVersion: string
}

export type ZaloExtensionTool = 'dashboard' | 'settings' | 'analytics'

export type LookupModule = 'gdt' | 'mst' | 'bhyt'
export type LookupStatus = 'wait' | 'retry' | 'done'

export interface LookupRecord {
  id: number
  module: LookupModule
  subjectKey: string
  subjectName: string | null
  birthDate: string | null
  resultPrimary: string | null
  resultSecondary: string | null
  extraInfo: string | null
  status: LookupStatus
  createdAt: string
  fetchedAt: string | null
}

export interface LookupHistoryRecord {
  id: number
  recordId: number
  attemptNo: number
  resultPrimary: string | null
  resultSecondary: string | null
  extraInfo: string | null
  fetchedAt: string
}

export interface LookupStats {
  total: number
  pending: number
  retry: number
  done: number
}

export interface LookupImportResult {
  modules?: LookupModule[]
  totalRows: number
  added: number
  updated: number
  skipped: number
}

export interface LookupDraft {
  resultPrimary: string
  resultSecondary?: string
  extraInfo?: string
}

export type LookupPageResult =
  | { state: 'waiting'; message?: string; submitted?: boolean }
  | { state: 'review'; message: string; reason?: 'verification' | 'rate_limit' | 'ambiguous' }
  | { state: 'ready'; draft: LookupDraft }

export type MstQueuePhase = 'idle' | 'running' | 'retrying' | 'verification' | 'review' | 'stopping' | 'stopped' | 'completed' | 'error'
export interface MstQueueState {
  active: boolean
  phase: MstQueuePhase
  message: string
  remaining: number
  completed: number
  currentKey: string | null
  retryAt: number | null
  revision: number
}

export interface LookupComparisonResult {
  canceled: boolean
  filePath?: string
  compared?: number
  changed?: number
}

export interface LookupSubjectInput {
  module: LookupModule
  subjectKey: string
  subjectName?: string | null
  birthDate?: string | null
}

export interface SaveLookupResultInput {
  recordId: number
  resultPrimary: string
  resultSecondary?: string | null
  extraInfo?: string | null
}

export interface ZaloWorkspaceBounds {
  x: number
  y: number
  width: number
  height: number
}

export interface EmbeddedWorkspaceState {
  workspaceId: EmbeddedWorkspaceId
  url: string
  title: string
  loading: boolean
  canGoBack: boolean
  canGoForward: boolean
  error?: string
}

export type EmbeddedWorkspaceId = 'zalo' | 'facebook' | 'masothue' | 'mstLookup' | 'gdt' | 'bhyt'

export interface DesktopApi extends MailerApi {
  selectExcelFile: () => Promise<string | null>
  inspectExcelFile: (filePath: string) => Promise<HeaderInspectionResult>
  importExcelFile: (params: {
    filePath: string
    label: string
    columnMapping?: Record<string, BankColumn | null>
  }) => Promise<ImportExecutionResult>
  listContracts: (filter: ContractFilter) => Promise<ContractSummary[]>
  setPotentialContract: (params: {
    soHd: string
    isPotential: boolean
  }) => Promise<{ soHd: string; isPotential: boolean; potentialCount: number }>
  getPotentialCount: () => Promise<number>
  getFilterFacets: () => Promise<FilterFacetOptions>
  getCustomerDetail: (soHd: string) => Promise<CustomerDetailPayload | null>
  saveCustomerUpdate: (params: {
    customerId: number
    field: CustomerUpdateField
    value: string
  }) => Promise<CustomerUpdateRecord>
  saveContractFacebookLinks: (params: { soHd: string; links: string[] }) => Promise<string[]>
  addNote: (params: { customerId: number; content: string }) => Promise<NoteRecord>
  deleteNote: (noteId: number) => Promise<void>
  pickAndAddAttachment: (customerId: number) => Promise<AttachmentRecord | null>
  openAttachment: (attachmentId: number) => Promise<void>
  deleteAttachment: (attachmentId: number) => Promise<void>
  addInteraction: (input: CreateInteractionInput) => Promise<InteractionRecord>
  updateInteraction: (input: UpdateInteractionInput) => Promise<InteractionRecord>
  deleteInteraction: (id: number) => Promise<void>
  listSavedFilters: () => Promise<SavedFilterRecord[]>
  saveFilter: (params: { name: string; filter: ContractFilter }) => Promise<SavedFilterRecord>
  deleteSavedFilter: (id: number) => Promise<void>
  exportFilteredContracts: (filter: ContractFilter) => Promise<ExportResult>
  listBatches: () => Promise<BatchRecord[]>
  deleteBatch: (batchId: number) => Promise<void>
  getAppInfo: () => Promise<{ userDataPath: string; version: string }>
  showWorkspace: (workspaceId: EmbeddedWorkspaceId, bounds: ZaloWorkspaceBounds) => Promise<void>
  resizeWorkspace: (workspaceId: EmbeddedWorkspaceId, bounds: ZaloWorkspaceBounds) => Promise<void>
  hideWorkspace: (workspaceId: EmbeddedWorkspaceId) => Promise<void>
  setWorkspaceVisible: (workspaceId: EmbeddedWorkspaceId, visible: boolean) => Promise<void>
  navigateWorkspace: (workspaceId: EmbeddedWorkspaceId, url: string) => Promise<void>
  workspaceGoBack: (workspaceId: EmbeddedWorkspaceId) => Promise<void>
  workspaceGoForward: (workspaceId: EmbeddedWorkspaceId) => Promise<void>
  workspaceReload: (workspaceId: EmbeddedWorkspaceId) => Promise<void>
  openZaloExtensionTool: (tool: ZaloExtensionTool) => Promise<OpenZaloWorkspaceResult>
  listLookupRecords: (module: LookupModule) => Promise<LookupRecord[]>
  getLookupStats: (module: LookupModule) => Promise<LookupStats>
  addLookupSubject: (input: LookupSubjectInput) => Promise<LookupRecord>
  saveLookupResult: (input: SaveLookupResultInput) => Promise<LookupRecord>
  retryLookupRecord: (recordId: number) => Promise<LookupRecord>
  deleteLookupRecord: (recordId: number) => Promise<void>
  clearLookupRecords: (module: LookupModule) => Promise<{ canceled: boolean; deleted: number }>
  getLookupHistory: (recordId: number) => Promise<LookupHistoryRecord[]>
  downloadLookupTemplate: (module: LookupModule) => Promise<{ canceled: boolean }>
  importLookupXlsx: (module: LookupModule) => Promise<LookupImportResult | null>
  importLookupDatabase: (module: LookupModule) => Promise<LookupImportResult | null>
  exportLookupXlsx: (module: LookupModule) => Promise<{ canceled: boolean; filePath?: string; rowCount?: number }>
  compareBHYTResults: () => Promise<LookupComparisonResult>
  fillLookupForm: (input: LookupSubjectInput) => Promise<number>
  readLookupResult: (input: LookupSubjectInput) => Promise<LookupPageResult>
  startLookupQueue: (module: LookupModule) => Promise<MstQueueState>
  getLookupQueueStates: () => Promise<Record<LookupModule, MstQueueState>>
  stopLookupQueue: (module: LookupModule) => Promise<void>
  retryLookupQueue: (module: LookupModule) => Promise<void>
  onMstChanged: (callback: (subjectKey: string) => void) => () => void
  onLookupQueueState: (callback: (module: LookupModule, state: MstQueueState) => void) => () => void
  onWorkspaceState: (callback: (state: EmbeddedWorkspaceState) => void) => () => void
}
