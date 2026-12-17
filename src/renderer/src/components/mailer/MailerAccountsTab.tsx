import { useMemo, useState, type FormEvent, type ReactElement } from 'react'
import {
  CheckCircle2,
  Edit2,
  Eye,
  EyeOff,
  Lock,
  RotateCcw,
  Save,
  Trash2,
  Users,
  Zap
} from 'lucide-react'
import type {
  MailAccount,
  SaveMailAccountInput,
  SecurityMode,
  SmtpPreset
} from '@shared/mailerTypes'

interface MailerAccountsTabProps {
  presets: readonly SmtpPreset[]
  accounts: MailAccount[]
  onAccountsChange: (accounts: MailAccount[]) => void
}

interface AccountFormState {
  id: string
  presetIndex: number
  email: string
  displayName: string
  password: string
  smtpHost: string
  smtpPort: string
  security: SecurityMode
  maxPerRun: string
  username: string
  enabled: boolean
}

function createInitialForm(presets: readonly SmtpPreset[]): AccountFormState {
  const first = presets[0]
  return {
    id: '',
    presetIndex: 0,
    email: '',
    displayName: '',
    password: '',
    smtpHost: first?.smtpHost ?? 'smtp.gmail.com',
    smtpPort: String(first?.smtpPort ?? 465),
    security: first?.security ?? 'SSL',
    maxPerRun: '100',
    username: '',
    enabled: true
  }
}

