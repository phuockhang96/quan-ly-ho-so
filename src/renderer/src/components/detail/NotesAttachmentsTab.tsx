import { useState, type FormEvent, type ReactElement } from 'react'
import { ExternalLink, Paperclip, Plus, Trash2 } from 'lucide-react'
import type { AttachmentRecord, NoteRecord } from '@shared/types'
import { formatDateVn } from '../../lib/format'
import { CopyButton } from '../CopyButton'

interface NotesAttachmentsTabProps {
  customerId: number
  notes: NoteRecord[]
  attachments: AttachmentRecord[]
  onChanged: () => Promise<void>
}

export function NotesAttachmentsTab({
  customerId,
  notes,
  attachments,
  onChanged
}: NotesAttachmentsTabProps): ReactElement {
  const [noteInput, setNoteInput] = useState('')
  const [savingNote, setSavingNote] = useState(false)
  const [addingFile, setAddingFile] = useState(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)

  const handleAddNote = async (e: FormEvent): Promise<void> => {
    e.preventDefault()
    if (!noteInput.trim()) return
    setSavingNote(true)
    setErrorMessage(null)
    try {
      await window.api.addNote({ customerId, content: noteInput.trim() })
      setNoteInput('')
      await onChanged()
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Không thêm được ghi chú.')
    } finally {
      setSavingNote(false)
    }
  }

  const handleDeleteNote = async (id: number): Promise<void> => {
    setErrorMessage(null)
    try {
      await window.api.deleteNote(id)
      await onChanged()
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Không xóa được ghi chú.')
    }
  }

  const handlePickAttachment = async (): Promise<void> => {
    setAddingFile(true)
    setErrorMessage(null)
    try {
      const added = await window.api.pickAndAddAttachment(customerId)
      if (added) {
        await onChanged()
      }
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Không đính kèm được tệp.')
    } finally {
      setAddingFile(false)
    }
  }

  const handleOpenAttachment = async (id: number): Promise<void> => {
    setErrorMessage(null)
    try {
      await window.api.openAttachment(id)
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Không mở được tệp đính kèm.')
    }
  }

  const handleDeleteAttachment = async (id: number): Promise<void> => {
    setErrorMessage(null)
    try {
      await window.api.deleteAttachment(id)
      await onChanged()
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Không xóa được tệp đính kèm.')
    }
  }

  return (
    <div className="space-y-4">
      {errorMessage && (
        <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-destructive">
          {errorMessage}
        </div>
      )}

      {/* Notes */}
      <section className="rounded-xl border border-border bg-card p-4 space-y-3">
        <h3 className="font-heading text-sm font-semibold text-foreground">
          Ghi chú ({notes.length})
        </h3>
        <form onSubmit={(e) => void handleAddNote(e)} className="space-y-2">
          <label htmlFor="customer-note" className="sr-only">
            Nội dung ghi chú mới
          </label>
          <textarea
            id="customer-note"
            rows={3}
            value={noteInput}
            onChange={(e) => setNoteInput(e.target.value)}
            placeholder="Nhập ghi chú xử lý hồ sơ..."
            className="w-full rounded-lg border border-border bg-background px-3 py-2 text-xs text-foreground placeholder:text-muted-foreground"
          />
          <div className="flex justify-end">
            <button
              type="submit"
              disabled={savingNote || !noteInput.trim()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3.5 py-2 text-xs font-medium text-primary-foreground hover:bg-primary-hover disabled:opacity-50"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{savingNote ? 'Đang lưu...' : 'Thêm ghi chú'}</span>
            </button>
          </div>
        </form>

        {notes.length === 0 ? (
          <p className="text-xs text-muted-foreground">Chưa có ghi chú nào.</p>
        ) : (
          <ul className="space-y-2">
            {notes.map((n) => (
              <li
                key={n.id}
                className="flex items-start justify-between gap-3 rounded-lg border border-border bg-background/60 p-3 text-xs"
              >
                <div className="min-w-0 flex-1">
                  <p className="text-[11px] text-muted-foreground tabular-nums">
                    {formatDateVn(n.createdAt)}
                  </p>
                  <p className="mt-1 whitespace-pre-wrap text-foreground">{n.content}</p>
                </div>
                <div className="flex items-center gap-1">
                  <CopyButton value={n.content} label="ghi chú" showText />
                  <button
                    type="button"
                    aria-label="Xóa ghi chú"
                    onClick={() => void handleDeleteNote(n.id)}
                    className="rounded p-1.5 text-muted-foreground hover:bg-red-50 hover:text-destructive"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Attachments */}
      <section className="rounded-xl border border-border bg-card p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-heading text-sm font-semibold text-foreground">
            Tệp đính kèm ({attachments.length})
          </h3>
          <button
            type="button"
            disabled={addingFile}
            onClick={() => void handlePickAttachment()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-background px-3 py-1.5 text-xs font-medium text-foreground hover:bg-muted disabled:opacity-50"
          >
            <Paperclip className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{addingFile ? 'Đang tải lên...' : 'Đính kèm tệp'}</span>
          </button>
        </div>

        <p className="text-xs text-muted-foreground">
          Tệp đính kèm (biên lai, văn bản ngân hàng gửi...) được sao chép lưu trữ cục bộ cùng dữ liệu ứng dụng.
        </p>

        {attachments.length === 0 ? (
          <p className="text-xs text-muted-foreground">Chưa có tệp đính kèm nào.</p>
        ) : (
          <ul className="divide-y divide-border rounded-lg border border-border">
            {attachments.map((att) => (
              <li
                key={att.id}
                className="flex items-center justify-between gap-3 bg-background/50 px-3 py-2.5 text-xs"
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium text-foreground">{att.filename}</p>
                  <p className="text-[11px] text-muted-foreground tabular-nums">
                    {formatDateVn(att.createdAt)}
                  </p>
                </div>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    aria-label={`Mở tệp ${att.filename}`}
                    onClick={() => void handleOpenAttachment(att.id)}
                    className="inline-flex items-center gap-1 rounded border border-border bg-card px-2 py-1 text-xs font-medium text-foreground hover:bg-muted"
                  >
                    <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Mở</span>
                  </button>
                  <button
                    type="button"
                    aria-label={`Xóa tệp ${att.filename}`}
                    onClick={() => void handleDeleteAttachment(att.id)}
                    className="rounded p-1.5 text-muted-foreground hover:bg-red-50 hover:text-destructive"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}
