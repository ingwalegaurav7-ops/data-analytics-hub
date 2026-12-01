import { apiRequest } from '@/lib/api'
import type {
  AnalyticsFilters,
  ColumnMapping,
  DataVersion,
  DefaultChart,
} from '@/lib/analytics'

export interface AssistantFact {
  label: string
  value: number | string | null
  format: 'currency' | 'number' | 'percent' | 'text'
  display: string
}

export interface AssistantTable {
  title: string
  columns: string[]
  rows: Array<Array<string | number | null>>
  note: string | null
}

export interface AssistantDataSource {
  dataset_id: string | null
  filename: string | null
  version: DataVersion
  version_label: string
  rows_analysed: number
  total_rows: number
  filters: string[]
  currency: string | null
  generated_at: string
}

export interface AssistantAnswer {
  supported: boolean
  intent: string
  error_kind?:
    | 'missing_column'
    | 'unsupported_calculation'
    | 'prediction_request'
    | 'advice_request'
    | 'missing_date_column'
    | 'ambiguous_mapping'
    | 'missing_dataset'
  question: string
  title: string
  answer: string
  calculation: string
  facts: AssistantFact[]
  table: AssistantTable | null
  chart: DefaultChart | null
  warnings: string[]
  capabilities?: string[]
  followups: string[]
  mode: 'deterministic' | 'ai'
  ai_explanation: string | null
  data_source: AssistantDataSource
}

export interface AssistantStatus {
  mode: 'deterministic' | 'ai'
  ai_configured: boolean
  provider: string
  model: string | null
  note: string
}

export interface AssistantHistoryTurn {
  role: 'user' | 'assistant'
  content: string
}

export interface SavedConversationMessage {
  id: number
  role: 'user' | 'assistant'
  content: string
  answer: AssistantAnswer | null
  created_at: string
}

export interface SavedConversation {
  dataset_id: string
  version: DataVersion
  version_label: string
  conversation_id: number | null
  messages: SavedConversationMessage[]
  updated_at: string | null
}

const ASSISTANT_TIMEOUT = 60_000

export function askAssistant(
  datasetId: string,
  version: DataVersion,
  mapping: ColumnMapping,
  filters: AnalyticsFilters,
  question: string,
  history: AssistantHistoryTurn[] = [],
): Promise<AssistantAnswer> {
  return apiRequest<AssistantAnswer>(
    `/api/datasets/${encodeURIComponent(datasetId)}/assistant/query`,
    {
      method: 'POST',
      body: JSON.stringify({
        version,
        mapping,
        filters,
        question,
        history: history.slice(-6).map((turn) => ({
          ...turn,
          content: turn.content.slice(0, 2_000),
        })),
      }),
    },
    ASSISTANT_TIMEOUT,
  )
}

export function fetchAssistantStatus(): Promise<AssistantStatus> {
  return apiRequest<AssistantStatus>('/api/assistant/status')
}

export function fetchConversation(
  datasetId: string,
  version: DataVersion,
): Promise<SavedConversation> {
  const params = new URLSearchParams({ version })
  return apiRequest<SavedConversation>(
    `/api/datasets/${encodeURIComponent(datasetId)}/assistant/conversation?${params.toString()}`,
  )
}

export function clearConversation(
  datasetId: string,
  version: DataVersion,
): Promise<{ cleared: boolean }> {
  const params = new URLSearchParams({ version })
  return apiRequest<{ cleared: boolean }>(
    `/api/datasets/${encodeURIComponent(datasetId)}/assistant/conversation?${params.toString()}`,
    { method: 'DELETE' },
  )
}
