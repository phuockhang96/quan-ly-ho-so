import tls from 'node:tls'
import type { MailAccount } from '@shared/mailerTypes'
import type { CredentialVault } from './store'

const SMTP_TO_IMAP_MAP: Record<string, string> = {
  'smtp.gmail.com': 'imap.gmail.com',
  'smtp.office365.com': 'outlook.office365.com',
  'smtp-mail.outlook.com': 'outlook.office365.com',
  'smtp.mail.yahoo.com': 'imap.mail.yahoo.com',
  'smtp.zoho.com': 'imap.zoho.com',
  'smtp.zoho.eu': 'imap.zoho.eu'
}

const BOUNCE_SENDER_KEYWORDS = [
  'mailer-daemon',
  'mail delivery subsystem',
  'postmaster',
  'mail-daemon'
]

const BOUNCE_SUBJECT_KEYWORDS = [
  'delivery status notification',
  'undelivered mail',
  'undeliverable',
  'returned mail',
  'failure notice',
  'mail delivery failed',
  'không thể gửi'
]

const SMTP_CODE_RE = /\b(5\d{2}\s+5\.\d+\.\d+|5\d{2}|4\d{2}\s+4\.\d+\.\d+)\b/
const EMAIL_EXTRACT_RE = /[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+/g

const IMAP_MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec'
]

export interface BounceNotice {
  recipientEmail: string
  senderAccountEmail: string
  reason: string
  smtpCode: string
}

export type ImapRawFetcher = (params: {
  imapHost: string
  username: string
  password: string
  imapDateStr: string
  timeoutMs: number
}) => Promise<string[]>

export function deriveImapHost(smtpHost: string): string {
  const cleaned = smtpHost.trim().toLowerCase()
  if (cleaned in SMTP_TO_IMAP_MAP) {
    return SMTP_TO_IMAP_MAP[cleaned]
  }
  if (cleaned.startsWith('smtp.')) {
    return `imap.${cleaned.slice(5)}`
  }
  return cleaned
}

function decodeMimeWords(headerVal: string): string {
  return headerVal.replace(/=\?([^?]+)\?([BbQq])\?([^?]*)\?=/g, (_m, _charset, enc, data) => {
    try {
      if (String(enc).toUpperCase() === 'B') {
        return Buffer.from(String(data), 'base64').toString('utf8')
      }
      const qp = String(data)
        .replace(/_/g, ' ')
        .replace(/=([0-9A-Fa-f]{2})/g, (_x, hex) => String.fromCharCode(parseInt(hex, 16)))
      return Buffer.from(qp, 'binary').toString('utf8')
    } catch {
      return String(data)
    }
  })
}

function friendlyBounceReason(rawText: string, dsnDiagnostic: string): {
  reason: string
  smtpCode: string
} {
  const combined = `${dsnDiagnostic}\n${rawText}`
  const lower = combined.toLowerCase()
  const codeMatch = combined.match(SMTP_CODE_RE)
  const smtpCode = codeMatch ? codeMatch[1] : ''

  if (
    lower.includes('5.1.1') ||
    lower.includes('does not exist') ||
    lower.includes('user unknown') ||
    lower.includes('không tìm thấy địa chỉ') ||
    lower.includes('nosuchuser')
  ) {
    const prefix = smtpCode ? `${smtpCode} - ` : '550 5.1.1 - '
    return { reason: `${prefix}Địa chỉ email không tồn tại`, smtpCode: smtpCode || '550 5.1.1' }
  }
  if (
    lower.includes('5.2.2') ||
    lower.includes('mailbox full') ||
    lower.includes('over quota') ||
    lower.includes('hộp thư đầy')
  ) {
    return {
      reason: `${smtpCode || '552'} - Hộp thư người nhận đã đầy`,
      smtpCode: smtpCode || '552'
    }
  }
  if (
    lower.includes('blocked') ||
    lower.includes('spam') ||
    lower.includes('5.7.') ||
    lower.includes('policy')
  ) {
    return {
      reason: `${smtpCode || '550'} - Bị máy chủ nhận chặn / từ chối`,
      smtpCode: smtpCode || '550'
    }
  }
  if (dsnDiagnostic) {
    return { reason: dsnDiagnostic.slice(0, 160), smtpCode }
  }
  return {
    reason: smtpCode ? `${smtpCode} - Thư bị trả lại (Bounce)` : 'Thư bị máy chủ trả lại (Bounce)',
    smtpCode
  }
}

