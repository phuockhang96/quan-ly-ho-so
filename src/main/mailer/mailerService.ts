import crypto from 'node:crypto'
import nodemailer from 'nodemailer'
import {
  DEFAULT_HTML_BODY,
  DEFAULT_MAILER_COLUMNS,
  DEFAULT_PLAIN_BODY,
  DEFAULT_PLAIN_SUBJECT,
  SMTP_PRESETS,
  type EmailTemplate,
  type MailAccount,
  type MailerBootstrapState,
  type MailerPreviewPayload,
  type MailerRecipient,
  type MailerSendStatusPayload,
  type PlaceholderConfig,
  type SaveMailAccountInput,
  type SendConfig,
  type SendMode,
  type SendResult
} from '@shared/mailerTypes'
import { AccountRotator } from './accountRotator'
import { ImapBounceChecker } from './bounceChecker'
import { importRecipientsFromFile } from './recipientIo'
import type { CredentialVault, MailerConfigStore, PersistedMailerState } from './store'
import {
  detectPlaceholders,
  htmlToPlainText,
  renderEmailForRecipient,
  sanitizeHtmlForPreview
} from './templateEngine'
import {
  sanitizeHeaderValue,
  validateAccount,
  validateEmail,
  validateSendConfig
} from './validators'

export interface SmtpTransportLike {
  verify: () => Promise<unknown>
  sendMail: (mailOptions: {
    from: string
    to: string
    subject: string
    text: string
    html?: string
  }) => Promise<unknown>
  close?: () => void
}

export type SmtpTransportFactory = (
  account: MailAccount,
  password: string,
  timeoutSeconds: number
) => SmtpTransportLike

export const defaultNodemailerFactory: SmtpTransportFactory = (
  account,
  password,
  timeoutSeconds
) => {
  const timeoutMs = Math.max(1000, Math.round(timeoutSeconds * 1000))
  const loginUser = account.username.trim() || account.email.trim()
  return nodemailer.createTransport({
    host: account.smtpHost.trim(),
    port: account.smtpPort,
    secure: account.security === 'SSL',
    requireTLS: account.security === 'STARTTLS',
    ignoreTLS: account.security === 'NONE',
    auth: {
      user: loginUser,
      pass: password
    },
    connectionTimeout: timeoutMs,
    greetingTimeout: timeoutMs,
    socketTimeout: timeoutMs
  })
}

function isAuthError(err: unknown): boolean {
  const text = err instanceof Error ? err.message : String(err)
  const lower = text.toLowerCase()
  const code = (err as { responseCode?: number })?.responseCode
  return (
    code === 535 ||
    code === 534 ||
    lower.includes('535') ||
    lower.includes('534') ||
    lower.includes('invalid login') ||
    lower.includes('authentication')
  )
}

function friendlySmtpError(err: unknown): string {
  const text = err instanceof Error ? err.message : String(err)
  if (isAuthError(err)) {
    return `Đăng nhập SMTP thất bại (${text}). Với Gmail/Outlook, hãy dùng App Password (Mật khẩu ứng dụng) thay vì mật khẩu thường.`
  }
  return `Lỗi SMTP: ${text}`
}

function formatFromHeader(displayName: string, email: string): string {
  const cleanName = sanitizeHeaderValue(displayName)
  const cleanEmail = sanitizeHeaderValue(email)
  if (!cleanName) return cleanEmail
  return `"${cleanName.replace(/"/g, '\\"')}" <${cleanEmail}>`
}

const SYNTHETIC_SAMPLE_RECIPIENT: MailerRecipient = {
  id: 'sample',
  email: 'nguyenvana.mau@example.com',
  fullName: 'Nguyễn Văn A',
  contractNumber: 'HD-000123',
  columns: {
    'Họ và tên': 'Nguyễn Văn A',
    'Số hợp đồng': 'HD-000123',
    Email: 'nguyenvana.mau@example.com'
  }
}

export class MailerCoordinator {
  private state: PersistedMailerState
  private recipients: MailerRecipient[] = []
  private excelColumns: string[] = [...DEFAULT_MAILER_COLUMNS]

