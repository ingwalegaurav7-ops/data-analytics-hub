import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  AlertTriangle,
  BarChart3,
  Check,
  CheckCircle2,
  Database,
  LineChart as LineChartIcon,
  Loader2,
  RefreshCw,
  Save,
  Table2,
  UploadCloud,
} from 'lucide-react'

import { AnalyticsDataTable } from '@/components/analytics/analytics-data-table'
import { AnalyticsFiltersPanel } from '@/components/analytics/analytics-filters'
import { ChartNameDialog } from '@/components/analytics/chart-name-dialog'
import { DatasetSelector } from '@/components/analytics/dataset-selector'
import { DynamicChart } from '@/components/analytics/dynamic-chart'
import { KpiGrid } from '@/components/analytics/kpi-grid'
import { MappingPanel } from '@/components/analytics/mapping-panel'
import { SavedChartsPanel } from '@/components/analytics/saved-charts'
import { PageHeader } from '@/components/common/page-header'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { useAnalytics } from '@/context/analytics-context'
import { useNotifications } from '@/context/notification-context'
import { useSavedCharts } from '@/hooks/use-saved-charts'
import {
  fetchAnalyticsChart,
  type Aggregation,
  type AnalyticsCatalog,
  type AnalyticsQuery,
  type BuiltChart,
  type ChartSpec,
  type ChartType,
} from '@/lib/analytics'
import { ApiError } from '@/lib/api'
import { formatAnalysisTime, formatColumnLabel, formatMetricValue, formatNumber } from '@/lib/format'
import {
  chartTypeLabel,
  cloneSavedFilters,
  isSavedChartCompatible,
  savedFilterCount,
  schemaFor,
  type SavedChartSchemaColumn,
  type SavedChartView,
} from '@/lib/saved-charts'
import { cn } from '@/lib/utils'

const CURRENCY_SUFFIXES = new Set([
  'INR',
  'USD',
  'EUR',
  'GBP',
  'AED',
  'JPY',
  'CNY',
  'AUD',
  'CAD',
  'SGD',
  'CHF',
])

function numericColumnLabel(column: string, currency: string | null) {
  const label = formatColumnLabel(column)
  const lastWord = label.split(' ').at(-1) ?? ''
  const strippedLastWord = lastWord.replace(/[()]/g, '').toUpperCase()
  if (strippedLastWord === currency?.toUpperCase() || CURRENCY_SUFFIXES.has(strippedLastWord)) {
    return label.slice(0, label.length - lastWord.length).trim()
  }
  return label
}

function chooseScatterColumns(
  names: string[],
  quantity: string | null,
  price: string | null,
): { x: string | null; y: string | null } {
  const unique = names.filter((name, index) => names.indexOf(name) === index)
  const y = quantity && unique.includes(quantity) ? quantity : unique[0] ?? null
  const x = price && unique.includes(price) && price !== y
    ? price
    : unique.find((name) => name !== y) ?? null
  return { x, y }
}

const CHART_TYPES: Array<{ value: ChartType; label: string }> = [
  { value: 'line', label: 'Line — trend over time' },
  { value: 'area', label: 'Area — cumulative trend' },
  { value: 'bar', label: 'Bar — category comparison' },
  { value: 'horizontal_bar', label: 'Horizontal bar — top items' },
  { value: 'stacked_bar', label: 'Stacked bar — grouped totals' },
  { value: 'donut', label: 'Donut — category share' },
  { value: 'scatter', label: 'Scatter — numeric relationship' },
  { value: 'histogram', label: 'Histogram — distribution' },
]

const AGGREGATIONS: Array<{ value: Aggregation; label: string }> = [
  { value: 'sum', label: 'Sum' },
  { value: 'avg', label: 'Average' },
  { value: 'count', label: 'Count rows' },
  { value: 'min', label: 'Minimum' },
  { value: 'max', label: 'Maximum' },
]

type ChartPreset =
  | 'trend'
  | 'category'
  | 'products'
  | 'locations'
  | 'scatter'
  | 'histogram'

function defaultSpec(query: AnalyticsQuery, catalog: AnalyticsCatalog, mapping: NonNullable<ReturnType<typeof useAnalytics>['mapping']>): ChartSpec | null {
  const revenue = query.measures.find((item) => item.value === '__revenue__')
  const date = query.dimensions.find((item) => item.kind === 'date')
  if (date && revenue) {
    return {
      type: 'line',
      x: date.value,
      y: revenue.value,
      aggregation: 'sum',
      group_by: null,
      sort: 'label_asc',
      limit: 20,
    }
  }
  const category = query.dimensions.find(
    (item) => item.value === (mapping.category ?? mapping.product ?? mapping.location),
  )
  if (category) {
    return {
      type: 'bar',
      x: category.value,
      y: revenue?.value ?? '__count__',
      aggregation: revenue ? 'sum' : 'count',
      group_by: null,
      sort: 'value_desc',
      limit: 10,
    }
  }
  const numeric = catalog.columns.find(
    (column) => column.numeric_ratio >= 0.6 && !column.identifier_like,
  )
  if (numeric) {
    return {
      type: 'histogram',
      x: numeric.name,
      y: null,
      aggregation: 'count',
      group_by: null,
      sort: 'value_desc',
      limit: 12,
    }
  }
  return null
}

