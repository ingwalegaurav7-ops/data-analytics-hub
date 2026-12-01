import { apiRequest } from '@/lib/api'
import type {
  AnalyticsDataset,
  AnalyticsFilters,
  ColumnMapping,
  DataVersion,
  MetricFormat,
} from '@/lib/analytics'

export type ForecastStatus = 'ok' | 'insufficient_data'
export type ForecastFrequency = 'day' | 'week' | 'month'
export type ForecastAggregation = 'sum' | 'avg'

export interface ForecastPoint {
  period: string
  label: string
  value: number
}

export interface ForecastValidationPoint {
  period: string
  label: string
  actual: number | null
  predicted: number | null
}

export interface ForecastModel {
  method: string
  label: string
  description: string
  trend_per_period: number | null
  seasonal: boolean
  training_points: number
}

export interface ForecastValidation {
  method: 'holdout'
  holdout_periods: number
  points_truncated: boolean
  points: ForecastValidationPoint[]
  mae: number | null
  rmse: number | null
  mape: number | null
}

export interface ForecastSummary {
  history_points: number
  first_period: string
  last_period: string
  min: number | null
  max: number | null
  mean: number | null
  total: number | null
  target_label: string
}

export interface ForecastResponse {
  dataset: AnalyticsDataset
  version: DataVersion
  status: ForecastStatus
  date_column: string
  target_column: string
  target_label: string
  target_format: MetricFormat
  frequency: ForecastFrequency
  frequency_label: string
  aggregation: ForecastAggregation
  horizon: number
  requested_horizon: number
  currency: string | null
  available_points: number
  minimum_points: number
  used_rows: number
  total_rows: number
  filtered_rows: number
  history: ForecastPoint[]
  history_truncated: boolean
  forecast: ForecastPoint[]
  model: ForecastModel | null
  validation: ForecastValidation | null
  summary: ForecastSummary | null
  warnings: string[]
  generated_at: string
}

export interface ForecastOptions {
  date_column: string
  target_column: string
  frequency: ForecastFrequency
  horizon: number
  aggregation: ForecastAggregation
}

const FORECAST_TIMEOUT = 60_000

function csvCell(value: string | number | null): string {
  const text = value === null ? '' : String(value)
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

/**
 * The downloaded CSV holds exactly the forecast the page is showing: the
 * predicted period start date, its display label and the numeric value.
 */
export function buildForecastCsv(data: ForecastResponse): string {
  const rows = [['period', 'period_label', 'forecast_value'].join(',')]
  for (const point of data.forecast) {
    rows.push([csvCell(point.period), csvCell(point.label), csvCell(point.value)].join(','))
  }
  return `${rows.join('\r\n')}\r\n`
}

export function forecastCsvFilename(data: ForecastResponse): string {
  const name =
    data.dataset.filename
      .replace(/\.[^.]+$/, '')
      .replace(/[^a-z0-9-_]+/gi, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40) || 'dataset'
  const unit =
    data.frequency === 'day' ? 'days' : data.frequency === 'week' ? 'weeks' : 'months'
  return `forecast-${name}-${data.version}-${data.frequency}-${data.forecast.length}${unit}.csv`
}

/**
 * Ask the backend to fit and validate a forecast. Only the dataset version,
 * column names and a small fixed set of options are sent; the model runs in
 * FastAPI and no rows reach an AI provider.
 */
export function fetchForecast(
  datasetId: string,
  version: DataVersion,
  mapping: ColumnMapping,
  filters: AnalyticsFilters,
  options: ForecastOptions,
): Promise<ForecastResponse> {
  return apiRequest<ForecastResponse>(
    `/api/datasets/${encodeURIComponent(datasetId)}/forecast`,
    {
      method: 'POST',
      body: JSON.stringify({ version, mapping, filters, ...options }),
    },
    FORECAST_TIMEOUT,
  )
}
