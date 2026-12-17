import { useEffect, useRef, useState, type MouseEvent, type ReactElement } from 'react'
import { ChevronLeft, ChevronRight, Code2, FileText, Save } from 'lucide-react'
import type {
  EmailTemplate,
  MailerPreviewPayload,
  MailerRecipient
} from '@shared/mailerTypes'

interface MailerComposerTabProps {
  excelColumns: string[]
  recipientsCount: number
  draft: EmailTemplate & { allowEmptyFallback: boolean }
  defaultPlainTemplate: EmailTemplate
  defaultHtmlTemplate: EmailTemplate
  onDraftChange: (next: EmailTemplate & { allowEmptyFallback: boolean }) => void
  onRecipientsValidated: (recipients: MailerRecipient[]) => void
}

export function MailerComposerTab({
  excelColumns,
  recipientsCount,
  draft,
  defaultPlainTemplate,
  defaultHtmlTemplate,
  onDraftChange,
  onRecipientsValidated
}: MailerComposerTabProps): ReactElement {
  const [previewIdx, setPreviewIdx] = useState(0)
  const [preview, setPreview] = useState<MailerPreviewPayload | null>(null)
  const [saving, setSaving] = useState(false)
  const [savedNotice, setSavedNotice] = useState(false)
  const bodyRef = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    let cancelled = false
    const timer = window.setTimeout(() => {
      window.api
        .mailerPreviewEmail({
          subject: draft.subject,
          body: draft.body,
          isHtml: draft.isHtml,
          allowEmptyFallback: draft.allowEmptyFallback,
          index: previewIdx
        })
        .then((res) => {
          if (!cancelled) setPreview(res)
        })
        .catch(() => {})
    }, 150)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [draft, previewIdx, recipientsCount])

  const handleChipClick = (e: MouseEvent<HTMLButtonElement>, col: string): void => {
    const token = `[${col}]`
    if (e.shiftKey) {
      onDraftChange({
        ...draft,
        subject: draft.subject ? `${draft.subject} ${token}` : token
      })
      return
    }
    const el = bodyRef.current
    if (el) {
      const start = el.selectionStart ?? draft.body.length
      const end = el.selectionEnd ?? draft.body.length
      const nextBody = `${draft.body.slice(0, start)}${token}${draft.body.slice(end)}`
      onDraftChange({ ...draft, body: nextBody })
      window.setTimeout(() => {
        el.focus()
        const pos = start + token.length
        el.setSelectionRange(pos, pos)
      }, 0)
    } else {
      onDraftChange({ ...draft, body: `${draft.body}${token}` })
    }
  }

  const handleSave = async (): Promise<void> => {
    setSaving(true)
    try {
      const res = await window.api.mailerSaveTemplate(draft)
      if (res.ok) {
        onRecipientsValidated(res.recipients)
        setSavedNotice(true)
        window.setTimeout(() => setSavedNotice(false), 1800)
      }
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="mx-auto max-w-6xl space-y-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="font-heading text-lg font-semibold text-foreground">
            Soạn mẫu email & Xem trước trực tiếp
          </h2>
          <p className="text-xs text-muted-foreground">
            Bấm thẻ cột để chèn [Tên cột] vào nội dung (giữ phím Shift khi bấm để chèn vào Tiêu đề).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() =>
              onDraftChange({
                ...draft,
                subject: defaultPlainTemplate.subject,
                body: defaultPlainTemplate.body,
                isHtml: false
              })
            }
            className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-card px-3 py-2 text-xs font-medium text-foreground hover:bg-muted"
          >
            <FileText className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Nạp mẫu văn bản</span>
          </button>

          <button
            type="button"
            onClick={() =>
              onDraftChange({
                ...draft,
                subject: defaultHtmlTemplate.subject,
                body: defaultHtmlTemplate.body,
                isHtml: true
              })
            }
            className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-card px-3 py-2 text-xs font-medium text-foreground hover:bg-muted"
          >
            <Code2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Nạp mẫu HTML</span>
          </button>

          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSave()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-xs font-medium text-primary-foreground hover:bg-primary-hover disabled:opacity-50"
          >
            <Save className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{savedNotice ? 'Đã lưu mẫu!' : saving ? 'Đang lưu...' : 'Lưu mẫu'}</span>
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Editor */}
        <section className="space-y-3 rounded-xl border border-border bg-card p-5 lg:col-span-6">
          <div>
            <label htmlFor="tpl-subject" className="mb-1 block text-xs font-medium text-foreground">
              Tiêu đề email (Subject)
            </label>
            <input
              id="tpl-subject"
              type="text"
              value={draft.subject}
              onChange={(e) => onDraftChange({ ...draft, subject: e.target.value })}
              placeholder="vd: Thông báo thông tin hợp đồng [Số hợp đồng]"
              className="w-full rounded-lg border border-border bg-background px-3 py-2 text-xs text-foreground"
            />
          </div>

          <div className="rounded-lg border border-border bg-background/60 p-3 space-y-2">
            <p className="text-[11px] font-medium text-muted-foreground">
              Chèn nhanh thẻ cột Excel (Shift + Click để chèn vào Tiêu đề):
            </p>
            <div className="flex flex-wrap gap-1.5">
              {excelColumns.map((col) => (
                <button
                  key={col}
                  type="button"
                  onClick={(e) => handleChipClick(e, col)}
                  className="rounded-md border border-primary/30 bg-card px-2 py-1 text-[11px] font-medium text-primary transition-colors hover:bg-primary hover:text-primary-foreground"
                >
                  [{col}]
                </button>
              ))}
            </div>
            {preview && preview.usedTokens.length > 0 && (
              <p className="text-[11px] text-muted-foreground">
                Biến đang dùng: <strong className="text-foreground">{preview.usedTokens.join(', ')}</strong>
              </p>
            )}
          </div>

          <div>
            <div className="mb-1 flex items-center justify-between">
              <label htmlFor="tpl-body" className="text-xs font-medium text-foreground">
                Nội dung email
              </label>
              <div className="inline-flex rounded-lg border border-border bg-background p-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => onDraftChange({ ...draft, isHtml: false })}
                  className={`rounded-md px-2.5 py-1 font-medium ${
                    !draft.isHtml
                      ? 'bg-primary text-primary-foreground'
                      : 'text-foreground hover:bg-muted'
                  }`}
                >
                  Plain Text
                </button>
                <button
                  type="button"
                  onClick={() => onDraftChange({ ...draft, isHtml: true })}
                  className={`rounded-md px-2.5 py-1 font-medium ${
                    draft.isHtml
                      ? 'bg-primary text-primary-foreground'
                      : 'text-foreground hover:bg-muted'
                  }`}
                >
                  HTML
                </button>
              </div>
            </div>
            <textarea
              ref={bodyRef}
              id="tpl-body"
              rows={13}
              value={draft.body}
              onChange={(e) => onDraftChange({ ...draft, body: e.target.value })}
              className="w-full rounded-lg border border-border bg-background p-3 font-mono text-xs leading-relaxed text-foreground"
            />
          </div>

          <label className="flex items-center gap-2 text-xs text-foreground">
            <input
              type="checkbox"
              checked={draft.allowEmptyFallback}
              onChange={(e) =>
                onDraftChange({ ...draft, allowEmptyFallback: e.target.checked })
              }
              className="h-4 w-4 rounded border-border text-primary"
            />
            <span>
              Cho phép để trống nếu ô Excel bị thiếu (tắt để tự chặn gửi nhầm thư thiếu thông tin)
            </span>
          </label>
        </section>

        {/* Live Preview */}
        <section className="flex flex-col rounded-xl border border-border bg-card p-5 lg:col-span-6">
          <div className="mb-3 flex items-center justify-between border-b border-border pb-2.5">
            <h3 className="font-heading text-sm font-semibold text-foreground">
              Xem trước trực tiếp
            </h3>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                aria-label="Người nhận trước"
                disabled={!preview || preview.isSample || preview.index <= 0}
                onClick={() => setPreviewIdx((i) => Math.max(0, i - 1))}
                className="rounded border border-border bg-background p-1 text-foreground hover:bg-muted disabled:opacity-40"
              >
                <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
              <span className="rounded bg-muted px-2.5 py-1 text-[11px] font-medium text-foreground tabular-nums">
                {preview?.isSample
                  ? 'Dữ liệu mẫu giả lập'
                  : `${(preview?.index ?? 0) + 1} / ${preview?.total ?? 0}`}
              </span>
              <button
                type="button"
                aria-label="Người nhận tiếp theo"
                disabled={!preview || preview.isSample || preview.index >= preview.total - 1}
                onClick={() => setPreviewIdx((i) => i + 1)}
                className="rounded border border-border bg-background p-1 text-foreground hover:bg-muted disabled:opacity-40"
              >
                <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>

          {preview && !preview.ok && preview.error && (
            <div
              role="alert"
              className="mb-3 rounded-lg border border-red-200 bg-red-50 p-2.5 text-xs text-destructive"
            >
              {preview.error}
            </div>
          )}

          <div className="flex flex-1 flex-col overflow-hidden rounded-lg border border-border bg-background">
            <div className="space-y-1 border-b border-border bg-muted/50 px-3.5 py-2.5 text-xs">
              <div className="flex gap-2">
                <span className="w-16 shrink-0 text-muted-foreground">Từ:</span>
                <span className="truncate font-medium text-foreground">
                  {preview?.senderEmail ?? '—'}
                </span>
              </div>
              <div className="flex gap-2">
                <span className="w-16 shrink-0 text-muted-foreground">Đến:</span>
                <span className="truncate font-medium text-foreground">
                  {preview?.recipientEmail ?? '—'}
                </span>
              </div>
              <div className="flex gap-2">
                <span className="w-16 shrink-0 text-muted-foreground">Tiêu đề:</span>
                <strong className="font-semibold text-foreground">
                  {preview?.subject || '—'}
                </strong>
              </div>
            </div>

            {preview?.isHtml ? (
              <iframe
                title="Xem trước HTML email"
                sandbox=""
                srcDoc={preview.safeHtml ?? ''}
                className="min-h-[320px] w-full flex-1 border-0 bg-white"
              />
            ) : (
              <pre className="min-h-[320px] flex-1 overflow-auto whitespace-pre-wrap p-4 font-body text-xs leading-relaxed text-foreground">
                {preview?.body ?? ''}
              </pre>
            )}
          </div>
        </section>
      </div>
    </div>
  )
}
