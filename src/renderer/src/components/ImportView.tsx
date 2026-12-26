import { useState, type DragEvent, type ReactElement } from 'react'
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  FileSpreadsheet,
  SlidersHorizontal,
  Upload
} from 'lucide-react'
import { BANK_COLUMNS, type BankColumn } from '@shared/columns'
import type { HeaderInspectionResult, ImportExecutionResult } from '@shared/types'
import { getDefaultBatchLabel } from '../lib/format'

interface ImportViewProps {
  onImportComplete: () => void
  onGoToRecords: () => void
}

export function ImportView({ onImportComplete, onGoToRecords }: ImportViewProps): ReactElement {
  const [batchLabel, setBatchLabel] = useState(getDefaultBatchLabel())
  const [isDragging, setIsDragging] = useState(false)
  const [inspecting, setInspecting] = useState(false)
  const [importing, setImporting] = useState(false)
  const [inspection, setInspection] = useState<HeaderInspectionResult | null>(null)
  const [columnMapping, setColumnMapping] = useState<Record<string, BankColumn | null>>({})
  const [showMapping, setShowMapping] = useState(false)
  const [result, setResult] = useState<ImportExecutionResult | null>(null)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)

  const inspectPath = async (filePath: string): Promise<void> => {
    setInspecting(true)
    setErrorMessage(null)
    setResult(null)
    try {
      const info = await window.api.inspectExcelFile(filePath)
      setInspection(info)
      setColumnMapping(info.autoMapping)
      setShowMapping(info.needsManualMapping)
    } catch (err) {
      setInspection(null)
      setErrorMessage(err instanceof Error ? err.message : 'Không đọc được cấu trúc tệp Excel.')
    } finally {
      setInspecting(false)
    }
  }

  const handleChooseFile = async (): Promise<void> => {
    const filePath = await window.api.selectExcelFile()
    if (filePath) {
      await inspectPath(filePath)
    }
  }

  const handleDrop = async (e: DragEvent<HTMLDivElement>): Promise<void> => {
    e.preventDefault()
    setIsDragging(false)
    const file = e.dataTransfer.files?.[0]
    if (!file) return
    if (!file.name.toLowerCase().endsWith('.xlsx')) {
      setErrorMessage('Vui lòng chọn tệp định dạng .xlsx.')
      return
    }
    const filePath = window.api.getPathForFile(file)
    if (!filePath) {
      setErrorMessage('Không lấy được đường dẫn tệp. Vui lòng dùng nút "Chọn tệp Excel".')
      return
    }
    await inspectPath(filePath)
  }

  const handleExecuteImport = async (): Promise<void> => {
    if (!inspection) return
    if (!batchLabel.trim()) {
      setErrorMessage('Vui lòng nhập tên đợt (VD: Tháng 01/2027).')
      return
    }
    setImporting(true)
    setErrorMessage(null)
    try {
      const res = await window.api.importExcelFile({
        filePath: inspection.filePath,
        label: batchLabel.trim(),
        columnMapping
      })
      setResult(res)
      onImportComplete()
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Quá trình nhập dữ liệu gặp lỗi.')
    } finally {
      setImporting(false)
    }
  }

  const mappedSoHd = Object.values(columnMapping).includes('SỐ HĐ')

  return (
    <div className="h-full overflow-y-auto p-6">
      <div className="mx-auto max-w-4xl space-y-5">
        <div>
          <h2 className="font-heading text-xl font-semibold text-foreground">
            Nhập dữ liệu hồ sơ theo đợt
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Nhập tệp Excel ngân hàng gửi hàng tháng. Hợp đồng trùng số HĐ sẽ được cập nhật dữ liệu mới và tự động lưu lịch sử biến động; bản sao lưu cơ sở dữ liệu được tạo trước mỗi lần nhập.
          </p>
        </div>

        {/* Step 1: Batch label + File Dropzone */}
        <section className="rounded-xl border border-border bg-card p-5 space-y-4">
          <div className="max-w-sm">
            <label htmlFor="batch-label" className="mb-1 block text-xs font-medium text-foreground">
              Tên đợt nhập
            </label>
            <input
              id="batch-label"
              type="text"
              value={batchLabel}
              onChange={(e) => setBatchLabel(e.target.value)}
              placeholder="VD: Tháng 01/2027"
              className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground"
            />
          </div>

          <div
            onDragOver={(e) => {
              e.preventDefault()
              setIsDragging(true)
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={(e) => void handleDrop(e)}
            className={`flex flex-col items-center justify-center rounded-xl border-2 border-dashed p-8 text-center transition-colors duration-150 ${
              isDragging
                ? 'border-primary bg-primary/5'
                : 'border-border bg-background/60 hover:border-primary/60'
            }`}
          >
            <Upload className="h-8 w-8 text-primary" aria-hidden="true" />
            <p className="mt-2 text-sm font-medium text-foreground">
              Kéo thả tệp Excel (.xlsx) vào đây
            </p>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Hoặc nhấn nút bên dưới để chọn tệp từ máy tính (hỗ trợ điều khiển bàn phím)
            </p>
            <button
              type="button"
              disabled={inspecting || importing}
              onClick={() => void handleChooseFile()}
              className="mt-3 inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-xs font-medium text-primary-foreground hover:bg-primary-hover disabled:opacity-50"
            >
              <FileSpreadsheet className="h-4 w-4" aria-hidden="true" />
              <span>{inspecting ? 'Đang kiểm tra tệp...' : 'Chọn tệp Excel'}</span>
            </button>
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
        </section>

        {/* Step 2: Inspection & Column Mapping */}
        {inspection && (
          <section className="rounded-xl border border-border bg-card p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="font-heading text-base font-semibold text-foreground">
                  Tệp đã chọn: {inspection.filename}
                </h3>
                <p className="text-xs text-muted-foreground">
                  Trang tính: <strong>{inspection.sheetName}</strong> • Ước tính{' '}
                  <strong className="tabular-nums">
                    {inspection.rowCountEstimate.toLocaleString('vi-VN')}
                  </strong>{' '}
                  dòng • Khớp tự động{' '}
                  <strong className="tabular-nums">
                    {Object.values(columnMapping).filter(Boolean).length}/{BANK_COLUMNS.length}
                  </strong>{' '}
                  cột chuẩn
                </p>
              </div>

              <button
                type="button"
                onClick={() => setShowMapping((v) => !v)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-background px-3 py-1.5 text-xs font-medium text-foreground hover:bg-muted"
              >
                <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{showMapping ? 'Ẩn bảng ghép cột' : 'Chỉnh ghép cột'}</span>
              </button>
            </div>

            {inspection.needsManualMapping && (
              <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
                <div>
                  <p className="font-medium">
                    Phát hiện tiêu đề cột khác với mẫu chuẩn ({inspection.missingColumns.length} cột
                    thiếu, {inspection.unknownHeaders.length} cột lạ).
                  </p>
                  <p className="mt-0.5">
                    Kiểm tra và điều chỉnh ánh xạ cột bên dưới trước khi bấm nhập.
                  </p>
                </div>
              </div>
            )}

            {showMapping && (
              <div className="max-h-80 overflow-y-auto rounded-lg border border-border">
                <table className="w-full text-left text-xs">
                  <thead className="sticky top-0 bg-muted font-semibold text-foreground">
                    <tr>
                      <th className="px-3 py-2">Tiêu đề trong tệp Excel</th>
                      <th className="px-3 py-2">Ghép vào cột hệ thống</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {inspection.fileHeaders.map((header) => (
                      <tr key={header} className="bg-card">
                        <td className="px-3 py-2 font-medium text-foreground">{header}</td>
                        <td className="px-3 py-2">
                          <select
                            aria-label={`Ghép cột ${header}`}
                            value={columnMapping[header] ?? ''}
                            onChange={(e) =>
                              setColumnMapping((prev) => ({
                                ...prev,
                                [header]: (e.target.value || null) as BankColumn | null
                              }))
                            }
                            className="w-full max-w-xs rounded border border-border bg-background px-2 py-1 text-xs text-foreground"
                          >
                            <option value="">-- Bỏ qua cột này --</option>
                            {BANK_COLUMNS.map((col) => (
                              <option key={col} value={col}>
                                {col}
                              </option>
                            ))}
                          </select>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            <div className="flex items-center justify-between pt-1">
              {!mappedSoHd ? (
                <span className="text-xs font-medium text-destructive">
                  Bắt buộc phải ghép cột &ldquo;SỐ HĐ&rdquo; để tiếp tục.
                </span>
              ) : (
                <span className="text-xs text-muted-foreground">
                  Toàn bộ thao tác nhập chạy trong một giao dịch duy nhất (tự hoàn tác nếu lỗi).
                </span>
              )}

              <button
                type="button"
                disabled={importing || !mappedSoHd}
                onClick={() => void handleExecuteImport()}
                className="inline-flex items-center gap-2 rounded-lg bg-primary px-5 py-2.5 text-sm font-medium text-primary-foreground hover:bg-primary-hover disabled:opacity-50"
              >
                <span>{importing ? 'Đang nhập dữ liệu...' : 'Bắt đầu nhập dữ liệu'}</span>
              </button>
            </div>
          </section>
        )}

        {/* Step 3: Import Summary */}
        {result && (
          <section
            aria-live="polite"
            className="rounded-xl border border-emerald-200 bg-card p-5 space-y-4"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-accent">
                <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
                <h3 className="font-heading text-base font-semibold text-foreground">
                  Nhập hoàn tất đợt &ldquo;{result.label}&rdquo;
                </h3>
              </div>
              <button
                type="button"
                onClick={onGoToRecords}
                className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3.5 py-2 text-xs font-medium text-primary-foreground hover:bg-primary-hover"
              >
                <span>Xem danh sách hồ sơ</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded-lg border border-border bg-background p-3">
                <p className="text-xs text-muted-foreground">Hồ sơ mới</p>
                <p className="mt-1 font-heading text-xl font-semibold text-accent tabular-nums">
                  {result.insertedCount.toLocaleString('vi-VN')}
                </p>
              </div>
              <div className="rounded-lg border border-border bg-background p-3">
                <p className="text-xs text-muted-foreground">Cập nhật đợt mới</p>
                <p className="mt-1 font-heading text-xl font-semibold text-primary tabular-nums">
                  {result.updatedCount.toLocaleString('vi-VN')}
                </p>
              </div>
              <div className="rounded-lg border border-border bg-background p-3">
                <p className="text-xs text-muted-foreground">Không còn trong đợt mới</p>
                <p className="mt-1 font-heading text-xl font-semibold text-foreground tabular-nums">
                  {result.markedMissingCount.toLocaleString('vi-VN')}
                </p>
              </div>
              <div className="rounded-lg border border-border bg-background p-3">
                <p className="text-xs text-muted-foreground">Dòng lỗi</p>
                <p className="mt-1 font-heading text-xl font-semibold text-destructive tabular-nums">
                  {result.errorCount.toLocaleString('vi-VN')}
                </p>
              </div>
            </div>

            {result.mstLookup && <p className="rounded-lg border border-indigo-200 bg-indigo-50 p-3 text-xs text-indigo-900">
              Đã lọc CCCD gồm đúng 9 chữ số từ đợt này và đưa vào hàng đợi Mã số thuế: {result.mstLookup.addedCount.toLocaleString('vi-VN')} mã mới, {result.mstLookup.existingCount.toLocaleString('vi-VN')} mã đã có.
              {result.mstLookup.candidateCount === 0 ? ' Không tìm thấy CCCD 9 chữ số hợp lệ.' : ' Bấm “Chạy tự động” trong tab Mã số thuế để tra cứu.'}
            </p>}

            {result.errors.length > 0 && (
              <div className="rounded-lg border border-red-200 bg-red-50/70 p-3">
                <p className="text-xs font-semibold text-destructive">
                  Danh sách dòng lỗi (chỉ hiển thị số dòng và nguyên nhân):
                </p>
                <ul className="mt-2 max-h-40 space-y-1 overflow-y-auto text-xs text-foreground">
                  {result.errors.map((err, idx) => (
                    <li key={`${err.rowNumber}-${idx}`} className="tabular-nums">
                      Dòng {err.rowNumber}: {err.reason}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </section>
        )}
      </div>
    </div>
  )
}
