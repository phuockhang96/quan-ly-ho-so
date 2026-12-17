import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { AccountRotator } from './accountRotator'
import {
  deriveImapHost,
  ImapBounceChecker,
  parseBounceMessage
} from './bounceChecker'
import { MailerCoordinator, type SmtpTransportFactory } from './mailerService'
import {
  exportSampleXlsx,
  exportSendReportCsv,
  exportSendReportXlsx,
  importRecipientsFromFile
} from './recipientIo'
import { FileCredentialVault, MailerConfigStore, type SecretEncryptor } from './store'
import {
  detectPlaceholders,
  htmlToPlainText,
  renderEmailForRecipient,
  sanitizeHtmlForPreview
} from './templateEngine'
import {
  sanitizeCsvCell,
  sanitizeHeaderValue,
  validateAccount,
  validateEmail,
  validateSendConfig
} from './validators'

describe('Mailer validators & templateEngine', () => {
  it('validates emails, sanitizes headers/CSV formulas, and checks SMTP account & send config', () => {
    expect(validateEmail('khachhang@example.com')).toBe(true)
    expect(validateEmail('bad\r\n@example.com')).toBe(false)
    expect(validateEmail('not-an-email')).toBe(false)

    expect(sanitizeHeaderValue('Hello\r\nBcc: evil@example.com')).toBe(
      'Hello Bcc: evil@example.com'
    )
    expect(sanitizeCsvCell('=CMD()')).toBe("'=CMD()")
    expect(sanitizeCsvCell('Normal text')).toBe('Normal text')

    expect(
      validateAccount({
        id: '1',
        email: 'sender@gmail.com',
        displayName: 'Sender',
        smtpHost: 'smtp.gmail.com',
        smtpPort: 465,
        security: 'NONE',
        username: '',
        enabled: true,
        maxPerRun: 100
      })[0]
    ).toContain('NONE')

    expect(
      validateSendConfig({
        mode: 'round_robin',
        selectedAccountId: '',
        delayMinSeconds: 5,
        delayMaxSeconds: 2,
        timeoutSeconds: 20
      })[0]
    ).toContain('Delay tối thiểu')
  })

  it('renders [Column] and {{key}} tokens, escapes HTML, and strips active scripts in preview', () => {
    const tpl = {
      subject: 'Thông báo HĐ [Số hợp đồng] - {{ho_va_ten}}',
      body: '<p>Xin chào <b>[Họ và tên]</b>, ghi chú: [Ghi chú]</p>',
      isHtml: true
    }
    const rec = {
      id: 'r1',
      email: 'khach@example.com',
      fullName: 'Nguyễn Văn A',
      contractNumber: 'HD-101',
      columns: {
        'Họ và tên': 'Nguyễn Văn A',
        'Số hợp đồng': 'HD-101',
        'Ghi chú': '<script>alert(1)</script>'
      }
    }

    expect(detectPlaceholders(tpl)).toEqual([
      '[Số hợp đồng]',
      '[Họ và tên]',
      '[Ghi chú]',
      '{{ho_va_ten}}'
    ])

    const rendered = renderEmailForRecipient(tpl, rec)
    expect(rendered.subject).toBe('Thông báo HĐ HD-101 - Nguyễn Văn A')
    expect(rendered.body).toContain('&lt;script&gt;alert(1)&lt;/script&gt;')
    expect(htmlToPlainText(rendered.body)).toContain('Xin chào Nguyễn Văn A')

    const safePreview = sanitizeHtmlForPreview(
      '<div onclick="evil()"><script>bad()</script><a href="javascript:alert(1)">Link</a>Hi</div>'
    )
    expect(safePreview).not.toContain('<script>')
    expect(safePreview).not.toContain('onclick=')
    expect(safePreview).not.toContain('javascript:')
  })
})

