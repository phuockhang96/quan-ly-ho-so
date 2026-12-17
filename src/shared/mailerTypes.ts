export type SecurityMode = 'STARTTLS' | 'SSL' | 'NONE'
export type SendMode = 'round_robin' | 'single'
export type SendStatus = 'pending' | 'sent' | 'bounced' | 'failed' | 'cancelled'

export const DEFAULT_MAILER_COLUMNS = ['Họ và tên', 'Số hợp đồng', 'Email'] as const

export const DEFAULT_PLAIN_SUBJECT =
  'Thông báo thông tin hợp đồng [Số hợp đồng] - Quý khách [Họ và tên]'

export const DEFAULT_PLAIN_BODY = [
  'Kính gửi: Quý khách [Họ và tên],',
  '',
  'Chúng tôi gửi thư điện tử này để thông báo và trao đổi thông tin liên quan đến Hợp đồng số [Số hợp đồng] của Quý khách.',
  '',
  'Đề nghị Quý khách kiểm tra thông tin và phản hồi lại qua email này hoặc kênh liên hệ chính thức để được hướng dẫn chi tiết về lịch thanh toán và các phương án hỗ trợ phù hợp.',
  '',
  'Trân trọng cảm ơn sự hợp tác của Quý khách.'
].join('\n')

export const DEFAULT_HTML_BODY = `<div style="font-family: 'Work Sans', 'Segoe UI', Arial, sans-serif; color: #1e293b; line-height: 1.65; max-width: 640px; margin: 0 auto; border: 1px solid #e0e7ff; border-radius: 12px; padding: 28px; background: #ffffff;">
  <h2 style="color: #4f46e5; margin-top: 0; font-size: 18px;">Thông báo thông tin hợp đồng [Số hợp đồng]</h2>
  <p>Kính gửi: <strong>Quý khách [Họ và tên]</strong>,</p>
  <p>Chúng tôi gửi thư điện tử này để thông báo và trao đổi thông tin liên quan đến Hợp đồng số <strong>[Số hợp đồng]</strong> của Quý khách.</p>
  <p>Đề nghị Quý khách kiểm tra thông tin và phản hồi lại qua email này hoặc kênh liên hệ chính thức để được hướng dẫn chi tiết về lịch thanh toán và các phương án hỗ trợ phù hợp.</p>
  <hr style="border: none; border-top: 1px solid #e2e8f0; margin: 20px 0;">
  <p style="font-size: 13px; color: #475569; margin-bottom: 0;">Trân trọng cảm ơn sự hợp tác của Quý khách.</p>
</div>`

export interface SmtpPreset {
  name: string
  smtpHost: string
  smtpPort: number
  security: SecurityMode
  note: string
}

export const SMTP_PRESETS: readonly SmtpPreset[] = [
  {
    name: 'Gmail (SSL 465 - Khuyên dùng)',
    smtpHost: 'smtp.gmail.com',
    smtpPort: 465,
    security: 'SSL',
    note: 'Dùng App Password 16 ký tự (bật Xác minh 2 bước trong Google Account). Cổng 465 SSL ổn định hơn khi mạng chặn cổng 587.'
  },
  {
    name: 'Gmail (STARTTLS 587)',
    smtpHost: 'smtp.gmail.com',
    smtpPort: 587,
    security: 'STARTTLS',
    note: 'Dùng App Password 16 ký tự (bật Xác minh 2 bước trong Google Account).'
  },
  {
    name: 'Outlook / Office 365',
    smtpHost: 'smtp.office365.com',
    smtpPort: 587,
    security: 'STARTTLS',
    note: 'Dùng mật khẩu ứng dụng / SMTP AUTH đã bật trên tài khoản Microsoft.'
  },
  {
    name: 'Yahoo Mail',
    smtpHost: 'smtp.mail.yahoo.com',
    smtpPort: 465,
    security: 'SSL',
    note: 'Tạo App Password trong phần Account Security của Yahoo.'
  },
  {
    name: 'Zoho Mail',
    smtpHost: 'smtp.zoho.com',
    smtpPort: 587,
    security: 'STARTTLS',
    note: 'Dùng App Password nếu tài khoản bật 2FA.'
  },
  {
    name: 'SMTP Tùy chỉnh',
    smtpHost: '',
    smtpPort: 587,
    security: 'STARTTLS',
    note: 'Nhập SMTP host, cổng và chế độ bảo mật do nhà cung cấp dịch vụ email cấp.'
  }
] as const

export interface MailAccount {
  id: string
  email: string
  displayName: string
  smtpHost: string
  smtpPort: number
  security: SecurityMode
  username: string
  enabled: boolean
  maxPerRun: number
  hasPassword?: boolean
}

export interface SaveMailAccountInput {
  id?: string
  email: string
  displayName: string
  smtpHost: string
  smtpPort: number
  security: SecurityMode
  username: string
  enabled: boolean
  maxPerRun: number
  password?: string
}

