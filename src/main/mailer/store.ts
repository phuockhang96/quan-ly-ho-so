import fs from 'node:fs'
import path from 'node:path'
import {
  DEFAULT_PLAIN_BODY,
  DEFAULT_PLAIN_SUBJECT,
  type EmailTemplate,
  type MailAccount,
  type PlaceholderConfig,
  type SendConfig
} from '@shared/mailerTypes'
import { DEFAULT_PLACEHOLDER_CONFIG } from './templateEngine'

export interface PersistedMailerState {
  accounts: MailAccount[]
  template: EmailTemplate
  placeholderConfig: PlaceholderConfig
  sendConfig: SendConfig
}

export interface SecretEncryptor {
  isEncryptionAvailable: () => boolean
  encryptString: (plainText: string) => Buffer
  decryptString: (encrypted: Buffer) => string
}

export interface CredentialVault {
  getPassword: (accountId: string) => string | null
  setPassword: (accountId: string, password: string) => void
  deletePassword: (accountId: string) => void
  hasPassword: (accountId: string) => boolean
}

function writeFileAtomic(targetPath: string, content: string): void {
  fs.mkdirSync(path.dirname(targetPath), { recursive: true })
  const tmpPath = `${targetPath}.${process.pid}.${Date.now()}.tmp`
  fs.writeFileSync(tmpPath, content, 'utf8')
  fs.renameSync(tmpPath, targetPath)
}

interface StoredSecretEntry {
  encrypted: boolean
  payloadBase64: string
}

export class FileCredentialVault implements CredentialVault {
  private readonly filePath: string
  private readonly encryptor: SecretEncryptor | null

  constructor(userDataDir: string, encryptor: SecretEncryptor | null = null) {
    this.filePath = path.join(userDataDir, 'mailer-secrets.json')
    this.encryptor = encryptor
  }

  private readAll(): Record<string, StoredSecretEntry> {
    if (!fs.existsSync(this.filePath)) return {}
    try {
      const raw = fs.readFileSync(this.filePath, 'utf8')
      const parsed = JSON.parse(raw)
      return typeof parsed === 'object' && parsed !== null ? parsed : {}
    } catch {
      return {}
    }
  }

  private saveAll(data: Record<string, StoredSecretEntry>): void {
    writeFileAtomic(this.filePath, JSON.stringify(data, null, 2))
  }

  public getPassword(accountId: string): string | null {
    const map = this.readAll()
    const entry = map[accountId]
    if (!entry) return null
    try {
      const buf = Buffer.from(entry.payloadBase64, 'base64')
      if (entry.encrypted) {
        if (!this.encryptor || !this.encryptor.isEncryptionAvailable()) {
          return null
        }
        return this.encryptor.decryptString(buf)
      }
      return buf.toString('utf8')
    } catch {
      return null
    }
  }

  public setPassword(accountId: string, password: string): void {
    const map = this.readAll()
    if (this.encryptor && this.encryptor.isEncryptionAvailable()) {
      const enc = this.encryptor.encryptString(password)
      map[accountId] = {
        encrypted: true,
        payloadBase64: enc.toString('base64')
      }
    } else {
      map[accountId] = {
        encrypted: false,
        payloadBase64: Buffer.from(password, 'utf8').toString('base64')
      }
    }
    this.saveAll(map)
  }

  public deletePassword(accountId: string): void {
    const map = this.readAll()
    if (accountId in map) {
      delete map[accountId]
      this.saveAll(map)
    }
  }

  public hasPassword(accountId: string): boolean {
    const pw = this.getPassword(accountId)
    return Boolean(pw && pw.length > 0)
  }
}

export class MailerConfigStore {
  public readonly filePath: string

  constructor(userDataDir: string) {
    this.filePath = path.join(userDataDir, 'mailer-config.json')
  }

  public static defaultState(): PersistedMailerState {
    return {
      accounts: [],
      template: {
        subject: DEFAULT_PLAIN_SUBJECT,
        body: DEFAULT_PLAIN_BODY,
        isHtml: false
      },
      placeholderConfig: { ...DEFAULT_PLACEHOLDER_CONFIG },
      sendConfig: {
        mode: 'round_robin',
        selectedAccountId: '',
        delayMinSeconds: 2,
        delayMaxSeconds: 5,
        timeoutSeconds: 20
      }
    }
  }

  public load(): PersistedMailerState {
    const defaults = MailerConfigStore.defaultState()
    if (!fs.existsSync(this.filePath)) {
      return defaults
    }
    try {
      const raw = JSON.parse(fs.readFileSync(this.filePath, 'utf8'))
      const accounts: MailAccount[] = Array.isArray(raw.accounts)
        ? raw.accounts.map((a: Record<string, unknown>) => ({
            id: String(a.id ?? ''),
            email: String(a.email ?? ''),
            displayName: String(a.displayName ?? ''),
            smtpHost: String(a.smtpHost ?? ''),
            smtpPort: Number(a.smtpPort ?? 465),
            security:
              a.security === 'STARTTLS' || a.security === 'NONE' ? a.security : 'SSL',
            username: String(a.username ?? ''),
            enabled: Boolean(a.enabled ?? true),
            maxPerRun: Number(a.maxPerRun ?? 100)
          }))
        : []

      return {
        accounts,
        template: {
          subject: String(raw.template?.subject ?? defaults.template.subject),
          body: String(raw.template?.body ?? defaults.template.body),
          isHtml: Boolean(raw.template?.isHtml ?? false)
        },
        placeholderConfig: {
          ...defaults.placeholderConfig,
          allowEmptyFallback: Boolean(
            raw.placeholderConfig?.allowEmptyFallback ??
              defaults.placeholderConfig.allowEmptyFallback
          )
        },
        sendConfig: {
          mode: raw.sendConfig?.mode === 'single' ? 'single' : 'round_robin',
          selectedAccountId: String(raw.sendConfig?.selectedAccountId ?? ''),
          delayMinSeconds: Number(raw.sendConfig?.delayMinSeconds ?? 2),
          delayMaxSeconds: Number(raw.sendConfig?.delayMaxSeconds ?? 5),
          timeoutSeconds: Number(raw.sendConfig?.timeoutSeconds ?? 20)
        }
      }
    } catch {
      return defaults
    }
  }

  public save(state: PersistedMailerState): void {
    const cleanAccounts = state.accounts.map(({ hasPassword: _hp, ...rest }) => rest)
    writeFileAtomic(
      this.filePath,
      JSON.stringify({ ...state, accounts: cleanAccounts }, null, 2)
    )
  }
}