describe('AccountRotator & BounceChecker', () => {
  it('rotates accounts round-robin with quota limits and availability tracking', () => {
    const rotator = new AccountRotator([
      {
        id: 'a1',
        email: 'a1@example.com',
        displayName: '',
        smtpHost: 'smtp.gmail.com',
        smtpPort: 465,
        security: 'SSL',
        username: '',
        enabled: true,
        maxPerRun: 2
      },
      {
        id: 'a2',
        email: 'a2@example.com',
        displayName: '',
        smtpHost: 'smtp.office365.com',
        smtpPort: 587,
        security: 'STARTTLS',
        username: '',
        enabled: true,
        maxPerRun: 1
      }
    ])

    const first = rotator.nextAccount()!
    expect(first.id).toBe('a1')
    rotator.recordSent('a1')

    const second = rotator.nextAccount()!
    expect(second.id).toBe('a2')
    rotator.recordSent('a2')

    const third = rotator.nextAccount()!
    expect(third.id).toBe('a1')
    rotator.recordSent('a1')

    expect(rotator.nextAccount()).toBeNull()
  })

  it('derives IMAP hosts and parses RFC822 DSN bounce messages', () => {
    expect(deriveImapHost('smtp.gmail.com')).toBe('imap.gmail.com')
    expect(deriveImapHost('smtp.office365.com')).toBe('outlook.office365.com')
    expect(deriveImapHost('smtp.custom.vn')).toBe('imap.custom.vn')

    const rawDsn = [
      'From: Mail Delivery Subsystem <mailer-daemon@googlemail.com>',
      'Subject: Delivery Status Notification (Failure)',
      'Content-Type: multipart/report; boundary="abc"',
      '',
      '--abc',
      'Content-Type: message/delivery-status',
      '',
      'Final-Recipient: rfc822; missing.user@example.com',
      'Status: 5.1.1',
      'Diagnostic-Code: smtp; 550 5.1.1 The email account that you tried to reach does not exist.',
      '--abc--'
    ].join('\r\n')

    const notices = parseBounceMessage(
      rawDsn,
      new Set(['missing.user@example.com', 'other@example.com']),
      'sender@gmail.com'
    )
    expect(notices).toHaveLength(1)
    expect(notices[0].recipientEmail).toBe('missing.user@example.com')
    expect(notices[0].reason).toContain('Địa chỉ email không tồn tại')
  })
})

