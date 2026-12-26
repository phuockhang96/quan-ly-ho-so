import { useEffect, useState, type ReactElement } from 'react'
import { Check, Edit2, Eye, EyeOff, Plus, Save, ShieldCheck, Trash2, X } from 'lucide-react'
import {
  BANK_FIELD_GROUPS,
  DATE_COLUMNS,
  MONEY_COLUMNS,
  SENSITIVE_COLUMNS,
  type BankColumn,
  type BankData
} from '@shared/columns'
import { formatDateVn, formatMoney, maskSensitiveValue } from '../../lib/format'
import { CopyButton } from '../CopyButton'

interface BankDataTabProps {
  bankData: BankData
  facebookLinks: string[]
  onSaveFacebookLinks: (links: string[]) => Promise<void>
}

interface FacebookLinksFieldProps {
  links: string[]
  masked: boolean
  onSave: (links: string[]) => Promise<void>
}

function FacebookLinksField({ links, masked, onSave }: FacebookLinksFieldProps): ReactElement {
  const [editing, setEditing] = useState(false)
  const [draftLinks, setDraftLinks] = useState<string[]>(links)
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!editing) setDraftLinks(links)
  }, [editing, links])

  const startEditing = (): void => {
    setDraftLinks([...links])
    setError(null)
    setSaved(false)
    setEditing(true)
  }

  const saveLinks = async (): Promise<void> => {
    setSaving(true)
    setError(null)
    try {
      await onSave(draftLinks.map((link) => link.trim()).filter(Boolean))
      setEditing(false)
      setSaved(true)
      window.setTimeout(() => setSaved(false), 2000)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không lưu được link Facebook.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="rounded-lg border border-border/60 bg-background/50 px-3 py-2">
      <dt className="flex items-center justify-between gap-2 text-[11px] font-medium text-muted-foreground">
        <span>LINK FACE</span>
        {!editing && (
          <button
            type="button"
            disabled={masked}
            title={masked ? 'Hiện toàn bộ để chỉnh sửa link' : undefined}
            onClick={startEditing}
            className="inline-flex items-center gap-1 rounded-md border border-border bg-card px-2 py-1 text-[11px] font-medium text-foreground hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50"
          >
            {saved ? (
              <>
                <Check className="h-3 w-3" aria-hidden="true" />
                <span>Đã lưu</span>
              </>
            ) : (
              <>
                <Edit2 className="h-3 w-3" aria-hidden="true" />
                <span>Chỉnh sửa</span>
              </>
            )}
          </button>
        )}
      </dt>

      {editing ? (
        <div className="mt-2 space-y-2">
          {draftLinks.map((link, index) => (
            <div key={index} className="flex items-center gap-2">
              <label className="sr-only" htmlFor={`facebook-link-${index}`}>
                Link Facebook {index + 1}
              </label>
              <input
                id={`facebook-link-${index}`}
                type="url"
                value={link}
                onChange={(event) =>
                  setDraftLinks((current) =>
                    current.map((item, itemIndex) => (itemIndex === index ? event.target.value : item))
                  )
                }
                placeholder="https://www.facebook.com/..."
                className="min-w-0 flex-1 rounded-md border border-border bg-background px-2.5 py-1.5 text-xs text-foreground placeholder:text-muted-foreground"
              />
              <button
                type="button"
                aria-label={`Xóa link Facebook ${index + 1}`}
                onClick={() => setDraftLinks((current) => current.filter((_, itemIndex) => itemIndex !== index))}
                className="rounded-md border border-border bg-card p-1.5 text-muted-foreground hover:bg-muted hover:text-destructive"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          ))}

          <button
            type="button"
            onClick={() => setDraftLinks((current) => [...current, ''])}
            className="inline-flex items-center gap-1 rounded-md px-1 py-1 text-xs font-medium text-primary hover:bg-primary/5"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Thêm link</span>
          </button>

          {error && (
            <p role="alert" className="text-xs text-destructive">
              {error}
            </p>
          )}

          <div className="flex justify-end gap-2 border-t border-border/60 pt-2">
            <button
              type="button"
              disabled={saving}
              onClick={() => {
                setError(null)
                setEditing(false)
              }}
              className="inline-flex items-center gap-1 rounded-md border border-border bg-card px-2.5 py-1.5 text-xs text-foreground hover:bg-muted disabled:opacity-50"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Hủy</span>
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => void saveLinks()}
              className="inline-flex items-center gap-1 rounded-md bg-primary px-2.5 py-1.5 text-xs font-medium text-primary-foreground hover:bg-primary-hover disabled:opacity-50"
            >
              <Save className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{saving ? 'Đang lưu...' : 'Lưu link'}</span>
            </button>
          </div>
        </div>
      ) : (
        <dd className="mt-1 space-y-1.5 text-xs font-medium text-foreground">
          {links.length === 0 ? (
            <span className="text-muted-foreground">—</span>
          ) : (
            links.map((link, index) => (
              <div key={`${link}-${index}`} className="flex min-w-0 items-start justify-between gap-2">
                <span className="min-w-0 break-all select-text">
                  {masked ? maskSensitiveValue(link) : link}
                </span>
                <CopyButton value={link} label={`Link Facebook ${index + 1}`} showText />
              </div>
            ))
          )}
        </dd>
      )}
    </div>
  )
}

