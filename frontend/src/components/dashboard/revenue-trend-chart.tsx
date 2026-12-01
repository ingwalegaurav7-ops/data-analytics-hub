import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'

import { revenueTrend } from '@/data/demo'
import { formatCurrency } from '@/lib/format'

export function RevenueTrendChart() {
  return (
    <div className="h-[288px] w-full">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={revenueTrend} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
          <defs>
            <linearGradient id="revenueFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="hsl(var(--chart-1))" stopOpacity={0.22} />
              <stop offset="100%" stopColor="hsl(var(--chart-1))" stopOpacity={0} />
            </linearGradient>
          </defs>
          <CartesianGrid strokeDasharray="3 3" stroke="hsl(215 22% 76%)" vertical={false} />
          <XAxis
            dataKey="label"
            tickLine={false}
            axisLine={false}
            tick={{ fill: 'hsl(215 20% 30%)', fontSize: 11 }}
            dy={8}
          />
          <YAxis
            tickLine={false}
            axisLine={false}
            tick={{ fill: 'hsl(215 20% 30%)', fontSize: 11 }}
            tickFormatter={(value: number) => formatCurrency(value, true)}
            width={58}
          />
          <Tooltip
            cursor={{ stroke: 'hsl(215 20% 60%)' }}
            contentStyle={{
              borderRadius: 10,
              border: '1px solid hsl(var(--border))',
              background: '#ffffff',
              boxShadow: '0 10px 30px -6px rgb(15 23 42 / 0.18)',
              fontSize: 12,
              padding: '8px 10px',
            }}
            labelStyle={{ fontWeight: 600, color: 'hsl(var(--foreground))', marginBottom: 4 }}
            formatter={(value, name) => [
              formatCurrency(Number(value)),
              name === 'revenue' ? 'Revenue' : 'Target',
            ]}
          />
          <Area
            type="monotone"
            dataKey="target"
            stroke="hsl(var(--chart-4))"
            strokeWidth={1.5}
            strokeDasharray="5 4"
            fill="transparent"
            dot={false}
            isAnimationActive={false}
          />
          <Area
            type="monotone"
            dataKey="revenue"
            stroke="hsl(var(--chart-1))"
            strokeWidth={2.25}
            fill="url(#revenueFill)"
            dot={false}
            activeDot={{ r: 4, strokeWidth: 2, stroke: 'white' }}
            isAnimationActive={false}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  )
}

export function RevenueTrendLegend() {
  return (
    <div className="flex flex-wrap items-center gap-4 text-[11.5px] text-panel-foreground/75">
      <span className="inline-flex items-center gap-1.5">
        <span className="h-2 w-2 rounded-full bg-[hsl(var(--chart-1))]" /> Revenue
      </span>
      <span className="inline-flex items-center gap-1.5">
        <span className="h-0.5 w-3.5 rounded-full bg-[hsl(var(--chart-4))]" /> Target
      </span>
    </div>
  )
}
