import { useState, type ReactElement } from 'react'
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  ListChecks,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  Send,
  Square,
  XCircle
} from 'lucide-react'
import type {
  EmailTemplate,
  MailAccount,
  MailerSendStatusPayload,
  SendConfig
} from '@shared/mailerTypes'

interface MailerSendTabProps {
  accounts: MailAccount[]
  recipientsCount: number
  templateDraft: EmailTemplate & { allowEmptyFallback: boolean }
  sendConfig: SendConfig
  sendStatus: MailerSendStatusPayload
  onSendConfigChange: (next: SendConfig) => void
  onRefreshStatus: () => Promise<void>
}

export function MailerSendTab({
  accounts,
  recipientsCount,
  templateDraft,
  sendConfig,
  sendStatus,
  onSendConfigChange,
  onRefreshStatus
}: MailerSendTabProps): ReactElement {
  const [autoBounce, setAutoBounce] = useState(true)
  const [actionError, setActionError] = useState<string | null>(null)
  const [actionNote, setActionNote] = useState<string | null>(null)

  const enabledAccounts = accounts.filter((a) => a.enabled)
  const pct =
    sendStatus.total > 0
      ? Math.min(100, Math.round((sendStatus.processed / sendStatus.total) * 100))
      : 0

  const handleStart = async (retryFailedOnly = false): Promise<void> => {
    setActionError(null)
    setActionNote(null)
    const selectedId =
      sendConfig.mode === 'single'
        ? sendConfig.selectedAccountId || enabledAccounts[0]?.id || ''
        : ''

    const res = await window.api.mailerStartSending({
      mode: sendConfig.mode,
      selectedAccountId: selectedId,
      delayMinSeconds: sendConfig.delayMinSeconds,
      delayMaxSeconds: sendConfig.delayMaxSeconds,
      autoCheckBounce: autoBounce,
      retryFailedOnly,
      template: templateDraft
    })

    if (!res.ok) {
      setActionError(res.error ?? 'Không bắt đầu gửi được.')
      return
    }
    await onRefreshStatus()
  }

  const handleTogglePause = async (): Promise<void> => {
    await window.api.mailerTogglePause()
    await onRefreshStatus()
  }

  const handleCancel = async (): Promise<void> => {
    await window.api.mailerCancelSending()
    await onRefreshStatus()
  }

  const handleCheckBounce = async (): Promise<void> => {
    setActionError(null)
    const res = await window.api.mailerCheckBouncesNow()
    if (!res.ok && res.error) {
      setActionError(res.error)
    }
    await onRefreshStatus()
  }

  const handleExportReport = async (): Promise<void> => {
    setActionError(null)
    setActionNote(null)
    const res = await window.api.mailerExportReport()
    if (res.canceled) return
    if (!res.ok) {
      setActionError(res.error ?? 'Không xuất được báo cáo.')
      return
    }
    setActionNote('Đã xuất tệp báo cáo kết quả gửi mail.')
  }

  const hasRetryable = sendStatus.results.some(
    (r) => r.status === 'failed' || r.status === 'bounced' || r.status === 'cancelled'
  )

  return (
    <div className="mx-auto flex h-full max-w-6xl flex-col space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-heading text-lg font-semibold text-foreground">
            Gửi hàng loạt & Kiểm tra thư trả lại (Bounce IMAP)
          </h2>
          <p className="text-xs text-muted-foreground">
            Xoay vòng nhiều tài khoản SMTP kèm delay ngẫu nhiên và quét Hộp thư đến (IMAP 993) phát hiện lỗi 550 địa chỉ không tồn tại.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={sendStatus.isSending || sendStatus.isCheckingBounces || recipientsCount === 0}
            onClick={() => void handleStart(false)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-4 py-2 text-xs font-medium text-white hover:opacity-90 disabled:opacity-50"
          >
            <Send className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Bắt đầu gửi ({recipientsCount})</span>
          </button>

          <button
            type="button"
            disabled={!sendStatus.isSending}
            onClick={() => void handleTogglePause()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-2 text-xs font-medium text-amber-900 hover:bg-amber-100 disabled:opacity-40"
          >
            {sendStatus.isPaused ? (
              <>
                <Play className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Tiếp tục</span>
              </>
            ) : (
              <>
                <Pause className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Tạm dừng</span>
              </>
            )}
          </button>

          <button
            type="button"
            disabled={!sendStatus.isSending}
            onClick={() => void handleCancel()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-destructive px-3.5 py-2 text-xs font-medium text-destructive-foreground hover:opacity-90 disabled:opacity-40"
          >
            <Square className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Hủy</span>
          </button>
        </div>
      </div>

      {/* Send Settings & Progress Card */}
      <section className="space-y-3 rounded-xl border border-border bg-card p-4">
        <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex flex-wrap items-center gap-4">
            <label className="inline-flex items-center gap-1.5 font-medium text-foreground">
              <input
                type="radio"
                name="sendMode"
                checked={sendConfig.mode === 'round_robin'}
                onChange={() => onSendConfigChange({ ...sendConfig, mode: 'round_robin' })}
              />
              <span>Xoay vòng tất cả tài khoản đang bật</span>
            </label>

            <label className="inline-flex items-center gap-1.5 font-medium text-foreground">
              <input
                type="radio"
                name="sendMode"
                checked={sendConfig.mode === 'single'}
                onChange={() =>
                  onSendConfigChange({
                    ...sendConfig,
                    mode: 'single',
                    selectedAccountId:
                      sendConfig.selectedAccountId || enabledAccounts[0]?.id || ''
                  })
                }
              />
              <span>Chỉ dùng 1 tài khoản:</span>
            </label>

            <select
              aria-label="Chọn 1 tài khoản gửi"
              disabled={sendConfig.mode !== 'single'}
              value={sendConfig.selectedAccountId}
              onChange={(e) =>
                onSendConfigChange({ ...sendConfig, selectedAccountId: e.target.value })
              }
              className="rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs text-foreground disabled:opacity-50"
            >
              <option value="">-- Chọn tài khoản --</option>
              {enabledAccounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.email}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-2">
            <span className="font-medium text-muted-foreground">Delay (giây):</span>
            <input
              type="number"
              aria-label="Delay tối thiểu"
              step="0.5"
              min="0"
              value={sendConfig.delayMinSeconds}
              onChange={(e) =>
                onSendConfigChange({
                  ...sendConfig,
                  delayMinSeconds: Number(e.target.value)
                })
              }
              className="w-20 rounded-lg border border-border bg-background px-2 py-1 text-xs text-foreground tabular-nums"
            />
            <span className="text-muted-foreground">đến</span>
            <input
              type="number"
              aria-label="Delay tối đa"
              step="0.5"
              min="0"
              value={sendConfig.delayMaxSeconds}
              onChange={(e) =>
                onSendConfigChange({
                  ...sendConfig,
                  delayMaxSeconds: Number(e.target.value)
                })
              }
              className="w-20 rounded-lg border border-border bg-background px-2 py-1 text-xs text-foreground tabular-nums"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3 text-xs">
          <label className="inline-flex items-center gap-2 text-foreground">
            <input
              type="checkbox"
              checked={autoBounce}
              onChange={(e) => setAutoBounce(e.target.checked)}
              className="h-4 w-4 rounded border-border text-primary"
            />
            <span>
              Tự động quét Hộp thư đến (IMAP) phát hiện thư trả lại (Bounce 550) sau khi gửi xong 15 giây
            </span>
          </label>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={
                sendStatus.isSending ||
                sendStatus.isCheckingBounces ||
                sendStatus.results.length === 0
              }
              onClick={() => void handleCheckBounce()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground hover:bg-primary-hover disabled:opacity-40"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${sendStatus.isCheckingBounces ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              <span>
                {sendStatus.isCheckingBounces ? 'Đang quét IMAP...' : 'Kiểm tra Bounce (IMAP)'}
              </span>
            </button>

            <button
              type="button"
              disabled={sendStatus.isSending || !hasRetryable}
              onClick={() => void handleStart(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-background px-3 py-1.5 text-xs font-medium text-foreground hover:bg-muted disabled:opacity-40"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Gửi lại mail lỗi</span>
            </button>

            <button
              type="button"
              disabled={sendStatus.results.length === 0}
              onClick={() => void handleExportReport()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-background px-3 py-1.5 text-xs font-medium text-foreground hover:bg-muted disabled:opacity-40"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Xuất báo cáo Excel/CSV</span>
            </button>
          </div>
        </div>

        {/* Progress Bar */}
        <div className="space-y-1">
          <div className="h-2.5 w-full overflow-hidden rounded-full bg-muted">
            <div
              style={{ width: `${pct}%` }}
              className="h-full bg-primary transition-all duration-200"
            />
          </div>
          <div className="flex flex-wrap items-center justify-between text-xs text-muted-foreground">
            <span>
              {sendStatus.isSending
                ? sendStatus.isPaused
                  ? 'Đang tạm dừng...'
                  : `Đang gửi (${sendStatus.processed}/${sendStatus.total})...`
                : sendStatus.isCheckingBounces
                  ? 'Đang quét hộp thư đến (IMAP) để tìm thông báo Bounce...'
                  : sendStatus.autoBouncePending
                    ? 'Đã gửi xong — sẽ tự động quét Bounce sau ít giây...'
                    : sendStatus.total > 0
                      ? `Hoàn tất đợt gửi (${sendStatus.processed}/${sendStatus.total}).`
                      : 'Sẵn sàng gửi.'}
            </span>
            <span className="font-medium tabular-nums">{pct}%</span>
          </div>
        </div>

        {(actionError || sendStatus.lastError) && (
          <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-2.5 text-xs text-destructive">
            {actionError || sendStatus.lastError}
          </div>
        )}
        {actionNote && (
          <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-2.5 text-xs text-accent">
            {actionNote}
          </div>
        )}
        {sendStatus.bounceWarnings.length > 0 && (
          <div className="rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-xs text-amber-900">
            {sendStatus.bounceWarnings.map((w, idx) => (
              <p key={idx}>{w}</p>
            ))}
          </div>
        )}
      </section>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="flex items-center gap-3 rounded-xl border border-border bg-card p-3.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary/10 text-primary">
            <ListChecks className="h-4 w-4" aria-hidden="true" />
          </div>
          <div>
            <p className="text-xs text-muted-foreground">Đã xử lý</p>
            <p className="font-heading text-lg font-semibold text-foreground tabular-nums">
              {sendStatus.processed} / {sendStatus.total}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3 rounded-xl border border-border bg-card p-3.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-50 text-accent">
            <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
          </div>
          <div>
            <p className="text-xs text-muted-foreground">Gửi thành công</p>
            <p className="font-heading text-lg font-semibold text-accent tabular-nums">
              {sendStatus.sent}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3 rounded-xl border border-border bg-card p-3.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-amber-50 text-amber-700">
            <AlertTriangle className="h-4 w-4" aria-hidden="true" />
          </div>
          <div>
            <p className="text-xs text-muted-foreground">Bị trả lại (Bounce)</p>
            <p className="font-heading text-lg font-semibold text-amber-800 tabular-nums">
              {sendStatus.bounced}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3 rounded-xl border border-border bg-card p-3.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-red-50 text-destructive">
            <XCircle className="h-4 w-4" aria-hidden="true" />
          </div>
          <div>
            <p className="text-xs text-muted-foreground">Lỗi SMTP / Hủy</p>
            <p className="font-heading text-lg font-semibold text-destructive tabular-nums">
              {sendStatus.failed + sendStatus.cancelled}
            </p>
          </div>
        </div>
      </div>

      {/* Results Table */}
      <div className="flex-1 overflow-auto rounded-xl border border-border bg-card">
        <table className="w-full text-left text-xs">
          <thead className="sticky top-0 border-b border-border bg-muted font-semibold text-foreground">
            <tr>
              <th className="w-12 px-3 py-2.5">#</th>
              <th className="px-3 py-2.5">Email nhận</th>
              <th className="px-3 py-2.5">Họ và tên</th>
              <th className="px-3 py-2.5">Số hợp đồng</th>
              <th className="px-3 py-2.5">Tài khoản gửi</th>
              <th className="px-3 py-2.5">Trạng thái</th>
              <th className="px-3 py-2.5">Chi tiết / Lý do lỗi</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {sendStatus.results.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-4 py-10 text-center text-muted-foreground">
                  Chưa có nhật ký gửi trong phiên này.
                </td>
              </tr>
            ) : (
              sendStatus.results.map((r, idx) => (
                <tr key={`${r.recipientId}-${idx}`} className="hover:bg-background/60">
                  <td className="px-3 py-2 text-muted-foreground tabular-nums">{idx + 1}</td>
                  <td className="px-3 py-2 font-medium text-foreground">{r.recipientEmail}</td>
                  <td className="px-3 py-2 text-foreground">{r.recipientName || '—'}</td>
                  <td className="px-3 py-2 text-foreground tabular-nums">
                    {r.contractNumber || '—'}
                  </td>
                  <td className="px-3 py-2 text-muted-foreground">{r.senderEmail || '—'}</td>
                  <td className="px-3 py-2">
                    {r.status === 'sent' && (
                      <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-accent ring-1 ring-inset ring-emerald-200">
                        Đã gửi
                      </span>
                    )}
                    {r.status === 'bounced' && (
                      <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-900 ring-1 ring-inset ring-amber-300">
                        Bounce
                      </span>
                    )}
                    {r.status === 'failed' && (
                      <span className="rounded-full bg-red-50 px-2 py-0.5 text-[11px] font-medium text-destructive ring-1 ring-inset ring-red-200">
                        Lỗi SMTP
                      </span>
                    )}
                    {r.status === 'cancelled' && (
                      <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700 ring-1 ring-inset ring-slate-300">
                        Đã hủy
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-2 text-muted-foreground">{r.errorMessage || '—'}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  )
}
