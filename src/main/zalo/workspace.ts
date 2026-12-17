import fs from 'node:fs'
import path from 'node:path'
import extractZip from 'extract-zip'
import { app, BrowserWindow, session, type Session } from 'electron'
import type { OpenZaloWorkspaceResult, ZaloExtensionTool } from '@shared/types'

const ZCHAT_EXTENSION_VERSION = '17.7.66'
const ZCHAT_EXTENSION_ARCHIVE = `zchat-extension-${ZCHAT_EXTENSION_VERSION}.zip`
const ZALO_HOME_URL = 'https://chat.zalo.me'

export class ZaloWorkspace {
  private extension: Electron.Extension | null = null
  private extensionLoading: Promise<Electron.Extension> | null = null
  private workspaceWindow: BrowserWindow | null = null
  private workspaceTarget = ZALO_HOME_URL
  private toolWindow: BrowserWindow | null = null
  private toolTarget: string | null = null

  public async open(target = ZALO_HOME_URL): Promise<OpenZaloWorkspaceResult> {
    const targetUrl = this.normalizeTargetUrl(target)
    await this.ensureExtensionLoaded()
    if (this.workspaceWindow && !this.workspaceWindow.isDestroyed()) {
      if (this.workspaceTarget !== targetUrl) {
        await this.workspaceWindow.loadURL(targetUrl)
        this.workspaceTarget = targetUrl
      }
      this.workspaceWindow.show()
      this.workspaceWindow.focus()
      return { opened: true, extensionVersion: ZCHAT_EXTENSION_VERSION }
    }

    const window = this.createWorkspaceWindow(1440, 920, 'Zalo CRM — Quản Lý Hồ Sơ')
    window.on('closed', () => {
      if (this.workspaceWindow === window) this.workspaceWindow = null
    })

    this.workspaceWindow = window
    try {
      await window.loadURL(targetUrl)
      this.workspaceTarget = targetUrl
    } catch (error) {
      if (!window.isDestroyed()) window.close()
      throw error
    }

    return { opened: true, extensionVersion: ZCHAT_EXTENSION_VERSION }
  }

  public async openExtensionTool(tool: ZaloExtensionTool): Promise<OpenZaloWorkspaceResult> {
    const extension = await this.ensureExtensionLoaded()
    const pages: Record<ZaloExtensionTool, { page: string; title: string; width: number; height: number }> = {
      dashboard: {
        page: 'page/popup.html',
        title: 'Bảng công cụ ZChat CRM',
        width: 560,
        height: 780
      },
      settings: {
        page: 'page/options.html',
        title: 'Cài đặt ZChat CRM',
        width: 1440,
        height: 920
      },
      analytics: {
        page: 'page/analytics_dashboard.html',
        title: 'Thống kê ZChat CRM',
        width: 1280,
        height: 860
      }
    }
    const selected = pages[tool]
    if (!selected) throw new Error('Không tìm thấy công cụ ZChat CRM đã chọn.')
    const targetUrl = `chrome-extension://${extension.id}/${selected.page}`

    if (this.toolWindow && !this.toolWindow.isDestroyed()) {
      if (this.toolTarget !== targetUrl) {
        await this.toolWindow.loadURL(targetUrl)
        this.toolTarget = targetUrl
      }
      this.toolWindow.show()
      this.toolWindow.focus()
      return { opened: true, extensionVersion: ZCHAT_EXTENSION_VERSION }
    }

    const window = this.createWorkspaceWindow(
      selected.width,
      selected.height,
      selected.title
    )
    window.on('closed', () => {
      if (this.toolWindow === window) {
        this.toolWindow = null
        this.toolTarget = null
      }
    })
    this.toolWindow = window
    this.toolTarget = targetUrl
    try {
      await window.loadURL(targetUrl)
    } catch (error) {
      if (!window.isDestroyed()) window.close()
      throw error
    }

    return { opened: true, extensionVersion: ZCHAT_EXTENSION_VERSION }
  }

