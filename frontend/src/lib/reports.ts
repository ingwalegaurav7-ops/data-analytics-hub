import { API_BASE, apiRequest, ApiError } from '@/lib/api'
import type {
  AnalyticsFilters,
  ChartSpec,
  ColumnMapping,
  DataVersion,
  MetricFormat,
} from '@/lib/analytics'

export type ReportTemplate =
  | 'executive_summary'
  | 'sales_performance'
  | 'data_quality'
  | 'recommendations'
  | 'forecasting'
  | 'custom'

export type ReportSection =
  | 'executive_summary'
  | 'dataset_overview'
  | 'kpi_cards'
  | 'revenue_analysis'
  | 'product_performance'
  | 'category_performance'
  | 'geographic_performance'
  | 'time_trends'
  | 'data_quality'
  | 'insights'
  | 'recommendations'
  | 'forecast'
  | 'data_tables'
  | 'methodology'

export type ReportExportFormat = 'pdf' | 'xlsx' | 'csv'
export type ReportCsvKind = 'summary' | 'kpi' | 'recommendations' | 'forecast' | 'data'

export interface ReportTemplateInfo {
  id: ReportTemplate
  label: string
  supported: boolean
  reason: string
  default_sections: ReportSection[]
}

export interface ReportSectionInfo {
  id: ReportSection
  label: string
  available: boolean
  reason: string | null
}

export interface ReportCapabilities {
  dataset: {
    id: string
    filename: string
    version: DataVersion
    version_label: string
    rows: number
    columns: number
  }
  templates: ReportTemplateInfo[]
  sections: ReportSectionInfo[]
  roles: string[]
  numeric_columns: string[]
  date_column: string | null
}

export interface ReportConfig {
  title: string
  description: string
  template: ReportTemplate
  version: DataVersion
  mapping: ColumnMapping
  filters: AnalyticsFilters
  sections: ReportSection[]
  interval?: string | null
  charts?: Array<{ title?: string | null; chart: ChartSpec }>
  dashboard_ids?: number[]
  forecast?: { frequency: 'day' | 'week' | 'month'; horizon: number } | null
}

export interface ReportKpi {
  id: string
  label: string
  value: number | string | null
  format: MetricFormat
  definition: string
  change?: number | null
  comparison?: string | null
}

export interface ReportChart {
  id: string
  title: string
  section: ReportSection
  chart: {
    type: string
    title: string
    format: MetricFormat
    x_label: string
    y_label: string
    rows?: Array<Record<string, string | number>>
    series?: string[]
    total?: number
    truncated?: boolean
  }
}

export interface ReportTable {
  columns: string[]
  rows: Array<Array<string | number | null>>
  truncated?: boolean
  shown?: number
  total?: number
}

export interface ReportInsight {
  id: string
  title: string
  detail: string
  evidence: string[]
}

export interface ReportRecommendation {
  id: string
  title: string
  priority: 'high' | 'medium' | 'low'
  category: string
  summary: string
  action: string
  evidence: string[]
}

export interface ReportDataQuality {
  quality_score: number
  structural_quality_score?: number
  business_anomalies?: string[]
  business_anomaly_count?: number
  business_anomaly_columns?: number
  quality_label: string
  rows: number
  columns: number
  missing_cells: number
  missing_pct: number
  duplicate_rows: number
  duplicate_pct: number
  issues: string[]
  problem_columns: Array<{
    name: string
    kind: string
    missing_count: number
    missing_pct: number
    unique_count: number
    whitespace_issues: number
  }>
}

export interface ReportForecast {
  status: 'ok' | 'error'
  message?: string | null
  target_label?: string
  frequency_label?: string
  horizon?: number
  target_format?: MetricFormat
  forecast?: Array<{ label: string; value: number | null }>
  history?: Array<{ label: string; value: number | null }>
  model?: { label: string }
  validation?: { mae: number | null; rmse: number | null; mape: number | null }
}

export interface ReportPayload {
  report: {
    id: number | null
    title: string
    description: string
    template: ReportTemplate
    template_label: string
    version: DataVersion
    version_label: string
    dataset_id: string | null
    dataset: { filename: string; rows?: number; columns?: number }
    currency: string | null
    filter_summary: string[]
    generated_at: string
    calculation_mode: string
  }
  sections: Array<{ id: ReportSection; label: string }>
  executive_summary: {
    paragraphs: string[]
    highlights: Array<{
      label: string
      value: number | string | null
      format: MetricFormat
    }>
  }
  dataset_overview: {
    filename: string
    version_label: string
    filtered_rows: number
    total_rows: number
    columns: number
    date_range: { min: string; max: string } | null
    mapped_roles: Record<string, string>
    currency: string | null
  }
  kpis: ReportKpi[]
  revenue_analysis: {
    total: number | null
    growth: number | null
    comparison: string | null
    orders: number | null
    average_order_value: number | null
  } | null
  charts: ReportChart[]
  insights: ReportInsight[]
  recommendations: ReportRecommendation[]
  forecast: ReportForecast | null
  data_quality: ReportDataQuality | null
  tables: Partial<Record<'filtered' | 'product' | 'category' | 'location' | 'time', ReportTable>>
  methodology: { text: string[]; limitations: string[] }
  warnings: string[]
}

