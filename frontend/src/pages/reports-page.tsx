import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  AlertTriangle,
  ArrowUpRight,
  BarChart3,
  Copy,
  Database,
  Download,
  FileBarChart,
  FileSpreadsheet,
  FileText,
  Loader2,
  Plus,
  RefreshCw,
  Save,
  Sparkles,
  Trash2,
  UploadCloud,
} from 'lucide-react'

import { DatasetSelector } from '@/components/analytics/dataset-selector'
import { PageHeader } from '@/components/common/page-header'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { useAnalytics } from '@/context/analytics-context'
import { useNotifications } from '@/context/notification-context'
import { ApiError } from '@/lib/api'
import { formatAnalysisTime, formatMetricValue, formatNumber } from '@/lib/format'
import type { ColumnMapping } from '@/lib/analytics'
import {
  deleteReport,
  downloadDataRows,
  downloadDraftReport,
  downloadSavedReport,
  duplicateReport,
  fetchReportCapabilities,
  getReport,
  listReports,
  previewReport,
  regenerateReport,
  saveReport,
  updateReport,
  type ReportCapabilities,
  type ReportChart,
  type ReportConfig,
  type ReportExportFormat,
  type ReportPayload,
  type ReportSection,
  type ReportTable,
  type ReportTemplate,
  type SavedReport,
} from '@/lib/reports'
import { cn } from '@/lib/utils'

const DEFAULT_TEMPLATE: ReportTemplate = 'executive_summary'

function templateLabel(template: ReportTemplate): string {
  return template
    .split('_')
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ')
}

function rowValue(row: Record<string, string | number>, chart: ReportChart): number {
  const series = chart.chart.series?.[0] ?? 'Value'
  const raw = row[series] ?? row.Value ?? 0
  const number = typeof raw === 'number' ? raw : Number(raw)
  return Number.isFinite(number) ? number : 0
}

function ChartBlock({ item, currency }: { item: ReportChart; currency: string | null }) {
  const rows = (item.chart.rows ?? []).slice(0, 12)
  const max = Math.max(...rows.map((row) => Math.abs(rowValue(row, item))), 1)
  return (
    <div className="rounded-lg border border-border/70 p-3.5">
      <p className="mb-2 text-[12px] font-semibold text-slate-900">{item.title}</p>
      {rows.length === 0 ? (
        <p className="text-[11.5px] text-muted-foreground">No rows in this selection.</p>
      ) : (
        <div className="space-y-1.5">
          {rows.map((row, index) => {
            const value = rowValue(row, item)
            return (
              <div key={`${String(row.label)}-${index}`} className="flex items-center gap-2">
                <span className="w-24 shrink-0 truncate text-[11px] text-slate-600">
                  {String(row.label)}
                </span>
                <span className="h-2 flex-1 overflow-hidden rounded-full bg-secondary">
                  <span
                    className="block h-full rounded-full bg-primary"
                    style={{ width: `${Math.max(2, (Math.abs(value) / max) * 100)}%` }}
                  />
                </span>
                <span className="w-24 shrink-0 text-right text-[11px] font-semibold tabular-nums text-slate-800">
                  {formatMetricValue(value, item.chart.format, currency, true)}
                </span>
              </div>
            )
          })}
        </div>
      )}
      {item.chart.truncated && (
        <p className="mt-2 text-[10.5px] text-muted-foreground">
          Showing the leading rows for this section.
        </p>
      )}
    </div>
  )
}

