import type { ChartType } from '@/lib/analytics'

const KEY = 'data-analytics-hub.dashboard-preferences.v1'

export interface DashboardWidgetPreference {
  id: string
  visible: boolean
  type: ChartType
}

export interface DashboardPreferences {
  hiddenKpis: string[]
  widgets: DashboardWidgetPreference[]
}

export const DEFAULT_WIDGETS: DashboardWidgetPreference[] = [
  { id: 'trend', visible: true, type: 'area' },
  { id: 'category', visible: true, type: 'donut' },
  { id: 'product', visible: true, type: 'horizontal_bar' },
  { id: 'location', visible: true, type: 'horizontal_bar' },
  { id: 'distribution', visible: true, type: 'histogram' },
]

export const DEFAULT_PREFERENCES: DashboardPreferences = {
  hiddenKpis: [],
  widgets: DEFAULT_WIDGETS,
}

const ALLOWED_TYPES: Record<string, ChartType[]> = {
  trend: ['area', 'line', 'bar'],
  category: ['donut', 'bar', 'horizontal_bar'],
  product: ['horizontal_bar', 'bar', 'donut'],
  location: ['horizontal_bar', 'bar', 'donut'],
  distribution: ['histogram', 'bar'],
}

export function allowedChartTypes(widgetId: string): ChartType[] {
  return ALLOWED_TYPES[widgetId] ?? ['bar']
}

export function readDashboardPreferences(): DashboardPreferences {
  try {
    const raw = window.localStorage.getItem(KEY)
    if (!raw) return DEFAULT_PREFERENCES
    const parsed = JSON.parse(raw) as Partial<DashboardPreferences>
    const stored = Array.isArray(parsed.widgets) ? parsed.widgets : []
    const widgets = DEFAULT_WIDGETS.map((fallback) => {
      const saved = stored.find((item) => item?.id === fallback.id)
      const allowed = allowedChartTypes(fallback.id)
      return {
        id: fallback.id,
        visible: saved?.visible !== false,
        type: allowed.includes(saved?.type as ChartType)
          ? (saved?.type as ChartType)
          : fallback.type,
      }
    })
    // Keep a saved order when it contains exactly the known widgets.
    if (stored.length === DEFAULT_WIDGETS.length) {
      const ordered = stored
        .map((item) => widgets.find((widget) => widget.id === item?.id))
        .filter((widget): widget is DashboardWidgetPreference => Boolean(widget))
      if (ordered.length === widgets.length) {
        return {
          hiddenKpis: Array.isArray(parsed.hiddenKpis)
            ? parsed.hiddenKpis.filter((value): value is string => typeof value === 'string')
            : [],
          widgets: ordered,
        }
      }
    }
    return {
      hiddenKpis: Array.isArray(parsed.hiddenKpis)
        ? parsed.hiddenKpis.filter((value): value is string => typeof value === 'string')
        : [],
      widgets,
    }
  } catch {
    return DEFAULT_PREFERENCES
  }
}

export function saveDashboardPreferences(preferences: DashboardPreferences): void {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(preferences))
  } catch {
    // Preferences still apply for this page when storage is blocked.
  }
}
