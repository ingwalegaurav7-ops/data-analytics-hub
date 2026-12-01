import {
  ArrowDown,
  ArrowUp,
  Eye,
  EyeOff,
  Loader2,
  Maximize2,
  Minimize2,
  Trash2,
  TriangleAlert,
} from 'lucide-react'

import { DynamicChart } from '@/components/analytics/dynamic-chart'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import type { ChartSpec, ChartType, ColumnMapping } from '@/lib/analytics'
import type {
  ComputedDashboardWidget,
  DashboardWidget,
  KpiAggregation,
  KpiFormat,
} from '@/lib/dashboards'
import { formatMetricValue } from '@/lib/format'
import { cn } from '@/lib/utils'

const CHART_TYPES: Array<{ value: ChartType; label: string }> = [
  { value: 'line', label: 'Line' },
  { value: 'area', label: 'Area' },
  { value: 'bar', label: 'Bar' },
  { value: 'horizontal_bar', label: 'Horizontal bar' },
  { value: 'stacked_bar', label: 'Stacked bar' },
  { value: 'donut', label: 'Donut' },
  { value: 'scatter', label: 'Scatter' },
  { value: 'histogram', label: 'Histogram' },
]

const AGGREGATIONS: Array<{ value: ChartSpec['aggregation']; label: string }> = [
  { value: 'sum', label: 'Sum' },
  { value: 'avg', label: 'Average' },
  { value: 'count', label: 'Count' },
  { value: 'min', label: 'Minimum' },
  { value: 'max', label: 'Maximum' },
]

const KPI_AGGREGATIONS: Array<{ value: KpiAggregation; label: string }> = [
  { value: 'sum', label: 'Sum' },
  { value: 'avg', label: 'Average' },
  { value: 'count', label: 'Count' },
  { value: 'distinct', label: 'Distinct count' },
  { value: 'min', label: 'Minimum' },
  { value: 'max', label: 'Maximum' },
]

const KPI_FORMATS: Array<{ value: KpiFormat; label: string }> = [
  { value: 'currency', label: 'Currency' },
  { value: 'number', label: 'Number' },
  { value: 'percent', label: 'Percentage' },
]

function defaultKpiFormat(column: string | null, mapping: ColumnMapping): KpiFormat {
  if (
    column === '__revenue__' ||
    (column &&
      (column === mapping.revenue ||
        column === mapping.price ||
        column === mapping.cost ||
        column === mapping.profit))
  ) {
    return 'currency'
  }
  return 'number'
}

function unique(values: Array<string | null | undefined>): string[] {
  return Array.from(new Set(values.filter((value): value is string => Boolean(value))))
}

const selectClass =
  'h-8 w-full rounded-md border border-input bg-card px-2 text-[11px] text-slate-800'

function ErrorNote({ message }: { message: string }) {
  return (
    <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50/70 px-2.5 py-2 text-[11px] leading-snug text-amber-900">
      <TriangleAlert className="mt-0.5 size-3.5 shrink-0" />
      <span>{message}</span>
    </div>
  )
}

