import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactElement } from 'react'
import {
  ArrowDownToLine,
  ClipboardList,
  Database,
  Download,
  FileClock,
  FileUp,
  LoaderCircle,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  X
} from 'lucide-react'
import type {
  EmbeddedWorkspaceId,
  LookupHistoryRecord,
  LookupModule,
  LookupRecord,
  LookupDraft,
  LookupStats
} from '@shared/types'
import { lookupDate } from '@shared/lookupDates'
import { isMstRecordRetry, MAX_CONSECUTIVE_MST_RETRIES, mstRetryMessage } from '@shared/mstRetry'
import { EmbeddedWorkspaceView } from './EmbeddedWorkspaceView'

const MODULES: ReadonlyArray<{ id: LookupModule; label: string; site: EmbeddedWorkspaceId }> = [
  { id: 'gdt', label: 'GDT', site: 'gdt' },
  { id: 'mst', label: 'Mã số thuế', site: 'masothue' },
  { id: 'bhyt', label: 'BHYT', site: 'bhyt' }
]

const EMPTY_STATS: LookupStats = { total: 0, pending: 0, retry: 0, done: 0 }

function showDate(value: string | null): string {
  return lookupDate(value, true) || '—'
}

function message(cause: unknown): string {
  return cause instanceof Error ? cause.message.replace(/^Error invoking remote method .*?: Error: /, '') : 'Không thể tra cứu.'
}

function statusLabel(status: LookupRecord['status']): string {
  if (status === 'done') return 'Hoàn tất'
  if (status === 'retry') return 'Thử lại'
  return 'Chờ tra cứu'
}

export function LookupView(): ReactElement {
  const [module, setModule] = useState<LookupModule>('gdt')
  return <LookupPanel key={module} module={module} onModule={setModule} />
}

