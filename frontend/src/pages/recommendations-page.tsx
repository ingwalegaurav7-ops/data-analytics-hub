import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  AlertTriangle,
  ArrowUpRight,
  BarChart3,
  Check,
  CheckCircle2,
  Clock,
  Database,
  Filter,
  Lightbulb,
  Loader2,
  Package,
  PieChart,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  TrendingUp,
  UploadCloud,
  Users,
  Wallet,
  X,
  type LucideIcon,
} from 'lucide-react'

import { DatasetSelector } from '@/components/analytics/dataset-selector'
import { PageHeader } from '@/components/common/page-header'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { useAnalytics } from '@/context/analytics-context'
import { useNotifications } from '@/context/notification-context'
import { ApiError } from '@/lib/api'
import {
  formatAnalysisTime,
  formatColumnLabel,
  formatMetricValue,
  formatNumber,
} from '@/lib/format'
import {
  fetchRecommendations,
  reviewRecommendation,
  type Recommendation,
  type RecommendationCategory,
  type RecommendationPriority,
  type RecommendationsResponse,
  type ReviewStatus,
} from '@/lib/recommendations'
import { cn } from '@/lib/utils'

const CATEGORY_META: Record<
  RecommendationCategory,
  { label: string; icon: LucideIcon; className: string }
> = {
  growth: {
    label: 'Growth',
    icon: TrendingUp,
    className: 'bg-emerald-50 text-emerald-700',
  },
  profitability: {
    label: 'Profitability',
    icon: Wallet,
    className: 'bg-amber-50 text-amber-700',
  },
  product: {
    label: 'Product',
    icon: Package,
    className: 'bg-sky-50 text-sky-700',
  },
  customer: {
    label: 'Customer',
    icon: Users,
    className: 'bg-violet-50 text-violet-700',
  },
  concentration: {
    label: 'Concentration',
    icon: PieChart,
    className: 'bg-rose-50 text-rose-700',
  },
  data_quality: {
    label: 'Data quality',
    icon: ShieldAlert,
    className: 'bg-slate-100 text-slate-700',
  },
}

const CATEGORY_ORDER = Object.keys(CATEGORY_META) as RecommendationCategory[]

const PRIORITY_META: Record<
  RecommendationPriority,
  { label: string; variant: 'destructive' | 'warning' | 'secondary' }
> = {
  high: { label: 'High priority', variant: 'destructive' },
  medium: { label: 'Medium priority', variant: 'warning' },
  low: { label: 'Low priority', variant: 'secondary' },
}

const STATUS_LABEL: Record<ReviewStatus, string> = {
  open: 'Open',
  acknowledged: 'Acknowledged',
  dismissed: 'Dismissed',
}

