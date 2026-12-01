import { useState } from 'react'
import { Link } from 'react-router-dom'
import { CalendarRange, Compass, Database, Download, FlaskConical, LifeBuoy, Sparkles } from 'lucide-react'

import { DashboardCustomizer } from '@/components/analytics/dashboard-customizer'
import { DatasetSelector } from '@/components/analytics/dataset-selector'
import { UploadedDashboard } from '@/components/analytics/uploaded-dashboard'
import { DemoBanner } from '@/components/common/demo-banner'
import { PageHeader } from '@/components/common/page-header'
import { ActivityFeed } from '@/components/dashboard/activity-feed'
import { ChannelChart } from '@/components/dashboard/channel-chart'
import { DatasetTable } from '@/components/dashboard/dataset-table'
import { InsightList } from '@/components/dashboard/insight-list'
import { KpiCard } from '@/components/dashboard/kpi-card'
import { QuickActions } from '@/components/dashboard/quick-actions'
import { RevenueTrendChart, RevenueTrendLegend } from '@/components/dashboard/revenue-trend-chart'
import { WelcomeSection } from '@/components/dashboard/welcome-section'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { useAnalytics } from '@/context/analytics-context'
import { useTutorial } from '@/components/tutorial/tutorial-provider'
import { kpiMetrics } from '@/data/demo'
import {
  readDashboardPreferences,
  saveDashboardPreferences,
  type DashboardPreferences,
} from '@/lib/dashboard-preferences'
import { cn } from '@/lib/utils'

function ModeToggle() {
  const { dashboardMode, setDashboardMode } = useAnalytics()
  return (
    <div
      className="inline-flex h-8 rounded-lg border border-border bg-secondary/60 p-0.5"
      role="group"
      aria-label="Dashboard data source"
    >
      <button
        type="button"
        onClick={() => setDashboardMode('demo')}
        className={cn(
          'inline-flex items-center gap-1 rounded-md px-2.5 text-[11.5px] font-semibold transition-colors',
          dashboardMode === 'demo'
            ? 'bg-card text-amber-800 shadow-sm'
            : 'text-muted-foreground hover:text-slate-900',
        )}
        aria-pressed={dashboardMode === 'demo'}
      >
        <FlaskConical className="size-3.5" /> Demo data
      </button>
      <button
        type="button"
        onClick={() => setDashboardMode('uploaded')}
        className={cn(
          'inline-flex items-center gap-1 rounded-md px-2.5 text-[11.5px] font-semibold transition-colors',
          dashboardMode === 'uploaded'
            ? 'bg-card text-primary shadow-sm'
            : 'text-muted-foreground hover:text-slate-900',
        )}
        aria-pressed={dashboardMode === 'uploaded'}
      >
        <Database className="size-3.5" /> Uploaded data
      </button>
    </div>
  )
}

function DemoDashboard() {
  return (
    <div className="space-y-5">
      <DemoBanner />
      <QuickActions />

      <section
        aria-label="Key performance indicators"
        className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4"
      >
        {kpiMetrics.map((metric) => (
          <KpiCard key={metric.id} metric={metric} />
        ))}
      </section>

      <section className="grid gap-4 lg:grid-cols-3">
        <Card className="panel-surface rounded-xl lg:col-span-2">
          <CardHeader className="flex-row items-start justify-between gap-3">
            <div>
              <CardTitle>Revenue trend</CardTitle>
              <CardDescription>Weekly revenue against plan · last 12 weeks</CardDescription>
            </div>
            <RevenueTrendLegend />
          </CardHeader>
          <CardContent>
            <RevenueTrendChart />
          </CardContent>
        </Card>

        <Card className="panel-surface rounded-xl">
          <CardHeader>
            <CardTitle>Revenue by channel</CardTitle>
            <CardDescription>Share of total sales</CardDescription>
          </CardHeader>
          <CardContent>
            <ChannelChart />
          </CardContent>
        </Card>
      </section>

      <section className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader className="flex-row items-center justify-between gap-3">
            <div>
              <CardTitle>Latest insights</CardTitle>
              <CardDescription>What changed and why it matters</CardDescription>
            </div>
            <Badge variant="warning">Preview</Badge>
          </CardHeader>
          <CardContent>
            <InsightList />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Recent activity</CardTitle>
            <CardDescription>What your demo team has been doing</CardDescription>
          </CardHeader>
          <CardContent>
            <ActivityFeed />
          </CardContent>
        </Card>
      </section>

      <Card>
        <CardHeader className="flex-row flex-wrap items-center justify-between gap-2">
          <div>
            <CardTitle>Recent datasets</CardTitle>
            <CardDescription>
              Sample files — your own uploads are analysed on Dashboard and Analytics
            </CardDescription>
          </div>
          <Button asChild variant="outline" size="sm">
            <Link to="/datasets">View all datasets</Link>
          </Button>
        </CardHeader>
        <CardContent className="pt-1">
          <DatasetTable />
        </CardContent>
      </Card>
    </div>
  )
}

