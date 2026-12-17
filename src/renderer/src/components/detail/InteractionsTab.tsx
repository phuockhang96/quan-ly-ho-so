import { useState, type FormEvent, type ReactElement } from 'react'
import { Edit2, Plus, Trash2, X } from 'lucide-react'
import type { InteractionRecord } from '@shared/types'
import { formatDateVn, formatMoney } from '../../lib/format'
import { CopyButton } from '../CopyButton'

interface InteractionsTabProps {
  soHd: string
  interactions: InteractionRecord[]
  onChanged: () => Promise<void>
}

interface FormState {
  id: number | null
  date: string
  channel: string
  resultCode: string
  promiseAmount: string
  promiseDate: string
  content: string
}

function getTodayYmd(): string {
  return new Date().toISOString().slice(0, 10)
}

function createEmptyForm(): FormState {
  return {
    id: null,
    date: getTodayYmd(),
    channel: 'Điện thoại',
    resultCode: '',
    promiseAmount: '',
    promiseDate: '',
    content: ''
  }
}

export function InteractionsTab({
  soHd,
  interactions,
  onChanged
}: InteractionsTabProps): ReactElement {
  const [form, setForm] = useState<FormState>(createEmptyForm)
  const [submitting, setSubmitting] = useState(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)

  const handleSubmit = async (e: FormEvent): Promise<void> => {
    e.preventDefault()
    if (!form.date || !form.channel.trim() || !form.resultCode.trim()) {
      setErrorMessage('Vui lòng nhập đầy đủ ngày, kênh liên hệ và mã kết quả.')
      return
    }
    const parsedAmount = form.promiseAmount.trim() ? Number(form.promiseAmount.trim()) : null
    if (form.promiseAmount.trim() && (parsedAmount === null || !Number.isFinite(parsedAmount))) {
      setErrorMessage('Số tiền hẹn không hợp lệ.')
      return
    }

    setSubmitting(true)
    setErrorMessage(null)
    try {
      const payload = {
        soHd,
        date: form.date,
        channel: form.channel.trim(),
        resultCode: form.resultCode.trim(),
        promiseAmount: parsedAmount,
        promiseDate: form.promiseDate.trim() || null,
        content: form.content.trim()
      }
      if (form.id !== null) {
        await window.api.updateInteraction({ id: form.id, ...payload })
      } else {
        await window.api.addInteraction(payload)
      }
      setForm(createEmptyForm())
      await onChanged()
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Không lưu được nhật ký tác động.')
    } finally {
      setSubmitting(false)
    }
  }

  const handleEdit = (item: InteractionRecord): void => {
    setForm({
      id: item.id,
      date: item.date,
      channel: item.channel,
      resultCode: item.resultCode,
      promiseAmount: item.promiseAmount !== null ? String(item.promiseAmount) : '',
      promiseDate: item.promiseDate ?? '',
      content: item.content
    })
  }

  const handleDelete = async (id: number): Promise<void> => {
    setErrorMessage(null)
    try {
      await window.api.deleteInteraction(id)
      if (form.id === id) setForm(createEmptyForm())
      await onChanged()
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Không xóa được nhật ký tác động.')
    }
  }

  return (
    <div className="space-y-4">
      <form onSubmit={(e) => void handleSubmit(e)} className="rounded-xl border border-border bg-card p-4 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="font-heading text-sm font-semibold text-foreground">
            {form.id !== null ? 'Chỉnh sửa nhật ký tác động' : 'Thêm nhật ký tác động'}
          </h3>
          {form.id !== null && (
            <button
              type="button"
              onClick={() => setForm(createEmptyForm())}
              className="inline-flex items-center gap-1 rounded px-2 py-1 text-xs text-muted-foreground hover:bg-muted"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Hủy sửa</span>
            </button>
          )}
        </div>

        {errorMessage && (
          <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-2.5 text-xs text-destructive">
            {errorMessage}
          </div>
        )}

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div>
            <label htmlFor="int-date" className="mb-1 block text-xs font-medium text-foreground">
              Ngày tác động *
            </label>
            <input
              id="int-date"
              type="date"
              required
              value={form.date}
              onChange={(e) => setForm((prev) => ({ ...prev, date: e.target.value }))}
              className="w-full rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs text-foreground"
            />
          </div>

          <div>
            <label htmlFor="int-channel" className="mb-1 block text-xs font-medium text-foreground">
              Kênh liên hệ *
            </label>
            <select
              id="int-channel"
              value={form.channel}
              onChange={(e) => setForm((prev) => ({ ...prev, channel: e.target.value }))}
              className="w-full rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs text-foreground"
            >
              <option value="Điện thoại">Điện thoại</option>
              <option value="SMS">SMS</option>
              <option value="Email">Email</option>
              <option value="Thư thông báo">Thư thông báo</option>
              <option value="Gặp trực tiếp">Gặp trực tiếp</option>
              <option value="Khác">Khác</option>
            </select>
          </div>

          <div>
            <label htmlFor="int-code" className="mb-1 block text-xs font-medium text-foreground">
              Mã kết quả *
            </label>
            <input
              id="int-code"
              type="text"
              required
              placeholder="VD: PTP, KLL, Bận máy..."
              value={form.resultCode}
              onChange={(e) => setForm((prev) => ({ ...prev, resultCode: e.target.value }))}
              className="w-full rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs text-foreground"
            />
          </div>

          <div>
            <label htmlFor="int-amount" className="mb-1 block text-xs font-medium text-foreground">
              Số tiền hẹn (VND)
            </label>
            <input
              id="int-amount"
              type="number"
              min="0"
              placeholder="VD: 2000000"
              value={form.promiseAmount}
              onChange={(e) => setForm((prev) => ({ ...prev, promiseAmount: e.target.value }))}
              className="w-full rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs text-foreground tabular-nums"
            />
          </div>

          <div>
            <label htmlFor="int-pdate" className="mb-1 block text-xs font-medium text-foreground">
              Ngày hẹn thanh toán
            </label>
            <input
              id="int-pdate"
              type="date"
              value={form.promiseDate}
              onChange={(e) => setForm((prev) => ({ ...prev, promiseDate: e.target.value }))}
              className="w-full rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs text-foreground"
            />
          </div>
        </div>

        <div>
          <label htmlFor="int-content" className="mb-1 block text-xs font-medium text-foreground">
            Nội dung trao đổi
          </label>
          <textarea
            id="int-content"
            rows={2}
            value={form.content}
            onChange={(e) => setForm((prev) => ({ ...prev, content: e.target.value }))}
            placeholder="Tóm tắt nội dung trao đổi với khách hàng..."
            className="w-full rounded-lg border border-border bg-background px-3 py-2 text-xs text-foreground"
          />
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={submitting}
            className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-xs font-medium text-primary-foreground hover:bg-primary-hover disabled:opacity-50"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            <span>
              {submitting
                ? 'Đang lưu...'
                : form.id !== null
                  ? 'Cập nhật nhật ký'
                  : 'Thêm nhật ký'}
            </span>
          </button>
        </div>
      </form>

      <section className="rounded-xl border border-border bg-card p-4">
        <h3 className="mb-3 font-heading text-sm font-semibold text-foreground">
          Lịch sử tác động ({interactions.length})
        </h3>
        {interactions.length === 0 ? (
          <p className="text-xs text-muted-foreground">Chưa có nhật ký tác động nào.</p>
        ) : (
          <div className="space-y-2.5">
            {interactions.map((item) => (
              <article
                key={item.id}
                className="rounded-lg border border-border bg-background/60 p-3 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-foreground tabular-nums">
                      {formatDateVn(item.date)}
                    </span>
                    <span className="rounded bg-muted px-2 py-0.5 font-medium text-foreground">
                      {item.channel}
                    </span>
                    <span className="rounded bg-primary/10 px-2 py-0.5 font-semibold text-primary">
                      {item.resultCode}
                    </span>
                  </div>
                  <div className="flex items-center gap-1">
                    <CopyButton
                      value={`${formatDateVn(item.date)} | ${item.channel} | ${item.resultCode}${item.content ? ` | ${item.content}` : ''}`}
                      label="nhật ký tác động"
                      showText
                    />
                    <button
                      type="button"
                      aria-label="Chỉnh sửa nhật ký"
                      onClick={() => handleEdit(item)}
                      className="rounded p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                    >
                      <Edit2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      aria-label="Xóa nhật ký"
                      onClick={() => void handleDelete(item.id)}
                      className="rounded p-1.5 text-muted-foreground hover:bg-red-50 hover:text-destructive"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>

                {(item.promiseAmount !== null || item.promiseDate) && (
                  <p className="mt-1.5 text-xs text-accent tabular-nums">
                    Hẹn thanh toán: <strong>{formatMoney(item.promiseAmount)}</strong>
                    {item.promiseDate ? ` vào ngày ${formatDateVn(item.promiseDate)}` : ''}
                  </p>
                )}

                {item.content && (
                  <p className="mt-1.5 whitespace-pre-wrap text-foreground">{item.content}</p>
                )}
              </article>
            ))}
          </div>
        )}
      </section>
    </div>
  )
}
