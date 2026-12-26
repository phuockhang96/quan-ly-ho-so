import type {
  EmbeddedWorkspaceId,
  ZaloExtensionTool,
  ZaloWorkspaceBounds
} from '@shared/types'

export interface WorkspaceConfig {
  readonly initialUrl: string
  readonly partition: string
  readonly title: string
  readonly allowedHosts: readonly string[]
  readonly authHosts: readonly string[]
  readonly allowExtensionProtocol: boolean
}

export const WORKSPACE_CONFIGS: Readonly<Record<EmbeddedWorkspaceId, WorkspaceConfig>> = {
  zalo: {
    initialUrl: 'https://chat.zalo.me',
    partition: 'persist:zchat-crm',
    title: 'Zalo CRM',
    allowedHosts: ['zalo.me', 'zaloapp.com', 'zdn.vn'],
    authHosts: ['accounts.google.com', 'accounts.youtube.com'],
    allowExtensionProtocol: true
  },
  facebook: {
    initialUrl: 'https://www.facebook.com',
    partition: 'persist:facebook-workspace',
    title: 'Facebook',
    allowedHosts: ['facebook.com', 'fb.com', 'messenger.com', 'meta.com'],
    authHosts: [],
    allowExtensionProtocol: false
  },
  masothue: {
    initialUrl: 'https://masothue.com',
    partition: 'persist:masothue-workspace',
    title: 'Mã số thuế',
    allowedHosts: ['masothue.com'],
    authHosts: [],
    allowExtensionProtocol: false
  },
  mstLookup: {
    initialUrl: 'https://masothue.com',
    partition: 'persist:masothue-workspace',
    title: 'Hàng đợi Mã số thuế',
    allowedHosts: ['masothue.com'],
    authHosts: [],
    allowExtensionProtocol: false
  },
  gdt: {
    initialUrl: 'https://tracuunnt.gdt.gov.vn/tcnnt/mstcn.jsp',
    partition: 'persist:gdt-workspace',
    title: 'Tra cứu GDT',
    allowedHosts: ['gdt.gov.vn'],
    authHosts: [],
    allowExtensionProtocol: false
  },
  bhyt: {
    initialUrl: 'https://baohiemxahoi.gov.vn/tracuu/Pages/tra-cuu-thoi-han-su-dung-the-bhyt.aspx',
    partition: 'persist:bhyt-workspace',
    title: 'Tra cứu BHYT',
    allowedHosts: ['baohiemxahoi.gov.vn'],
    authHosts: [],
    allowExtensionProtocol: false
  }
}

const VALID_EXTENSION_TOOLS: ReadonlySet<string> = new Set<ZaloExtensionTool>([
  'dashboard',
  'settings',
  'analytics'
])

export function isEmbeddedWorkspaceId(value: unknown): value is EmbeddedWorkspaceId {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(WORKSPACE_CONFIGS, value)
}

export function assertEmbeddedWorkspaceId(value: unknown): EmbeddedWorkspaceId {
  if (!isEmbeddedWorkspaceId(value)) {
    throw new Error('Workspace không hợp lệ.')
  }
  return value
}

export function isZaloExtensionTool(value: unknown): value is ZaloExtensionTool {
  return typeof value === 'string' && VALID_EXTENSION_TOOLS.has(value)
}

export function assertZaloExtensionTool(value: unknown): ZaloExtensionTool {
  if (!isZaloExtensionTool(value)) {
    throw new Error('Không tìm thấy công cụ ZChat CRM đã chọn.')
  }
  return value
}

