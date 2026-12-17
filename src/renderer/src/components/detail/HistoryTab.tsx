import { useMemo, useState, type ReactElement } from 'react'
import { Eye, EyeOff } from 'lucide-react'
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis
} from 'recharts'
import {
  BANK_COLUMNS,
  DATE_COLUMNS,
  MONEY_COLUMNS,
  SENSITIVE_COLUMNS,
  type BankColumn
} from '@shared/columns'
import type { ContractSnapshotRecord } from '@shared/types'
import { formatDateVn, formatMoney, maskSensitiveValue } from '../../lib/format'
import { CopyButton } from '../CopyButton'

interface HistoryTabProps {
  snapshots: ContractSnapshotRecord[]
}

interface DiffEntry {
  fromBatch: string
  toBatch: string
  column: BankColumn
  oldValue: string | number | null
  newValue: string | number | null
}

function formatDiffVal(
  col: BankColumn,
  val: string | number | null,
  revealSensitive: boolean
): string {
  if (val === null || val === undefined || String(val).trim() === '') return '—'
  if (SENSITIVE_COLUMNS.has(col) && !revealSensitive) {
    return maskSensitiveValue(val)
  }
  if (MONEY_COLUMNS.has(col)) return formatMoney(val)
  if (DATE_COLUMNS.has(col)) return formatDateVn(val)
  return String(val)
}

export function HistoryTab({ snapshots }: HistoryTabProps): ReactElement {
  const [revealSensitive, setRevealSensitive] = useState(true)

  const chartData = useMemo(
    () =>
      snapshots.map((snap) => ({
        batch: snap.batchLabel,
        tongNo: typeof snap.bankData['TỔNG NỢ'] === 'number' ? snap.bankData['TỔNG NỢ'] : 0,
        dpd: typeof snap.bankData['DPD'] === 'number' ? snap.bankData['DPD'] : 0
      })),
    [snapshots]
  )

  const diffs = useMemo<DiffEntry[]>(() => {
    const changes: DiffEntry[] = []
    for (let i = 1; i < snapshots.length; i++) {
      const prev = snapshots[i - 1]
      const curr = snapshots[i]
      for (const col of BANK_COLUMNS) {
        const oldVal = prev.bankData[col] ?? null
        const newVal = curr.bankData[col] ?? null
        if (String(oldVal ?? '') !== String(newVal ?? '')) {
          changes.push({
            fromBatch: prev.batchLabel,
            toBatch: curr.batchLabel,
            column: col,
            oldValue: oldVal,
            newValue: newVal
          })
        }
      }
    }
    return changes
  }, [snapshots])

  if (snapshots.length === 0) {
    return (
      <div className="rounded-xl border border-border bg-card p-6 text-center text-sm text-muted-foreground">
        Chưa có dữ liệu lịch sử theo đợt.
      </div>
    )
  }

  return (
    <div className="space-y-4">
      <section className="rounded-xl border border-border bg-card p-4">
        <h3 className="font-heading text-sm font-semibold text-foreground">
          Biến động Tổng nợ và DPD theo đợt
        </h3>
        <div className="mt-3 h-64 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={chartData} margin={{ top: 8, right: 16, left: 8, bottom: 8 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#E0E7FF" />
              <XAxis dataKey="batch" tick={{ fontSize: 12, fill: '#475569' }} />
              <YAxis
                yAxisId="left"
                tick={{ fontSize: 11, fill: '#475569' }}
                tickFormatter={(v: number) => `${Math.round(v / 1_000_000)}tr`}
              />
              <YAxis
                yAxisId="right"
                orientation="right"
                tick={{ fontSize: 11, fill: '#475569' }}
              />
              <Tooltip
                formatter={(value: number, name: string) =>
                  name === 'Tổng nợ' ? formatMoney(value) : `${value} ngày`
                }
              />
              <Legend wrapperStyle={{ fontSize: 12 }} />
              <Line
                yAxisId="left"
                type="monotone"
                dataKey="tongNo"
                name="Tổng nợ"
                stroke="#4F46E5"
                strokeWidth={2}
                dot={{ r: 4 }}
              />
              <Line
                yAxisId="right"
                type="monotone"
                dataKey="dpd"
                name="DPD"
                stroke="#059669"
                strokeWidth={2}
                dot={{ r: 4 }}
              />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </section>

      <section className="rounded-xl border border-border bg-card p-4">
        <div className="mb-3 flex items-center justify-between gap-2">
          <h3 className="font-heading text-sm font-semibold text-foreground">
            Các trường thay đổi giữa các đợt ({diffs.length})
          </h3>
          {diffs.some((d) => SENSITIVE_COLUMNS.has(d.column)) && (
            <button
              type="button"
              onClick={() => setRevealSensitive((v) => !v)}
              className="inline-flex items-center gap-1 rounded-md border border-border bg-background px-2.5 py-1 text-xs font-medium text-foreground hover:bg-muted"
            >
              {revealSensitive ? (
                <>
                  <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Ẩn trường nhạy cảm</span>
                </>
              ) : (
                <>
                  <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Hiện trường nhạy cảm</span>
                </>
              )}
            </button>
          )}
        </div>

        {snapshots.length < 2 ? (
          <p className="text-xs text-muted-foreground">
            Cần ít nhất 2 đợt nhập dữ liệu để so sánh thay đổi giữa các tháng.
          </p>
        ) : diffs.length === 0 ? (
          <p className="text-xs text-muted-foreground">
            Không có trường dữ liệu nào thay đổi giữa các đợt đã nhập.
          </p>
        ) : (
          <div className="overflow-x-auto rounded-lg border border-border">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-border bg-muted font-semibold text-foreground">
                <tr>
                  <th className="px-3 py-2">Giai đoạn</th>
                  <th className="px-3 py-2">Trường dữ liệu</th>
                  <th className="px-3 py-2">Giá trị cũ</th>
                  <th className="px-3 py-2">Giá trị mới</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {diffs.map((d, idx) => (
                  <tr key={`${d.fromBatch}-${d.toBatch}-${d.column}-${idx}`} className="bg-card">
                    <td className="whitespace-nowrap px-3 py-2 text-muted-foreground">
                      {d.fromBatch} → {d.toBatch}
                    </td>
                    <td className="px-3 py-2 font-medium text-foreground">{d.column}</td>
                    <td className="px-3 py-2 text-muted-foreground tabular-nums overflow-wrap-anywhere">
                      <span className="inline-flex items-center gap-1">
                        <span>{formatDiffVal(d.column, d.oldValue, revealSensitive)}</span>
                        <CopyButton value={d.oldValue} label={`${d.column} cũ`} />
                      </span>
                    </td>
                    <td className="px-3 py-2 font-medium text-primary tabular-nums overflow-wrap-anywhere">
                      <span className="inline-flex items-center gap-1">
                        <span>{formatDiffVal(d.column, d.newValue, revealSensitive)}</span>
                        <CopyButton value={d.newValue} label={`${d.column} mới`} />
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  )
}
