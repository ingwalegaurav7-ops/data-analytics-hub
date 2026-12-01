import { apiRequest } from '@/lib/api'
import type {
  AnalyticsDataset,
  AnalyticsFilters,
  ColumnMapping,
  DataVersion,
  MetricFormat,
} from '@/lib/analytics'

export type InsightTone = 'positive' | 'negative' | 'neutral' | 'warning'

export type InsightKind =
  | 'growth'
  | 'anomaly'
  | 'ranking'
  | 'concentration'
  | 'profit'
  | 'distribution'
  | 'quality'

export interface InsightMetric {
  value: number | string
  format: MetricFormat
}

export interface Insight {
  id: string
  kind: InsightKind
  tone: InsightTone
  title: string
  detail: string
  evidence: string[]
  columns: string[]
  metric: InsightMetric | null
}

export interface InsightsSummary {
  records: number
  columns: number
  numeric_columns: number
  roles_used: string[]
  date_range: { min: string; max: string } | null
}

export interface InsightsResponse {
  dataset: AnalyticsDataset
  version: DataVersion
  currency: string | null
  total_rows: number
  filtered_rows: number
  warnings: string[]
  generated_at: string
  summary: InsightsSummary
  insights: Insight[]
}

const INSIGHTS_TIMEOUT = 60_000

/**
 * Ask the backend for deterministic findings. The browser only sends the
 * dataset version, confirmed column mapping and active filters; every number
 * in the response is calculated with pandas.
 */
export function fetchInsights(
  datasetId: string,
  version: DataVersion,
  mapping: ColumnMapping,
  filters: AnalyticsFilters,
): Promise<InsightsResponse> {
  return apiRequest<InsightsResponse>(
    `/api/datasets/${encodeURIComponent(datasetId)}/insights`,
    {
      method: 'POST',
      body: JSON.stringify({ version, mapping, filters }),
    },
    INSIGHTS_TIMEOUT,
  )
}
