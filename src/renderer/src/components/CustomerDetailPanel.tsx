import { useCallback, useEffect, useState, type ReactElement } from 'react'
import {
  Activity,
  Building2,
  ClipboardEdit,
  FileText,
  History,
  MessageSquareText,
  Plus,
  Star,
  X
} from 'lucide-react'
import type { CustomerDetailPayload } from '@shared/types'
import { formatDateVn, formatMoney } from '../lib/format'
import { CopyButton } from './CopyButton'
import { BankDataTab } from './detail/BankDataTab'
import { HistoryTab } from './detail/HistoryTab'
import { InteractionsTab } from './detail/InteractionsTab'
import { NotesAttachmentsTab } from './detail/NotesAttachmentsTab'
import { UpdatesTab } from './detail/UpdatesTab'

interface CustomerDetailPanelProps {
  soHd: string
  dataVersion: number
  onClose: () => void
  onSelectContract: (soHd: string) => void
  onPotentialChanged: () => void
}

type DetailTab = 'bank' | 'history' | 'updates' | 'interactions' | 'notes'

const TABS: ReadonlyArray<{ id: DetailTab; label: string; icon: typeof Building2 }> = [
  { id: 'bank', label: 'Dữ liệu ngân hàng', icon: Building2 },
  { id: 'history', label: 'Lịch sử', icon: History },
  { id: 'updates', label: 'Cập nhật', icon: ClipboardEdit },
  { id: 'interactions', label: 'Nhật ký tác động', icon: Activity },
  { id: 'notes', label: 'Ghi chú & Đính kèm', icon: MessageSquareText }
]

