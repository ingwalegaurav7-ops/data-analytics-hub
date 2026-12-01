/**
 * Base URL for the FastAPI backend.
 *
 * In development the Vite proxy forwards /api to http://127.0.0.1:8000,
 * so an empty base URL works out of the box. Set VITE_API_URL in a .env file
 * if you host the backend elsewhere.
 */
export const API_BASE = import.meta.env.VITE_API_URL ?? ''

const DEFAULT_TIMEOUT = 15_000
const UPLOAD_TIMEOUT = 120_000
const CLEANING_TIMEOUT = 120_000

export interface HealthResponse {
  status: string
  service: string
  version: string
  stage: number
  mode: string
  timestamp: string
}

export class ApiError extends Error {
  readonly status: number

  constructor(message: string, status = 0) {
    super(message)
    this.name = 'ApiError'
    this.status = status
  }
}

export type ColumnKind = 'numeric' | 'date' | 'boolean' | 'text' | 'empty'

export interface ColumnType {
  name: string
  kind: ColumnKind
  kind_label: string
}

export interface DatasetMeta {
  id: string
  filename: string
  file_type: string
  size_bytes: number
  uploaded_at: string
  updated_at?: string
  convert_types: boolean
  cleaning_steps: number
  rows: number
  columns: number
  original_rows?: number
  original_columns?: number
  has_cleaned?: boolean
  column_types: ColumnType[]
}

export interface DatasetListItem {
  id: string
  filename: string
  file_type: string
  size_bytes: number
  uploaded_at: string
  updated_at: string
  convert_types: boolean
  cleaning_steps: number
  rows: number
  columns: number
  original_rows: number
  original_columns: number
  has_cleaned: boolean
}

export interface DatasetListResponse {
  datasets: DatasetListItem[]
  count: number
  limit: number
}

export interface PreviewColumn {
  name: string
  kind: ColumnKind
}

export interface PreviewPage {
  page: number
  page_size: number
  total_rows: number
  total_pages: number
  columns: PreviewColumn[]
  /** Values are strings exactly as uploaded; null means an empty cell. */
  rows: (string | null)[][]
  version?: 'original' | 'cleaned'
  version_label?: string
  has_cleaned?: boolean
}

export interface NumericStats {
  count: number
  invalid: number
  min: number | null
  max: number | null
  mean: number | null
  median: number | null
  std: number | null
  q1?: number
  q3?: number
  outlier_count: number
  lower_bound: number | null
  upper_bound: number | null
  outlier_examples: number[]
}

export interface DateStats {
  format: string | null
  format_label: string | null
  valid_count: number
  invalid_count: number
  invalid_examples: string[]
  ambiguous: boolean
  candidates?: string[]
}

export interface CategoryGroup {
  variants: string[]
  counts: Record<string, number>
  total: number
  suggested: string
}

export interface CategoryIssues {
  checked: boolean
  inconsistent_groups: number
  groups: CategoryGroup[]
}

export interface ColumnProfile {
  name: string
  kind: ColumnKind
  kind_label: string
  missing_count: number
  missing_pct: number
  unique_count: number
  whitespace_issues: number
  identifier_like: boolean
  samples: string[]
  numeric?: NumericStats
  date?: DateStats
  categories?: CategoryIssues
  boolean_values?: string[]
}

export interface ProfileSummary {
  rows: number
  columns: number
  cells: number
  missing_cells: number
  missing_pct: number
  duplicate_rows: number
  quality_score: number
  quality_label: string
  total_columns: number
  kind_counts: Partial<Record<ColumnKind, number>>
  issues: string[]
}

export interface DatasetProfile {
  summary: ProfileSummary
  columns: ColumnProfile[]
}

export interface UploadLimits {
  max_upload_mb: number
  max_rows: number
  ttl_minutes?: number
  max_saved_datasets?: number
  persisted?: boolean
}

export interface UploadResponse {
  dataset: DatasetMeta
  profile: DatasetProfile
  preview: PreviewPage
  limits: UploadLimits
}

export interface Headline {
  rows: number
  columns: number
  cells: number
  missing_cells: number
  missing_pct: number
  duplicate_rows: number
}

export interface StepResult {
  kind: string
  label: string
  rows_before: number
  rows_after: number
  cells_changed: number
  columns_affected: string[]
  warnings: string[]
  details: string[]
}