export function AnalyticsPage() {
  const { notify } = useNotifications()
  const {
    datasets,
    selectedId,
    sessionExpired,
    setDashboardMode,
    catalog,
    catalogLoading,
    catalogError,
    reloadCatalog,
    mapping,
    mappingConfirmed,
    reviewMapping,
    version,
    query,
    queryLoading,
    queryError,
    filters,
    setFilters,
    lastAnalyzed,
  } = useAnalytics()
  const {
    views: savedViews,
    saveView,
    renameView,
    duplicateView,
    deleteView,
  } = useSavedCharts()

  const [spec, setSpec] = useState<ChartSpec | null>(null)
  const [chart, setChart] = useState<BuiltChart | null>(null)
  const [chartLoading, setChartLoading] = useState(false)
  const [chartError, setChartError] = useState<string | null>(null)
  const [chartNonce, setChartNonce] = useState(0)
  const [activePreset, setActivePreset] = useState<ChartPreset | null>(null)
  const [saveOpen, setSaveOpen] = useState(false)


  const dimensions = query?.dimensions ?? []
  const dateDimensions = dimensions.filter((item) => item.kind === 'date')
  const categoryDimensions = dimensions.filter((item) => item.kind !== 'date')
  const numericColumns = useMemo(
    () =>
      (catalog?.columns ?? []).filter(
        (column) => column.numeric_ratio >= 0.6 && !column.identifier_like,
      ),
    [catalog],
  )
  const currentSchema = useMemo<SavedChartSchemaColumn[] | null>(
    () => (catalog ? schemaFor(catalog.columns) : null),
    [catalog],
  )
  const numericNames = numericColumns.map((column) => column.name)
  const quantityColumn =
    mapping?.quantity && numericNames.includes(mapping.quantity)
      ? mapping.quantity
      : numericColumns.find((column) => /quantity|qty|units|pieces/i.test(column.name))
          ?.name ?? null
  const priceColumn =
    mapping?.price && numericNames.includes(mapping.price)
      ? mapping.price
      : numericColumns.find((column) => /unit.?price|price|rate|mrp/i.test(column.name))
          ?.name ?? null
  const scatterColumns = chooseScatterColumns(numericNames, quantityColumn, priceColumn)
  const histogramColumn = priceColumn ?? numericNames[0] ?? null
  const scatterLabel =
    scatterColumns.x && scatterColumns.y
      ? `${numericColumnLabel(scatterColumns.y, query?.currency ?? null)} vs ${numericColumnLabel(
          scatterColumns.x,
          query?.currency ?? null,
        )}`
      : 'Scatter'
  const histogramLabel = histogramColumn
    ? `Distribution of ${numericColumnLabel(histogramColumn, query?.currency ?? null)}`
    : 'Distribution'
  const presetHint =
    numericNames.length === 0
      ? 'Scatter and distribution presets need at least one numeric column in this dataset.'
      : numericNames.length === 1
        ? 'The scatter preset needs two numeric columns. The distribution preset is available with one.'
        : null
  const usesNumericX = spec?.type === 'scatter' || spec?.type === 'histogram'
  const xOptions = usesNumericX
    ? numericColumns.map((column) => ({ value: column.name, label: column.name }))
    : spec?.type === 'line' || spec?.type === 'area'
      ? dateDimensions.map((item) => ({ value: item.value, label: item.label }))
      : dimensions.map((item) => ({ value: item.value, label: item.label }))
  const yOptions =
    spec?.type === 'scatter'
      ? numericColumns.map((column) => ({
          value: column.name,
          label: column.name,
          format: 'number' as const,
        }))
      : (query?.measures ?? [])

  useEffect(() => {
    setSpec(null)
    setChart(null)
    setChartError(null)
    setActivePreset(null)
  }, [selectedId, version])

  useEffect(() => {
    if (!query || !catalog || !mapping) return
    setSpec((current) => current ?? defaultSpec(query, catalog, mapping))
  }, [query, catalog, mapping])

  useEffect(() => {
    if (!selectedId || !mapping || !spec || !query) return
    let cancelled = false
    const timer = window.setTimeout(() => {
      setChartLoading(true)
      setChartError(null)
      fetchAnalyticsChart(selectedId, version, mapping, filters, spec)
        .then((result) => {
          if (!cancelled) setChart(result.chart)
        })
        .catch((failure: unknown) => {
          if (!cancelled) {
            setChart(null)
            setChartError(
              failure instanceof ApiError
                ? failure.message
                : 'The chart could not be built with those columns.',
            )
          }
        })
        .finally(() => {
          if (!cancelled) setChartLoading(false)
        })
    }, 260)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [selectedId, version, mapping, spec, query, filters, chartNonce])

  useEffect(() => {
    if (!chartError) return
    notify({
      type: 'warning',
      title: 'Chart cannot be built with this setup',
      message: `${chartError} Adjust the chart type, X, Y or aggregation beside the builder.`,
      dedupeKey: 'chart-configuration-error',
    })
  }, [chartError, notify])

  const applySpec = (next: ChartSpec) => {
    setActivePreset(null)
    setSpec(next)
  }

  const changeType = (type: ChartType) => {
    if (!spec) return
    setActivePreset(null)
    if (type === 'scatter' || type === 'histogram') {
      const numericX = numericColumns[0]?.name ?? null
      const numericY =
        numericColumns.find((column) => column.name !== numericX)?.name ?? numericX
      setSpec({
        ...spec,
        type,
        x: numericX,
        y: type === 'scatter' ? numericY : null,
        aggregation: 'count',
        group_by: null,
      })
      return
    }
    if ((type === 'line' || type === 'area') && !dateDimensions.some((item) => item.value === spec.x)) {
      setSpec({
        ...spec,
        type,
        x: dateDimensions[0]?.value ?? spec.x,
        y: query?.measures.find((item) => item.value === '__revenue__')?.value ?? spec.y,
        sort: 'label_asc',
      })
      return
    }
    if (
      ['bar', 'horizontal_bar', 'donut'].includes(type) &&
      !dimensions.some((item) => item.value === spec.x)
    ) {
      setSpec({ ...spec, type, x: categoryDimensions[0]?.value ?? spec.x })
      return
    }
    setSpec({ ...spec, type })
  }

  const preset = (kind: ChartPreset) => {
    if (!query || !mapping) return
    const revenue = query.measures.find((item) => item.value === '__revenue__')?.value ?? '__count__'
    const date = query.dimensions.find((item) => item.kind === 'date')?.value
    const category =
      query.dimensions.find((item) => item.value === mapping.category)?.value ??
      query.dimensions.find((item) => item.kind !== 'date')?.value
    const product = query.dimensions.find((item) => item.value === mapping.product)?.value
    const location = query.dimensions.find((item) => item.value === mapping.location)?.value
    let next: ChartSpec | null = null

    if (kind === 'trend' && date) {
      next = { type: 'line', x: date, y: revenue, aggregation: 'sum', group_by: null, sort: 'label_asc', limit: 20 }
    } else if (kind === 'category' && category) {
      next = { type: 'donut', x: category, y: revenue, aggregation: revenue === '__count__' ? 'count' : 'sum', group_by: null, sort: 'value_desc', limit: 8 }
    } else if (kind === 'products' && product) {
      next = { type: 'horizontal_bar', x: product, y: revenue, aggregation: revenue === '__count__' ? 'count' : 'sum', group_by: null, sort: 'value_desc', limit: 8 }
    } else if (kind === 'locations' && location) {
      next = { type: 'horizontal_bar', x: location, y: revenue, aggregation: revenue === '__count__' ? 'count' : 'sum', group_by: null, sort: 'value_desc', limit: 8 }
    } else if (kind === 'scatter' && scatterColumns.x && scatterColumns.y) {
      next = { type: 'scatter', x: scatterColumns.x, y: scatterColumns.y, aggregation: 'count', group_by: null, sort: 'value_desc', limit: 20 }
    } else if (kind === 'histogram' && histogramColumn) {
      next = { type: 'histogram', x: histogramColumn, y: null, aggregation: 'count', group_by: null, sort: 'value_desc', limit: 12 }
    }

    if (next) {
      setSpec(next)
      setActivePreset(kind)
    }
  }

  const saveCurrentChart = (name: string) => {
    if (!spec || !catalog || !selectedId || !currentSchema) {
      notify({
        type: 'warning',
        title: 'No chart to save yet',
        message: 'Build a chart first, then save its current settings and filters.',
        dedupeKey: 'saved-chart-missing-configuration',
      })
      return
    }
    saveView({
      name,
      spec,
      filters,
      datasetId: selectedId,
      datasetName: catalog.dataset.filename,
      schema: currentSchema,
    })
  }

  const openSavedView = (view: SavedChartView) => {
    if (!catalog || !currentSchema || !isSavedChartCompatible(view, currentSchema)) {
      notify({
        type: 'warning',
        title: 'Dataset not compatible with this view',
        message:
          'Upload or select a dataset with the same columns, then confirm its mappings before reopening this saved chart.',
        action: { label: 'Upload a file', href: '/upload' },
        dedupeKey: `saved-chart-incompatible-${view.id}`,
      })
      return
    }
    if (!mappingConfirmed || !mapping) {
      notify({
        type: 'warning',
        title: 'Confirm mappings before reopening',
        message:
          'This dataset has compatible columns. Confirm what they mean, then reopen the saved chart view.',
        dedupeKey: 'saved-chart-mapping-required',
      })
      return
    }

    setSpec({ ...view.spec })
    setFilters(cloneSavedFilters(view.filters))
    setActivePreset(null)
    setChartError(null)

    if (!datasets.some((dataset) => dataset.id === view.datasetId)) {
      notify({
        type: 'warning',
        title: 'Original dataset unavailable',
        message: `“${view.name}” was applied to the selected compatible dataset. Upload the original file again if you need its exact rows.`,
        action: { label: 'Upload a file', href: '/upload' },
        dedupeKey: `saved-chart-original-unavailable-${view.id}`,
      })
    }
    notify({
      type: 'success',
      title: 'Saved chart view opened',
      message: `Applied “${view.name}” with its chart settings and filters.`,
      dedupeKey: `saved-chart-opened-${view.id}`,
    })
  }

  if (sessionExpired && !selectedId) {
    return (
      <div className="page-container space-y-5">                  <PageHeader
                    tourId="analytics-heading"
                    title="Analytics" description="Build charts from your own uploaded data." />
        <Card className="border-amber-200 bg-amber-50/60">
          <CardContent className="flex flex-col items-center px-6 py-12 text-center">
            <AlertTriangle className="size-8 text-amber-700" />
            <h3 className="mt-3 text-base font-semibold text-slate-900">Dataset unavailable</h3>
            <p className="mt-1.5 max-w-md text-[12.5px] leading-relaxed text-slate-600">
              This dataset is no longer in the local library. Choose another saved file on the
              Datasets page, or upload it again to analyse it.
            </p>
            <div className="mt-4 flex flex-wrap justify-center gap-2">
              <Button asChild size="sm">
                <Link to="/upload">
                  <UploadCloud className="size-4" /> Upload again
                </Link>
              </Button>
              <Button asChild variant="outline" size="sm">
                <Link to="/dashboard" onClick={() => setDashboardMode('demo')}>
                  View demo dashboard
                </Link>
              </Button>
            </div>
          </CardContent>
        </Card>
        {savedViews.length > 0 && (
          <SavedChartsPanel
            views={savedViews}
            currentSchema={null}
            currentDatasetId={null}
            loadedDatasetIds={datasets.map((dataset) => dataset.id)}
            onOpen={openSavedView}
            onRename={renameView}
            onDuplicate={duplicateView}
            onDelete={deleteView}
          />
        )}
      </div>
    )
  }

  if (!datasets.length || !selectedId) {
    return (
      <div className="page-container space-y-5">                  <PageHeader
                    tourId="analytics-heading"
                    title="Analytics" description="Build charts from your own uploaded data." />
        <Card>
          <CardContent className="flex flex-col items-center px-6 py-12 text-center">
            <span className="grid size-12 place-items-center rounded-2xl bg-primary-soft text-primary">
              <BarChart3 className="size-6" />
            </span>
            <h3 className="mt-3 text-base font-semibold text-slate-900">
              Upload a dataset to start analysing
            </h3>
            <p className="mt-1.5 max-w-md text-[12.5px] leading-relaxed text-muted-foreground">
              The Analytics workspace uses the same locally saved dataset as Upload data, Data
              cleaning and the Dashboard. There is no separate copy of your file.
            </p>
            <Button asChild size="sm" className="mt-4">
              <Link to="/upload">
                <UploadCloud className="size-4" /> Upload data
              </Link>
            </Button>
          </CardContent>
        </Card>
        {savedViews.length > 0 && (
          <SavedChartsPanel
            views={savedViews}
            currentSchema={null}
            currentDatasetId={null}
            loadedDatasetIds={datasets.map((dataset) => dataset.id)}
            onOpen={openSavedView}
            onRename={renameView}
            onDuplicate={duplicateView}
            onDelete={deleteView}
          />
        )}
      </div>
    )
  }

  return (
    <div className="page-container space-y-5">
      <PageHeader
        title="Analytics"
        description="Confirm what the columns mean, then build charts and filtered tables from the same dataset used by Dashboard."
        actions={<DatasetSelector />}
      />

      {sessionExpired && selectedId && (
        <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50/70 px-3.5 py-2.5 text-[11.5px] text-amber-900">
          <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
          A previous dataset was removed from the local library. You can continue with the selected dataset.
        </div>
      )}

      {catalogLoading && !catalog && (
        <div className="space-y-4">
          <Skeleton className="h-20 rounded-xl" />
          <Skeleton className="h-96 rounded-xl" />
        </div>
      )}

      {catalogError && (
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

      {catalog && !mappingConfirmed && (
        <>
          <div className="flex flex-wrap items-center gap-2 rounded-lg border border-border bg-secondary/30 px-3.5 py-2.5 text-[11.5px] text-slate-700">
            <Database className="size-3.5 text-primary" />
            <span className="font-semibold">{catalog.dataset.filename}</span>
            <Badge variant="success">Uploaded data</Badge>
            <span>{catalog.dataset.version_label}</span>
            <span>·</span>
            <span>{formatNumber(catalog.dataset.rows)} rows</span>
            <span>·</span>
            <span>Last analysis: {formatAnalysisTime(lastAnalyzed)}</span>
          </div>
          <MappingPanel />
        </>
      )}

      {catalog && mappingConfirmed && mapping && (
        <>
          <Card className="border-primary/20">
            <CardContent className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2 text-[13px] font-semibold text-slate-900">
                  <CheckCircle2 className="size-4 text-emerald-600" />
                  {catalog.dataset.filename}
                  <Badge variant="success">Uploaded data</Badge>
                </div>
                <p className="mt-0.5 text-[11px] text-slate-600">
                  {catalog.dataset.version_label} · {query?.currency ?? 'No currency'} ·{' '}
                  {formatNumber(query?.filtered_rows ?? catalog.dataset.rows)} of{' '}
                  {formatNumber(query?.total_rows ?? catalog.dataset.rows)} rows · Analysed{' '}
                  {formatAnalysisTime(lastAnalyzed)}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button type="button" variant="outline" size="sm" onClick={reviewMapping}>
                  Review mappings
                </Button>
                {query && (
                  <Badge variant="secondary" className="h-8">
                    Same dataset as Dashboard
                  </Badge>
                )}
              </div>
            </CardContent>
          </Card>

          {queryError && (
            <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-[12px] text-red-900">
              <AlertTriangle className="mt-0.5 size-4 shrink-0 text-red-600" />
              {queryError}
            </div>
          )}

          {queryLoading && !query && (
            <div className="space-y-4">
              <Skeleton className="h-28 rounded-xl" />
              <Skeleton className="h-80 rounded-xl" />
            </div>
          )}

          {query && (
            <>
              {query.warnings.length > 0 && (
                <div className="rounded-lg border border-amber-200 bg-amber-50/70 px-3.5 py-2.5">
                  {query.warnings.map((warning) => (
                    <p key={warning} className="flex items-start gap-2 text-[11.5px] text-amber-900">
                      <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
                      {warning}
                    </p>
                  ))}
                </div>
              )}

              <div data-tour="filters">
                <AnalyticsFiltersPanel />
              </div>
              <div data-tour="kpi-cards">
                <KpiGrid kpis={query.kpis} currency={query.currency} />
              </div>

              <Card data-tour="chart-builder">
                <CardHeader className="flex-row flex-wrap items-start justify-between gap-2">
                  <div>
                    <CardTitle className="flex items-center gap-2 text-[14px]">
                      <LineChartIcon className="size-4 text-primary" /> Chart builder
                    </CardTitle>
                    <CardDescription>
                      Charts are aggregated by the backend from the filtered rows. No SQL is written
                      by the browser.
                    </CardDescription>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => setSaveOpen(true)}
                      disabled={!spec || !catalog}
                    >
                      <Save className="size-3.5" /> Save chart
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => setChartNonce((value) => value + 1)}
                      disabled={chartLoading || !spec}
                    >
                      {chartLoading ? (
                        <Loader2 className="size-3.5 animate-spin" />
                      ) : (
                        <RefreshCw className="size-3.5" />
                      )}
                      Refresh chart
                    </Button>
                  </div>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div data-tour="quick-presets" className="flex flex-wrap gap-1.5">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      aria-pressed={activePreset === 'trend'}
                      onClick={() => preset('trend')}
                      disabled={!dateDimensions.length}
                      className={cn(
                        activePreset === 'trend' &&
                          'border-[#164D50] bg-[#164D50] text-white shadow-sm hover:bg-[#103D40] hover:text-white',
                      )}
                    >
                      {activePreset === 'trend' && <Check className="size-3.5" aria-hidden="true" />}
                      Revenue over time
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      aria-pressed={activePreset === 'category'}
                      onClick={() => preset('category')}
                      className={cn(
                        activePreset === 'category' &&
                          'border-[#164D50] bg-[#164D50] text-white shadow-sm hover:bg-[#103D40] hover:text-white',
                      )}
                    >
                      {activePreset === 'category' && <Check className="size-3.5" aria-hidden="true" />}
                      Category share
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      aria-pressed={activePreset === 'products'}
                      onClick={() => preset('products')}
                      disabled={!query.dimensions.some((item) => item.value === mapping.product)}
                      className={cn(
                        activePreset === 'products' &&
                          'border-[#164D50] bg-[#164D50] text-white shadow-sm hover:bg-[#103D40] hover:text-white',
                      )}
                    >
                      {activePreset === 'products' && <Check className="size-3.5" aria-hidden="true" />}
                      Top products
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      aria-pressed={activePreset === 'locations'}
                      onClick={() => preset('locations')}
                      disabled={!query.dimensions.some((item) => item.value === mapping.location)}
                      className={cn(
                        activePreset === 'locations' &&
                          'border-[#164D50] bg-[#164D50] text-white shadow-sm hover:bg-[#103D40] hover:text-white',
                      )}
                    >
                      {activePreset === 'locations' && <Check className="size-3.5" aria-hidden="true" />}
                      Locations
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      aria-pressed={activePreset === 'scatter'}
                      aria-describedby={presetHint ? 'preset-column-note' : undefined}
                      title={
                        scatterColumns.x && scatterColumns.y
                          ? undefined
                          : 'This preset needs two numeric columns in the selected dataset.'
                      }
                      onClick={() => preset('scatter')}
                      disabled={!scatterColumns.x || !scatterColumns.y}
                      className={cn(
                        activePreset === 'scatter' &&
                          'border-[#164D50] bg-[#164D50] text-white shadow-sm hover:bg-[#103D40] hover:text-white',
                      )}
                    >
                      {activePreset === 'scatter' && <Check className="size-3.5" aria-hidden="true" />}
                      {scatterLabel}
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      aria-pressed={activePreset === 'histogram'}
                      aria-describedby={presetHint ? 'preset-column-note' : undefined}
                      title={
                        histogramColumn
                          ? undefined
                          : 'This preset needs a numeric column in the selected dataset.'
                      }
                      onClick={() => preset('histogram')}
                      disabled={!histogramColumn}
                      className={cn(
                        activePreset === 'histogram' &&
                          'border-[#164D50] bg-[#164D50] text-white shadow-sm hover:bg-[#103D40] hover:text-white',
                      )}
                    >
                      {activePreset === 'histogram' && <Check className="size-3.5" aria-hidden="true" />}
                      {histogramLabel}
                    </Button>
                    {!activePreset && (
                      <span className="inline-flex h-8 items-center rounded-md border border-dashed border-border bg-secondary/50 px-2.5 text-[11.5px] font-medium text-muted-foreground">
                        Custom chart
                      </span>
                    )}
                  </div>
                  {presetHint && (
                    <p id="preset-column-note" className="text-[10.5px] text-muted-foreground">
                      {presetHint}
                    </p>
                  )}

                  {spec ? (
                    <>
                      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
                        <label className="space-y-1">
                          <span className="text-[10.5px] font-semibold uppercase tracking-wide text-muted-foreground">
                            Chart type
                          </span>
                          <select
                            value={spec.type}
                            onChange={(event) => changeType(event.target.value as ChartType)}
                            className="h-9 w-full rounded-lg border border-input bg-card px-2.5 text-[12px]"
                          >
                            {CHART_TYPES.map((item) => (
                              <option key={item.value} value={item.value}>
                                {item.label}
                              </option>
                            ))}
                          </select>
                        </label>

                        <label className="space-y-1">
                          <span className="text-[10.5px] font-semibold uppercase tracking-wide text-muted-foreground">
                            X axis
                          </span>
                          <select
                            value={spec.x ?? ''}
                            onChange={(event) => applySpec({ ...spec, x: event.target.value || null })}
                            className="h-9 w-full rounded-lg border border-input bg-card px-2.5 text-[12px]"
                          >
                            <option value="">Choose a column…</option>
                            {xOptions.map((item) => (
                              <option key={item.value} value={item.value}>
                                {item.label}
                              </option>
                            ))}
                          </select>
                        </label>

                        <label className="space-y-1">
                          <span className="text-[10.5px] font-semibold uppercase tracking-wide text-muted-foreground">
                            Y axis / metric
                          </span>
                          <select
                            value={spec.y ?? ''}
                            onChange={(event) => applySpec({ ...spec, y: event.target.value || null })}
                            className="h-9 w-full rounded-lg border border-input bg-card px-2.5 text-[12px]"
                            disabled={spec.type === 'histogram'}
                          >
                            <option value="">{spec.type === 'histogram' ? 'Not used' : 'Choose a metric…'}</option>
                            {yOptions.map((item) => (
                              <option key={item.value} value={item.value}>
                                {item.label}
                              </option>
                            ))}
                          </select>
                        </label>

                        <label className="space-y-1">
                          <span className="text-[10.5px] font-semibold uppercase tracking-wide text-muted-foreground">
                            Aggregation
                          </span>
                          <select
                            value={spec.aggregation}
                            onChange={(event) =>
                              applySpec({ ...spec, aggregation: event.target.value as Aggregation })
                            }
                            disabled={spec.type === 'scatter' || spec.type === 'histogram'}
                            className="h-9 w-full rounded-lg border border-input bg-card px-2.5 text-[12px]"
                          >
                            {AGGREGATIONS.map((item) => (
                              <option key={item.value} value={item.value}>
                                {item.label}
                              </option>
                            ))}
                          </select>
                        </label>

                        <label className="space-y-1">
                          <span className="text-[10.5px] font-semibold uppercase tracking-wide text-muted-foreground">
                            Group by (optional)
                          </span>
                          <select
                            value={spec.group_by ?? ''}
                            onChange={(event) =>
                              applySpec({ ...spec, group_by: event.target.value || null })
                            }
                            disabled={
                              spec.type === 'donut' ||
                              spec.type === 'scatter' ||
                              spec.type === 'histogram'
                            }
                            className="h-9 w-full rounded-lg border border-input bg-card px-2.5 text-[12px]"
                          >
                            <option value="">No grouping</option>
                            {dimensions
                              .filter((item) => item.value !== spec.x)
                              .map((item) => (
                                <option key={item.value} value={item.value}>
                                  {item.label}
                                </option>
                              ))}
                          </select>
                        </label>

                        <label className="space-y-1">
                          <span className="text-[10.5px] font-semibold uppercase tracking-wide text-muted-foreground">
                            Sort
                          </span>
                          <select
                            value={spec.sort}
                            onChange={(event) =>
                              applySpec({
                                ...spec,
                                sort: event.target.value as ChartSpec['sort'],
                              })
                            }
                            className="h-9 w-full rounded-lg border border-input bg-card px-2.5 text-[12px]"
                          >
                            <option value="value_desc">Largest value first</option>
                            <option value="value_asc">Smallest value first</option>
                            <option value="label_asc">Label A → Z</option>
                            <option value="label_desc">Label Z → A</option>
                          </select>
                        </label>

                        <label className="space-y-1">
                          <span className="text-[10.5px] font-semibold uppercase tracking-wide text-muted-foreground">
                            Top N
                          </span>
                          <select
                            value={spec.limit}
                            onChange={(event) =>
                              applySpec({ ...spec, limit: Number(event.target.value) })
                            }
                            className="h-9 w-full rounded-lg border border-input bg-card px-2.5 text-[12px]"
                          >
                            {[5, 8, 10, 20, 50].map((value) => (
                              <option key={value} value={value}>
                                {value} {value === 8 || value === 20 ? 'values' : 'values'}
                              </option>
                            ))}
                          </select>
                        </label>
                      </div>

                      {chartError && (
                        <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11.5px] text-amber-900">
                          <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
                          {chartError}
                        </div>
                      )}

                      {chart && (
                        <div data-tour="chart-container" className={cn('rounded-xl border border-border/70 bg-card p-3', chartLoading && 'opacity-60')}>
                          <div className="mb-1 flex flex-wrap items-center justify-between gap-2 px-1">
                            <div>
                              <p className="text-[13px] font-semibold text-slate-900">{chart.title}</p>
                              <p className="text-[10.5px] text-muted-foreground">
                                {chart.x_label} · {chart.y_label} · {formatNumber(query.filtered_rows)} filtered rows
                              </p>
                            </div>
                            <div data-tour="chart-actions" className="flex items-center gap-2">
                              {chartLoading && <Loader2 className="size-3.5 animate-spin text-primary" />}
                              {chart.truncated && <Badge variant="warning">Limited points</Badge>}
                            </div>
                          </div>
                          <DynamicChart chart={chart} currency={query.currency} height={330} />
                          {chart.warnings.length > 0 && (
                            <p className="mt-1 px-1 text-[10.5px] text-muted-foreground">
                              {chart.warnings.join(' ')}
                            </p>
                          )}
                          {(() => {
                            const rows = chart.rows ?? []
                            const seriesName =
                              chart.series && chart.series.length ? chart.series[0] : 'Value'
                            const values = rows
                              .map((row) => Number(row[seriesName] ?? row.Value ?? 0))
                              .filter((value) => Number.isFinite(value))
                            if (rows.length === 0 || values.length === 0) return null
                            const labels = rows.map((row) => String(row.label))
                            const maxIndex = values.indexOf(Math.max(...values))
                            const minIndex = values.indexOf(Math.min(...values))
                            const first = values[0]
                            const last = values[values.length - 1]
                            const direction =
                              values.length > 1
                                ? last > first
                                  ? 'increased'
                                  : last < first
                                    ? 'decreased'
                                    : 'stayed flat'
                                : null
                            return (
                              <div className="mt-2 rounded-lg border border-border/70 bg-secondary/30 px-3 py-2 text-[11px] text-slate-700">
                                <p className="font-semibold">Automated chart explanation</p>
                                <p className="mt-0.5 leading-relaxed">
                                  Highest: {labels[maxIndex]} ({formatMetricValue(values[maxIndex], chart.format, query.currency, true)}).{' '}
                                  Lowest: {labels[minIndex]} ({formatMetricValue(values[minIndex], chart.format, query.currency, true)}).{' '}
                                  {direction ? `Overall the series ${direction} from first to last point.` : ''}
                                </p>
                              </div>
                            )
                          })()}
                        </div>
                      )}
                    </>
                  ) : (
                    <p className="rounded-lg border border-dashed border-border px-4 py-8 text-center text-[12px] text-muted-foreground">
                      This dataset does not have a date, category or numeric column to chart yet.
                      Confirm more mappings or use the filtered table below.
                    </p>
                  )}
                </CardContent>
              </Card>

              <SavedChartsPanel
                views={savedViews}
                currentSchema={currentSchema}
                currentDatasetId={selectedId}
                loadedDatasetIds={datasets.map((dataset) => dataset.id)}
                onOpen={openSavedView}
                onRename={renameView}
                onDuplicate={duplicateView}
                onDelete={deleteView}
              />

              <ChartNameDialog
                open={saveOpen}
                onOpenChange={setSaveOpen}
                title="Save chart view"
                description="Saves the chart type, axes, aggregation, grouping, sorting, Top N and current filters. Dataset rows are not stored."
                submitLabel="Save view"
                details={
                  spec ? (
                    <div className="rounded-lg border border-border bg-secondary/40 px-3 py-2 text-[11px] text-slate-700">
                      <p className="font-semibold">
                        {chartTypeLabel(spec.type)} ·{' '}
                        {formatColumnLabel(spec.x ?? 'No X axis')} →{' '}
                        {spec.type === 'histogram' ? 'Row count' : formatColumnLabel(spec.y ?? 'Rows')}
                      </p>
                      <p className="mt-0.5 text-[10.5px] text-muted-foreground">
                        {savedFilterCount(filters)} active filter
                        {savedFilterCount(filters) === 1 ? '' : 's'} · {catalog.dataset.filename}
                      </p>
                    </div>
                  ) : null
                }
                onSubmit={saveCurrentChart}
              />

              <section className="grid gap-4 lg:grid-cols-3">
                <Card className="min-w-0 lg:col-span-2">
                  <CardHeader>
                    <CardTitle className="flex items-center gap-2 text-[14px]">
                      <Table2 className="size-4 text-primary" /> Detailed data
                    </CardTitle>
                    <CardDescription>
                      Filtered rows with sortable columns. Pagination keeps large uploads out of the
                      browser.
                    </CardDescription>
                  </CardHeader>
                  <CardContent>
                    <AnalyticsDataTable />
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader>
                    <CardTitle className="text-[14px]">Dataset summary</CardTitle>
                    <CardDescription>Descriptive statistics, not business claims.</CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    <div>
                      <p className="text-[10.5px] font-semibold uppercase tracking-wide text-muted-foreground">
                        Records
                      </p>
                      <p className="text-xl font-semibold tabular-nums text-slate-900">
                        {formatNumber(query.summary.records)}
                      </p>
                    </div>

                    {query.summary.numeric.map((item) => (
                      <div key={item.column} className="rounded-lg border border-border/70 p-2.5">
                        <p className="truncate text-[11.5px] font-semibold text-slate-900">
                          {item.column}
                        </p>
                        <dl className="mt-1 grid grid-cols-2 gap-x-2 gap-y-0.5 text-[10.5px]">
                          {[
                            ['Mean', item.mean],
                            ['Median', item.median],
                            ['Min', item.min],
                            ['Max', item.max],
                          ].map(([label, value]) => (
                            <div key={String(label)} className="flex justify-between gap-1">
                              <dt className="text-muted-foreground">{label}</dt>
                              <dd className="tabular-nums text-slate-800">
                                {value === null || value === undefined
                                  ? '—'
                                  : formatMetricValue(Number(value), 'number', null)}
                              </dd>
                            </div>
                          ))}
                        </dl>
                      </div>
                    ))}

                    {query.summary.categorical.map((item) => (
                      <div key={item.column}>
                        <p className="text-[10.5px] font-semibold uppercase tracking-wide text-muted-foreground">
                          {item.column} · {item.unique} distinct
                        </p>
                        <ul className="mt-1 space-y-0.5">
                          {item.top.slice(0, 4).map((value) => (
                            <li key={value.value} className="flex justify-between gap-2 text-[11px]">
                              <span className="truncate text-slate-700">{value.value}</span>
                              <span className="tabular-nums text-slate-500">
                                {formatNumber(value.count)}
                              </span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    ))}
                  </CardContent>
                </Card>
              </section>
            </>
          )}
        </>
      )}

      {catalog && mappingConfirmed && !query && !queryLoading && !queryError && (
        <p className="text-[12px] text-muted-foreground">
          Analysis has not run yet. The backend will calculate it from the selected version.
        </p>
      )}
    </div>
  )
}
