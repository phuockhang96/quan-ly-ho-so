import type { MailAccount } from '@shared/mailerTypes'

export class AccountRotator {
  private readonly accounts: readonly MailAccount[]
  private readonly sentCounts: Map<string, number>
  private readonly unavailable = new Set<string>()
  private cursor = 0

  constructor(accounts: readonly MailAccount[], selectedAccountId = '') {
    let pool: MailAccount[]
    if (selectedAccountId) {
      pool = accounts.filter((acc) => acc.id === selectedAccountId && acc.enabled)
      if (pool.length === 0) {
        throw new Error('Không tìm thấy tài khoản gửi đã chọn hoặc tài khoản đang tắt.')
      }
    } else {
      pool = accounts.filter((acc) => acc.enabled)
      if (pool.length === 0) {
        throw new Error('Cần bật ít nhất 1 tài khoản email để gửi hàng loạt.')
      }
    }
    this.accounts = pool
    this.sentCounts = new Map(pool.map((acc) => [acc.id, 0]))
  }

  public nextAccount(): MailAccount | null {
    const total = this.accounts.length
    for (let offset = 0; offset < total; offset++) {
      const idx = (this.cursor + offset) % total
      const candidate = this.accounts[idx]
      if (this.unavailable.has(candidate.id)) continue
      const sent = this.sentCounts.get(candidate.id) ?? 0
      if (sent >= candidate.maxPerRun) continue
      this.cursor = (idx + 1) % total
      return candidate
    }
    return null
  }

  public recordSent(accountId: string): void {
    if (this.sentCounts.has(accountId)) {
      this.sentCounts.set(accountId, (this.sentCounts.get(accountId) ?? 0) + 1)
    }
  }

  public markUnavailable(accountId: string): void {
    this.unavailable.add(accountId)
  }

  public sentCount(accountId: string): number {
    return this.sentCounts.get(accountId) ?? 0
  }
}
