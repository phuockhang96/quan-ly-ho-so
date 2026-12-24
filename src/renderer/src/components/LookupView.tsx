import { useCallback, useEffect, useMemo, useState, type FormEvent, type ReactElement } from 'react'
import {
  ArrowDownToLine,
  ClipboardList,
  Database,
  FileClock,
  FileUp,
  LoaderCircle,
  Plus,
  RotateCcw,
  Search,
  X
} from 'lucide-react'
import type {
  EmbeddedWorkspaceId,
  LookupHistoryRecord,
  LookupModule,
  LookupRecord,
  LookupStats
} from '@shared/types'
import { EmbeddedWorkspaceView } from './EmbeddedWorkspaceView'

const MODULES: ReadonlyArray<{ id: LookupModule; label: string; site: EmbeddedWorkspaceId }> = [
  { id: 'gdt', label: 'GDT', site: 'gdt' },
  { id: 'mst', label: 'Mã số thuế', site: 'masothue' },
  { id: 'bhyt', label: 'BHYT', site: 'bhyt' }
]

const EMPTY_STATS: LookupStats = { total: 0, pending: 0, retry: 0, done: 0 }

function showDate(value: string | null): string {
  if (!value) return '—'
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString('vi-VN')
}

function statusLabel(status: LookupRecord['status']): string {
  if (status === 'done') return 'Hoàn tất'
  if (status === 'retry') return 'Thử lại'
  return 'Chờ tra cứu'
}

