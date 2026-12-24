import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { open, save } from '@tauri-apps/plugin-dialog'
import {
  Activity,
  ArrowDownToLine,
  ArrowUpFromLine,
  BarChart3,
  Check,
  ChevronRight,
  CircleAlert,
  Clock3,
  Copy,
  Database,
  ExternalLink,
  FileSearch,
  Globe2,
  HeartPulse,
  History,
  LoaderCircle,
  LayoutDashboard,
  Plus,
  RefreshCw,
  Search,
  Settings,
  ShieldCheck,
  X,
  MessageCircle,
} from 'lucide-react'

type ModuleId = 'gdt' | 'mst' | 'bhyt'
type SiteId = 'zalo' | 'gdt' | 'mst' | 'bhyt' | 'facebook'

type LookupRecord = {
  id: number
  module: ModuleId
  subject_key: string
  subject_name?: string | null
  birth_date?: string | null
  result_primary?: string | null
  result_secondary?: string | null
  extra_info?: string | null
  status: 'wait' | 'retry' | 'done' | string
  fetched_at?: string | null
}

type LookupStats = { total: number; pending: number; retry: number; done: number }
type ImportSummary = { total_rows: number; added: number; updated: number; skipped: number }
type LookupHistory = {
  attempt_no: number
  result_primary?: string | null
  result_secondary?: string | null
  extra_info?: string | null
  fetched_at: string
}
type Bounds = { x: number; y: number; width: number; height: number }
type ZaloTool = 'dashboard' | 'settings' | 'analytics'

const MODULES: Array<{ id: ModuleId; title: string; short: string; description: string; icon: typeof FileSearch }> = [
  { id: 'gdt', title: 'Tra cứu GDT', short: 'GDT', description: 'Mã số thuế, tên người nộp và thông tin liên quan', icon: FileSearch },
  { id: 'mst', title: 'Tra cứu MST', short: 'MST', description: 'Tra cứu MST từ mã định danh hoặc CCCD', icon: Search },
  { id: 'bhyt', title: 'Tra cứu BHYT', short: 'BHYT', description: 'Tra cứu thẻ theo mã thẻ, họ tên và ngày sinh', icon: HeartPulse },
]

const SITES: Array<{ id: SiteId; title: string; subtitle: string; url: string; icon: typeof Globe2 }> = [
  { id: 'zalo', title: 'Zalo CRM', subtitle: 'chat.zalo.me', url: 'https://chat.zalo.me/', icon: MessageCircle },
  { id: 'facebook', title: 'Facebook', subtitle: 'facebook.com', url: 'https://www.facebook.com/', icon: Globe2 },
  { id: 'mst', title: 'Mã số thuế', subtitle: 'masothue.com', url: 'https://masothue.com/', icon: FileSearch },
  { id: 'gdt', title: 'GDT', subtitle: 'tracuunnt.gdt.gov.vn', url: 'https://tracuunnt.gdt.gov.vn/tcnnt/mstcn.jsp', icon: FileSearch },
  { id: 'bhyt', title: 'BHYT', subtitle: 'Cổng tra cứu BHXH', url: 'https://baohiemxahoi.gov.vn/tracuu/Pages/tra-cuu-thoi-han-su-dung-the-bhyt.aspx', icon: HeartPulse },
]

