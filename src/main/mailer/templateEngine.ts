import type {
  EmailTemplate,
  MailerRecipient,
  PlaceholderConfig,
  RenderedEmail
} from '@shared/mailerTypes'
import { sanitizeHeaderValue } from './validators'

const EXTRA_PLACEHOLDER_RE = /\{\{\s*([A-Za-z0-9_]+)\s*\}\}/g
const BRACKET_PLACEHOLDER_RE = /\[([^[\]\r\n]+)\]/g

const DANGEROUS_PREVIEW_TAG_RE =
  /<\s*(script|iframe|object|embed|form|base)\b[^>]*>[\s\S]*?<\s*\/\s*\1\s*>|<\s*(script|iframe|object|embed|meta|base)\b[^>]*\/?>/gi
const EVENT_HANDLER_ATTR_RE = /\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi
const DANGEROUS_URI_ATTR_RE =
  /(\s+(?:href|src|action)\s*=\s*)(["']?)\s*(?:javascript|vbscript|data)\s*:[^"'\s>]*\2/gi

const PREVIEW_CSP_META =
  '<meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; img-src https: data:;">'

export const DEFAULT_PLACEHOLDER_CONFIG: PlaceholderConfig = {
  nameToken: '{{ten_nguoi_nhan}}',
  contractToken: '{{so_hop_dong}}',
  defaultName: 'Quý khách',
  defaultContract: '',
  allowEmptyFallback: false
}

export function normalizeMailerKey(label: string): string {
  return label
    .trim()
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

export function sanitizeHtmlForPreview(htmlContent: string): string {
  const cleaned = htmlContent
    .replace(DANGEROUS_PREVIEW_TAG_RE, '')
    .replace(EVENT_HANDLER_ATTR_RE, '')
    .replace(DANGEROUS_URI_ATTR_RE, '$1"#"')
  return `<!DOCTYPE html><html lang="vi"><head>${PREVIEW_CSP_META}</head><body style="margin:0;padding:16px;">${cleaned}</body></html>`
}

export function htmlToPlainText(htmlContent: string): string {
  const withoutIgnored = htmlContent.replace(
    /<\s*(style|script|head)\b[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi,
    ''
  )
  const withBreaks = withoutIgnored.replace(
    /<\s*\/?\s*(br|p|div|tr|li|h1|h2|h3|h4)\b[^>]*>/gi,
    '\n'
  )
  const stripped = withBreaks
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")

  return stripped
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .join('\n')
}

function buildRecipientLookup(recipient: MailerRecipient): {
  exact: Map<string, string>
  normalized: Map<string, string>
} {
  const exact = new Map<string, string>()
  const normalized = new Map<string, string>()

  for (const [rawKey, rawVal] of Object.entries(recipient.columns ?? {})) {
    const cleanName = rawKey.trim()
    if (!cleanName) continue
    const val = String(rawVal ?? '')
    exact.set(cleanName, val)
    const norm = normalizeMailerKey(cleanName)
    if (norm) {
      normalized.set(norm, val)
    }
  }

  if (recipient.fullName) {
    if (!normalized.has('ho_va_ten')) normalized.set('ho_va_ten', recipient.fullName)
    if (!normalized.has('ten_nguoi_nhan')) normalized.set('ten_nguoi_nhan', recipient.fullName)
  }
  if (recipient.contractNumber) {
    for (const alias of ['so_hop_dong', 'so_hd', 'so_cmnd_cccd', 'cmnd_cccd', 'cccd']) {
      if (!normalized.has(alias)) normalized.set(alias, recipient.contractNumber)
    }
  }
  if (recipient.email) {
    for (const alias of ['email', 'email_kh', 'email_nguoi_nhan']) {
      if (!normalized.has(alias)) normalized.set(alias, recipient.email)
    }
  }

  return { exact, normalized }
}

function resolveConfiguredToken(
  rawValue: string,
  defaultValue: string,
  allowFallback: boolean,
  tokenUsed: boolean,
  fieldLabel: string
): string {
  const cleaned = rawValue.trim()
  if (cleaned) return cleaned
  if (!tokenUsed) return ''
  if (allowFallback) return defaultValue
  throw new Error(`Thiếu ${fieldLabel} cho người nhận này (và chưa bật giá trị mặc định).`)
}

function singlePassReplace(
  text: string,
  exactTokens: Map<string, string>,
  colExact: Map<string, string>,
  colNormalized: Map<string, string>,
  options: { allowEmptyFallback: boolean; shouldEscapeHtml: boolean }
): string {
  const tokenPatterns = [...exactTokens.keys()]
    .filter((t) => t.length > 0)
    .sort((a, b) => b.length - a.length)
    .map(escapeRegExp)

  const patterns = [
    ...tokenPatterns,
    '\\[([^\\[\\]\\r\\n]+)\\]',
    '\\{\\{\\s*([A-Za-z0-9_]+)\\s*\\}\\}'
  ]
  const combinedRe = new RegExp(patterns.join('|'), 'g')

  return text.replace(combinedRe, (...args) => {
    const matchedText = String(args[0])
    // Note: capture groups are always the two patterns at the end: bracketLabel, braceKey
    const totalGroups = args.length - 3 // fullMatch, ...groups, offset, wholeString
    const bracketLabel = args[totalGroups - 1] as string | undefined
    const braceKey = args[totalGroups] as string | undefined

    if (exactTokens.has(matchedText)) {
      const value = exactTokens.get(matchedText) ?? ''
      return options.shouldEscapeHtml ? escapeHtml(value) : value
    }

    if (bracketLabel !== undefined) {
      const keyExact = bracketLabel.trim()
      const keyNorm = normalizeMailerKey(keyExact)
      if (colExact.has(keyExact)) {
        const val = (colExact.get(keyExact) ?? '').trim()
        if (!val && !options.allowEmptyFallback) {
          throw new Error(`Thiếu giá trị cột [${keyExact}] cho người nhận này.`)
        }
        return options.shouldEscapeHtml ? escapeHtml(val) : val
      }
      if (colNormalized.has(keyNorm)) {
        const val = (colNormalized.get(keyNorm) ?? '').trim()
        if (!val && !options.allowEmptyFallback) {
          throw new Error(`Thiếu giá trị cột [${keyExact}] cho người nhận này.`)
        }
        return options.shouldEscapeHtml ? escapeHtml(val) : val
      }
      return matchedText
    }

    if (braceKey !== undefined) {
      const keyNorm = normalizeMailerKey(braceKey)
      if (colExact.has(braceKey)) {
        const val = colExact.get(braceKey) ?? ''
        return options.shouldEscapeHtml ? escapeHtml(val) : val
      }
      if (colNormalized.has(keyNorm)) {
        const val = colNormalized.get(keyNorm) ?? ''
        return options.shouldEscapeHtml ? escapeHtml(val) : val
      }
      return matchedText
    }

    return matchedText
  })
}

export function detectPlaceholders(
  template: EmailTemplate,
  config: PlaceholderConfig = DEFAULT_PLACEHOLDER_CONFIG
): string[] {
  const combined = `${template.subject}\n${template.body}`
  const found: string[] = []

  for (const token of [config.nameToken, config.contractToken]) {
    if (token && combined.includes(token) && !found.includes(token)) {
      found.push(token)
    }
  }

  for (const match of combined.matchAll(BRACKET_PLACEHOLDER_RE)) {
    if (!found.includes(match[0])) {
      found.push(match[0])
    }
  }

  for (const match of combined.matchAll(EXTRA_PLACEHOLDER_RE)) {
    if (!found.includes(match[0])) {
      found.push(match[0])
    }
  }

  return found
}

export function renderEmailForRecipient(
  template: EmailTemplate,
  recipient: MailerRecipient,
  config: PlaceholderConfig = DEFAULT_PLACEHOLDER_CONFIG
): RenderedEmail {
  const combined = `${template.subject}\n${template.body}`
  const nameUsed = Boolean(config.nameToken && combined.includes(config.nameToken))
  const contractUsed = Boolean(config.contractToken && combined.includes(config.contractToken))

  const resolvedName = resolveConfiguredToken(
    recipient.fullName,
    config.defaultName,
    config.allowEmptyFallback,
    nameUsed,
    'tên người nhận'
  )
  const resolvedContract = resolveConfiguredToken(
    recipient.contractNumber,
    config.defaultContract,
    config.allowEmptyFallback,
    contractUsed,
    'số hợp đồng'
  )

  const exactTokens = new Map<string, string>()
  if (config.nameToken && nameUsed) {
    exactTokens.set(config.nameToken, resolvedName)
  }
  if (config.contractToken && contractUsed) {
    exactTokens.set(config.contractToken, resolvedContract)
  }

  const { exact, normalized } = buildRecipientLookup(recipient)

  const renderedSubject = sanitizeHeaderValue(
    singlePassReplace(template.subject, exactTokens, exact, normalized, {
      allowEmptyFallback: config.allowEmptyFallback,
      shouldEscapeHtml: false
    })
  )

  const renderedBody = singlePassReplace(template.body, exactTokens, exact, normalized, {
    allowEmptyFallback: config.allowEmptyFallback,
    shouldEscapeHtml: template.isHtml
  })

  return {
    subject: renderedSubject,
    body: renderedBody,
    isHtml: template.isHtml
  }
}
