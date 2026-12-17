import { useCallback, useEffect, useState, type ReactElement } from 'react'
import { AlertTriangle, Layers, Trash2 } from 'lucide-react'
import type { BatchRecord } from '@shared/types'
import { formatDateVn } from '../lib/format'

interface BatchesViewProps {
  dataVersion: number
  onBatchDeleted: () => void
}

export function BatchesView({ dataVersion, onBatchDeleted }: BatchesViewProps): ReactElement {
  const [batches, setBatches] = useState<BatchRecord[]>([])
  const [loading, setLoading] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState<BatchRecord | null>(null)
  const [deletingId, setDeletingId] = useState<number | null>(null)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)

  const loadBatches = useCallback(async () => {
    setLoading(true)
    setErrorMessage(null)
    try {
      const list = await window.api.listBatches()
      setBatches(list)
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Không tải được danh sách các đợt.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadBatches()
  }, [dataVersion, loadBatches])

  useEffect(() => {
    if (!confirmDelete) return
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Escape' && deletingId === null) {
        setConfirmDelete(null)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [confirmDelete, deletingId])

  const handleConfirmDelete = async (): Promise<void> => {
    if (!confirmDelete) return
    setDeletingId(confirmDelete.id)
    setErrorMessage(null)
    try {
      await window.api.deleteBatch(confirmDelete.id)
      setConfirmDelete(null)
      onBatchDeleted()
      await loadBatches()
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Xóa đợt nhập thất bại.')
    } finally {
      setDeletingId(null)
    }
  }

  return (
    <div className="h-full overflow-y-auto p-6">
      <div className="mx-auto max-w-4xl space-y-4">
        <div>
          <h2 className="font-heading text-xl font-semibold text-foreground">
            Các đợt nhập dữ liệu
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Quản lý từng đợt hồ sơ ngân hàng đã nhập. Xóa một đợt sẽ xóa toàn bộ ảnh chụp (snapshot) của đợt đó và cập nhật lại trạng thái hợp đồng.
          </p>
        </div>

        {errorMessage && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-destructive"
          >
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{errorMessage}</span>
          </div>
        )}

        <div className="overflow-hidden rounded-xl border border-border bg-card">
          {loading ? (
            <div className="p-8 text-center text-sm text-muted-foreground">
              Đang tải danh sách đợt...
            </div>
          ) : batches.length === 0 ? (
            <div className="flex flex-col items-center justify-center p-10 text-center">
              <Layers className="h-8 w-8 text-muted-foreground" aria-hidden="true" />
              <p className="mt-2 text-sm text-muted-foreground">
                Chưa có đợt nhập dữ liệu nào.
              </p>
            </div>
          ) : (
            <table className="w-full text-left text-sm">
              <thead className="border-b border-border bg-muted text-xs font-semibold text-foreground">
                <tr>
                  <th className="px-4 py-3">Tên đợt</th>
                  <th className="px-4 py-3">Tệp nguồn</th>
                  <th className="px-4 py-3 text-right">Số dòng</th>
                  <th className="px-4 py-3">Thời điểm nhập</th>
                  <th className="px-4 py-3 text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {batches.map((batch) => (
                  <tr key={batch.id} className="hover:bg-background/60">
                    <td className="px-4 py-3 font-medium text-foreground">{batch.label}</td>
                    <td className="px-4 py-3 text-xs text-muted-foreground">{batch.filename}</td>
                    <td className="px-4 py-3 text-right font-medium tabular-nums">
                      {batch.rowCount.toLocaleString('vi-VN')}
                    </td>
                    <td className="px-4 py-3 text-xs text-muted-foreground tabular-nums">
                      {formatDateVn(batch.importedAt)}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <button
                        type="button"
                        disabled={deletingId === batch.id}
                        onClick={() => setConfirmDelete(batch)}
                        className="inline-flex items-center gap-1 rounded-md border border-red-200 bg-red-50 px-2.5 py-1.5 text-xs font-medium text-destructive transition-colors hover:bg-red-100 disabled:opacity-50"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Xóa đợt</span>
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {/* Delete confirmation modal */}
      {confirmDelete && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-batch-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-[1px]"
        >
          <div className="w-full max-w-md rounded-xl border border-border bg-card p-5 shadow-xl">
            <h3 id="delete-batch-title" className="font-heading text-base font-semibold text-foreground">
              Xác nhận xóa đợt &ldquo;{confirmDelete.label}&rdquo;?
            </h3>
            <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
              Toàn bộ ảnh chụp dữ liệu của đợt này sẽ bị xóa. Các hợp đồng chỉ xuất hiện duy nhất trong đợt này sẽ bị gỡ bỏ; các hợp đồng có ở đợt khác sẽ quay về dữ liệu của đợt gần nhất còn lại.
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmDelete(null)}
                className="rounded-lg border border-border bg-card px-3.5 py-2 text-xs font-medium text-foreground hover:bg-muted"
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={deletingId !== null}
                onClick={() => void handleConfirmDelete()}
                className="rounded-lg bg-destructive px-3.5 py-2 text-xs font-medium text-destructive-foreground hover:opacity-90 disabled:opacity-50"
              >
                {deletingId !== null ? 'Đang xóa...' : 'Xác nhận xóa'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
