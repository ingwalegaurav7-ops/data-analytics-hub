import { apiRequest } from '@/lib/api'
import type {
  AnalyticsDataset,
  AnalyticsFilters,
  ColumnMapping,
  DataVersion,
  MetricFormat,
} from '@/lib/analytics'

export type RecommendationCategory =
  | 'growth'
  | 'profitability'
  | 'product'
  | 'customer'
  | 'data_quality'
  | 'concentration'

export type RecommendationPriority = 'high' | 'medium' | 'low'
export type ReviewStatus = 'open' | 'acknowledged' | 'dismissed'

export interface RecommendationMetric {
  value: number | string
  format: MetricFormat
}

export interface Recommendation {
  id: string
  title: string
  category: RecommendationCategory
  priority: RecommendationPriority
  summary: string
  action: string
  evidence: string[]
  columns: string[]
  metric: RecommendationMetric | null
  review_status: ReviewStatus
  reviewed_at: string | null
}

export interface RecommendationsSummary {
  total: number
  categories: Partial<Record<RecommendationCategory, number>>
  priorities: Record<RecommendationPriority, number>
  reviews: Record<ReviewStatus, number>
}

export interface RecommendationsResponse {
  dataset: AnalyticsDataset
  version: DataVersion
  currency: string | null
  total_rows: number
  filtered_rows: number
  warnings: string[]
  generated_at: string
  summary: RecommendationsSummary
  recommendations: Recommendation[]
}

export interface ReviewResponse {
  message: string
  version: DataVersion
  recommendation_id: string
  status: ReviewStatus
  reviewed_at: string | null
}

const RECOMMENDATIONS_TIMEOUT = 60_000

export function fetchRecommendations(
  datasetId: string,
  version: DataVersion,
  mapping: ColumnMapping,
  filters: AnalyticsFilters,
): Promise<RecommendationsResponse> {
  return apiRequest<RecommendationsResponse>(
    `/api/datasets/${encodeURIComponent(datasetId)}/recommendations`,
    {
      method: 'POST',
      body: JSON.stringify({ version, mapping, filters }),
    },
    RECOMMENDATIONS_TIMEOUT,
  )
}

export function reviewRecommendation(
  datasetId: string,
  recommendationId: string,
  version: DataVersion,
  status: ReviewStatus,
): Promise<ReviewResponse> {
  return apiRequest<ReviewResponse>(
    `/api/datasets/${encodeURIComponent(datasetId)}/recommendations/${encodeURIComponent(recommendationId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify({ version, status }),
    },
  )
}
