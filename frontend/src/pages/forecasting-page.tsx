import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  AlertTriangle,
  BarChart3,
  CalendarRange,
  ChevronDown,
  Clock,
  Database,
  Download,
  Gauge,
  LineChart as LineChartIcon,
  RefreshCw,
  Target,
  TrendingUp,
  UploadCloud,
} from 'lucide-react'

import { DatasetSelector } from '@/components/analytics/dataset-selector'
import { PageHeader } from '@/components/common/page-header'
import { ForecastChart } from '@/components/forecasting/forecast-chart'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { useAnalytics } from '@/context/analytics-context'
import { ApiError } from '@/lib/api'
import {
  buildForecastCsv,
  fetchForecast,
  forecastCsvFilename,
  type ForecastAggregation,
  type ForecastFrequency,
  type ForecastResponse,
} from '@/lib/forecasting'
import {
  formatAnalysisTime,
  formatColumnLabel,
  formatMetricValue,
  formatNumber,
} from '@/lib/format'
import { cn } from '@/lib/utils'

const FREQUENCY_OPTIONS: Array<{ value: ForecastFrequency; label: string }> = [
  { value: 'day', label: 'Daily totals' },
  { value: 'week', label: 'Weekly totals' },
  { value: 'month', label: 'Monthly totals' },
]

const HORIZONS: Record<ForecastFrequency, number[]> = {
  day: [7, 14, 30, 60, 90],
  week: [4, 8, 12, 26, 52],
  month: [3, 6, 12, 24],
}

const DEFAULT_HORIZON: Record<ForecastFrequency, number> = {
  day: 14,
  week: 8,
  month: 6,
}

const AGGREGATION_OPTIONS: Array<{ value: ForecastAggregation; label: string }> = [
  { value: 'sum', label: 'Sum of rows' },
  { value: 'avg', label: 'Average of rows' },
]

