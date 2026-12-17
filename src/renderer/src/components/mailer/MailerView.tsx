import { useCallback, useEffect, useState, type ReactElement } from 'react'
import { FileSpreadsheet, Mail, PenSquare, Send } from 'lucide-react'
import type {
  EmailTemplate,
  MailAccount,
  MailerBootstrapState,
  MailerRecipient,
  MailerSendStatusPayload,
  SendConfig
} from '@shared/mailerTypes'
import { MailerAccountsTab } from './MailerAccountsTab'
import { MailerRecipientsTab } from './MailerRecipientsTab'
import { MailerComposerTab } from './MailerComposerTab'
import { MailerSendTab } from './MailerSendTab'

type MailerSubTab = 'accounts' | 'recipients' | 'composer' | 'send'

const INITIAL_SEND_STATUS: MailerSendStatusPayload = {
  isSending: false,
  isPaused: false,
  isCheckingBounces: false,
  autoBouncePending: false,
  total: 0,
  processed: 0,
  sent: 0,
  bounced: 0,
  failed: 0,
  cancelled: 0,
  lastError: '',
  bounceWarnings: [],
  results: []
}

export function MailerView(): ReactElement {
  const [subTab, setSubTab] = useState<MailerSubTab>('accounts')
  const [boot, setBoot] = useState<MailerBootstrapState | null>(null)
  const [accounts, setAccounts] = useState<MailAccount[]>([])
  const [excelColumns, setExcelColumns] = useState<string[]>([])
  const [recipients, setRecipients] = useState<MailerRecipient[]>([])
  const [templateDraft, setTemplateDraft] = useState<
    EmailTemplate & { allowEmptyFallback: boolean }
  >({
    subject: '',
    body: '',
    isHtml: false,
    allowEmptyFallback: false
  })
  const [sendConfig, setSendConfig] = useState<SendConfig>({
    mode: 'round_robin',
    selectedAccountId: '',
    delayMinSeconds: 2,
    delayMaxSeconds: 5,
    timeoutSeconds: 20
  })
  const [sendStatus, setSendStatus] = useState<MailerSendStatusPayload>(INITIAL_SEND_STATUS)
  const [loading, setLoading] = useState(true)

  const refreshSendStatus = useCallback(async () => {
    try {
      const status = await window.api.mailerGetSendStatus()
      setSendStatus(status)
    } catch {
      // Ignore transient IPC errors
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    Promise.all([window.api.mailerGetState(), window.api.mailerGetSendStatus()])
      .then(([state, status]) => {
        if (cancelled) return
        setBoot(state)
        setAccounts(state.accounts)
        setExcelColumns(state.excelColumns)
        setRecipients(state.recipients)
        setTemplateDraft({
          subject: state.template.subject,
          body: state.template.body,
          isHtml: state.template.isHtml,
          allowEmptyFallback: state.placeholderConfig.allowEmptyFallback
        })
        setSendConfig(state.sendConfig)
        setSendStatus(status)
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [])

  const isBusy =
    sendStatus.isSending || sendStatus.isCheckingBounces || sendStatus.autoBouncePending

  useEffect(() => {
    if (!isBusy) return
    const timer = window.setInterval(() => {
      void refreshSendStatus()
    }, 600)
    return () => window.clearInterval(timer)
  }, [isBusy, refreshSendStatus])

  const enabledAccCount = accounts.filter((a) => a.enabled).length

  if (loading || !boot) {
    return (
      <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
        Đang khởi tạo bộ gửi email...
      </div>
    )
  }

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-card px-5 py-3">
        <div
          role="tablist"
          aria-label="Các bước gửi email"
          className="flex flex-wrap items-center gap-1.5"
        >
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'accounts'}
            onClick={() => setSubTab('accounts')}
            className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-medium transition-colors duration-150 ${
              subTab === 'accounts'
                ? 'bg-primary text-primary-foreground shadow-sm'
                : 'border border-border bg-background text-foreground hover:bg-muted'
            }`}
          >
            <Mail className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>1. Tài khoản gửi</span>
            <span
              className={`rounded-full px-1.5 py-0.5 text-[11px] font-semibold tabular-nums ${
                subTab === 'accounts'
                  ? 'bg-white/20 text-primary-foreground'
                  : 'bg-primary/10 text-primary'
              }`}
            >
              {enabledAccCount}/{accounts.length}
            </span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'recipients'}
            onClick={() => setSubTab('recipients')}
            className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-medium transition-colors duration-150 ${
              subTab === 'recipients'
                ? 'bg-primary text-primary-foreground shadow-sm'
                : 'border border-border bg-background text-foreground hover:bg-muted'
            }`}
          >
            <FileSpreadsheet className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>2. Dữ liệu Excel</span>
            <span
              className={`rounded-full px-1.5 py-0.5 text-[11px] font-semibold tabular-nums ${
                subTab === 'recipients'
                  ? 'bg-white/20 text-primary-foreground'
                  : 'bg-primary/10 text-primary'
              }`}
            >
              {recipients.length}
            </span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'composer'}
            onClick={() => setSubTab('composer')}
            className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-medium transition-colors duration-150 ${
              subTab === 'composer'
                ? 'bg-primary text-primary-foreground shadow-sm'
                : 'border border-border bg-background text-foreground hover:bg-muted'
            }`}
          >
            <PenSquare className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>3. Soạn mẫu & Preview</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'send'}
            onClick={() => setSubTab('send')}
            className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-medium transition-colors duration-150 ${
              subTab === 'send'
                ? 'bg-primary text-primary-foreground shadow-sm'
                : 'border border-border bg-background text-foreground hover:bg-muted'
            }`}
          >
            <Send className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>4. Gửi & Bounce</span>
            {sendStatus.isSending && (
              <span className="rounded-full bg-amber-100 px-1.5 py-0.5 text-[11px] font-semibold text-amber-900 tabular-nums">
                {sendStatus.processed}/{sendStatus.total}
              </span>
            )}
          </button>
        </div>

        <div className="flex items-center gap-3 text-xs text-muted-foreground">
          <span>
            Mail đang bật:{' '}
            <strong className="font-semibold text-accent tabular-nums">{enabledAccCount}</strong>
          </span>
          <span>
            Người nhận:{' '}
            <strong className="font-semibold text-foreground tabular-nums">
              {recipients.length.toLocaleString('vi-VN')}
            </strong>
          </span>
        </div>
      </header>

      <div className="flex-1 overflow-y-auto p-5">
        {subTab === 'accounts' && (
          <MailerAccountsTab
            presets={boot.presets}
            accounts={accounts}
            onAccountsChange={setAccounts}
          />
        )}

        {subTab === 'recipients' && (
          <MailerRecipientsTab
            excelColumns={excelColumns}
            recipients={recipients}
            onRecipientsUpdated={(cols, recs) => {
              if (cols) setExcelColumns(cols)
              setRecipients(recs)
            }}
          />
        )}

        {subTab === 'composer' && (
          <MailerComposerTab
            excelColumns={excelColumns}
            recipientsCount={recipients.length}
            draft={templateDraft}
            defaultPlainTemplate={boot.defaultPlainTemplate}
            defaultHtmlTemplate={boot.defaultHtmlTemplate}
            onDraftChange={setTemplateDraft}
            onRecipientsValidated={setRecipients}
          />
        )}

        {subTab === 'send' && (
          <MailerSendTab
            accounts={accounts}
            recipientsCount={recipients.length}
            templateDraft={templateDraft}
            sendConfig={sendConfig}
            sendStatus={sendStatus}
            onSendConfigChange={setSendConfig}
            onRefreshStatus={refreshSendStatus}
          />
        )}
      </div>
    </div>
  )
}
