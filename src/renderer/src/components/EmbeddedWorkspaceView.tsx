import { useEffect, useLayoutEffect, useRef, useState, type FormEvent, type ReactElement } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  ChartNoAxesCombined,
  Home,
  LayoutDashboard,
  LoaderCircle,
  RotateCw,
  Settings,
  ShieldCheck
} from 'lucide-react'
import type {
  EmbeddedWorkspaceId,
  EmbeddedWorkspaceState,
  ZaloExtensionTool,
  ZaloWorkspaceBounds
} from '@shared/types'

const TOOLS: ReadonlyArray<{ id: ZaloExtensionTool; label: string; icon: typeof LayoutDashboard }> = [
  { id: 'dashboard', label: 'Công cụ', icon: LayoutDashboard },
  { id: 'settings', label: 'Cài đặt', icon: Settings },
  { id: 'analytics', label: 'Thống kê', icon: ChartNoAxesCombined }
]

function readBounds(element: HTMLElement): ZaloWorkspaceBounds {
  const rect = element.getBoundingClientRect()
  return { x: rect.left, y: rect.top, width: rect.width, height: rect.height }
}

interface EmbeddedWorkspaceViewProps {
  workspaceId: EmbeddedWorkspaceId
  title: string
  initialUrl: string
  active: boolean
  visible?: boolean
  showZaloTools?: boolean
  navigationLocked?: boolean
}

