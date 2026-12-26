import { useCallback, useEffect, useState, type ReactElement } from 'react'
import {
  Database,
  ClipboardList,
  FileSearch,
  FileSpreadsheet,
  FolderKanban,
  Globe,
  Layers,
  Mail,
  MessageCircle,
  Star
} from 'lucide-react'
import { BatchesView } from './components/BatchesView'
import { CustomerDetailPanel } from './components/CustomerDetailPanel'
import { ImportView } from './components/ImportView'
import { MailerView } from './components/mailer/MailerView'
import { RecordsView } from './components/RecordsView'
import { EmbeddedWorkspaceView } from './components/EmbeddedWorkspaceView'
import { LookupView } from './components/LookupView'
import type { LookupModule, MstQueueState } from '@shared/types'

type NavTab = 'records' | 'potential' | 'lookups' | 'mailer' | 'import' | 'batches' | 'zalo' | 'facebook' | 'masothue'

const NAV_ITEMS: ReadonlyArray<{
  id: NavTab
  label: string
  icon: typeof FolderKanban
}> = [
  { id: 'records', label: 'Hồ sơ', icon: FolderKanban },
  { id: 'potential', label: 'Danh sách tiềm năng', icon: Star },
  { id: 'lookups', label: 'Tra cứu MST / GDT / BHYT', icon: ClipboardList },
  { id: 'mailer', label: 'Gửi Email', icon: Mail },
  { id: 'zalo', label: 'Zalo CRM', icon: MessageCircle },
  { id: 'facebook', label: 'Facebook', icon: Globe },
  { id: 'masothue', label: 'Mã số thuế', icon: FileSearch },
  { id: 'import', label: 'Nhập dữ liệu', icon: FileSpreadsheet },
  { id: 'batches', label: 'Các đợt', icon: Layers }
]