  private isSending = false
  private isPaused = false
  private cancelRequested = false
  private isCheckingBounces = false
  private autoBouncePending = false
  private autoBounceTimer: ReturnType<typeof setTimeout> | null = null
  private results: SendResult[] = []
  private runAccounts: MailAccount[] = []
  private runDate: Date = new Date()
  private totalInRun = 0
  private lastError = ''
  private bounceWarnings: string[] = []

  private readonly sleepFn: (ms: number) => Promise<void>
  private readonly autoBounceDelayMs: number

  constructor(
    private readonly configStore: MailerConfigStore,
    private readonly vault: CredentialVault,
    private readonly bounceChecker: ImapBounceChecker,
    private readonly transportFactory: SmtpTransportFactory = defaultNodemailerFactory,
    options?: {
      sleepFn?: (ms: number) => Promise<void>
      autoBounceDelayMs?: number
    }
  ) {
    this.state = this.configStore.load()
    this.sleepFn =
      options?.sleepFn ?? ((ms: number) => new Promise((resolve) => setTimeout(resolve, ms)))
    this.autoBounceDelayMs = options?.autoBounceDelayMs ?? 15_000
  }

  private persist(): void {
    this.configStore.save(this.state)
  }

  private serializeAccounts(): MailAccount[] {
    return this.state.accounts.map((acc) => ({
      ...acc,
      hasPassword: this.vault.hasPassword(acc.id)
    }))
  }

  private serializeRecipients(
    tpl: EmailTemplate = this.state.template,
    cfg: PlaceholderConfig = this.state.placeholderConfig
  ): MailerRecipient[] {
    return this.recipients.map((rec) => {
      let valid = true
      let issue = ''
      if (!validateEmail(rec.email)) {
        valid = false
        issue = 'Email không hợp lệ'
      } else {
        try {
          renderEmailForRecipient(tpl, rec, cfg)
        } catch (err) {
          valid = false
          issue = err instanceof Error ? err.message : String(err)
        }
      }
      return { ...rec, valid, issue }
    })
  }

  public getBootstrapState(): MailerBootstrapState {
    return {
      presets: SMTP_PRESETS,
      accounts: this.serializeAccounts(),
      excelColumns: [...this.excelColumns],
      recipients: this.serializeRecipients(),
      template: { ...this.state.template },
      placeholderConfig: { ...this.state.placeholderConfig },
      sendConfig: { ...this.state.sendConfig },
      defaultPlainTemplate: {
        subject: DEFAULT_PLAIN_SUBJECT,
        body: DEFAULT_PLAIN_BODY,
        isHtml: false
      },
      defaultHtmlTemplate: {
        subject: DEFAULT_PLAIN_SUBJECT,
        body: DEFAULT_HTML_BODY,
        isHtml: true
      }
    }
  }

  private parseAccountInput(input: SaveMailAccountInput): {
    account: MailAccount | null
    error: string
  } {
    const port = Number(input.smtpPort)
    const maxPerRun = Number(input.maxPerRun)
    if (!Number.isInteger(port)) {
      return { account: null, error: 'Cổng SMTP phải là số nguyên (vd: 465 hoặc 587).' }
    }
    if (!Number.isInteger(maxPerRun)) {
      return { account: null, error: 'Giới hạn số mail mỗi đợt phải là số nguyên.' }
    }
    const account: MailAccount = {
      id: input.id?.trim() || `acc-${crypto.randomUUID()}`,
      email: (input.email ?? '').trim(),
      displayName: (input.displayName ?? '').trim(),
      smtpHost: (input.smtpHost ?? '').trim(),
      smtpPort: port,
      security:
        input.security === 'STARTTLS' || input.security === 'NONE' ? input.security : 'SSL',
      username: (input.username ?? '').trim(),
      enabled: Boolean(input.enabled ?? true),
      maxPerRun
    }
    const errors = validateAccount(account)
    if (errors.length > 0) {
      return { account: null, error: errors.join(' ') }
    }
    return { account, error: '' }
  }