function LookupPanel({ module, onModule }: {
  module: LookupModule
  onModule: (value: LookupModule) => void
}): ReactElement {
  const [records, setRecords] = useState<LookupRecord[]>([])
  const [stats, setStats] = useState<LookupStats>(EMPTY_STATS)
  const [loading, setLoading] = useState(true)
  const [working, setWorking] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const [subjectKey, setSubjectKey] = useState('')
  const [subjectName, setSubjectName] = useState('')
  const [birthDate, setBirthDate] = useState('')
  const [editing, setEditing] = useState<LookupRecord | null>(null)
  const [resultPrimary, setResultPrimary] = useState('')
  const [resultSecondary, setResultSecondary] = useState('')
  const [extraInfo, setExtraInfo] = useState('')
  const [historyRecord, setHistoryRecord] = useState<LookupRecord | null>(null)
  const [history, setHistory] = useState<LookupHistoryRecord[]>([])
  const [siteVisible, setSiteVisible] = useState(module !== 'mst')
  const [selected, setSelected] = useState<LookupRecord | null>(null)
  const [next, setNext] = useState<LookupRecord | null>(null)
  const [progress, setProgress] = useState<string | null>(null)
  const run = useRef<AbortController | null>(null)
  const running = progress !== null
  const busy = working || running || !!next
  const queue = useMemo(() => [
    ...records.filter((row) => row.status === 'wait'),
    ...records.filter((row) => row.status === 'retry')
  ], [records])

  const following = selected && queue.find((row) => row.id !== selected.id)
  const moduleInfo = useMemo(() => MODULES.find((item) => item.id === module) ?? MODULES[0], [module])

  const refresh = useCallback(async (): Promise<void> => {
    setLoading(true)
    setError(null)
    try {
      const [nextRecords, nextStats] = await Promise.all([
        window.api.listLookupRecords(module),
        window.api.getLookupStats(module)
      ])
      setRecords(nextRecords)
      setStats(nextStats)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Không tải được dữ liệu tra cứu.')
    } finally {
      setLoading(false)
    }
  }, [module])

  useEffect(() => {
    void refresh()
  }, [refresh])

  useEffect(() => () => {
    if (run.current) {
      run.current.abort()
      void window.api.stopMst()
    }
  }, [])

  const addSubject = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault()
    setWorking(true)
    setError(null)
    try {
      await window.api.addLookupSubject({
        module,
        subjectKey,
        subjectName: subjectName.trim() || null,
        birthDate: birthDate.trim() || null
      })
      setSubjectKey('')
      setSubjectName('')
      setBirthDate('')
      setAdding(false)
      await refresh()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Không thêm được hồ sơ tra cứu.')
    } finally {
      setWorking(false)
    }
  }

  const runImport = async (kind: 'xlsx' | 'database'): Promise<void> => {
    setWorking(true)
    setError(null)
    setNotice(null)
    try {
      const result = kind === 'xlsx'
        ? await window.api.importLookupXlsx(module)
        : await window.api.importLookupDatabase(module)
      if (!result) return
      const source = result.modules?.join(' / ').toUpperCase() ?? module.toUpperCase()
      setNotice(`${source} · Đã xử lý ${result.totalRows} dòng: thêm ${result.added}, cập nhật ${result.updated}, bỏ qua ${result.skipped}.`)
      await refresh()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Không nhập được dữ liệu.')
    } finally {
      setWorking(false)
    }
  }

  const exportData = async (): Promise<void> => {
    setWorking(true)
    setError(null)
    try {
      const result = await window.api.exportLookupXlsx(module)
      if (!result.canceled) setNotice(`Đã xuất ${result.rowCount ?? 0} hồ sơ ra Excel.`)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Không xuất được Excel.')
    } finally {
      setWorking(false)
    }
  }

  const downloadTemplate = async (): Promise<void> => {
    setWorking(true)
    setError(null)
    try {
      const result = await window.api.downloadLookupTemplate(module)
      if (!result.canceled) setNotice('Đã lưu mẫu Excel ' + module.toUpperCase() + '.')
    } catch (cause) {
      setError(message(cause))
    } finally {
      setWorking(false)
    }
  }

  const clearList = async (): Promise<void> => {
    setWorking(true)
    setError(null)
    setNotice(null)
    try {
      const result = await window.api.clearLookupRecords(module)
      if (result.canceled) return
      setSelected(null)
      await refresh()
      setNotice(result.deleted
        ? `Đã xóa ${result.deleted} hồ sơ và lịch sử trong tab ${moduleInfo.label}.`
        : 'Danh sách đang trống.')
    } catch (cause) {
      setError(message(cause))
    } finally {
      setWorking(false)
    }
  }

  const openResultEditor = (record: LookupRecord, draft?: LookupDraft): void => {
    setEditing(record)
    setError(null)
    setNotice(null)
    const second = module === 'bhyt' && Boolean(record.resultPrimary) &&
      !/timeout|error|lỗi|captcha/i.test(record.resultPrimary ?? '')
    setResultPrimary((second ? record.resultPrimary : draft?.resultPrimary ?? record.resultPrimary) ?? '')
    setResultSecondary(module === 'gdt'
      ? draft?.resultSecondary ?? record.subjectName ?? ''
      : (second ? draft?.resultPrimary : undefined) ?? record.resultSecondary ?? '')
    setExtraInfo(draft?.extraInfo ?? record.extraInfo ?? '')
  }

  const saveResult = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault()
    if (!editing || working) return
    const advance = (event.nativeEvent as SubmitEvent).submitter?.getAttribute('value') === 'next'
    setWorking(true)
    setError(null)
    try {
      await window.api.saveLookupResult({
        recordId: editing.id,
        resultPrimary,
        resultSecondary: resultSecondary.trim() || null,
        extraInfo: extraInfo.trim() || null
      })
      setEditing(null)
      if (selected?.id === editing.id) {
        setSelected(null)
        if (advance && following) setNext(following)
        setNotice('Đã lưu kết quả cho ' + editing.subjectKey + '.')
      }
      await refresh()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Không lưu được kết quả.')
    } finally {
      setWorking(false)
    }
  }

  const fillForm = useCallback(async (record: LookupRecord): Promise<void> => {
    setWorking(true)
    setError(null)
    setNotice(null)
    setSelected(null)
    setAdding(false)
    try {
      await window.api.fillLookupForm({
        module, subjectKey: record.subjectKey, subjectName: record.subjectName, birthDate: record.birthDate
      })
      setSelected(record)
    } catch (cause) {
      setError(message(cause))
    } finally {
      setWorking(false)
    }
  }, [module])

  // Let the embedded view become visible again after the editor closes.
  useEffect(() => {
    if (!next || editing || loading || working) return
    setNext(null)
    void fillForm(next)
  }, [next, editing, loading, working, fillForm])

  const readResult = async (record: LookupRecord): Promise<void> => {
    setError(null)
    try {
      const result = await window.api.readLookupResult({ module, subjectKey: record.subjectKey })
      if (result.state === 'ready') openResultEditor(record, result.draft)
      else if (result.state === 'review') setError(result.message)
      else setNotice(result.message ?? 'Đang chờ kết quả tra cứu…')
    } catch (cause) {
      setError(message(cause))
    }
  }

  useEffect(() => {
    if (!selected || editing || historyRecord || (!siteVisible && module !== 'mst')) return
    let canceled = false
    let timer: ReturnType<typeof setTimeout>
    const poll = async (): Promise<void> => {
      if (canceled) return
      try {
        const result = await window.api.readLookupResult({ module, subjectKey: selected.subjectKey })
        if (canceled) return
        if (result.state === 'ready') {
          openResultEditor(selected, result.draft)
          return
        }
        setError(result.state === 'review' ? result.message : null)
        if (result.state === 'waiting') setNotice(result.message ?? 'Đang chờ kết quả tra cứu…')
      } catch (cause) {
        if (!canceled) setError(message(cause))
      }
      if (!canceled) timer = setTimeout(() => void poll(), 850)
    }
    timer = setTimeout(() => void poll(), 700)
    return () => {
      canceled = true
      clearTimeout(timer)
    }
  }, [selected, module, editing, historyRecord, siteVisible])

  const showHistory = async (record: LookupRecord): Promise<void> => {
    setHistoryRecord(record)
    setHistory([])
    try {
      setHistory(await window.api.getLookupHistory(record.id))
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Không tải được lịch sử.')
    }
  }

  const markRetry = async (recordId: number): Promise<void> => {
    setWorking(true)
    setError(null)
    try {
      await window.api.retryLookupRecord(recordId)
      await refresh()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Không đánh dấu thử lại được.')
    } finally {
      setWorking(false)
    }
  }

  const runQueue = async (): Promise<void> => {
    if (run.current || module !== 'mst' || !queue.length) return
    const controller = new AbortController()
    run.current = controller
    setAdding(false)
    setError(null)
    setNotice(null)
    let completed = 0
    let deferred = 0
    let consecutiveRetries = 0
    try {
      for (const record of queue) {
        if (controller.signal.aborted) break
        setProgress(`Đang tra cứu ${record.subjectKey} · ${completed + deferred + 1}/${queue.length}`)
        try {
          const saved = await window.api.searchMst(record.id)
          completed++
          consecutiveRetries = 0
          setRecords((rows) => rows.map(row => row.id === saved.id ? saved : row))
          setStats((prev) => ({
            ...prev, done: prev.done + 1,
            pending: prev.pending - Number(record.status === 'wait'),
            retry: prev.retry - Number(record.status === 'retry')
          }))
        } catch (cause) {
          if (controller.signal.aborted) break
          const reason = message(cause)
          const saved = await window.api.retryLookupRecord(record.id)
          deferred++
          consecutiveRetries++
          setRecords(rows => rows.map(row => row.id === saved.id ? saved : row))
          if (record.status === 'wait') {
            setStats(prev => ({ ...prev, pending: prev.pending - 1, retry: prev.retry + 1 }))
          }
          if (isMstRecordRetry(reason) && consecutiveRetries < MAX_CONSECUTIVE_MST_RETRIES) {
            setNotice(`Đã đánh dấu Thử lại cho ${record.subjectKey}; tiếp tục hồ sơ sau.`)
            continue
          }
          await refresh()
          setError(`Đã tạm dừng ở ${record.subjectKey}. ${mstRetryMessage(reason)} Đã lưu ${completed} hồ sơ; ${deferred} hồ sơ cần thử lại.`)
          return
        }
      }
      setNotice(`${controller.signal.aborted ? 'Đã dừng' : 'Đã xong'}. Đã lưu ${completed}/${queue.length} hồ sơ${deferred ? `; ${deferred} hồ sơ cần thử lại` : ''}.`)
    } catch (cause) {
      setError(message(cause))
    } finally {
      run.current = null
      setProgress(null)
    }
  }

  const stopQueue = (): void => {
    run.current?.abort()
    void window.api.stopMst().catch((cause) => setError(message(cause)))
  }

  const compareBHYT = async (): Promise<void> => {
    setWorking(true)
    setError(null)
    setNotice(null)
    try {
      const result = await window.api.compareBHYTResults()
      if (!result.canceled) {
        setNotice(result.compared
          ? `Đã so sánh ${result.compared} hồ sơ, tìm thấy ${result.changed ?? 0} khác biệt.`
          : 'Chưa có hồ sơ nào có đủ hai kết quả để so sánh.')
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Không so sánh được kết quả BHYT.')
    } finally {
      setWorking(false)
    }
  }

  return (
    <section className="flex h-full min-h-0 flex-1 flex-col overflow-hidden bg-background">
      <header className="shrink-0 border-b border-border bg-card px-5 py-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-heading text-lg font-semibold">Tra cứu hồ sơ</h2>
            <p className="text-xs text-muted-foreground">{
              module === 'gdt' ? 'Điền mã, nhập CAPTCHA và gửi tra cứu trên trang thuế. App tự lấy kết quả.'
                : module === 'mst' ? 'Xử lý hồ sơ mới trước, sau đó đến các hồ sơ cần thử lại.'
                  : 'Tra cứu từng thẻ và so sánh hai lần tra cứu.'
            }</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" disabled={busy || !!selected} onClick={() => void runImport('xlsx')} className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-background px-3 py-2 text-xs font-medium hover:bg-muted disabled:opacity-50">
              <FileUp className="h-3.5 w-3.5" /> Nhập Excel
            </button>
            <button type="button" disabled={busy} onClick={() => void downloadTemplate()} className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-background px-3 py-2 text-xs font-medium hover:bg-muted disabled:opacity-50">
              <Download className="h-3.5 w-3.5" /> Tải mẫu Excel
            </button>
            <button type="button" disabled={busy || !!selected} onClick={() => void runImport('database')} className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-background px-3 py-2 text-xs font-medium hover:bg-muted disabled:opacity-50">
              <Database className="h-3.5 w-3.5" /> Nhập ZIP / SQLite
            </button>
            <button type="button" disabled={busy} onClick={() => void exportData()} className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-background px-3 py-2 text-xs font-medium hover:bg-muted disabled:opacity-50">
              <ArrowDownToLine className="h-3.5 w-3.5" /> Xuất Excel
            </button>
            {running ? (
              <button type="button" onClick={stopQueue} className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700 hover:bg-red-100">Dừng tra cứu</button>
            ) : !selected && (siteVisible || module === 'mst') && (
              <button
                type="button" disabled={busy || loading || queue.length === 0}
                onClick={() => module === 'mst' ? void runQueue() : void fillForm(queue[0])}
                className="rounded-lg bg-emerald-600 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
              >{module === 'mst' ? 'Chạy tự động' : 'Điền hồ sơ tiếp theo'}</button>
            )}
            {module === 'bhyt' && <button type="button" disabled={working} onClick={() => void compareBHYT()} className="rounded-lg border border-border bg-background px-3 py-2 text-xs font-medium hover:bg-muted disabled:opacity-50">So sánh lần 1/2</button>}
            <button type="button" disabled={busy || !!selected} onClick={() => setAdding((value) => !value)} className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-2 text-xs font-semibold text-primary-foreground hover:opacity-90">
              <Plus className="h-3.5 w-3.5" /> Thêm hồ sơ
            </button>
          </div>
        </div>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex rounded-lg border border-border bg-background p-1">
            {MODULES.map((item) => (
              <button key={item.id} type="button" onClick={() => onModule(item.id)} className={`rounded-md px-3 py-1.5 text-xs font-semibold ${module === item.id ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-muted'}`}>
                {item.label}
              </button>
            ))}
          </div>
          <div className="flex gap-1 text-[11px] text-muted-foreground">
            <span className="rounded bg-muted px-2 py-1">Tổng {stats.total}</span>
            <span className="rounded bg-muted px-2 py-1">Chờ {stats.pending}</span>
            <span className="rounded bg-muted px-2 py-1">Thử lại {stats.retry}</span>
            <span className="rounded bg-muted px-2 py-1">Xong {stats.done}</span>
          </div>
        </div>
      </header>

      {adding && (
        <form onSubmit={(event) => void addSubject(event)} className="shrink-0 border-b border-border bg-muted/40 px-5 py-3">
          <div className="flex flex-wrap items-end gap-3">
            <label className="min-w-48 flex-1 text-xs font-medium">{module === 'bhyt' ? 'Mã thẻ BHYT' : module === 'mst' ? 'CCCD / ID' : 'Mã số thuế'}
              <input autoFocus required value={subjectKey} onChange={(event) => setSubjectKey(event.target.value)} className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm" />
            </label>
            {module === 'bhyt' && <>
              <label className="min-w-48 flex-1 text-xs font-medium">Họ tên
                <input required value={subjectName} onChange={(event) => setSubjectName(event.target.value)} className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm" />
              </label>
              <label className="w-40 text-xs font-medium">Ngày sinh
                <input required value={birthDate} onChange={(event) => setBirthDate(event.target.value)} placeholder="dd/mm/yyyy" className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm" />
              </label>
            </>}
            <button type="submit" disabled={working} className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-50">Lưu vào hàng đợi</button>
            <button type="button" onClick={() => setAdding(false)} className="rounded-lg border border-border px-3 py-2 text-sm">Hủy</button>
          </div>
        </form>
      )}

      {(error || notice) && (
        <div className={`shrink-0 border-b px-5 py-2 text-xs ${error ? 'border-red-200 bg-red-50 text-red-700' : 'border-emerald-200 bg-emerald-50 text-emerald-800'}`} role={error ? 'alert' : 'status'}>
          {error ?? notice}
        </div>
      )}

      {progress && (
        <div className="shrink-0 border-b border-blue-200 bg-blue-50 px-5 py-2 text-xs text-blue-800" role="status">
          {progress}
        </div>
      )}

      {selected && (
        <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-border bg-primary/5 px-5 py-2 text-xs">
          <div className="mr-auto">
            <strong className="font-mono text-sm">{selected.subjectKey}</strong>
            <p className="mt-0.5 text-muted-foreground">
              {module === 'mst' ? 'Đang gửi yêu cầu. Kết quả sẽ tự hiện tại đây.' : 'Gửi tra cứu trên trang bên dưới. App sẽ tự lấy kết quả.'}
            </p>
          </div>
          <button type="button" disabled={working} onClick={() => void readResult(selected)}
            className="rounded-lg bg-primary px-3 py-2 font-semibold text-primary-foreground">Lấy kết quả</button>
          <button type="button" disabled={working} onClick={() => openResultEditor(selected)}
            className="rounded-lg border border-border bg-card px-3 py-2 font-medium">Nhập tay</button>
          <button type="button" disabled={working} onClick={() => { setSelected(null); setError(null) }}
            className="rounded-lg px-3 py-2 hover:bg-muted">Về danh sách</button>
        </div>
      )}

      <div className={selected ? 'hidden' : `flex min-h-0 ${siteVisible ? 'flex-[0_0_36%]' : 'flex-1'} flex-col overflow-hidden border-b border-border`}>
        <div className="flex items-center justify-between border-b border-border px-5 py-2">
          <div className="flex items-center gap-2 text-xs font-semibold"><ClipboardList className="h-4 w-4 text-primary" /> Hàng đợi {moduleInfo.label}</div>
          <button type="button" disabled={busy} onClick={() => setSiteVisible((value) => !value)}
            className="ml-auto mr-2 rounded-lg border border-border px-2 py-1 text-xs hover:bg-muted">
            {siteVisible ? 'Ẩn trang' : 'Hiện trang'}
          </button>
          <button type="button" onClick={() => void refresh()} disabled={busy || loading} className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs text-muted-foreground hover:bg-muted disabled:opacity-50">
            {loading ? <LoaderCircle className="h-3.5 w-3.5 animate-spin" /> : <RotateCcw className="h-3.5 w-3.5" />} Làm mới
          </button>
          <button type="button" onClick={() => void clearList()} disabled={busy || !!selected || stats.total === 0}
            className="inline-flex items-center gap-1 rounded-md border border-red-200 bg-red-50 px-2 py-1 text-xs font-medium text-red-700 hover:bg-red-100 disabled:opacity-40">
            <Trash2 className="h-3.5 w-3.5" /> Xóa toàn bộ danh sách
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-auto">
          <table className="w-full border-separate border-spacing-0 text-left text-xs">
            <thead className="bg-muted text-[10px] uppercase tracking-wide text-muted-foreground [&_th]:sticky [&_th]:top-0 [&_th]:z-10 [&_th]:border-b [&_th]:border-border [&_th]:bg-muted">
              <tr>
                <th className="px-4 py-2">Mã</th>
                {module === 'gdt' && <th className="px-3 py-2">Tên khách hàng</th>}
                {module === 'bhyt' && <><th className="px-3 py-2">Họ tên</th><th className="px-3 py-2">Ngày sinh</th></>}
                <th className="px-3 py-2">Kết quả</th>
                <th className="px-3 py-2">Trạng thái</th>
                <th className="px-3 py-2">Ngày tra cứu</th>
                <th className="px-3 py-2 text-right">Thao tác</th>
              </tr>
            </thead>
            <tbody>
              {records.map((record) => (
                <tr key={record.id} className="align-top hover:bg-muted/30 [&_td]:border-b [&_td]:border-border">
                  <td className="max-w-44 px-4 py-2 font-mono font-medium">{record.subjectKey}</td>
                  {module === 'gdt' && <td className="max-w-56 px-3 py-2">{record.subjectName ?? '—'}</td>}
                  {module === 'bhyt' && <><td className="px-3 py-2">{record.subjectName ?? '—'}</td><td className="px-3 py-2">{record.birthDate ?? '—'}</td></>}
                  <td className="max-w-64 whitespace-pre-wrap px-3 py-2">{record.resultPrimary ?? '—'}
                    {module === 'gdt' && record.extraInfo && <div className="mt-1 text-muted-foreground">{record.extraInfo}</div>}
                    {module === 'bhyt' && record.resultSecondary && <div className="mt-1 border-t border-border pt-1 text-muted-foreground">Lần 2: {record.resultSecondary}</div>}</td>
                  <td className="px-3 py-2"><span className={`rounded-full px-2 py-1 text-[10px] ${record.status === 'done' ? 'bg-emerald-100 text-emerald-800' : record.status === 'retry' ? 'bg-amber-100 text-amber-800' : 'bg-muted text-muted-foreground'}`}>{statusLabel(record.status)}</span></td>
                  <td className="whitespace-nowrap px-3 py-2 text-muted-foreground">{showDate(record.fetchedAt)}</td>
                  <td className="px-3 py-2">
                    <div className="flex justify-end gap-1 [&>button:disabled]:opacity-40">
                      <button type="button" disabled={busy || (!siteVisible && module !== 'mst')} title={siteVisible ? "Điền hồ sơ vào website" : "Tra cứu tự động trong nền"} onClick={() => void fillForm(record)} className="rounded-md border border-border px-2 py-1 hover:bg-muted"><Search className="h-3.5 w-3.5" /></button>
                      <button type="button" disabled={busy} title="Ghi kết quả" onClick={() => openResultEditor(record)} className="rounded-md border border-border px-2 py-1 hover:bg-muted">Lưu</button>
                      <button type="button" disabled={busy} title="Đánh dấu thử lại" onClick={() => void markRetry(record.id)} className="rounded-md border border-border px-2 py-1 hover:bg-muted"><RotateCcw className="h-3.5 w-3.5" /></button>
                      <button type="button" disabled={busy} title="Xem lịch sử" onClick={() => void showHistory(record)} className="rounded-md border border-border px-2 py-1 hover:bg-muted"><FileClock className="h-3.5 w-3.5" /></button>
                    </div>
                  </td>
                </tr>
              ))}
              {!loading && records.length === 0 && <tr><td colSpan={module === 'bhyt' ? 7 : module === 'gdt' ? 6 : 5} className="px-4 py-8 text-center text-muted-foreground">Chưa có hồ sơ. Thêm thủ công hoặc nhập dữ liệu cũ.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>

      <EmbeddedWorkspaceView
          key={moduleInfo.site}
          workspaceId={moduleInfo.site}
          title={moduleInfo.label}
          initialUrl={
            module === 'gdt' ? 'https://tracuunnt.gdt.gov.vn/tcnnt/mstcn.jsp'
              : module === 'mst' ? 'https://masothue.com'
                : 'https://baohiemxahoi.gov.vn/tracuu/Pages/tra-cuu-thoi-han-su-dung-the-bhyt.aspx'
          }
          active={!editing && !historyRecord}
          visible={siteVisible}
        />

      {editing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/35 p-4">
          <form onSubmit={(event) => void saveResult(event)} className="max-h-[90vh] w-full max-w-xl overflow-auto rounded-xl border border-border bg-card p-5 shadow-xl">
            <div className="mb-4 flex items-start justify-between gap-4">
              <div><h3 className="font-heading font-semibold">Lưu kết quả tra cứu</h3><p className="mt-1 text-xs text-muted-foreground">Mã: {editing.subjectKey}</p></div>
              <button type="button" aria-label="Đóng" onClick={() => setEditing(null)} className="rounded-md p-1 hover:bg-muted"><X className="h-4 w-4" /></button>
            </div>
            {error && <p role="alert" className="mb-2 text-xs text-destructive">{error}</p>}
            <label className="block text-xs font-medium">{module === 'bhyt' ? 'Kết quả lần 1' : 'Kết quả'}
              <textarea autoFocus required rows={3} value={resultPrimary} onChange={(event) => setResultPrimary(event.target.value)} className="mt-1 w-full resize-y rounded-lg border border-border bg-background px-3 py-2 text-sm" />
            </label>
            {(module === 'gdt' || module === 'bhyt') && <label className="mt-3 block text-xs font-medium">{module === 'gdt' ? 'Tên đơn vị' : 'Kết quả lần 2'}
              <textarea rows={module === 'gdt' ? 1 : 3} value={resultSecondary} onChange={(event) => setResultSecondary(event.target.value)} className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm" />
            </label>}
            <label className="mt-3 block text-xs font-medium">Thông tin thêm
              <textarea rows={2} value={extraInfo} onChange={(event) => setExtraInfo(event.target.value)} className="mt-1 w-full resize-y rounded-lg border border-border bg-background px-3 py-2 text-sm" />
            </label>
            <div className="mt-4 flex justify-end gap-2">
              <button type="button" onClick={() => setEditing(null)} className="rounded-lg border border-border px-4 py-2 text-sm">Hủy</button>
              <button type="submit" disabled={working} className="rounded-lg border border-border px-4 py-2 text-sm font-semibold disabled:opacity-50">Lưu kết quả</button>
              {following && <button type="submit" value="next" disabled={working}
                className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-50">
                Lưu và điền hồ sơ tiếp
              </button>}
            </div>
          </form>
        </div>
      )}

      {historyRecord && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/35 p-4">
          <div className="max-h-[80vh] w-full max-w-2xl overflow-auto rounded-xl border border-border bg-card p-5 shadow-xl">
            <div className="mb-4 flex items-start justify-between gap-4">
              <div><h3 className="font-heading font-semibold">Lịch sử tra cứu</h3><p className="mt-1 text-xs text-muted-foreground">Mã: {historyRecord.subjectKey}</p></div>
              <button type="button" aria-label="Đóng" onClick={() => setHistoryRecord(null)} className="rounded-md p-1 hover:bg-muted"><X className="h-4 w-4" /></button>
            </div>
            {history.length === 0 ? <p className="py-6 text-center text-sm text-muted-foreground">Chưa có lịch sử kết quả.</p> : <div className="space-y-3">{history.map((item) => <article key={item.id} className="rounded-lg border border-border p-3"><div className="mb-2 flex justify-between text-xs text-muted-foreground"><span>Lần {item.attemptNo}</span><span>{showDate(item.fetchedAt)}</span></div><p className="whitespace-pre-wrap text-sm">{item.resultPrimary ?? '—'}</p>{item.resultSecondary && <p className="mt-1 text-xs">{item.resultSecondary}</p>}{item.extraInfo && <p className="mt-1 whitespace-pre-wrap text-xs text-muted-foreground">{item.extraInfo}</p>}</article>)}</div>}
          </div>
        </div>
      )}
    </section>
  )
}
