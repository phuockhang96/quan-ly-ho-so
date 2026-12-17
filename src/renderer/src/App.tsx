import { useCallback, useEffect, useState, type ReactElement } from 'react'
import {
  Database,
  ExternalLink,
  FileSpreadsheet,
  FolderKanban,
  Layers,
  LoaderCircle,
  Mail,
  MessageCircle,
  ShieldCheck,
  Star
} from 'lucide-react'
import { BatchesView } from './components/BatchesView'
import { CustomerDetailPanel } from './components/CustomerDetailPanel'
import { ImportView } from './components/ImportView'
import { MailerView } from './components/mailer/MailerView'
import { RecordsView } from './components/RecordsView'
import type { ZaloExtensionTool } from '@shared/types'

type NavTab = 'records' | 'potential' | 'mailer' | 'import' | 'batches' | 'zalo'

const NAV_ITEMS: ReadonlyArray<{
  id: NavTab
  label: string
  icon: typeof FolderKanban
}> = [
  { id: 'records', label: 'Hồ sơ', icon: FolderKanban },
  { id: 'potential', label: 'Danh sách tiềm năng', icon: Star },
  { id: 'mailer', label: 'Gửi Email', icon: Mail },
  { id: 'zalo', label: 'Zalo CRM', icon: MessageCircle },
  { id: 'import', label: 'Nhập dữ liệu', icon: FileSpreadsheet },
  { id: 'batches', label: 'Các đợt', icon: Layers }
]

const ZALO_TOOLS: ReadonlyArray<{ id: ZaloExtensionTool; label: string }> = [
  { id: 'dashboard', label: 'Bảng công cụ' },
  { id: 'settings', label: 'Cài đặt' },
  { id: 'analytics', label: 'Thống kê' }
]

export function App(): ReactElement {
  const [activeTab, setActiveTab] = useState<NavTab>('records')
  const [selectedSoHd, setSelectedSoHd] = useState<string | null>(null)
  const [dataVersion, setDataVersion] = useState(0)
  const [potentialCount, setPotentialCount] = useState(0)
  const [appVersion, setAppVersion] = useState('1.2.0')
  const [openingZalo, setOpeningZalo] = useState(false)
  const [zaloError, setZaloError] = useState<string | null>(null)
  const [zaloUrl, setZaloUrl] = useState('https://chat.zalo.me')

  const bumpDataVersion = useCallback(() => {
    setDataVersion((v) => v + 1)
  }, [])

  const openZaloWorkspace = async (): Promise<void> => {
    setOpeningZalo(true)
    setZaloError(null)
    try {
      await window.api.openZaloWorkspace(zaloUrl)
    } catch (err) {
      setZaloError(err instanceof Error ? err.message : 'Không mở được Zalo CRM.')
    } finally {
      setOpeningZalo(false)
    }
  }

  const openZaloTool = async (tool: ZaloExtensionTool): Promise<void> => {
    setOpeningZalo(true)
    setZaloError(null)
    try {
      await window.api.openZaloExtensionTool(tool)
    } catch (err) {
      setZaloError(err instanceof Error ? err.message : 'Không mở được công cụ ZChat CRM.')
    } finally {
      setOpeningZalo(false)
    }
  }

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
            <p className="truncate text-xs text-muted-foreground">Hồ sơ cục bộ • Zalo CRM</p>
          </div>
        </div>

        <nav className="flex-1 space-y-1 p-3">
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

        <div className="border-t border-border px-4 py-3 text-xs text-muted-foreground">
          <p className="font-medium text-foreground">Phiên bản {appVersion}</p>
          <p className="mt-0.5 leading-snug">Hồ sơ lưu cục bộ; Zalo cần kết nối Internet.</p>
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

        {activeTab === 'zalo' && (
          <div className="flex flex-1 items-center justify-center overflow-y-auto p-6">
            <section className="w-full max-w-2xl rounded-2xl border border-border bg-card p-6 shadow-sm">
              <div className="flex items-start gap-4">
                <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                  <MessageCircle className="h-6 w-6" aria-hidden="true" />
                </div>
                <div className="min-w-0">
                  <h2 className="font-heading text-xl font-semibold text-foreground">Workspace tiện ích</h2>
                  <p className="mt-1 text-sm leading-6 text-muted-foreground">
                    Mở website trong cửa sổ riêng cùng extension. Các công cụ của extension chỉ hoạt động trên những website được hỗ trợ.
                  </p>
                </div>
              </div>

              <div className="mt-5 rounded-xl border border-border bg-background p-4">
                <div className="flex items-start gap-2.5 text-xs leading-5 text-muted-foreground">
                  <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
                  <p>
                    Extension được tải khi bạn mở workspace lần đầu. Phiên đăng nhập và cookie được lưu riêng;
                    app không dùng phiên Chrome bên ngoài.
                  </p>
                </div>
              </div>

              {zaloError && (
                <div role="alert" className="mt-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-destructive">
                  {zaloError}
                </div>
              )}

              <div className="mt-5">
                <label htmlFor="zalo-workspace-url" className="mb-1.5 block text-xs font-medium text-foreground">
                  Website
                </label>
                <input
                  id="zalo-workspace-url"
                  type="url"
                  value={zaloUrl}
                  onChange={(event) => setZaloUrl(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' && !openingZalo) void openZaloWorkspace()
                  }}
                  placeholder="https://chat.zalo.me"
                  className="w-full rounded-lg border border-border bg-background px-3 py-2.5 text-sm text-foreground placeholder:text-muted-foreground"
                />
                <p className="mt-1.5 text-[11px] text-muted-foreground">
                  Ví dụ: chat.zalo.me, affiliate.shopee.vn, fireant.vn
                </p>
              </div>

              <div className="mt-5 flex flex-wrap justify-end gap-2">
                {ZALO_TOOLS.map((tool) => (
                  <button
                    key={tool.id}
                    type="button"
                    disabled={openingZalo}
                    onClick={() => void openZaloTool(tool.id)}
                    className="rounded-lg border border-border bg-background px-3 py-2 text-xs font-medium text-foreground hover:bg-muted disabled:cursor-wait disabled:opacity-60"
                  >
                    {tool.label}
                  </button>
                ))}
                <button
                  type="button"
                  disabled={openingZalo}
                  onClick={() => void openZaloWorkspace()}
                  className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary-hover disabled:cursor-wait disabled:opacity-60"
                >
                  {openingZalo ? (
                    <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <ExternalLink className="h-4 w-4" aria-hidden="true" />
                  )}
                  <span>{openingZalo ? 'Đang khởi tạo...' : 'Mở workspace'}</span>
                </button>
              </div>
            </section>
          </div>
        )}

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
