import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  Clock3,
  Database,
  LayoutDashboard,
  Loader2,
  Plus,
  RefreshCw,
  Save,
  ShieldCheck,
  Sparkles,
  Trash2,
  UploadCloud,
  Wand2,
} from 'lucide-react'

import { DatasetSelector } from '@/components/analytics/dataset-selector'
import { PageHeader } from '@/components/common/page-header'
import { DashboardWidgetCard } from '@/components/dashboards/dashboard-widget-card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Skeleton } from '@/components/ui/skeleton'
import { useAnalytics } from '@/context/analytics-context'
import { useNotifications } from '@/context/notification-context'
import { ApiError } from '@/lib/api'
import type {
  AnalyticsFilters,
  ChartSpec,
  ColumnMapping,
  DataVersion,
} from '@/lib/analytics'
import {
  deleteDashboard,
  fetchDashboard,
  fetchDashboards,
  generateDashboard,
  previewDashboard,
  saveDashboard,
  updateDashboard,
  type ComputedDashboardWidget,
  type DashboardBoard,
  type DashboardSummary,
  type DashboardWidget,
  type KpiSpec,
} from '@/lib/dashboards'
import { formatAnalysisTime, formatNumber } from '@/lib/format'
import { cn } from '@/lib/utils'

interface BoardSelection {
  version: DataVersion
  mapping: ColumnMapping
  filters: AnalyticsFilters
}

interface BoardMeta {
  filteredRows: number
  totalRows: number
  warnings: string[]
}

function measureLabel(chart: ChartSpec): string {
  if (chart.y === '__revenue__') return 'Revenue'
  if (chart.y === '__count__' || chart.aggregation === 'count') return 'Rows'
  return chart.y ?? 'Value'
}

/** The title the generator would give a chart, so edits can keep it in sync. */
function autoChartTitle(chart: ChartSpec, dateColumn?: string | null): string {
  const measure = measureLabel(chart)
  if (chart.type === 'histogram') return `Distribution of ${chart.x ?? 'values'}`
  if (chart.type === 'scatter') return `${chart.y ?? 'Y'} vs ${chart.x ?? 'X'}`
  if (chart.type === 'line' || chart.type === 'area') {
    return !dateColumn || chart.x === dateColumn
      ? `${measure} over time`
      : `${measure} by ${chart.x ?? 'category'}`
  }
  return `${measure} by ${chart.x ?? 'category'}`
}

function autoKpiTitle(spec: KpiSpec): string {
  const column = spec.column
  if (!column) return 'Rows'
  const label =
    column === '__revenue__' || column.toLowerCase() === 'revenue'
      ? 'revenue'
      : column
  if (spec.aggregation === 'sum') return `Total ${label}`
  if (spec.aggregation === 'avg') return `Average ${label}`
  if (spec.aggregation === 'count') return `Count of ${column}`
  if (spec.aggregation === 'distinct') return `Distinct ${column}`
  if (spec.aggregation === 'min') return `Minimum ${column}`
  return `Maximum ${column}`
}

function boardSignature(widgets: DashboardWidget[]): string {
  return JSON.stringify(
    widgets
      .map((widget) => ({
        id: widget.id,
        kind: widget.kind,
        kpi_id: widget.kpi_id,
        kpi: widget.kpi ?? null,
        chart: widget.chart,
      }))
      .sort((left, right) => left.id.localeCompare(right.id)),
  )
}

/** Recalculate whenever the selection changes too, not only the widget shapes. */
function previewKey(selection: BoardSelection | null, widgets: DashboardWidget[]): string {
  return [
    selection?.version ?? '',
    selection ? JSON.stringify(selection.mapping) : '',
    selection ? JSON.stringify(selection.filters) : '',
    boardSignature(widgets),
  ].join('|')
}

function filterLabels(filters: AnalyticsFilters): string[] {
  const labels: string[] = []
  if (filters.date) labels.push(`Date ${filters.date.start} to ${filters.date.end}`)
  for (const item of filters.categories) {
    labels.push(`${item.column}: ${item.values.slice(0, 3).join(', ')}`)
  }
  for (const item of filters.numeric) {
    labels.push(`${item.column}: ${item.min ?? 'any'}–${item.max ?? 'any'}`)
  }
  return labels
}

function messageFor(error: unknown, fallback: string): string {
  return error instanceof ApiError ? error.message : fallback
}