export function LookupView(): ReactElement {
  const [module, setModule] = useState<LookupModule>('gdt')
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
  const [siteVisible, setSiteVisible] = useState(true)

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
      setNotice(`Đã xử lý ${result.totalRows} dòng: thêm ${result.added}, cập nhật ${result.updated}, bỏ qua ${result.skipped}.`)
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

  const openResultEditor = (record: LookupRecord): void => {
    setEditing(record)
    setResultPrimary(record.resultPrimary ?? '')
    setResultSecondary(record.resultSecondary ?? '')
    setExtraInfo(record.extraInfo ?? '')
  }

  const saveResult = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault()
    if (!editing) return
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
      await refresh()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Không lưu được kết quả.')
    } finally {
      setWorking(false)
    }
  }

  const fillForm = async (record: LookupRecord): Promise<void> => {
    setError(null)
    setNotice(null)
    try {
      setSiteVisible(true)
      const filled = await window.api.fillLookupForm({
        module,
        subjectKey: record.subjectKey,
        subjectName: record.subjectName,
        birthDate: record.birthDate
      })
      setNotice(`Đã điền ${filled} ô. Hãy tự hoàn thành CAPTCHA và bấm tra cứu trên trang.`)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Không điền được biểu mẫu website.')
    }
  }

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

  return (
    <section className="flex h-full min-h-0 flex-1 flex-col overflow-hidden bg-background">
      <header className="shrink-0 border-b border-border bg-card px-5 py-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-heading text-lg font-semibold">Tra cứu hồ sơ</h2>
            <p className="text-xs text-muted-foreground">Gộp hàng đợi GDT, mã số thuế và BHYT vào dữ liệu hồ sơ. App điền thông tin; người dùng tự xác nhận CAPTCHA và tra cứu.</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" disabled={working} onClick={() => void runImport('xlsx')} className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-background px-3 py-2 text-xs font-medium hover:bg-muted disabled:opacity-50">
              <FileUp className="h-3.5 w-3.5" /> Nhập Excel
            </button>
            <button type="button" disabled={working} onClick={() => void runImport('database')} className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-background px-3 py-2 text-xs font-medium hover:bg-muted disabled:opacity-50">
              <Database className="h-3.5 w-3.5" /> Nhập SQLite cũ
            </button>
            <button type="button" disabled={working} onClick={() => void exportData()} className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-background px-3 py-2 text-xs font-medium hover:bg-muted disabled:opacity-50">
              <ArrowDownToLine className="h-3.5 w-3.5" /> Xuất Excel
            </button>
            <button type="button" onClick={() => setAdding((value) => !value)} className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-2 text-xs font-semibold text-primary-foreground hover:opacity-90">
              <Plus className="h-3.5 w-3.5" /> Thêm hồ sơ
            </button>
          </div>
        </div>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex rounded-lg border border-border bg-background p-1">
            {MODULES.map((item) => (
              <button key={item.id} type="button" onClick={() => { setModule(item.id); setError(null); setNotice(null) }} className={`rounded-md px-3 py-1.5 text-xs font-semibold ${module === item.id ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-muted'}`}>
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

      <div className="flex min-h-0 flex-[0_0_43%] flex-col overflow-hidden border-b border-border">
        <div className="flex items-center justify-between border-b border-border px-5 py-2">
          <div className="flex items-center gap-2 text-xs font-semibold"><ClipboardList className="h-4 w-4 text-primary" /> Hàng đợi {moduleInfo.label}</div>
          <button type="button" onClick={() => void refresh()} disabled={loading} className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs text-muted-foreground hover:bg-muted disabled:opacity-50">
            {loading ? <LoaderCircle className="h-3.5 w-3.5 animate-spin" /> : <RotateCcw className="h-3.5 w-3.5" />} Làm mới
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead className="sticky top-0 z-10 bg-muted/95 text-[10px] uppercase tracking-wide text-muted-foreground">
              <tr>
                <th className="px-4 py-2">Mã</th>
                {module === 'bhyt' && <><th className="px-3 py-2">Họ tên</th><th className="px-3 py-2">Ngày sinh</th></>}
                <th className="px-3 py-2">Kết quả</th>
                <th className="px-3 py-2">Trạng thái</th>
                <th className="px-3 py-2">Ngày tra cứu</th>
                <th className="px-3 py-2 text-right">Thao tác</th>
              </tr>
            </thead>
            <tbody>
              {records.map((record) => (
                <tr key={record.id} className="border-b border-border/70 align-top hover:bg-muted/30">
                  <td className="max-w-44 px-4 py-2 font-mono font-medium">{record.subjectKey}</td>
                  {module === 'bhyt' && <><td className="px-3 py-2">{record.subjectName ?? '—'}</td><td className="px-3 py-2">{record.birthDate ?? '—'}</td></>}
                  <td className="max-w-64 whitespace-pre-wrap px-3 py-2">{record.resultPrimary ?? '—'}</td>
                  <td className="px-3 py-2"><span className={`rounded-full px-2 py-1 text-[10px] ${record.status === 'done' ? 'bg-emerald-100 text-emerald-800' : record.status === 'retry' ? 'bg-amber-100 text-amber-800' : 'bg-muted text-muted-foreground'}`}>{statusLabel(record.status)}</span></td>
                  <td className="whitespace-nowrap px-3 py-2 text-muted-foreground">{showDate(record.fetchedAt)}</td>
                  <td className="px-3 py-2">
                    <div className="flex justify-end gap-1">
                      <button type="button" title="Điền hồ sơ vào website" onClick={() => void fillForm(record)} className="rounded-md border border-border px-2 py-1 hover:bg-muted"><Search className="h-3.5 w-3.5" /></button>
                      <button type="button" title="Ghi kết quả" onClick={() => openResultEditor(record)} className="rounded-md border border-border px-2 py-1 hover:bg-muted">Lưu</button>
                      <button type="button" title="Đánh dấu thử lại" onClick={() => void markRetry(record.id)} className="rounded-md border border-border px-2 py-1 hover:bg-muted"><RotateCcw className="h-3.5 w-3.5" /></button>
                      <button type="button" title="Xem lịch sử" onClick={() => void showHistory(record)} className="rounded-md border border-border px-2 py-1 hover:bg-muted"><FileClock className="h-3.5 w-3.5" /></button>
                    </div>
                  </td>
                </tr>
              ))}
              {!loading && records.length === 0 && <tr><td colSpan={module === 'bhyt' ? 7 : 5} className="px-4 py-8 text-center text-muted-foreground">Chưa có hồ sơ. Thêm thủ công hoặc nhập dữ liệu cũ.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>

      <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
        <div className="absolute right-3 top-2 z-20">
          <button type="button" onClick={() => setSiteVisible((value) => !value)} className="rounded-md bg-card/95 px-2 py-1 text-[10px] font-medium shadow">{siteVisible ? 'Ẩn trang' : 'Hiện trang'}</button>
        </div>
        {siteVisible && <EmbeddedWorkspaceView
          key={moduleInfo.site}
          workspaceId={moduleInfo.site}
          title={moduleInfo.label}
          initialUrl={
            module === 'gdt' ? 'https://tracuunnt.gdt.gov.vn/tcnnt/mstcn.jsp'
              : module === 'mst' ? 'https://masothue.com'
                : 'https://baohiemxahoi.gov.vn/tracuu/Pages/tra-cuu-thoi-han-su-dung-the-bhyt.aspx'
          }
          active
        />}
        {!siteVisible && <div className="flex flex-1 items-center justify-center text-sm text-muted-foreground">Trang tra cứu đang ẩn.</div>}
      </div>

      {editing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/35 p-4">
          <form onSubmit={(event) => void saveResult(event)} className="w-full max-w-xl rounded-xl border border-border bg-card p-5 shadow-xl">
            <div className="mb-4 flex items-start justify-between gap-4">
              <div><h3 className="font-heading font-semibold">Lưu kết quả tra cứu</h3><p className="mt-1 text-xs text-muted-foreground">Mã: {editing.subjectKey}</p></div>
              <button type="button" aria-label="Đóng" onClick={() => setEditing(null)} className="rounded-md p-1 hover:bg-muted"><X className="h-4 w-4" /></button>
            </div>
            <label className="block text-xs font-medium">Kết quả
              <textarea autoFocus required rows={3} value={resultPrimary} onChange={(event) => setResultPrimary(event.target.value)} className="mt-1 w-full resize-y rounded-lg border border-border bg-background px-3 py-2 text-sm" />
            </label>
            {module === 'gdt' && <label className="mt-3 block text-xs font-medium">Tên đơn vị / kết quả phụ
              <input value={resultSecondary} onChange={(event) => setResultSecondary(event.target.value)} className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm" />
            </label>}
            <label className="mt-3 block text-xs font-medium">Thông tin thêm
              <textarea rows={2} value={extraInfo} onChange={(event) => setExtraInfo(event.target.value)} className="mt-1 w-full resize-y rounded-lg border border-border bg-background px-3 py-2 text-sm" />
            </label>
            <div className="mt-4 flex justify-end gap-2">
              <button type="button" onClick={() => setEditing(null)} className="rounded-lg border border-border px-4 py-2 text-sm">Hủy</button>
              <button type="submit" disabled={working} className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-50">Lưu kết quả</button>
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
