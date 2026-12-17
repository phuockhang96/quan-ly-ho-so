import { useState, type ReactElement } from 'react'
import { Eye, EyeOff, ShieldAlert } from 'lucide-react'
import {
  BANK_FIELD_GROUPS,
  DATE_COLUMNS,
  MONEY_COLUMNS,
  PLAIN_TEXT_ONLY_COLUMNS,
  SENSITIVE_COLUMNS,
  type BankColumn,
  type BankData
} from '@shared/columns'
import { formatDateVn, formatMoney, maskSensitiveValue } from '../../lib/format'

interface BankDataTabProps {
  bankData: BankData
}

function formatFieldDisplay(column: BankColumn, value: string | number | null | undefined): string {
  if (value === null || value === undefined || String(value).trim() === '') return '—'
  if (MONEY_COLUMNS.has(column)) return formatMoney(value)
  if (DATE_COLUMNS.has(column)) return formatDateVn(value)
  return String(value)
}

export function BankDataTab({ bankData }: BankDataTabProps): ReactElement {
  const [revealed, setRevealed] = useState<Record<string, boolean>>({})

  const toggleReveal = (col: BankColumn): void => {
    setRevealed((prev) => ({ ...prev, [col]: !prev[col] }))
  }

  return (
    <div className="space-y-4">
      <div className="flex items-start gap-2 rounded-lg border border-border bg-card p-3 text-xs text-muted-foreground">
        <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
        <p>
          Dữ liệu ngân hàng ở chế độ <strong>chỉ xem</strong>. Các trường nhạy cảm (CCCD, mã BHYT,
          LINK FACE, thông tin tham chiếu) được che mặc định; nhấn biểu tượng con mắt để xem từng
          trường. Trường LINK FACE chỉ hiển thị dạng chữ thuần.
        </p>
      </div>

      {BANK_FIELD_GROUPS.map((group) => (
        <section key={group.id} className="rounded-xl border border-border bg-card p-4">
          <h3 className="mb-3 border-b border-border pb-2 font-heading text-sm font-semibold text-foreground">
            {group.title}
          </h3>
          <dl className="grid grid-cols-1 gap-x-4 gap-y-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {group.columns.map((col) => {
              const rawVal = bankData[col]
              const hasValue =
                rawVal !== null && rawVal !== undefined && String(rawVal).trim() !== ''
              const isSensitive = SENSITIVE_COLUMNS.has(col)
              const isRevealed = Boolean(revealed[col])
              const isPlainTextOnly = PLAIN_TEXT_ONLY_COLUMNS.has(col)

              const displayValue = !hasValue
                ? '—'
                : isSensitive && !isRevealed
                  ? maskSensitiveValue(rawVal)
                  : formatFieldDisplay(col, rawVal)

              return (
                <div
                  key={col}
                  className="rounded-lg border border-border/60 bg-background/50 px-3 py-2"
                >
                  <dt className="flex items-center justify-between gap-2 text-[11px] font-medium text-muted-foreground">
                    <span>{col}</span>
                    {isSensitive && hasValue && (
                      <button
                        type="button"
                        aria-label={isRevealed ? `Ẩn ${col}` : `Hiện ${col}`}
                        onClick={() => toggleReveal(col)}
                        className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium text-primary hover:bg-muted"
                      >
                        {isRevealed ? (
                          <>
                            <EyeOff className="h-3 w-3" aria-hidden="true" />
                            <span>Ẩn</span>
                          </>
                        ) : (
                          <>
                            <Eye className="h-3 w-3" aria-hidden="true" />
                            <span>Hiện</span>
                          </>
                        )}
                      </button>
                    )}
                  </dt>
                  <dd
                    className={`mt-1 text-xs font-medium text-foreground tabular-nums ${
                      isPlainTextOnly ? 'overflow-wrap-anywhere select-text' : 'break-words'
                    }`}
                  >
                    {displayValue}
                  </dd>
                </div>
              )
            })}
          </dl>
        </section>
      ))}
    </div>
  )
}