export function CustomerDetailPanel({
  soHd,
  dataVersion,
  onClose,
  onSelectContract,
  onPotentialChanged
}: CustomerDetailPanelProps): ReactElement {
  const [detail, setDetail] = useState<CustomerDetailPayload | null>(null)
  const [loading, setLoading] = useState(true)
  const [togglingPotential, setTogglingPotential] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [activeTab, setActiveTab] = useState<DetailTab>('bank')

  const loadDetail = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const data = await window.api.getCustomerDetail(soHd)
      setDetail(data)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không tải được chi tiết khách hàng.')
    } finally {
      setLoading(false)
    }
  }, [soHd])

  useEffect(() => {
    void loadDetail()
  }, [loadDetail, dataVersion])

  // Refresh only the CC NEW field while an MST job is running in the background.
  // Do not remount the detail panel or discard a draft note / Facebook link.
  const currentCccd = detail?.activeContract.cccd
  useEffect(() => {
    let cancelled = false
    const unsubscribe = window.api.onMstChanged(subjectKey => {
      if (!currentCccd || currentCccd !== subjectKey) return
      void window.api.getCustomerDetail(soHd).then(fresh => {
        if (cancelled || !fresh) return
        setDetail(previous => {
          if (!previous || previous.activeContract.soHd !== soHd) return previous
          const value = fresh.activeContract.bankData['CC NEW']
          return {
            ...previous,
            activeContract: {
              ...previous.activeContract,
              bankData: { ...previous.activeContract.bankData, 'CC NEW': value }
            },
            contracts: previous.contracts.map(contract => contract.cccd === subjectKey
              ? { ...contract, bankData: { ...contract.bankData, 'CC NEW': fresh.contracts.find(c => c.soHd === contract.soHd)?.bankData['CC NEW'] } }
              : contract)
          }
        })
      }).catch(() => {})
    })
    return () => { cancelled = true; unsubscribe() }
  }, [soHd, currentCccd])

  const handleTogglePotential = async (): Promise<void> => {
    if (!detail) return
    setTogglingPotential(true)
    try {
      await window.api.setPotentialContract({
        soHd: detail.activeContract.soHd,
        isPotential: !detail.activeContract.isPotential
      })
      onPotentialChanged()
      await loadDetail()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không cập nhật được danh sách tiềm năng.')
    } finally {
      setTogglingPotential(false)
    }
  }

  const handleSaveFacebookLinks = async (links: string[]): Promise<void> => {
    await window.api.saveContractFacebookLinks({ soHd, links })
    const refreshed = await window.api.getCustomerDetail(soHd)
    if (refreshed) setDetail(refreshed)
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Chi tiết hồ sơ khách hàng"
      className="fixed inset-y-0 right-0 z-40 flex w-full max-w-4xl flex-col border-l border-border bg-card shadow-2xl"
    >
      <header className="flex items-start justify-between gap-3 border-b border-border bg-background/70 px-5 py-4">
        <div className="min-w-0 flex-1">
          {detail ? (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="truncate font-heading text-lg font-semibold text-foreground">
                  {detail.customer.name || detail.activeContract.soHd}
                </h2>
                <CopyButton
                  value={detail.customer.name}
                  label="Tên khách hàng"
                />
                <span className="inline-flex items-center gap-1 rounded bg-primary/10 px-2 py-0.5 text-xs font-semibold text-primary tabular-nums">
                  {detail.activeContract.soHd}
                  <CopyButton
                    value={detail.activeContract.soHd}
                    label="Số hợp đồng"
                  />
                </span>
                <span
                  className={`rounded-full px-2 py-0.5 text-xs font-medium ${
                    detail.activeContract.status === 'dang_xu_ly'
                      ? 'bg-emerald-50 text-emerald-800 ring-1 ring-inset ring-emerald-200'
                      : 'bg-slate-100 text-slate-700 ring-1 ring-inset ring-slate-300'
                  }`}
                >
                  {detail.activeContract.status === 'dang_xu_ly'
                    ? 'Đang xử lý'
                    : 'Không còn trong đợt mới'}
                </span>
              </div>

              <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
                <span className="inline-flex items-center gap-1">
                  CCCD:{' '}
                  <strong className="font-medium text-foreground tabular-nums">
                    {detail.customer.cccd || '—'}
                  </strong>
                  <CopyButton value={detail.customer.cccd} label="CCCD" />
                </span>
                <span className="inline-flex items-center gap-1">
                  Ngày sinh:{' '}
                  <strong className="font-medium text-foreground tabular-nums">
                    {formatDateVn(detail.customer.dob)}
                  </strong>
                  <CopyButton
                    value={detail.customer.dob ? formatDateVn(detail.customer.dob) : null}
                    label="Ngày sinh"
                  />
                </span>
                <span className="inline-flex items-center gap-1">
                  Tổng nợ:{' '}
                  <strong className="font-semibold text-foreground tabular-nums">
                    {formatMoney(detail.activeContract.tongNo)}
                  </strong>
                  <CopyButton value={detail.activeContract.tongNo} label="Tổng nợ" />
                </span>
                <span className="inline-flex items-center gap-1">
                  DPD:{' '}
                  <strong className="font-semibold text-foreground tabular-nums">
                    {detail.activeContract.dpd ?? '—'}
                  </strong>
                  <CopyButton value={detail.activeContract.dpd} label="DPD" />
                </span>
              </div>
            </>
          ) : (
            <h2 className="font-heading text-lg font-semibold text-foreground">Hồ sơ {soHd}</h2>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {detail && (
            <button
              type="button"
              disabled={togglingPotential}
              onClick={() => void handleTogglePotential()}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium transition-colors ${
                detail.activeContract.isPotential
                  ? 'bg-emerald-50 text-accent ring-1 ring-inset ring-emerald-200 hover:bg-emerald-100'
                  : 'border border-primary/40 bg-card text-primary hover:bg-primary/5'
              }`}
            >
              {detail.activeContract.isPotential ? (
                <>
                  <Star className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                  <span>Đã thêm tiềm năng</span>
                </>
              ) : (
                <>
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Thêm tiềm năng</span>
                </>
              )}
            </button>
          )}

          <button
            type="button"
            aria-label="Đóng chi tiết khách hàng"
            onClick={onClose}
            className="rounded-lg border border-border bg-card p-2 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </header>

      {detail && detail.contracts.length > 1 && (
        <div className="flex flex-wrap items-center gap-1.5 border-b border-border bg-muted/50 px-5 py-2 text-xs">
          <span className="inline-flex items-center gap-1 font-medium text-muted-foreground">
            <FileText className="h-3.5 w-3.5" aria-hidden="true" />
            Khách hàng có {detail.contracts.length} hợp đồng:
          </span>
          {detail.contracts.map((c) => {
            const active = c.soHd === detail.activeContract.soHd
            return (
              <button
                key={c.soHd}
                type="button"
                onClick={() => onSelectContract(c.soHd)}
                className={`rounded-md px-2.5 py-1 font-medium tabular-nums transition-colors ${
                  active
                    ? 'bg-primary text-primary-foreground'
                    : 'border border-border bg-card text-foreground hover:bg-muted'
                }`}
              >
                {c.soHd} ({formatMoney(c.tongNo)})
              </button>
            )
          })}
        </div>
      )}

      <div
        role="tablist"
        aria-label="Các mục chi tiết khách hàng"
        className="flex flex-wrap gap-1 border-b border-border bg-card px-5 pt-2"
      >
        {TABS.map((tab) => {
          const Icon = tab.icon
          const selected = activeTab === tab.id
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={selected}
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex items-center gap-1.5 border-b-2 px-3 py-2.5 text-xs font-medium transition-colors duration-150 ${
                selected
                  ? 'border-primary text-primary'
                  : 'border-transparent text-muted-foreground hover:border-border hover:text-foreground'
              }`}
            >
              <Icon className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{tab.label}</span>
            </button>
          )
        })}
      </div>

      <div className="flex-1 overflow-y-auto bg-background/40 p-5">
        {loading ? (
          <div className="p-10 text-center text-sm text-muted-foreground">
            Đang tải chi tiết hồ sơ...
          </div>
        ) : error ? (
          <div
            role="alert"
            className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-destructive"
          >
            {error}
          </div>
        ) : !detail ? (
          <div className="p-10 text-center text-sm text-muted-foreground">
            Không tìm thấy dữ liệu hợp đồng này.
          </div>
        ) : (
          <>
            {activeTab === 'bank' && (
              <BankDataTab
                bankData={detail.activeContract.bankData}
                facebookLinks={detail.facebookLinks}
                onSaveFacebookLinks={handleSaveFacebookLinks}
              />
            )}
            {activeTab === 'history' && <HistoryTab snapshots={detail.snapshots} />}
            {activeTab === 'updates' && (
              <UpdatesTab
                customerId={detail.customer.id}
                updates={detail.updates}
                onUpdated={loadDetail}
              />
            )}
            {activeTab === 'interactions' && (
              <InteractionsTab
                soHd={detail.activeContract.soHd}
                interactions={detail.interactions}
                onChanged={loadDetail}
              />
            )}
            {activeTab === 'notes' && (
              <NotesAttachmentsTab
                customerId={detail.customer.id}
                notes={detail.notes}
                attachments={detail.attachments}
                onChanged={loadDetail}
              />
            )}
          </>
        )}
      </div>
    </div>
  )
}
