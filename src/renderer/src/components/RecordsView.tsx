import { useCallback, useEffect, useMemo, useRef, useState, type ReactElement } from 'react'
import {
  createColumnHelper,
  flexRender,
  getCoreRowModel,
  getSortedRowModel,
  useReactTable,
  type SortingState
} from '@tanstack/react-table'
import { useVirtualizer } from '@tanstack/react-virtual'
import {
  ArrowUpDown,
  Bookmark,
  Download,
  FileSpreadsheet,
  Filter,
  FolderKanban,
  Plus,
  RotateCcw,
  Save,
  Search,
  Star,
  Trash2,
  X
} from 'lucide-react'
import type {
  ContractFilter,
  ContractStatus,
  ContractSummary,
  FilterFacetOptions,
  SavedFilterRecord
} from '@shared/types'
import { formatMoney } from '../lib/format'
import { CopyButton } from './CopyButton'

interface RecordsViewProps {
  mode: 'all' | 'potential'
  dataVersion: number
  selectedSoHd: string | null
  onSelectContract: (soHd: string) => void
  onNavigateImport: () => void
  onNavigateRecords: () => void
  onPotentialChanged: () => void
}

const EMPTY_FILTER: ContractFilter = {
  search: '',
  batchId: null,
  dpdMin: null,
  dpdMax: null,
  tongNoMin: null,
  tongNoMax: null,
  khuVuc: null,
  port: null,
  nganHang: null,
  tinhTrangTacDong: null,
  status: 'all'
}

const columnHelper = createColumnHelper<ContractSummary>()