export function MailerAccountsTab({
  presets,
  accounts,
  onAccountsChange
}: MailerAccountsTabProps): ReactElement {
  const [form, setForm] = useState<AccountFormState>(() => createInitialForm(presets))
  const [showPassword, setShowPassword] = useState(false)
  const [saving, setSaving] = useState(false)
  const [testing, setTesting] = useState(false)
  const [banner, setBanner] = useState<{ ok: boolean; text: string } | null>(null)

  const kpi = useMemo(() => {
    const enabled = accounts.filter((a) => a.enabled)
    const capacity = enabled.reduce((acc, a) => acc + a.maxPerRun, 0)
    return {
      total: accounts.length,
      enabled: enabled.length,
      capacity
    }
  }, [accounts])

  const buildPayload = (): SaveMailAccountInput => ({
    id: form.id || undefined,
    email: form.email.trim(),
    displayName: form.displayName.trim(),
    smtpHost: form.smtpHost.trim(),
    smtpPort: Number(form.smtpPort),
    security: form.security,
    username: form.username.trim(),
    enabled: form.enabled,
    maxPerRun: Number(form.maxPerRun),
    password: form.password
  })

  const handlePresetChange = (idx: number): void => {
    const p = presets[idx]
    if (!p) return
    setForm((prev) => ({
      ...prev,
      presetIndex: idx,
      smtpHost: p.smtpHost || prev.smtpHost,
      smtpPort: String(p.smtpPort),
      security: p.security
    }))
  }

  const handleSave = async (e: FormEvent): Promise<void> => {
    e.preventDefault()
    setSaving(true)
    setBanner(null)
    try {
      const res = await window.api.mailerSaveAccount(buildPayload())
      if (!res.ok || !res.accounts) {
        setBanner({ ok: false, text: res.error ?? 'Lưu tài khoản thất bại.' })
      } else {
        onAccountsChange(res.accounts)
        setForm(createInitialForm(presets))
        setBanner({ ok: true, text: 'Đã lưu tài khoản SMTP thành công.' })
      }
    } catch (err) {
      setBanner({ ok: false, text: err instanceof Error ? err.message : 'Lỗi lưu tài khoản.' })
    } finally {
      setSaving(false)
    }
  }

  const handleTest = async (): Promise<void> => {
    setTesting(true)
    setBanner(null)
    try {
      const res = await window.api.mailerTestAccount(buildPayload())
      setBanner({ ok: res.ok, text: res.message })
    } catch (err) {
      setBanner({ ok: false, text: err instanceof Error ? err.message : 'Lỗi kiểm tra kết nối.' })
    } finally {
      setTesting(false)
    }
  }

  const handleEdit = (acc: MailAccount): void => {
    const matchedPreset = presets.findIndex(
      (p) =>
        p.smtpHost === acc.smtpHost && p.smtpPort === acc.smtpPort && p.security === acc.security
    )
    setForm({
      id: acc.id,
      presetIndex: matchedPreset >= 0 ? matchedPreset : presets.length - 1,
      email: acc.email,
      displayName: acc.displayName,
      password: '',
      smtpHost: acc.smtpHost,
      smtpPort: String(acc.smtpPort),
      security: acc.security,
      maxPerRun: String(acc.maxPerRun),
      username: acc.username,
      enabled: acc.enabled
    })
    setBanner(null)
  }

  const handleToggle = async (acc: MailAccount): Promise<void> => {
    const res = await window.api.mailerToggleAccount({
      accountId: acc.id,
      enabled: !acc.enabled
    })
    if (res.ok) onAccountsChange(res.accounts)
  }

  const handleDelete = async (acc: MailAccount): Promise<void> => {
    const res = await window.api.mailerDeleteAccount(acc.id)
    if (res.ok) {
      onAccountsChange(res.accounts)
      if (form.id === acc.id) setForm(createInitialForm(presets))
    }
  }

  const activePreset = presets[form.presetIndex]

  return (
    <div className="mx-auto max-w-6xl space-y-4">
      {/* KPI Cards */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="flex items-center gap-3 rounded-xl border border-border bg-card p-3.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary/10 text-primary">
            <Users className="h-4 w-4" aria-hidden="true" />
          </div>
          <div>
            <p className="text-xs text-muted-foreground">Tổng tài khoản</p>
            <p className="font-heading text-lg font-semibold text-foreground tabular-nums">
              {kpi.total}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3 rounded-xl border border-border bg-card p-3.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-50 text-accent">
            <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
          </div>
          <div>
            <p className="text-xs text-muted-foreground">Đang bật gửi</p>
            <p className="font-heading text-lg font-semibold text-accent tabular-nums">
              {kpi.enabled}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3 rounded-xl border border-border bg-card p-3.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-amber-50 text-amber-700">
            <Zap className="h-4 w-4" aria-hidden="true" />
          </div>
          <div>
            <p className="text-xs text-muted-foreground">Sức chứa / đợt</p>
            <p className="font-heading text-lg font-semibold text-foreground tabular-nums">
              {kpi.capacity.toLocaleString('vi-VN')}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3 rounded-xl border border-border bg-card p-3.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary/10 text-primary">
            <Lock className="h-4 w-4" aria-hidden="true" />
          </div>
          <div>
            <p className="text-xs text-muted-foreground">Bảo mật mật khẩu</p>
            <p className="font-heading text-sm font-semibold text-foreground">OS Vault (DPAPI)</p>
          </div>
        </div>
      </div>

      {/* Form + Saved Accounts Split */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <form
          onSubmit={(e) => void handleSave(e)}
          className="space-y-3.5 rounded-xl border border-border bg-card p-5 lg:col-span-7"
        >
          <div className="flex items-center justify-between border-b border-border pb-2.5">
            <h2 className="font-heading text-base font-semibold text-foreground">
              {form.id ? 'Chỉnh sửa tài khoản SMTP' : 'Thêm tài khoản gửi mới'}
            </h2>
            <button
              type="button"
              onClick={() => {
                setForm(createInitialForm(presets))
                setBanner(null)
              }}
              className="inline-flex items-center gap-1 rounded-md border border-border bg-background px-2.5 py-1 text-xs font-medium text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              <RotateCcw className="h-3 w-3" aria-hidden="true" />
              <span>Làm mới</span>
            </button>
          </div>

          <div>
            <label htmlFor="acc-preset" className="mb-1 block text-xs font-medium text-foreground">
              Nhà cung cấp (cấu hình nhanh)
            </label>
            <select
              id="acc-preset"
              value={form.presetIndex}
              onChange={(e) => handlePresetChange(Number(e.target.value))}
              className="w-full rounded-lg border border-border bg-background px-3 py-2 text-xs text-foreground"
            >
              {presets.map((p, idx) => (
                <option key={p.name} value={idx}>
                  {p.name}
                </option>
              ))}
            </select>
            {activePreset?.note && (
              <p className="mt-1 text-[11px] text-muted-foreground">{activePreset.note}</p>
            )}
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="acc-email" className="mb-1 block text-xs font-medium text-foreground">
                Địa chỉ Email gửi *
              </label>
              <input
                id="acc-email"
                type="email"
                required
                value={form.email}
                onChange={(e) => setForm((p) => ({ ...p, email: e.target.value }))}
                placeholder="vd: hotro@domain.com"
                className="w-full rounded-lg border border-border bg-background px-3 py-2 text-xs text-foreground"
              />
            </div>

            <div>
              <label
                htmlFor="acc-display"
                className="mb-1 block text-xs font-medium text-foreground"
              >
                Tên hiển thị người gửi
              </label>
              <input
                id="acc-display"
                type="text"
                value={form.displayName}
                onChange={(e) => setForm((p) => ({ ...p, displayName: e.target.value }))}
                placeholder="vd: Bộ phận Hỗ trợ Hợp đồng"
                className="w-full rounded-lg border border-border bg-background px-3 py-2 text-xs text-foreground"
              />
            </div>
          </div>

          <div>
            <label htmlFor="acc-pw" className="mb-1 block text-xs font-medium text-foreground">
              App Password (Mật khẩu ứng dụng) {form.id ? '(để trống nếu giữ nguyên)' : '*'}
            </label>
            <div className="relative">
              <input
                id="acc-pw"
                type={showPassword ? 'text' : 'password'}
                value={form.password}
                onChange={(e) => setForm((p) => ({ ...p, password: e.target.value }))}
                placeholder="16 ký tự từ Google / Microsoft Account"
                className="w-full rounded-lg border border-border bg-background py-2 pl-3 pr-9 text-xs text-foreground tabular-nums"
              />
              <button
                type="button"
                aria-label={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                onClick={() => setShowPassword((v) => !v)}
                className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                {showPassword ? (
                  <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
                ) : (
                  <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                )}
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label htmlFor="acc-host" className="mb-1 block text-xs font-medium text-foreground">
                Máy chủ SMTP *
              </label>
              <input
                id="acc-host"
                type="text"
                required
                value={form.smtpHost}
                onChange={(e) => setForm((p) => ({ ...p, smtpHost: e.target.value }))}
                placeholder="smtp.gmail.com"
                className="w-full rounded-lg border border-border bg-background px-3 py-2 text-xs text-foreground"
              />
            </div>

            <div>
              <label htmlFor="acc-port" className="mb-1 block text-xs font-medium text-foreground">
                Cổng (Port) *
              </label>
              <input
                id="acc-port"
                type="number"
                required
                value={form.smtpPort}
                onChange={(e) => setForm((p) => ({ ...p, smtpPort: e.target.value }))}
                className="w-full rounded-lg border border-border bg-background px-3 py-2 text-xs text-foreground tabular-nums"
              />
            </div>

            <div>
              <label htmlFor="acc-max" className="mb-1 block text-xs font-medium text-foreground">
                Giới hạn mail / đợt
              </label>
              <input
                id="acc-max"
                type="number"
                min="1"
                value={form.maxPerRun}
                onChange={(e) => setForm((p) => ({ ...p, maxPerRun: e.target.value }))}
                className="w-full rounded-lg border border-border bg-background px-3 py-2 text-xs text-foreground tabular-nums"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <span className="mb-1 block text-xs font-medium text-foreground">
                Bảo mật kết nối
              </span>
              <div className="inline-flex rounded-lg border border-border bg-background p-0.5">
                {(['SSL', 'STARTTLS', 'NONE'] as const).map((sec) => (
                  <button
                    key={sec}
                    type="button"
                    onClick={() => setForm((p) => ({ ...p, security: sec }))}
                    className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                      form.security === sec
                        ? 'bg-primary text-primary-foreground'
                        : 'text-foreground hover:bg-muted'
                    }`}
                  >
                    {sec}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label htmlFor="acc-user" className="mb-1 block text-xs font-medium text-foreground">
                Username đăng nhập (trống = dùng Email)
              </label>
              <input
                id="acc-user"
                type="text"
                value={form.username}
                onChange={(e) => setForm((p) => ({ ...p, username: e.target.value }))}
                placeholder="Tùy chọn cho SMTP riêng"
                className="w-full rounded-lg border border-border bg-background px-3 py-2 text-xs text-foreground"
              />
            </div>
          </div>

          <label className="flex items-center gap-2 text-xs text-foreground">
            <input
              type="checkbox"
              checked={form.enabled}
              onChange={(e) => setForm((p) => ({ ...p, enabled: e.target.checked }))}
              className="h-4 w-4 rounded border-border text-primary"
            />
            <span>Bật tài khoản này trong vòng xoay gửi hàng loạt</span>
          </label>

          {banner && (
            <div
              role="alert"
              className={`rounded-lg border p-3 text-xs ${
                banner.ok
                  ? 'border-emerald-200 bg-emerald-50 text-accent'
                  : 'border-red-200 bg-red-50 text-destructive'
              }`}
            >
              {banner.text}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="submit"
              disabled={saving || testing}
              className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-xs font-medium text-primary-foreground hover:bg-primary-hover disabled:opacity-50"
            >
              <Save className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{saving ? 'Đang lưu...' : 'Lưu tài khoản'}</span>
            </button>

            <button
              type="button"
              disabled={testing || saving}
              onClick={() => void handleTest()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-background px-4 py-2 text-xs font-medium text-foreground hover:bg-muted disabled:opacity-50"
            >
              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{testing ? 'Đang kiểm tra...' : 'Test kết nối SMTP'}</span>
            </button>
          </div>
        </form>

        {/* Saved Accounts List */}
        <section className="flex flex-col rounded-xl border border-border bg-card p-5 lg:col-span-5">
          <div className="mb-3 flex items-center justify-between border-b border-border pb-2.5">
            <h2 className="font-heading text-base font-semibold text-foreground">
              Danh sách tài khoản đã lưu
            </h2>
            <span className="rounded-full bg-muted px-2.5 py-0.5 text-xs font-medium text-foreground tabular-nums">
              {accounts.length} tài khoản
            </span>
          </div>

          {accounts.length === 0 ? (
            <div className="flex flex-1 items-center justify-center py-12 text-center text-xs text-muted-foreground">
              Chưa có tài khoản SMTP nào. Hãy thêm ít nhất 1 tài khoản ở khung bên trái.
            </div>
          ) : (
            <ul className="space-y-2.5 overflow-y-auto">
              {accounts.map((acc) => (
                <li
                  key={acc.id}
                  className="rounded-lg border border-border bg-background/60 p-3 text-xs"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-semibold text-foreground">{acc.email}</p>
                      <p className="mt-0.5 truncate text-[11px] text-muted-foreground">
                        {acc.displayName ? `${acc.displayName} • ` : ''}
                        {acc.smtpHost}:{acc.smtpPort} ({acc.security}) • Tối đa {acc.maxPerRun}/đợt
                      </p>
                    </div>
                    <span
                      className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium ${
                        acc.enabled
                          ? 'bg-emerald-50 text-accent ring-1 ring-inset ring-emerald-200'
                          : 'bg-slate-100 text-slate-600 ring-1 ring-inset ring-slate-300'
                      }`}
                    >
                      {acc.enabled ? 'Đang bật' : 'Đang tắt'}
                    </span>
                  </div>

                  <div className="mt-2.5 flex items-center justify-end gap-1.5">
                    <button
                      type="button"
                      onClick={() => void handleToggle(acc)}
                      className="rounded border border-border bg-card px-2.5 py-1 text-[11px] font-medium text-foreground hover:bg-muted"
                    >
                      {acc.enabled ? 'Tắt' : 'Bật'}
                    </button>
                    <button
                      type="button"
                      aria-label={`Sửa tài khoản ${acc.email}`}
                      onClick={() => handleEdit(acc)}
                      className="inline-flex items-center gap-1 rounded border border-border bg-card px-2.5 py-1 text-[11px] font-medium text-foreground hover:bg-muted"
                    >
                      <Edit2 className="h-3 w-3" aria-hidden="true" />
                      <span>Sửa</span>
                    </button>
                    <button
                      type="button"
                      aria-label={`Xóa tài khoản ${acc.email}`}
                      onClick={() => void handleDelete(acc)}
                      className="inline-flex items-center gap-1 rounded border border-red-200 bg-red-50 px-2.5 py-1 text-[11px] font-medium text-destructive hover:bg-red-100"
                    >
                      <Trash2 className="h-3 w-3" aria-hidden="true" />
                      <span>Xóa</span>
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  )
}
