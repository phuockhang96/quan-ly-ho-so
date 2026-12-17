import { useMemo, useState, type DragEvent, type FormEvent, type ReactElement } from 'react'
import { Download, Edit2, Plus, Search, Trash2, Upload, X } from 'lucide-react'
import type { MailerRecipient } from '@shared/mailerTypes'
import { CopyButton } from '../CopyButton'

interface MailerRecipientsTabProps {
  excelColumns: string[]
  recipients: MailerRecipient[]
  onRecipientsUpdated: (columns: string[] | null, recipients: MailerRecipient[]) => void
}

type FilterMode = 'all' | 'valid' | 'invalid'

export function MailerRecipientsTab({
  excelColumns,
  recipients,
  onRecipientsUpdated
}: MailerRecipientsTabProps): ReactElement {
  const [search, setSearch] = useState('')
  const [filterMode, setFilterMode] = useState<FilterMode>('all')
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const [isDragging, setIsDragging] = useState(false)
  const [statusText, setStatusText] = useState<string | null>(null)
  const [errorText, setErrorText] = useState<string | null>(null)

  const [editingRec, setEditingRec] = useState<{
    id: string
    email: string
    fullName: string
    contractNumber: string
    columns: Record<string, string>
  } | null>(null)
  const [modalError, setModalError] = useState<string | null>(null)

  const counts = useMemo(() => {
    let valid = 0
    let invalid = 0
    for (const r of recipients) {
      if (r.valid !== false) valid++
      else invalid++
    }
    return { all: recipients.length, valid, invalid }
  }, [recipients])

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    return recipients.filter((r) => {
      if (filterMode === 'valid' && r.valid === false) return false
      if (filterMode === 'invalid' && r.valid !== false) return false
      if (!q) return true
      const hay = [r.email, r.fullName, r.contractNumber, ...Object.values(r.columns)]
        .join(' ')
        .toLowerCase()
      return hay.includes(q)
    })
  }, [recipients, filterMode, search])

  const handleImportPick = async (): Promise<void> => {
    setErrorText(null)
    setStatusText(null)
    const res = await window.api.mailerPickAndImportRecipients(true)
    if (res.canceled) return
    if (!res.ok) {
      setErrorText(res.error ?? 'Không nạp được tệp.')
      return
    }
    setSelectedIds(new Set())
    onRecipientsUpdated(res.excelColumns ?? null, res.recipients ?? [])
    setStatusText(`Đã nạp ${res.importedCount ?? 0} dòng người nhận.`)
  }

  const handleDrop = async (e: DragEvent<HTMLDivElement>): Promise<void> => {
    e.preventDefault()
    setIsDragging(false)
    const file = e.dataTransfer.files?.[0]
    if (!file) return
    const lower = file.name.toLowerCase()
    if (!lower.endsWith('.xlsx') && !lower.endsWith('.csv')) {
      setErrorText('Vui lòng chọn tệp .xlsx hoặc .csv.')
      return
    }
    const filePath = window.api.getPathForFile(file)
    if (!filePath) return
    const res = await window.api.mailerImportRecipientsFromPath({
      filePath,
      replaceExisting: true
    })
    if (!res.ok) {
      setErrorText(res.error ?? 'Không nạp được tệp.')
      return
    }
    setSelectedIds(new Set())
    onRecipientsUpdated(res.excelColumns ?? null, res.recipients ?? [])
    setStatusText(`Đã nạp ${res.importedCount ?? 0} dòng người nhận.`)
  }

  const handleExportSample = async (): Promise<void> => {
    const res = await window.api.mailerExportSampleExcel()
    if (!res.canceled && res.ok) {
      setStatusText('Đã lưu tệp Excel mẫu.')
    } else if (res.error) {
      setErrorText(res.error)
    }
  }

  const openAddModal = (): void => {
    const cols: Record<string, string> = {}
    for (const c of excelColumns) cols[c] = ''
    setModalError(null)
    setEditingRec({ id: '', email: '', fullName: '', contractNumber: '', columns: cols })
  }

  const openEditModal = (rec: MailerRecipient): void => {
    const cols: Record<string, string> = {}
    for (const c of excelColumns) cols[c] = rec.columns[c] ?? ''
    setModalError(null)
    setEditingRec({
      id: rec.id,
      email: rec.email,
      fullName: rec.fullName,
      contractNumber: rec.contractNumber,
      columns: cols
    })
  }

  const handleSaveModal = async (e: FormEvent): Promise<void> => {
    e.preventDefault()
    if (!editingRec) return
    setModalError(null)
    const res = await window.api.mailerUpsertRecipient({
      id: editingRec.id || undefined,
      email: editingRec.email,
      fullName: editingRec.fullName,
      contractNumber: editingRec.contractNumber,
      columns: editingRec.columns
    })
    if (!res.ok) {
      setModalError(res.error ?? 'Không lưu được người nhận.')
      return
    }
    onRecipientsUpdated(res.excelColumns ?? null, res.recipients ?? [])
    setEditingRec(null)
  }

  const handleDeleteSelected = async (): Promise<void> => {
    if (selectedIds.size === 0) return
    const res = await window.api.mailerDeleteRecipients([...selectedIds])
    if (res.ok) {
      setSelectedIds(new Set())
      onRecipientsUpdated(null, res.recipients)
    }
  }

  const handleClearAll = async (): Promise<void> => {
    const res = await window.api.mailerClearRecipients()
    if (res.ok) {
      setSelectedIds(new Set())
      onRecipientsUpdated(res.excelColumns, res.recipients)
    }
  }

  const toggleSelect = (id: string): void => {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault()
        setIsDragging(true)
      }}
      onDragLeave={() => setIsDragging(false)}
      onDrop={(e) => void handleDrop(e)}
      className="mx-auto flex h-full max-w-6xl flex-col space-y-3.5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-heading text-lg font-semibold text-foreground">
            Dữ liệu Excel & Danh sách người nhận
          </h2>
          <p className="text-xs text-muted-foreground">
            Nạp tệp Excel (.xlsx) hoặc CSV — tự động đọc mọi cột để ghép biến [Tên cột] trong nội dung thư.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void handleImportPick()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3.5 py-2 text-xs font-medium text-primary-foreground hover:bg-primary-hover"
          >
            <Upload className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Nạp file Excel / CSV</span>
          </button>
          <button
            type="button"
            onClick={() => void handleExportSample()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-card px-3 py-2 text-xs font-medium text-foreground hover:bg-muted"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Tải Excel mẫu</span>
          </button>
          <button
            type="button"
            onClick={openAddModal}
            className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-card px-3 py-2 text-xs font-medium text-foreground hover:bg-muted"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Thêm tay</span>
          </button>
        </div>
      </div>

      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-card p-3">
        <div className="relative min-w-[220px] flex-1 max-w-sm">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
          <input
            type="search"
            aria-label="Tìm người nhận"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Tìm theo tên, số hợp đồng, email..."
            className="w-full rounded-lg border border-border bg-background py-1.5 pl-8 pr-3 text-xs text-foreground"
          />
        </div>

        <div className="inline-flex rounded-lg border border-border bg-background p-0.5 text-xs">
          {(
            [
              ['all', `Tất cả (${counts.all})`],
              ['valid', `Sẵn sàng (${counts.valid})`],
              ['invalid', `Cần kiểm tra (${counts.invalid})`]
            ] as const
          ).map(([mode, label]) => (
            <button
              key={mode}
              type="button"
              onClick={() => setFilterMode(mode)}
              className={`rounded-md px-2.5 py-1 font-medium transition-colors ${
                filterMode === mode
                  ? 'bg-primary text-primary-foreground'
                  : 'text-foreground hover:bg-muted'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={selectedIds.size === 0}
            onClick={() => void handleDeleteSelected()}
            className="rounded-lg border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-medium text-destructive hover:bg-red-100 disabled:opacity-40"
          >
            Xóa dòng chọn ({selectedIds.size})
          </button>
          <button
            type="button"
            disabled={recipients.length === 0}
            onClick={() => void handleClearAll()}
            className="rounded-lg border border-border bg-background px-3 py-1.5 text-xs font-medium text-foreground hover:bg-muted disabled:opacity-40"
          >
            Xóa tất cả
          </button>
        </div>
      </div>

      {(statusText || errorText) && (
        <div className="text-xs">
          {statusText && <span className="font-medium text-accent">{statusText}</span>}
          {errorText && <span className="font-medium text-destructive">{errorText}</span>}
        </div>
      )}

      {/* Table / Dropzone */}
      <div
        className={`flex-1 overflow-auto rounded-xl border bg-card ${
          isDragging ? 'border-2 border-dashed border-primary bg-primary/5' : 'border-border'
        }`}
      >
        {recipients.length === 0 ? (
          <div className="flex h-64 flex-col items-center justify-center p-8 text-center">
            <Upload className="h-8 w-8 text-primary" aria-hidden="true" />
            <p className="mt-2 text-sm font-medium text-foreground">
              Kéo thả tệp Excel (.xlsx) hoặc CSV vào đây
            </p>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Hoặc dùng nút &ldquo;Nạp file Excel / CSV&rdquo; và &ldquo;Thêm tay&rdquo; ở góc trên.
            </p>
          </div>
        ) : (
          <table className="w-full text-left text-xs">
            <thead className="sticky top-0 border-b border-border bg-muted font-semibold text-foreground">
              <tr>
                <th className="w-10 px-3 py-2.5">
                  <input
                    type="checkbox"
                    aria-label="Chọn tất cả dòng đang hiển thị"
                    checked={filtered.length > 0 && filtered.every((r) => selectedIds.has(r.id))}
                    onChange={(e) => {
                      if (e.target.checked) {
                        setSelectedIds(new Set(filtered.map((r) => r.id)))
                      } else {
                        setSelectedIds(new Set())
                      }
                    }}
                  />
                </th>
                <th className="px-3 py-2.5">Trạng thái</th>
                <th className="px-3 py-2.5">Email nhận</th>
                {excelColumns.map((col) => (
                  <th key={col} className="px-3 py-2.5">
                    {col}
                  </th>
                ))}
                <th className="px-3 py-2.5 text-right">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {filtered.map((rec) => (
                <tr key={rec.id} className="hover:bg-background/60">
                  <td className="px-3 py-2">
                    <input
                      type="checkbox"
                      aria-label={`Chọn ${rec.email || rec.fullName}`}
                      checked={selectedIds.has(rec.id)}
                      onChange={() => toggleSelect(rec.id)}
                    />
                  </td>
                  <td className="px-3 py-2">
                    {rec.valid !== false ? (
                      <span className="inline-flex rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-accent ring-1 ring-inset ring-emerald-200">
                        Sẵn sàng
                      </span>
                    ) : (
                      <span
                        title={rec.issue}
                        className="inline-flex rounded-full bg-red-50 px-2 py-0.5 text-[11px] font-medium text-destructive ring-1 ring-inset ring-red-200"
                      >
                        {rec.issue || 'Lỗi dữ liệu'}
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-2 font-medium text-foreground">
                    <span className="inline-flex items-center gap-1">
                      <span>{rec.email || '—'}</span>
                      <CopyButton value={rec.email} label="Email" />
                    </span>
                  </td>
                  {excelColumns.map((col) => (
                    <td key={col} className="px-3 py-2 text-foreground tabular-nums">
                      {rec.columns[col] || '—'}
                    </td>
                  ))}
                  <td className="px-3 py-2 text-right">
                    <div className="inline-flex items-center gap-1">
                      <button
                        type="button"
                        aria-label={`Sửa ${rec.email}`}
                        onClick={() => openEditModal(rec)}
                        className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                      >
                        <Edit2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        aria-label={`Xóa ${rec.email}`}
                        onClick={() =>
                          void window.api
                            .mailerDeleteRecipients([rec.id])
                            .then((r) => onRecipientsUpdated(null, r.recipients))
                        }
                        className="rounded p-1 text-muted-foreground hover:bg-red-50 hover:text-destructive"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {/* Add/Edit Recipient Modal */}
      {editingRec && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="rec-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
        >
          <form
            onSubmit={(e) => void handleSaveModal(e)}
            className="w-full max-w-lg space-y-3 rounded-xl border border-border bg-card p-5 shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-border pb-2">
              <h3 id="rec-modal-title" className="font-heading text-base font-semibold text-foreground">
                {editingRec.id ? 'Chỉnh sửa người nhận' : 'Thêm người nhận mới'}
              </h3>
              <button
                type="button"
                aria-label="Đóng"
                onClick={() => setEditingRec(null)}
                className="rounded p-1 text-muted-foreground hover:bg-muted"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label htmlFor="m-rec-email" className="mb-1 block text-xs font-medium text-foreground">
                  Email nhận *
                </label>
                <input
                  id="m-rec-email"
                  type="email"
                  required
                  value={editingRec.email}
                  onChange={(e) =>
                    setEditingRec((p) =>
                      p
                        ? {
                            ...p,
                            email: e.target.value,
                            columns: { ...p.columns, Email: e.target.value }
                          }
                        : p
                    )
                  }
                  className="w-full rounded-lg border border-border bg-background px-3 py-2 text-xs text-foreground"
                />
              </div>

              <div>
                <label htmlFor="m-rec-name" className="mb-1 block text-xs font-medium text-foreground">
                  Họ và tên
                </label>
                <input
                  id="m-rec-name"
                  type="text"
                  value={editingRec.fullName}
                  onChange={(e) =>
                    setEditingRec((p) =>
                      p
                        ? {
                            ...p,
                            fullName: e.target.value,
                            columns: { ...p.columns, 'Họ và tên': e.target.value }
                          }
                        : p
                    )
                  }
                  className="w-full rounded-lg border border-border bg-background px-3 py-2 text-xs text-foreground"
                />
              </div>

              <div>
                <label htmlFor="m-rec-contract" className="mb-1 block text-xs font-medium text-foreground">
                  Số hợp đồng
                </label>
                <input
                  id="m-rec-contract"
                  type="text"
                  value={editingRec.contractNumber}
                  onChange={(e) =>
                    setEditingRec((p) =>
                      p
                        ? {
                            ...p,
                            contractNumber: e.target.value,
                            columns: { ...p.columns, 'Số hợp đồng': e.target.value }
                          }
                        : p
                    )
                  }
                  className="w-full rounded-lg border border-border bg-background px-3 py-2 text-xs text-foreground"
                />
              </div>

              {excelColumns
                .filter((c) => !['Email', 'Họ và tên', 'Số hợp đồng'].includes(c))
                .map((col) => (
                  <div key={col}>
                    <label className="mb-1 block text-xs font-medium text-foreground">{col}</label>
                    <input
                      type="text"
                      value={editingRec.columns[col] ?? ''}
                      onChange={(e) =>
                        setEditingRec((p) =>
                          p
                            ? {
                                ...p,
                                columns: { ...p.columns, [col]: e.target.value }
                              }
                            : p
                        )
                      }
                      className="w-full rounded-lg border border-border bg-background px-3 py-2 text-xs text-foreground"
                    />
                  </div>
                ))}
            </div>

            {modalError && (
              <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-2.5 text-xs text-destructive">
                {modalError}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingRec(null)}
                className="rounded-lg border border-border bg-card px-3.5 py-2 text-xs font-medium text-foreground hover:bg-muted"
              >
                Hủy
              </button>
              <button
                type="submit"
                className="rounded-lg bg-primary px-4 py-2 text-xs font-medium text-primary-foreground hover:bg-primary-hover"
              >
                Lưu người nhận
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  )
}
