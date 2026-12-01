import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'

import type { BuiltChart, DefaultChart, MetricFormat } from '@/lib/analytics'
import { formatMetricValue } from '@/lib/format'

const COLORS = [
  'hsl(var(--chart-1))',
  'hsl(var(--chart-2))',
  'hsl(var(--chart-3))',
  'hsl(var(--chart-5))',
  'hsl(var(--chart-4))',
  '#7c3aed',
  '#db2777',
  '#0891b2',
]

type ChartLike = DefaultChart | BuiltChart

const TOOLTIP_STYLE = {
  borderRadius: 10,
  border: '1px solid hsl(var(--border))',
  background: '#ffffff',
  boxShadow: '0 10px 30px -6px rgb(15 23 42 / 0.18)',
  fontSize: 12,
  padding: '8px 10px',
} as const

function axisValue(value: number, format: MetricFormat, currency: string | null) {
  return formatMetricValue(value, format, currency, true)
}

export function DynamicChart({
  chart,
  currency,
  height = 280,
}: {
  chart: ChartLike
  currency: string | null
  height?: number
}) {
  const isScatter = chart.type === 'scatter'
  const built = chart as BuiltChart
  const defaults = chart as DefaultChart
  const rows =
    !isScatter && built.rows
      ? built.rows
      : !isScatter && defaults.points
        ? defaults.points.map((point) => ({ label: point.label, Value: point.value }))
        : []
  const series =
    built.series && built.series.length
      ? built.series
      : rows.length
        ? ['Value']
        : []
  const scatterPoints = isScatter ? (built.points ?? []) : []

  if (isScatter ? scatterPoints.length === 0 : rows.length === 0) {
    return (
      <div
        className="flex flex-col items-center justify-center rounded-lg border border-dashed border-border bg-secondary/20 px-4 text-center"
        style={{ height }}
      >
        <p className="text-[12.5px] font-semibold text-slate-700">No chart data</p>
        <p className="mt-1 max-w-xs text-[11px] text-muted-foreground">
          The current filters or columns do not produce any points. Clear a filter or choose
          another column.
        </p>
      </div>
    )
  }

  const tooltipFormatter = (value: unknown, name: unknown) => [
    formatMetricValue(Number(value), chart.format, currency),
    String(name),
  ]

  if (isScatter) {
    return (
      <div style={{ height }} className="w-full">
        <ResponsiveContainer width="100%" height="100%">
          <ScatterChart margin={{ top: 10, right: 16, left: 0, bottom: 8 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="hsl(215 22% 82%)" />
            <XAxis
              type="number"
              dataKey="x"
              name={chart.x_label}
              tickLine={false}
              axisLine={false}
              tick={{ fontSize: 10, fill: 'hsl(215 20% 35%)' }}
              tickFormatter={(value: number) => axisValue(value, chart.format, currency)}
            />
            <YAxis
              type="number"
              dataKey="y"
              name={chart.y_label}
              tickLine={false}
              axisLine={false}
              tick={{ fontSize: 10, fill: 'hsl(215 20% 35%)' }}
              tickFormatter={(value: number) => axisValue(value, chart.format, currency)}
              width={56}
            />
            <Tooltip contentStyle={TOOLTIP_STYLE} formatter={tooltipFormatter} cursor={{ strokeDasharray: '3 3' }} />
            <Scatter data={scatterPoints} fill="hsl(var(--chart-1))" isAnimationActive={false} />
          </ScatterChart>
        </ResponsiveContainer>
      </div>
    )
  }

  if (chart.type === 'donut') {
    const total = rows.reduce((sum, row) => sum + Number(row.Value ?? 0), 0)
    return (
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center" style={{ minHeight: height }}>
        <div className="relative h-[210px] w-full sm:w-1/2">
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <Pie
                data={rows}
                dataKey="Value"
                nameKey="label"
                innerRadius={52}
                outerRadius={82}
                paddingAngle={2}
                stroke="hsl(var(--panel))"
                strokeWidth={3}
                isAnimationActive={false}
              >
                {rows.map((row, index) => (
                  <Cell key={String(row.label)} fill={COLORS[index % COLORS.length]} />
                ))}
              </Pie>
              <Tooltip
                contentStyle={TOOLTIP_STYLE}
                formatter={(value, name) => [
                  formatMetricValue(Number(value), chart.format, currency),
                  String(name),
                ]}
              />
            </PieChart>
          </ResponsiveContainer>
          <div className="pointer-events-none absolute inset-0 grid place-items-center text-center">
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                Total
              </p>
              <p className="text-sm font-bold text-slate-900">
                {formatMetricValue(total, chart.format, currency, true)}
              </p>
            </div>
          </div>
        </div>
        <ul className="w-full space-y-1.5 sm:w-1/2">
          {rows.slice(0, 6).map((row, index) => (
            <li key={String(row.label)} className="flex items-center gap-2 text-[11.5px]">
              <span
                className="size-2 shrink-0 rounded-full"
                style={{ backgroundColor: COLORS[index % COLORS.length] }}
              />
              <span className="min-w-0 flex-1 truncate text-slate-700">{row.label}</span>
              <span className="font-semibold tabular-nums text-slate-900">
                {formatMetricValue(Number(row.Value), chart.format, currency, true)}
              </span>
              <span className="w-9 text-right text-[10px] text-muted-foreground">
                {total ? `${Math.round((Number(row.Value) / total) * 100)}%` : '0%'}
              </span>
            </li>
          ))}
        </ul>
      </div>
    )
  }

  if (chart.type === 'stacked_bar') {
    return (
      <div style={{ height }} className="w-full">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={rows} margin={{ top: 8, right: 12, left: -6, bottom: 2 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="hsl(215 22% 84%)" vertical={false} />
            <XAxis
              dataKey="label"
              tickLine={false}
              axisLine={false}
              tick={{ fontSize: 10, fill: 'hsl(215 20% 35%)' }}
              interval={0}
              angle={rows.length > 7 ? -24 : 0}
              textAnchor={rows.length > 7 ? 'end' : 'middle'}
              height={rows.length > 7 ? 54 : 30}
            />
            <YAxis
              tickLine={false}
              axisLine={false}
              tick={{ fontSize: 10, fill: 'hsl(215 20% 35%)' }}
              tickFormatter={(value: number) => axisValue(value, chart.format, currency)}
              width={58}
            />
            <Tooltip contentStyle={TOOLTIP_STYLE} formatter={tooltipFormatter} cursor={{ fill: 'hsl(215 22% 95%)' }} />
            <Legend iconType="circle" wrapperStyle={{ fontSize: 11 }} />
            {series.map((name, index) => (
              <Bar
                key={name}
                dataKey={name}
                stackId="stack"
                fill={COLORS[index % COLORS.length]}
                isAnimationActive={false}
              />
            ))}
          </BarChart>
        </ResponsiveContainer>
      </div>
    )
  }

  if (chart.type === 'horizontal_bar') {
    return (
      <div style={{ height }} className="w-full">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart
            data={rows}
            layout="vertical"
            margin={{ top: 4, right: 18, left: 8, bottom: 4 }}
          >
            <CartesianGrid strokeDasharray="3 3" stroke="hsl(215 22% 84%)" horizontal={false} />
            <XAxis
              type="number"
              tickLine={false}
              axisLine={false}
              tick={{ fontSize: 10, fill: 'hsl(215 20% 35%)' }}
              tickFormatter={(value: number) => axisValue(value, chart.format, currency)}
            />
            <YAxis
              type="category"
              dataKey="label"
              width={92}
              tickLine={false}
              axisLine={false}
              tick={{ fontSize: 10.5, fill: 'hsl(215 20% 30%)' }}
            />
            <Tooltip contentStyle={TOOLTIP_STYLE} formatter={tooltipFormatter} cursor={{ fill: 'hsl(215 22% 95%)' }} />
            {series.map((name, index) => (
              <Bar
                key={name}
                dataKey={name}
                fill={COLORS[index % COLORS.length]}
                radius={[0, 4, 4, 0]}
                isAnimationActive={false}
              />
            ))}
          </BarChart>
        </ResponsiveContainer>
      </div>
    )
  }

  if (chart.type === 'line' || chart.type === 'area') {
    return (
      <div style={{ height }} className="w-full">
        <ResponsiveContainer width="100%" height="100%">
          {chart.type === 'area' ? (
            <AreaChart data={rows} margin={{ top: 8, right: 12, left: -6, bottom: 2 }}>
              <defs>
                {series.map((name, index) => (
                  <linearGradient key={name} id={`analytics-fill-${index}`} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor={COLORS[index % COLORS.length]} stopOpacity={0.24} />
                    <stop offset="100%" stopColor={COLORS[index % COLORS.length]} stopOpacity={0} />
                  </linearGradient>
                ))}
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="hsl(215 22% 84%)" vertical={false} />
              <XAxis
                dataKey="label"
                tickLine={false}
                axisLine={false}
                tick={{ fontSize: 10, fill: 'hsl(215 20% 35%)' }}
                minTickGap={24}
                dy={6}
              />
              <YAxis
                tickLine={false}
                axisLine={false}
                tick={{ fontSize: 10, fill: 'hsl(215 20% 35%)' }}
                tickFormatter={(value: number) => axisValue(value, chart.format, currency)}
                width={58}
              />
              <Tooltip contentStyle={TOOLTIP_STYLE} formatter={tooltipFormatter} />
              <Legend iconType="circle" wrapperStyle={{ fontSize: 11 }} />
              {series.map((name, index) => (
                <Area
                  key={name}
                  type="monotone"
                  dataKey={name}
                  stroke={COLORS[index % COLORS.length]}
                  strokeWidth={2}
                  fill={`url(#analytics-fill-${index})`}
                  dot={false}
                  isAnimationActive={false}
                />
              ))}
            </AreaChart>
          ) : (
            <LineChart data={rows} margin={{ top: 8, right: 12, left: -6, bottom: 2 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="hsl(215 22% 84%)" vertical={false} />
              <XAxis
                dataKey="label"
                tickLine={false}
                axisLine={false}
                tick={{ fontSize: 10, fill: 'hsl(215 20% 35%)' }}
                minTickGap={24}
                dy={6}
              />
              <YAxis
                tickLine={false}
                axisLine={false}
                tick={{ fontSize: 10, fill: 'hsl(215 20% 35%)' }}
                tickFormatter={(value: number) => axisValue(value, chart.format, currency)}
                width={58}
              />
              <Tooltip contentStyle={TOOLTIP_STYLE} formatter={tooltipFormatter} />
              <Legend iconType="circle" wrapperStyle={{ fontSize: 11 }} />
              {series.map((name, index) => (
                <Line
                  key={name}
                  type="monotone"
                  dataKey={name}
                  stroke={COLORS[index % COLORS.length]}
                  strokeWidth={2}
                  dot={false}
                  isAnimationActive={false}
                />
              ))}
            </LineChart>
          )}
        </ResponsiveContainer>
      </div>
    )
  }

  return (
    <div style={{ height }} className="w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={rows} margin={{ top: 8, right: 12, left: -6, bottom: 2 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="hsl(215 22% 84%)" vertical={false} />
          <XAxis
            dataKey="label"
            tickLine={false}
            axisLine={false}
            tick={{ fontSize: 10, fill: 'hsl(215 20% 35%)' }}
            interval={0}
            angle={rows.length > 7 ? -24 : 0}
            textAnchor={rows.length > 7 ? 'end' : 'middle'}
            height={rows.length > 7 ? 54 : 30}
          />
          <YAxis
            tickLine={false}
            axisLine={false}
            tick={{ fontSize: 10, fill: 'hsl(215 20% 35%)' }}
            tickFormatter={(value: number) => axisValue(value, chart.format, currency)}
            width={58}
          />
          <Tooltip contentStyle={TOOLTIP_STYLE} formatter={tooltipFormatter} cursor={{ fill: 'hsl(215 22% 95%)' }} />
          <Legend iconType="circle" wrapperStyle={{ fontSize: 11 }} />
          {series.map((name, index) => (
            <Bar
              key={name}
              dataKey={name}
              fill={COLORS[index % COLORS.length]}
              radius={[4, 4, 0, 0]}
              isAnimationActive={false}
            />
          ))}
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}
