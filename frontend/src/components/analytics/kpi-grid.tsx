import {
  ArrowDownRight,
  ArrowUpRight,
  BarChart3,
  IndianRupee,
  MapPin,
  Package,
  Percent,
  Rows3,
  ShoppingCart,
  Tags,
  TrendingUp,
  Trophy,
  Users,
} from 'lucide-react'

import { Card } from '@/components/ui/card'
import type { Kpi } from '@/lib/analytics'
import { formatDelta, formatMetricValue } from '@/lib/format'
import { cn } from '@/lib/utils'

const SURFACES = [
  'border-kpi-border bg-kpi-revenue-surface text-kpi-revenue-ink',
  'border-kpi-border bg-kpi-orders-surface text-kpi-orders-ink',
  'border-kpi-border bg-kpi-customers-surface text-kpi-customers-ink',
  'border-kpi-border bg-kpi-conversion-surface text-kpi-conversion-ink',
]

function iconFor(kpi: Kpi) {
  if (kpi.id === 'revenue' || kpi.format === 'currency') return IndianRupee
  if (kpi.id === 'orders') return ShoppingCart
  if (kpi.id === 'units') return Package
  if (kpi.id === 'customers') return Users
  if (kpi.id === 'margin' || kpi.format === 'percent') return Percent
  if (kpi.id === 'top_product') return Trophy
  if (kpi.id === 'top_category') return Tags
  if (kpi.id === 'top_location') return MapPin
  if (kpi.id.startsWith('common_')) return Tags
  if (kpi.id === 'growth' || kpi.id === 'profit') return TrendingUp
  if (kpi.id === 'rows') return Rows3
  return BarChart3
}

export function KpiGrid({
  kpis,
  currency,
  hiddenIds = [],
}: {
  kpis: Kpi[]
  currency: string | null
  hiddenIds?: string[]
}) {
  const visible = kpis.filter((kpi) => !hiddenIds.includes(kpi.id))
  if (!visible.length) {
    return (
      <Card className="p-5 text-[12px] text-muted-foreground">
        No KPI cards are selected. Use Customize to show at least one.
      </Card>
    )
  }

  return (
    <section
      aria-label="Key performance indicators"
      className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4"
    >
      {visible.map((kpi, index) => {
        const Icon = iconFor(kpi)
        const positive = (kpi.change ?? 0) >= 0
        const DeltaIcon = positive ? ArrowUpRight : ArrowDownRight
        return (
          <Card
            key={kpi.id}
            className={cn(
              'rounded-xl p-5 shadow-card transition-shadow duration-200 hover:shadow-card-hover',
              SURFACES[index % SURFACES.length],
            )}
            title={kpi.definition}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="truncate text-[13px] font-semibold opacity-75">{kpi.label}</p>
                <p
                  className={cn(
                    'mt-2 truncate font-bold leading-none tracking-tight',
                    kpi.format === 'text' ? 'text-[18px]' : 'text-[26px]',
                  )}
                >
                  {formatMetricValue(kpi.value, kpi.format, currency)}
                </p>
              </div>
              <span className="kpi-icon">
                <Icon className="size-[18px]" aria-hidden="true" />
              </span>
            </div>

            <div className="mt-3 flex items-center gap-2">
              {kpi.change !== undefined && (
                <span
                  className={cn(
                    'inline-flex items-center gap-0.5 rounded-md bg-white/70 px-1.5 py-0.5 text-[11.5px] font-semibold',
                    positive ? 'text-emerald-700' : 'text-red-700',
                  )}
                >
                  <DeltaIcon className="size-3.5" aria-hidden="true" />
                  {formatDelta(kpi.change)}
                </span>
              )}
              {kpi.comparison && (
                <span className="truncate text-[11px] text-slate-700/80">{kpi.comparison}</span>
              )}
            </div>
            <p className="mt-2 line-clamp-2 text-[10.5px] leading-snug text-slate-700/75">
              {kpi.definition}
            </p>
          </Card>
        )
      })}
    </section>
  )
}