const STATUS_BADGE: Record<ReviewStatus, 'info' | 'success' | 'secondary'> = {
  open: 'info',
  acknowledged: 'success',
  dismissed: 'secondary',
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

function recomputeSummary(items: Recommendation[]): RecommendationsResponse['summary'] {
  const categories: Partial<Record<RecommendationCategory, number>> = {}
  const priorities: Record<RecommendationPriority, number> = {
    high: 0,
    medium: 0,
    low: 0,
  }
  const reviews: Record<ReviewStatus, number> = {
    open: 0,
    acknowledged: 0,
    dismissed: 0,
  }
  for (const item of items) {
    categories[item.category] = (categories[item.category] ?? 0) + 1
    priorities[item.priority] += 1
    reviews[item.review_status] += 1
  }
  return { total: items.length, categories, priorities, reviews }
}

function RecommendationCard({
  item,
  currency,
  updating,
  onReview,
}: {
  item: Recommendation
  currency: string | null
  updating: boolean
  onReview: (status: ReviewStatus) => void
}) {
  const category = CATEGORY_META[item.category] ?? CATEGORY_META.data_quality
  const CategoryIcon = category.icon
  const priority = PRIORITY_META[item.priority]
  const dismissed = item.review_status === 'dismissed'

  return (
    <Card
      className={cn(
        'flex h-full flex-col overflow-hidden transition-opacity',
        dismissed && 'opacity-65',
      )}
    >
      <div className="flex flex-wrap items-start justify-between gap-2 border-b border-border/70 bg-secondary/20 px-4 py-2.5">
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          <span
            className={cn(
              'grid size-7 shrink-0 place-items-center rounded-lg',
              category.className,
            )}
          >
            <CategoryIcon className="size-3.5" />
          </span>
          <Badge variant="outline">{category.label}</Badge>
          <Badge variant={priority.variant}>{priority.label}</Badge>
          <Badge variant={STATUS_BADGE[item.review_status]}>
            {STATUS_LABEL[item.review_status]}
          </Badge>
        </div>
        {item.metric && (
          <p
            className={cn(
              'shrink-0 font-semibold tabular-nums text-slate-900',
              item.metric.format === 'text' ? 'text-[14px]' : 'text-[18px]',
            )}
          >
            {formatMetricValue(
              item.metric.value,
              item.metric.format,
              currency,
              item.metric.format !== 'text',
            )}
          </p>
        )}
      </div>

      <CardContent className="flex flex-1 flex-col gap-3 p-4">
        <div>
          <h3 className="text-[14px] font-semibold leading-snug text-slate-900">
            {item.title}
          </h3>
          <p className="mt-1 text-[11.5px] leading-relaxed text-slate-600">
            {item.summary}
          </p>
        </div>

        <div className="rounded-lg border border-primary/20 bg-primary-soft/40 px-3 py-2.5">
          <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wide text-primary">
            <Lightbulb className="size-3.5" /> Recommended action
          </p>
          <p className="mt-1 text-[11.5px] leading-relaxed text-slate-700">
            {item.action}
          </p>
        </div>

        {item.evidence.length > 0 && (
          <details className="group overflow-hidden rounded-lg border border-primary/30 bg-primary-soft/25">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-3 py-2 text-[11px] font-semibold text-primary transition-colors hover:bg-primary-soft/50 [&::-webkit-details-marker]:hidden">
              <span className="flex items-center gap-1.5">
                <BarChart3 className="size-3.5" />
                Supporting calculations ({item.evidence.length})
              </span>
              <span className="inline-flex items-center gap-1 rounded-md border border-primary/30 bg-card px-2 py-0.5 text-[10px] font-semibold text-primary shadow-sm group-open:hidden">
                Show calculations
              </span>
              <span className="hidden items-center gap-1 rounded-md border border-primary/30 bg-card px-2 py-0.5 text-[10px] font-semibold text-primary shadow-sm group-open:inline-flex">
                Hide calculations
              </span>
            </summary>
            <ul className="space-y-1 border-t border-primary/15 px-3 py-2">
              {item.evidence.map((line) => (
                <li
                  key={line}
                  className="flex items-start gap-1.5 text-[10.5px] leading-snug text-slate-600"
                >
                  <span className="mt-1 size-1 shrink-0 rounded-full bg-primary/60" />
                  {line}
                </li>
              ))}
            </ul>
          </details>
        )}

        {item.columns.length > 0 && (
          <div className="flex flex-wrap items-center gap-1">
            <span className="text-[10px] text-muted-foreground">Calculated from</span>
            {item.columns.map((column) => (
              <Badge key={column} variant="outline" className="font-normal">
                {formatColumnLabel(column)}
              </Badge>
            ))}
          </div>
        )}

        <div className="mt-auto flex flex-wrap items-center gap-1.5 border-t border-border/60 pt-2.5">
          {item.review_status !== 'acknowledged' && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={updating}
              onClick={() => onReview('acknowledged')}
            >
              {updating ? (
                <Loader2 className="size-3.5 animate-spin" />
              ) : (
                <Check className="size-3.5" />
              )}
              Acknowledge
            </Button>
          )}
          {item.review_status !== 'dismissed' ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={updating}
              onClick={() => onReview('dismissed')}
              className="text-slate-600"
            >
              <X className="size-3.5" /> Dismiss
            </Button>
          ) : (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={updating}
              onClick={() => onReview('open')}
            >
              <RotateCcw className="size-3.5" /> Reopen
            </Button>
          )}
          {item.review_status === 'acknowledged' && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={updating}
              onClick={() => onReview('open')}
              className="text-slate-600"
            >
              <RotateCcw className="size-3.5" /> Reset
            </Button>
          )}
          {item.reviewed_at && (
            <span className="ml-auto inline-flex items-center gap-1 text-[10px] text-muted-foreground">
              <Clock className="size-3" /> Reviewed {formatAnalysisTime(item.reviewed_at)}
            </span>
          )}
        </div>
      </CardContent>
    </Card>
  )
}

