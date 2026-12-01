import { Link } from 'react-router-dom'
import {
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  Database,
  Loader2,
  UploadCloud,
} from 'lucide-react'

import { AnalyticsDataTable } from '@/components/analytics/analytics-data-table'
import { AnalyticsFiltersPanel } from '@/components/analytics/analytics-filters'
import { DynamicChart } from '@/components/analytics/dynamic-chart'
import { KpiGrid } from '@/components/analytics/kpi-grid'
import { MappingPanel } from '@/components/analytics/mapping-panel'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { useAnalytics } from '@/context/analytics-context'
import type { DashboardPreferences } from '@/lib/dashboard-preferences'
import { formatAnalysisTime, formatNumber } from '@/lib/format'

export function UploadedDashboard({
  preferences,
  onCustomize,
}: {
  preferences: DashboardPreferences
  onCustomize: () => void
}) {
  const {
    datasets,
    selectedId,
    catalog,
    catalogLoading,
    catalogError,
    reloadCatalog,
    mappingConfirmed,
    query,
    queryLoading,
    queryError,
    sessionExpired,
    setDashboardMode,
    version,
  } = useAnalytics()

  if (sessionExpired && !selectedId) {
    return (
      <Card className="border-amber-200 bg-amber-50/60">
        <CardContent className="flex flex-col items-center px-6 py-12 text-center">
          <span className="grid size-12 place-items-center rounded-2xl bg-card text-amber-700">
            <AlertTriangle className="size-6" />
          </span>
          <h3 className="mt-3 text-base font-semibold text-slate-900">
            This upload is no longer available
          </h3>
          <p className="mt-1.5 max-w-md text-[12.5px] leading-relaxed text-slate-600">
            This dataset is no longer in the local library. Choose another saved file on the
            Datasets page, or upload this one again.
          </p>
          <div className="mt-4 flex flex-wrap justify-center gap-2">
            <Button asChild size="sm">
              <Link to="/upload">
                <UploadCloud className="size-4" /> Upload the file again
              </Link>
            </Button>
            <Button type="button" variant="outline" size="sm" onClick={() => setDashboardMode('demo')}>
              View demo dashboard
            </Button>
          </div>
        </CardContent>
      </Card>
    )
  }

  if (!datasets.length || !selectedId) {
    return (
      <Card>
        <CardContent className="flex flex-col items-center px-6 py-12 text-center">
          <span className="grid size-12 place-items-center rounded-2xl bg-primary-soft text-primary">
            <Database className="size-6" />
          </span>
          <h3 className="mt-3 text-base font-semibold text-slate-900">No uploaded dataset yet</h3>
          <p className="mt-1.5 max-w-md text-[12.5px] leading-relaxed text-muted-foreground">
            Upload a CSV or Excel file, review it, then return here for KPIs and charts built from
            your own values. The demo dashboard remains available.
          </p>
          <div className="mt-4 flex flex-wrap justify-center gap-2">
            <Button asChild size="sm">
              <Link to="/upload">
                <UploadCloud className="size-4" /> Upload data
              </Link>
            </Button>
            <Button type="button" variant="outline" size="sm" onClick={() => setDashboardMode('demo')}>
              View demo dashboard
            </Button>
          </div>
        </CardContent>
      </Card>
    )
  }

  if (catalogLoading && !catalog) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-20 w-full rounded-xl" />
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {Array.from({ length: 4 }).map((_, index) => (
            <Skeleton key={index} className="h-32 rounded-xl" />
          ))}
        </div>
        <Skeleton className="h-80 w-full rounded-xl" />
      </div>
    )
  }

  if (catalogError) {
    return (
      <Card className="border-red-200 bg-red-50/50">
        <CardContent className="flex flex-col items-center px-6 py-10 text-center">
          <AlertTriangle className="size-7 text-red-600" />
          <h3 className="mt-2 text-base font-semibold text-slate-900">
            The dataset could not be inspected
          </h3>
          <p className="mt-1 max-w-md text-[12.5px] text-slate-600">{catalogError}</p>
          <div className="mt-4 flex gap-2">
            <Button type="button" size="sm" onClick={reloadCatalog}>
              Try again
            </Button>
            <Button asChild variant="outline" size="sm">
              <Link to="/upload">Upload another file</Link>
            </Button>
          </div>
        </CardContent>
      </Card>
    )
  }

  if (!catalog) return null

  return (
    <div className="space-y-4">
      <Card className="border-primary/20">
        <CardContent className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2 text-[13.5px] font-semibold text-slate-900">
              <Database className="size-4 shrink-0 text-primary" />
              <span className="truncate">{catalog.dataset.filename}</span>
              <Badge variant="success">Uploaded data</Badge>
            </div>
            <p className="mt-0.5 text-[11px] text-slate-600">
              {catalog.dataset.version_label} · {formatNumber(catalog.dataset.rows)} rows ×{' '}
              {formatNumber(catalog.dataset.columns)} columns ·{' '}
              {catalog.dataset.cleaning_steps} cleaning step
              {catalog.dataset.cleaning_steps === 1 ? '' : 's'} · Analysed{' '}
              {formatAnalysisTime(query?.generated_at ?? null)}
            </p>
          </div>
          <p className="max-w-xs text-[10.5px] leading-relaxed text-muted-foreground">
            Saved in this backend&apos;s local dataset library until you delete it.
          </p>
        </CardContent>
      </Card>

      {!mappingConfirmed && <MappingPanel />}

      {mappingConfirmed && (
        <>
          {queryError && (
            <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-[12px] text-red-900">
              <AlertTriangle className="mt-0.5 size-4 shrink-0 text-red-600" />
              {queryError}
            </div>
          )}

          {query?.warnings && query.warnings.length > 0 && (
            <div className="rounded-lg border border-amber-200 bg-amber-50/70 px-3.5 py-2.5">
              {query.warnings.map((warning) => (
                <p key={warning} className="flex items-start gap-2 text-[11.5px] text-amber-900">
                  <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
                  {warning}
                </p>
              ))}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-[11.5px] text-muted-foreground">
              {version === 'original'
                ? 'Showing the original upload.'
                : 'Showing the cleaned version used for analysis.'}{' '}
              {query && (
                <span className="inline-flex items-center gap-1 text-emerald-700">
                  <CheckCircle2 className="size-3" />
                  Totals come from this dataset version only.
                </span>
              )}
            </p>
            <div className="flex items-center gap-2">
              {queryLoading && <Loader2 className="size-3.5 animate-spin text-primary" />}
              <Button type="button" variant="outline" size="sm" onClick={onCustomize}>
                <BarChart3 className="size-3.5" /> Customize
              </Button>
            </div>
          </div>

          {query && (
            <>
              <AnalyticsFiltersPanel />
              <KpiGrid kpis={query.kpis} currency={query.currency} hiddenIds={preferences.hiddenKpis} />

              <section className="grid gap-4 lg:grid-cols-3">
                {preferences.widgets
                  .filter((widget) => widget.visible)
                  .map((widget) => {
                    const chart = query.charts.find((item) => item.id === widget.id)
                    if (!chart) return null
                    const hasNegative = chart.points.some((point) => point.value < 0)
                    const type = hasNegative && widget.type === 'donut' ? 'bar' : widget.type
                    return (
                      <Card
                        key={widget.id}
                        className={
                          widget.id === 'trend'
                            ? 'panel-surface rounded-xl lg:col-span-2'
                            : 'panel-surface rounded-xl'
                        }
                      >
                        <CardHeader className="flex-row items-start justify-between gap-2 pb-1">
                          <div>
                            <CardTitle className="text-[14px]">{chart.title}</CardTitle>
                            <CardDescription>
                              {chart.x_label} · {chart.y_label}
                            </CardDescription>
                          </div>
                          {chart.truncated && <Badge variant="warning">Top values</Badge>}
                        </CardHeader>
                        <CardContent>
                          <DynamicChart
                            chart={{ ...chart, type }}
                            currency={query.currency}
                            height={widget.id === 'trend' ? 288 : 240}
                          />
                        </CardContent>
                      </Card>
                    )
                  })}
              </section>

              <Card className="min-w-0">
                <CardHeader className="flex-row flex-wrap items-center justify-between gap-2">
                  <div>
                    <CardTitle className="text-[14px]">Filtered data</CardTitle>
                    <CardDescription>
                      The same filters drive every KPI and chart above. Sort or page without loading
                      the whole file.
                    </CardDescription>
                  </div>
                  <Button asChild variant="outline" size="sm">
                    <Link to="/analytics">Open Analytics workspace</Link>
                  </Button>
                </CardHeader>
                <CardContent>
                  <AnalyticsDataTable compact />
                </CardContent>
              </Card>
            </>
          )}
        </>
      )}
    </div>
  )
}
