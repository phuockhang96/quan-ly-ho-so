import fs from 'node:fs'
import path from 'node:path'
import extractZip from 'extract-zip'
import { app, session, WebContentsView, type BrowserWindow, type Session } from 'electron'
import type {
  EmbeddedWorkspaceId,
  EmbeddedWorkspaceState,
  LookupSubjectInput,
  OpenZaloWorkspaceResult,
  ZaloExtensionTool,
  ZaloWorkspaceBounds
} from '@shared/types'

import {
  WORKSPACE_CONFIGS,
  assertEmbeddedWorkspaceId,
  assertZaloExtensionTool,
  isAllowedWorkspaceUrl,
  normalizeWorkspaceBounds,
  normalizeWorkspaceTargetUrl,
  shouldOpenAsPopup
} from './workspacePolicy'

const ZCHAT_EXTENSION_VERSION = '17.7.66'
const ZCHAT_EXTENSION_ARCHIVE = `zchat-extension-${ZCHAT_EXTENSION_VERSION}.zip`

interface WorkspaceEntry {
  view: WebContentsView
  target: string
  error?: string
}

export class EmbeddedWorkspaceManager {
  private extension: Electron.Extension | null = null
  private extensionLoading: Promise<Electron.Extension> | null = null
  private entries = new Map<EmbeddedWorkspaceId, WorkspaceEntry>()
  private parentWindow: BrowserWindow | null = null
  private activeWorkspaceId: EmbeddedWorkspaceId | null = null

  public async show(
    workspaceId: EmbeddedWorkspaceId,
    parent: BrowserWindow,
    bounds: ZaloWorkspaceBounds
  ): Promise<void> {
    const validId = assertEmbeddedWorkspaceId(workspaceId)
    const normalizedBounds = normalizeWorkspaceBounds(bounds)
    this.activeWorkspaceId = validId
    if (this.parentWindow !== parent) {
      this.disposeViews()
      this.parentWindow = parent
    }
    if (parent.isDestroyed()) throw new Error('Cửa sổ chính đã đóng.')
    for (const [otherId, otherEntry] of this.entries) {
      if (otherId !== validId) otherEntry.view.setVisible(false)
    }

    if (validId === 'zalo') await this.ensureExtensionLoaded()
    if (this.activeWorkspaceId !== validId || parent.isDestroyed()) return

    const { entry, created } = this.getOrCreateEntry(validId)
    for (const [otherId, otherEntry] of this.entries) {
      if (otherId !== validId) otherEntry.view.setVisible(false)
    }
    entry.view.setBounds(normalizedBounds)
    entry.view.setVisible(true)
    if (created) void this.loadTarget(validId, entry, WORKSPACE_CONFIGS[validId].initialUrl)
  }

  public resize(workspaceId: EmbeddedWorkspaceId, bounds: ZaloWorkspaceBounds): void {
    const validId = assertEmbeddedWorkspaceId(workspaceId)
    const normalizedBounds = normalizeWorkspaceBounds(bounds)
    const entry = this.entries.get(validId)
    if (!entry || entry.view.webContents.isDestroyed()) return
    entry.view.setBounds(normalizedBounds)
  }

  public hide(workspaceId: EmbeddedWorkspaceId): void {
    const validId = assertEmbeddedWorkspaceId(workspaceId)
    if (this.activeWorkspaceId !== validId) return
    this.activeWorkspaceId = null
    this.entries.get(validId)?.view.setVisible(false)
  }

  public async navigate(workspaceId: EmbeddedWorkspaceId, target: string): Promise<void> {
    const validId = assertEmbeddedWorkspaceId(workspaceId)
    const targetUrl = normalizeWorkspaceTargetUrl(validId, target)
    if (validId === 'zalo') await this.ensureExtensionLoaded()
    const { entry } = this.getOrCreateEntry(validId)
    await this.loadTarget(validId, entry, targetUrl)
  }

