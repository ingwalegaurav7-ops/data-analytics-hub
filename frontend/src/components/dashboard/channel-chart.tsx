import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from 'recharts'

import { revenueByChannel } from '@/data/demo'
import { formatCurrency } from '@/lib/format'

const COLORS = [
  'hsl(var(--chart-1))',
  'hsl(var(--chart-2))',
  'hsl(var(--chart-3))',
  'hsl(var(--chart-5))',
]

const total = revenueByChannel.reduce((sum, entry) => sum + entry.revenue, 0)

export function ChannelChart() {
  return (
    <div className="flex flex-col gap-4">
      <div className="relative h-[176px] w-full">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie
              data={revenueByChannel}
              dataKey="revenue"
              nameKey="channel"
              innerRadius={54}
              outerRadius={78}
              paddingAngle={2}
              stroke="hsl(var(--panel))"
              strokeWidth={3}
              isAnimationActive={false}
            >
              {revenueByChannel.map((entry, index) => (
                <Cell key={entry.channel} fill={COLORS[index % COLORS.length]} />
              ))}
            </Pie>
            <Tooltip
              contentStyle={{
                borderRadius: 10,
                border: '1px solid hsl(var(--border))',
                fontSize: 12,
                padding: '8px 10px',
                boxShadow: '0 10px 30px -6px rgb(15 23 42 / 0.14)',
              }}
              formatter={(value, name) => [formatCurrency(Number(value)), String(name)]}
            />
          </PieChart>
        </ResponsiveContainer>
        <div className="pointer-events-none absolute inset-0 grid place-items-center text-center">
          <div>
            <p className="text-[11px] font-medium uppercase tracking-wide text-panel-foreground/65">
              Total
            </p>
            <p className="text-base font-bold tracking-tight text-panel-foreground">
              {formatCurrency(total, true)}
            </p>
          </div>
        </div>
      </div>

      <ul className="space-y-2.5">
        {revenueByChannel.map((entry, index) => (
          <li key={entry.channel} className="flex items-center gap-2 text-[12.5px]">
            <span
              className="size-2 shrink-0 rounded-full"
              style={{ backgroundColor: COLORS[index % COLORS.length] }}
            />
            <span className="flex-1 truncate text-panel-foreground/80">{entry.channel}</span>
            <span className="font-semibold text-panel-foreground">
              {formatCurrency(entry.revenue, true)}
            </span>
            <span className="w-10 text-right text-[11px] text-panel-foreground/65">
              {Math.round((entry.revenue / total) * 100)}%
            </span>
          </li>
        ))}
      </ul>
    </div>
  )
}