function filterLabels(filters: ReturnType<typeof useAnalytics>['filters']): string[] {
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

function MetricCard({
  label,
  value,
  hint,
}: {
  label: string
  value: string
  hint: string
}) {
  return (
    <Card>
      <CardContent className="p-4">
        <p className="text-[10.5px] font-semibold uppercase tracking-wide text-muted-foreground">
          {label}
        </p>
        <p className="mt-1 text-xl font-semibold tabular-nums text-slate-900">{value}</p>
        <p className="mt-0.5 text-[10.5px] leading-relaxed text-muted-foreground">{hint}</p>
      </CardContent>
    </Card>
  )
}

export function ForecastingPage() {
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

  const effectiveMapping = mappingConfirmed && mapping ? mapping : catalog?.suggestions ?? null
  const dateColumns = useMemo(
    () => (catalog?.columns ?? []).filter((column) => column.kind === 'date' || column.date_ratio >= 0.75),
    [catalog],
  )
  const numericColumns = useMemo(
    () =>
      (catalog?.columns ?? []).filter(
        (column) => column.numeric_ratio >= 0.6 && !column.identifier_like,
      ),
    [catalog],
  )

  const [dateColumn, setDateColumn] = useState<string | null>(null)
  const [targetColumn, setTargetColumn] = useState<string | null>(null)
  const [frequency, setFrequency] = useState<ForecastFrequency>('week')
  const [horizon, setHorizon] = useState(8)
  const [aggregation, setAggregation] = useState<ForecastAggregation>('sum')

  const [data, setData] = useState<ForecastResponse | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [nonce, setNonce] = useState(0)

  // Reset the column selectors whenever the dataset, version or catalog
  // changes, preferring confirmed mappings and then numeric/date suggestions.
  useEffect(() => {
    if (!catalog) {
      setDateColumn(null)
      setTargetColumn(null)
      return
    }
    const dateNames = dateColumns.map((column) => column.name)
    const numericNames = numericColumns.map((column) => column.name)
    const preferredDate = catalog.suggestions.date
    const preferredTarget = catalog.suggestions.revenue ?? catalog.suggestions.profit
    setDateColumn(
      preferredDate && dateNames.includes(preferredDate) ? preferredDate : (dateNames[0] ?? null),
    )
    setTargetColumn(
      preferredTarget && numericNames.includes(preferredTarget)
        ? preferredTarget
        : (numericNames[0] ?? null),
    )
  }, [selectedId, version, catalog, dateColumns, numericColumns])

  useEffect(() => {
    setFrequency('week')
    setHorizon(DEFAULT_HORIZON.week)
    setAggregation('sum')
    setData(null)
    setError(null)
  }, [selectedId, version])

  const changeFrequency = (next: ForecastFrequency) => {
    setFrequency(next)
    setHorizon(DEFAULT_HORIZON[next])
  }

  useEffect(() => {
    if (!selectedId || !effectiveMapping || !dateColumn || !targetColumn) {
      setData(null)
      setLoading(false)
      setError(null)
      return
    }

    let cancelled = false
    const timer = window.setTimeout(() => {
      setLoading(true)
      setError(null)
      fetchForecast(selectedId, version, effectiveMapping, filters, {
        date_column: dateColumn,
        target_column: targetColumn,
        frequency,
        horizon,
        aggregation,
      })
        .then((result) => {
          if (!cancelled) setData(result)
        })
        .catch((caught: unknown) => {
          if (cancelled) return
          setData(null)
          setError(
            caught instanceof ApiError
              ? caught.message
              : 'The forecast could not be calculated. Your data is unchanged — try again.',
          )
        })
        .finally(() => {
          if (!cancelled) setLoading(false)
        })
    }, 300)

    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [
    selectedId,
    version,
    effectiveMapping,
    filters,
    dateColumn,
    targetColumn,
    frequency,
    horizon,
    aggregation,
    nonce,
  ])

  const activeFilters = useMemo(() => filterLabels(filters), [filters])
  const refresh = useCallback(() => setNonce((value) => value + 1), [])

  // Downloads the forecast currently on screen — same dataset version, the
  // same filters and the same frequency/horizon that produced these values.
  const downloadForecast = useCallback(() => {
    if (!data || data.forecast.length === 0) return
    const blob = new Blob([buildForecastCsv(data)], {
      type: 'text/csv;charset=utf-8',
    })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = forecastCsvFilename(data)
    document.body.appendChild(anchor)
    anchor.click()
    anchor.remove()
    window.setTimeout(() => URL.revokeObjectURL(url), 1_000)
  }, [data])

  if (!datasets.length || !selectedId) {
    return (
      <div className="page-container space-y-5">
        <PageHeader
          title="Forecasting"
          description="Project a numeric metric forward from your own history, with a holdout check of how wrong the model was."
        />
        <Card>
          <CardContent className="flex flex-col items-center px-6 py-12 text-center">
            <span className="grid size-12 place-items-center rounded-2xl bg-primary-soft text-primary">
              {sessionExpired ? <AlertTriangle className="size-6" /> : <TrendingUp className="size-6" />}
            </span>
            <h3 className="mt-3 text-base font-semibold text-slate-900">
              {sessionExpired ? 'Dataset unavailable' : 'Choose a saved dataset to forecast'}
            </h3>
            <p className="mt-1.5 max-w-md text-[12.5px] leading-relaxed text-muted-foreground">
              Forecasting uses the same persistent Datasets Library as the rest of the app.
              Upload a time series or pick a saved file, then choose its date and target columns.
              No predictions are made from demo data.
            </p>
            <div className="mt-4 flex flex-wrap justify-center gap-2">
              <Button asChild size="sm">
                <Link to="/upload">
                  <UploadCloud className="size-4" /> Upload data
                </Link>
              </Button>
              <Button asChild variant="outline" size="sm" onClick={() => setDashboardMode('demo')}>
                <Link to="/datasets">
                  <Database className="size-4" /> Open Datasets
                </Link>
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>
    )
  }

  const canForecast = Boolean(effectiveMapping && dateColumn && targetColumn)

  return (
    <div className="page-container space-y-5">
      <PageHeader
        title="Forecasting"
        description="A deterministic trend forecast over daily, weekly or monthly periods, validated against the end of your own history. Predictions are statistical extrapolations, not promises."
        actions={
          <>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={refresh}
              disabled={loading || !canForecast}
            >
              <RefreshCw className={cn('size-3.5', loading && 'animate-spin')} />
              Refresh
            </Button>
            <DatasetSelector />
          </>
        }
      />

      {sessionExpired && (
        <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50/70 px-3.5 py-2.5 text-[11.5px] text-amber-900">
          <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
          A previous dataset was removed from the local library. Forecasting uses the dataset
          selected above.
        </div>
      )}

      {catalogLoading && !catalog && (
        <div className="space-y-4">
          <Skeleton className="h-32 rounded-xl" />
          <Skeleton className="h-80 rounded-xl" />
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
            Column roles could not be prepared for this dataset. Review its columns on the
            Analytics page, then return here.
          </CardContent>
        </Card>
      )}

      {catalog && effectiveMapping && (
        <>
          <Card>
            <CardHeader className="pb-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <CardTitle className="flex items-center gap-2 text-[14px]">
                    <Gauge className="size-4 text-primary" /> Forecast setup
                  </CardTitle>
                  <CardDescription>
                    Choose the time axis, the metric to project and how far ahead to look.
                  </CardDescription>
                </div>
                {data && (
                  <Badge variant={data.status === 'ok' ? 'success' : 'warning'}>
                    {data.status === 'ok' ? 'Forecast ready' : 'Not enough history'}
                  </Badge>
                )}
              </div>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
                <label className="space-y-1">
                  <span className="text-[10.5px] font-semibold uppercase tracking-wide text-muted-foreground">
                    Date column
                  </span>
                  <select
                    value={dateColumn ?? ''}
                    onChange={(event) => setDateColumn(event.target.value || null)}
                    disabled={!dateColumns.length}
                    className="h-9 w-full rounded-lg border border-input bg-card px-2.5 text-[12px]"
                  >
                    {dateColumns.length === 0 && <option value="">No date column</option>}
                    {dateColumns.map((column) => (
                      <option key={column.name} value={column.name}>
                        {formatColumnLabel(column.name)}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="space-y-1">
                  <span className="text-[10.5px] font-semibold uppercase tracking-wide text-muted-foreground">
                    Target metric
                  </span>
                  <select
                    value={targetColumn ?? ''}
                    onChange={(event) => setTargetColumn(event.target.value || null)}
                    disabled={!numericColumns.length}
                    className="h-9 w-full rounded-lg border border-input bg-card px-2.5 text-[12px]"
                  >
                    {numericColumns.length === 0 && <option value="">No numeric column</option>}
                    {numericColumns.map((column) => (
                      <option key={column.name} value={column.name}>
                        {formatColumnLabel(column.name)}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="space-y-1">
                  <span className="text-[10.5px] font-semibold uppercase tracking-wide text-muted-foreground">
                    Frequency
                  </span>
                  <select
                    value={frequency}
                    onChange={(event) => changeFrequency(event.target.value as ForecastFrequency)}
                    className="h-9 w-full rounded-lg border border-input bg-card px-2.5 text-[12px]"
                  >
                    {FREQUENCY_OPTIONS.map((item) => (
                      <option key={item.value} value={item.value}>
                        {item.label}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="space-y-1">
                  <span className="text-[10.5px] font-semibold uppercase tracking-wide text-muted-foreground">
                    Aggregate rows by
                  </span>
                  <select
                    value={aggregation}
                    onChange={(event) => setAggregation(event.target.value as ForecastAggregation)}
                    className="h-9 w-full rounded-lg border border-input bg-card px-2.5 text-[12px]"
                  >
                    {AGGREGATION_OPTIONS.map((item) => (
                      <option key={item.value} value={item.value}>
                        {item.label}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="space-y-1">
                  <span className="text-[10.5px] font-semibold uppercase tracking-wide text-muted-foreground">
                    Forecast horizon
                  </span>
                  <select
                    value={horizon}
                    onChange={(event) => setHorizon(Number(event.target.value))}
                    className="h-9 w-full rounded-lg border border-input bg-card px-2.5 text-[12px]"
                  >
                    {HORIZONS[frequency].map((value) => (
                      <option key={value} value={value}>
                        {value} {frequency === 'day' ? 'days' : frequency === 'week' ? 'weeks' : 'months'}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[10.5px] text-muted-foreground">
                <span className="inline-flex items-center gap-1">
                  <Database className="size-3" />
                  {catalog.dataset.filename} · {catalog.dataset.version_label}
                </span>
                <span className="inline-flex items-center gap-1">
                  <CalendarRange className="size-3" />
                  {formatNumber(data?.used_rows ?? catalog.dataset.rows)} rows used
                </span>
                {!mappingConfirmed && (
                  <span className="inline-flex items-center gap-1 text-slate-600">
                    Suggested column roles ·{' '}
                    <Link to="/analytics" className="font-semibold text-primary hover:underline">
                      review mappings
                    </Link>
                  </span>
                )}
              </div>
            </CardContent>
          </Card>

          {activeFilters.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 rounded-lg border border-primary/20 bg-primary-soft/40 px-3.5 py-2.5 text-[11.5px] text-slate-700">
              <BarChart3 className="size-3.5 text-primary" />
              Forecast respects {activeFilters.length} active analytics filter
              {activeFilters.length === 1 ? '' : 's'}:
              <span className="truncate font-medium">{activeFilters.join(' · ')}</span>
              <Link to="/analytics" className="font-semibold text-primary hover:underline">
                Adjust filters
              </Link>
            </div>
          )}

          {!dateColumns.length && (
            <Card className="border-amber-200 bg-amber-50/60">
              <CardContent className="flex flex-col items-start gap-2 p-5">
                <p className="flex items-center gap-2 text-[13px] font-semibold text-slate-900">
                  <CalendarRange className="size-4 text-amber-600" /> This dataset has no usable date
                  column
                </p>
                <p className="text-[12px] leading-relaxed text-slate-700">
                  Forecasting needs dates to build a time series. Confirm a date column on the
                  Analytics page, or upload a file with an order date, month or timestamp column.
                </p>
                <Button asChild variant="outline" size="sm">
                  <Link to="/analytics">Review columns</Link>
                </Button>
              </CardContent>
            </Card>
          )}

          {dateColumns.length > 0 && !numericColumns.length && (
            <Card className="border-amber-200 bg-amber-50/60">
              <CardContent className="flex flex-col items-start gap-2 p-5">
                <p className="flex items-center gap-2 text-[13px] font-semibold text-slate-900">
                  <Target className="size-4 text-amber-600" /> No numeric metric is available
                </p>
                <p className="text-[12px] leading-relaxed text-slate-700">
                  Forecasting needs a numeric column such as revenue, units or a score. Confirm one
                  on the Analytics page, then return here.
                </p>
                <Button asChild variant="outline" size="sm">
                  <Link to="/analytics">Review columns</Link>
                </Button>
              </CardContent>
            </Card>
          )}

          {canForecast && loading && !data && (
            <div className="space-y-4">
              <Skeleton className="h-80 rounded-xl" />
              <div className="grid gap-4 sm:grid-cols-3">
                <Skeleton className="h-24 rounded-xl" />
                <Skeleton className="h-24 rounded-xl" />
                <Skeleton className="h-24 rounded-xl" />
              </div>
            </div>
          )}

          {canForecast && error && (
            <Card className="border-red-200 bg-red-50/50">
              <CardContent className="flex flex-col items-start gap-2 p-5">
                <p className="flex items-center gap-2 text-[13px] font-semibold text-slate-900">
                  <AlertTriangle className="size-4 text-red-600" /> Forecast could not be calculated
                </p>
                <p className="text-[12px] text-slate-600">{error}</p>
                <Button type="button" size="sm" onClick={refresh}>
                  Try again
                </Button>
              </CardContent>
            </Card>
          )}

          {canForecast && data?.status === 'insufficient_data' && (
            <Card className="border-amber-200 bg-amber-50/40">
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-[14px]">
                  <AlertTriangle className="size-4 text-amber-600" /> Not enough history to forecast
                </CardTitle>
                <CardDescription>
                  No predictions were generated. The model only runs when there is enough past data
                  to both learn from and validate against.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[12px]">
                    <span className="font-medium text-slate-800">
                      {formatNumber(data.available_points)} of {formatNumber(data.minimum_points)}{' '}
                      {data.frequency_label.toLowerCase()} periods available
                    </span>
                    <Badge variant="warning">
                      Needs {formatNumber(data.minimum_points)} minimum
                    </Badge>
                  </div>
                  <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-amber-100">
                    <div
                      className="h-full rounded-full bg-amber-500"
                      style={{
                        width: `${Math.min(
                          100,
                          Math.round((data.available_points / Math.max(1, data.minimum_points)) * 100),
                        )}%`,
                      }}
                    />
                  </div>
                </div>

                <ul className="space-y-1.5">
                  {data.warnings.map((warning) => (
                    <li
                      key={warning}
                      className="flex items-start gap-2 text-[11.5px] leading-relaxed text-amber-900"
                    >
                      <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
                      {warning}
                    </li>
                  ))}
                </ul>

                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[11px] text-slate-600">Try a coarser frequency:</span>
                  {frequency !== 'week' && (
                    <Button type="button" variant="outline" size="sm" onClick={() => changeFrequency('week')}>
                      Weekly totals
                    </Button>
                  )}
                  {frequency !== 'month' && (
                    <Button type="button" variant="outline" size="sm" onClick={() => changeFrequency('month')}>
                      Monthly totals
                    </Button>
                  )}
                </div>
              </CardContent>
            </Card>
          )}

          {canForecast && data?.status === 'ok' && data.model && data.validation && data.summary && (
            <>
              {data.warnings.length > 0 && (
                <div className="space-y-1 rounded-lg border border-amber-200 bg-amber-50/70 px-3.5 py-2.5">
                  {data.warnings.map((warning) => (
                    <p
                      key={warning}
                      className="flex items-start gap-2 text-[11.5px] leading-relaxed text-amber-900"
                    >
                      <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
                      {warning}
                    </p>
                  ))}
                </div>
              )}

              <section className="grid gap-4 lg:grid-cols-3">
                <Card className="min-w-0 lg:col-span-2">
                  <CardHeader className="flex-row flex-wrap items-start justify-between gap-2 pb-2">
                    <div>
                      <CardTitle className="flex items-center gap-2 text-[14px]">
                        <LineChartIcon className="size-4 text-primary" />
                        {formatColumnLabel(data.target_label)} over time
                      </CardTitle>
                      <CardDescription>
                        {formatNumber(data.summary.history_points)} historical{' '}
                        {data.frequency_label.toLowerCase()} periods and{' '}
                        {formatNumber(data.horizon)} forecast periods after{' '}
                        {data.summary.last_period}.
                      </CardDescription>
                    </div>
                    <div className="flex flex-wrap items-center gap-3 text-[10.5px] text-slate-600">
                      <span className="inline-flex items-center gap-1.5">
                        <span className="h-0.5 w-4 rounded bg-[#164D50]" /> Historical
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <span className="h-0.5 w-4 rounded border-t-2 border-dashed border-[#2FA898]" />{' '}
                        Forecast
                      </span>
                    </div>
                  </CardHeader>
                  <CardContent className="pt-1">
                    <ForecastChart
                      history={data.history}
                      forecast={data.forecast}
                      format={data.target_format}
                      currency={data.currency}
                    />
                    <p className="mt-1 text-[10px] text-muted-foreground">
                      Solid line: actual periods. Dashed line: fitted model. The vertical line marks
                      where history ends.
                      {data.history_truncated ? ' The chart shows the most recent periods only.' : ''}
                    </p>
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader>
                    <CardTitle className="flex items-center gap-2 text-[14px]">
                      <Target className="size-4 text-primary" /> Model
                    </CardTitle>
                    <CardDescription>What was fitted and why.</CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-3">
                    <div>
                      <p className="text-[12px] font-semibold text-slate-900">{data.model.label}</p>
                      <p className="mt-1 text-[11px] leading-relaxed text-slate-600">
                        {data.model.description}
                      </p>
                    </div>
                    <dl className="space-y-1.5 text-[11px]">
                      {[
                        [
                          'Trend per period',
                          data.model.trend_per_period === null
                            ? '—'
                            : formatMetricValue(
                                data.model.trend_per_period,
                                data.target_format,
                                data.currency,
                              ),
                        ],
                        ['Seasonality', data.model.seasonal ? 'Modelled' : 'Not modelled'],
                        ['Training periods', formatNumber(data.model.training_points)],
                        ['Aggregation', data.aggregation === 'sum' ? 'Sum per period' : 'Average per period'],
                      ].map(([label, value]) => (
                        <div key={String(label)} className="flex items-start justify-between gap-3">
                          <dt className="text-muted-foreground">{label}</dt>
                          <dd className="text-right font-medium text-slate-800">{value}</dd>
                        </div>
                      ))}
                    </dl>
                    <div className="rounded-lg border border-border/70 bg-secondary/40 px-2.5 py-2 text-[10.5px] leading-relaxed text-slate-600">
                      History: {data.summary.first_period} → {data.summary.last_period}. Lowest{' '}
                      {formatMetricValue(data.summary.min, data.target_format, data.currency, true)},
                      highest{' '}
                      {formatMetricValue(data.summary.max, data.target_format, data.currency, true)},
                      average{' '}
                      {formatMetricValue(data.summary.mean, data.target_format, data.currency, true)}.
                    </div>
                  </CardContent>
                </Card>
              </section>

              <section className="grid gap-4 sm:grid-cols-3">
                <MetricCard
                  label="Mean absolute error"
                  value={formatMetricValue(data.validation.mae, data.target_format, data.currency)}
                  hint={`Average miss per period when the last ${data.validation.holdout_periods} were hidden.`}
                />
                <MetricCard
                  label="Root mean squared error"
                  value={formatMetricValue(data.validation.rmse, data.target_format, data.currency)}
                  hint="Same holdout, with larger misses weighted more heavily."
                />
                <MetricCard
                  label="Mean absolute % error"
                  value={formatMetricValue(data.validation.mape, 'percent', data.currency)}
                  hint="Average error relative to actual non-zero periods. Lower is better."
                />
              </section>

              <section className="grid gap-4 md:grid-cols-2">
                <Card>
                  <CardHeader className="flex-row flex-wrap items-start justify-between gap-2 pb-2">
                    <div>
                      <CardTitle className="flex items-center gap-2 text-[13.5px]">
                        <TrendingUp className="size-4 text-primary" /> Forecast values
                      </CardTitle>
                      <CardDescription>
                        Next {data.forecast.length} {data.frequency_label.toLowerCase()} periods.
                      </CardDescription>
                    </div>
                    <Button
                      type="button"
                      onClick={downloadForecast}
                      disabled={data.forecast.length === 0}
                      className="min-h-10 shrink-0 gap-2 rounded-lg bg-[#087F69] px-4 py-2.5 text-[13px] font-semibold text-white shadow-sm hover:bg-[#066B59] focus-visible:ring-2 focus-visible:ring-[#087F69]/60 focus-visible:ring-offset-2"
                    >
                      <Download className="size-4" aria-hidden="true" /> Download CSV
                    </Button>
                  </CardHeader>
                  <CardContent>
                    <div className="max-h-72 overflow-auto">
                      <table className="w-full text-[11.5px]">
                        <thead className="sticky top-0 bg-card text-left text-[10px] uppercase tracking-wide text-muted-foreground">
                          <tr>
                            <th className="pb-1.5 pr-2 font-semibold">Period</th>
                            <th className="pb-1.5 text-right font-semibold">
                              {formatColumnLabel(data.target_label)}
                            </th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-border/60">
                          {data.forecast.map((point) => (
                            <tr key={point.period}>
                              <td className="py-1.5 pr-2 text-slate-700">{point.label}</td>
                              <td className="py-1.5 text-right font-medium tabular-nums text-slate-900">
                                {formatMetricValue(point.value, data.target_format, data.currency)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader className="pb-2">
                    <CardTitle className="flex items-center gap-2 text-[13.5px]">
                      <Clock className="size-4 text-primary" /> Recent history
                    </CardTitle>
                    <CardDescription>
                      The last periods the model learned from.
                    </CardDescription>
                  </CardHeader>
                  <CardContent>
                    <div className="max-h-72 overflow-auto">
                      <table className="w-full text-[11.5px]">
                        <thead className="sticky top-0 bg-card text-left text-[10px] uppercase tracking-wide text-muted-foreground">
                          <tr>
                            <th className="pb-1.5 pr-2 font-semibold">Period</th>
                            <th className="pb-1.5 text-right font-semibold">
                              {formatColumnLabel(data.target_label)}
                            </th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-border/60">
                          {data.history.slice(-8).map((point) => (
                            <tr key={point.period}>
                              <td className="py-1.5 pr-2 text-slate-700">{point.label}</td>
                              <td className="py-1.5 text-right font-medium tabular-nums text-slate-900">
                                {formatMetricValue(point.value, data.target_format, data.currency)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </CardContent>
                </Card>
              </section>

              <details className="group overflow-hidden rounded-xl border border-primary/25 bg-card shadow-sm">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-3 bg-primary-soft/60 px-4 py-2.5 text-[12px] font-semibold text-slate-800 transition-colors hover:bg-primary-soft [&::-webkit-details-marker]:hidden">
                  <span className="flex items-start gap-2">
                    <ChevronDown className="mt-px size-4 shrink-0 text-primary transition-transform duration-200 group-open:rotate-180" />
                    <span>
                      Validation detail — actual vs predicted for the hidden{' '}
                      {data.validation.holdout_periods} periods
                    </span>
                  </span>
                  <span className="shrink-0 text-[10px] font-medium uppercase tracking-wide text-primary group-open:hidden">
                    Expand
                  </span>
                  <span className="hidden shrink-0 text-[10px] font-medium uppercase tracking-wide text-primary group-open:inline">
                    Collapse
                  </span>
                </summary>
                <div className="max-h-64 overflow-auto border-t border-border/70 px-4 py-3">
                  <table className="w-full text-[11.5px]">
                    <thead className="sticky top-0 bg-card text-left text-[10px] uppercase tracking-wide text-muted-foreground">
                      <tr>
                        <th className="pb-1.5 pr-2 font-semibold">Period</th>
                        <th className="pb-1.5 pr-2 text-right font-semibold">Actual</th>
                        <th className="pb-1.5 pr-2 text-right font-semibold">Predicted</th>
                        <th className="pb-1.5 text-right font-semibold">Difference</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/60">
                      {data.validation.points.map((point) => {
                        const difference =
                          point.actual !== null && point.predicted !== null
                            ? point.actual - point.predicted
                            : null
                        return (
                          <tr key={point.period}>
                            <td className="py-1.5 pr-2 text-slate-700">{point.label}</td>
                            <td className="py-1.5 pr-2 text-right tabular-nums text-slate-800">
                              {formatMetricValue(point.actual, data.target_format, data.currency)}
                            </td>
                            <td className="py-1.5 pr-2 text-right tabular-nums text-slate-800">
                              {formatMetricValue(point.predicted, data.target_format, data.currency)}
                            </td>
                            <td className="py-1.5 text-right tabular-nums text-slate-600">
                              {formatMetricValue(difference, data.target_format, data.currency)}
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
                {data.validation.points_truncated && (
                  <p className="border-t border-border/60 px-4 py-2 text-[10px] text-muted-foreground">
                    Showing the most recent validation periods; the metrics use all{' '}
                    {data.validation.holdout_periods}.
                  </p>
                )}
              </details>

              <div className="flex flex-wrap items-center justify-between gap-2 text-[10.5px] text-muted-foreground">
                <span className="inline-flex items-center gap-1">
                  <Target className="size-3" />
                  {formatNumber(data.filtered_rows)} of {formatNumber(data.total_rows)} rows ·{' '}
                  {data.currency ?? 'No currency'}
                </span>
                <span className="inline-flex items-center gap-1">
                  <Clock className="size-3" />
                  Calculated {formatAnalysisTime(data.generated_at)} · deterministic, no AI wording
                </span>
              </div>
            </>
          )}

          {canForecast && !loading && !error && !data && (
            <p className="text-[12px] text-muted-foreground">
              The forecast has not run yet. Choose a date column and target metric above.
            </p>
          )}
        </>
      )}
    </div>
  )
}
