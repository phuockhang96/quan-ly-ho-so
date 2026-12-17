import fs from 'node:fs'
import path from 'node:path'
import extractZip from 'extract-zip'
import { app, session, WebContentsView, type BrowserWindow, type Session } from 'electron'
import type {
  OpenZaloWorkspaceResult,
  ZaloExtensionTool,
  ZaloWorkspaceBounds,
  ZaloWorkspaceState
} from '@shared/types'

const ZCHAT_EXTENSION_VERSION = '17.7.66'
const ZCHAT_EXTENSION_ARCHIVE = `zchat-extension-${ZCHAT_EXTENSION_VERSION}.zip`
const ZALO_HOME_URL = 'https://chat.zalo.me'

export class ZaloWorkspace {
  private extension: Electron.Extension | null = null
  private extensionLoading: Promise<Electron.Extension> | null = null
  private view: WebContentsView | null = null
  private parentWindow: BrowserWindow | null = null
  private workspaceTarget = ZALO_HOME_URL
  private currentError: string | undefined
  private visibilityRequest = 0

  public async show(
    parent: BrowserWindow,
    bounds: ZaloWorkspaceBounds
  ): Promise<OpenZaloWorkspaceResult> {
    const request = ++this.visibilityRequest
    await this.ensureExtensionLoaded()
    if (request !== this.visibilityRequest) {
      return { opened: true, extensionVersion: ZCHAT_EXTENSION_VERSION }
    }
    if (parent.isDestroyed()) throw new Error('Cửa sổ chính đã đóng.')

    if (!this.view || this.view.webContents.isDestroyed() || this.parentWindow !== parent) {
      this.disposeView()
      this.parentWindow = parent
      this.view = this.createWorkspaceView(parent)
      this.view.setBounds(this.normalizeBounds(bounds))
      this.view.setVisible(true)
      void this.loadTarget(ZALO_HOME_URL)
    } else {
      this.view.setBounds(this.normalizeBounds(bounds))
      this.view.setVisible(true)
    }

    return { opened: true, extensionVersion: ZCHAT_EXTENSION_VERSION }
  }

  public resize(bounds: ZaloWorkspaceBounds): void {
    if (!this.view || this.view.webContents.isDestroyed()) return
    this.view.setBounds(this.normalizeBounds(bounds))
  }

  public hide(): void {
    this.visibilityRequest += 1
    this.view?.setVisible(false)
  }

  public async navigate(target: string): Promise<void> {
    const targetUrl = this.normalizeTargetUrl(target)
    await this.ensureView()
    await this.loadTarget(targetUrl)
  }

  public async openExtensionTool(tool: ZaloExtensionTool): Promise<OpenZaloWorkspaceResult> {
    const extension = await this.ensureExtensionLoaded()
    const pages: Record<ZaloExtensionTool, string> = {
      dashboard: 'page/popup.html',
      settings: 'page/options.html',
      analytics: 'page/analytics_dashboard.html'
    }
    const page = pages[tool]
    if (!page) throw new Error('Không tìm thấy công cụ ZChat CRM đã chọn.')
    await this.ensureView()
    await this.loadTarget(`chrome-extension://${extension.id}/${page}`)
    return { opened: true, extensionVersion: ZCHAT_EXTENSION_VERSION }
  }

  public goBack(): void {
    if (this.view?.webContents.canGoBack()) this.view.webContents.goBack()
  }

  public goForward(): void {
    if (this.view?.webContents.canGoForward()) this.view.webContents.goForward()
  }

  public reload(): void {
    if (this.view && !this.view.webContents.isDestroyed()) this.view.webContents.reload()
  }

  public dispose(): void {
    this.visibilityRequest += 1
    this.disposeView()
    this.parentWindow = null
  }

  private createWorkspaceView(parent: BrowserWindow): WebContentsView {
    const view = new WebContentsView({
      webPreferences: {
        session: this.getWorkspaceSession(),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true
      }
    })
    parent.contentView.addChildView(view)

    const contents = view.webContents
    const publish = (): void => this.publishState()
    contents.on('did-start-loading', () => {
      this.currentError = undefined
      publish()
    })
    contents.on('did-stop-loading', publish)
    contents.on('did-navigate', publish)
    contents.on('did-navigate-in-page', publish)
    contents.on('page-title-updated', publish)
    contents.on('did-fail-load', (_event, errorCode, errorDescription, validatedURL, isMainFrame) => {
      if (!isMainFrame || errorCode === -3) return
      this.currentError = `${errorDescription} (${validatedURL})`
      publish()
    })
    contents.on('will-navigate', (event, url) => {
      if (!this.isAllowedWorkspaceUrl(url)) event.preventDefault()
    })
    contents.on('will-redirect', (event, url) => {
      if (!this.isAllowedWorkspaceUrl(url)) event.preventDefault()
    })
    contents.on('will-attach-webview', (event) => event.preventDefault())
    contents.setWindowOpenHandler(({ url }) => {
      if (this.isAllowedWorkspaceUrl(url)) {
        queueMicrotask(() => {
          if (!contents.isDestroyed()) void this.loadTarget(url)
        })
      }
      return { action: 'deny' }
    })
    return view
  }

  private async ensureView(): Promise<WebContentsView> {
    await this.ensureExtensionLoaded()
    if (!this.view || this.view.webContents.isDestroyed()) {
      const parent = this.parentWindow
      if (!parent || parent.isDestroyed()) throw new Error('Mở tab Zalo CRM trước khi chọn công cụ.')
      this.view = this.createWorkspaceView(parent)
    }
    this.view.setVisible(true)
    return this.view
  }

  private async loadTarget(target: string): Promise<void> {
    const view = this.view
    if (!view || view.webContents.isDestroyed()) return
    this.workspaceTarget = target
    this.currentError = undefined
    this.publishState()
    try {
      await view.webContents.loadURL(target)
    } catch (error) {
      if (view.webContents.isDestroyed()) return
      this.currentError = error instanceof Error ? error.message : 'Không mở được trang đã chọn.'
      this.publishState()
    }
  }

  private publishState(): void {
    const parent = this.parentWindow
    const contents = this.view?.webContents
    if (!parent || parent.isDestroyed() || !contents || contents.isDestroyed()) return
    const state: ZaloWorkspaceState = {
      url: contents.getURL() || this.workspaceTarget,
      title: contents.getTitle() || 'Zalo CRM',
      loading: contents.isLoadingMainFrame(),
      canGoBack: contents.canGoBack(),
      canGoForward: contents.canGoForward(),
      ...(this.currentError ? { error: this.currentError } : {})
    }
    parent.webContents.send('zalo:workspaceState', state)
  }

  private normalizeBounds(bounds: ZaloWorkspaceBounds): ZaloWorkspaceBounds {
    return {
      x: Math.max(0, Math.round(bounds.x)),
      y: Math.max(0, Math.round(bounds.y)),
      width: Math.max(0, Math.round(bounds.width)),
      height: Math.max(0, Math.round(bounds.height))
    }
  }

  private disposeView(): void {
    const view = this.view
    const parent = this.parentWindow
    this.view = null
    if (!view) return
    if (parent && !parent.isDestroyed()) parent.contentView.removeChildView(view)
    if (!view.webContents.isDestroyed()) view.webContents.close()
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