export function parseBounceMessage(
  rawMessage: string,
  targetEmails: ReadonlySet<string>,
  senderAccountEmail: string
): BounceNotice[] {
  const splitIdx = rawMessage.search(/\r?\n\r?\n/)
  const headerBlock = splitIdx >= 0 ? rawMessage.slice(0, splitIdx) : rawMessage
  const bodyBlock = splitIdx >= 0 ? rawMessage.slice(splitIdx) : ''

  const unfoldedHeaders = headerBlock.replace(/\r?\n[ \t]+/g, ' ')
  let fromHeader = ''
  let subjectHeader = ''
  let contentTypeHeader = ''

  for (const line of unfoldedHeaders.split(/\r?\n/)) {
    const colon = line.indexOf(':')
    if (colon < 0) continue
    const name = line.slice(0, colon).trim().toLowerCase()
    const val = decodeMimeWords(line.slice(colon + 1).trim())
    if (name === 'from') fromHeader = val.toLowerCase()
    else if (name === 'subject') subjectHeader = val.toLowerCase()
    else if (name === 'content-type') contentTypeHeader = val.toLowerCase()
  }

  const isBounce =
    contentTypeHeader.includes('multipart/report') ||
    BOUNCE_SENDER_KEYWORDS.some((k) => fromHeader.includes(k)) ||
    BOUNCE_SUBJECT_KEYWORDS.some((k) => subjectHeader.includes(k))

  if (!isBounce) return []

  // Also decode any base64 blocks inside multipart DSN reports so encoded bodies match
  let expandedBody = bodyBlock
  const b64Blocks = bodyBlock.match(/(?:[A-Za-z0-9+/]{60,}\r?\n){2,}[A-Za-z0-9+/=]+/g)
  if (b64Blocks) {
    for (const block of b64Blocks.slice(0, 4)) {
      try {
        expandedBody += '\n' + Buffer.from(block.replace(/\s+/g, ''), 'base64').toString('utf8')
      } catch {
        // Ignore non-base64 segments
      }
    }
  }

  const normalizedTargets = new Set(
    [...targetEmails].map((e) => e.trim().toLowerCase()).filter(Boolean)
  )
  const dsnRecipients: string[] = []
  let dsnDiagnostic = ''

  for (const line of expandedBody.split(/\r?\n/)) {
    const lower = line.toLowerCase()
    if (lower.startsWith('final-recipient:') || lower.startsWith('original-recipient:')) {
      const matches = line.match(EMAIL_EXTRACT_RE) ?? []
      for (const m of matches) {
        dsnRecipients.push(m.toLowerCase())
      }
    } else if (lower.startsWith('diagnostic-code:') && !dsnDiagnostic) {
      dsnDiagnostic = line.slice(line.indexOf(':') + 1).trim()
    }
  }

  const matchedEmails: string[] = []
  for (const addr of dsnRecipients) {
    if (normalizedTargets.has(addr) && !matchedEmails.includes(addr)) {
      matchedEmails.push(addr)
    }
  }

  if (matchedEmails.length === 0) {
    const bodyMatches = expandedBody.match(EMAIL_EXTRACT_RE) ?? []
    for (const addr of bodyMatches) {
      const low = addr.toLowerCase()
      if (normalizedTargets.has(low) && !matchedEmails.includes(low)) {
        matchedEmails.push(low)
      }
    }
  }

  if (matchedEmails.length === 0) return []

  const { reason, smtpCode } = friendlyBounceReason(expandedBody, dsnDiagnostic)
  return matchedEmails.map((recipientEmail) => ({
    recipientEmail,
    senderAccountEmail,
    reason,
    smtpCode
  }))
}

function quoteImapString(val: string): string {
  return `"${val.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`
}