  public saveAccount(input: SaveMailAccountInput): {
    ok: boolean
    accounts?: MailAccount[]
    savedId?: string
    error?: string
  } {
    const { account, error } = this.parseAccountInput(input)
    if (!account || error) {
      return { ok: false, error }
    }

    const rawPassword = input.password ?? ''
    const isEdit = Boolean(input.id?.trim())
    const hasExisting = isEdit && this.vault.hasPassword(account.id)
    if (!rawPassword && !hasExisting) {
      return { ok: false, error: 'Vui lòng nhập App Password / mật khẩu SMTP.' }
    }

    if (rawPassword) {
      this.vault.setPassword(account.id, rawPassword)
    }

    const exists = this.state.accounts.some((a) => a.id === account.id)
    const nextAccounts = exists
      ? this.state.accounts.map((a) => (a.id === account.id ? account : a))
      : [...this.state.accounts, account]

    this.state = { ...this.state, accounts: nextAccounts }
    this.persist()
    return { ok: true, accounts: this.serializeAccounts(), savedId: account.id }
  }

  public toggleAccount(accountId: string, enabled: boolean): {
    ok: boolean
    accounts: MailAccount[]
  } {
    this.state = {
      ...this.state,
      accounts: this.state.accounts.map((a) =>
        a.id === accountId ? { ...a, enabled: Boolean(enabled) } : a
      )
    }
    this.persist()
    return { ok: true, accounts: this.serializeAccounts() }
  }

  public deleteAccount(accountId: string): {
    ok: boolean
    accounts: MailAccount[]
    warning?: string
  } {
    this.state = {
      ...this.state,
      accounts: this.state.accounts.filter((a) => a.id !== accountId)
    }
    this.persist()
    this.vault.deletePassword(accountId)
    return { ok: true, accounts: this.serializeAccounts() }
  }

  public async testAccountConnection(
    input: SaveMailAccountInput
  ): Promise<{ ok: boolean; message: string }> {
    const { account, error } = this.parseAccountInput(input)
    if (!account || error) {
      return { ok: false, message: error }
    }

    const password = input.password?.length ? input.password : this.vault.getPassword(account.id)
    if (!password) {
      return { ok: false, message: 'Chưa nhập mật khẩu / App Password cho tài khoản này.' }
    }

    const transport = this.transportFactory(account, password, 15)
    try {
      await transport.verify()
      return {
        ok: true,
        message: `Kết nối thành công tới ${account.smtpHost}:${account.smtpPort} (${account.email}).`
      }
    } catch (err) {
      return { ok: false, message: friendlySmtpError(err) }
    } finally {
      transport.close?.()
    }
  }