function TableBlock({ table }: { table: ReportTable }) {
  const rows = (table.rows ?? []).slice(0, 6)
  return (
    <div className="overflow-x-auto rounded-lg border border-border/70">
      <table className="w-full min-w-[420px] text-left text-[11px]">
        <thead className="bg-secondary/60 text-[10px] uppercase tracking-wide text-muted-foreground">
          <tr>
            {table.columns.map((column) => (
              <th key={column} className="px-2.5 py-1.5 font-semibold">
                {column}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => (
            <tr key={index} className="border-t border-border/60">
              {row.map((cell, cellIndex) => (
                <td key={cellIndex} className="px-2.5 py-1.5 text-slate-700">
                  {cell === null || cell === '' ? '—' : String(cell)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {table.truncated && (
        <p className="border-t border-border/60 px-2.5 py-1.5 text-[10.5px] text-muted-foreground">
          Showing {formatNumber(table.shown ?? rows.length)} of {formatNumber(table.total ?? 0)} rows.
        </p>
      )}
    </div>
  )
}

function KpiGrid({ payload }: { payload: ReportPayload }) {
  return (
    <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
      {payload.kpis.map((kpi) => (
        <div key={kpi.id} className="rounded-lg border border-border/70 px-3 py-2.5">
          <p className="text-[10.5px] font-semibold uppercase tracking-wide text-muted-foreground">
            {kpi.label}
          </p>
          <p className="mt-0.5 text-[17px] font-semibold tabular-nums text-slate-900">
            {formatMetricValue(kpi.value, kpi.format, payload.report.currency, true)}
          </p>
          <p className="mt-0.5 text-[10.5px] leading-snug text-muted-foreground">
            {kpi.definition}
          </p>
        </div>
      ))}
    </div>
  )
}

function SectionTitle({ children }: { children: React.ReactNode }) {
  return (
    <h3 className="text-[12px] font-semibold uppercase tracking-wide text-primary">{children}</h3>
  )
}

function ReportPreview({ payload }: { payload: ReportPayload }) {
  const sections = new Set(payload.sections.map((section) => section.id))
  const currency = payload.report.currency
  const chartsBySection = new Map<string, ReportChart[]>()
  for (const chart of payload.charts) {
    const list = chartsBySection.get(chart.section) ?? []
    list.push(chart)
    chartsBySection.set(chart.section, list)
  }

  return (
    <Card>
      <CardHeader className="border-b border-border/70">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <CardTitle className="text-[16px]">{payload.report.title}</CardTitle>
            <p className="mt-1 text-[11.5px] text-muted-foreground">
              {payload.report.dataset.filename} · {payload.report.version_label} ·{' '}
              {payload.report.template_label}
            </p>
            <p className="mt-0.5 text-[11px] text-muted-foreground">
              {formatNumber(payload.dataset_overview.filtered_rows)} of{' '}
              {formatNumber(payload.dataset_overview.total_rows)} rows in scope · generated{' '}
              {formatAnalysisTime(payload.report.generated_at)}
            </p>
          </div>
          <Badge variant="outline">{payload.report.calculation_mode === 'live' ? 'Live data' : 'Snapshot'}</Badge>
        </div>
        {payload.report.filter_summary.length > 0 && (
          <p className="mt-2 flex flex-wrap items-center gap-1 text-[11px] text-slate-600">
            <BarChart3 className="size-3 text-primary" />
            {payload.report.filter_summary.join(' · ')}
          </p>
        )}
      </CardHeader>

      <CardContent className="space-y-5 pt-4">
        {payload.warnings.length > 0 && (
          <div className="rounded-lg border border-amber-200 bg-amber-50/60 px-3 py-2 text-[11px] text-amber-900">
            {payload.warnings.map((warning) => (
              <p key={warning} className="flex items-start gap-1.5">
                <AlertTriangle className="mt-0.5 size-3 shrink-0" />
                {warning}
              </p>
            ))}
          </div>
        )}

        {sections.has('executive_summary') && payload.executive_summary.highlights.length > 0 && (
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {payload.executive_summary.highlights.map((highlight) => (
              <div
                key={highlight.label}
                className="rounded-lg border border-primary/20 bg-primary-soft/30 px-3 py-2"
              >
                <p className="text-[10.5px] font-semibold uppercase tracking-wide text-primary">
                  {highlight.label}
                </p>
                <p className="text-[15px] font-semibold tabular-nums text-slate-900">
                  {formatMetricValue(highlight.value, highlight.format, currency, true)}
                </p>
              </div>
            ))}
          </div>
        )}

        {sections.has('executive_summary') && payload.executive_summary.paragraphs.length > 0 && (
          <div className="space-y-2">
            <SectionTitle>Executive summary</SectionTitle>
            {payload.executive_summary.paragraphs.map((paragraph, index) => (
              <p key={index} className="text-[12px] leading-relaxed text-slate-700">
                {paragraph}
              </p>
            ))}
          </div>
        )}

        {sections.has('dataset_overview') && (
          <div className="space-y-2">
            <SectionTitle>Dataset overview</SectionTitle>
            <dl className="grid gap-x-4 gap-y-1 text-[11.5px] sm:grid-cols-2">
              <div className="flex justify-between gap-2 border-b border-border/50 py-1">
                <dt className="text-muted-foreground">Rows in scope</dt>
                <dd className="font-medium text-slate-800">
                  {formatNumber(payload.dataset_overview.filtered_rows)}
                </dd>
              </div>
              <div className="flex justify-between gap-2 border-b border-border/50 py-1">
                <dt className="text-muted-foreground">Columns</dt>
                <dd className="font-medium text-slate-800">{payload.dataset_overview.columns}</dd>
              </div>
              <div className="flex justify-between gap-2 border-b border-border/50 py-1">
                <dt className="text-muted-foreground">Date range</dt>
                <dd className="font-medium text-slate-800">
                  {payload.dataset_overview.date_range
                    ? `${payload.dataset_overview.date_range.min} → ${payload.dataset_overview.date_range.max}`
                    : 'No mapped date column'}
                </dd>
              </div>
              <div className="flex justify-between gap-2 border-b border-border/50 py-1">
                <dt className="text-muted-foreground">Mapped roles</dt>
                <dd className="max-w-[60%] truncate font-medium text-slate-800">
                  {Object.entries(payload.dataset_overview.mapped_roles)
                    .map(([role, column]) => `${role}: ${column}`)
                    .join(', ') || 'None confirmed'}
                </dd>
              </div>
            </dl>
          </div>
        )}

        {sections.has('kpi_cards') && payload.kpis.length > 0 && (
          <div className="space-y-2">
            <SectionTitle>KPI summary</SectionTitle>
            <KpiGrid payload={payload} />
          </div>
        )}

        {sections.has('revenue_analysis') && payload.revenue_analysis && (
          <div className="space-y-2">
            <SectionTitle>Revenue analysis</SectionTitle>
            <dl className="grid gap-x-4 gap-y-1 text-[11.5px] sm:grid-cols-2">
              <div className="flex justify-between gap-2 border-b border-border/50 py-1">
                <dt className="text-muted-foreground">Total revenue</dt>
                <dd className="font-medium text-slate-800">
                  {formatMetricValue(payload.revenue_analysis.total, 'currency', currency)}
                </dd>
              </div>
              <div className="flex justify-between gap-2 border-b border-border/50 py-1">
                <dt className="text-muted-foreground">
                  Growth {payload.revenue_analysis.comparison ?? ''}
                </dt>
                <dd className="font-medium text-slate-800">
                  {formatMetricValue(payload.revenue_analysis.growth, 'percent', currency)}
                </dd>
              </div>
              <div className="flex justify-between gap-2 border-b border-border/50 py-1">
                <dt className="text-muted-foreground">Orders</dt>
                <dd className="font-medium text-slate-800">
                  {payload.revenue_analysis.orders === null
                    ? 'Not available'
                    : formatNumber(payload.revenue_analysis.orders)}
                </dd>
              </div>
              <div className="flex justify-between gap-2 border-b border-border/50 py-1">
                <dt className="text-muted-foreground">Average order value</dt>
                <dd className="font-medium text-slate-800">
                  {formatMetricValue(
                    payload.revenue_analysis.average_order_value,
                    'currency',
                    currency,
                  )}
                </dd>
              </div>
            </dl>
          </div>
        )}

        {(['time_trends', 'revenue_analysis', 'product_performance', 'category_performance', 'geographic_performance'] as const).map(
          (section) => {
            if (!sections.has(section)) return null
            const items = chartsBySection.get(section) ?? []
            if (!items.length) return null
            return (
              <div key={section} className="space-y-2">
                <SectionTitle>
                  {section === 'revenue_analysis'
                    ? 'Revenue trend'
                    : section.replace(/_/g, ' ')}
                </SectionTitle>
                <div className="grid gap-2.5 lg:grid-cols-2">
                  {items.map((item) => (
                    <ChartBlock key={item.id} item={item} currency={currency} />
                  ))}
                </div>
              </div>
            )
          },
        )}

        {sections.has('data_quality') && payload.data_quality && (
          <div className="space-y-2">
            <SectionTitle>Data quality</SectionTitle>
            <p className="text-[11.5px] text-slate-700">
              Quality score <strong>{payload.data_quality.quality_score}/100</strong> (
              {payload.data_quality.quality_label}), {formatNumber(payload.data_quality.missing_cells)}{' '}
              missing cells ({payload.data_quality.missing_pct}%),{' '}
              {formatNumber(payload.data_quality.duplicate_rows)} duplicate rows (
              {payload.data_quality.duplicate_pct}%).
            </p>
            {payload.data_quality.issues.length > 0 && (
              <ul className="list-disc space-y-0.5 pl-4 text-[11px] text-slate-600">
                {payload.data_quality.issues.map((issue) => (
                  <li key={issue}>{issue}</li>
                ))}
              </ul>
            )}
            {(payload.data_quality.business_anomalies ?? []).length > 0 && (
              <div className="space-y-1">
                <p className="text-[11px] font-semibold text-amber-700">
                  Potential business anomalies ({payload.data_quality.business_anomaly_count ?? 0})
                </p>
                <ul className="list-disc space-y-0.5 pl-4 text-[11px] text-slate-600">
                  {(payload.data_quality.business_anomalies ?? []).map((issue) => (
                    <li key={issue}>{issue}</li>
                  ))}
                </ul>
              </div>
            )}
            {payload.data_quality.problem_columns.length > 0 && (
              <TableBlock
                table={{
                  columns: ['Column', 'Kind', 'Missing', 'Missing %'],
                  rows: payload.data_quality.problem_columns.map((column) => [
                    column.name,
                    column.kind,
                    column.missing_count,
                    `${column.missing_pct}%`,
                  ]),
                }}
              />
            )}
          </div>
        )}

        {sections.has('insights') && payload.insights.length > 0 && (
          <div className="space-y-2">
            <SectionTitle>Automatic insights</SectionTitle>
            <div className="space-y-2">
              {payload.insights.map((insight) => (
                <div key={insight.id} className="rounded-lg border border-border/70 px-3 py-2">
                  <p className="text-[12px] font-semibold text-slate-900">{insight.title}</p>
                  <p className="mt-0.5 text-[11.5px] leading-relaxed text-slate-600">
                    {insight.detail}
                  </p>
                  {insight.evidence.length > 0 && (
                    <ul className="mt-1 list-disc space-y-0.5 pl-4 text-[10.5px] text-muted-foreground">
                      {insight.evidence.map((line) => (
                        <li key={line}>{line}</li>
                      ))}
                    </ul>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {sections.has('recommendations') && payload.recommendations.length > 0 && (
          <div className="space-y-2">
            <SectionTitle>Business recommendations</SectionTitle>
            <div className="space-y-2">
              {payload.recommendations.map((recommendation) => (
                <div
                  key={recommendation.id}
                  className="rounded-lg border border-border/70 px-3 py-2"
                >
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Badge
                      variant={
                        recommendation.priority === 'high'
                          ? 'destructive'
                          : recommendation.priority === 'medium'
                            ? 'warning'
                            : 'secondary'
                      }
                    >
                      {recommendation.priority}
                    </Badge>
                    <p className="text-[12px] font-semibold text-slate-900">
                      {recommendation.title}
                    </p>
                  </div>
                  <p className="mt-1 text-[11.5px] leading-relaxed text-slate-600">
                    {recommendation.summary}
                  </p>
                  <p className="mt-1 text-[11.5px] text-slate-700">
                    <strong>Action:</strong> {recommendation.action}
                  </p>
                </div>
              ))}
            </div>
          </div>
        )}

        {sections.has('forecast') && payload.forecast && (
          <div className="space-y-2">
            <SectionTitle>Forecast</SectionTitle>
            {payload.forecast.status === 'ok' ? (
              <>
                <p className="text-[11.5px] text-slate-700">
                  {payload.forecast.frequency_label} forecast of {payload.forecast.target_label} for{' '}
                  {payload.forecast.horizon} periods
                  {payload.forecast.model?.label ? ` using ${payload.forecast.model.label}` : ''}. MAE{' '}
                  {payload.forecast.validation?.mae ?? '—'}, RMSE{' '}
                  {payload.forecast.validation?.rmse ?? '—'}, MAPE{' '}
                  {payload.forecast.validation?.mape ?? '—'}.
                </p>
                <TableBlock
                  table={{
                    columns: ['Period', 'Value', 'Kind'],
                    rows: [
                      ...(payload.forecast.forecast ?? []).map((point) => [
                        point.label,
                        point.value,
                        'Forecast',
                      ]),
                      ...(payload.forecast.history ?? []).slice(-6).map((point) => [
                        point.label,
                        point.value,
                        'History',
                      ]),
                    ],
                  }}
                />
              </>
            ) : (
              <p className="text-[11.5px] text-slate-600">
                {payload.forecast.message ?? 'There is not enough history for an honest forecast.'}
              </p>
            )}
          </div>
        )}

        {sections.has('data_tables') &&
          (['filtered', 'product', 'category', 'location', 'time'] as const).map((key) => {
            const table = payload.tables[key]
            if (!table) return null
            return (
              <div key={key} className="space-y-2">
                <SectionTitle>
                  {key === 'filtered' ? 'Filtered data preview' : `${key} table`}
                </SectionTitle>
                <TableBlock table={table} />
              </div>
            )
          })}

        {sections.has('methodology') && (
          <details className="rounded-lg border border-border/70 px-3 py-2">
            <summary className="cursor-pointer text-[11.5px] font-semibold text-slate-700">
              Methodology and limitations
            </summary>
            <ul className="mt-2 list-disc space-y-1 pl-4 text-[11px] text-slate-600">
              {payload.methodology.text.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
            <ul className="mt-2 list-disc space-y-1 pl-4 text-[11px] text-amber-800">
              {payload.methodology.limitations.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          </details>
        )}
      </CardContent>
    </Card>
  )
}

export function ReportsPage() {
  const {
    datasets,
    selectedId,
    version,
    catalog,
    catalogLoading,
    catalogError,
    reloadCatalog,
    mapping,
    mappingConfirmed,
    filters,
    sessionExpired,
  } = useAnalytics()
  const { notify } = useNotifications()

  const effectiveMapping: ColumnMapping | null =
    mappingConfirmed && mapping ? mapping : catalog?.suggestions ?? null

  const [capabilities, setCapabilities] = useState<ReportCapabilities | null>(null)
  const [capabilitiesLoading, setCapabilitiesLoading] = useState(false)
  const [capabilitiesError, setCapabilitiesError] = useState<string | null>(null)

  const [template, setTemplate] = useState<ReportTemplate>(DEFAULT_TEMPLATE)
  const [sections, setSections] = useState<ReportSection[]>([])
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [titleTouched, setTitleTouched] = useState(false)

  const [payload, setPayload] = useState<ReportPayload | null>(null)
  const [previewStale, setPreviewStale] = useState(false)
  const [generating, setGenerating] = useState(false)
  const [saving, setSaving] = useState(false)
  const [savedId, setSavedId] = useState<number | null>(null)
  const [savedReports, setSavedReports] = useState<SavedReport[]>([])
  const [loadingSaved, setLoadingSaved] = useState(false)
  const [busyId, setBusyId] = useState<number | null>(null)
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null)
  const [exporting, setExporting] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const loadSaved = useCallback(async () => {
    if (!selectedId) {
      setSavedReports([])
      return
    }
    setLoadingSaved(true)
    try {
      const result = await listReports(selectedId)
      setSavedReports(result.reports)
    } catch (caught) {
      notify({
        type: 'error',
        title: 'Saved reports could not be loaded',
        message: caught instanceof ApiError ? caught.message : 'Try again in a moment.',
        dedupeKey: 'reports-list-error',
      })
    } finally {
      setLoadingSaved(false)
    }
  }, [selectedId, notify])

  useEffect(() => {
    if (!selectedId) {
      setCapabilities(null)
      setCapabilitiesError(null)
      setPayload(null)
      return
    }
    let cancelled = false
    setCapabilitiesLoading(true)
    setCapabilitiesError(null)
    fetchReportCapabilities(selectedId, version)
      .then((result) => {
        if (cancelled) return
        setCapabilities(result)
        const preferred = result.templates.find((item) => item.id === DEFAULT_TEMPLATE)
        const nextSections = (preferred?.default_sections ?? []) as ReportSection[]
        setTemplate(DEFAULT_TEMPLATE)
        setSections(nextSections)
        setTitleTouched(false)
        setTitle('Executive summary')
        setDescription('')
        setPayload(null)
        setPreviewStale(false)
        setSavedId(null)
      })
      .catch((caught: unknown) => {
        if (cancelled) return
        setCapabilities(null)
        setCapabilitiesError(
          caught instanceof ApiError
            ? caught.message
            : 'The report options could not be inspected for this dataset.',
        )
      })
      .finally(() => {
        if (!cancelled) setCapabilitiesLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [selectedId, version])

  useEffect(() => {
    void loadSaved()
  }, [loadSaved])

  const availableSections = useMemo(
    () => capabilities?.sections.filter((section) => section.available) ?? [],
    [capabilities],
  )

  const config: ReportConfig | null = useMemo(() => {
    if (!effectiveMapping || !title.trim()) return null
    return {
      title: title.trim(),
      description: description.trim(),
      template,
      version,
      mapping: effectiveMapping,
      filters,
      sections,
    }
  }, [effectiveMapping, title, description, template, version, filters, sections])

  const markStale = () => setPreviewStale(true)

  const applyTemplate = (next: ReportTemplate) => {
    setTemplate(next)
    const info = capabilities?.templates.find((item) => item.id === next)
    setSections((info?.default_sections ?? []) as ReportSection[])
    if (!titleTouched && capabilities) {
      setTitle(templateLabel(next))
    }
    markStale()
  }

  const toggleSection = (section: ReportSection) => {
    setSections((current) =>
      current.includes(section)
        ? current.filter((item) => item !== section)
        : [...current, section],
    )
    markStale()
  }

  const handleGenerate = async () => {
    if (!selectedId || !config) return
    setGenerating(true)
    setError(null)
    try {
      const result = await previewReport(selectedId, config)
      setPayload(result)
      setPreviewStale(false)
    } catch (caught) {
      setError(
        caught instanceof ApiError
          ? caught.message
          : 'The report could not be calculated. Your data is unchanged — try again.',
      )
    } finally {
      setGenerating(false)
    }
  }

  const handleSave = async () => {
    if (!selectedId || !config) return
    setSaving(true)
    setError(null)
    try {
      if (savedId) {
        await updateReport(savedId, { name: config.title, config })
        notify({ type: 'success', title: 'Report updated', message: `“${config.title}” was saved.` })
      } else {
        const saved = await saveReport(selectedId, config)
        setSavedId(saved.id)
        notify({ type: 'success', title: 'Report saved', message: `“${saved.name}” is in your library.` })
      }
      await loadSaved()
    } catch (caught) {
      setError(
        caught instanceof ApiError ? caught.message : 'The report could not be saved. Try again.',
      )
    } finally {
      setSaving(false)
    }
  }

  const handleOpen = async (report: SavedReport) => {
    setBusyId(report.id)
    setError(null)
    try {
      const full = await getReport(report.id)
      if (full.config) {
        setTemplate(full.config.template)
        setSections(full.config.sections)
        setTitle(full.config.title)
        setDescription(full.config.description ?? '')
        setTitleTouched(true)
      }
      setSavedId(report.id)
      const result = await regenerateReport(report.id)
      setPayload(result)
      setPreviewStale(false)
    } catch (caught) {
      setError(
        caught instanceof ApiError ? caught.message : 'The saved report could not be opened.',
      )
    } finally {
      setBusyId(null)
    }
  }

  const handleNew = () => {
    setSavedId(null)
    setPayload(null)
    setPreviewStale(false)
    setError(null)
  }

  const handleDuplicate = async (report: SavedReport) => {
    setBusyId(report.id)
    try {
      await duplicateReport(report.id)
      await loadSaved()
      notify({ type: 'success', title: 'Report duplicated', message: `“${report.name}” was copied.` })
    } catch (caught) {
      notify({
        type: 'error',
        title: 'Report could not be duplicated',
        message: caught instanceof ApiError ? caught.message : 'Try again.',
        dedupeKey: 'report-duplicate-error',
      })
    } finally {
      setBusyId(null)
      setConfirmDeleteId(null)
    }
  }

  const handleDelete = async (report: SavedReport) => {
    setBusyId(report.id)
    try {
      await deleteReport(report.id)
      if (savedId === report.id) handleNew()
      await loadSaved()
      notify({ type: 'success', title: 'Report deleted', message: `“${report.name}” was removed.` })
    } catch (caught) {
      notify({
        type: 'error',
        title: 'Report could not be deleted',
        message: caught instanceof ApiError ? caught.message : 'Try again.',
        dedupeKey: 'report-delete-error',
      })
    } finally {
      setBusyId(null)
      setConfirmDeleteId(null)
    }
  }

  const handleExport = async (format: ReportExportFormat) => {
    if (!selectedId || !config) return
    const key = `${format}-${savedId ?? 'draft'}`
    setExporting(key)
    try {
      if (savedId) {
        await downloadSavedReport(savedId, format)
      } else {
        await downloadDraftReport(selectedId, format, config)
      }
      notify({
        type: 'success',
        title: 'Export ready',
        message: `Your ${format.toUpperCase()} download has started.`,
      })
    } catch (caught) {
      notify({
        type: 'error',
        title: 'Export failed',
        message: caught instanceof ApiError ? caught.message : 'The file could not be created.',
        dedupeKey: 'report-export-error',
      })
    } finally {
      setExporting(null)
    }
  }

  const handleDataDownload = async (format: 'csv' | 'xlsx') => {
    if (!selectedId) return
    setExporting(`data-${format}`)
    try {
      await downloadDataRows(selectedId, format, version, filters)
    } catch (caught) {
      notify({
        type: 'error',
        title: 'Download failed',
        message: caught instanceof ApiError ? caught.message : 'The file could not be created.',
        dedupeKey: 'data-export-error',
      })
    } finally {
      setExporting(null)
    }
  }

  if (!datasets.length || !selectedId) {
    return (
      <div className="page-container space-y-5">
        <PageHeader
          title="Reports"
          description="Turn the selected dataset into a saved, printable report with live calculations, evidence and exports."
        />
        <Card>
          <CardContent className="flex flex-col items-center px-6 py-12 text-center">
            <span className="grid size-12 place-items-center rounded-2xl bg-primary-soft text-primary">
              {sessionExpired ? <AlertTriangle className="size-6" /> : <FileBarChart className="size-6" />}
            </span>
            <h3 className="mt-3 text-[15px] font-semibold text-slate-900">
              {sessionExpired ? 'This dataset is no longer available' : 'No dataset selected yet'}
            </h3>
            <p className="mt-1 max-w-md text-[12px] text-muted-foreground">
              {sessionExpired
                ? 'It was removed from the local library. Choose another dataset or upload the file again.'
                : 'Upload a CSV or Excel file, confirm its column roles, then build a report from real numbers.'}
            </p>
            <div className="mt-4 flex flex-wrap justify-center gap-2">
              <Button asChild size="sm">
                <Link to="/upload">
                  <UploadCloud className="size-4" /> Upload data
                </Link>
              </Button>
              <Button asChild size="sm" variant="outline">
                <Link to="/datasets">
                  <Database className="size-4" /> Browse datasets
                </Link>
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>
    )
  }

  return (
    <div className="page-container space-y-5">
      <PageHeader
        title="Reports"
        description="Compose a report from the selected dataset version and filters. Every number is recalculated when you generate or reopen it, and each export is a real document — not a screenshot."
        actions={
          <DatasetSelector
            analyzedAt={payload?.report.generated_at ?? null}
            analyzing={generating}
            failed={Boolean(error)}
          />
        }
      />

      {sessionExpired && (
        <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50/70 px-3.5 py-2.5 text-[11.5px] text-amber-900">
          <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
          A previous dataset was removed from the local library. Reports use the dataset selected
          above.
        </div>
      )}

      {catalogLoading && !catalog && (
        <div className="grid gap-4 lg:grid-cols-[380px_1fr]">
          <Skeleton className="h-80 rounded-xl" />
          <Skeleton className="h-80 rounded-xl" />
        </div>
      )}

      {catalogError && !catalog && (
        <Card className="border-red-200 bg-red-50/50">
          <CardContent className="flex flex-col items-start gap-2 p-5">
            <p className="flex items-center gap-2 text-[13px] font-semibold text-slate-900">
              <AlertTriangle className="size-4 text-red-600" /> Could not inspect this dataset
            </p>
            <p className="text-[12px] text-slate-600">{catalogError}</p>
            <Button type="button" size="sm" onClick={reloadCatalog}>
              Try again
            </Button>
          </CardContent>
        </Card>
      )}

      {capabilitiesError && (
        <Card className="border-red-200 bg-red-50/50">
          <CardContent className="flex flex-col items-start gap-2 p-5">
            <p className="flex items-center gap-2 text-[13px] font-semibold text-slate-900">
              <AlertTriangle className="size-4 text-red-600" /> Report options could not be loaded
            </p>
            <p className="text-[12px] text-slate-600">{capabilitiesError}</p>
            <Button type="button" size="sm" onClick={() => setCapabilitiesError(null)}>
              Dismiss
            </Button>
          </CardContent>
        </Card>
      )}

      {capabilities && !effectiveMapping && (
        <Card className="border-amber-200 bg-amber-50/50">
          <CardContent className="flex items-start gap-2 p-5 text-[12.5px] text-amber-900">
            <AlertTriangle className="mt-0.5 size-4 shrink-0" />
            Column roles could not be prepared for this dataset, so a report cannot be calculated
            accurately yet. Review the columns on the Analytics page, then return here.
          </CardContent>
        </Card>
      )}

      {capabilities && effectiveMapping && (
        <div className="grid gap-4 lg:grid-cols-[380px_minmax(0,1fr)]">
          <div className="space-y-4">
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="flex items-center gap-2 text-[14px]">
                  <FileBarChart className="size-4 text-primary" /> Report setup
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                {!mappingConfirmed && (
                  <div className="flex flex-wrap items-center gap-2 rounded-lg border border-border bg-secondary/30 px-2.5 py-2 text-[11px] text-slate-700">
                    <Sparkles className="size-3.5 text-primary" />
                    Using suggested column roles.
                    <Link
                      to="/analytics"
                      className="inline-flex items-center gap-1 font-semibold text-primary hover:underline"
                    >
                      Review mappings <ArrowUpRight className="size-3" />
                    </Link>
                  </div>
                )}

                <label className="block">
                  <span className="text-[11px] font-semibold text-slate-700">Report name</span>
                  <input
                    value={title}
                    onChange={(event) => {
                      setTitle(event.target.value)
                      setTitleTouched(true)
                      markStale()
                    }}
                    maxLength={120}
                    className="mt-1 h-9 w-full rounded-lg border border-input bg-card px-2.5 text-[12.5px] text-slate-800"
                  />
                </label>

                <label className="block">
                  <span className="text-[11px] font-semibold text-slate-700">
                    Description <span className="font-normal text-muted-foreground">(optional)</span>
                  </span>
                  <textarea
                    value={description}
                    onChange={(event) => {
                      setDescription(event.target.value)
                      markStale()
                    }}
                    maxLength={500}
                    rows={2}
                    className="mt-1 w-full rounded-lg border border-input bg-card px-2.5 py-2 text-[12px] text-slate-800"
                  />
                </label>

                <label className="block">
                  <span className="text-[11px] font-semibold text-slate-700">Template</span>
                  <select
                    value={template}
                    onChange={(event) => applyTemplate(event.target.value as ReportTemplate)}
                    className="mt-1 h-9 w-full rounded-lg border border-input bg-card px-2 text-[12.5px] text-slate-800"
                  >
                    {capabilities.templates.map((item) => (
                      <option key={item.id} value={item.id} disabled={!item.supported}>
                        {item.label}
                        {item.supported ? '' : ' — needs more columns'}
                      </option>
                    ))}
                  </select>
                  <span className="mt-1 block text-[10.5px] text-muted-foreground">
                    {capabilities.templates.find((item) => item.id === template)?.reason}
                  </span>
                </label>

                <div>
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-semibold text-slate-700">Sections</span>
                    <span className="text-[10.5px] text-muted-foreground">
                      {sections.length} of {availableSections.length} selected
                    </span>
                  </div>
                  <div className="mt-1.5 max-h-64 space-y-1 overflow-y-auto pr-1">
                    {capabilities.sections.map((section) => {
                      const checked = sections.includes(section.id)
                      return (
                        <label
                          key={section.id}
                          className={cn(
                            'flex items-start gap-2 rounded-lg border px-2 py-1.5 text-[11.5px]',
                            checked
                              ? 'border-primary/30 bg-primary-soft/40'
                              : 'border-border/70 bg-card',
                            !section.available && 'opacity-60',
                          )}
                          title={section.reason ?? undefined}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            disabled={!section.available}
                            onChange={() => toggleSection(section.id)}
                            className="mt-0.5 size-3.5 accent-[color:var(--primary)]"
                          />
                          <span className="min-w-0">
                            <span className="block font-medium text-slate-800">{section.label}</span>
                            {!section.available && section.reason && (
                              <span className="block text-[10px] text-muted-foreground">
                                {section.reason}
                              </span>
                            )}
                          </span>
                        </label>
                      )
                    })}
                  </div>
                </div>

                <div className="flex flex-wrap gap-2 pt-1">
                  <Button
                    type="button"
                    size="sm"
                    onClick={handleGenerate}
                    disabled={generating || !config || sections.length === 0}
                  >
                    {generating ? (
                      <Loader2 className="size-3.5 animate-spin" />
                    ) : (
                      <RefreshCw className="size-3.5" />
                    )}
                    {payload ? 'Regenerate' : 'Generate preview'}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={handleSave}
                    disabled={saving || !config}
                  >
                    {saving ? (
                      <Loader2 className="size-3.5 animate-spin" />
                    ) : savedId ? (
                      <Save className="size-3.5" />
                    ) : (
                      <Plus className="size-3.5" />
                    )}
                    {savedId ? 'Update saved' : 'Save report'}
                  </Button>
                  {savedId && (
                    <Button type="button" size="sm" variant="ghost" onClick={handleNew}>
                      New report
                    </Button>
                  )}
                </div>

                {previewStale && payload && (
                  <p className="flex items-center gap-1.5 text-[10.5px] text-amber-700">
                    <AlertTriangle className="size-3" /> Settings changed — regenerate to refresh
                    the preview.
                  </p>
                )}

                {error && (
                  <p className="rounded-lg border border-red-200 bg-red-50/60 px-2.5 py-2 text-[11px] text-red-800">
                    {error}
                  </p>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="flex items-center gap-2 text-[14px]">
                  <Download className="size-4 text-primary" /> Export
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-2">
                <div className="flex flex-wrap gap-2">
                  {(
                    [
                      { format: 'pdf' as const, label: 'PDF', icon: FileText },
                      { format: 'xlsx' as const, label: 'Excel', icon: FileSpreadsheet },
                      { format: 'csv' as const, label: 'CSV summary', icon: FileBarChart },
                    ] as const
                  ).map((item) => {
                    const Icon = item.icon
                    const key = `${item.format}-${savedId ?? 'draft'}`
                    return (
                      <Button
                        key={item.format}
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => handleExport(item.format)}
                        disabled={!config || exporting === key}
                      >
                        {exporting === key ? (
                          <Loader2 className="size-3.5 animate-spin" />
                        ) : (
                          <Icon className="size-3.5" />
                        )}
                        {item.label}
                      </Button>
                    )
                  })}
                </div>
                <p className="text-[10.5px] leading-snug text-muted-foreground">
                  {savedId
                    ? 'Exports the saved report with fresh calculations.'
                    : 'Exports the current draft. Save it to keep the configuration.'}
                </p>
                <div className="border-t border-border/60 pt-2">
                  <p className="text-[11px] font-semibold text-slate-700">
                    Download the underlying rows
                  </p>
                  <p className="text-[10.5px] text-muted-foreground">
                    {version === 'original' ? 'Original upload' : 'Cleaned data'}
                    {filters.date || filters.categories.length || filters.numeric.length
                      ? ' · filtered by the active analytics filters'
                      : ''}
                  </p>
                  <div className="mt-1.5 flex gap-2">
                    {(['csv', 'xlsx'] as const).map((format) => (
                      <Button
                        key={format}
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() => handleDataDownload(format)}
                        disabled={exporting === `data-${format}`}
                      >
                        {exporting === `data-${format}` ? (
                          <Loader2 className="size-3.5 animate-spin" />
                        ) : (
                          <Download className="size-3.5" />
                        )}
                        {format.toUpperCase()}
                      </Button>
                    ))}
                  </div>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="flex items-center gap-2 text-[14px]">
                  <FileBarChart className="size-4 text-primary" /> Saved reports
                  {loadingSaved && <Loader2 className="size-3 animate-spin text-muted-foreground" />}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-2">
                {savedReports.length === 0 && !loadingSaved && (
                  <p className="text-[11.5px] text-muted-foreground">
                    No saved reports for this dataset yet. Generate a preview, then save it.
                  </p>
                )}
                {savedReports.map((report) => (
                  <div
                    key={report.id}
                    className={cn(
                      'rounded-lg border px-2.5 py-2',
                      savedId === report.id
                        ? 'border-primary/40 bg-primary-soft/40'
                        : 'border-border/70',
                    )}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate text-[12px] font-semibold text-slate-900">
                          {report.name}
                        </p>
                        <p className="text-[10.5px] text-muted-foreground">
                          {report.version === 'original' ? 'Original' : 'Cleaned'} ·{' '}
                          {report.sections.length} sections · updated{' '}
                          {formatAnalysisTime(report.updated_at)}
                        </p>
                      </div>
                      {!report.dataset_available && <Badge variant="warning">Dataset missing</Badge>}
                    </div>
                    <div className="mt-1.5 flex flex-wrap gap-1">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-7 px-2 text-[10.5px]"
                        onClick={() => handleOpen(report)}
                        disabled={busyId === report.id || !report.dataset_available}
                      >
                        {busyId === report.id ? (
                          <Loader2 className="size-3 animate-spin" />
                        ) : (
                          <ArrowUpRight className="size-3" />
                        )}
                        Open
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        className="h-7 px-2 text-[10.5px]"
                        onClick={() => handleDuplicate(report)}
                        disabled={busyId === report.id}
                      >
                        <Copy className="size-3" /> Duplicate
                      </Button>
                      {confirmDeleteId === report.id ? (
                        <>
                          <Button
                            type="button"
                            size="sm"
                            variant="destructive"
                            className="h-7 px-2 text-[10.5px]"
                            onClick={() => handleDelete(report)}
                            disabled={busyId === report.id}
                          >
                            <Trash2 className="size-3" /> Confirm delete
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            className="h-7 px-2 text-[10.5px]"
                            onClick={() => setConfirmDeleteId(null)}
                          >
                            Cancel
                          </Button>
                        </>
                      ) : (
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          className="h-7 px-2 text-[10.5px] text-red-600"
                          onClick={() => setConfirmDeleteId(report.id)}
                          disabled={busyId === report.id}
                        >
                          <Trash2 className="size-3" /> Delete
                        </Button>
                      )}
                    </div>
                  </div>
                ))}
              </CardContent>
            </Card>
          </div>

          <div className="min-w-0 space-y-4">
            {!payload && !generating && (
              <Card>
                <CardContent className="flex flex-col items-center px-6 py-14 text-center">
                  <span className="grid size-12 place-items-center rounded-2xl bg-primary-soft text-primary">
                    <FileBarChart className="size-6" />
                  </span>
                  <h3 className="mt-3 text-[15px] font-semibold text-slate-900">
                    Your report preview appears here
                  </h3>
                  <p className="mt-1 max-w-md text-[12px] text-muted-foreground">
                    Choose a template and sections, then press <strong>Generate preview</strong>.
                    Every value is calculated from {capabilities.dataset.filename} — nothing is
                    copied from a template.
                  </p>
                </CardContent>
              </Card>
            )}

            {generating && !payload && (
              <div className="space-y-3">
                <Skeleton className="h-24 rounded-xl" />
                <Skeleton className="h-40 rounded-xl" />
                <Skeleton className="h-56 rounded-xl" />
              </div>
            )}

            {payload && (
              <>
                {generating && (
                  <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                    <Loader2 className="size-3 animate-spin" /> Recalculating…
                  </p>
                )}
                <ReportPreview payload={payload} />
              </>
            )}
          </div>
        </div>
      )}

      {capabilities && capabilitiesLoading && (
        <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
          <Loader2 className="size-3 animate-spin" /> Checking what this dataset can support…
        </p>
      )}
    </div>
  )
}
