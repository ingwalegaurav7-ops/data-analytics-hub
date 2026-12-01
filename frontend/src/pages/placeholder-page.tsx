import { Link } from 'react-router-dom'
import { ArrowLeft, Check, Clock3, Lock, Sparkles } from 'lucide-react'

import { PageHeader } from '@/components/common/page-header'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { pagePlans } from '@/config/page-plans'
import { allNavItems } from '@/config/navigation'
import { product } from '@/config/product'
import { cn } from '@/lib/utils'

interface PlaceholderPageProps {
  path: string
  title: string
  icon: React.ElementType
  description: string
}

/**
 * Shared screen for pages that are routed but not implemented yet.
 * It states plainly that the feature is not available today.
 */
export function PlaceholderPage({ path, title, icon: Icon, description }: PlaceholderPageProps) {
  const plan = pagePlans[path]

  return (
    <div className="page-container space-y-5">
      <PageHeader
        title={title}
        description={description}
        actions={
          <Badge variant="outline" className="h-8 gap-1.5 px-2.5">
            <Clock3 className="size-3.5" /> Coming soon
          </Badge>
        }
      />

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardContent className="p-6">
            <div className="flex items-start gap-4">
              <span className="grid size-12 shrink-0 place-items-center rounded-xl bg-primary-soft text-primary">
                <Icon className="size-6" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <h3 className="text-base font-semibold text-slate-900">
                  {title} is not available yet
                </h3>
                <p className="mt-1.5 text-[13px] leading-relaxed text-muted-foreground">
                  {plan?.summary ?? description}
                </p>
              </div>
            </div>

            {plan && (
              <div className="mt-6">
                <p className="section-title flex items-center gap-1.5">
                  <Sparkles className="size-3.5 text-primary" /> What is planned
                </p>
                <ul className="mt-3 grid gap-2.5 sm:grid-cols-2">
                  {plan.planned.map((feature) => (
                    <li key={feature} className="flex items-start gap-2 text-[12.5px] text-slate-700">
                      <span className="mt-0.5 grid size-4 shrink-0 place-items-center rounded-full bg-primary-soft text-primary">
                        <Check className="size-2.5" strokeWidth={3} />
                      </span>
                      <span className="leading-snug">{feature}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <div className="mt-6 rounded-lg border border-dashed border-border bg-secondary/60 p-3.5">
              <p className="flex items-center gap-1.5 text-[12px] font-semibold text-slate-700">
                <Lock className="size-3.5 text-muted-foreground" /> Nothing here is connected yet
              </p>
              <p className="mt-1 text-[11.5px] leading-relaxed text-muted-foreground">
                This screen is part of the planned product. It does not upload, clean or analyse
                data yet, and no data leaves this browser.
              </p>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-6">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
              Product map
            </p>
            <p className="mt-1.5 text-[13px] leading-relaxed text-slate-700">
              Dashboard, Upload data, Data cleaning and Help are available today. The remaining
              screens are on the way — open any of them to see what they will do.
            </p>

            <div className="mt-4 space-y-2">
              {allNavItems.map((item) => (
                <div key={item.to} className="flex items-center gap-2 text-[12px]">
                  <item.icon className="size-3.5 text-slate-400" />
                  <span
                    className={cn(
                      'flex-1 truncate',
                      item.to === path ? 'font-semibold text-slate-900' : 'text-slate-600',
                    )}
                  >
                    {item.label}
                  </span>
                  {item.available || item.stage <= product.stage ? (
                    <Badge variant="success">Live</Badge>
                  ) : (
                    <Badge variant="outline">Soon</Badge>
                  )}
                </div>
              ))}
            </div>

            <div className="mt-5 space-y-2">
              <Button asChild className="w-full" size="sm">
                <Link to="/dashboard">
                  <ArrowLeft className="size-4" /> Back to dashboard
                </Link>
              </Button>
              <Button asChild variant="outline" className="w-full" size="sm">
                <Link to="/help">See the roadmap</Link>
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
