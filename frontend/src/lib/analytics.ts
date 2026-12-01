import { apiRequest } from '@/lib/api'
import type { ColumnKind } from '@/lib/api'

export type DataVersion = 'original' | 'cleaned'
export type ColumnRole =
  | 'date'
  | 'revenue'
  | 'price'
  | 'quantity'
  | 'order_id'
  | 'customer_id'
  | 'product'
  | 'category'
  | 'location'
  | 'cost'
  | 'profit'

export type MetricFormat = 'currency' | 'number' | 'percent' | 'text'
export type ChartType =
  | 'line'
  | 'area'
  | 'bar'
  | 'horizontal_bar'
  | 'stacked_bar'
  | 'donut'
  | 'scatter'
  | 'histogram'
export type Aggregation = 'sum' | 'avg' | 'count' | 'min' | 'max'

export interface ColumnMapping {
  date: string | null
  revenue: string | null
  price: string | null
  quantity: string | null
  order_id: string | null
  customer_id: string | null
  product: string | null
  category: string | null
  location: string | null
  cost: string | null
  profit: string | null
  numeric: string[]
  categorical: string[]
  rows_are_orders: boolean
  currency: string | null
}

export interface AnalyticsDataset {
  id: string
  filename: string
  file_type: string
  size_bytes: number
  uploaded_at: string
  cleaning_steps: number
  version: DataVersion
  version_label: string
  rows: number
  columns: number
}

export interface RoleCandidate {
  role: ColumnRole
  confidence: number
  reason: string
}

export interface AnalyticsColumn {
  name: string
  kind: ColumnKind
  kind_label: string
  missing_count: number
  unique_count: number
  numeric_ratio: number
  date_ratio: number
  identifier_like: boolean
  samples: string[]
  suggested_role: ColumnRole | null
  suggested_confidence: number
  suggested_reason: string | null
  candidates: RoleCandidate[]
  numeric_min?: number
  numeric_max?: number
  date_min?: string
  date_max?: string
}

export interface CurrencyDetection {
  code: string | null
  confidence: number
  source: string | null
}

export interface AnalyticsCatalog {
  dataset: AnalyticsDataset
  version: DataVersion
  columns: AnalyticsColumn[]
  suggestions: ColumnMapping
  detected_currency: CurrencyDetection
  warnings: string[]
}

export interface DateFilter {
  column: string
  start: string
  end: string
}

export interface CategoryFilter {
  column: string
  values: string[]
}

export interface NumericFilter {
  column: string
  min: number | null
  max: number | null
}

export interface AnalyticsFilters {
  date: DateFilter | null
  categories: CategoryFilter[]
  numeric: NumericFilter[]
}

export const EMPTY_FILTERS: AnalyticsFilters = {
  date: null,
  categories: [],
  numeric: [],
}

export interface Kpi {
  id: string
  label: string
  value: number | string
  format: MetricFormat
  definition: string
  comparison?: string
  change?: number
  decimals?: number
}

export interface FilterValue {
  value: string
  count: number
}

export interface FilterOptions {
  date: { column: string; min: string; max: string } | null
  categories: Array<{ column: string; values: FilterValue[]; truncated: boolean }>
  numeric: Array<{ column: string; min: number; max: number }>
}

export interface SummaryNumeric {
  column: string
  count: number
  mean: number | null
  median: number | null
  min: number | null
  max: number | null
  sum: number | null
}

export interface SummaryCategorical {
  column: string
  unique: number
  top: Array<{ value: string; count: number }>
}

export interface AnalyticsSummary {
  records: number
  numeric: SummaryNumeric[]
  categorical: SummaryCategorical[]
}

export interface ChartPoint {
  label: string
  value: number
}

export interface DefaultChart {
  id: string
  title: string
  type: ChartType
  format: MetricFormat
  x_label: string
  y_label: string
  points: ChartPoint[]
  total: number
  truncated: boolean
}

