import { useMemo } from 'react'
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'

import type { MetricFormat } from '@/lib/analytics'
import type { ForecastPoint } from '@/lib/forecasting'
import { formatMetricValue } from '@/lib/format'

const HISTORY_COLOR = '#164D50'
const FORECAST_COLOR = '#2FA898'
const GRID_COLOR = '#E2E8F0'

interface ChartRow {
  label: string
  historical: number | null
  forecast: number | null
}

function buildRows(history: ForecastPoint[], forecast: ForecastPoint[]): ChartRow[] {
  const rows: ChartRow[] = history.map((point) => ({
    label: point.label,
    historical: point.value,
    forecast: null,
  }))
  if (history.length && forecast.length) {
    // Join the two series so the dashed forecast visibly continues from the
    // last real value instead of starting from nowhere.
    rows[rows.length - 1] = {
      ...rows[rows.length - 1],
      forecast: history[history.length - 1].value,
    }
  }
  for (const point of forecast) {
    rows.push({ label: point.label, historical: null, forecast: point.value })
  }
  return rows
}

export function ForecastChart({
  history,
  forecast,
  format,
  currency,
  height = 340,
}: {
  history: ForecastPoint[]
  forecast: ForecastPoint[]
  format: MetricFormat
  currency: string | null
  height?: number
}) {
  const rows = useMemo(() => buildRows(history, forecast), [history, forecast])
  const splitLabel = history.at(-1)?.label
  const tickInterval = Math.max(0, Math.ceil(rows.length / 8) - 1)

  if (!rows.length) {
    return (
      <div
        className="grid place-items-center rounded-lg border border-dashed border-border bg-secondary/20 px-4 text-center text-[12px] text-muted-foreground"
        style={{ height }}
      >
        No periods to chart yet.
      </div>
    )
  }

  return (
    <div style={{ height }} className="w-full">
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={rows} margin={{ top: 12, right: 16, bottom: 4, left: 4 }}>
          <defs>
            <linearGradient id="forecast-history-fill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={HISTORY_COLOR} stopOpacity={0.22} />
              <stop offset="100%" stopColor={HISTORY_COLOR} stopOpacity={0.02} />
            </linearGradient>
          </defs>
          <CartesianGrid stroke={GRID_COLOR} strokeDasharray="3 3" vertical={false} />
          <XAxis
            dataKey="label"
            tick={{ fontSize: 10, fill: '#64748B' }}
            tickLine={false}
            axisLine={{ stroke: GRID_COLOR }}
            interval={tickInterval}
            minTickGap={12}
          />
          <YAxis
            tick={{ fontSize: 10, fill: '#64748B' }}
            tickLine={false}
            axisLine={false}
            width={64}
            tickFormatter={(value: number) => formatMetricValue(value, format, currency, true)}
          />
          <Tooltip
            contentStyle={{
              borderRadius: 10,
              border: '1px solid hsl(var(--border))',
              background: '#ffffff',
              boxShadow: '0 10px 30px -6px rgb(15 23 42 / 0.18)',
              fontSize: 12,
            }}
            formatter={(value, name) => [
              formatMetricValue(
                typeof value === 'number' ? value : Number(value),
                format,
                currency,
              ),
              name === 'forecast' ? 'Forecast' : 'Historical',
            ]}
            labelStyle={{ color: '#334155', fontWeight: 600 }}
          />
          {splitLabel && (
            <ReferenceLine
              x={splitLabel}
              stroke={FORECAST_COLOR}
              strokeDasharray="4 4"
              strokeOpacity={0.7}
            />
          )}
          <Area
            type="monotone"
            dataKey="historical"
            stroke={HISTORY_COLOR}
            strokeWidth={2.2}
            fill="url(#forecast-history-fill)"
            connectNulls={false}
            dot={false}
            activeDot={{ r: 3.5, strokeWidth: 0 }}
            name="historical"
            isAnimationActive={false}
          />
          <Line
            type="monotone"
            dataKey="forecast"
            stroke={FORECAST_COLOR}
            strokeWidth={2.4}
            strokeDasharray="6 4"
            dot={false}
            activeDot={{ r: 3.5, strokeWidth: 0 }}
            name="forecast"
            isAnimationActive={false}
          />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  )
}
