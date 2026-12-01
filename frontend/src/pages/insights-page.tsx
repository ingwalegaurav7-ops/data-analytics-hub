import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  Award,
  BarChart3,
  Clock,
  Database,
  PieChart,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  TrendingUp,
  UploadCloud,
  Wallet,
  type LucideIcon,
} from 'lucide-react'

import { DatasetSelector } from '@/components/analytics/dataset-selector'
import { PageHeader } from '@/components/common/page-header'
import { Badge, type BadgeProps } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { useAnalytics } from '@/context/analytics-context'
import { ApiError } from '@/lib/api'
import { formatAnalysisTime, formatColumnLabel, formatMetricValue, formatNumber } from '@/lib/format'
import {
  fetchInsights,
  type Insight,
  type InsightKind,
  type InsightTone,
  type InsightsResponse,
} from '@/lib/insights'
import { cn } from '@/lib/utils'

const KIND_META: Record<InsightKind, { label: string; icon: LucideIcon }> = {
  growth: { label: 'Trend', icon: TrendingUp },
  anomaly: { label: 'Unusual value', icon: Activity },
  ranking: { label: 'Ranking', icon: Award },
  concentration: { label: 'Concentration', icon: PieChart },
  profit: { label: 'Profitability', icon: Wallet },
  distribution: { label: 'Distribution', icon: BarChart3 },
  quality: { label: 'Data quality', icon: ShieldAlert },
}

const TONE_BADGE: Record<InsightTone, BadgeProps['variant']> = {
  positive: 'success',
  negative: 'destructive',
  warning: 'warning',
  neutral: 'secondary',
}

const TONE_FRAME: Record<InsightTone, string> = {
  positive: 'border-emerald-200/80 bg-emerald-50/30',
  negative: 'border-red-200/80 bg-red-50/30',
  warning: 'border-amber-200/80 bg-amber-50/30',
  neutral: 'border-border/80 bg-card',
}

const TONE_ICON: Record<InsightTone, string> = {
  positive: 'bg-emerald-50 text-emerald-700',
  negative: 'bg-red-50 text-red-600',
  warning: 'bg-amber-50 text-amber-700',
  neutral: 'bg-primary-soft text-primary',
}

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

function SummaryStat({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <p className="text-[10.5px] font-medium uppercase tracking-wide text-muted-foreground">
        {label}
      </p>
      <p className="mt-0.5 truncate text-[13px] font-semibold text-slate-900">{value}</p>
    </div>
  )
}

