import type { MailAccount, SendConfig } from '@shared/mailerTypes'

const EMAIL_REGEX = /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+$/
const HOST_REGEX = /^[A-Za-z0-9.-]+$/
const HEADER_CONTROL_REGEX = /[\x00-\x1f\x7f\x85\u2028\u2029]+/g
const HEADER_CONTROL_TEST = /[\x00-\x1f\x7f\x85\u2028\u2029]/
const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '::1'])
const FORMULA_PREFIXES = ['=', '+', '-', '@', '\t', '\r', '\n']
const MIN_PORT = 1
const MAX_PORT = 65535
const MAX_DELAY_SECONDS = 3600

export function validateEmail(email: string): boolean {
  if (!email || HEADER_CONTROL_TEST.test(email)) {
    return false
  }
  const stripped = email.trim()
  if (stripped.length === 0 || stripped.length > 254) {
    return false
  }
  return EMAIL_REGEX.test(stripped)
}

export function sanitizeHeaderValue(value: string): string {
  return value.replace(HEADER_CONTROL_REGEX, ' ').trim()
}

export function sanitizeCsvCell(value: string): string {
  if (!value) return ''
  const cleaned = value.replace(/\x00/g, '')
  const stripped = cleaned.replace(/^[ \t\r\n]+/, '')
  if (
    FORMULA_PREFIXES.some((p) => cleaned.startsWith(p)) ||
    ['=', '+', '-', '@'].some((p) => stripped.startsWith(p))
  ) {
    return `'${cleaned}`
  }
  return cleaned
}

export function validateAccount(account: MailAccount): string[] {
  const errors: string[] = []
  if (!validateEmail(account.email)) {
    errors.push('Địa chỉ email tài khoản không hợp lệ.')
  }
  const host = account.smtpHost.trim()
  if (!host || !HOST_REGEX.test(host)) {
    errors.push('Máy chủ SMTP (host) không hợp lệ.')
  }
  if (
    !Number.isInteger(account.smtpPort) ||
    account.smtpPort < MIN_PORT ||
    account.smtpPort > MAX_PORT
  ) {
    errors.push(`Cổng SMTP phải nằm trong khoảng ${MIN_PORT}–${MAX_PORT}.`)
  }
  if (!['STARTTLS', 'SSL', 'NONE'].includes(account.security)) {
    errors.push('Chế độ bảo mật SMTP không hợp lệ.')
  } else if (account.security === 'NONE' && !LOOPBACK_HOSTS.has(host.toLowerCase())) {
    errors.push(
      'Chế độ không mã hóa (NONE) chỉ cho phép với máy chủ cục bộ (localhost/127.0.0.1). Hãy chọn STARTTLS hoặc SSL.'
    )
  }
  if (!Number.isInteger(account.maxPerRun) || account.maxPerRun < 1) {
    errors.push('Giới hạn số mail mỗi đợt phải lớn hơn hoặc bằng 1.')
  }
  return errors
}

export function validateSendConfig(config: SendConfig): string[] {
  const errors: string[] = []
  if (config.mode !== 'round_robin' && config.mode !== 'single') {
    errors.push('Chế độ gửi không hợp lệ.')
  }
  if (!Number.isFinite(config.delayMinSeconds) || !Number.isFinite(config.delayMaxSeconds)) {
    errors.push('Thời gian delay phải là số hữu hạn hợp lệ.')
  } else {
    if (config.delayMinSeconds < 0 || config.delayMaxSeconds < 0) {
      errors.push('Thời gian delay không được nhỏ hơn 0.')
    } else if (config.delayMinSeconds > config.delayMaxSeconds) {
      errors.push('Delay tối thiểu không được lớn hơn delay tối đa.')
    }
    if (config.delayMaxSeconds > MAX_DELAY_SECONDS) {
      errors.push(`Delay tối đa không được vượt quá ${MAX_DELAY_SECONDS} giây.`)
    }
  }
  if (!Number.isFinite(config.timeoutSeconds) || config.timeoutSeconds <= 0) {
    errors.push('Timeout kết nối SMTP phải là số hữu hạn lớn hơn 0.')
  }
  return errors
}