  private createWorkspaceWindow(width: number, height: number, title: string): BrowserWindow {
    const window = new BrowserWindow({
      width,
      height,
      minWidth: 480,
      minHeight: 560,
      title,
      backgroundColor: '#f5f3ff',
      webPreferences: {
        session: this.getWorkspaceSession(),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true
      }
    })

    window.webContents.setWindowOpenHandler(({ url }) => {
      if (this.isAllowedWorkspaceUrl(url) || url === 'about:blank') {
        return { action: 'allow' }
      }
      return { action: 'deny' }
    })
    window.webContents.on('will-navigate', (event, url) => {
      if (!this.isAllowedWorkspaceUrl(url) && url !== 'about:blank') {
        event.preventDefault()
      }
    })
    window.webContents.on('will-redirect', (event, url) => {
      if (!this.isAllowedWorkspaceUrl(url) && url !== 'about:blank') {
        event.preventDefault()
      }
    })
    window.webContents.on('will-attach-webview', (event) => event.preventDefault())
    return window
  }

  private getWorkspaceSession(): Session {
    return session.fromPartition('persist:zchat-crm')
  }

  private async ensureExtensionLoaded(): Promise<Electron.Extension> {
    if (this.extension) return this.extension
    if (!this.extensionLoading) {
      this.extensionLoading = this.loadExtension().finally(() => {
        this.extensionLoading = null
      })
    }
    this.extension = await this.extensionLoading
    return this.extension
  }

  private async loadExtension(): Promise<Electron.Extension> {
    const workspaceSession = this.getWorkspaceSession()
    const extensionDir = await this.prepareExtensionDirectory()
    const extension = await workspaceSession.loadExtension(extensionDir)
    if (extension.version !== ZCHAT_EXTENSION_VERSION) {
      workspaceSession.removeExtension(extension.id)
      throw new Error(
        `Phiên bản extension không khớp (cần ${ZCHAT_EXTENSION_VERSION}, đang có ${extension.version}).`
      )
    }
    return extension
  }

  private async prepareExtensionDirectory(): Promise<string> {
    const archivePath = app.isPackaged
      ? path.join(process.resourcesPath, ZCHAT_EXTENSION_ARCHIVE)
      : path.resolve(__dirname, '../../resources', ZCHAT_EXTENSION_ARCHIVE)
    if (!fs.existsSync(archivePath)) {
      throw new Error('Không tìm thấy gói ZChat CRM trong bản cài đặt.')
    }

    const extensionCache = path.join(app.getPath('userData'), 'extensions')
    const extensionDir = path.join(extensionCache, `zchat-crm-${ZCHAT_EXTENSION_VERSION}`)
    const readyMarker = path.join(extensionCache, `zchat-crm-${ZCHAT_EXTENSION_VERSION}.ready`)
    await fs.promises.mkdir(extensionCache, { recursive: true })

    const manifestPath = path.join(extensionDir, 'manifest.json')
    let isReady = false
    if (fs.existsSync(readyMarker) && fs.existsSync(manifestPath)) {
      try {
        const cachedManifest = JSON.parse(await fs.promises.readFile(manifestPath, 'utf8')) as {
          version?: string
        }
        isReady = cachedManifest.version === ZCHAT_EXTENSION_VERSION
      } catch {
        isReady = false
      }
    }

    if (!isReady) {
      await fs.promises.rm(extensionDir, { recursive: true, force: true })
      await fs.promises.mkdir(extensionDir, { recursive: true })
      await extractZip(archivePath, { dir: extensionDir })

      if (!fs.existsSync(manifestPath)) {
        throw new Error('Gói ZChat CRM thiếu manifest.json.')
      }
      const manifest = JSON.parse(await fs.promises.readFile(manifestPath, 'utf8')) as {
        version?: string
      }
      if (manifest.version !== ZCHAT_EXTENSION_VERSION) {
        throw new Error('Phiên bản trong gói ZChat CRM không hợp lệ.')
      }
      await fs.promises.writeFile(readyMarker, ZCHAT_EXTENSION_VERSION, 'utf8')
    }

    return extensionDir
  }

  private isAllowedWorkspaceUrl(target: string): boolean {
    try {
      const url = new URL(target)
      return url.protocol === 'https:' || url.protocol === 'chrome-extension:'
    } catch {
      return false
    }
  }

  private normalizeTargetUrl(target: string): string {
    const trimmed = target.trim()
    const candidate = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`
    try {
      const url = new URL(candidate)
      if (url.protocol !== 'https:' || url.username || url.password) {
        throw new Error()
      }
      return url.toString()
    } catch {
      throw new Error('Địa chỉ workspace phải là một website HTTPS hợp lệ.')
    }
  }
}