function formatFieldDisplay(column: BankColumn, value: string | number | null | undefined): string {
  if (value === null || value === undefined || String(value).trim() === '') return '—'
  if (MONEY_COLUMNS.has(column)) return formatMoney(value)
  if (DATE_COLUMNS.has(column)) return formatDateVn(value)
  return String(value)
}

export function BankDataTab({ bankData, facebookLinks, onSaveFacebookLinks }: BankDataTabProps): ReactElement {
  const [maskSensitive, setMaskSensitive] = useState(false)

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-card p-3 text-xs text-muted-foreground">
        <div className="flex items-start gap-2">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
          <p>
            Dữ liệu ngân hàng lấy từ tệp Excel; CC NEW tự đồng bộ kết quả MST 12 chữ số theo CMND/CCCD. LINK FACE có thể chỉnh sửa tại đây.
            Nhấn nút <strong>Copy</strong> ở từng ô để sao chép nhanh giá trị.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setMaskSensitive((v) => !v)}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-border bg-background px-2.5 py-1 text-xs font-medium text-foreground hover:bg-muted"
        >
          {maskSensitive ? (
            <>
              <Eye className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Hiện toàn bộ</span>
            </>
          ) : (
            <>
              <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Tạm che nhạy cảm</span>
            </>
          )}
        </button>
      </div>

      {BANK_FIELD_GROUPS.map((group) => (
        <section key={group.id} className="rounded-xl border border-border bg-card p-4">
          <h3 className="mb-3 border-b border-border pb-2 font-heading text-sm font-semibold text-foreground">
            {group.title}
          </h3>
          <dl className="grid grid-cols-1 gap-x-4 gap-y-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {group.columns.map((col) => {
              if (col === 'LINK FACE') {
                return (
                  <FacebookLinksField
                    key={col}
                    links={facebookLinks}
                    masked={maskSensitive}
                    onSave={onSaveFacebookLinks}
                  />
                )
              }

              const rawVal = bankData[col]
              const hasValue =
                rawVal !== null && rawVal !== undefined && String(rawVal).trim() !== ''
              const isSensitive = SENSITIVE_COLUMNS.has(col)
              const isMasked = isSensitive && maskSensitive
              const formatted = formatFieldDisplay(col, rawVal)
              const displayValue = !hasValue
                ? '—'
                : isMasked
                  ? maskSensitiveValue(rawVal)
                  : formatted

              // Copy raw string for IDs/phones/money numbers or formatted date for dates
              const copyTarget = !hasValue
                ? null
                : DATE_COLUMNS.has(col)
                  ? formatted
                  : String(rawVal)

              return (
                <div
                  key={col}
                  className="rounded-lg border border-border/60 bg-background/50 px-3 py-2"
                >
                  <dt className="flex items-center justify-between gap-2 text-[11px] font-medium text-muted-foreground">
                    <span>{col}</span>
                    {hasValue && <CopyButton value={copyTarget} label={col} showText />}
                  </dt>
                  <dd
                    className="mt-1 break-words text-xs font-medium tabular-nums text-foreground"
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