  public async fillLookupForm(input: LookupSubjectInput): Promise<number> {
    const workspaceId: EmbeddedWorkspaceId =
      input.module === 'mst' ? 'masothue' : input.module
    const config = WORKSPACE_CONFIGS[workspaceId]
    const { entry } = this.getOrCreateEntry(workspaceId)
    const contents = entry.view.webContents
    if (contents.isDestroyed()) throw new Error('Trang tra cứu đã đóng.')
    if (contents.isLoadingMainFrame()) {
      await new Promise<void>((resolve, reject) => {
        const timeout = setTimeout(() => {
          contents.removeListener('did-stop-loading', onStop)
          reject(new Error('Trang tra cứu tải quá lâu.'))
        }, 30000)
        const onStop = (): void => {
          clearTimeout(timeout)
          resolve()
        }
        contents.once('did-stop-loading', onStop)
      })
    }
    if (!isAllowedWorkspaceUrl(workspaceId, contents.getURL())) {
      await this.loadTarget(workspaceId, entry, config.initialUrl)
    }

    const key = JSON.stringify(input.subjectKey.trim())
    const name = JSON.stringify(input.subjectName ?? '')
    const birthDate = JSON.stringify(input.birthDate ?? '')
    const fields = input.module === 'gdt'
      ? [["input[name='mst'], #mst", key]]
      : input.module === 'mst'
        ? [["#search", key]]
        : [["#txtHoTen", name], ["#txtNgaySinh", birthDate], ["#txtMaThe", key]]
    const fieldsJson = JSON.stringify(fields)
    const script = `(() => {
      const fields = ${fieldsJson};
      let filled = 0;
      for (const [selector, value] of fields) {
        const element = document.querySelector(selector);
        if (!element) continue;
        element.value = value;
        element.dispatchEvent(new Event('input', { bubbles: true }));
        element.dispatchEvent(new Event('change', { bubbles: true }));
        filled++;
      }
      return filled;
    })()`
    const filled = await contents.executeJavaScript(script, true) as number
    if (filled === 0) throw new Error('Không tìm thấy ô nhập trên trang. Hãy tải lại trang hoặc nhập thủ công.')
    return filled
  }

  public async openExtensionTool(tool: ZaloExtensionTool): Promise<OpenZaloWorkspaceResult> {
    const validTool = assertZaloExtensionTool(tool)
    const extension = await this.ensureExtensionLoaded()
    const pages: Record<ZaloExtensionTool, string> = {
      dashboard: 'page/popup.html',
      settings: 'page/options.html',
      analytics: 'page/analytics_dashboard.html'
    }
    const { entry } = this.getOrCreateEntry('zalo')
    await this.loadTarget('zalo', entry, `chrome-extension://${extension.id}/${pages[validTool]}`)
    return { opened: true, extensionVersion: ZCHAT_EXTENSION_VERSION }
  }

  public goBack(workspaceId: EmbeddedWorkspaceId): void {
    const validId = assertEmbeddedWorkspaceId(workspaceId)
    const contents = this.entries.get(validId)?.view.webContents
    if (contents && !contents.isDestroyed() && contents.canGoBack()) contents.goBack()
  }

  public goForward(workspaceId: EmbeddedWorkspaceId): void {
    const validId = assertEmbeddedWorkspaceId(workspaceId)
    const contents = this.entries.get(validId)?.view.webContents
    if (contents && !contents.isDestroyed() && contents.canGoForward()) contents.goForward()
  }

  public reload(workspaceId: EmbeddedWorkspaceId): void {
    const validId = assertEmbeddedWorkspaceId(workspaceId)
    const contents = this.entries.get(validId)?.view.webContents
    if (contents && !contents.isDestroyed()) contents.reload()
  }

  public dispose(): void {
    this.activeWorkspaceId = null
    this.disposeViews()
    this.parentWindow = null
  }

