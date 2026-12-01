import type {
  Aggregation,
  AnalyticsCatalog,
  AnalyticsFilters,
  ChartSpec,
  ChartType,
} from '@/lib/analytics'

export const SAVED_CHARTS_STORAGE_KEY = 'data-analytics-hub.saved-charts.v1'
export const MAX_SAVED_CHARTS = 40

export interface SavedChartSchemaColumn {
  name: string
  kind: string
}

export interface SavedChartView {
  id: string
  name: string
  spec: ChartSpec
  filters: AnalyticsFilters
  datasetId: string
  datasetName: string
  schemaFingerprint: string
  schema: SavedChartSchemaColumn[]
  createdAt: number
  updatedAt: number
}

const CHART_TYPES = new Set<ChartType>([
  'line',
  'area',
  'bar',
  'horizontal_bar',
  'stacked_bar',
  'donut',
  'scatter',
  'histogram',
])
const AGGREGATIONS = new Set<Aggregation>(['sum', 'avg', 'count', 'min', 'max'])
const SORTS = new Set<ChartSpec['sort']>([
  'value_desc',
  'value_asc',
  'label_asc',
  'label_desc',
])

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value))
}

function optionalString(value: unknown): string | null | undefined {
  if (value === null) return null
  return typeof value === 'string' ? value : undefined
}

function parseSpec(value: unknown): ChartSpec | null {
  if (!isRecord(value)) return null
  const type = value.type
  const aggregation = value.aggregation
  const sort = value.sort
  const x = optionalString(value.x)
  const y = optionalString(value.y)
  const groupBy = optionalString(value.group_by)
  const limit = value.limit
  if (
    typeof type !== 'string' ||
    !CHART_TYPES.has(type as ChartType) ||
    typeof aggregation !== 'string' ||
    !AGGREGATIONS.has(aggregation as Aggregation) ||
    x === undefined ||
    y === undefined ||
    groupBy === undefined ||
    typeof sort !== 'string' ||
    !SORTS.has(sort as ChartSpec['sort']) ||
    typeof limit !== 'number' ||
    !Number.isInteger(limit) ||
    limit < 1 ||
    limit > 100
  ) {
    return null
  }
  return {
    type: type as ChartType,
    x,
    y,
    aggregation: aggregation as Aggregation,
    group_by: groupBy,
    sort: sort as ChartSpec['sort'],
    limit,
  }
}

function parseFilters(value: unknown): AnalyticsFilters | null {
  if (!isRecord(value)) return null

  let date: AnalyticsFilters['date'] = null
  if (value.date !== null && value.date !== undefined) {
    if (!isRecord(value.date)) return null
    const { column, start, end } = value.date
    if (
      typeof column !== 'string' ||
      typeof start !== 'string' ||
      typeof end !== 'string' ||
      !column ||
      !start ||
      !end
    ) {
      return null
    }
    date = { column, start, end }
  }

  const categories: AnalyticsFilters['categories'] = []
  if (value.categories !== undefined) {
    if (!Array.isArray(value.categories)) return null
    for (const item of value.categories) {
      if (!isRecord(item) || typeof item.column !== 'string' || !item.column) return null
      if (!Array.isArray(item.values) || !item.values.every((entry) => typeof entry === 'string')) {
        return null
      }
      if (item.values.length) {
        categories.push({ column: item.column, values: [...item.values] })
      }
    }
  }

  const numeric: AnalyticsFilters['numeric'] = []
  if (value.numeric !== undefined) {
    if (!Array.isArray(value.numeric)) return null
    for (const item of value.numeric) {
      if (!isRecord(item) || typeof item.column !== 'string' || !item.column) return null
      const min = item.min === null ? null : item.min
      const max = item.max === null ? null : item.max
      if (
        (min !== null && typeof min !== 'number') ||
        (max !== null && typeof max !== 'number')
      ) {
        return null
      }
      if (min !== null || max !== null) {
        numeric.push({ column: item.column, min, max })
      }
    }
  }

  return { date, categories, numeric }
}

function parseSchema(value: unknown): SavedChartSchemaColumn[] | null {
  if (!Array.isArray(value)) return null
  const schema: SavedChartSchemaColumn[] = []
  for (const item of value) {
    if (!isRecord(item) || typeof item.name !== 'string' || typeof item.kind !== 'string') {
      return null
    }
    schema.push({ name: item.name, kind: item.kind })
  }
  return schema
}