export function App(): ReactElement {
  const [activeTab, setActiveTab] = useState<NavTab>('records')
  const [selectedSoHd, setSelectedSoHd] = useState<string | null>(null)
  const [dataVersion, setDataVersion] = useState(0)
  const [potentialCount, setPotentialCount] = useState(0)
  const [appVersion, setAppVersion] = useState('1.2.4')
  const [lookupModule, setLookupModule] = useState<LookupModule>('mst')
  const [lookupQueues, setLookupQueues] = useState<Partial<Record<LookupModule, MstQueueState>>>({})
  useEffect(() => {
    const update = (module: LookupModule, next: MstQueueState): void => {
      setLookupQueues(previous => previous[module] && previous[module]!.revision > next.revision
        ? previous : { ...previous, [module]: next })
    }
    const unsubscribe = window.api.onLookupQueueState(update)
    void window.api.getLookupQueueStates().then(states => {
      for (const module of ['mst', 'gdt', 'bhyt'] as const) update(module, states[module])
    }).catch(() => {})
    return unsubscribe
  }, [])

  const bumpDataVersion = useCallback(() => {
    setDataVersion((v) => v + 1)
  }, [])

  useEffect(() => {
    void window.api
      .getAppInfo()
      .then((info) => setAppVersion(info.version))
      .catch(() => {})
  }, [])

  useEffect(() => {
    void window.api
      .getPotentialCount()
      .then((cnt) => setPotentialCount(cnt))
      .catch(() => {})
  }, [dataVersion])

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Escape' && selectedSoHd) {
        setSelectedSoHd(null)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [selectedSoHd])

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-background text-foreground">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-2 focus:top-2 focus:z-50 focus:rounded focus:bg-primary focus:px-3 focus:py-2 focus:text-primary-foreground"
      >
        Chuyển tới nội dung chính
      </a>

      {/* Sidebar */}
      <aside
        aria-label="Điều hướng chính"
        className="flex w-60 shrink-0 flex-col border-r border-border bg-card"
      >
        <div className="flex items-center gap-2.5 border-b border-border px-4 py-4">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary text-primary-foreground">
            <Database className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <h1 className="truncate font-heading text-base font-semibold leading-tight text-foreground">
              Quản Lý Hồ Sơ
            </h1>
            <p className="truncate text-xs text-muted-foreground">Hồ sơ cục bộ • CRM &amp; Tra cứu</p>
          </div>
        </div>

        <nav className="min-h-0 flex-1 space-y-1 overflow-y-auto p-3">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon
            const isActive = activeTab === item.id
            const showBadge = item.id === 'potential' && potentialCount > 0
            return (
              <button
                key={item.id}
                type="button"
                aria-current={isActive ? 'page' : undefined}
                onClick={() => {
                  setActiveTab(item.id)
                  if (item.id !== 'records' && item.id !== 'potential') {
                    setSelectedSoHd(null)
                  }
                }}
                className={`flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2.5 text-left text-sm font-medium transition-colors duration-150 ${
                  isActive
                    ? 'bg-primary text-primary-foreground shadow-sm'
                    : 'text-foreground hover:bg-muted'
                }`}
              >
                <span className="flex min-w-0 items-center gap-2.5">
                  <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span className="truncate">{item.label}</span>
                </span>
                {showBadge && (
                  <span
                    className={`rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums ${
                      isActive
                        ? 'bg-white/20 text-primary-foreground'
                        : 'bg-primary/10 text-primary'
                    }`}
                  >
                    {potentialCount}
                  </span>
                )}
              </button>
            )
          })}
        </nav>

        <div className="mx-3 max-h-44 shrink-0 space-y-1 overflow-y-auto">
          {(['mst', 'gdt', 'bhyt'] as const).map(module => {
            const queue = lookupQueues[module]
            if (!queue || queue.phase === 'idle') return null
            const label = module.toUpperCase()
            return (
              <div key={module} className="flex items-center gap-2 rounded-lg border border-border bg-muted p-2 text-[11px]" role="status">
                <button type="button" className="min-w-0 flex-1 text-left font-semibold text-primary" onClick={() => {
                  setSelectedSoHd(null)
                  setLookupModule(module)
                  setActiveTab('lookups')
                }}>
                  {label} {queue.phase === 'verification' ? 'cần xác minh' : queue.phase === 'review' ? 'cần kiểm tra' : queue.active ? 'đang chạy nền' : queue.phase === 'completed' ? 'đã hoàn tất' : '• Tiến độ'}
                  <span className="mt-0.5 block font-normal text-muted-foreground">Đã lưu {queue.completed} · Còn {queue.remaining}</span>
                </button>
                {queue.active && <button type="button" className="shrink-0 font-medium text-red-700" disabled={queue.phase === 'stopping'} onClick={() => void window.api.stopLookupQueue(module).catch(() => {})}>Dừng</button>}
              </div>
            )
          })}
        </div>
        <div className="border-t border-border px-4 py-3 text-xs text-muted-foreground">
          <p className="font-medium text-foreground">Phiên bản {appVersion}</p>
          <p className="mt-0.5 leading-snug">Dữ liệu web lưu phiên đăng nhập riêng.</p>
        </div>
      </aside>

      {/* Main content area */}
      <main id="main-content" className="relative flex min-w-0 flex-1 flex-col overflow-hidden">
        {activeTab === 'records' && (
          <RecordsView
            key="records"
            mode="all"
            dataVersion={dataVersion}
            selectedSoHd={selectedSoHd}
            onSelectContract={setSelectedSoHd}
            onNavigateImport={() => setActiveTab('import')}
            onNavigateRecords={() => setActiveTab('records')}
            onPotentialChanged={bumpDataVersion}
          />
        )}

        {activeTab === 'potential' && (
          <RecordsView
            key="potential"
            mode="potential"
            dataVersion={dataVersion}
            selectedSoHd={selectedSoHd}
            onSelectContract={setSelectedSoHd}
            onNavigateImport={() => setActiveTab('import')}
            onNavigateRecords={() => setActiveTab('records')}
            onPotentialChanged={bumpDataVersion}
          />
        )}

        {activeTab === 'mailer' && <MailerView />}

        {activeTab === 'lookups' && <LookupView module={lookupModule} onModule={setLookupModule} queueState={lookupQueues[lookupModule] ?? null} />}

        <div className={activeTab === 'zalo' ? 'flex min-h-0 flex-1' : 'hidden'}>
          <EmbeddedWorkspaceView
            workspaceId="zalo"
            title="Zalo CRM"
            initialUrl="https://chat.zalo.me"
            showZaloTools
            active={activeTab === 'zalo'}
          />
        </div>

        <div className={activeTab === 'facebook' ? 'flex min-h-0 flex-1' : 'hidden'}>
          <EmbeddedWorkspaceView
            workspaceId="facebook"
            title="Facebook"
            initialUrl="https://www.facebook.com"
            active={activeTab === 'facebook'}
          />
        </div>

        <div className={activeTab === 'masothue' ? 'flex min-h-0 flex-1' : 'hidden'}>
          <EmbeddedWorkspaceView
            workspaceId="masothue"
            title="Mã số thuế"
            initialUrl="https://masothue.com"
            active={activeTab === 'masothue'}
          />
        </div>

        {activeTab === 'import' && (
          <ImportView
            onImportComplete={() => {
              bumpDataVersion()
            }}
            onGoToRecords={() => {
              setActiveTab('records')
            }}
          />
        )}

        {activeTab === 'batches' && (
          <BatchesView
            dataVersion={dataVersion}
            onBatchDeleted={() => {
              setSelectedSoHd(null)
              bumpDataVersion()
            }}
          />
        )}

        {/* Detail Slide-over Panel */}
        {selectedSoHd && (
          <CustomerDetailPanel
            soHd={selectedSoHd}
            dataVersion={dataVersion}
            onClose={() => setSelectedSoHd(null)}
            onSelectContract={setSelectedSoHd}
            onPotentialChanged={bumpDataVersion}
          />
        )}
      </main>
    </div>
  )
}