export function DashboardPage() {
  const { dashboardMode, datasets, mappingConfirmed, query } = useAnalytics()
  const { startTour } = useTutorial()
  const [preferences, setPreferences] = useState<DashboardPreferences>(readDashboardPreferences)
  const [customizing, setCustomizing] = useState(false)

  const updatePreferences = (next: DashboardPreferences) => {
    setPreferences(next)
    saveDashboardPreferences(next)
  }

  const uploaded = dashboardMode === 'uploaded'

  return (
    <div className="page-container space-y-5">
      <PageHeader
        tourId="dashboard-heading"
        title="Dashboard"
        description={
          uploaded
            ? 'KPIs and charts calculated from your uploaded dataset. Demo figures are never mixed with uploaded values.'
            : 'A clearly-labelled sample dashboard. Switch to Uploaded data at any time to analyse your own file.'
        }
        actions={
          <>
            <ModeToggle />
            {uploaded && (
              <span data-tour="dataset-selector">
                <DatasetSelector />
              </span>
            )}
            {!uploaded && (
              <>
                <Badge className="h-8 gap-1.5 border-primary/25 bg-primary-soft px-2.5 text-primary">
                  <CalendarRange className="size-3.5" /> Last 30 days
                </Badge>
                <Button asChild variant="outline" size="sm">
                  <Link to="/reports">
                    <Download className="size-4" /> Export
                  </Link>
                </Button>
                <Button asChild size="sm">
                  <Link to="/assistant">
                    <Sparkles className="size-4" /> Ask AI
                  </Link>
                </Button>
              </>
            )}
            {uploaded && mappingConfirmed && query && (
              <Button
                type="button"
                variant={customizing ? 'secondary' : 'outline'}
                size="sm"
                onClick={() => setCustomizing((value) => !value)}
              >
                Customize
              </Button>
            )}
          </>
        }
      />

      {uploaded && (
        <>
          {customizing && (
            <DashboardCustomizer
              preferences={preferences}
              kpis={query?.kpis ?? []}
              onChange={updatePreferences}
              onClose={() => setCustomizing(false)}
            />
          )}
          {!datasets.length && !mappingConfirmed && (
            <p className="text-[11.5px] text-muted-foreground">
              Tip: upload a file from{' '}
              <Link to="/upload" className="font-semibold text-primary hover:underline">
                Upload data
              </Link>{' '}
              to replace the demo numbers with your own.
            </p>
          )}
          <UploadedDashboard preferences={preferences} onCustomize={() => setCustomizing(true)} />
        </>
      )}

      {!uploaded && (
        <>
          <WelcomeSection />
          <DemoDashboard />
        </>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide">
            <LifeBuoy className="size-3" /> NEED A HAND?
          </CardTitle>
        </CardHeader>
        <CardContent>
          <p className="text-[11.5px] leading-relaxed text-muted-foreground">
            Run the guided tour, or open the short guides for what works today.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button type="button" size="sm" onClick={() => startTour()}>
              <Compass className="size-3.5" /> Take the tour
            </Button>
            <Button asChild variant="outline" size="sm">
              <Link to="/help">Open help</Link>
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