export function normalizeWorkspaceBounds(bounds: unknown): ZaloWorkspaceBounds {
  if (!bounds || typeof bounds !== 'object') {
    throw new Error('Kích thước vùng hiển thị workspace không hợp lệ.')
  }
  const candidate = bounds as Partial<ZaloWorkspaceBounds>
  const { x, y, width, height } = candidate
  if (
    typeof x !== 'number' ||
    typeof y !== 'number' ||
    typeof width !== 'number' ||
    typeof height !== 'number' ||
    !Number.isFinite(x) ||
    !Number.isFinite(y) ||
    !Number.isFinite(width) ||
    !Number.isFinite(height)
  ) {
    throw new Error('Kích thước vùng hiển thị workspace không hợp lệ.')
  }
  return {
    x: Math.max(0, Math.round(x)),
    y: Math.max(0, Math.round(y)),
    width: Math.max(0, Math.round(width)),
    height: Math.max(0, Math.round(height))
  }
}

export function matchesAllowedHost(hostname: string, allowedHosts: readonly string[]): boolean {
  const normalized = hostname.toLowerCase()
  return allowedHosts.some((allowed) => {
    const target = allowed.toLowerCase()
    return normalized === target || normalized.endsWith(`.${target}`)
  })
}

export interface WorkspaceUrlPolicyOptions {
  allowAuthHosts?: boolean
  loadedExtensionId?: string | null
}

export function isAllowedWorkspaceUrl(
  workspaceId: EmbeddedWorkspaceId,
  target: string,
  options?: WorkspaceUrlPolicyOptions
): boolean {
  const config = WORKSPACE_CONFIGS[workspaceId]
  try {
    const url = new URL(target)
    if (url.protocol === 'chrome-extension:') {
      if (!config.allowExtensionProtocol) return false
      if (options?.loadedExtensionId) {
        return url.hostname === options.loadedExtensionId
      }
      return true
    }
    if (url.protocol !== 'https:' || url.username || url.password) {
      return false
    }
    if (matchesAllowedHost(url.hostname, config.allowedHosts)) {
      return true
    }
    if (options?.allowAuthHosts && matchesAllowedHost(url.hostname, config.authHosts)) {
      return true
    }
    return false
  } catch {
    return false
  }
}

export function normalizeWorkspaceTargetUrl(
  workspaceId: EmbeddedWorkspaceId,
  target: string
): string {
  const config = WORKSPACE_CONFIGS[workspaceId]
  const trimmed = typeof target === 'string' ? target.trim() : ''
  if (!trimmed) {
    throw new Error('Địa chỉ workspace phải là một website HTTPS hợp lệ.')
  }
  const candidate = /^[a-zA-Z][a-zA-Z\d+.-]*:\/\//.test(trimmed) ? trimmed : `https://${trimmed}`
  let parsed: URL
  try {
    parsed = new URL(candidate)
  } catch {
    throw new Error('Địa chỉ workspace phải là một website HTTPS hợp lệ.')
  }
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password) {
    throw new Error('Địa chỉ workspace phải là một website HTTPS hợp lệ.')
  }
  if (!isAllowedWorkspaceUrl(workspaceId, parsed.toString())) {
    throw new Error(`Tab ${config.title} chỉ hỗ trợ các trang thuộc ${config.title}.`)
  }
  return parsed.toString()
}

export function shouldOpenAsPopup(
  workspaceId: EmbeddedWorkspaceId,
  target: string,
  features = '',
  loadedExtensionId?: string | null
): boolean {
  if (!isAllowedWorkspaceUrl(workspaceId, target, { allowAuthHosts: true, loadedExtensionId })) {
    return false
  }
  if (/\b(popup|width|height)\b/i.test(features)) {
    return true
  }
  try {
    const url = new URL(target)
    const host = url.hostname.toLowerCase()
    const pathname = url.pathname.toLowerCase()
    if (
      host === 'id.zalo.me' ||
      matchesAllowedHost(host, ['accounts.google.com', 'accounts.youtube.com'])
    ) {
      return true
    }
    return (
      pathname.includes('/dialog/oauth') ||
      pathname.includes('/oauth') ||
      pathname.startsWith('/login')
    )
  } catch {
    return false
  }
}