export const defaultTlsImapFetcher: ImapRawFetcher = async ({
  imapHost,
  username,
  password,
  imapDateStr,
  timeoutMs
}) => {
  return new Promise<string[]>((resolve, reject) => {
    const socket = tls.connect({
      host: imapHost,
      port: 993,
      servername: imapHost,
      rejectUnauthorized: true
    })

    let settled = false
    let buffer = ''
    let tagSeq = 1
    let pendingTag = ''
    let pendingResolve: ((resp: string) => void) | null = null
    let pendingReject: ((err: Error) => void) | null = null
    let greeted = false

    const finish = (err?: Error, result?: string[]): void => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      try {
        socket.destroy()
      } catch {
        // Ignore destroy errors
      }
      if (err) reject(err)
      else resolve(result ?? [])
    }

    const timer = setTimeout(() => {
      finish(new Error(`Quá thời gian kết nối IMAP (${imapHost}:993)`))
    }, timeoutMs)

    const sendCommand = (cmd: string): Promise<string> => {
      return new Promise((res, rej) => {
        const tag = `A${tagSeq++}`
        pendingTag = tag
        pendingResolve = res
        pendingReject = rej
        buffer = ''
        socket.write(`${tag} ${cmd}\r\n`)
      })
    }

    socket.on('error', (err) => finish(err))

    socket.on('data', (chunk: Buffer) => {
      buffer += chunk.toString('latin1')
      if (!greeted) {
        if (buffer.includes('\r\n')) {
          greeted = true
          void runImapFlow()
        }
        return
      }
      if (!pendingTag || !pendingResolve || !pendingReject) return
      const statusRe = new RegExp(`(?:^|\\r?\\n)${pendingTag} (OK|NO|BAD) .*\\r?\\n$`, 'i')
      const match = buffer.match(statusRe)
      if (match) {
        const status = match[1].toUpperCase()
        const out = buffer
        const r = pendingResolve
        const j = pendingReject
        pendingTag = ''
        pendingResolve = null
        pendingReject = null
        if (status === 'OK') r(out)
        else j(new Error(`IMAP trả về ${status}`))
      }
    })

    async function runImapFlow(): Promise<void> {
      try {
        await sendCommand(`LOGIN ${quoteImapString(username)} ${quoteImapString(password)}`)
        await sendCommand('EXAMINE INBOX')
        const searchOut = await sendCommand(`SEARCH SINCE ${imapDateStr}`)
        const searchLine = searchOut
          .split(/\r?\n/)
          .find((l) => l.trim().toUpperCase().startsWith('* SEARCH'))
        const ids = searchLine
          ? searchLine
              .trim()
              .split(/\s+/)
              .slice(2)
              .filter((x) => /^\d+$/.test(x))
              .slice(-60)
              .reverse()
          : []

        const messages: string[] = []
        for (const id of ids) {
          const rawFetch = await sendCommand(`FETCH ${id} (BODY.PEEK[])`)
          messages.push(Buffer.from(rawFetch, 'latin1').toString('utf8'))
        }
        try {
          await sendCommand('LOGOUT')
        } catch {
          // Ignore logout errors
        }
        finish(undefined, messages)
      } catch (err) {
        finish(err instanceof Error ? err : new Error(String(err)))
      }
    }
  })
}

export function formatImapSinceDate(sinceDate: Date = new Date()): string {
  const yesterday = new Date(sinceDate.getTime() - 86_400_000)
  const day = String(yesterday.getDate()).padStart(2, '0')
  const mon = IMAP_MONTHS[yesterday.getMonth()]
  const year = yesterday.getFullYear()
  return `${day}-${mon}-${year}`
}

export class ImapBounceChecker {
  constructor(
    private readonly vault: CredentialVault,
    private readonly fetcher: ImapRawFetcher = defaultTlsImapFetcher
  ) {}

  public async checkBounces(params: {
    accounts: readonly MailAccount[]
    targetEmails: readonly string[]
    sinceDate?: Date
    timeoutMs?: number
  }): Promise<{ notices: Map<string, BounceNotice>; warnings: string[] }> {
    const targets = new Set(
      params.targetEmails.map((e) => e.trim().toLowerCase()).filter(Boolean)
    )
    const notices = new Map<string, BounceNotice>()
    const warnings: string[] = []
    if (targets.size === 0) {
      return { notices, warnings }
    }

    const imapDateStr = formatImapSinceDate(params.sinceDate ?? new Date())
    const timeoutMs = params.timeoutMs ?? 15_000

    for (const acc of params.accounts) {
      const password = this.vault.getPassword(acc.id)
      if (!password) continue
      const imapHost = deriveImapHost(acc.smtpHost)
      const username = acc.username.trim() || acc.email.trim()
      try {
        const rawMessages = await this.fetcher({
          imapHost,
          username,
          password,
          imapDateStr,
          timeoutMs
        })
        for (const raw of rawMessages) {
          const parsed = parseBounceMessage(raw, targets, acc.email)
          for (const notice of parsed) {
            notices.set(notice.recipientEmail, notice)
          }
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err)
        warnings.push(`${acc.email}: không kiểm tra được hộp thư IMAP (${msg})`)
      }
    }

    return { notices, warnings }
  }
}