export interface SavedReport {
  id: number
  dataset_id: string
  dataset_filename: string
  dataset_available: boolean
  name: string
  description: string
  template: ReportTemplate
  version: DataVersion
  sections: ReportSection[]
  created_at: string
  updated_at: string
  calculation_mode: string
  config?: ReportConfig
  mapping?: ColumnMapping
  filters?: AnalyticsFilters
}

const REPORT_TIMEOUT = 90_000

export function fetchReportCapabilities(
  datasetId: string,
  version: DataVersion,
): Promise<ReportCapabilities> {
  const params = new URLSearchParams({ version })
  return apiRequest<ReportCapabilities>(
    `/api/datasets/${encodeURIComponent(datasetId)}/reports/capabilities?${params.toString()}`,
    {},
    REPORT_TIMEOUT,
  )
}

export function previewReport(
  datasetId: string,
  config: ReportConfig,
): Promise<ReportPayload> {
  return apiRequest<ReportPayload>(
    `/api/datasets/${encodeURIComponent(datasetId)}/reports/preview`,
    { method: 'POST', body: JSON.stringify(config) },
    REPORT_TIMEOUT,
  )
}

export function saveReport(
  datasetId: string,
  config: ReportConfig,
): Promise<SavedReport> {
  return apiRequest<SavedReport>(
    `/api/datasets/${encodeURIComponent(datasetId)}/reports`,
    { method: 'POST', body: JSON.stringify(config) },
    REPORT_TIMEOUT,
  )
}

export function listReports(datasetId: string): Promise<{ reports: SavedReport[] }> {
  const params = new URLSearchParams({ dataset_id: datasetId })
  return apiRequest<{ reports: SavedReport[] }>(`/api/reports?${params.toString()}`)
}

export function getReport(reportId: number): Promise<SavedReport> {
  return apiRequest<SavedReport>(`/api/reports/${reportId}`)
}

export function updateReport(
  reportId: number,
  body: { name?: string; config?: ReportConfig },
): Promise<SavedReport> {
  return apiRequest<SavedReport>(
    `/api/reports/${reportId}`,
    { method: 'PATCH', body: JSON.stringify(body) },
    REPORT_TIMEOUT,
  )
}

export function regenerateReport(reportId: number): Promise<ReportPayload> {
  return apiRequest<ReportPayload>(
    `/api/reports/${reportId}/generate`,
    { method: 'POST' },
    REPORT_TIMEOUT,
  )
}

export function duplicateReport(reportId: number): Promise<SavedReport> {
  return apiRequest<SavedReport>(
    `/api/reports/${reportId}/duplicate`,
    { method: 'POST' },
    REPORT_TIMEOUT,
  )
}

export function deleteReport(reportId: number): Promise<void> {
  return apiRequest<void>(`/api/reports/${reportId}`, { method: 'DELETE' })
}

function filenameFrom(header: string | null, fallback: string): string {
  if (!header) return fallback
  const match = /filename\*?=(?:UTF-8'')?"?([^";]+)"?/i.exec(header)
  return match?.[1] ? decodeURIComponent(match[1]) : fallback
}

async function downloadResponse(response: Response, fallback: string): Promise<void> {
  if (!response.ok) {
    let message = `The export failed with status ${response.status}.`
    try {
      const body = (await response.json()) as { detail?: unknown }
      if (typeof body.detail === 'string' && body.detail.trim()) message = body.detail
    } catch {
      // A binary or proxy error page keeps the status message.
    }
    throw new ApiError(message, response.status)
  }
  const blob = await response.blob()
  const filename = filenameFrom(response.headers.get('content-disposition'), fallback)
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1_000)
}

/** Export a saved report as PDF, Excel or CSV and hand it to the browser. */
export async function downloadSavedReport(
  reportId: number,
  format: ReportExportFormat,
  kind: ReportCsvKind = 'summary',
): Promise<void> {
  const params = new URLSearchParams({ kind })
  let response: Response
  try {
    response = await fetch(
      `${API_BASE}/api/reports/${reportId}/export/${format}?${params.toString()}`,
      { method: 'POST', headers: { Accept: '*/*' } },
    )
  } catch {
    throw new ApiError('Could not reach the backend to create the export.')
  }
  await downloadResponse(response, `report-${reportId}.${format}`)
}

/** Export a report that has not been saved yet. */
export async function downloadDraftReport(
  datasetId: string,
  format: ReportExportFormat,
  config: ReportConfig,
  kind: ReportCsvKind = 'summary',
): Promise<void> {
  const params = new URLSearchParams({ kind })
  let response: Response
  try {
    response = await fetch(
      `${API_BASE}/api/datasets/${encodeURIComponent(datasetId)}/reports/export/${format}?${params.toString()}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: '*/*' },
        body: JSON.stringify(config),
      },
    )
  } catch {
    throw new ApiError('Could not reach the backend to create the export.')
  }
  await downloadResponse(response, `report.${format}`)
}

/** Download the dataset rows as CSV or Excel, respecting the active filters. */
export async function downloadDataRows(
  datasetId: string,
  format: 'csv' | 'xlsx',
  version: DataVersion,
  filters: AnalyticsFilters,
): Promise<void> {
  let response: Response
  try {
    response = await fetch(
      `${API_BASE}/api/datasets/${encodeURIComponent(datasetId)}/data-export/${format}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: '*/*' },
        body: JSON.stringify({ version, filters }),
      },
    )
  } catch {
    throw new ApiError('Could not reach the backend to create the export.')
  }
  await downloadResponse(response, `dataset.${format}`)
}
