import { Link } from 'react-router-dom'
import { ArrowRight } from 'lucide-react'

import { Badge } from '@/components/ui/badge'
import { quickActions } from '@/config/navigation'
import { product } from '@/config/product'

export function QuickActions() {
  return (
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
      {quickActions.map((action) => (
        <Link
          key={action.to}
          to={action.to}
          className="group flex items-center gap-3 rounded-xl border border-border bg-card p-4 shadow-card transition-all duration-200 hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-card-hover"
        >
          <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-primary-soft text-primary">
            <action.icon className="size-[18px]" aria-hidden="true" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="flex items-center gap-2">
              <span className="truncate text-[13.5px] font-semibold text-slate-900">
                {action.label}
              </span>
              {action.available || action.stage <= product.stage ? (
                <Badge variant="success" className="shrink-0">
                  Ready
                </Badge>
              ) : (
                <Badge variant="outline" className="shrink-0">
                  Coming soon
                </Badge>
              )}
            </span>
            <span className="mt-0.5 block truncate text-[11.5px] text-muted-foreground">
              {action.description}
            </span>
          </span>
          <ArrowRight className="size-4 shrink-0 text-slate-400 transition-all group-hover:translate-x-0.5 group-hover:text-primary" />
        </Link>
      ))}
    </div>
  )
}
