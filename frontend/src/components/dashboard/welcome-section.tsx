import { Link } from 'react-router-dom'
import { Compass, Sparkles, Upload, Wand2, BarChart3, FileBarChart } from 'lucide-react'

import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { useTutorial } from '@/components/tutorial/tutorial-provider'
import { product } from '@/config/product'

const journey = [
  { icon: Upload, label: 'Upload' },
  { icon: Wand2, label: 'Clean' },
  { icon: BarChart3, label: 'Analyze' },
  { icon: FileBarChart, label: 'Report' },
]

/**
 * Beginner-friendly intro at the top of the dashboard: what the platform does,
 * and a one-click way into the guided tour.
 */
export function WelcomeSection() {
  const { startTour, stepCount } = useTutorial()

  return (
    <section
      aria-labelledby="welcome-heading"
      className="relative overflow-hidden rounded-2xl border border-border bg-gradient-to-br from-card via-card to-primary-soft/70 p-5 shadow-card sm:p-6"
    >
      <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
        <div className="min-w-0 max-w-2xl">
          <div className="flex items-center gap-2">
            <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-primary-soft text-primary">
              <Sparkles className="size-4" aria-hidden="true" />
            </span>
            <Badge variant="default" className="border-primary/25 bg-card/80">
              Welcome
            </Badge>
          </div>

          <h2
            id="welcome-heading"
            className="mt-3 text-xl font-semibold tracking-tight text-slate-900 sm:text-[1.35rem]"
          >
            Welcome to {product.name}
          </h2>
          <p className="mt-1 text-[12px] font-semibold tracking-wide text-primary">
            {product.tagline}
          </p>
          <p className="mt-2 text-[13px] leading-relaxed text-slate-600">
            {product.description}
          </p>

          <ul className="mt-3.5 flex flex-wrap items-center gap-x-3 gap-y-1.5">
            {journey.map((item) => (
              <li key={item.label} className="flex items-center gap-1.5 text-[11.5px] text-slate-600">
                <item.icon className="size-3.5 text-primary" aria-hidden="true" />
                {item.label}
              </li>
            ))}
          </ul>
        </div>

        <div className="flex shrink-0 flex-col gap-2 sm:flex-row lg:flex-col">
          <Button onClick={() => startTour()} className="sm:w-auto">
            <Compass className="size-4" />
            Take a tour
          </Button>
          <Button asChild variant="outline" className="bg-card/80">
            <Link to="/help">See what&apos;s live today</Link>
          </Button>
          <p className="text-[11px] text-muted-foreground sm:self-center lg:self-auto">
            {stepCount} short steps · about a minute
          </p>
        </div>
      </div>
    </section>
  )
}
