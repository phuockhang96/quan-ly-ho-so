import { describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  views: [] as Array<{ options: any; webContents: any; visible: boolean }>,
  search: vi.fn(),
  guided: vi.fn()
}))
vi.mock('electron', async () => {
  const { EventEmitter } = await import('node:events')
  class Contents extends EventEmitter {
    url = ''
    isDestroyed = () => false
    loadURL = async (url: string) => { this.url = url }
    getURL = () => this.url
    getTitle = () => ''
    isLoadingMainFrame = () => false
    canGoBack = () => false
    canGoForward = () => false
    setWindowOpenHandler = () => {}
    close = () => {}
  }
  class View {
    webContents = new Contents()
    visible = true
    constructor(public options: any) { mocks.views.push(this) }
    setVisible(value: boolean) { this.visible = value }
    setBounds() {}
  }
  return { app: {}, session: { fromPartition: (name: string) => name }, WebContentsView: View }
})
vi.mock('./lookups/pages', () => ({
  prepareLookup: vi.fn(),
  readLookup: vi.fn(),
  searchMst: mocks.search,
  searchGuidedLookup: mocks.guided
}))
import { EmbeddedWorkspaceManager } from './workspaceManager'

describe('MST lookup workspace lifecycle', () => {
  it('does not cancel background search when showing or hiding other workspaces', async () => {
    const manager = new EmbeddedWorkspaceManager()
    const parent = {
      isDestroyed: () => false,
      webContents: { send: vi.fn() },
      contentView: { addChildView: vi.fn(), removeChildView: vi.fn() }
    } as unknown as Electron.BrowserWindow
    const bounds = {x:0,y:0,width:800,height:500}
    await manager.show('mstLookup', parent, bounds)
    let finish!: (value:string)=>void
    let searchSignal!: AbortSignal
    mocks.search.mockImplementationOnce((_contents, _key, signal) => {
      searchSignal = signal
      return new Promise<string>(resolve => { finish = resolve })
    })
    const job = manager.searchMst('TEST',new AbortController().signal)
    expect(mocks.views[0].options.webPreferences.backgroundThrottling).toBe(false)
    manager.hide('mstLookup')
    await manager.show('gdt',parent,bounds)
    await manager.show('masothue',parent,bounds)
    expect(mocks.views[0].visible).toBe(false)
    manager.setWorkspaceVisible('mstLookup',true)
    expect(mocks.views[0].visible).toBe(false)
    expect(mocks.views[2].webContents).not.toBe(mocks.views[0].webContents)
    expect(searchSignal.aborted).toBe(false)
    await manager.show('mstLookup',parent,bounds)
    expect(mocks.views[0].visible).toBe(true)
    expect(searchSignal.aborted).toBe(false)
    finish('1234567890')
    await expect(job).resolves.toBe('1234567890')
    manager.dispose()
  })
  it('keeps GDT and BHYT searches alive independently while changing tabs', async () => {
    mocks.views.length = 0
    const manager = new EmbeddedWorkspaceManager()
    const parent = {
      isDestroyed: () => false, webContents: { send: vi.fn() },
      contentView: { addChildView: vi.fn(), removeChildView: vi.fn() }
    } as unknown as Electron.BrowserWindow
    const bounds = {x:0,y:0,width:800,height:500}
    await manager.show('gdt',parent,bounds)
    const signals: AbortSignal[] = []
    const finishes: Array<(result:{resultPrimary:string})=>void> = []
    mocks.guided.mockImplementation((_contents,_input,signal) => {
      signals.push(signal)
      return new Promise(resolve=>finishes.push(resolve))
    })
    const first=manager.searchGuided({module:'gdt',subjectKey:'TEST-GDT'},new AbortController().signal,()=>{})
    manager.hide('gdt')
    await manager.show('bhyt',parent,bounds)
    const second=manager.searchGuided({module:'bhyt',subjectKey:'TEST-BHYT',subjectName:'TEST',birthDate:'01/01/2000'},new AbortController().signal,()=>{})
    manager.hide('bhyt');await manager.show('mstLookup',parent,bounds)
    expect(signals).toHaveLength(2)
    expect(signals.every(s=>!s.aborted)).toBe(true)
    expect(mocks.views[0].options.webPreferences.backgroundThrottling).toBe(false)
    expect(mocks.views[1].options.webPreferences.backgroundThrottling).toBe(false)
    finishes[0]({resultPrimary:'GDT-RESULT'});finishes[1]({resultPrimary:'BHYT-RESULT'})
    await expect(first).resolves.toEqual({resultPrimary:'GDT-RESULT'})
    await expect(second).resolves.toEqual({resultPrimary:'BHYT-RESULT'})
    manager.dispose()
  })

})