  private getOrCreateEntry(workspaceId: EmbeddedWorkspaceId): { entry: WorkspaceEntry; created: boolean } {
    const existing = this.entries.get(workspaceId)
    if (existing && !existing.view.webContents.isDestroyed()) return { entry: existing, created: false }
    if (existing) this.entries.delete(workspaceId)
    const parent = this.parentWindow
    if (!parent || parent.isDestroyed()) throw new Error('Mở tab website trước khi sử dụng.')

    const view = new WebContentsView({
      webPreferences: {
        session: this.getWorkspaceSession(workspaceId),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true
      }
    })
    parent.contentView.addChildView(view)
    const entry: WorkspaceEntry = { view, target: WORKSPACE_CONFIGS[workspaceId].initialUrl }
    this.entries.set(workspaceId, entry)

    const contents = view.webContents
    const publish = (): void => this.publishState(workspaceId, entry)
    const isUrlAllowed = (url: string, allowAuthHosts = true): boolean =>
      isAllowedWorkspaceUrl(workspaceId, url, {
        allowAuthHosts,
        loadedExtensionId: this.extension?.id ?? null
      })

    contents.on('did-start-loading', () => {
      entry.error = undefined
      publish()
    })
    contents.on('did-stop-loading', publish)
    contents.on('did-navigate', publish)
    contents.on('did-navigate-in-page', publish)
    contents.on('page-title-updated', publish)
    contents.on('did-fail-load', (_event, errorCode, errorDescription, validatedURL, isMainFrame) => {
      if (!isMainFrame || errorCode === -3) return
      entry.error = `${errorDescription} (${validatedURL})`
      publish()
    })
    contents.on('will-navigate', (event, url) => {
      if (!isUrlAllowed(url)) event.preventDefault()
    })
    contents.on('will-redirect', (event, url) => {
      if (!isUrlAllowed(url)) event.preventDefault()
    })
    contents.on('will-attach-webview', (event) => event.preventDefault())
    contents.setWindowOpenHandler(({ url, features }) => {
      if (shouldOpenAsPopup(workspaceId, url, features, this.extension?.id ?? null)) {
        return {
          action: 'allow',
          overrideBrowserWindowOptions: {
            parent: this.parentWindow && !this.parentWindow.isDestroyed() ? this.parentWindow : undefined,
            width: 520,
            height: 720,
            autoHideMenuBar: true,
            webPreferences: {
              session: this.getWorkspaceSession(workspaceId),
              contextIsolation: true,
              nodeIntegration: false,
              sandbox: true
            }
          }
        }
      }
      if (isUrlAllowed(url, false)) {
        queueMicrotask(() => {
          if (!contents.isDestroyed()) void this.loadTarget(workspaceId, entry, url)
        })
      }
      return { action: 'deny' }
    })
    contents.on('did-create-window', (popupWindow) => {
      const popupContents = popupWindow.webContents
      popupContents.on('will-navigate', (event, url) => {
        if (!isUrlAllowed(url)) event.preventDefault()
      })
      popupContents.on('will-redirect', (event, url) => {
        if (!isUrlAllowed(url)) event.preventDefault()
      })
      popupContents.on('will-attach-webview', (event) => event.preventDefault())
      popupContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    })
    return { entry, created: true }
  }

  private async loadTarget(
    workspaceId: EmbeddedWorkspaceId,
    entry: WorkspaceEntry,
    target: string
  ): Promise<void> {
    const contents = entry.view.webContents
    if (contents.isDestroyed()) return
    entry.target = target
    entry.error = undefined
    this.publishState(workspaceId, entry)
    try {
      await contents.loadURL(target)
    } catch (error) {
      if (contents.isDestroyed()) return
      entry.error = error instanceof Error ? error.message : 'Không mở được trang đã chọn.'
      this.publishState(workspaceId, entry)
    }
  }

  private publishState(workspaceId: EmbeddedWorkspaceId, entry: WorkspaceEntry): void {
    const parent = this.parentWindow
    const contents = entry.view.webContents
    if (!parent || parent.isDestroyed() || contents.isDestroyed()) return
    const state: EmbeddedWorkspaceState = {
      workspaceId,
      url: contents.getURL() || entry.target,
      title: contents.getTitle() || WORKSPACE_CONFIGS[workspaceId].title,
      loading: contents.isLoadingMainFrame(),
      canGoBack: contents.canGoBack(),
      canGoForward: contents.canGoForward(),
      ...(entry.error ? { error: entry.error } : {})
    }
    parent.webContents.send('workspace:state', state)
  }

  private disposeViews(): void {
    for (const entry of this.entries.values()) {
      const parent = this.parentWindow
      if (parent && !parent.isDestroyed()) parent.contentView.removeChildView(entry.view)
      if (!entry.view.webContents.isDestroyed()) entry.view.webContents.close()
    }
    this.entries.clear()
  }

  private getWorkspaceSession(workspaceId: EmbeddedWorkspaceId): Session {
    return session.fromPartition(WORKSPACE_CONFIGS[workspaceId].partition)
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
    const workspaceSession = this.getWorkspaceSession('zalo')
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

      if (!fs.existsSync(manifestPath)) throw new Error('Gói ZChat CRM thiếu manifest.json.')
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
}