  public async importRecipientsFromPath(
    filePath: string,
    replaceExisting = true
  ): Promise<{
    ok: boolean
    importedCount?: number
    excelColumns?: string[]
    recipients?: MailerRecipient[]
    error?: string
  }> {
    try {
      const { headers, recipients } = await importRecipientsFromFile(filePath)
      if (recipients.length === 0) {
        return { ok: false, error: 'Không tìm thấy dòng dữ liệu nào trong tệp.' }
      }
      if (replaceExisting || this.recipients.length === 0) {
        this.recipients = recipients
        this.excelColumns = headers.length > 0 ? headers : [...DEFAULT_MAILER_COLUMNS]
      } else {
        this.recipients = [...this.recipients, ...recipients]
        if (
          headers.length > 0 &&
          this.excelColumns.join('|') === DEFAULT_MAILER_COLUMNS.join('|')
        ) {
          this.excelColumns = headers
        }
      }
      return {
        ok: true,
        importedCount: recipients.length,
        excelColumns: [...this.excelColumns],
        recipients: this.serializeRecipients()
      }
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) }
    }
  }

  public upsertRecipient(payload: {
    id?: string
    email: string
    fullName: string
    contractNumber: string
    columns: Record<string, string>
  }): {
    ok: boolean
    excelColumns?: string[]
    recipients?: MailerRecipient[]
    error?: string
  } {
    const email = (payload.email ?? '').trim()
    if (!validateEmail(email)) {
      return { ok: false, error: 'Vui lòng nhập địa chỉ Email nhận hợp lệ.' }
    }
    const fullName = (payload.fullName ?? '').trim()
    const contractNumber = (payload.contractNumber ?? '').trim()
    const mergedCols: Record<string, string> = {}
    for (const [k, v] of Object.entries(payload.columns ?? {})) {
      if (k.trim()) mergedCols[k.trim()] = String(v ?? '').trim()
    }
    if (this.excelColumns.includes('Họ và tên') || fullName) {
      mergedCols['Họ và tên'] = fullName || mergedCols['Họ và tên'] || ''
    }
    if (this.excelColumns.includes('Số hợp đồng') || contractNumber) {
      mergedCols['Số hợp đồng'] = contractNumber || mergedCols['Số hợp đồng'] || ''
    }
    if (this.excelColumns.includes('Email')) {
      mergedCols['Email'] = email
    }

    const id = payload.id?.trim()
    if (id) {
      this.recipients = this.recipients.map((r) =>
        r.id === id
          ? {
              id: r.id,
              email,
              fullName: fullName || mergedCols['Họ và tên'] || '',
              contractNumber: contractNumber || mergedCols['Số hợp đồng'] || '',
              columns: mergedCols
            }
          : r
      )
    } else {
      this.recipients = [
        ...this.recipients,
        {
          id: crypto.randomUUID(),
          email,
          fullName: fullName || mergedCols['Họ và tên'] || '',
          contractNumber: contractNumber || mergedCols['Số hợp đồng'] || '',
          columns: mergedCols
        }
      ]
    }
    return {
      ok: true,
      excelColumns: [...this.excelColumns],
      recipients: this.serializeRecipients()
    }
  }

  public deleteRecipients(ids: readonly string[]): {
    ok: boolean
    recipients: MailerRecipient[]
  } {
    const idSet = new Set(ids)
    this.recipients = this.recipients.filter((r) => !idSet.has(r.id))
    return { ok: true, recipients: this.serializeRecipients() }
  }

  public clearRecipients(): {
    ok: boolean
    excelColumns: string[]
    recipients: MailerRecipient[]
  } {
    this.recipients = []
    this.excelColumns = [...DEFAULT_MAILER_COLUMNS]
    return { ok: true, excelColumns: [...this.excelColumns], recipients: [] }
  }

  public saveTemplate(payload: {
    subject: string
    body: string
    isHtml: boolean
    allowEmptyFallback: boolean
  }): { ok: boolean; recipients: MailerRecipient[] } {
    this.state = {
      ...this.state,
      template: {
        subject: payload.subject ?? '',
        body: payload.body ?? '',
        isHtml: Boolean(payload.isHtml)
      },
      placeholderConfig: {
        ...this.state.placeholderConfig,
        allowEmptyFallback: Boolean(payload.allowEmptyFallback)
      }
    }
    this.persist()
    return { ok: true, recipients: this.serializeRecipients() }
  }

  public previewEmail(payload: {
    subject: string
    body: string
    isHtml: boolean
    allowEmptyFallback: boolean
    index: number
  }): MailerPreviewPayload {
    const tpl: EmailTemplate = {
      subject: payload.subject ?? '',
      body: payload.body ?? '',
      isHtml: Boolean(payload.isHtml)
    }
    const cfg: PlaceholderConfig = {
      ...this.state.placeholderConfig,
      allowEmptyFallback: Boolean(payload.allowEmptyFallback)
    }
    const enabledAccounts = this.state.accounts.filter((a) => a.enabled)
    const total = this.recipients.length
    const isSample = total === 0
    const safeIndex = isSample ? 0 : Math.max(0, Math.min(payload.index || 0, total - 1))
    const recipient = isSample ? SYNTHETIC_SAMPLE_RECIPIENT : this.recipients[safeIndex]

    const senderEmail =
      enabledAccounts.length > 0
        ? enabledAccounts[safeIndex % enabledAccounts.length].email
        : '(Chưa bật tài khoản gửi)'
    const usedTokens = detectPlaceholders(tpl, cfg)

    try {
      const rendered = renderEmailForRecipient(tpl, recipient, cfg)
      const safeHtml = rendered.isHtml ? sanitizeHtmlForPreview(rendered.body) : ''
      return {
        ok: true,
        isSample,
        index: safeIndex,
        total,
        senderEmail,
        recipientEmail: recipient.email,
        subject: rendered.subject,
        body: rendered.body,
        safeHtml,
        isHtml: rendered.isHtml,
        usedTokens
      }
    } catch (err) {
      return {
        ok: false,
        isSample,
        index: safeIndex,
        total,
        senderEmail,
        recipientEmail: recipient.email,
        error: err instanceof Error ? err.message : String(err),
        usedTokens
      }
    }
  }

  public startSending(payload: {
    mode: SendMode
    selectedAccountId: string
    delayMinSeconds: number
    delayMaxSeconds: number
    autoCheckBounce: boolean
    retryFailedOnly?: boolean
    template: {
      subject: string
      body: string
      isHtml: boolean
      allowEmptyFallback: boolean
    }
  }): { ok: boolean; total?: number; error?: string } {
    if (this.isSending) {
      return { ok: false, error: 'Đang trong quá trình gửi.' }
    }

    const enabledAccounts = this.state.accounts.filter((a) => a.enabled)
    if (enabledAccounts.length === 0) {
      return { ok: false, error: 'Hãy thêm và bật ít nhất 1 tài khoản gửi ở Tab 1.' }
    }

    let targets: MailerRecipient[]
    if (payload.retryFailedOnly) {
      const retryIds = new Set(
        this.results
          .filter((r) => r.status === 'failed' || r.status === 'cancelled' || r.status === 'bounced')
          .map((r) => r.recipientId)
      )
      targets = this.recipients.filter((r) => retryIds.has(r.id))
    } else {
      targets = [...this.recipients]
    }

    if (targets.length === 0) {
      return { ok: false, error: 'Danh sách người nhận đang trống.' }
    }

    const mode: SendMode = payload.mode === 'single' ? 'single' : 'round_robin'
    const selectedAccountId = (payload.selectedAccountId ?? '').trim()
    if (mode === 'single' && !enabledAccounts.some((a) => a.id === selectedAccountId)) {
      return { ok: false, error: 'Vui lòng chọn 1 tài khoản đang bật để gửi.' }
    }

    const sendConfig: SendConfig = {
      ...this.state.sendConfig,
      mode,
      selectedAccountId,
      delayMinSeconds: Number(payload.delayMinSeconds),
      delayMaxSeconds: Number(payload.delayMaxSeconds)
    }

    const cfgErrors = validateSendConfig(sendConfig)
    if (cfgErrors.length > 0) {
      return { ok: false, error: cfgErrors.join(' ') }
    }

    this.state = {
      ...this.state,
      template: {
        subject: payload.template.subject ?? '',
        body: payload.template.body ?? '',
        isHtml: Boolean(payload.template.isHtml)
      },
      placeholderConfig: {
        ...this.state.placeholderConfig,
        allowEmptyFallback: Boolean(payload.template.allowEmptyFallback)
      },
      sendConfig
    }
    this.persist()

    if (this.autoBounceTimer) {
      clearTimeout(this.autoBounceTimer)
      this.autoBounceTimer = null
    }

    this.isSending = true
    this.isPaused = false
    this.cancelRequested = false
    this.results = []
    this.runAccounts =
      mode === 'single'
        ? enabledAccounts.filter((a) => a.id === selectedAccountId)
        : enabledAccounts
    this.runDate = new Date()
    this.totalInRun = targets.length
    this.lastError = ''
    this.bounceWarnings = []
    this.autoBouncePending = Boolean(payload.autoCheckBounce)

    void this.runSendLoop(targets, { ...this.state })
    return { ok: true, total: targets.length }
  }

  private async runSendLoop(
    targets: readonly MailerRecipient[],
    snapshot: PersistedMailerState
  ): Promise<void> {
    try {
      const selectedId =
        snapshot.sendConfig.mode === 'single' ? snapshot.sendConfig.selectedAccountId : ''
      const rotator = new AccountRotator(snapshot.accounts, selectedId)
      const passwords = new Map<string, string>()
      for (const acc of snapshot.accounts) {
        if (!acc.enabled) continue
        const pw = this.vault.getPassword(acc.id)
        if (pw) passwords.set(acc.id, pw)
      }

      for (let i = 0; i < targets.length; i++) {
        await this.waitWhilePaused()
        const recipient = targets[i]

        let res: SendResult
        if (this.cancelRequested) {
          res = {
            recipientId: recipient.id,
            recipientEmail: recipient.email,
            recipientName: recipient.fullName,
            contractNumber: recipient.contractNumber,
            senderEmail: '',
            status: 'cancelled',
            errorMessage: 'Đã hủy bởi người dùng.'
          }
        } else {
          res = await this.sendSingle(rotator, passwords, recipient, snapshot)
        }

        this.results.push(res)

        if (i < targets.length - 1 && res.status === 'sent' && !this.cancelRequested) {
          await this.waitRandomDelay(snapshot.sendConfig)
        }
      }
    } catch (err) {
      this.lastError = err instanceof Error ? err.message : String(err)
    } finally {
      this.isSending = false
      this.isPaused = false
      if (
        this.autoBouncePending &&
        !this.cancelRequested &&
        this.results.some((r) => r.status === 'sent')
      ) {
        this.autoBounceTimer = setTimeout(() => {
          this.autoBounceTimer = null
          void this.checkBouncesNow()
        }, this.autoBounceDelayMs)
      } else {
        this.autoBouncePending = false
      }
    }
  }

  private async sendSingle(
    rotator: AccountRotator,
    passwords: Map<string, string>,
    recipient: MailerRecipient,
    snapshot: PersistedMailerState
  ): Promise<SendResult> {
    if (!validateEmail(recipient.email)) {
      return {
        recipientId: recipient.id,
        recipientEmail: recipient.email,
        recipientName: recipient.fullName,
        contractNumber: recipient.contractNumber,
        senderEmail: '',
        status: 'failed',
        errorMessage: 'Email người nhận không hợp lệ.'
      }
    }

    let rendered
    try {
      rendered = renderEmailForRecipient(recipient ? snapshot.template : snapshot.template, recipient, snapshot.placeholderConfig)
    } catch (err) {
      return {
        recipientId: recipient.id,
        recipientEmail: recipient.email,
        recipientName: recipient.fullName,
        contractNumber: recipient.contractNumber,
        senderEmail: '',
        status: 'failed',
        errorMessage: err instanceof Error ? err.message : String(err)
      }
    }

    const account = rotator.nextAccount()
    if (!account) {
      return {
        recipientId: recipient.id,
        recipientEmail: recipient.email,
        recipientName: recipient.fullName,
        contractNumber: recipient.contractNumber,
        senderEmail: '',
        status: 'failed',
        errorMessage: 'Tất cả tài khoản gửi đã đạt giới hạn hoặc tạm lỗi.'
      }
    }

    const password = passwords.get(account.id)
    if (!password) {
      rotator.markUnavailable(account.id)
      return {
        recipientId: recipient.id,
        recipientEmail: recipient.email,
        recipientName: recipient.fullName,
        contractNumber: recipient.contractNumber,
        senderEmail: account.email,
        status: 'failed',
        errorMessage: `Thiếu mật khẩu cho tài khoản ${account.email}.`
      }
    }

    const transport = this.transportFactory(account, password, snapshot.sendConfig.timeoutSeconds)
    try {
      const plainText = rendered.isHtml
        ? htmlToPlainText(rendered.body) || 'Vui lòng xem email bằng trình duyệt hỗ trợ HTML.'
        : rendered.body

      await transport.sendMail({
        from: formatFromHeader(account.displayName, account.email),
        to: sanitizeHeaderValue(recipient.email),
        subject: rendered.subject,
        text: plainText,
        html: rendered.isHtml ? rendered.body : undefined
      })
      rotator.recordSent(account.id)
      return {
        recipientId: recipient.id,
        recipientEmail: recipient.email,
        recipientName: recipient.fullName,
        contractNumber: recipient.contractNumber,
        senderEmail: account.email,
        status: 'sent',
        errorMessage: ''
      }
    } catch (err) {
      if (isAuthError(err)) {
        rotator.markUnavailable(account.id)
      }
      return {
        recipientId: recipient.id,
        recipientEmail: recipient.email,
        recipientName: recipient.fullName,
        contractNumber: recipient.contractNumber,
        senderEmail: account.email,
        status: 'failed',
        errorMessage: friendlySmtpError(err)
      }
    } finally {
      transport.close?.()
    }
  }

  private async waitWhilePaused(): Promise<void> {
    while (this.isPaused && !this.cancelRequested) {
      await this.sleepFn(150)
    }
  }

  private async waitRandomDelay(cfg: SendConfig): Promise<void> {
    const span = Math.max(0, cfg.delayMaxSeconds - cfg.delayMinSeconds)
    const totalMs = Math.round((cfg.delayMinSeconds + Math.random() * span) * 1000)
    let elapsed = 0
    while (elapsed < totalMs && !this.cancelRequested) {
      const step = Math.min(150, totalMs - elapsed)
      await this.sleepFn(step)
      elapsed += step
    }
  }

  public togglePause(): { ok: boolean; paused: boolean } {
    if (!this.isSending) return { ok: false, paused: false }
    this.isPaused = !this.isPaused
    return { ok: true, paused: this.isPaused }
  }

  public cancelSending(): { ok: boolean } {
    this.cancelRequested = true
    this.isPaused = false
    if (this.autoBounceTimer) {
      clearTimeout(this.autoBounceTimer)
      this.autoBounceTimer = null
    }
    this.autoBouncePending = false
    return { ok: true }
  }

  public async checkBouncesNow(): Promise<{ ok: boolean; error?: string }> {
    if (this.isSending || this.isCheckingBounces) {
      return { ok: false, error: 'Đang bận xử lý.' }
    }
    const sentEmails = this.results
      .filter((r) => r.status === 'sent' || r.status === 'bounced')
      .map((r) => r.recipientEmail)
    if (sentEmails.length === 0) {
      return { ok: false, error: 'Chưa có email nào đã gửi để kiểm tra Bounce.' }
    }

    const accounts =
      this.runAccounts.length > 0
        ? [...this.runAccounts]
        : this.state.accounts.filter((a) => a.enabled)

    this.isCheckingBounces = true
    this.autoBouncePending = false
    this.bounceWarnings = []

    try {
      const { notices, warnings } = await this.bounceChecker.checkBounces({
        accounts,
        targetEmails: sentEmails,
        sinceDate: this.runDate
      })
      this.results = this.results.map((res) => {
        const notice = notices.get(res.recipientEmail.trim().toLowerCase())
        if (notice && (res.status === 'sent' || res.status === 'bounced')) {
          return { ...res, status: 'bounced', errorMessage: notice.reason }
        }
        return res
      })
      this.bounceWarnings = warnings
      return { ok: true }
    } catch (err) {
      this.bounceWarnings = [
        `Lỗi kiểm tra Bounce: ${err instanceof Error ? err.message : String(err)}`
      ]
      return { ok: false, error: this.bounceWarnings[0] }
    } finally {
      this.isCheckingBounces = false
    }
  }

  public getSendStatus(): MailerSendStatusPayload {
    let sent = 0
    let bounced = 0
    let failed = 0
    let cancelled = 0
    for (const r of this.results) {
      if (r.status === 'sent') sent++
      else if (r.status === 'bounced') bounced++
      else if (r.status === 'failed') failed++
      else if (r.status === 'cancelled') cancelled++
    }
    return {
      isSending: this.isSending,
      isPaused: this.isPaused,
      isCheckingBounces: this.isCheckingBounces,
      autoBouncePending: this.autoBouncePending,
      total: this.totalInRun,
      processed: this.results.length,
      sent,
      bounced,
      failed,
      cancelled,
      lastError: this.lastError,
      bounceWarnings: [...this.bounceWarnings],
      results: [...this.results]
    }
  }

  public getResultsSnapshot(): SendResult[] {
    return [...this.results]
  }

  public shutdown(): void {
    this.cancelSending()
    this.persist()
  }
}