export interface MailerRecipient {
  id: string
  email: string
  fullName: string
  contractNumber: string
  columns: Record<string, string>
  valid?: boolean
  issue?: string
}

export interface PlaceholderConfig {
  nameToken: string
  contractToken: string
  defaultName: string
  defaultContract: string
  allowEmptyFallback: boolean
}

export interface EmailTemplate {
  subject: string
  body: string
  isHtml: boolean
}

export interface RenderedEmail {
  subject: string
  body: string
  isHtml: boolean
}

export interface SendConfig {
  mode: SendMode
  selectedAccountId: string
  delayMinSeconds: number
  delayMaxSeconds: number
  timeoutSeconds: number
}

export interface SendResult {
  recipientId: string
  recipientEmail: string
  recipientName: string
  contractNumber: string
  senderEmail: string
  status: SendStatus
  errorMessage: string
}

export interface MailerBootstrapState {
  presets: readonly SmtpPreset[]
  accounts: MailAccount[]
  excelColumns: string[]
  recipients: MailerRecipient[]
  template: EmailTemplate
  placeholderConfig: PlaceholderConfig
  sendConfig: SendConfig
  defaultPlainTemplate: EmailTemplate
  defaultHtmlTemplate: EmailTemplate
}

export interface MailerPreviewPayload {
  ok: boolean
  isSample: boolean
  index: number
  total: number
  senderEmail: string
  recipientEmail: string
  subject?: string
  body?: string
  safeHtml?: string
  isHtml?: boolean
  error?: string
  usedTokens: string[]
}

export interface MailerSendStatusPayload {
  isSending: boolean
  isPaused: boolean
  isCheckingBounces: boolean
  autoBouncePending: boolean
  total: number
  processed: number
  sent: number
  bounced: number
  failed: number
  cancelled: number
  lastError: string
  bounceWarnings: string[]
  results: SendResult[]
}

export interface MailerApi {
  mailerGetState: () => Promise<MailerBootstrapState>
  mailerSaveAccount: (
    input: SaveMailAccountInput
  ) => Promise<{ ok: boolean; accounts?: MailAccount[]; savedId?: string; error?: string }>
  mailerToggleAccount: (params: {
    accountId: string
    enabled: boolean
  }) => Promise<{ ok: boolean; accounts: MailAccount[] }>
  mailerDeleteAccount: (
    accountId: string
  ) => Promise<{ ok: boolean; accounts: MailAccount[]; warning?: string }>
  mailerTestAccount: (
    input: SaveMailAccountInput
  ) => Promise<{ ok: boolean; message: string }>
  mailerPickAndImportRecipients: (
    replaceExisting?: boolean
  ) => Promise<{
    ok: boolean
    canceled?: boolean
    importedCount?: number
    excelColumns?: string[]
    recipients?: MailerRecipient[]
    error?: string
  }>
  mailerImportRecipientsFromPath: (params: {
    filePath: string
    replaceExisting?: boolean
  }) => Promise<{
    ok: boolean
    importedCount?: number
    excelColumns?: string[]
    recipients?: MailerRecipient[]
    error?: string
  }>
  mailerExportSampleExcel: () => Promise<{
    ok: boolean
    canceled?: boolean
    path?: string
    error?: string
  }>
  mailerUpsertRecipient: (payload: {
    id?: string
    email: string
    fullName: string
    contractNumber: string
    columns: Record<string, string>
  }) => Promise<{
    ok: boolean
    excelColumns?: string[]
    recipients?: MailerRecipient[]
    error?: string
  }>
  mailerDeleteRecipients: (ids: string[]) => Promise<{ ok: boolean; recipients: MailerRecipient[] }>
  mailerClearRecipients: () => Promise<{
    ok: boolean
    excelColumns: string[]
    recipients: MailerRecipient[]
  }>
  mailerSaveTemplate: (payload: {
    subject: string
    body: string
    isHtml: boolean
    allowEmptyFallback: boolean
  }) => Promise<{ ok: boolean; recipients: MailerRecipient[] }>
  mailerPreviewEmail: (payload: {
    subject: string
    body: string
    isHtml: boolean
    allowEmptyFallback: boolean
    index: number
  }) => Promise<MailerPreviewPayload>
  mailerStartSending: (payload: {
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
  }) => Promise<{ ok: boolean; total?: number; error?: string }>
  mailerTogglePause: () => Promise<{ ok: boolean; paused: boolean }>
  mailerCancelSending: () => Promise<{ ok: boolean }>
  mailerCheckBouncesNow: () => Promise<{ ok: boolean; error?: string }>
  mailerGetSendStatus: () => Promise<MailerSendStatusPayload>
  mailerExportReport: () => Promise<{
    ok: boolean
    canceled?: boolean
    path?: string
    error?: string
  }>
}