describe('MailerCoordinator end-to-end workflow', () => {
  let tmpDir: string
  let encryptor: SecretEncryptor

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'qlhs-mailer-test-'))
    encryptor = {
      isEncryptionAvailable: () => true,
      encryptString: (plain) => Buffer.from(`enc:${plain}`, 'utf8'),
      decryptString: (buf) => buf.toString('utf8').replace(/^enc:/, '')
    }
  })

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true })
  })

  it('manages encrypted accounts, imports Excel/CSV, previews synthetic sample, sends batch, detects IMAP bounces, and exports reports', async () => {
    const vault = new FileCredentialVault(tmpDir, encryptor)
    const store = new MailerConfigStore(tmpDir)

    const rawDsn = [
      'From: postmaster@example.com',
      'Subject: Undelivered Mail Returned to Sender',
      '',
      'Final-Recipient: rfc822; tranthib.mau@example.com',
      'Diagnostic-Code: smtp; 552 5.2.2 Mailbox full'
    ].join('\r\n')

    const bounceChecker = new ImapBounceChecker(vault, async () => [rawDsn])

    const sentMessages: Array<{ to: string; subject: string }> = []
    const mockTransportFactory: SmtpTransportFactory = () => ({
      verify: async () => true,
      sendMail: async (opts) => {
        sentMessages.push({ to: opts.to, subject: opts.subject })
        return { messageId: 'ok' }
      }
    })

    const coordinator = new MailerCoordinator(
      store,
      vault,
      bounceChecker,
      mockTransportFactory,
      { sleepFn: async () => {}, autoBounceDelayMs: 50_000 }
    )

    const samplePreview = coordinator.previewEmail({
      subject: store.load().template.subject,
      body: store.load().template.body,
      isHtml: false,
      allowEmptyFallback: false,
      index: 0
    })
    expect(samplePreview.ok).toBe(true)
    expect(samplePreview.isSample).toBe(true)
    expect(samplePreview.subject).toContain('HD-000123')
    expect(samplePreview.subject).toContain('Nguyễn Văn A')

    const savedAcc = coordinator.saveAccount({
      email: 'sender1@gmail.com',
      displayName: 'Hỗ trợ KH',
      smtpHost: 'smtp.gmail.com',
      smtpPort: 465,
      security: 'SSL',
      username: '',
      enabled: true,
      maxPerRun: 50,
      password: 'app-password-1234'
    })
    expect(savedAcc.ok).toBe(true)
    const rawSecretsOnDisk = fs.readFileSync(path.join(tmpDir, 'mailer-secrets.json'), 'utf8')
    expect(rawSecretsOnDisk).not.toContain('app-password-1234')

    const testConn = await coordinator.testAccountConnection({
      id: savedAcc.savedId,
      email: 'sender1@gmail.com',
      displayName: 'Hỗ trợ KH',
      smtpHost: 'smtp.gmail.com',
      smtpPort: 465,
      security: 'SSL',
      username: '',
      enabled: true,
      maxPerRun: 50
    })
    expect(testConn.ok).toBe(true)

    const sampleXlsx = path.join(tmpDir, 'sample.xlsx')
    await exportSampleXlsx(sampleXlsx)
    const imported = await coordinator.importRecipientsFromPath(sampleXlsx, true)
    expect(imported.ok).toBe(true)
    expect(imported.importedCount).toBe(2)
    expect(imported.excelColumns).toEqual(['Họ và tên', 'Số hợp đồng', 'Email'])

    const csvPath = path.join(tmpDir, 'extra.csv')
    fs.writeFileSync(
      csvPath,
      'Họ và tên,Số CMND/CCCD,Email\nLê Văn C,1234567890,mailto:levanc@example.com\n',
      'utf8'
    )
    const csvParsed = await importRecipientsFromFile(csvPath)
    expect(csvParsed.recipients[0].email).toBe('levanc@example.com')
    expect(csvParsed.recipients[0].columns['Số CMND/CCCD']).toBe('001234567890')

    const startRes = coordinator.startSending({
      mode: 'round_robin',
      selectedAccountId: '',
      delayMinSeconds: 0,
      delayMaxSeconds: 0,
      autoCheckBounce: false,
      template: {
        subject: 'Thông báo [Số hợp đồng]',
        body: 'Xin chào [Họ và tên]',
        isHtml: false,
        allowEmptyFallback: false
      }
    })
    expect(startRes.ok).toBe(true)

    for (let i = 0; i < 30 && coordinator.getSendStatus().isSending; i++) {
      await new Promise((r) => setTimeout(r, 10))
    }

    const afterSend = coordinator.getSendStatus()
    expect(afterSend.sent).toBe(2)
    expect(sentMessages).toHaveLength(2)

    const bounceRes = await coordinator.checkBouncesNow()
    expect(bounceRes.ok).toBe(true)
    const afterBounce = coordinator.getSendStatus()
    expect(afterBounce.sent).toBe(1)
    expect(afterBounce.bounced).toBe(1)
    expect(
      afterBounce.results.find((r) => r.recipientEmail === 'tranthib.mau@example.com')?.errorMessage
    ).toContain('Hộp thư người nhận đã đầy')

    const reportXlsx = path.join(tmpDir, 'report.xlsx')
    const reportCsv = path.join(tmpDir, 'report.csv')
    await exportSendReportXlsx(reportXlsx, coordinator.getResultsSnapshot())
    exportSendReportCsv(reportCsv, coordinator.getResultsSnapshot())
    expect(fs.existsSync(reportXlsx)).toBe(true)
    expect(fs.readFileSync(reportCsv, 'utf8')).toContain('tranthib.mau@example.com')

    coordinator.shutdown()
  })
})
