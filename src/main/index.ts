import path from 'node:path'
import { app, BrowserWindow, ipcMain } from 'electron'
import { AppDatabase } from './db/database'
import { registerIpcHandlers } from './ipc/handlers'
import type { MailerCoordinator } from './mailer/mailerService'
import { ZaloWorkspace } from './zalo/workspace'

let mainWindow: BrowserWindow | null = null
let appDb: AppDatabase | null = null
let mailerCoordinator: MailerCoordinator | null = null
const zaloWorkspace = new ZaloWorkspace()

ipcMain.handle('zalo:showWorkspace', (_event, bounds) => {
  if (!mainWindow || mainWindow.isDestroyed()) throw new Error('Cửa sổ chính đã đóng.')
  return zaloWorkspace.show(mainWindow, bounds)
})
ipcMain.handle('zalo:resizeWorkspace', (_event, bounds) => zaloWorkspace.resize(bounds))
ipcMain.handle('zalo:hideWorkspace', () => zaloWorkspace.hide())
ipcMain.handle('zalo:navigateWorkspace', (_event, url: string) => zaloWorkspace.navigate(url))
ipcMain.handle('zalo:goBack', () => zaloWorkspace.goBack())
ipcMain.handle('zalo:goForward', () => zaloWorkspace.goForward())
ipcMain.handle('zalo:reload', () => zaloWorkspace.reload())
ipcMain.handle('zalo:openExtensionTool', (_event, tool: 'dashboard' | 'settings' | 'analytics') =>
  zaloWorkspace.openExtensionTool(tool)
)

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
    zaloWorkspace.dispose()
    mainWindow = null
  })
}

app.whenReady().then(async () => {
  appDb = await AppDatabase.open(app.getPath('userData'))
  mailerCoordinator = registerIpcHandlers(appDb, () => mainWindow)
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
  if (mailerCoordinator) {
    mailerCoordinator.shutdown()
    mailerCoordinator = null
  }
  if (appDb) {
    appDb.close()
    appDb = null
  }
})
