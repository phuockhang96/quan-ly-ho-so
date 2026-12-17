import { useMemo, useState, type FormEvent, type ReactElement } from 'react'
import { Check, Save } from 'lucide-react'
import {
  ALLOWED_UPDATE_FIELDS,
  CUSTOMER_UPDATE_FIELD_META,
  type CustomerUpdateField
} from '@shared/columns'
import type { CustomerUpdateRecord } from '@shared/types'
import { formatDateVn } from '../../lib/format'
import { CopyButton } from '../CopyButton'

interface UpdatesTabProps {
  customerId: number
  updates: CustomerUpdateRecord[]
  onUpdated: () => Promise<void>
}

export function UpdatesTab({ customerId, updates, onUpdated }: UpdatesTabProps): ReactElement {
  const [drafts, setDrafts] = useState<Record<CustomerUpdateField, string>>({
    sdt_moi: '',
    dia_chi_lien_he: '',
    khung_gio_lien_he: '',
    tinh_hinh_kh_trinh_bay: '',
    de_xuat_tra_no: ''
  })
  const [savingField, setSavingField] = useState<CustomerUpdateField | null>(null)
  const [savedField, setSavedField] = useState<CustomerUpdateField | null>(null)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)

  const latestByField = useMemo(() => {
    const map = new Map<CustomerUpdateField, CustomerUpdateRecord>()
    for (const u of updates) {
      if (!map.has(u.field)) {
        map.set(u.field, u)
      }
    }
    return map
  }, [updates])

  const handleSave = async (e: FormEvent, field: CustomerUpdateField): Promise<void> => {
    e.preventDefault()
    const val = drafts[field].trim()
    if (!val) return
    setSavingField(field)
    setErrorMessage(null)
    try {
      await window.api.saveCustomerUpdate({ customerId, field, value: val })
      setDrafts((prev) => ({ ...prev, [field]: '' }))
      setSavedField(field)
      window.setTimeout(() => {
        setSavedField((cur) => (cur === field ? null : cur))
      }, 2000)
      await onUpdated()
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Không lưu được thông tin cập nhật.')
    } finally {
      setSavingField(null)
    }
  }

  return (
    <div className="space-y-5">
      <div className="rounded-lg border border-border bg-card p-3 text-xs text-muted-foreground">
        Chỉ ghi nhận thông tin <strong>do chính khách hàng cung cấp</strong>. Mỗi lần lưu được giữ lại trong lịch sử thay đổi bên dưới.
      </div>

      {errorMessage && (
        <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-destructive">
          {errorMessage}
        </div>
      )}

      <div className="space-y-3">
        {ALLOWED_UPDATE_FIELDS.map((field) => {
          const meta = CUSTOMER_UPDATE_FIELD_META[field]
          const latest = latestByField.get(field)
          const inputId = `update-field-${field}`
          const isSaving = savingField === field
          const isSaved = savedField === field

          return (
            <form
              key={field}
              onSubmit={(e) => void handleSave(e, field)}
              className="rounded-xl border border-border bg-card p-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label htmlFor={inputId} className="text-xs font-semibold text-foreground">
                  {meta.label}
                </label>
                <span className="rounded bg-muted px-2 py-0.5 text-[11px] text-muted-foreground">
                  Nguồn: Khách hàng cung cấp
                </span>
              </div>

              {latest && (
                <div className="mt-2 rounded-md border border-border/70 bg-background px-3 py-2 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] text-muted-foreground">
                      Giá trị hiện tại ({formatDateVn(latest.createdAt)}):
                    </span>
                    <CopyButton value={latest.value} label={meta.label} showText />
                  </div>
                  <p className="mt-0.5 whitespace-pre-wrap font-medium text-foreground">
                    {latest.value}
                  </p>
                </div>
              )}

              <div className="mt-2.5 flex flex-col gap-2 sm:flex-row sm:items-start">
                {meta.multiline ? (
                  <textarea
                    id={inputId}
                    rows={2}
                    value={drafts[field]}
                    onChange={(e) =>
                      setDrafts((prev) => ({ ...prev, [field]: e.target.value }))
                    }
                    placeholder={meta.placeholder}
                    className="flex-1 rounded-lg border border-border bg-background px-3 py-2 text-xs text-foreground placeholder:text-muted-foreground"
                  />
                ) : (
                  <input
                    id={inputId}
                    type="text"
                    value={drafts[field]}
                    onChange={(e) =>
                      setDrafts((prev) => ({ ...prev, [field]: e.target.value }))
                    }
                    placeholder={meta.placeholder}
                    className="flex-1 rounded-lg border border-border bg-background px-3 py-2 text-xs text-foreground placeholder:text-muted-foreground"
                  />
                )}

                <button
                  type="submit"
                  disabled={isSaving || !drafts[field].trim()}
                  className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg bg-primary px-3.5 py-2 text-xs font-medium text-primary-foreground hover:bg-primary-hover disabled:opacity-50"
                >
                  {isSaved ? (
                    <>
                      <Check className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Đã lưu</span>
                    </>
                  ) : (
                    <>
                      <Save className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{isSaving ? 'Đang lưu...' : 'Lưu cập nhật'}</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          )
        })}
      </div>

      {/* History of updates */}
      <section className="rounded-xl border border-border bg-card p-4">
        <h3 className="mb-3 font-heading text-sm font-semibold text-foreground">
          Lịch sử cập nhật ({updates.length})
        </h3>
        {updates.length === 0 ? (
          <p className="text-xs text-muted-foreground">Chưa có cập nhật nào được ghi nhận.</p>
        ) : (
          <ul className="divide-y divide-border text-xs">
            {updates.map((u) => (
              <li key={u.id} className="py-2.5 first:pt-0 last:pb-0">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-foreground">
                    {CUSTOMER_UPDATE_FIELD_META[u.field].label}
                  </span>
                  <div className="flex items-center gap-2">
                    <CopyButton
                      value={u.value}
                      label={CUSTOMER_UPDATE_FIELD_META[u.field].label}
                      showText
                    />
                    <span className="text-[11px] text-muted-foreground tabular-nums">
                      {formatDateVn(u.createdAt)}
                    </span>
                  </div>
                </div>
                <p className="mt-1 whitespace-pre-wrap text-foreground">{u.value}</p>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}