export function RecordsView({
  mode,
  dataVersion,
  selectedSoHd,
  onSelectContract,
  onNavigateImport,
  onNavigateRecords,
  onPotentialChanged
}: RecordsViewProps): ReactElement {
  const [filter, setFilter] = useState<ContractFilter>({
    ...EMPTY_FILTER,
    onlyPotential: mode === 'potential'
  })
  const [searchInput, setSearchInput] = useState('')
  const [showFilters, setShowFilters] = useState(true)
  const [contracts, setContracts] = useState<ContractSummary[]>([])
  const [facets, setFacets] = useState<FilterFacetOptions>({
    batches: [],
    khuVuc: [],
    port: [],
    nganHang: [],
    tinhTrangTacDong: [],
    potentialCount: 0
  })
  const [savedFilters, setSavedFilters] = useState<SavedFilterRecord[]>([])
  const [savingFilterName, setSavingFilterName] = useState('')
  const [showSaveFilterBox, setShowSaveFilterBox] = useState(false)
  const [loading, setLoading] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [statusMessage, setStatusMessage] = useState<string | null>(null)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [sorting, setSorting] = useState<SortingState>([])
  const [mstVersion, setMstVersion] = useState(0)
  useEffect(() => {
    // A search can now match the CC NEW result. Refresh when a new MST is saved.
    if (!filter.search?.trim()) return
    return window.api.onMstChanged(() => setMstVersion(version => version + 1))
  }, [filter.search])

  const tableContainerRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setFilter((prev) => (prev.search === searchInput ? prev : { ...prev, search: searchInput }))
    }, 200)
    return () => window.clearTimeout(timer)
  }, [searchInput])

  const loadFacetsAndSaved = useCallback(async () => {
    try {
      const [f, sf] = await Promise.all([
        window.api.getFilterFacets(),
        window.api.listSavedFilters()
      ])
      setFacets(f)
      setSavedFilters(sf)
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Không tải được bộ lọc.')
    }
  }, [])

  useEffect(() => {
    void loadFacetsAndSaved()
  }, [dataVersion, loadFacetsAndSaved])

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setErrorMessage(null)
    window.api
      .listContracts({ ...filter, onlyPotential: mode === 'potential' })
      .then((rows) => {
        if (!cancelled) {
          setContracts(rows)
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setErrorMessage(err instanceof Error ? err.message : 'Không tải được danh sách hồ sơ.')
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [filter, dataVersion, mstVersion, mode])

  const kpi = useMemo(() => {
    let activeCount = 0
    let missingCount = 0
    let totalDebt = 0
    for (const c of contracts) {
      if (c.status === 'dang_xu_ly') activeCount++
      else missingCount++
      if (c.tongNo !== null) totalDebt += c.tongNo
    }
    return { total: contracts.length, activeCount, missingCount, totalDebt }
  }, [contracts])

  const handleTogglePotential = useCallback(
    async (soHd: string, nextVal: boolean): Promise<void> => {
      try {
        await window.api.setPotentialContract({ soHd, isPotential: nextVal })
        setStatusMessage(
          nextVal
            ? `Đã thêm ${soHd} vào Danh sách tiềm năng.`
            : `Đã bỏ ${soHd} khỏi Danh sách tiềm năng.`
        )
        onPotentialChanged()
      } catch (err) {
        setErrorMessage(
          err instanceof Error ? err.message : 'Không cập nhật được danh sách tiềm năng.'
        )
      }
    },
    [onPotentialChanged]
  )

  const columns = useMemo(
    () => [
      columnHelper.accessor('isPotential', {
        id: 'potential',
        header: 'Tiềm năng',
        size: 122,
        cell: (info) => {
          const item = info.row.original
          const active = info.getValue()
          if (mode === 'potential') {
            return (
              <button
                type="button"
                aria-label={`Bỏ ${item.soHd} khỏi danh sách tiềm năng`}
                onClick={(e) => {
                  e.stopPropagation()
                  void handleTogglePotential(item.soHd, false)
                }}
                className="inline-flex items-center gap-1 rounded-md border border-border bg-background px-2 py-1 text-[11px] font-medium text-muted-foreground transition-colors hover:border-red-200 hover:bg-red-50 hover:text-destructive"
              >
                <X className="h-3 w-3 shrink-0" aria-hidden="true" />
                <span>Bỏ chọn</span>
              </button>
            )
          }
          return (
            <button
              type="button"
              aria-label={
                active
                  ? `Bỏ ${item.soHd} khỏi danh sách tiềm năng`
                  : `Thêm ${item.soHd} vào danh sách tiềm năng`
              }
              onClick={(e) => {
                e.stopPropagation()
                void handleTogglePotential(item.soHd, !active)
              }}
              className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium transition-colors ${
                active
                  ? 'bg-emerald-50 text-accent ring-1 ring-inset ring-emerald-200 hover:bg-emerald-100'
                  : 'border border-border bg-background text-foreground hover:border-primary hover:bg-primary/5 hover:text-primary'
              }`}
            >
              {active ? (
                <>
                  <Star className="h-3 w-3 shrink-0 fill-current" aria-hidden="true" />
                  <span>Đã thêm</span>
                </>
              ) : (
                <>
                  <Plus className="h-3 w-3 shrink-0" aria-hidden="true" />
                  <span>Thêm</span>
                </>
              )}
            </button>
          )
        }
      }),
      columnHelper.accessor('soHd', {
        header: 'Số HĐ',
        size: 155,
        cell: (info) => (
          <span className="inline-flex w-full items-center justify-between gap-1">
            <span className="truncate font-medium text-primary tabular-nums">{info.getValue()}</span>
            <CopyButton value={info.getValue()} label="Số HĐ" />
          </span>
        )
      }),
      columnHelper.accessor('tenKh', {
        header: 'Tên khách hàng',
        size: 205,
        cell: (info) => (
          <span className="inline-flex w-full items-center justify-between gap-1">
            <span className="truncate font-medium text-foreground">{info.getValue() || '—'}</span>
            <CopyButton value={info.getValue()} label="Tên khách hàng" />
          </span>
        )
      }),
      columnHelper.accessor('sdtKh', {
        header: 'SĐT KH',
        size: 135,
        cell: (info) => (
          <span className="inline-flex w-full items-center justify-between gap-1">
            <span className="truncate tabular-nums">{info.getValue() || '—'}</span>
            <CopyButton value={info.getValue()} label="SĐT KH" />
          </span>
        )
      }),
      columnHelper.accessor('tongNo', {
        header: 'Tổng nợ',
        size: 135,
        cell: (info) => (
          <span className="block text-right font-medium tabular-nums">
            {formatMoney(info.getValue())}
          </span>
        )
      }),
      columnHelper.accessor('dpd', {
        header: 'DPD',
        size: 76,
        cell: (info) => {
          const val = info.getValue()
          return <span className="block text-right tabular-nums">{val ?? '—'}</span>
        }
      }),
      columnHelper.accessor('nganHang', {
        header: 'Ngân hàng',
        size: 120,
        cell: (info) => <span className="truncate">{info.getValue() || '—'}</span>
      }),
      columnHelper.accessor('port', {
        header: 'Port',
        size: 100,
        cell: (info) => <span className="truncate">{info.getValue() || '—'}</span>
      }),
      columnHelper.accessor('khuVuc', {
        header: 'Khu vực',
        size: 115,
        cell: (info) => <span className="truncate">{info.getValue() || '—'}</span>
      }),
      columnHelper.accessor('tinhTrangTacDong', {
        header: 'Tình trạng TĐ',
        size: 150,
        cell: (info) => <span className="truncate">{info.getValue() || '—'}</span>
      }),
      columnHelper.accessor('status', {
        header: 'Trạng thái',
        size: 150,
        cell: (info) => {
          const isActive = info.getValue() === 'dang_xu_ly'
          return (
            <span
              className={`inline-flex items-center whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ${
                isActive
                  ? 'bg-emerald-50 text-emerald-800 ring-1 ring-inset ring-emerald-200'
                  : 'bg-slate-100 text-slate-700 ring-1 ring-inset ring-slate-300'
              }`}
            >
              {isActive ? 'Đang xử lý' : 'Ngoài đợt mới'}
            </span>
          )
        }
      }),
      columnHelper.accessor('lastBatchLabel', {
        header: 'Đợt gần nhất',
        size: 120,
        cell: (info) => (
          <span className="truncate text-xs text-muted-foreground">{info.getValue() || '—'}</span>
        )
      })
    ],
    [handleTogglePotential, mode]
  )

  const table = useReactTable({
    data: contracts,
    columns,
    state: { sorting },
    onSortingChange: setSorting,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel()
  })

  const { rows } = table.getRowModel()

  const rowVirtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => tableContainerRef.current,
    estimateSize: () => 40,
    overscan: 12
  })

  const handleResetFilters = (): void => {
    setSearchInput('')
    setFilter({ ...EMPTY_FILTER, onlyPotential: mode === 'potential' })
  }

  const handleSaveFilter = async (): Promise<void> => {
    const trimmed = savingFilterName.trim()
    if (!trimmed) return
    try {
      const saved = await window.api.saveFilter({ name: trimmed, filter })
      setSavedFilters((prev) => [saved, ...prev])
      setSavingFilterName('')
      setShowSaveFilterBox(false)
      setStatusMessage(`Đã lưu bộ lọc "${saved.name}".`)
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Không lưu được bộ lọc.')
    }
  }

  const handleDeleteSavedFilter = async (id: number): Promise<void> => {
    try {
      await window.api.deleteSavedFilter(id)
      setSavedFilters((prev) => prev.filter((item) => item.id !== id))
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Không xóa được bộ lọc.')
    }
  }

  const handleApplySavedFilter = (saved: SavedFilterRecord): void => {
    setSearchInput(saved.filter.search ?? '')
    setFilter({ ...EMPTY_FILTER, ...saved.filter, onlyPotential: mode === 'potential' })
  }

  const handleExport = async (): Promise<void> => {
    setExporting(true)
    setErrorMessage(null)
    setStatusMessage(null)
    try {
      const res = await window.api.exportFilteredContracts({
        ...filter,
        onlyPotential: mode === 'potential'
      })
      if (!res.canceled) {
        setStatusMessage(`Đã xuất ${res.rowCount ?? 0} hồ sơ ra tệp Excel.`)
      }
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Xuất Excel thất bại.')
    } finally {
      setExporting(false)
    }
  }

  const parseOptionalNumber = (raw: string): number | null => {
    const t = raw.trim()
    if (!t) return null
    const n = Number(t)
    return Number.isFinite(n) ? n : null
  }

  const totalWidth = table.getAllColumns().reduce((acc, col) => acc + col.getSize(), 0)

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-card px-4 py-3">
        <div className="flex min-w-[260px] flex-1 items-center gap-2">
          <div className="relative max-w-md flex-1">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden="true"
            />
            <label htmlFor="records-search" className="sr-only">
              Tìm kiếm theo số hợp đồng, tên khách hàng, SĐT hoặc CCCD
            </label>
            <input
              id="records-search"
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Tìm số HĐ, tên KH, SĐT, CCCD..."
              className="w-full rounded-lg border border-border bg-background py-2 pl-9 pr-8 text-sm text-foreground placeholder:text-muted-foreground focus:border-primary"
            />
            {searchInput && (
              <button
                type="button"
                aria-label="Xóa từ khóa tìm kiếm"
                onClick={() => setSearchInput('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={() => setShowFilters((v) => !v)}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium transition-colors duration-150 ${
              showFilters
                ? 'border-primary bg-muted text-foreground'
                : 'border-border bg-card text-foreground hover:bg-muted'
            }`}
          >
            <Filter className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Bộ lọc</span>
          </button>

          <button
            type="button"
            onClick={handleResetFilters}
            className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-card px-3 py-2 text-xs font-medium text-muted-foreground transition-colors duration-150 hover:bg-muted hover:text-foreground"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Đặt lại</span>
          </button>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowSaveFilterBox((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-card px-3 py-2 text-xs font-medium text-foreground transition-colors duration-150 hover:bg-muted"
          >
            <Save className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Lưu bộ lọc</span>
          </button>

          <button
            type="button"
            disabled={exporting || contracts.length === 0}
            onClick={() => void handleExport()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3.5 py-2 text-xs font-medium text-primary-foreground transition-colors duration-150 hover:bg-primary-hover disabled:opacity-50"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{exporting ? 'Đang xuất...' : 'Xuất Excel'}</span>
          </button>
        </div>
      </header>

      {showSaveFilterBox && (
        <div className="flex flex-wrap items-center gap-2 border-b border-border bg-muted/60 px-4 py-2">
          <label htmlFor="save-filter-name" className="text-xs font-medium text-foreground">
            Tên bộ lọc:
          </label>
          <input
            id="save-filter-name"
            type="text"
            value={savingFilterName}
            onChange={(e) => setSavingFilterName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void handleSaveFilter()
            }}
            placeholder="VD: DPD > 90 miền Nam"
            className="w-64 rounded border border-border bg-card px-2.5 py-1 text-xs text-foreground"
          />
          <button
            type="button"
            onClick={() => void handleSaveFilter()}
            className="rounded bg-primary px-3 py-1 text-xs font-medium text-primary-foreground hover:bg-primary-hover"
          >
            Lưu
          </button>
          <button
            type="button"
            onClick={() => setShowSaveFilterBox(false)}
            className="rounded px-2 py-1 text-xs text-muted-foreground hover:bg-muted"
          >
            Hủy
          </button>
        </div>
      )}

      {savedFilters.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 border-b border-border bg-card px-4 py-2">
          <span className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground">
            <Bookmark className="h-3.5 w-3.5" aria-hidden="true" />
            Đã lưu:
          </span>
          {savedFilters.map((sf) => (
            <div
              key={sf.id}
              className="inline-flex items-center rounded-md border border-border bg-background text-xs"
            >
              <button
                type="button"
                onClick={() => handleApplySavedFilter(sf)}
                className="px-2 py-1 font-medium text-foreground hover:bg-muted"
              >
                {sf.name}
              </button>
              <button
                type="button"
                aria-label={`Xóa bộ lọc ${sf.name}`}
                onClick={() => void handleDeleteSavedFilter(sf.id)}
                className="border-l border-border px-1.5 py-1 text-muted-foreground hover:bg-red-50 hover:text-destructive"
              >
                <Trash2 className="h-3 w-3" aria-hidden="true" />
              </button>
            </div>
          ))}
        </div>
      )}

      {showFilters && (
        <section
          aria-label="Bộ lọc nhiều điều kiện"
          className="grid grid-cols-2 gap-2 border-b border-border bg-card px-4 py-2.5 md:grid-cols-4 xl:grid-cols-8"
        >
          <div>
            <label htmlFor="f-batch" className="mb-0.5 block text-[11px] font-medium text-muted-foreground">
              Đợt nhập
            </label>
            <select
              id="f-batch"
              value={filter.batchId ?? ''}
              onChange={(e) =>
                setFilter((prev) => ({
                  ...prev,
                  batchId: e.target.value ? Number(e.target.value) : null
                }))
              }
              className="w-full rounded border border-border bg-background px-2 py-1.5 text-xs text-foreground"
            >
              <option value="">Tất cả các đợt</option>
              {facets.batches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.label} ({b.rowCount})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="f-status" className="mb-0.5 block text-[11px] font-medium text-muted-foreground">
              Trạng thái hồ sơ
            </label>
            <select
              id="f-status"
              value={filter.status ?? 'all'}
              onChange={(e) =>
                setFilter((prev) => ({
                  ...prev,
                  status: e.target.value as ContractStatus | 'all'
                }))
              }
              className="w-full rounded border border-border bg-background px-2 py-1.5 text-xs text-foreground"
            >
              <option value="all">Tất cả</option>
              <option value="dang_xu_ly">Đang xử lý</option>
              <option value="khong_con_trong_dot_moi">Không còn trong đợt mới</option>
            </select>
          </div>

          <div>
            <label htmlFor="f-bank" className="mb-0.5 block text-[11px] font-medium text-muted-foreground">
              Ngân hàng
            </label>
            <select
              id="f-bank"
              value={filter.nganHang ?? ''}
              onChange={(e) =>
                setFilter((prev) => ({ ...prev, nganHang: e.target.value || null }))
              }
              className="w-full rounded border border-border bg-background px-2 py-1.5 text-xs text-foreground"
            >
              <option value="">Tất cả</option>
              {facets.nganHang.map((v) => (
                <option key={v} value={v}>
                  {v}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="f-port" className="mb-0.5 block text-[11px] font-medium text-muted-foreground">
              Port
            </label>
            <select
              id="f-port"
              value={filter.port ?? ''}
              onChange={(e) => setFilter((prev) => ({ ...prev, port: e.target.value || null }))}
              className="w-full rounded border border-border bg-background px-2 py-1.5 text-xs text-foreground"
            >
              <option value="">Tất cả</option>
              {facets.port.map((v) => (
                <option key={v} value={v}>
                  {v}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="f-region" className="mb-0.5 block text-[11px] font-medium text-muted-foreground">
              Khu vực
            </label>
            <select
              id="f-region"
              value={filter.khuVuc ?? ''}
              onChange={(e) => setFilter((prev) => ({ ...prev, khuVuc: e.target.value || null }))}
              className="w-full rounded border border-border bg-background px-2 py-1.5 text-xs text-foreground"
            >
              <option value="">Tất cả</option>
              {facets.khuVuc.map((v) => (
                <option key={v} value={v}>
                  {v}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="f-action-status"
              className="mb-0.5 block text-[11px] font-medium text-muted-foreground"
            >
              Tình trạng TĐ
            </label>
            <select
              id="f-action-status"
              value={filter.tinhTrangTacDong ?? ''}
              onChange={(e) =>
                setFilter((prev) => ({ ...prev, tinhTrangTacDong: e.target.value || null }))
              }
              className="w-full rounded border border-border bg-background px-2 py-1.5 text-xs text-foreground"
            >
              <option value="">Tất cả</option>
              {facets.tinhTrangTacDong.map((v) => (
                <option key={v} value={v}>
                  {v}
                </option>
              ))}
            </select>
          </div>

          <div>
            <span className="mb-0.5 block text-[11px] font-medium text-muted-foreground">
              Khoảng DPD
            </span>
            <div className="flex items-center gap-1">
              <input
                aria-label="DPD tối thiểu"
                type="number"
                placeholder="Từ"
                value={filter.dpdMin ?? ''}
                onChange={(e) =>
                  setFilter((prev) => ({ ...prev, dpdMin: parseOptionalNumber(e.target.value) }))
                }
                className="w-full rounded border border-border bg-background px-2 py-1.5 text-xs text-foreground tabular-nums"
              />
              <input
                aria-label="DPD tối đa"
                type="number"
                placeholder="Đến"
                value={filter.dpdMax ?? ''}
                onChange={(e) =>
                  setFilter((prev) => ({ ...prev, dpdMax: parseOptionalNumber(e.target.value) }))
                }
                className="w-full rounded border border-border bg-background px-2 py-1.5 text-xs text-foreground tabular-nums"
              />
            </div>
          </div>

          <div>
            <span className="mb-0.5 block text-[11px] font-medium text-muted-foreground">
              Khoảng tổng nợ
            </span>
            <div className="flex items-center gap-1">
              <input
                aria-label="Tổng nợ tối thiểu"
                type="number"
                placeholder="Từ"
                value={filter.tongNoMin ?? ''}
                onChange={(e) =>
                  setFilter((prev) => ({
                    ...prev,
                    tongNoMin: parseOptionalNumber(e.target.value)
                  }))
                }
                className="w-full rounded border border-border bg-background px-2 py-1.5 text-xs text-foreground tabular-nums"
              />
              <input
                aria-label="Tổng nợ tối đa"
                type="number"
                placeholder="Đến"
                value={filter.tongNoMax ?? ''}
                onChange={(e) =>
                  setFilter((prev) => ({
                    ...prev,
                    tongNoMax: parseOptionalNumber(e.target.value)
                  }))
                }
                className="w-full rounded border border-border bg-background px-2 py-1.5 text-xs text-foreground tabular-nums"
              />
            </div>
          </div>
        </section>
      )}

      <div
        aria-live="polite"
        className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-background px-4 py-2 text-xs"
      >
        <div className="flex flex-wrap items-center gap-4">
          {mode === 'potential' && (
            <span className="inline-flex items-center gap-1 rounded bg-primary/10 px-2 py-0.5 font-semibold text-primary">
              <Star className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
              Danh sách tiềm năng
            </span>
          )}
          <span>
            Đang hiển thị:{' '}
            <strong className="font-semibold text-foreground tabular-nums">
              {kpi.total.toLocaleString('vi-VN')}
            </strong>{' '}
            hồ sơ
          </span>
          <span className="text-muted-foreground">
            Đang xử lý:{' '}
            <strong className="font-semibold text-accent tabular-nums">
              {kpi.activeCount.toLocaleString('vi-VN')}
            </strong>
          </span>
          <span className="text-muted-foreground">
            Ngoài đợt mới:{' '}
            <strong className="font-semibold text-foreground tabular-nums">
              {kpi.missingCount.toLocaleString('vi-VN')}
            </strong>
          </span>
          <span className="text-muted-foreground">
            Tổng dư nợ:{' '}
            <strong className="font-semibold text-foreground tabular-nums">
              {formatMoney(kpi.totalDebt)}
            </strong>
          </span>
        </div>

        <div className="flex items-center gap-3">
          {statusMessage && <span className="font-medium text-accent">{statusMessage}</span>}
          {errorMessage && <span className="font-medium text-destructive">{errorMessage}</span>}
        </div>
      </div>

      <div className="flex-1 overflow-hidden p-3">
        {facets.batches.length === 0 && !loading ? (
          <div className="flex h-full flex-col items-center justify-center rounded-xl border border-dashed border-border bg-card p-8 text-center">
            <FileSpreadsheet className="h-10 w-10 text-primary" aria-hidden="true" />
            <h2 className="mt-3 font-heading text-lg font-semibold text-foreground">
              Chưa có dữ liệu hồ sơ
            </h2>
            <p className="mt-1 max-w-md text-sm text-muted-foreground">
              Nhập tệp Excel ngân hàng gửi hàng tháng để bắt đầu quản lý, tra cứu và lưu lịch sử thay đổi theo đợt.
            </p>
            <button
              type="button"
              onClick={onNavigateImport}
              className="mt-4 inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary-hover"
            >
              <FileSpreadsheet className="h-4 w-4" aria-hidden="true" />
              <span>Nhập tệp Excel đầu tiên</span>
            </button>
          </div>
        ) : mode === 'potential' && facets.potentialCount === 0 && !loading ? (
          <div className="flex h-full flex-col items-center justify-center rounded-xl border border-dashed border-border bg-card p-8 text-center">
            <Star className="h-10 w-10 text-primary" aria-hidden="true" />
            <h2 className="mt-3 font-heading text-lg font-semibold text-foreground">
              Danh sách tiềm năng đang trống
            </h2>
            <p className="mt-1 max-w-md text-sm text-muted-foreground">
              Tại mục Hồ sơ, nhấn nút &ldquo;+ Thêm&rdquo; ở cột Tiềm năng trên từng dòng khách hàng (hoặc trong trang chi tiết khách hàng) để đưa vào danh sách này.
            </p>
            <button
              type="button"
              onClick={onNavigateRecords}
              className="mt-4 inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary-hover"
            >
              <FolderKanban className="h-4 w-4" aria-hidden="true" />
              <span>Mở danh sách Hồ sơ để chọn</span>
            </button>
          </div>
        ) : (
          <div
            ref={tableContainerRef}
            className="h-full overflow-auto rounded-lg border border-border bg-card"
          >
            <div style={{ minWidth: `${totalWidth}px` }}>
              <div
                role="row"
                className="sticky top-0 z-10 flex border-b border-border bg-muted text-xs font-semibold text-foreground"
              >
                {table.getFlatHeaders().map((header) => (
                  <button
                    key={header.id}
                    type="button"
                    onClick={header.column.getToggleSortingHandler()}
                    style={{ width: `${header.getSize()}px`, flex: `0 0 ${header.getSize()}px` }}
                    className="flex items-center justify-between gap-1 border-r border-border/60 px-2.5 py-2.5 text-left last:border-r-0 hover:bg-border/40"
                  >
                    <span className="truncate">
                      {flexRender(header.column.columnDef.header, header.getContext())}
                    </span>
                    <ArrowUpDown
                      className="h-3 w-3 shrink-0 text-muted-foreground"
                      aria-hidden="true"
                    />
                  </button>
                ))}
              </div>

              {loading ? (
                <div className="p-8 text-center text-sm text-muted-foreground">
                  Đang tải dữ liệu...
                </div>
              ) : rows.length === 0 ? (
                <div className="p-8 text-center text-sm text-muted-foreground">
                  Không có hồ sơ nào khớp với điều kiện lọc hiện tại.
                </div>
              ) : (
                <div
                  style={{
                    height: `${rowVirtualizer.getTotalSize()}px`,
                    position: 'relative'
                  }}
                >
                  {rowVirtualizer.getVirtualItems().map((virtualRow) => {
                    const row = rows[virtualRow.index]
                    const isSelected = row.original.soHd === selectedSoHd
                    return (
                      <div
                        key={row.id}
                        role="button"
                        tabIndex={0}
                        onClick={() => onSelectContract(row.original.soHd)}
                        onKeyDown={(e) => {
                          if (e.target !== e.currentTarget) return
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault()
                            onSelectContract(row.original.soHd)
                          }
                        }}
                        style={{
                          position: 'absolute',
                          top: 0,
                          left: 0,
                          width: '100%',
                          height: `${virtualRow.size}px`,
                          transform: `translateY(${virtualRow.start}px)`
                        }}
                        className={`flex items-center border-b border-border/70 text-xs transition-colors duration-150 ${
                          isSelected
                            ? 'bg-primary/10'
                            : virtualRow.index % 2 === 1
                              ? 'bg-background/50 hover:bg-muted/70'
                              : 'bg-card hover:bg-muted/70'
                        }`}
                      >
                        {row.getVisibleCells().map((cell) => (
                          <div
                            key={cell.id}
                            style={{
                              width: `${cell.column.getSize()}px`,
                              flex: `0 0 ${cell.column.getSize()}px`
                            }}
                            className="truncate border-r border-border/40 px-2.5 py-2 last:border-r-0"
                          >
                            {flexRender(cell.column.columnDef.cell, cell.getContext())}
                          </div>
                        ))}
                      </div>
                    )
                  })}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