const ZALO_TOOLS: Array<{ id: ZaloTool; label: string; icon: typeof LayoutDashboard }> = [
  { id: 'dashboard', label: 'Tổng quan CRM', icon: LayoutDashboard },
  { id: 'settings', label: 'Cài đặt', icon: Settings },
  { id: 'analytics', label: 'Phân tích', icon: BarChart3 },
]

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function App() {
  const [module, setModule] = useState<ModuleId>('gdt')
  const [activeSite, setActiveSite] = useState<SiteId | null>(null)
  const [records, setRecords] = useState<LookupRecord[]>([])
  const [stats, setStats] = useState<LookupStats>({ total: 0, pending: 0, retry: 0, done: 0 })
  const [searchText, setSearchText] = useState('')
  const [selected, setSelected] = useState<LookupRecord | null>(null)
  const [busy, setBusy] = useState(false)
  const [toast, setToast] = useState<{ text: string; kind: 'success' | 'error' } | null>(null)
  const [modal, setModal] = useState<'add' | 'result' | 'history' | null>(null)
  const [keyInput, setKeyInput] = useState('')
  const [nameInput, setNameInput] = useState('')
  const [birthInput, setBirthInput] = useState('')
  const [resultInput, setResultInput] = useState('')
  const [result2Input, setResult2Input] = useState('')
  const [extraInput, setExtraInput] = useState('')
  const [history, setHistory] = useState<LookupHistory[]>([])
  const [zaloToolsAvailable, setZaloToolsAvailable] = useState(false)
  const webAreaRef = useRef<HTMLDivElement>(null)
  const toastTimer = useRef<number | undefined>(undefined)

  const currentModule = MODULES.find((item) => item.id === module)!
  const currentSite = activeSite ? SITES.find((item) => item.id === activeSite) : null

  const notify = useCallback((text: string, kind: 'success' | 'error' = 'success') => {
    setToast({ text, kind })
    window.clearTimeout(toastTimer.current)
    toastTimer.current = window.setTimeout(() => setToast(null), 4200)
  }, [])

  const refresh = useCallback(async () => {
    try {
      const [nextRecords, nextStats] = await Promise.all([
        invoke<LookupRecord[]>('list_records', { module }),
        invoke<LookupStats>('get_stats', { module }),
      ])
      setRecords(nextRecords)
      setStats(nextStats)
      setSelected((previous) => previous ? nextRecords.find((record) => record.id === previous.id) ?? null : null)
    } catch (error) {
      notify(`Không tải được dữ liệu: ${errorText(error)}`, 'error')
    }
  }, [module, notify])

  useEffect(() => {
    void refresh()
  }, [refresh])

  useEffect(() => {
    void invoke<boolean>('zalo_extension_available')
      .then(setZaloToolsAvailable)
      .catch(() => setZaloToolsAvailable(false))
  }, [])

  const readBounds = useCallback((): Bounds | null => {
    const element = webAreaRef.current
    if (!element) return null
    const rect = element.getBoundingClientRect()
    return { x: rect.left, y: rect.top, width: rect.width, height: rect.height }
  }, [])

  useEffect(() => {
    if (!activeSite) {
      void invoke('hide_sites').catch(() => undefined)
      return
    }
    let cancelled = false
    const show = () => {
      const bounds = readBounds()
      if (!bounds || cancelled) return
      void invoke<string>('open_site', { siteId: activeSite, bounds }).catch((error) => {
        notify(`Không mở được trang: ${errorText(error)}`, 'error')
      })
    }
    const frame = requestAnimationFrame(show)
    const observer = new ResizeObserver(() => {
      const bounds = readBounds()
      if (bounds && !cancelled) void invoke('resize_site', { siteId: activeSite, bounds }).catch(() => undefined)
    })
    if (webAreaRef.current) observer.observe(webAreaRef.current)
    return () => {
      cancelled = true
      cancelAnimationFrame(frame)
      observer.disconnect()
    }
  }, [activeSite, readBounds, notify])

  const filteredRecords = useMemo(() => {
    const query = searchText.trim().toLocaleLowerCase('vi')
    if (!query) return records
    return records.filter((record) => [
      record.subject_key,
      record.subject_name,
      record.birth_date,
      record.result_primary,
      record.result_secondary,
      record.status,
    ].some((value) => value?.toLocaleLowerCase('vi').includes(query)))
  }, [records, searchText])

  const selectModule = (next: ModuleId) => {
    setActiveSite(null)
    setModule(next)
    setSearchText('')
    setSelected(null)
  }

  const selectSite = (site: SiteId) => setActiveSite(site)

  const copyText = async (value: string) => {
    try {
      await navigator.clipboard.writeText(value)
      notify('Đã sao chép.')
    } catch {
      notify('Không sao chép được nội dung này.', 'error')
    }
  }

  const importWorkbook = async () => {
    const path = await open({ multiple: false, filters: [{ name: 'Excel', extensions: ['xlsx', 'xlsm', 'xls'] }] })
    if (!path || Array.isArray(path)) return
    setBusy(true)
    try {
      const summary = await invoke<ImportSummary>('import_xlsx', { module, path })
      notify(`Đã nhập ${summary.total_rows} dòng: thêm ${summary.added}, cập nhật ${summary.updated}, bỏ qua ${summary.skipped}.`)
      await refresh()
    } catch (error) {
      notify(errorText(error), 'error')
    } finally {
      setBusy(false)
    }
  }

  const exportWorkbook = async () => {
    const path = await save({ defaultPath: `${module.toUpperCase()}_export.xlsx`, filters: [{ name: 'Excel', extensions: ['xlsx'] }] })
    if (!path) return
    setBusy(true)
    try {
      const count = await invoke<number>('export_xlsx', { module, path })
      notify(`Đã xuất ${count} hồ sơ.`)
    } catch (error) {
      notify(errorText(error), 'error')
    } finally {
      setBusy(false)
    }
  }

  const importLegacyDatabase = async () => {
    const path = await open({ multiple: false, filters: [{ name: 'SQLite database', extensions: ['db', 'sqlite', 'sqlite3'] }] })
    if (!path || Array.isArray(path)) return
    setBusy(true)
    try {
      const imported = await invoke<number>('import_legacy_database', { module, path })
      notify(`Đã nhập ${imported} hồ sơ từ database cũ.`)
      await refresh()
    } catch (error) {
      notify(errorText(error), 'error')
    } finally {
      setBusy(false)
    }
  }

  const addRecord = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!keyInput.trim()) return
    setBusy(true)
    try {
      const added = await invoke<boolean>('add_subject', {
        input: { module, subjectKey: keyInput, subjectName: nameInput || null, birthDate: birthInput || null },
      })
      notify(added ? 'Đã thêm mã vào hàng đợi.' : 'Mã này đã có trong danh sách.', added ? 'success' : 'error')
      setModal(null)
      setKeyInput('')
      setNameInput('')
      setBirthInput('')
      await refresh()
    } catch (error) {
      notify(errorText(error), 'error')
    } finally {
      setBusy(false)
    }
  }

  const openResult = (record: LookupRecord) => {
    setSelected(record)
    setResultInput(record.result_primary ?? '')
    setResult2Input(record.result_secondary ?? '')
    setExtraInput(record.extra_info ?? '')
    setModal('result')
  }

  const saveResult = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!selected) return
    setBusy(true)
    try {
      await invoke('save_result', {
        input: {
          module,
          recordId: selected.id,
          resultPrimary: resultInput,
          resultSecondary: result2Input || null,
          extraInfo: extraInput || null,
        },
      })
      notify('Đã lưu kết quả và ghi lịch sử tra cứu.')
      setModal(null)
      await refresh()
    } catch (error) {
      notify(errorText(error), 'error')
    } finally {
      setBusy(false)
    }
  }

  const markRetry = async (record: LookupRecord) => {
    try {
      await invoke('set_retry', { module, recordId: record.id })
      await refresh()
      notify('Đã chuyển hồ sơ về trạng thái thử lại.')
    } catch (error) {
      notify(errorText(error), 'error')
    }
  }

  const showHistory = async (record: LookupRecord) => {
    setSelected(record)
    try {
      setHistory(await invoke<LookupHistory[]>('get_history', { recordId: record.id }))
      setModal('history')
    } catch (error) {
      notify(errorText(error), 'error')
    }
  }

  const openZaloTool = async (tool: ZaloTool) => {
    try {
      await invoke('open_zalo_tool', { tool })
    } catch (error) {
      notify(errorText(error), 'error')
    }
  }

  const openRecordLookup = (record: LookupRecord) => {
    setSelected(record)
    setActiveSite(module)
    const input = {
      module,
      subjectKey: record.subject_key,
      subjectName: record.subject_name ?? null,
      birthDate: record.birth_date ?? null,
    }
    window.setTimeout(() => { void invoke('fill_lookup_form', { input }).catch(() => undefined) }, 900)
    window.setTimeout(() => { void invoke('fill_lookup_form', { input }).catch(() => undefined) }, 2200)
  }

  const statusLabel = (status: string) => status === 'done' ? 'Hoàn tất' : status === 'retry' ? 'Thử lại' : 'Đang chờ'

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-mark">W</div>
          <div><strong>WELLCOM</strong><span>Lookup workspace</span></div>
        </div>

        <div className="nav-section-label">CÔNG CỤ DỮ LIỆU</div>
        <nav className="module-nav" aria-label="Công cụ tra cứu">
          {MODULES.map((item) => {
            const Icon = item.icon
            return <button className={`nav-button ${!activeSite && module === item.id ? 'active' : ''}`} key={item.id} onClick={() => selectModule(item.id)}>
              <Icon size={18} strokeWidth={1.9} /><span>{item.title}</span><ChevronRight className="nav-chevron" size={15} />
            </button>
          })}
        </nav>

        <div className="nav-section-label sites-label">MỞ TRONG APP</div>
        <nav className="module-nav" aria-label="Trang web">
          {SITES.map((item) => {
            const Icon = item.icon
            return <button className={`nav-button site-nav-button ${activeSite === item.id ? 'active' : ''}`} key={item.id} onClick={() => selectSite(item.id)}>
              <Icon size={18} strokeWidth={1.9} /><span>{item.title}</span><span className="site-dot" />
            </button>
          })}
        </nav>

        <div className="sidebar-footer">
          <div className="privacy-icon"><ShieldCheck size={16} /></div>
          <div><strong>Dữ liệu lưu cục bộ</strong><span>Phiên web tách riêng theo trang</span></div>
        </div>
      </aside>

      <main className="main-panel">
        <header className="topbar">
          <div className="breadcrumb">
            <span className="crumb-muted">WELLCOM</span><ChevronRight size={14} />
            <span>{activeSite ? currentSite?.title : currentModule.title}</span>
            {activeSite && <span className="secure-pill"><span />Đăng nhập được lưu</span>}
          </div>
          <div className="top-actions">
            {selected && <button className="copy-chip" onClick={() => void copyText(selected.subject_key)} title="Sao chép mã đang chọn"><Copy size={14} /><span>{selected.subject_key}</span></button>}
            {activeSite && <button className="icon-button" title="Tải lại trang" onClick={() => void invoke('reload_site', { siteId: activeSite }).catch((error) => notify(errorText(error), 'error'))}><RefreshCw size={16} /></button>}
            {!activeSite && <button className="icon-button" title="Làm mới dữ liệu" onClick={() => void refresh()}><RefreshCw size={16} /></button>}
            <div className="user-avatar">W</div>
          </div>
        </header>

        <div className={activeSite ? 'content-area site-content' : 'content-area'}>
          {activeSite ? <>
            <div className="site-toolbar">
              <div className="site-address"><div className="secure-lock"><ShieldCheck size={15} /></div><span>{currentSite?.subtitle}</span><span className="site-address-hint">Phiên đăng nhập được giữ riêng trong app này</span></div>
              <div className="site-toolbar-actions">
                {activeSite === 'zalo' && zaloToolsAvailable && <div className="zalo-tools">{ZALO_TOOLS.map((tool) => { const Icon = tool.icon; return <button className="text-button" key={tool.id} onClick={() => void openZaloTool(tool.id)}><Icon size={14} />{tool.label}</button> })}</div>}
                <button className="text-button" onClick={() => { setActiveSite(null); }}><Activity size={15} />Quay lại dữ liệu</button>
              </div>
            </div>
            <div ref={webAreaRef} className="web-area" aria-label={`${currentSite?.title ?? 'Trang web'} đang mở`} />
          </> : <>
            <section className="page-heading">
              <div>
                <div className="eyebrow"><span className="eyebrow-dot" />WORKSPACE / LOOKUP</div>
                <h1>{currentModule.title}</h1>
                <p>{currentModule.description}</p>
              </div>
              <button className="primary-button" onClick={() => { setKeyInput(''); setNameInput(''); setBirthInput(''); setModal('add') }}><Plus size={16} />Thêm mã</button>
            </section>

            <section className="metric-row">
              <Metric icon={Database} label="Tổng hồ sơ" value={stats.total} accent="blue" />
              <Metric icon={Clock3} label="Đang chờ" value={stats.pending} accent="amber" />
              <Metric icon={CircleAlert} label="Thử lại" value={stats.retry} accent="rose" />
              <Metric icon={Check} label="Hoàn tất" value={stats.done} accent="green" />
            </section>

            <section className="records-card">
              <div className="records-toolbar">
                <div className="records-title"><h2>Danh sách hồ sơ</h2><span>{filteredRecords.length} bản ghi</span></div>
                <div className="record-actions">
                  <label className="search-box"><Search size={15} /><input value={searchText} onChange={(event) => setSearchText(event.target.value)} placeholder="Tìm mã, tên, kết quả..." /></label>
                  <button className="secondary-button" disabled={busy} onClick={() => void importWorkbook()}><ArrowDownToLine size={15} />Nhập Excel</button>
                  <button className="secondary-button" disabled={busy} onClick={() => void importLegacyDatabase()}><Database size={15} />Nhập DB cũ</button>
                  <button className="secondary-button export-button" disabled={busy} onClick={() => void exportWorkbook()}><ArrowUpFromLine size={15} />Xuất Excel</button>
                </div>
              </div>

              <div className="table-wrap">
                <table>
                  <thead><tr>
                    <th className="key-col">MÃ TRA CỨU</th>
                    {module !== 'mst' && <th>{module === 'gdt' ? 'TÊN KHÁCH HÀNG' : 'HỌ TÊN'}</th>}
                    {module === 'bhyt' && <th>NGÀY SINH</th>}
                    <th>KẾT QUẢ{module === 'bhyt' ? ' LẦN 1' : ''}</th>
                    {module === 'bhyt' && <th>KẾT QUẢ LẦN 2</th>}
                    <th>TRẠNG THÁI</th><th>NGÀY LẤY KQ</th><th className="actions-col">THAO TÁC</th>
                  </tr></thead>
                  <tbody>
                    {filteredRecords.map((record) => <tr key={record.id} className={selected?.id === record.id ? 'selected-row' : ''} onClick={() => setSelected(record)}>
                      <td className="key-cell"><button className="key-copy" title="Sao chép mã" onClick={(event) => { event.stopPropagation(); void copyText(record.subject_key) }}><Copy size={13} /></button><span>{record.subject_key}</span></td>
                      {module !== 'mst' && <td className="secondary-cell">{record.subject_name || '—'}</td>}
                      {module === 'bhyt' && <td className="secondary-cell">{record.birth_date || '—'}</td>}
                      <td className="result-cell" title={record.result_primary || undefined}>{record.result_primary || <span className="empty-result">Chưa có kết quả</span>}</td>
                      {module === 'bhyt' && <td className="result-cell" title={record.result_secondary || undefined}>{record.result_secondary || '—'}</td>}
                      <td><span className={`status-badge status-${record.status}`}><span />{statusLabel(record.status)}</span></td>
                      <td className="date-cell">{record.fetched_at || '—'}</td>
                      <td className="row-actions" onClick={(event) => event.stopPropagation()}>
                        <button className="row-action-button" title="Mở trang và điền mã tra cứu" onClick={() => openRecordLookup(record)}><ExternalLink size={15} /></button>
                        <button className="row-action-button" title="Nhập hoặc sửa kết quả" onClick={() => openResult(record)}><ArrowDownToLine size={15} /></button>
                        <button className="row-action-button" title="Lịch sử" onClick={() => void showHistory(record)}><History size={15} /></button>
                        {record.status === 'done' && <button className="row-action-button retry-action" title="Đưa về thử lại" onClick={() => void markRetry(record)}><RefreshCw size={14} /></button>}
                      </td>
                    </tr>)}
                    {filteredRecords.length === 0 && <tr><td colSpan={module === 'bhyt' ? 8 : module === 'gdt' ? 6 : 5} className="empty-state">
                      <div className="empty-icon"><FileSearch size={23} /></div><strong>{searchText ? 'Không tìm thấy hồ sơ' : 'Chưa có hồ sơ'}</strong>
                      <span>{searchText ? 'Thử từ khóa khác.' : 'Nhập Excel, database cũ hoặc thêm mã đầu tiên.'}</span>
                    </td></tr>}
                  </tbody>
                </table>
              </div>
              <div className="table-footer"><span><span className="live-dot" />SQLite cục bộ</span><span>Nhấn nút <strong>↧</strong> để nhập kết quả lấy từ website</span></div>
            </section>

            <div className="manual-note"><ShieldCheck size={15} /><span>CAPTCHA cần được hoàn thành trực tiếp trên trang tra cứu. Lưu kết quả thủ công từ nút <strong>Nhập hoặc sửa kết quả</strong>.</span></div>
            <div ref={webAreaRef} className="web-area hidden-web-area" aria-hidden="true" />
          </>}
        </div>
      </main>

      {modal && <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setModal(null) }}>
        <section className="modal-card">
          <div className="modal-head"><div><div className="modal-eyebrow">{modal === 'history' ? 'TRA CỨU' : currentModule.short}</div><h2>{modal === 'add' ? 'Thêm hồ sơ' : modal === 'result' ? 'Lưu kết quả' : 'Lịch sử tra cứu'}</h2></div><button className="icon-button" onClick={() => setModal(null)}><X size={17} /></button></div>
          {modal === 'add' && <form onSubmit={(event) => void addRecord(event)} className="modal-form">
            <label>Mã tra cứu<input autoFocus value={keyInput} onChange={(event) => setKeyInput(event.target.value)} placeholder={module === 'gdt' ? 'Mã số thuế' : module === 'bhyt' ? 'Mã thẻ BHYT' : 'ID hoặc CCCD'} /></label>
            {module === 'bhyt' && <><label>Họ và tên<input value={nameInput} onChange={(event) => setNameInput(event.target.value)} placeholder="Họ và tên trên thẻ" /></label><label>Ngày sinh<input value={birthInput} onChange={(event) => setBirthInput(event.target.value)} placeholder="dd/mm/yyyy" /></label></>}
            <p className="form-help">Hồ sơ mới sẽ được thêm vào hàng đợi ở trạng thái đang chờ.</p>
            <div className="modal-actions"><button type="button" className="secondary-button" onClick={() => setModal(null)}>Hủy</button><button className="primary-button" disabled={busy || !keyInput.trim()}><Plus size={15} />Thêm</button></div>
          </form>}
          {modal === 'result' && selected && <form onSubmit={(event) => void saveResult(event)} className="modal-form">
            <div className="selected-key"><span>MÃ TRA CỨU</span><code>{selected.subject_key}</code><button type="button" className="key-copy" onClick={() => void copyText(selected.subject_key)}><Copy size={14} />Sao chép</button></div>
            <label>{module === 'gdt' ? 'MST đầu ra / kết quả' : module === 'bhyt' ? 'Kết quả lần 1' : 'Kết quả'}<textarea autoFocus value={resultInput} onChange={(event) => setResultInput(event.target.value)} rows={3} placeholder="Dán kết quả từ trang tra cứu" /></label>
            {module === 'bhyt' && <label>Kết quả lần 2<textarea value={result2Input} onChange={(event) => setResult2Input(event.target.value)} rows={3} placeholder="Tùy chọn" /></label>}
            {module === 'gdt' && <label>Thông tin phụ<textarea value={extraInput} onChange={(event) => setExtraInput(event.target.value)} rows={2} placeholder="Tùy chọn" /></label>}
            <p className="form-help">Khi lưu, trạng thái chuyển sang hoàn tất và bản ghi lịch sử được tạo.</p>
            <div className="modal-actions"><button type="button" className="secondary-button" onClick={() => setModal(null)}>Hủy</button><button className="primary-button" disabled={busy || !resultInput.trim()}><Check size={15} />Lưu kết quả</button></div>
          </form>}
          {modal === 'history' && selected && <div className="history-list">
            {history.length === 0 ? <div className="history-empty">Chưa lưu kết quả nào cho mã <strong>{selected.subject_key}</strong>.</div> : history.map((item) => <article className="history-item" key={item.attempt_no}><div className="history-item-top"><strong>Lần {item.attempt_no}</strong><time>{item.fetched_at}</time></div><p>{item.result_primary || '—'}</p>{item.result_secondary && <p className="history-secondary">Lần 2: {item.result_secondary}</p>}{item.extra_info && <p className="history-secondary">{item.extra_info}</p>}</article>)}
            <div className="modal-actions"><button className="secondary-button" onClick={() => setModal(null)}>Đóng</button><button className="primary-button" onClick={() => openResult(selected)}><ArrowDownToLine size={15} />Cập nhật kết quả</button></div>
          </div>}
        </section>
      </div>}

      {toast && <div className={`toast toast-${toast.kind}`}><div>{toast.kind === 'success' ? <Check size={16} /> : <CircleAlert size={16} />}</div><span>{toast.text}</span><button onClick={() => setToast(null)}><X size={14} /></button></div>}
      {busy && <div className="busy-indicator"><LoaderCircle size={15} />Đang xử lý</div>}
    </div>
  )
}

function Metric({ icon: Icon, label, value, accent }: { icon: typeof Database; label: string; value: number; accent: string }) {
  return <div className={`metric-card metric-${accent}`}><div className="metric-icon"><Icon size={17} /></div><div className="metric-copy"><span>{label}</span><strong>{value.toLocaleString('vi-VN')}</strong></div><div className="metric-spark" /></div>
}

export default App