export function AiDashboardsPage() {
  const {
    datasets,
    selectedId,
    version,
    catalog,
    catalogLoading,
    catalogError,
    reloadCatalog,
    mapping,
    mappingConfirmed,
    filters,
    sessionExpired,
    setDashboardMode,
  } = useAnalytics()
  const { notify } = useNotifications()

  const effectiveMapping = mappingConfirmed && mapping ? mapping : catalog?.suggestions ?? null

  const [saved, setSaved] = useState<DashboardSummary[]>([])
  const [savedLoading, setSavedLoading] = useState(false)
  const [savedError, setSavedError] = useState<string | null>(null)
  const [savedNonce, setSavedNonce] = useState(0)

  const [activeId, setActiveId] = useState<number | null>(null)
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [widgets, setWidgets] = useState<DashboardWidget[]>([])
  const [computed, setComputed] = useState<ComputedDashboardWidget[]>([])
  const [selection, setSelection] = useState<BoardSelection | null>(null)
  const [meta, setMeta] = useState<BoardMeta | null>(null)
  const [lastCalculated, setLastCalculated] = useState<string | null>(null)
  const [analysisFailed, setAnalysisFailed] = useState(false)
  const [dirty, setDirty] = useState(false)

  const [generating, setGenerating] = useState(false)
  const [loadingBoard, setLoadingBoard] = useState(false)
  const [saving, setSaving] = useState(false)
  const [previewing, setPreviewing] = useState(false)
  const [previewError, setPreviewError] = useState<string | null>(null)
  const [previewNonce, setPreviewNonce] = useState(0)
  const [pageError, setPageError] = useState<string | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<DashboardSummary | null>(null)
  const [deleting, setDeleting] = useState(false)

  const previewSignature = useRef('')
  const lastVersion = useRef<DataVersion>(version)
  const boardState = useRef<{ selection: BoardSelection | null; widgetCount: number }>({
    selection: null,
    widgetCount: 0,
  })
  const computedById = useMemo(
    () => new Map(computed.map((entry) => [entry.config.id, entry])),
    [computed],
  )
  const activeFilters = useMemo(
    () => (selection ? filterLabels(selection.filters) : []),
    [selection],
  )

  const resetBoard = useCallback(() => {
    setActiveId(null)
    setName('')
    setWidgets([])
    setComputed([])
    setSelection(null)
    setMeta(null)
    setLastCalculated(null)
    setAnalysisFailed(false)
    setDirty(false)
    setPageError(null)
    setPreviewError(null)
    setPreviewing(false)
    previewSignature.current = ''
  }, [])

  const applyBoard = useCallback((board: DashboardBoard) => {
    const configs = board.widgets.map((widget) => widget.config)
    setName(board.name)
    setWidgets(configs)
    setComputed(board.widgets)
    setMeta({
      filteredRows: board.filtered_rows ?? board.total_rows,
      totalRows: board.total_rows,
      warnings: board.warnings ?? [],
    })
    if (board.mapping && board.filters) {
      setSelection({
        version: board.version,
        mapping: board.mapping,
        filters: board.filters,
      })
    }
    const savedSelection =
      board.mapping && board.filters
        ? { version: board.version, mapping: board.mapping, filters: board.filters }
        : null
    previewSignature.current = previewKey(savedSelection, configs)
    if (board.generated_at) setLastCalculated(board.generated_at)
  }, [])

  // A different dataset starts a fresh board; saved dashboards stay in the list
  // because they belong to the dataset, not the active version.
  useEffect(() => {
    resetBoard()
  }, [selectedId, resetBoard])

  useEffect(() => {
    boardState.current = { selection, widgetCount: widgets.length }
  }, [selection, widgets.length])

  // Switching Original/Cleaned keeps the layout and every customization, then
  // recalculates the same widgets against the new version. The board becomes a
  // draft because a saved dashboard keeps the version it was saved with.
  useEffect(() => {
    if (lastVersion.current === version) return
    lastVersion.current = version
    const { selection: current, widgetCount } = boardState.current
    if (!widgetCount || current?.version === version) return
    setDirty(true)
    setActiveId(null)
  }, [version])

  // Keep the board pointed at the mapping and version currently in the shared
  // analytics context, so the recalculation uses the right columns.
  useEffect(() => {
    if (!effectiveMapping) return
    setSelection((current) => {
      if (!current) return current
      if (current.version === version && current.mapping === effectiveMapping) {
        return current
      }
      return { ...current, version, mapping: effectiveMapping }
    })
  }, [version, effectiveMapping])

  const loadSaved = useCallback(async () => {
    if (!selectedId) {
      setSaved([])
      setSavedLoading(false)
      return
    }
    setSavedLoading(true)
    setSavedError(null)
    try {
      const result = await fetchDashboards(selectedId)
      setSaved(result.dashboards)
    } catch (error) {
      setSavedError(
        messageFor(
          error,
          'Saved dashboards could not be loaded. Is the backend running?',
        ),
      )
    } finally {
      setSavedLoading(false)
    }
  }, [selectedId])

  useEffect(() => {
    void loadSaved()
  }, [loadSaved, savedNonce])

  // Recalculate only when the data-affecting parts of a widget change. Titles,
  // visibility and width are applied locally without another backend call.
  useEffect(() => {
    if (!selectedId || !selection || widgets.length === 0) {
      setPreviewing(false)
      return
    }
    const signature = previewKey(selection, widgets)
    if (signature === previewSignature.current) return

    let cancelled = false
    setPreviewing(true)
    setPreviewError(null)
    const timer = window.setTimeout(() => {
      previewDashboard(
        selectedId,
        selection.version,
        selection.mapping,
        selection.filters,
        widgets,
      )
        .then((result) => {
          if (cancelled) return
          setComputed(result.widgets)
          setMeta({
            filteredRows: result.filtered_rows,
            totalRows: result.total_rows,
            warnings: result.warnings,
          })
          previewSignature.current = signature
          setAnalysisFailed(false)
          if (result.generated_at) setLastCalculated(result.generated_at)
        })
        .catch((error: unknown) => {
          if (cancelled) return
          setAnalysisFailed(true)
          setPreviewError(
            messageFor(
              error,
              'The edited widgets could not be recalculated. Try again.',
            ),
          )
        })
        .finally(() => {
          if (!cancelled) setPreviewing(false)
        })
    }, 380)

    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [widgets, selectedId, selection, previewNonce])

  const handleGenerate = async () => {
    if (!selectedId || !effectiveMapping || generating) return
    setGenerating(true)
    setPageError(null)
    setPreviewError(null)
    setAnalysisFailed(false)
    try {
      const result = await generateDashboard(
        selectedId,
        version,
        effectiveMapping,
        filters,
        description,
      )
      applyBoard(result)
      setActiveId(null)
      setSelection({ version, mapping: effectiveMapping, filters })
      setDirty(false)
    } catch (error) {
      setAnalysisFailed(true)
      setPageError(
        messageFor(
          error,
          'The dashboard could not be generated. Your data is unchanged — try again.',
        ),
      )
    } finally {
      setGenerating(false)
    }
  }

  const handleOpenSaved = async (item: DashboardSummary) => {
    if (!selectedId || loadingBoard) return
    setLoadingBoard(true)
    setPageError(null)
    setPreviewError(null)
    try {
      const board = await fetchDashboard(selectedId, item.id)
      applyBoard(board)
      if (!board.mapping || !board.filters) {
        if (!effectiveMapping) {
          throw new Error(
            'This dashboard has no saved column mapping and the dataset has no suggested mapping.',
          )
        }
        setSelection({
          version: board.version,
          mapping: effectiveMapping,
          filters,
        })
      }
      setActiveId(item.id)
      setDirty(false)
    } catch (error) {
      setPageError(
        messageFor(
          error,
          'This saved dashboard could not be opened. It may refer to columns that changed.',
        ),
      )
    } finally {
      setLoadingBoard(false)
    }
  }

  const handleSave = async () => {
    if (!selectedId || !selection || !widgets.length || saving) return
    const cleanName = name.trim()
    if (!cleanName) {
      setPageError('Give this dashboard a name before saving it.')
      return
    }
    setSaving(true)
    setPageError(null)
    try {
      const board =
        activeId === null
          ? await saveDashboard(
              selectedId,
              selection.version,
              selection.mapping,
              selection.filters,
              cleanName,
              widgets,
            )
          : await updateDashboard(selectedId, activeId, {
              name: cleanName,
              widgets,
            })
      applyBoard(board)
      setActiveId(board.id ?? activeId)
      setDirty(false)
      setSavedNonce((value) => value + 1)
      notify({
        type: 'success',
        title: activeId === null ? 'Dashboard saved' : 'Dashboard updated',
        message:
          'The layout is stored locally with this dataset and recalculates when you open it.',
        dedupeKey: 'dashboard-saved',
      })
    } catch (error) {
      setPageError(
        messageFor(error, 'The dashboard could not be saved. Try again.'),
      )
    } finally {
      setSaving(false)
    }
  }

  const confirmDelete = async () => {
    if (!deleteTarget || !selectedId || deleting) return
    setDeleting(true)
    try {
      await deleteDashboard(selectedId, deleteTarget.id)
      if (activeId === deleteTarget.id) resetBoard()
      setDeleteTarget(null)
      setSavedNonce((value) => value + 1)
      notify({
        type: 'success',
        title: 'Dashboard deleted',
        message: `${deleteTarget.name} was removed from this computer.`,
        dedupeKey: 'dashboard-deleted',
      })
    } catch (error) {
      notify({
        type: 'error',
        title: 'Dashboard could not be deleted',
        message: messageFor(error, 'Try again.'),
        dedupeKey: 'dashboard-delete-error',
      })
    } finally {
      setDeleting(false)
    }
  }

  const patchWidget = (id: string, patch: Partial<DashboardWidget>) => {
    setWidgets((current) =>
      current.map((widget) => {
        if (widget.id !== id) return widget
        const next = { ...widget, ...patch }
        // Rename a chart automatically when its metric or axis changes, unless
        // the title was edited by hand.
        if (patch.chart && widget.kind === 'chart' && widget.chart) {
          const generated = autoChartTitle(widget.chart, selection?.mapping.date)
          if (!widget.title.trim() || widget.title === generated) {
            next.title = autoChartTitle(patch.chart, selection?.mapping.date)
          }
        }
        // Same rule for KPI cards: keep an auto title in sync, never overwrite
        // a title the user typed by hand.
        if (patch.kpi && widget.kind === 'kpi') {
          const previousAuto = widget.kpi
            ? autoKpiTitle(widget.kpi)
            : computedById.get(widget.id)?.kpi?.label
          if (!widget.title.trim() || widget.title === previousAuto) {
            next.title = autoKpiTitle(patch.kpi)
          }
        }
        return next
      }),
    )
    setDirty(true)
  }

  const addWidget = (kind: 'kpi' | 'chart') => {
    if (!selection || !effectiveMapping) return
    const mapping = selection.mapping
    const suffix = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
    if (kind === 'kpi') {
      const hasRevenue = Boolean(
        mapping.revenue || (mapping.price && mapping.quantity),
      )
      const spec: KpiSpec = hasRevenue
        ? { column: '__revenue__', aggregation: 'sum', format: 'currency', decimals: 0 }
        : { column: null, aggregation: 'count', format: 'number', decimals: 0 }
      setWidgets((current) => [
        ...current,
        {
          id: `kpi:custom-${suffix}`,
          kind: 'kpi',
          title: autoKpiTitle(spec),
          visible: true,
          width: 'half',
          kpi_id: null,
          kpi: spec,
          chart: null,
        },
      ])
      setDirty(true)
      return
    }

    const x =
      mapping.category ?? mapping.product ?? mapping.location ?? mapping.date
    if (!x) {
      setPageError(
        'This dataset has no mapped category, product, location or date column to chart yet. Confirm the column roles on Analytics first.',
      )
      return
    }
    const chart: ChartSpec = {
      type: x === mapping.date ? 'line' : 'bar',
      x,
      y: mapping.revenue ? '__revenue__' : '__count__',
      aggregation: mapping.revenue ? 'sum' : 'count',
      group_by: null,
      sort: 'value_desc',
      limit: 10,
    }
    setWidgets((current) => [
      ...current,
      {
        id: `chart:custom-${suffix}`,
        kind: 'chart',
        title: autoChartTitle(chart, mapping.date),
        visible: true,
        width: 'half',
        kpi_id: null,
        chart,
      },
    ])
    setDirty(true)
  }

  const moveWidget = (index: number, direction: -1 | 1) => {
    setWidgets((current) => {
      const target = index + direction
      if (target < 0 || target >= current.length) return current
      const next = [...current]
      ;[next[index], next[target]] = [next[target], next[index]]
      return next
    })
    setDirty(true)
  }

  const removeWidget = (id: string) => {
    setWidgets((current) => current.filter((widget) => widget.id !== id))
    setDirty(true)
  }

  if (!datasets.length || !selectedId) {
    return (
      <div className="page-container space-y-5">
        <PageHeader
          title="AI Dashboards"
          description="Generate a starter dashboard from your own dataset, then edit the KPI cards and charts before saving it locally."
        />
        <Card>
          <CardContent className="flex flex-col items-center px-6 py-12 text-center">
            <span className="grid size-12 place-items-center rounded-2xl bg-primary-soft text-primary">
              {sessionExpired ? (
                <AlertTriangle className="size-6" />
              ) : (
                <LayoutDashboard className="size-6" />
              )}
            </span>
            <h3 className="mt-3 text-base font-semibold text-slate-900">
              {sessionExpired
                ? 'Dataset unavailable'
                : 'Upload a dataset to build a dashboard'}
            </h3>
            <p className="mt-1.5 max-w-md text-[12.5px] leading-relaxed text-muted-foreground">
              The generator chooses only KPI cards and charts your confirmed columns can
              calculate. Layouts are saved with the dataset on this computer, and nothing is
              sent to an AI provider.
            </p>
            <div className="mt-4 flex flex-wrap justify-center gap-2">
              <Button asChild size="sm">
                <Link to="/upload">
                  <UploadCloud className="size-4" /> Upload data
                </Link>
              </Button>
              <Button
                asChild
                variant="outline"
                size="sm"
                onClick={() => setDashboardMode('demo')}
              >
                <Link to="/dashboard">Open demo dashboard</Link>
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>
    )
  }

  return (
    <div className="page-container space-y-5">
      <PageHeader
        title="AI Dashboards"
        description="Generate a dashboard from the selected upload, then rename, resize, hide or reconfigure its widgets. Saved boards recalculate from your data every time they open."
        actions={
          <>
            <Button
              type="button"
              size="sm"
              onClick={() => void handleGenerate()}
              disabled={generating || !effectiveMapping}
            >
              {generating ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <Wand2 className="size-4" />
              )}
              {widgets.length ? 'Generate new draft' : 'Generate dashboard'}
            </Button>
            <DatasetSelector
              analyzedAt={lastCalculated}
              analyzing={generating || previewing || loadingBoard}
              failed={Boolean(catalogError || analysisFailed)}
            />
          </>
        }
      />

      {sessionExpired && (
        <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50/70 px-3.5 py-2.5 text-[11.5px] text-amber-900">
          <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
          A previous dataset was removed from the local library. Dashboards use the dataset
          selected above.
        </div>
      )}

      {catalogLoading && !catalog && (
        <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_18rem]">
          <Skeleton className="h-96 rounded-xl" />
          <Skeleton className="h-64 rounded-xl" />
        </div>
      )}

      {catalogError && !catalog && (
        <Card className="border-red-200 bg-red-50/50">
          <CardContent className="flex flex-col items-start gap-2 p-5">
            <p className="flex items-center gap-2 text-[13px] font-semibold text-slate-900">
              <AlertTriangle className="size-4 text-red-600" /> Could not inspect this dataset
            </p>
            <p className="text-[12px] text-slate-600">{catalogError}</p>
            <Button type="button" size="sm" onClick={reloadCatalog}>
              Try again
            </Button>
          </CardContent>
        </Card>
      )}

      {catalog && !effectiveMapping && (
        <Card className="border-amber-200 bg-amber-50/50">
          <CardContent className="flex items-start gap-2 p-5 text-[12.5px] text-amber-900">
            <AlertTriangle className="mt-0.5 size-4 shrink-0" />
            Column roles could not be prepared for this dataset, so a dashboard cannot be
            generated accurately yet. Review the columns on the Analytics page, then return
            here.
          </CardContent>
        </Card>
      )}

      {catalog && effectiveMapping && (
        <>
          {!mappingConfirmed && (
            <div className="flex flex-wrap items-center gap-2 rounded-lg border border-border bg-secondary/30 px-3.5 py-2.5 text-[11.5px] text-slate-700">
              <Sparkles className="size-3.5 text-primary" />
              Using the backend&apos;s suggested column roles for this dataset.
              <Link
                to="/analytics"
                className="font-semibold text-primary hover:underline"
              >
                Review mappings
              </Link>
            </div>
          )}

          {activeFilters.length > 0 && selection && (
            <div className="flex flex-wrap items-center gap-2 rounded-lg border border-primary/20 bg-primary-soft/40 px-3.5 py-2.5 text-[11.5px] text-slate-700">
              <BarChart3 className="size-3.5 text-primary" />
              {activeId === null
                ? `Generated with ${activeFilters.length} active analytics filter${
                    activeFilters.length === 1 ? '' : 's'
                  }:`
                : 'This saved dashboard keeps the filters it was saved with:'}
              <span className="truncate font-medium">{activeFilters.join(' · ')}</span>
              {activeId === null && (
                <Link
                  to="/analytics"
                  className="font-semibold text-primary hover:underline"
                >
                  Adjust
                </Link>
              )}
            </div>
          )}

          <Card>
            <CardContent className="p-3.5">
              <label
                htmlFor="dashboard-brief"
                className="text-[12px] font-semibold text-slate-900"
              >
                Describe the dashboard you want{' '}
                <span className="font-normal text-muted-foreground">(optional)</span>
              </label>
              <div className="mt-1.5 flex flex-col gap-2 sm:flex-row sm:items-start">
                <textarea
                  id="dashboard-brief"
                  value={description}
                  onChange={(event) => setDescription(event.target.value)}
                  rows={2}
                  maxLength={280}
                  placeholder="e.g. Monthly revenue by product, with profit by city"
                  className="min-h-[3.25rem] flex-1 resize-y rounded-md border border-input bg-card px-2.5 py-2 text-[12px] text-slate-800 outline-none transition-colors placeholder:text-muted-foreground focus:border-primary/60"
                />
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => void handleGenerate()}
                  disabled={generating || !effectiveMapping}
                  className="shrink-0"
                >
                  {generating ? (
                    <Loader2 className="size-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="size-3.5" />
                  )}
                  Generate
                </Button>
              </div>
              <p className="mt-1 text-[10.5px] leading-relaxed text-muted-foreground">
                Name a metric, a column and a time period. The generator matches those words to
                your confirmed mapping — deterministically and without an AI provider.
              </p>
            </CardContent>
          </Card>

          <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_18rem]">
            <div className="min-w-0 space-y-3">
              {pageError && (
                <div
                  role="alert"
                  className="flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50/80 px-3.5 py-2.5 text-[12px] text-red-900"
                >
                  <AlertTriangle className="mt-0.5 size-4 shrink-0 text-red-600" />
                  <span className="flex-1">{pageError}</span>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setPageError(null)}
                  >
                    Dismiss
                  </Button>
                </div>
              )}

              {previewError && (
                <div className="flex items-start gap-2.5 rounded-lg border border-amber-200 bg-amber-50/80 px-3.5 py-2.5 text-[12px] text-amber-900">
                  <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-600" />
                  <span className="flex-1">{previewError}</span>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setPreviewError(null)
                      setPreviewNonce((value) => value + 1)
                    }}
                  >
                    Retry
                  </Button>
                </div>
              )}

              {loadingBoard ? (
                <Skeleton className="h-96 rounded-xl" />
              ) : widgets.length === 0 ? (
                <Card>
                  <CardContent className="flex flex-col items-center px-6 py-14 text-center">
                    <span className="grid size-12 place-items-center rounded-2xl bg-primary-soft text-primary">
                      <Wand2 className="size-6" />
                    </span>
                    <h3 className="mt-3 text-base font-semibold text-slate-900">
                      Build a starter dashboard
                    </h3>
                    <p className="mt-1.5 max-w-lg text-[12.5px] leading-relaxed text-muted-foreground">
                      The generator selects up to four KPI cards and four charts that your
                      current columns can support. It uses the same pandas calculations as
                      Analytics, respects the active filters, and produces a draft you can
                      edit before saving.
                    </p>
                    <Button
                      type="button"
                      size="sm"
                      className="mt-4"
                      onClick={() => void handleGenerate()}
                      disabled={generating}
                    >
                      {generating ? (
                        <Loader2 className="size-4 animate-spin" />
                      ) : (
                        <Sparkles className="size-4" />
                      )}
                      Generate dashboard
                    </Button>
                    <p className="mt-3 flex items-center gap-1.5 text-[10.5px] text-muted-foreground">
                      <ShieldCheck className="size-3" /> No AI provider, no external data
                      transfer
                    </p>
                  </CardContent>
                </Card>
              ) : (
                <Card className="overflow-hidden">
                  <div className="flex flex-wrap items-center gap-2 border-b border-border/70 px-3.5 py-3">
                    <label className="flex min-w-[10rem] flex-1 flex-col gap-0.5">
                      <span className="px-1.5 text-[9.5px] font-semibold uppercase tracking-wide text-muted-foreground">
                        Dashboard name
                      </span>
                      <input
                        value={name}
                        onChange={(event) => {
                          setName(event.target.value)
                          setDirty(true)
                        }}
                        maxLength={80}
                        aria-label="Dashboard name"
                        placeholder="Dashboard name"
                        className="min-w-0 rounded-md border border-input bg-card px-1.5 py-0.5 text-[16px] font-semibold text-slate-900 outline-none transition-colors focus:border-primary/60"
                      />
                    </label>
                    <Badge variant={activeId === null ? 'info' : 'success'}>
                      {activeId === null ? 'Draft' : 'Saved'}
                    </Badge>
                    {dirty && <Badge variant="warning">Unsaved changes</Badge>}
                    {previewing && (
                      <span className="inline-flex items-center gap-1 text-[10.5px] text-muted-foreground">
                        <Loader2 className="size-3 animate-spin" /> Recalculating
                      </span>
                    )}
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button type="button" variant="outline" size="sm" className="ml-auto">
                          <Plus className="size-3.5" /> Add widget
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className="w-48">
                        <DropdownMenuLabel>Add to this dashboard</DropdownMenuLabel>
                        <DropdownMenuItem onSelect={() => addWidget('kpi')}>
                          KPI card
                        </DropdownMenuItem>
                        <DropdownMenuItem onSelect={() => addWidget('chart')}>
                          Chart
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => void handleSave()}
                      disabled={saving || !name.trim() || !selection || !widgets.length}
                    >
                      {saving ? (
                        <Loader2 className="size-3.5 animate-spin" />
                      ) : (
                        <Save className="size-3.5" />
                      )}
                      {activeId === null ? 'Save dashboard' : 'Save changes'}
                    </Button>
                  </div>

                  <div className="p-3 md:p-4">
                    <div className="grid gap-4 md:grid-cols-2">
                      {widgets.map((widget, index) => (
                        <DashboardWidgetCard
                          key={widget.id}
                          widget={widget}
                          computed={computedById.get(widget.id)}
                          currency={selection?.mapping.currency ?? null}
                          mapping={selection?.mapping ?? effectiveMapping}
                          index={index}
                          total={widgets.length}
                          onPatch={(patch) => patchWidget(widget.id, patch)}
                          onMove={(direction) => moveWidget(index, direction)}
                          onRemove={() => removeWidget(widget.id)}
                        />
                      ))}
                    </div>
                  </div>

                  {meta && (
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-border/70 bg-secondary/20 px-3.5 py-2 text-[10.5px] text-muted-foreground">
                      <span className="inline-flex items-center gap-1">
                        <Database className="size-3" />
                        {catalog.dataset.filename} ·{' '}
                        {selection?.version === 'original'
                          ? 'Original upload'
                          : 'Cleaned data'}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <BarChart3 className="size-3" />
                        {formatNumber(meta.filteredRows)}
                        {meta.filteredRows !== meta.totalRows
                          ? ` of ${formatNumber(meta.totalRows)}`
                          : ''}{' '}
                        rows · {widgets.length} widget{widgets.length === 1 ? '' : 's'}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Clock3 className="size-3" />
                        Values recalculate on edit and whenever this board opens
                      </span>
                    </div>
                  )}

                  {meta && meta.warnings.length > 0 && (
                    <div className="space-y-1 border-t border-border/70 px-3.5 py-2">
                      {meta.warnings.map((warning) => (
                        <p
                          key={warning}
                          className="flex items-start gap-1.5 text-[10.5px] leading-snug text-amber-800"
                        >
                          <AlertTriangle className="mt-0.5 size-3 shrink-0" />
                          {warning}
                        </p>
                      ))}
                    </div>
                  )}
                </Card>
              )}

              <p className="flex items-start gap-1.5 text-[10.5px] leading-relaxed text-muted-foreground">
                <ShieldCheck className="mt-0.5 size-3 shrink-0 text-primary" />
                Widgets are declarative KPI references and chart definitions — no SQL or code.
                Saved dashboards keep their column mapping and filters, and every value is
                recalculated from the selected dataset version.
              </p>
            </div>

            <Card className="xl:sticky xl:top-4">
              <CardHeader className="flex-row items-start justify-between gap-2 pb-2">
                <div>
                  <CardTitle className="flex items-center gap-1.5 text-[13.5px]">
                    <LayoutDashboard className="size-4 text-primary" /> Saved dashboards
                  </CardTitle>
                  <CardDescription className="mt-0.5">
                    {saved.length} saved for this dataset.
                  </CardDescription>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  title="Refresh saved dashboards"
                  aria-label="Refresh saved dashboards"
                  onClick={() => setSavedNonce((value) => value + 1)}
                  disabled={savedLoading}
                >
                  <RefreshCw className={cn('size-3.5', savedLoading && 'animate-spin')} />
                </Button>
              </CardHeader>
              <CardContent className="p-0">
                {savedError && (
                  <div className="m-3 flex items-start gap-2 rounded-lg border border-red-200 bg-red-50/70 px-2.5 py-2 text-[11px] text-red-900">
                    <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
                    {savedError}
                  </div>
                )}
                {savedLoading && saved.length === 0 ? (
                  <div className="space-y-2 p-3">
                    <Skeleton className="h-12 rounded-lg" />
                    <Skeleton className="h-12 rounded-lg" />
                  </div>
                ) : saved.length === 0 ? (
                  <div className="px-4 py-6 text-center">
                    <CheckCircle2 className="mx-auto size-5 text-muted-foreground" />
                    <p className="mt-1.5 text-[11.5px] font-medium text-slate-700">
                      No saved dashboards yet
                    </p>
                    <p className="mt-0.5 text-[10.5px] leading-relaxed text-muted-foreground">
                      Generate a draft, make it yours, then save it here.
                    </p>
                  </div>
                ) : (
                  <ul className="divide-y divide-border/60">
                    {saved.map((item) => {
                      const active = item.id === activeId
                      return (
                        <li
                          key={item.id}
                          className={cn(
                            'flex items-stretch',
                            active ? 'bg-primary-soft/40' : 'hover:bg-secondary/30',
                          )}
                        >
                          <button
                            type="button"
                            onClick={() => void handleOpenSaved(item)}
                            className="min-w-0 flex-1 px-3 py-2.5 text-left"
                            aria-pressed={active}
                          >
                            <span className="block truncate text-[12px] font-semibold text-slate-900">
                              {item.name}
                            </span>
                            <span className="mt-0.5 flex flex-wrap items-center gap-1 text-[10px] text-muted-foreground">
                              <Badge variant="outline" className="px-1 py-0 text-[9.5px]">
                                {item.version === 'original' ? 'Original' : 'Cleaned'}
                              </Badge>
                              {item.widget_count} widget
                              {item.widget_count === 1 ? '' : 's'} ·{' '}
                              {formatAnalysisTime(item.updated_at)}
                            </span>
                          </button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-sm"
                            title={`Delete ${item.name}`}
                            aria-label={`Delete ${item.name}`}
                            className="my-auto mr-1 shrink-0 text-red-700 hover:bg-red-50 hover:text-red-800"
                            onClick={() => setDeleteTarget(item)}
                          >
                            <Trash2 className="size-3.5" />
                          </Button>
                        </li>
                      )
                    })}
                  </ul>
                )}
              </CardContent>
            </Card>
          </div>
        </>
      )}

      <ConfirmDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => !open && !deleting && setDeleteTarget(null)}
        title="Delete this saved dashboard?"
        description="The layout, widget settings and saved filters for this dashboard will be removed from this computer. Your dataset is not affected."
        confirmLabel="Delete dashboard"
        pending={deleting}
        details={
          deleteTarget ? (
            <div className="rounded-lg border border-border/70 bg-secondary/30 px-3 py-2 text-[12px]">
              <p className="font-semibold text-slate-900">{deleteTarget.name}</p>
              <p className="mt-0.5 text-[10.5px] text-muted-foreground">
                {deleteTarget.widget_count} widget
                {deleteTarget.widget_count === 1 ? '' : 's'} ·{' '}
                {deleteTarget.version === 'original' ? 'Original' : 'Cleaned'} data
              </p>
            </div>
          ) : null
        }
        onConfirm={() => void confirmDelete()}
      />
    </div>
  )
}