export function DashboardWidgetCard({
  widget,
  computed,
  currency,
  mapping,
  index,
  total,
  onPatch,
  onMove,
  onRemove,
}: {
  widget: DashboardWidget
  computed: ComputedDashboardWidget | undefined
  currency: string | null
  mapping: ColumnMapping
  index: number
  total: number
  onPatch: (patch: Partial<DashboardWidget>) => void
  onMove: (direction: -1 | 1) => void
  onRemove: () => void
}) {
  const hidden = !widget.visible
  const chart = widget.chart
  const kpiSpec = widget.kpi ?? null
  const hasRevenue = Boolean(
    mapping.revenue || (mapping.price && mapping.quantity),
  )
  const kpiMetric = kpiSpec ? (kpiSpec.column ?? '__count__') : '__preset__'

  const roleColumns = unique([
    mapping.date,
    mapping.revenue,
    mapping.price,
    mapping.quantity,
    mapping.product,
    mapping.category,
    mapping.location,
    mapping.cost,
    mapping.profit,
    ...mapping.numeric,
    ...mapping.categorical,
  ])
  const numericColumns = unique([
    mapping.revenue,
    mapping.price,
    mapping.quantity,
    mapping.cost,
    mapping.profit,
    ...mapping.numeric,
  ])
  const categoricalColumns = unique([
    mapping.product,
    mapping.category,
    mapping.location,
    ...mapping.categorical,
  ])
  // Distinct counts work on text columns too; other aggregations are numeric.
  const metricColumns =
    kpiSpec?.aggregation === 'distinct' ? roleColumns : numericColumns

  const changeType = (type: ChartType) => {
    if (!chart) return
    let next: ChartSpec = { ...chart, type }
    if (type === 'histogram') {
      next = {
        ...next,
        x: numericColumns[0] ?? chart.x,
        y: '__count__',
        aggregation: 'count',
        group_by: null,
      }
    } else if (type === 'scatter') {
      next = {
        ...next,
        x: numericColumns[0] ?? chart.x,
        y: numericColumns[1] ?? numericColumns[0] ?? null,
        aggregation: 'sum',
        group_by: null,
      }
    } else if (type === 'line' || type === 'area') {
      next = {
        ...next,
        x: mapping.date ?? chart.x,
        group_by: chart.group_by,
      }
    } else {
      next = {
        ...next,
        x: mapping.category ?? mapping.product ?? mapping.location ?? chart.x,
        group_by: null,
      }
    }
    onPatch({ chart: next })
  }

  return (
    <Card
      className={cn(
        'flex h-full min-w-0 flex-col overflow-hidden transition-opacity',
        widget.width === 'full' && 'md:col-span-2',
        hidden && 'border-dashed opacity-70',
      )}
    >
      <div className="flex flex-wrap items-center gap-1.5 border-b border-border/70 bg-secondary/25 px-2.5 py-1.5">
        <input
          value={widget.title}
          onChange={(event) => onPatch({ title: event.target.value })}
          aria-label="Widget title"
          maxLength={120}
          className="min-w-[8rem] flex-1 rounded border border-transparent bg-transparent px-1 py-0.5 text-[12.5px] font-semibold text-slate-900 outline-none transition-colors hover:border-border focus:border-primary/60 focus:bg-card"
        />
        <Badge variant={widget.kind === 'kpi' ? 'info' : 'secondary'}>
          {widget.kind === 'kpi' ? 'KPI' : 'Chart'}
        </Badge>
        {hidden && <Badge variant="warning">Hidden</Badge>}
        <div className="flex items-center gap-0.5">
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            title="Move earlier"
            aria-label="Move widget earlier"
            disabled={index === 0}
            onClick={() => onMove(-1)}
          >
            <ArrowUp className="size-3.5" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            title="Move later"
            aria-label="Move widget later"
            disabled={index === total - 1}
            onClick={() => onMove(1)}
          >
            <ArrowDown className="size-3.5" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            title={widget.width === 'full' ? 'Use half width' : 'Use full width'}
            aria-label={widget.width === 'full' ? 'Use half width' : 'Use full width'}
            onClick={() =>
              onPatch({ width: widget.width === 'full' ? 'half' : 'full' })
            }
          >
            {widget.width === 'full' ? (
              <Minimize2 className="size-3.5" />
            ) : (
              <Maximize2 className="size-3.5" />
            )}
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            title={hidden ? 'Show widget' : 'Hide widget'}
            aria-label={hidden ? 'Show widget' : 'Hide widget'}
            onClick={() => onPatch({ visible: !widget.visible })}
          >
            {hidden ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            title="Remove widget"
            aria-label="Remove widget"
            className="text-red-700 hover:bg-red-50 hover:text-red-800"
            onClick={onRemove}
          >
            <Trash2 className="size-3.5" />
          </Button>
        </div>
      </div>

      <CardContent className="flex-1 p-3">
        {widget.kind === 'kpi' ? (
          computed?.error ? (
            <ErrorNote message={computed.error} />
          ) : computed?.kpi ? (
            <div className="space-y-1.5">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-primary">
                {computed.kpi.label}
              </p>
              <p className="truncate text-[24px] font-bold leading-none tracking-tight text-slate-900">
                {formatMetricValue(
                  computed.kpi.value,
                  computed.kpi.format,
                  currency,
                  false,
                  computed.kpi.decimals,
                )}
              </p>
              {computed.kpi.change !== undefined && (
                <p
                  className={cn(
                    'text-[11px] font-semibold',
                    computed.kpi.change >= 0 ? 'text-emerald-700' : 'text-red-700',
                  )}
                >
                  {computed.kpi.change >= 0 ? '+' : ''}
                  {computed.kpi.change.toFixed(1)}%
                  {computed.kpi.comparison ? ` ${computed.kpi.comparison}` : ''}
                </p>
              )}
              <p className="line-clamp-2 text-[10px] leading-snug text-muted-foreground">
                {computed.kpi.definition}
              </p>
            </div>
          ) : (
            <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
              <Loader2 className="size-3.5 animate-spin" /> Calculating…
            </p>
          )
        ) : computed?.error ? (
          <ErrorNote message={computed.error} />
        ) : computed?.chart ? (
          <div>
            <DynamicChart chart={computed.chart} currency={currency} height={210} />
            {computed.chart.warnings?.length > 0 && (
              <p className="mt-1 text-[10px] leading-snug text-amber-700">
                {computed.chart.warnings[0]}
              </p>
            )}
          </div>
        ) : (
          <p className="flex items-center gap-1.5 py-8 text-[11px] text-muted-foreground">
            <Loader2 className="size-3.5 animate-spin" /> Calculating chart…
          </p>
        )}
      </CardContent>

      {widget.kind === 'kpi' && (
        <div className="grid grid-cols-3 gap-2 border-t border-border/70 bg-secondary/15 px-2.5 py-2">
          <label className="col-span-3 space-y-0.5">
            <span className="block text-[9.5px] font-semibold uppercase tracking-wide text-muted-foreground">
              Metric
            </span>
            <select
              value={kpiMetric}
              onChange={(event) => {
                const value = event.target.value
                if (value === '__preset__') {
                  onPatch({ kpi: null })
                  return
                }
                const column = value === '__count__' ? null : value
                const aggregation: KpiAggregation = column
                  ? kpiSpec?.aggregation === 'count'
                    ? 'sum'
                    : (kpiSpec?.aggregation ?? 'sum')
                  : 'count'
                onPatch({
                  kpi_id: null,
                  kpi: {
                    column,
                    aggregation,
                    format: defaultKpiFormat(column, mapping),
                    decimals: kpiSpec?.decimals ?? 0,
                  },
                })
              }}
              className={selectClass}
              aria-label="KPI metric"
            >
              {!kpiSpec && (
                <option value="__preset__">
                  Preset · {computed?.kpi?.label ?? widget.kpi_id}
                </option>
              )}
              {hasRevenue && <option value="__revenue__">Revenue</option>}
              <option value="__count__">Row count</option>
              {metricColumns.map((column) => (
                <option key={column} value={column}>
                  {column}
                </option>
              ))}
            </select>
          </label>

          <label className="space-y-0.5">
            <span className="block text-[9.5px] font-semibold uppercase tracking-wide text-muted-foreground">
              Aggregate
            </span>
            <select
              value={kpiSpec?.aggregation ?? 'sum'}
              disabled={!kpiSpec}
              onChange={(event) => {
                if (!kpiSpec) return
                onPatch({
                  kpi: {
                    ...kpiSpec,
                    aggregation: event.target.value as KpiAggregation,
                  },
                })
              }}
              className={selectClass}
              aria-label="KPI aggregation"
            >
              {KPI_AGGREGATIONS.map((item) => (
                <option key={item.value} value={item.value}>
                  {item.label}
                </option>
              ))}
            </select>
          </label>

          <label className="space-y-0.5">
            <span className="block text-[9.5px] font-semibold uppercase tracking-wide text-muted-foreground">
              Format
            </span>
            <select
              value={kpiSpec?.format ?? 'number'}
              disabled={!kpiSpec}
              onChange={(event) => {
                if (!kpiSpec) return
                onPatch({
                  kpi: { ...kpiSpec, format: event.target.value as KpiFormat },
                })
              }}
              className={selectClass}
              aria-label="KPI format"
            >
              {KPI_FORMATS.map((item) => (
                <option key={item.value} value={item.value}>
                  {item.label}
                </option>
              ))}
            </select>
          </label>

          <label className="space-y-0.5">
            <span className="block text-[9.5px] font-semibold uppercase tracking-wide text-muted-foreground">
              Decimals
            </span>
            <select
              value={String(kpiSpec?.decimals ?? 0)}
              disabled={!kpiSpec}
              onChange={(event) => {
                if (!kpiSpec) return
                onPatch({
                  kpi: { ...kpiSpec, decimals: Number(event.target.value) },
                })
              }}
              className={selectClass}
              aria-label="KPI decimals"
            >
              {[0, 1, 2, 3, 4].map((value) => (
                <option key={value} value={value}>
                  {value}
                </option>
              ))}
            </select>
          </label>
        </div>
      )}

      {widget.kind === 'chart' && chart && (
        <div className="grid grid-cols-2 gap-2 border-t border-border/70 bg-secondary/15 px-2.5 py-2 sm:grid-cols-3">
          <label className="space-y-0.5">
            <span className="block text-[9.5px] font-semibold uppercase tracking-wide text-muted-foreground">
              Chart type
            </span>
            <select
              value={chart.type}
              onChange={(event) => changeType(event.target.value as ChartType)}
              className={selectClass}
              aria-label="Chart type"
            >
              {CHART_TYPES.map((item) => (
                <option key={item.value} value={item.value}>
                  {item.label}
                </option>
              ))}
            </select>
          </label>

          <label className="space-y-0.5">
            <span className="block text-[9.5px] font-semibold uppercase tracking-wide text-muted-foreground">
              X axis
            </span>
            <select
              value={chart.x ?? ''}
              onChange={(event) =>
                onPatch({
                  chart: { ...chart, x: event.target.value || null },
                })
              }
              className={selectClass}
              aria-label="X axis column"
            >
              {roleColumns.length === 0 && <option value="">No mapped columns</option>}
              {roleColumns.map((column) => (
                <option key={column} value={column}>
                  {column}
                </option>
              ))}
            </select>
          </label>

          <label className="space-y-0.5">
            <span className="block text-[9.5px] font-semibold uppercase tracking-wide text-muted-foreground">
              Measure
            </span>
            <select
              value={chart.y ?? ''}
              onChange={(event) => {
                const y = event.target.value || null
                onPatch({
                  chart: {
                    ...chart,
                    y,
                    aggregation:
                      y === '__count__'
                        ? 'count'
                        : chart.aggregation === 'count'
                          ? 'sum'
                          : chart.aggregation,
                  },
                })
              }}
              className={selectClass}
              aria-label="Measure"
            >
              <option value="__revenue__">Revenue</option>
              <option value="__count__">Row count</option>
              {numericColumns.map((column) => (
                <option key={column} value={column}>
                  {column}
                </option>
              ))}
            </select>
          </label>

          <label className="space-y-0.5">
            <span className="block text-[9.5px] font-semibold uppercase tracking-wide text-muted-foreground">
              Aggregate
            </span>
            <select
              value={chart.aggregation}
              onChange={(event) =>
                onPatch({
                  chart: {
                    ...chart,
                    aggregation: event.target.value as ChartSpec['aggregation'],
                  },
                })
              }
              className={selectClass}
              aria-label="Aggregation"
            >
              {AGGREGATIONS.map((item) => (
                <option key={item.value} value={item.value}>
                  {item.label}
                </option>
              ))}
            </select>
          </label>

          <label className="space-y-0.5">
            <span className="block text-[9.5px] font-semibold uppercase tracking-wide text-muted-foreground">
              Group by
            </span>
            <select
              value={chart.group_by ?? ''}
              onChange={(event) =>
                onPatch({
                  chart: { ...chart, group_by: event.target.value || null },
                })
              }
              className={selectClass}
              aria-label="Group by column"
            >
              <option value="">No grouping</option>
              {categoricalColumns.map((column) => (
                <option key={column} value={column}>
                  {column}
                </option>
              ))}
            </select>
          </label>

          <label className="space-y-0.5">
            <span className="block text-[9.5px] font-semibold uppercase tracking-wide text-muted-foreground">
              Limit
            </span>
            <select
              value={String(chart.limit)}
              onChange={(event) =>
                onPatch({ chart: { ...chart, limit: Number(event.target.value) } })
              }
              className={selectClass}
              aria-label="Chart limit"
            >
              {[5, 8, 10, 15, 20, 30, 50].map((value) => (
                <option key={value} value={value}>
                  Top {value}
                </option>
              ))}
            </select>
          </label>
        </div>
      )}
    </Card>
  )
}