export function RecommendationsPage() {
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
  const [data, setData] = useState<RecommendationsResponse | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [nonce, setNonce] = useState(0)
  const [category, setCategory] = useState<'all' | RecommendationCategory>('all')
  const [statusFilter, setStatusFilter] = useState<'all' | ReviewStatus>('all')
  const [priorityFilter, setPriorityFilter] = useState<'all' | RecommendationPriority>('all')
  const [updatingId, setUpdatingId] = useState<string | null>(null)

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
    fetchRecommendations(selectedId, version, effectiveMapping, filters)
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
            : 'Recommendations could not be calculated. Your data is unchanged — try again.',
        )
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [selectedId, version, effectiveMapping, filters, nonce])

  useEffect(() => {
    setCategory('all')
    setStatusFilter('all')
    setPriorityFilter('all')
  }, [selectedId, version])

  const refresh = useCallback(() => setNonce((value) => value + 1), [])
  const activeFilters = useMemo(() => filterLabels(filters), [filters])

  const visible = useMemo(() => {
    if (!data) return []
    return data.recommendations.filter((item) => {
      if (category !== 'all' && item.category !== category) return false
      if (statusFilter !== 'all' && item.review_status !== statusFilter) return false
      if (priorityFilter !== 'all' && item.priority !== priorityFilter) return false
      return true
    })
  }, [data, category, statusFilter, priorityFilter])

  const handleReview = async (item: Recommendation, status: ReviewStatus) => {
    if (!selectedId || !data || updatingId) return
    setUpdatingId(item.id)
    try {
      const result = await reviewRecommendation(
        selectedId,
        item.id,
        data.version,
        status,
      )
      setData((current) => {
        if (!current) return current
        const recommendations = current.recommendations.map((entry) =>
          entry.id === item.id
            ? {
                ...entry,
                review_status: result.status,
                reviewed_at: result.reviewed_at,
              }
            : entry,
        )
        return {
          ...current,
          recommendations,
          summary: recomputeSummary(recommendations),
        }
      })
    } catch (caught) {
      notify({
        type: 'error',
        title: 'Review status could not be saved',
        message:
          caught instanceof ApiError
            ? caught.message
            : 'The change was not stored. Try again.',
        dedupeKey: 'recommendation-review-error',
      })
    } finally {
      setUpdatingId(null)
    }
  }

  if (!datasets.length || !selectedId) {
    return (
      <div className="page-container space-y-5">
        <PageHeader
          title="Recommendations"
          description="Prioritised, evidence-based actions calculated from your own dataset — what to fix, protect or investigate next."
        />
        <Card>
          <CardContent className="flex flex-col items-center px-6 py-12 text-center">
            <span className="grid size-12 place-items-center rounded-2xl bg-primary-soft text-primary">
              {sessionExpired ? (
                <AlertTriangle className="size-6" />
              ) : (
                <Lightbulb className="size-6" />
              )}
            </span>
            <h3 className="mt-3 text-base font-semibold text-slate-900">
              {sessionExpired
                ? 'Dataset unavailable'
                : 'Upload a dataset to get recommendations'}
            </h3>
            <p className="mt-1.5 max-w-md text-[12.5px] leading-relaxed text-muted-foreground">
              Recommendations only use the dataset you select. Each one shows the calculation
              and columns behind it, and nothing is sent to an AI provider.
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
        title="Recommendations"
        description="Deterministic business actions from the selected upload and filters. Priorities reflect the size of the evidence, not an AI opinion, and each card can be acknowledged or dismissed."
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
            <DatasetSelector
              analyzedAt={data?.generated_at ?? null}
              analyzing={loading}
              failed={Boolean(error)}
            />
          </>
        }
      />

      {sessionExpired && (
        <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50/70 px-3.5 py-2.5 text-[11.5px] text-amber-900">
          <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
          A previous dataset was removed from the local library. Recommendations use the
          dataset selected above.
        </div>
      )}

      {catalogLoading && !catalog && (
        <div className="space-y-4">
          <Skeleton className="h-20 rounded-xl" />
          <div className="grid gap-4 md:grid-cols-2">
            <Skeleton className="h-52 rounded-xl" />
            <Skeleton className="h-52 rounded-xl" />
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
            Column roles could not be prepared for this dataset, so recommendations cannot be
            calculated accurately yet. Review the columns on the Analytics page, then return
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
                className="inline-flex items-center gap-1 font-semibold text-primary hover:underline"
              >
                Review mappings <ArrowUpRight className="size-3" />
              </Link>
            </div>
          )}

          {activeFilters.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 rounded-lg border border-primary/20 bg-primary-soft/40 px-3.5 py-2.5 text-[11.5px] text-slate-700">
              <BarChart3 className="size-3.5 text-primary" />
              Recommendations respect {activeFilters.length} active analytics filter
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
                  <AlertTriangle className="size-4 text-red-600" /> Recommendations could not be
                  calculated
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
                <Skeleton key={index} className="h-64 rounded-xl" />
              ))}
            </div>
          )}

          {data && (
            <>
              <Card>
                <CardContent className="grid gap-4 px-4 py-3.5 sm:grid-cols-2 lg:grid-cols-4">
                  {[
                    {
                      label: 'Recommendations',
                      value: formatNumber(data.summary.total),
                      hint: `${data.recommendations.length} in this selection`,
                    },
                    {
                      label: 'High priority',
                      value: formatNumber(data.summary.priorities.high ?? 0),
                      hint: 'Large, measurable evidence',
                    },
                    {
                      label: 'Open reviews',
                      value: formatNumber(data.summary.reviews.open ?? 0),
                      hint: 'Not yet acknowledged',
                    },
                    {
                      label: 'Acknowledged',
                      value: formatNumber(data.summary.reviews.acknowledged ?? 0),
                      hint: 'Saved for this data version',
                    },
                  ].map((stat) => (
                    <div key={stat.label} className="min-w-0">
                      <p className="text-[10.5px] font-medium uppercase tracking-wide text-muted-foreground">
                        {stat.label}
                      </p>
                      <p className="mt-0.5 text-lg font-semibold tabular-nums text-slate-900">
                        {stat.value}
                      </p>
                      <p className="text-[10px] text-muted-foreground">{stat.hint}</p>
                    </div>
                  ))}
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

              <div className="flex flex-col gap-3 rounded-xl border border-border/80 bg-card p-3 shadow-sm">
                <div className="flex flex-wrap items-center gap-1.5">
                  <Filter className="mr-1 size-3.5 text-primary" />
                  <button
                    type="button"
                    onClick={() => setCategory('all')}
                    className={cn(
                      'rounded-md border px-2.5 py-1 text-[11.5px] font-semibold transition-colors',
                      category === 'all'
                        ? 'border-primary bg-primary text-primary-foreground'
                        : 'border-slate-300 bg-secondary/60 text-slate-700 hover:bg-secondary',
                    )}
                  >
                    All categories ({data.summary.total})
                  </button>
                  {CATEGORY_ORDER.filter(
                    (key) => (data.summary.categories[key] ?? 0) > 0,
                  ).map((key) => {
                    const meta = CATEGORY_META[key]
                    const Icon = meta.icon
                    const count = data.summary.categories[key] ?? 0
                    return (
                      <button
                        key={key}
                        type="button"
                        onClick={() => setCategory(key)}
                        className={cn(
                          'inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-[11.5px] font-semibold transition-colors',
                          category === key
                            ? 'border-primary bg-primary text-primary-foreground'
                            : 'border-slate-300 bg-secondary/60 text-slate-700 hover:bg-secondary',
                        )}
                      >
                        <Icon className="size-3" /> {meta.label} ({count})
                      </button>
                    )
                  })}
                </div>

                <div className="flex flex-wrap items-end gap-3">
                  <label className="space-y-0.5">
                    <span className="block text-[9.5px] font-semibold uppercase tracking-wide text-muted-foreground">
                      Review status
                    </span>
                    <select
                      value={statusFilter}
                      onChange={(event) =>
                        setStatusFilter(event.target.value as 'all' | ReviewStatus)
                      }
                      className="h-8 rounded-md border border-input bg-card px-2 text-[11.5px]"
                      aria-label="Filter by review status"
                    >
                      <option value="all">All statuses</option>
                      <option value="open">Open</option>
                      <option value="acknowledged">Acknowledged</option>
                      <option value="dismissed">Dismissed</option>
                    </select>
                  </label>
                  <label className="space-y-0.5">
                    <span className="block text-[9.5px] font-semibold uppercase tracking-wide text-muted-foreground">
                      Priority
                    </span>
                    <select
                      value={priorityFilter}
                      onChange={(event) =>
                        setPriorityFilter(
                          event.target.value as 'all' | RecommendationPriority,
                        )
                      }
                      className="h-8 rounded-md border border-input bg-card px-2 text-[11.5px]"
                      aria-label="Filter by priority"
                    >
                      <option value="all">All priorities</option>
                      <option value="high">High</option>
                      <option value="medium">Medium</option>
                      <option value="low">Low</option>
                    </select>
                  </label>
                  <span className="ml-auto text-[11px] text-muted-foreground">
                    Showing {visible.length} of {data.recommendations.length}
                  </span>
                </div>
              </div>

              {visible.length === 0 ? (
                <Card>
                  <CardContent className="flex flex-col items-center px-6 py-10 text-center">
                    <span className="grid size-12 place-items-center rounded-2xl bg-primary-soft text-primary">
                      <ShieldCheck className="size-6" />
                    </span>
                    <h3 className="mt-3 text-base font-semibold text-slate-900">
                      Nothing matches these filters
                    </h3>
                    <p className="mt-1.5 max-w-md text-[12.5px] leading-relaxed text-muted-foreground">
                      No recommendation in this selection has that category, priority and
                      review status. Clear the filters to see every card.
                    </p>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="mt-4"
                      onClick={() => {
                        setCategory('all')
                        setStatusFilter('all')
                        setPriorityFilter('all')
                      }}
                    >
                      Clear filters
                    </Button>
                  </CardContent>
                </Card>
              ) : (
                <div className="grid items-start gap-4 md:grid-cols-2">
                  {visible.map((item) => (
                    <RecommendationCard
                      key={item.id}
                      item={item}
                      currency={data.currency}
                      updating={updatingId === item.id}
                      onReview={(status) => void handleReview(item, status)}
                    />
                  ))}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 text-[10.5px] text-muted-foreground">
                <span className="inline-flex items-center gap-1">
                  <Database className="size-3" />
                  {data.dataset.filename} · {data.dataset.version_label} ·{' '}
                  {formatNumber(data.filtered_rows)} of {formatNumber(data.total_rows)} rows
                </span>
                <span className="inline-flex items-center gap-1">
                  <CheckCircle2 className="size-3 text-primary" />
                  Calculated {formatAnalysisTime(data.generated_at)} · deterministic rules, no AI
                  wording
                </span>
              </div>
            </>
          )}
        </>
      )}
    </div>
  )
}