export interface MeasureOption {
  value: string
  label: string
  format: MetricFormat
}

export interface DimensionOption {
  value: string
  label: string
  kind: ColumnKind
}

export interface AnalyticsQuery {
  dataset: AnalyticsDataset
  version: DataVersion
  currency: string | null
  total_rows: number
  filtered_rows: number
  kpis: Kpi[]
  charts: DefaultChart[]
  filter_options: FilterOptions
  summary: AnalyticsSummary
  measures: MeasureOption[]
  dimensions: DimensionOption[]
  warnings: string[]
  generated_at: string
  mapping: ColumnMapping
}

export interface ChartSpec {
  type: ChartType
  x: string | null
  y: string | null
  aggregation: Aggregation
  group_by: string | null
  sort: 'value_desc' | 'value_asc' | 'label_asc' | 'label_desc'
  limit: number
}

export interface BuiltChart {
  type: ChartType
  title: string
  format: MetricFormat
  x_label: string
  y_label: string
  rows?: Array<Record<string, string | number>>
  series?: string[]
  points?: Array<{ x: number; y: number }>
  total: number
  truncated: boolean
  warnings: string[]
}

export interface ChartResponse {
  version: DataVersion
  filtered_rows: number
  chart: BuiltChart
  warnings: string[]
  generated_at: string
}

export interface AnalyticsTable {
  version: DataVersion
  filtered_rows: number
  page: number
  page_size: number
  total_rows: number
  total_pages: number
  columns: Array<{ name: string; kind: ColumnKind }>
  rows: Array<Array<string | null>>
  warnings: string[]
  generated_at: string
}

const QUERY_TIMEOUT = 60_000

function base(version: DataVersion, mapping: ColumnMapping, filters: AnalyticsFilters) {
  return { version, mapping, filters }
}

export function fetchAnalyticsColumns(
  datasetId: string,
  version: DataVersion,
): Promise<AnalyticsCatalog> {
  const params = new URLSearchParams({ version })
  return apiRequest<AnalyticsCatalog>(
    `/api/datasets/${encodeURIComponent(datasetId)}/analytics/columns?${params.toString()}`,
    {},
    QUERY_TIMEOUT,
  )
}

export function fetchAnalyticsQuery(
  datasetId: string,
  version: DataVersion,
  mapping: ColumnMapping,
  filters: AnalyticsFilters,
): Promise<AnalyticsQuery> {
  return apiRequest<AnalyticsQuery>(
    `/api/datasets/${encodeURIComponent(datasetId)}/analytics/query`,
    { method: 'POST', body: JSON.stringify(base(version, mapping, filters)) },
    QUERY_TIMEOUT,
  )
}

export function fetchAnalyticsChart(
  datasetId: string,
  version: DataVersion,
  mapping: ColumnMapping,
  filters: AnalyticsFilters,
  chart: ChartSpec,
): Promise<ChartResponse> {
  return apiRequest<ChartResponse>(
    `/api/datasets/${encodeURIComponent(datasetId)}/analytics/chart`,
    {
      method: 'POST',
      body: JSON.stringify({ ...base(version, mapping, filters), chart }),
    },
    QUERY_TIMEOUT,
  )
}

export function fetchAnalyticsTable(
  datasetId: string,
  version: DataVersion,
  mapping: ColumnMapping,
  filters: AnalyticsFilters,
  page: number,
  pageSize: number,
  sortBy: string | null,
  sortDir: 'asc' | 'desc',
): Promise<AnalyticsTable> {
  return apiRequest<AnalyticsTable>(
    `/api/datasets/${encodeURIComponent(datasetId)}/analytics/table`,
    {
      method: 'POST',
      body: JSON.stringify({
        ...base(version, mapping, filters),
        page,
        page_size: pageSize,
        sort_by: sortBy,
        sort_dir: sortDir,
      }),
    },
    QUERY_TIMEOUT,
  )
}
