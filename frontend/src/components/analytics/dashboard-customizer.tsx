import { useState } from 'react'
import { ArrowDown, ArrowUp, RotateCcw } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { useNotifications } from '@/context/notification-context'
import type { Kpi, ChartType } from '@/lib/analytics'
import {
  allowedChartTypes,
  DEFAULT_PREFERENCES,
  type DashboardPreferences,
} from '@/lib/dashboard-preferences'

const TYPE_LABELS: Record<ChartType, string> = {
  line: 'Line',
  area: 'Area',
  bar: 'Vertical bar',
  horizontal_bar: 'Horizontal bar',
  stacked_bar: 'Stacked bar',
  donut: 'Donut',
  scatter: 'Scatter',
  histogram: 'Histogram',
}

function widgetLabel(id: string): string {
  return (
    {
      trend: 'Revenue over time',
      category: 'By category',
      product: 'Top products',
      location: 'By location',
      distribution: 'Numeric distribution',
    }[id] ?? id
  )
}

export function DashboardCustomizer({
  preferences,
  kpis,
  onChange,
  onClose,
}: {
  preferences: DashboardPreferences
  kpis: Kpi[]
  onChange: (next: DashboardPreferences) => void
  onClose: () => void
}) {
  const { notify } = useNotifications()
  const [confirmReset, setConfirmReset] = useState(false)

  const toggleKpi = (id: string) => {
    const wasHidden = preferences.hiddenKpis.includes(id)
    const hidden = wasHidden
      ? preferences.hiddenKpis.filter((value) => value !== id)
      : [...preferences.hiddenKpis, id]
    onChange({ ...preferences, hiddenKpis: hidden })
    const currentIds = new Set(kpis.map((kpi) => kpi.id))
    const hiddenCount = hidden.filter((value) => currentIds.has(value)).length
    if (!wasHidden && kpis.length > 0 && hiddenCount >= kpis.length) {
      notify({
        type: 'warning',
        title: 'All KPI cards are hidden',
        message: 'The dashboard will show charts only. Turn a KPI card back on below when you want the summary numbers again.',
        dedupeKey: 'dashboard-all-kpis-hidden',
      })
    }
  }

  const moveWidget = (index: number, direction: -1 | 1) => {
    const target = index + direction
    if (target < 0 || target >= preferences.widgets.length) return
    const next = [...preferences.widgets]
    const [item] = next.splice(index, 1)
    next.splice(target, 0, item)
    onChange({ ...preferences, widgets: next })
  }

  return (
    <>
    <Card className="border-primary/25">
      <CardHeader className="flex-row flex-wrap items-start justify-between gap-2">
        <div>
          <CardTitle className="text-[14px]">Customize dashboard</CardTitle>
          <CardDescription>
            Choices are saved in this browser only — not on a server.
          </CardDescription>
        </div>
        <div className="flex gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setConfirmReset(true)}
          >
            <RotateCcw className="size-3.5" /> Reset defaults
          </Button>
          <Button type="button" size="sm" onClick={onClose}>
            Done
          </Button>
        </div>
      </CardHeader>
      <CardContent className="grid gap-5 md:grid-cols-2">
        <section>
          <p className="section-title">KPI cards</p>
          <p className="mt-0.5 text-[11px] text-muted-foreground">
            Choose which available metrics appear. Unavailable metrics are never invented.
          </p>
          <div className="mt-2 space-y-1">
            {kpis.map((kpi) => {
              const shown = !preferences.hiddenKpis.includes(kpi.id)
              return (
                <label
                  key={kpi.id}
                  className="flex cursor-pointer items-center gap-2 rounded-md px-1.5 py-1 text-[11.5px] text-slate-700 hover:bg-secondary/50"
                >
                  <input
                    type="checkbox"
                    checked={shown}
                    onChange={() => toggleKpi(kpi.id)}
                    className="size-3.5 accent-primary"
                  />
                  <span className="min-w-0 flex-1 truncate">{kpi.label}</span>
                  <span className="text-[10px] text-muted-foreground">{kpi.id}</span>
                </label>
              )
            })}
          </div>
        </section>

        <section>
          <p className="section-title">Widgets</p>
          <p className="mt-0.5 text-[11px] text-muted-foreground">
            Show, hide, reorder and change a chart type where the data supports it.
          </p>
          <div className="mt-2 space-y-1.5">
            {preferences.widgets.map((widget, index) => (
              <div
                key={widget.id}
                className="flex flex-wrap items-center gap-1.5 rounded-md border border-border/70 px-2 py-1.5"
              >
                <input
                  type="checkbox"
                  checked={widget.visible}
                  onChange={(event) => {
                    const widgets = preferences.widgets.map((item) =>
                      item.id === widget.id ? { ...item, visible: event.target.checked } : item,
                    )
                    onChange({ ...preferences, widgets })
                  }}
                  className="size-3.5 accent-primary"
                  aria-label={`Show ${widgetLabel(widget.id)}`}
                />
                <span className="min-w-0 flex-1 truncate text-[11.5px] font-medium text-slate-800">
                  {widgetLabel(widget.id)}
                </span>
                <select
                  value={widget.type}
                  onChange={(event) => {
                    const widgets = preferences.widgets.map((item) =>
                      item.id === widget.id
                        ? { ...item, type: event.target.value as ChartType }
                        : item,
                    )
                    onChange({ ...preferences, widgets })
                  }}
                  className="h-7 rounded-md border border-input bg-card px-1 text-[10.5px]"
                  aria-label={`Chart type for ${widgetLabel(widget.id)}`}
                >
                  {allowedChartTypes(widget.id).map((type) => (
                    <option key={type} value={type}>
                      {TYPE_LABELS[type]}
                    </option>
                  ))}
                </select>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  disabled={index === 0}
                  onClick={() => moveWidget(index, -1)}
                  aria-label={`Move ${widgetLabel(widget.id)} up`}
                >
                  <ArrowUp className="size-3.5" />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  disabled={index === preferences.widgets.length - 1}
                  onClick={() => moveWidget(index, 1)}
                  aria-label={`Move ${widgetLabel(widget.id)} down`}
                >
                  <ArrowDown className="size-3.5" />
                </Button>
              </div>
            ))}
          </div>
        </section>
      </CardContent>
    </Card>

    <ConfirmDialog
      open={confirmReset}
      onOpenChange={setConfirmReset}
      title="Reset dashboard customization?"
      description="Your hidden KPI cards, widget order and chart type choices will be replaced with the default layout. The underlying data and filters are not changed."
      confirmLabel="Reset defaults"
      onConfirm={() => {
        onChange(DEFAULT_PREFERENCES)
        setConfirmReset(false)
        notify({
          type: 'success',
          title: 'Dashboard defaults restored',
          message: 'KPI visibility, widget order and chart types are back to the default layout.',
          dedupeKey: 'dashboard-reset',
        })
      }}
    />
    </>
  )
}