export function EmbeddedWorkspaceView({
  workspaceId,
  title,
  initialUrl,
  active,
  visible = true,
  showZaloTools = false,
  navigationLocked = false
}: EmbeddedWorkspaceViewProps): ReactElement {
  const viewportRef = useRef<HTMLDivElement>(null)
  const visibilityRef = useRef(visible)
  visibilityRef.current = visible
  const [url, setUrl] = useState(initialUrl)
  const [state, setState] = useState<EmbeddedWorkspaceState>({
    workspaceId,
    url: initialUrl,
    title,
    loading: false,
    canGoBack: false,
    canGoForward: false
  })
  const [opening, setOpening] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => window.api.onWorkspaceState((nextState) => {
    if (nextState.workspaceId !== workspaceId) return
    setState(nextState)
    if (nextState.url.startsWith('https://')) setUrl(nextState.url)
    setError(nextState.error ?? null)
  }), [workspaceId])

  useLayoutEffect(() => {
    if (!active) {
      void window.api.hideWorkspace(workspaceId)
      return
    }

    let cancelled = false
    let viewShown = false
    let showInFlight = false
    const updateBounds = (): void => {
      const viewport = viewportRef.current
      if (!viewport) return
      const bounds = readBounds(viewport)
      if (bounds.width < 1 || bounds.height < 1) return
      if (!viewShown) {
        if (showInFlight) return
        showInFlight = true
        setOpening(true)
        void window.api.showWorkspace(workspaceId, bounds).then(() => {
          if (cancelled) return
          viewShown = true
          setError(null)
          void window.api.resizeWorkspace(workspaceId, readBounds(viewport))
          void window.api.setWorkspaceVisible(workspaceId, visibilityRef.current)
        }).catch((cause: unknown) => {
          setError(cause instanceof Error ? cause.message : `Không mở được ${title}.`)
        }).finally(() => {
          showInFlight = false
          setOpening(false)
        })
        return
      }
      void window.api.resizeWorkspace(workspaceId, bounds)
    }

    updateBounds()
    const observer = new ResizeObserver(updateBounds)
    if (viewportRef.current) observer.observe(viewportRef.current)
    window.addEventListener('resize', updateBounds)
    return () => {
      cancelled = true
      observer.disconnect()
      window.removeEventListener('resize', updateBounds)
      void window.api.hideWorkspace(workspaceId)
    }
  }, [active, title, workspaceId])

  useEffect(() => {
    if (!active) return
    void window.api.setWorkspaceVisible(workspaceId, visible)
  }, [active, visible, workspaceId])

  const navigate = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault()
    if (navigationLocked) return
    setError(null)
    setState((current) => ({ ...current, loading: true }))
    try {
      await window.api.navigateWorkspace(workspaceId, url)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Địa chỉ website không hợp lệ.')
      setState((current) => ({ ...current, loading: false }))
    }
  }

  const openTool = async (tool: ZaloExtensionTool): Promise<void> => {
    setError(null)
    setState((current) => ({ ...current, loading: true }))
    try {
      await window.api.openZaloExtensionTool(tool)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Không mở được công cụ ZChat CRM.')
      setState((current) => ({ ...current, loading: false }))
    }
  }

  const goHome = (): void => {
    setError(null)
    setUrl(initialUrl)
    setState((current) => ({ ...current, loading: true }))
    void window.api.navigateWorkspace(workspaceId, initialUrl).catch((cause: unknown) => {
      setError(cause instanceof Error ? cause.message : `Không mở được ${title}.`)
      setState((current) => ({ ...current, loading: false }))
    })
  }

  return (
    <section
      className={visible
        ? 'flex min-h-0 flex-1 flex-col bg-background'
        : 'absolute left-0 top-0 z-0 h-px w-px overflow-hidden opacity-0 pointer-events-none'}
      aria-label={`${title} trong ứng dụng`}
      aria-hidden={!visible}
    >
      <header className={visible ? 'shrink-0 border-b border-border bg-card' : 'hidden'}>
        <div className="flex items-center gap-2 px-3 py-2">
          <button
            type="button"
            aria-label="Quay lại"
            title="Quay lại"
            disabled={navigationLocked || !state.canGoBack}
            onClick={() => void window.api.workspaceGoBack(workspaceId)}
            className="rounded-md p-2 text-foreground hover:bg-muted disabled:cursor-not-allowed disabled:opacity-40"
          ><ArrowLeft className="h-4 w-4" /></button>
          <button
            type="button"
            aria-label="Tiến tới"
            title="Tiến tới"
            disabled={navigationLocked || !state.canGoForward}
            onClick={() => void window.api.workspaceGoForward(workspaceId)}
            className="rounded-md p-2 text-foreground hover:bg-muted disabled:cursor-not-allowed disabled:opacity-40"
          ><ArrowRight className="h-4 w-4" /></button>
          <button
            type="button"
            aria-label="Tải lại"
            title="Tải lại"
            disabled={navigationLocked}
            onClick={() => void window.api.workspaceReload(workspaceId)}
            className="rounded-md p-2 text-foreground hover:bg-muted"
          >{state.loading || opening ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <RotateCw className="h-4 w-4" />}</button>
          <button
            type="button"
            aria-label={`Mở trang chủ ${title}`}
            title="Mở trang chủ"
            onClick={goHome}
            className="rounded-md p-2 text-foreground hover:bg-muted"
          ><Home className="h-4 w-4" /></button>

          <form onSubmit={(event) => void navigate(event)} className="min-w-0 flex-1">
            <input
              aria-label="Địa chỉ website"
              disabled={navigationLocked}
              type="text"
              inputMode="url"
              value={url}
              onChange={(event) => setUrl(event.target.value)}
              placeholder={initialUrl}
              className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground outline-none focus:border-primary"
            />
          </form>
          {showZaloTools && (
            <div className="hidden items-center gap-1 md:flex">
              {TOOLS.map((tool) => {
                const Icon = tool.icon
                return (
                  <button
                    key={tool.id}
                    type="button"
                    title={`ZChat CRM: ${tool.label}`}
                    onClick={() => void openTool(tool.id)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-background px-2.5 py-2 text-xs font-medium text-foreground hover:bg-muted"
                  ><Icon className="h-3.5 w-3.5" /><span>{tool.label}</span></button>
                )
              })}
            </div>
          )}
        </div>
        <div className="flex min-h-8 items-center justify-between gap-3 border-t border-border/70 px-4 py-1.5 text-[11px] text-muted-foreground">
          <span className="flex min-w-0 items-center gap-1.5 truncate">
            <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-primary" />
            <span className="truncate">{state.title || title} · phiên đăng nhập được lưu trong ứng dụng</span>
          </span>
          <span className="shrink-0">{state.loading || opening ? 'Đang tải…' : 'Đang chạy trong app'}</span>
        </div>
        {error && (
          <div role="alert" className="border-t border-red-200 bg-red-50 px-4 py-2 text-xs text-destructive">
            {error}
          </div>
        )}
      </header>
      <div ref={viewportRef} className="min-h-0 flex-1 bg-white" aria-label="Nội dung website" />
    </section>
  )
}
