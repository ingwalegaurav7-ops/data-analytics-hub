import { Link } from 'react-router-dom'
import { CheckCircle2, Circle, CircleAlert, Compass, Loader2, RefreshCw, Server, Wifi } from 'lucide-react'

import { PageHeader } from '@/components/common/page-header'
import { useTutorial } from '@/components/tutorial/tutorial-provider'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { roadmap } from '@/config/product'
import { useBackendHealth } from '@/hooks/use-backend-health'
import { cn } from '@/lib/utils'

function BackendStatus() {
  const { state, recheck } = useBackendHealth()

  const tone =
    state.status === 'online'
      ? 'border-emerald-200 bg-emerald-50/70'
      : state.status === 'offline'
        ? 'border-amber-200 bg-amber-50/70'
        : 'border-border bg-secondary/40'

  return (
    <div className={cn('rounded-lg border p-3.5', tone)}>
      <div className="flex items-center gap-2">
        {state.status === 'loading' && <Loader2 className="size-4 animate-spin text-slate-500" />}
        {state.status === 'online' && <CheckCircle2 className="size-4 text-emerald-600" />}
        {state.status === 'offline' && <CircleAlert className="size-4 text-amber-600" />}
        <p className="text-[13px] font-semibold text-slate-900">
          {state.status === 'loading' && 'Checking backend…'}
          {state.status === 'online' && 'Backend connected'}
          {state.status === 'offline' && 'Backend offline'}
        </p>
        <Button
          variant="ghost"
          size="icon-sm"
          className="ml-auto"
          onClick={() => void recheck()}
          aria-label="Re-check backend status"
        >
          <RefreshCw className={cn('size-3.5', state.status === 'loading' && 'animate-spin')} />
        </Button>
      </div>

      <p className="mt-1.5 text-[11.5px] leading-relaxed text-muted-foreground">
        {state.status === 'online' &&
          `${state.data.service} v${state.data.version} · mode: ${state.data.mode} · checked ${new Date(state.data.timestamp).toLocaleTimeString()}`}
        {state.status === 'offline' && state.message}
        {state.status === 'loading' && 'Calling GET /api/health on the FastAPI service.'}
      </p>
    </div>
  )
}

