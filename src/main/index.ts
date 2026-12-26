import path from 'node:path'
import { app, BrowserWindow, ipcMain } from 'electron'
import { AppDatabase } from './db/database'
import { registerIpcHandlers } from './ipc/handlers'
import type { MailerCoordinator } from './mailer/mailerService'
import type { MstQueueRunner } from './lookups/mstQueue'
import type { EmbeddedWorkspaceId, LookupDraft, LookupModule, LookupSubjectInput } from '@shared/types'
import { EmbeddedWorkspaceManager } from './workspaceManager'

let mainWindow: BrowserWindow | null = null
let appDb: AppDatabase | null = null
let mailerCoordinator: MailerCoordinator | null = null
let lookupQueues: Record<LookupModule, MstQueueRunner<LookupDraft>> | null = null
const workspaceManager = new EmbeddedWorkspaceManager()

ipcMain.handle('workspace:show', (_event, workspaceId: EmbeddedWorkspaceId, bounds) => {
  if (!mainWindow || mainWindow.isDestroyed()) throw new Error('Cửa sổ chính đã đóng.')
  return workspaceManager.show(workspaceId, mainWindow, bounds)
})
ipcMain.handle('workspace:resize', (_event, workspaceId: EmbeddedWorkspaceId, bounds) =>
  workspaceManager.resize(workspaceId, bounds)
)
ipcMain.handle('workspace:hide', (_event, workspaceId: EmbeddedWorkspaceId) =>
  workspaceManager.hide(workspaceId)
)
ipcMain.handle('workspace:setVisible', (_event, workspaceId: EmbeddedWorkspaceId, visible: boolean) =>
  workspaceManager.setWorkspaceVisible(workspaceId, visible)
)
ipcMain.handle('workspace:navigate', (_event, workspaceId: EmbeddedWorkspaceId, url: string) =>
  workspaceManager.navigate(workspaceId, url)
)
ipcMain.handle('workspace:goBack', (_event, workspaceId: EmbeddedWorkspaceId) =>
  workspaceManager.goBack(workspaceId)
)
ipcMain.handle('workspace:goForward', (_event, workspaceId: EmbeddedWorkspaceId) =>
  workspaceManager.goForward(workspaceId)
)
ipcMain.handle('workspace:reload', (_event, workspaceId: EmbeddedWorkspaceId) =>
  workspaceManager.reload(workspaceId)
)
ipcMain.handle('zalo:openExtensionTool', (_event, tool: 'dashboard' | 'settings' | 'analytics') =>
  workspaceManager.openExtensionTool(tool)
)
ipcMain.handle('lookups:fillForm', (_event, input: LookupSubjectInput) => {
  const state = lookupQueues?.[input.module]?.snapshot()
  if (state?.active && state.phase !== 'review') {
    throw new Error('Hàng đợi đang chạy tự động.')
  }
  return workspaceManager.fillLookupForm(input)
})

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1400,
    height: 880,
    minWidth: 1024,
    minHeight: 680,
    title: 'Quản Lý Hồ Sơ',
    backgroundColor: '#F5F3FF',
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  })

  // Prevent opening external URLs in browser (including LINK FACE)
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  mainWindow.webContents.on('will-navigate', (event, url) => {
    const devUrl = process.env['ELECTRON_RENDERER_URL']
    const isAllowed =
      url.startsWith('file://') || (devUrl !== undefined && url.startsWith(devUrl))
    if (!isAllowed) {
      event.preventDefault()
    }
  })

  if (process.env['ELECTRON_RENDERER_URL']) {
    void mainWindow.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    void mainWindow.loadFile(path.join(__dirname, '../renderer/index.html'))
  }

  mainWindow.on('closed', () => {
    if (lookupQueues) Object.values(lookupQueues).forEach(queue => queue.stop())
    workspaceManager.dispose()
    mainWindow = null
  })
}

app.whenReady().then(async () => {
  appDb = await AppDatabase.open(app.getPath('userData'))
  const coordinators = registerIpcHandlers(appDb, () => mainWindow, workspaceManager)
  mailerCoordinator = coordinators.mailer
  lookupQueues = coordinators.lookupQueues
  createWindow()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow()
    }
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})

app.on('before-quit', () => {
  if (lookupQueues) Object.values(lookupQueues).forEach(queue => queue.stop())
  workspaceManager.stopLookups()
  if (mailerCoordinator) {
    mailerCoordinator.shutdown()
    mailerCoordinator = null
  }
  if (appDb) {
    appDb.close()
    appDb = null
  }
})