function parseSavedChart(value: unknown): SavedChartView | null {
  if (!isRecord(value)) return null
  const spec = parseSpec(value.spec)
  const filters = parseFilters(value.filters)
  const schema = parseSchema(value.schema)
  if (
    typeof value.id !== 'string' ||
    !value.id ||
    typeof value.name !== 'string' ||
    !value.name.trim() ||
    typeof value.datasetId !== 'string' ||
    typeof value.datasetName !== 'string' ||
    typeof value.createdAt !== 'number' ||
    typeof value.updatedAt !== 'number' ||
    !spec ||
    !filters ||
    !schema
  ) {
    return null
  }
  return {
    id: value.id,
    name: value.name.trim().slice(0, 60),
    spec,
    filters,
    datasetId: value.datasetId,
    datasetName: value.datasetName,
    schema,
    schemaFingerprint: schemaFingerprint(schema),
    createdAt: value.createdAt,
    updatedAt: value.updatedAt,
  }
}

export function schemaFor(columns: AnalyticsCatalog['columns']): SavedChartSchemaColumn[] {
  return columns
    .map((column) => ({ name: column.name, kind: column.kind }))
    .sort((left, right) =>
      left.name === right.name
        ? left.kind.localeCompare(right.kind)
        : left.name.localeCompare(right.name),
    )
}

/** A compact, deterministic fingerprint of column names and types — no cells. */
export function schemaFingerprint(schema: SavedChartSchemaColumn[]): string {
  let hash = 2166136261
  for (const column of schema) {
    const signature = `${column.name}\u0000${column.kind}\u0000`
    for (let index = 0; index < signature.length; index += 1) {
      hash ^= signature.charCodeAt(index)
      hash = Math.imul(hash, 16777619)
    }
  }
  return `schema-${(hash >>> 0).toString(16).padStart(8, '0')}`
}

export function isSavedChartCompatible(
  view: SavedChartView,
  currentSchema: SavedChartSchemaColumn[] | null,
): boolean {
  if (!currentSchema || view.schema.length !== currentSchema.length) return false
  return view.schema.every(
    (column, index) =>
      column.name === currentSchema[index]?.name && column.kind === currentSchema[index]?.kind,
  )
}

export function readSavedCharts(): SavedChartView[] {
  try {
    const raw = window.localStorage.getItem(SAVED_CHARTS_STORAGE_KEY)
    if (!raw) return []
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed
      .map(parseSavedChart)
      .filter((view): view is SavedChartView => view !== null)
      .sort((left, right) => right.updatedAt - left.updatedAt)
      .slice(0, MAX_SAVED_CHARTS)
  } catch {
    return []
  }
}

export function writeSavedCharts(views: SavedChartView[]): boolean {
  try {
    window.localStorage.setItem(
      SAVED_CHARTS_STORAGE_KEY,
      JSON.stringify(views.slice(0, MAX_SAVED_CHARTS)),
    )
    return true
  } catch {
    return false
  }
}

export function createSavedChartId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return crypto.randomUUID()
  }
  return `chart-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`
}

export function copyChartName(baseName: string, existingNames: string[]): string {
  const existing = new Set(existingNames.map((name) => name.toLowerCase()))
  const root = baseName.replace(/\s+\(copy(?: \d+)?\)$/i, '').trim() || 'Saved chart'
  const first = `${root} (copy)`.slice(0, 60)
  if (!existing.has(first.toLowerCase())) return first
  for (let number = 2; number < 100; number += 1) {
    const candidate = `${root} (copy ${number})`.slice(0, 60)
    if (!existing.has(candidate.toLowerCase())) return candidate
  }
  return `${root} (copy)`.slice(0, 60)
}

export function cloneSavedFilters(filters: AnalyticsFilters): AnalyticsFilters {
  return {
    date: filters.date ? { ...filters.date } : null,
    categories: filters.categories.map((item) => ({
      column: item.column,
      values: [...item.values],
    })),
    numeric: filters.numeric.map((item) => ({ ...item })),
  }
}

export function savedFilterCount(filters: AnalyticsFilters): number {
  return (
    (filters.date ? 1 : 0) +
    filters.categories.filter((item) => item.values.length).length +
    filters.numeric.length
  )
}

export function chartTypeLabel(type: ChartType): string {
  return {
    line: 'Line',
    area: 'Area',
    bar: 'Bar',
    horizontal_bar: 'Horizontal bar',
    stacked_bar: 'Stacked bar',
    donut: 'Donut',
    scatter: 'Scatter',
    histogram: 'Histogram',
  }[type]
}
