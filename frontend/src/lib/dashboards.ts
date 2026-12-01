import { apiRequest } from '@/lib/api'
import type {
  AnalyticsDataset,
  AnalyticsFilters,
  BuiltChart,
  ChartSpec,
  ColumnMapping,
  DataVersion,
  Kpi,
} from '@/lib/analytics'

export type DashboardWidgetKind = 'kpi' | 'chart'
export type DashboardWidgetWidth = 'half' | 'full'
export type KpiAggregation = 'sum' | 'avg' | 'count' | 'distinct' | 'min' | 'max'
export type KpiFormat = 'currency' | 'number' | 'percent'

export interface KpiSpec {
  column: string | null
  aggregation: KpiAggregation
  format: KpiFormat
  decimals: number
}

export interface DashboardWidget {
  id: string
  kind: DashboardWidgetKind
  title: string
  visible: boolean
  width: DashboardWidgetWidth
  kpi_id: string | null
  kpi?: KpiSpec | null
  chart: ChartSpec | null
}

export interface ComputedDashboardWidget {
  config: DashboardWidget
  kpi: Kpi | null
  chart: BuiltChart | null
  error: string | null
}

export interface DashboardSummary {
  id: number
  dataset_id: string
  name: string
  version: DataVersion
  widget_count: number
  created_at: string
  updated_at: string
}

export interface DashboardBoard {
  saved: boolean
  id?: number
  name: string
  dataset_id: string
  version: DataVersion
  widgets: ComputedDashboardWidget[]
  mapping?: ColumnMapping
  filters?: AnalyticsFilters
  currency: string | null
  total_rows: number
  filtered_rows?: number
  warnings?: string[]
  generated_at: string
  created_at?: string
  updated_at?: string
}

export interface DashboardList {
  dashboards: DashboardSummary[]
  count: number
}

export interface DashboardPreview {
  saved: false
  widgets: ComputedDashboardWidget[]
  dataset: AnalyticsDataset
  version: DataVersion
  currency: string | null
  filtered_rows: number
  total_rows: number
  warnings: string[]
  generated_at: string
}

export interface DashboardDeleteResult {
  message: string
  dashboard_id: number
}

const BOARD_TIMEOUT = 60_000

function selection(version: DataVersion, mapping: ColumnMapping, filters: AnalyticsFilters) {
  return { version, mapping, filters }
}

export function generateDashboard(
  datasetId: string,
  version: DataVersion,
  mapping: ColumnMapping,
  filters: AnalyticsFilters,
  description?: string,
): Promise<DashboardBoard> {
  const brief = description?.trim()
  return apiRequest<DashboardBoard>(
    `/api/datasets/${encodeURIComponent(datasetId)}/dashboards/generate`,
    {
      method: 'POST',
      body: JSON.stringify({
        ...selection(version, mapping, filters),
        ...(brief ? { description: brief } : {}),
      }),
    },
    BOARD_TIMEOUT,
  )
}

export function previewDashboard(
  datasetId: string,
  version: DataVersion,
  mapping: ColumnMapping,
  filters: AnalyticsFilters,
  widgets: DashboardWidget[],
): Promise<DashboardPreview> {
  return apiRequest<DashboardPreview>(
    `/api/datasets/${encodeURIComponent(datasetId)}/dashboards/preview`,
    {
      method: 'POST',
      body: JSON.stringify({ ...selection(version, mapping, filters), widgets }),
    },
    BOARD_TIMEOUT,
  )
}

export function fetchDashboards(datasetId: string): Promise<DashboardList> {
  return apiRequest<DashboardList>(
    `/api/datasets/${encodeURIComponent(datasetId)}/dashboards`,
  )
}

export function fetchDashboard(
  datasetId: string,
  dashboardId: number,
): Promise<DashboardBoard> {
  return apiRequest<DashboardBoard>(
    `/api/datasets/${encodeURIComponent(datasetId)}/dashboards/${dashboardId}`,
    {},
    BOARD_TIMEOUT,
  )
}

export function saveDashboard(
  datasetId: string,
  version: DataVersion,
  mapping: ColumnMapping,
  filters: AnalyticsFilters,
  name: string,
  widgets: DashboardWidget[],
): Promise<DashboardBoard> {
  return apiRequest<DashboardBoard>(
    `/api/datasets/${encodeURIComponent(datasetId)}/dashboards`,
    {
      method: 'POST',
      body: JSON.stringify({
        ...selection(version, mapping, filters),
        name,
        widgets,
      }),
    },
    BOARD_TIMEOUT,
  )
}

export function updateDashboard(
  datasetId: string,
  dashboardId: number,
  payload: { name?: string; widgets?: DashboardWidget[] },
): Promise<DashboardBoard> {
  return apiRequest<DashboardBoard>(
    `/api/datasets/${encodeURIComponent(datasetId)}/dashboards/${dashboardId}`,
    { method: 'PATCH', body: JSON.stringify(payload) },
    BOARD_TIMEOUT,
  )
}

export function deleteDashboard(
  datasetId: string,
  dashboardId: number,
): Promise<DashboardDeleteResult> {
  return apiRequest<DashboardDeleteResult>(
    `/api/datasets/${encodeURIComponent(datasetId)}/dashboards/${dashboardId}`,
    { method: 'DELETE' },
  )
}