function InsightCard({
  insight,
  currency,
}: {
  insight: Insight
  currency: string | null
}) {
  const meta = KIND_META[insight.kind] ?? KIND_META.ranking
  const Icon = meta.icon
  return (
    <Card className={cn('flex h-full flex-col', TONE_FRAME[insight.tone])}>
      <CardHeader className="pb-2">
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-start gap-2.5">
            <span
              className={cn(
                'grid size-9 shrink-0 place-items-center rounded-xl',
                TONE_ICON[insight.tone],
              )}
            >
              <Icon className="size-[18px]" />
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5">
                <Badge variant="outline">{meta.label}</Badge>
                <Badge variant={TONE_BADGE[insight.tone]}>
                  {insight.tone === 'warning'
                    ? 'Needs attention'
                    : insight.tone === 'positive'
                      ? 'Positive'
                      : insight.tone === 'negative'
                        ? 'Negative'
                        : 'Finding'}
                </Badge>
              </div>
              <CardTitle className="mt-1.5 text-[14px] leading-snug">{insight.title}</CardTitle>
            </div>
          </div>
          {insight.metric && (
            <p
              className={cn(
                'shrink-0 text-right font-semibold tabular-nums text-slate-900',
                insight.metric.format === 'text' ? 'text-[15px]' : 'text-[19px]',
              )}
            >
              {formatMetricValue(
                insight.metric.value,
                insight.metric.format,
                currency,
                insight.metric.format !== 'text',
              )}
            </p>
          )}
        </div>
      </CardHeader>
      <CardContent className="flex flex-1 flex-col gap-3 pt-0">
        <p className="text-[11.5px] leading-relaxed text-slate-600">{insight.detail}</p>
        {insight.evidence.length > 0 && (
          <ul className="space-y-1 rounded-lg border border-border/60 bg-background/60 px-2.5 py-2">
            {insight.evidence.map((line) => (
              <li
                key={line}
                className="flex items-start gap-1.5 text-[10.5px] leading-snug text-slate-600"
              >
                <span className="mt-1 size-1 shrink-0 rounded-full bg-primary/60" />
                {line}
              </li>
            ))}
          </ul>
        )}
        {insight.columns.length > 0 && (
          <div className="mt-auto flex flex-wrap items-center gap-1">
            <span className="text-[10px] text-muted-foreground">Calculated from</span>
            {insight.columns.map((column) => (
              <Badge key={column} variant="outline" className="font-normal">
                {formatColumnLabel(column)}
              </Badge>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  )
}

export function InsightsPage() {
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
  const [data, setData] = useState<InsightsResponse | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [nonce, setNonce] = useState(0)

  useEffect(() => {
    if (!selectedId || !effectiveMapping) {
      setData(null)
      setLoading(false)
      setError(null)
      return
    }

    let cancelled = false
    setLoading(true)
    setError(null)
    fetchInsights(selectedId, version, effectiveMapping, filters)
      .then((result) => {
        if (cancelled) return
        setData(result)
      })
      .catch((caught: unknown) => {
        if (cancelled) return
        setData(null)
        setError(
          caught instanceof ApiError
            ? caught.message
            : 'Insights could not be calculated. Your data is unchanged — try again.',
        )
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [selectedId, version, effectiveMapping, filters, nonce])

  const activeFilters = useMemo(() => filterLabels(filters), [filters])
  const refresh = useCallback(() => setNonce((value) => value + 1), [])

  if (!datasets.length || !selectedId) {
    return (
      <div className="page-container space-y-5">
        <PageHeader
          title="Insights"
          description="Plain-English findings calculated from your own data — what changed, where it is concentrated and what looks unusual."
        />
        <Card>
          <CardContent className="flex flex-col items-center px-6 py-12 text-center">
            <span className="grid size-12 place-items-center rounded-2xl bg-primary-soft text-primary">
              {sessionExpired ? <AlertTriangle className="size-6" /> : <Sparkles className="size-6" />}
            </span>
            <h3 className="mt-3 text-base font-semibold text-slate-900">
              {sessionExpired ? 'Dataset unavailable' : 'Upload a dataset to generate insights'}
            </h3>
            <p className="mt-1.5 max-w-md text-[12.5px] leading-relaxed text-muted-foreground">
              Insights only describe the dataset you upload and select. Nothing is sent to an AI
              provider, and demo data is never used for findings.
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
        title="Insights"
        description="Findings calculated with pandas over the selected upload and filters: trends, top performers, unusual periods and data-quality notes. Every claim shows the numbers behind it."
        actions={
          <>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={refresh}
              disabled={loading || !effectiveMapping}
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
          A previous dataset was removed from the local library. Insights use the dataset selected
          above.
        </div>
      )}

      {catalogLoading && !catalog && (
        <div className="space-y-4">
          <Skeleton className="h-20 rounded-xl" />
          <div className="grid gap-4 md:grid-cols-2">
            <Skeleton className="h-48 rounded-xl" />
            <Skeleton className="h-48 rounded-xl" />
          </div>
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
            Column roles could not be prepared for this dataset, so findings cannot be calculated
            accurately yet. Review the columns on the Analytics page, then return here.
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
                className="inline-flex items-center gap-1 font-semibold text-primary hover:underline"
              >
                Review mappings <ArrowUpRight className="size-3" />
              </Link>
            </div>
          )}

          {activeFilters.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 rounded-lg border border-primary/20 bg-primary-soft/40 px-3.5 py-2.5 text-[11.5px] text-slate-700">
              <BarChart3 className="size-3.5 text-primary" />
              Findings respect {activeFilters.length} active analytics filter
              {activeFilters.length === 1 ? '' : 's'}:
              <span className="truncate font-medium">{activeFilters.join(' · ')}</span>
              <Link to="/analytics" className="font-semibold text-primary hover:underline">
                Adjust
              </Link>
            </div>
          )}

          {error && (
            <Card className="border-red-200 bg-red-50/50">
              <CardContent className="flex flex-col items-start gap-2 p-5">
                <p className="flex items-center gap-2 text-[13px] font-semibold text-slate-900">
                  <AlertTriangle className="size-4 text-red-600" /> Insights could not be calculated
                </p>
                <p className="text-[12px] text-slate-600">{error}</p>
                <Button type="button" size="sm" onClick={refresh}>
                  Try again
                </Button>
              </CardContent>
            </Card>
          )}

          {loading && !data && (
            <div className="grid gap-4 md:grid-cols-2">
              {Array.from({ length: 4 }).map((_, index) => (
                <Skeleton key={index} className="h-48 rounded-xl" />
              ))}
            </div>
          )}

          {data && (
            <>
              <Card>
                <CardContent className="grid gap-4 px-4 py-3.5 sm:grid-cols-2 lg:grid-cols-4">
                  <SummaryStat
                    label="Rows analysed"
                    value={`${formatNumber(data.filtered_rows)}${
                      data.filtered_rows !== data.total_rows
                        ? ` of ${formatNumber(data.total_rows)}`
                        : ''
                    }`}
                  />
                  <SummaryStat
                    label="Columns"
                    value={`${formatNumber(data.summary.columns)} (${formatNumber(data.summary.numeric_columns)} numeric)`}
                  />
                  <SummaryStat
                    label="Date range"
                    value={
                      data.summary.date_range
                        ? `${data.summary.date_range.min} → ${data.summary.date_range.max}`
                        : 'No date column'
                    }
                  />
                  <SummaryStat
                    label="Dataset"
                    value={`${data.dataset.filename} · ${data.dataset.version_label}`}
                  />
                </CardContent>
              </Card>

              {data.warnings.length > 0 && (
                <div className="space-y-1 rounded-lg border border-amber-200 bg-amber-50/60 px-3.5 py-2.5">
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

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-[11.5px] text-muted-foreground">
                  <ShieldCheck className="size-3.5 text-primary" />
                  {data.insights.length} finding{data.insights.length === 1 ? '' : 's'} calculated
                  deterministically — no AI wording is used.
                </div>
                <span className="flex items-center gap-1 text-[10.5px] text-muted-foreground">
                  <Clock className="size-3" />
                  {formatAnalysisTime(data.generated_at)}
                </span>
              </div>

              {data.insights.length === 0 ? (
                <Card>
                  <CardContent className="flex flex-col items-center px-6 py-12 text-center">
                    <span className="grid size-12 place-items-center rounded-2xl bg-primary-soft text-primary">
                      <ShieldCheck className="size-6" />
                    </span>
                    <h3 className="mt-3 text-base font-semibold text-slate-900">
                      No notable findings
                    </h3>
                    <p className="mt-1.5 max-w-md text-[12.5px] leading-relaxed text-muted-foreground">
                      There are no unusual periods, concentrated groups or data-quality issues worth
                      flagging for the current selection. Widen or remove filters to look at the
                      full dataset.
                    </p>
                    <Button asChild variant="outline" size="sm" className="mt-4">
                      <Link to="/analytics">
                        <Database className="size-4" /> Open Analytics
                      </Link>
                    </Button>
                  </CardContent>
                </Card>
              ) : (
                <div className="grid gap-4 md:grid-cols-2">
                  {data.insights.map((insight) => (
                    <InsightCard key={insight.id} insight={insight} currency={data.currency} />
                  ))}
                </div>
              )}
            </>
          )}
        </>
      )}
    </div>
  )
}
