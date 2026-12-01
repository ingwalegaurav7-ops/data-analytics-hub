import { ArrowDownRight, ArrowUpRight, IndianRupee, Percent, ShoppingCart, Users } from 'lucide-react'

import { Card } from '@/components/ui/card'
import type { KpiMetric } from '@/data/demo'
import { formatCurrency, formatDelta, formatNumber } from '@/lib/format'
import { cn } from '@/lib/utils'

const iconMap = {
  revenue: {
    icon: IndianRupee,
    surface: 'border-kpi-border bg-kpi-revenue-surface text-kpi-revenue-ink',
  },
  orders: {
    icon: ShoppingCart,
    surface: 'border-kpi-border bg-kpi-orders-surface text-kpi-orders-ink',
  },
  customers: {
    icon: Users,
    surface: 'border-kpi-border bg-kpi-customers-surface text-kpi-customers-ink',
  },
  conversion: {
    icon: Percent,
    surface: 'border-kpi-border bg-kpi-conversion-surface text-kpi-conversion-ink',
  },
}

function formatValue(metric: KpiMetric) {
  if (metric.format === 'currency') return formatCurrency(metric.value)
  if (metric.format === 'percent') return `${metric.value.toFixed(1)}%`
  return formatNumber(metric.value)
}

export function KpiCard({ metric }: { metric: KpiMetric }) {
  const { icon: Icon, surface } = iconMap[metric.icon]
  const isPositive = metric.delta >= 0
  const DeltaIcon = isPositive ? ArrowUpRight : ArrowDownRight

  return (
    <Card
      className={cn(
        'rounded-xl p-5 shadow-card transition-shadow duration-200 hover:shadow-card-hover',
        surface,
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate text-[13px] font-semibold opacity-75">{metric.label}</p>
          <p className="mt-2 truncate text-[26px] font-bold leading-none tracking-tight">
            {formatValue(metric)}
          </p>
        </div>
        <span className="kpi-icon">
          <Icon className="size-[18px]" aria-hidden="true" />
        </span>
      </div>

      <div className="mt-4 flex items-center gap-2">
        <span
          className={cn(
            'inline-flex items-center gap-0.5 rounded-md bg-white/70 px-1.5 py-0.5 text-[11.5px] font-semibold',
            isPositive ? 'text-emerald-700' : 'text-red-700',
          )}
        >
          <DeltaIcon className="size-3.5" aria-hidden="true" />
          {formatDelta(metric.delta)}
        </span>
        <span className="truncate text-[11.5px] text-slate-700/80">{metric.comparison}</span>
      </div>
    </Card>
  )
}