export interface Comparison {
  before: Headline
  after: Headline
  rows_removed: number
  missing_before: number
  missing_after: number
  missing_removed: number
  duplicates_removed: number
  columns_before: number
  columns_after: number
  type_changes: Array<{ column: string; from: string; to: string }>
  renamed_columns: Array<{ from: string; to: string }>
  steps: StepResult[]
  panel_warnings: string[]
}

export interface ProposedStep {
  kind: string
  label: string
  params: Record<string, unknown>
}

export interface CleaningResponse {
  applied: number
  proposed_steps: ProposedStep[]
  results: StepResult[]
  comparison: Comparison
  preview: PreviewPage
  dataset: DatasetMeta
  before_rows: number
  after_rows: number
  history?: HistoryEntry[]
  can_undo?: boolean
  can_reset?: boolean
  message?: string
  preview_only?: boolean
  convert_types?: boolean
}

export interface HistoryEntry {
  index: number
  kind: string
  label: string
  details: string[]
  warnings: string[]
  rows_after: number | null
  cells_changed: number
}

export interface DatasetState {
  dataset: DatasetMeta
  comparison: Comparison
  history: HistoryEntry[]
  preview: PreviewPage
  can_undo: boolean
  can_reset: boolean
  message?: string
}

export type NumericMissingStrategy = 'none' | 'mean' | 'median' | 'zero' | 'drop_rows'
export type TextMissingStrategy = 'none' | 'mode' | 'custom' | 'drop_rows'
export type OutlierStrategy = 'none' | 'cap' | 'remove' | 'flag'

export interface CleanRequest {
  trim_whitespace: boolean
  standardize_text: boolean
  normalize_categories: boolean
  standardize_dates: boolean
  convert_types: boolean
  remove_duplicates: boolean
  numeric_missing: { strategy: NumericMissingStrategy; columns: string[] }
  text_missing: { strategy: TextMissingStrategy; columns: string[]; custom_value?: string | null }
  outliers: { strategy: OutlierStrategy; columns: string[] }
  rename_columns: Array<{ source: string; target: string }>
  drop_columns: string[]
}

export type ExportFormat = 'csv' | 'xlsx' | 'summary'

async function readError(response: Response): Promise<ApiError> {
  let message = `Request failed with status ${response.status}.`
  try {
    const body = (await response.json()) as { detail?: unknown }
    if (typeof body.detail === 'string' && body.detail.trim()) {
      message = body.detail
    } else if (Array.isArray(body.detail)) {
      const parts = body.detail
        .map((item) =>
          item && typeof item === 'object' && 'msg' in item ? String(item.msg) : String(item),
        )
        .filter(Boolean)
      if (parts.length) message = parts.join('; ')
    }
  } catch {
    // Non-JSON error bodies (proxy failures, 413 pages) keep the status message.
  }
  return new ApiError(message, response.status)
}

export async function apiRequest<T>(
  path: string,
  init: RequestInit = {},
  timeoutMs = DEFAULT_TIMEOUT,
): Promise<T> {
  const controller = new AbortController()
  const timer = window.setTimeout(() => controller.abort(), timeoutMs)

  try {
    const headers = new Headers(init.headers)
    if (!headers.has('Accept')) headers.set('Accept', 'application/json')
    if (init.body && !(init.body instanceof FormData) && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json')
    }

    let response: Response
    try {
      response = await fetch(`${API_BASE}${path}`, {
        ...init,
        headers,
        signal: controller.signal,
      })
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') {
        throw new ApiError('The request took too long. Check that the backend is running and try again.')
      }
      throw new ApiError(
        'Could not reach the backend. Start FastAPI on port 8000, then try again.',
      )
    }

    if (!response.ok) throw await readError(response)
    if (response.status === 204) return undefined as T
    return (await response.json()) as T
  } finally {
    window.clearTimeout(timer)
  }
}

function jsonBody(body: unknown): string {
  return JSON.stringify(body)
}

export function fetchHealth(): Promise<HealthResponse> {
  return apiRequest<HealthResponse>('/api/health')
}

// --- Datasets --------------------------------------------------------------

export function uploadDataset(file: File): Promise<UploadResponse> {
  const form = new FormData()
  form.append('file', file, file.name)
  return apiRequest<UploadResponse>(
    '/api/datasets',
    { method: 'POST', body: form },
    UPLOAD_TIMEOUT,
  )
}

