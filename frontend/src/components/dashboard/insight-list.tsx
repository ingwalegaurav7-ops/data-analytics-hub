import { Link } from 'react-router-dom'
import { ArrowUpRight, Minus, TriangleAlert, TrendingUp } from 'lucide-react'

import { Badge } from '@/components/ui/badge'
import { insightPreviews } from '@/data/demo'
import { cn } from '@/lib/utils'

const toneStyles = {
  positive: { icon: TrendingUp, className: 'bg-emerald-50 text-emerald-600' },
  attention: { icon: TriangleAlert, className: 'bg-amber-50 text-amber-600' },
  neutral: { icon: Minus, className: 'bg-slate-100 text-slate-500' },
} as const

export function InsightList() {
  return (
    <div className="divide-y divide-border/70">
      {insightPreviews.map((insight) => {
        const tone = toneStyles[insight.tone]
        const Icon = tone.icon
        return (
          <div key={insight.id} className="flex items-start gap-3 py-3 first:pt-0 last:pb-0">
            <span className={cn('mt-0.5 grid size-8 shrink-0 place-items-center rounded-lg', tone.className)}>
              <Icon className="size-4" aria-hidden="true" />
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-[13px] font-semibold leading-snug text-slate-900">
                  {insight.title}
                </p>
                <Badge variant="outline" className="shrink-0">
                  {insight.category}
                </Badge>
              </div>
              <p className="mt-1 text-[11.5px] leading-relaxed text-muted-foreground">
                {insight.detail}
              </p>
            </div>
            <ArrowUpRight className="mt-1 size-3.5 shrink-0 text-slate-300" aria-hidden="true" />
          </div>
        )
      })}

      <p className="pt-3 text-[11px] text-muted-foreground">
        Sample insights from demo data.{' '}
        <Link to="/insights" className="font-semibold text-primary hover:underline">
          Open Insights
        </Link>{' '}
        to generate findings from your own dataset.
      </p>
    </div>
  )
}