export function HelpPage() {
  const { startTour, stepCount } = useTutorial()

  return (
    <div className="page-container space-y-5">
      <PageHeader
        title="Help & guides"
        description="Take the guided tour, see the working analytics flow, and check what is coming next."
        actions={
          <Button onClick={() => startTour()}>
            <Compass className="size-4" /> Take the tour
          </Button>
        }
      />

      <Card className="border-primary/25 bg-primary-soft/40">
        <CardContent className="flex flex-col items-start gap-3 p-5 sm:flex-row sm:items-center">
          <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-card text-primary">
            <Compass className="size-[18px]" />
          </span>
          <div className="flex-1">
            <p className="text-[13px] font-semibold text-slate-900">New here? Start with the tour</p>
            <p className="mt-0.5 text-[11.5px] leading-relaxed text-slate-600">
              {stepCount} short steps cover upload, cleaning, column mapping, KPI definitions,
              filters, the chart builder and dashboard customization. Anything that has not shipped
              yet is labelled Coming soon. Restart it any time from here, the sidebar, or the Help
              menu.
            </p>
          </div>
          <Button size="sm" variant="outline" className="bg-card" onClick={() => startTour()}>
            Restart tour
          </Button>
        </CardContent>
      </Card>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>Product roadmap</CardTitle>
            <CardDescription>
              What is available today and what we are building next.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <ol className="relative space-y-4 border-l border-border pl-5">
              {roadmap.map((item) => {
                const available = item.available
                return (
                  <li key={item.stage} className="relative">
                    <span className="absolute -left-[27px] top-0.5 grid size-4 place-items-center rounded-full bg-card">
                      {available ? (
                        <CheckCircle2 className="size-4 text-primary" />
                      ) : (
                        <Circle className="size-4 text-slate-300" />
                      )}
                    </span>
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-[13px] font-semibold text-slate-900">{item.title}</p>
                      {available ? (
                        <Badge variant="success">Available now</Badge>
                      ) : (
                        <Badge variant="outline">Coming soon</Badge>
                      )}
                    </div>
                    <p className="mt-0.5 text-[12px] leading-relaxed text-muted-foreground">
                      {item.detail}
                    </p>
                  </li>
                )
              })}
            </ol>
          </CardContent>
        </Card>

        <div className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>System status</CardTitle>
              <CardDescription>Live check of the two halves of the app.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 p-3.5">
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="size-4 text-emerald-600" />
                  <p className="text-[13px] font-semibold text-slate-900">Frontend running</p>
                </div>
                <p className="mt-1.5 text-[11.5px] text-muted-foreground">
                  React + Vite served this page you are reading.
                </p>
              </div>
              <BackendStatus />
              <p className="flex items-start gap-1.5 text-[11px] leading-relaxed text-muted-foreground">
                <Wifi className="mt-0.5 size-3 shrink-0" />
                Uploaded files are saved in the backend&apos;s local data folder until you delete
                them from Datasets. No business data is sent to a third party, and the original
                upload is always preserved alongside the cleaned copy.
              </p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Start the project</CardTitle>
              <CardDescription>Two terminals, Windows PowerShell.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3 text-[12px] text-slate-600">
              <div>
                <p className="font-semibold text-slate-900">Backend</p>
                <code className="mt-1 block rounded-md bg-slate-900 px-2.5 py-2 text-[11px] leading-relaxed text-slate-100">
                  cd backend
                  <br />
                  .\.venv\Scripts\Activate.ps1
                  <br />
                  uvicorn app.main:app --reload
                </code>
              </div>
              <div>
                <p className="font-semibold text-slate-900">Frontend</p>
                <code className="mt-1 block rounded-md bg-slate-900 px-2.5 py-2 text-[11px] leading-relaxed text-slate-100">
                  cd frontend
                  <br />
                  npm run dev
                </code>
              </div>
              <p className="text-[11px] text-muted-foreground">
                Full instructions, including Python setup, are in the project README.
              </p>
            </CardContent>
          </Card>
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>What to try</CardTitle>
          <CardDescription>Small things that show how the app behaves.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {[
            {
              title: 'Collapse the sidebar',
              body: 'Use the chevron at the top of the sidebar. The layout remembers your choice.',
            },
            {
              title: 'Upload a CSV or Excel file',
              body: 'Open Data → Upload data, drop a file and review its profile and preview.',
            },
            {
              title: 'Clean and undo',
              body: 'On Data cleaning, preview a fix, apply it, then use Undo or Reset to go back.',
            },
            {
              title: 'Analyze a cleaned file',
              body: 'Press Analyze this dataset after cleaning, confirm the column mappings and read the KPI definitions.',
            },
            {
              title: 'Filter and build a chart',
              body: 'On Analytics, apply a category or date filter, then choose a chart type, X, Y and aggregation.',
            },
            {
              title: 'Replay the guided tour',
              body: 'Press Take the tour above, or use the Help menu in the top bar.',
            },
            {
              title: 'Narrow the window',
              body: 'Below 1024px the sidebar becomes a slide-out drawer with a menu button.',
            },
          ].map((tip) => (
            <div key={tip.title} className="rounded-lg border border-border/70 p-3.5">
              <p className="text-[12.5px] font-semibold text-slate-900">{tip.title}</p>
              <p className="mt-1 text-[11.5px] leading-relaxed text-muted-foreground">{tip.body}</p>
            </div>
          ))}
        </CardContent>
      </Card>

      <Card>
        <CardContent className="flex flex-col items-start gap-3 p-5 sm:flex-row sm:items-center">
          <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-secondary">
            <Server className="size-[18px] text-slate-500" />
          </span>
          <div className="flex-1">
            <p className="text-[13px] font-semibold text-slate-900">Backend API reference</p>
            <p className="mt-0.5 text-[11.5px] text-muted-foreground">
              FastAPI exposes its interactive docs at http://127.0.0.1:8000/docs while it is running.
            </p>
          </div>
          <Button asChild variant="outline" size="sm">
            <Link to="/dashboard">Back to dashboard</Link>
          </Button>
        </CardContent>
      </Card>
    </div>
  )
}