export function fetchDatasets(): Promise<DatasetListResponse> {
  return apiRequest<DatasetListResponse>('/api/datasets')
}

export function fetchDataset(datasetId: string): Promise<{ dataset: DatasetMeta }> {
  return apiRequest<{ dataset: DatasetMeta }>(`/api/datasets/${encodeURIComponent(datasetId)}`)
}

export function deleteDataset(
  datasetId: string,
): Promise<{ deleted: boolean; message?: string }> {
  return apiRequest<{ deleted: boolean; message?: string }>(
    `/api/datasets/${encodeURIComponent(datasetId)}`,
    { method: 'DELETE' },
  )
}

export function fetchPreview(
  datasetId: string,
  page = 1,
  pageSize = 20,
  version: 'original' | 'cleaned' = 'cleaned',
): Promise<PreviewPage> {
  const params = new URLSearchParams({
    page: String(page),
    page_size: String(pageSize),
    version,
  })
  return apiRequest<PreviewPage>(
    `/api/datasets/${encodeURIComponent(datasetId)}/preview?${params.toString()}`,
  )
}

export function fetchProfile(
  datasetId: string,
): Promise<{ dataset: DatasetMeta; profile: DatasetProfile }> {
  return apiRequest<{ dataset: DatasetMeta; profile: DatasetProfile }>(
    `/api/datasets/${encodeURIComponent(datasetId)}/profile`,
  )
}

export function fetchHistory(
  datasetId: string,
): Promise<{ history: HistoryEntry[]; can_undo: boolean }> {
  return apiRequest<{ history: HistoryEntry[]; can_undo: boolean }>(
    `/api/datasets/${encodeURIComponent(datasetId)}/history`,
  )
}

export function previewCleaning(
  datasetId: string,
  body: CleanRequest,
): Promise<CleaningResponse> {
  return apiRequest<CleaningResponse>(
    `/api/datasets/${encodeURIComponent(datasetId)}/cleaning/preview`,
    { method: 'POST', body: jsonBody(body) },
    CLEANING_TIMEOUT,
  )
}

export function applyCleaning(
  datasetId: string,
  body: CleanRequest,
): Promise<CleaningResponse> {
  return apiRequest<CleaningResponse>(
    `/api/datasets/${encodeURIComponent(datasetId)}/cleaning/apply`,
    { method: 'POST', body: jsonBody(body) },
    CLEANING_TIMEOUT,
  )
}

export function undoCleaning(datasetId: string): Promise<DatasetState> {
  return apiRequest<DatasetState>(`/api/datasets/${encodeURIComponent(datasetId)}/undo`, {
    method: 'POST',
  })
}

export function resetDataset(datasetId: string): Promise<DatasetState> {
  return apiRequest<DatasetState>(`/api/datasets/${encodeURIComponent(datasetId)}/reset`, {
    method: 'POST',
  })
}

function downloadFilename(header: string | null, fallback: string): string {
  if (!header) return fallback
  const match = /filename\*?=(?:UTF-8'')?"?([^";]+)"?/i.exec(header)
  return match?.[1] ? decodeURIComponent(match[1]) : fallback
}

/** Fetch an export and hand it to the browser as a file download. */
export async function downloadDataset(datasetId: string, format: ExportFormat): Promise<void> {
  const controller = new AbortController()
  const timer = window.setTimeout(() => controller.abort(), CLEANING_TIMEOUT)

  try {
    let response: Response
    try {
      response = await fetch(
        `${API_BASE}/api/datasets/${encodeURIComponent(datasetId)}/export?format=${format}`,
        { signal: controller.signal, headers: { Accept: '*/*' } },
      )
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') {
        throw new ApiError('The export took too long. Try again.')
      }
      throw new ApiError('Could not reach the backend to create the export.')
    }

    if (!response.ok) throw await readError(response)

    const blob = await response.blob()
    const fallback =
      format === 'summary' ? 'cleaning-summary.md' : `cleaned-data.${format === 'xlsx' ? 'xlsx' : 'csv'}`
    const filename = downloadFilename(response.headers.get('content-disposition'), fallback)
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = filename
    document.body.appendChild(anchor)
    anchor.click()
    anchor.remove()
    // Revoke on the next tick so Safari has time to start the download.
    window.setTimeout(() => URL.revokeObjectURL(url), 1_000)
  } finally {
    window.clearTimeout(timer)
  }
}
