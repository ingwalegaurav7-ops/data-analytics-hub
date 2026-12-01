import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  AlertTriangle,
  BarChart3,
  Download,
  FileDown,
  FileSpreadsheet,
  FileText,
  History,
  Loader2,
  RotateCcw,
  Sparkles,
  Undo2,
  UploadCloud,
  Wand2,
} from 'lucide-react'

import { PageHeader } from '@/components/common/page-header'
import { DataPreviewTable } from '@/components/datasets/data-preview-table'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Progress } from '@/components/ui/progress'
import { Skeleton } from '@/components/ui/skeleton'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { useNotifications } from '@/context/notification-context'
import {
  ApiError,
  applyCleaning,
  downloadDataset,
  fetchHistory,
  fetchPreview,
  fetchProfile,
  previewCleaning,
  resetDataset,
  undoCleaning,
  type CleanRequest,
  type CleaningResponse,
  type ColumnProfile,
  type DatasetMeta,
  type DatasetProfile,
  type ExportFormat,
  type HistoryEntry,
  type PreviewPage,
} from '@/lib/api'
import { forgetDataset, readDatasetSession, rememberDataset } from '@/lib/dataset-session'
import { formatNumber } from '@/lib/format'
import { cn } from '@/lib/utils'

const DEFAULT_OPTIONS: CleanRequest = {
  trim_whitespace: true,
  standardize_text: false,
  normalize_categories: false,
  standardize_dates: true,
  convert_types: true,
  remove_duplicates: false,
  numeric_missing: { strategy: 'none', columns: [] },
  text_missing: { strategy: 'none', columns: [], custom_value: '' },
  outliers: { strategy: 'none', columns: [] },
  rename_columns: [],
  drop_columns: [],
}

function errorMessage(error: unknown): string {
  if (error instanceof ApiError) return error.message
  return 'Something went wrong. Your original data is unchanged.'
}

function toggle(list: string[], name: string): string[] {
  return list.includes(name) ? list.filter((item) => item !== name) : [...list, name]
}

interface CheckOptionProps {
  checked: boolean
  onChange: (checked: boolean) => void
  label: string
  description: string
}

function CheckOption({ checked, onChange, label, description }: CheckOptionProps) {
  return (
    <label
      className={cn(
        'flex cursor-pointer items-start gap-2.5 rounded-lg border p-3 transition-colors',
        checked ? 'border-primary/35 bg-primary-soft/40' : 'border-border bg-card hover:bg-secondary/40',
      )}
    >
      <input
        type="checkbox"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
        className="mt-0.5 size-4 accent-primary"
      />
      <span className="min-w-0">
        <span className="block text-[12.5px] font-semibold text-slate-900">{label}</span>
        <span className="mt-0.5 block text-[11.5px] leading-relaxed text-muted-foreground">
          {description}
        </span>
      </span>
    </label>
  )
}

interface ColumnPickerProps {
  columns: ColumnProfile[]
  selected: string[]
  onToggle: (name: string) => void
  emptyMessage: string
}

function ColumnPicker({ columns, selected, onToggle, emptyMessage }: ColumnPickerProps) {
  if (!columns.length) {
    return <p className="mt-2 text-[11.5px] text-muted-foreground">{emptyMessage}</p>
  }

  return (
    <div className="mt-2 flex flex-wrap gap-1.5">
      {columns.map((column) => {
        const active = selected.includes(column.name)
        return (
          <label
            key={column.name}
            className={cn(
              'inline-flex cursor-pointer items-center gap-1.5 rounded-md border px-2 py-1 text-[11.5px] transition-colors',
              active
                ? 'border-primary/40 bg-primary-soft/70 font-semibold text-primary'
                : 'border-border bg-card text-slate-600 hover:bg-secondary/60',
            )}
          >
            <input
              type="checkbox"
              checked={active}
              onChange={() => onToggle(column.name)}
              className="size-3.5 accent-primary"
            />
            {column.name}
            {column.missing_count > 0 && (
              <span className="text-[10px] font-normal text-amber-700">
                {column.missing_count} missing
              </span>
            )}
          </label>
        )
      })}
    </div>
  )
}

function SummaryStat({
  label,
  before,
  after,
  goodWhenLower = true,
}: {
  label: string
  before: number
  after: number
  goodWhenLower?: boolean
}) {
  const improved = goodWhenLower ? after < before : after > before
  const changed = after !== before
  return (
    <div className="rounded-lg border border-border/70 p-3">
      <p className="text-[10.5px] font-semibold uppercase tracking-wide text-muted-foreground">
        {label}
      </p>
      <p className="mt-1 text-[13px] font-semibold tabular-nums text-slate-900">
        {formatNumber(before)} <span className="text-slate-400">→</span> {formatNumber(after)}
      </p>
      {changed && (
        <p className={cn('mt-0.5 text-[10.5px]', improved ? 'text-emerald-700' : 'text-amber-700')}>
          {after > before ? '+' : ''}
          {formatNumber(after - before)}
        </p>
      )}
    </div>
  )
}

export function CleaningPage() {
  const { notify } = useNotifications()
  const [initialSession] = useState(readDatasetSession)
  const [datasetId, setDatasetId] = useState<string | null>(initialSession?.id ?? null)
  const [dataset, setDataset] = useState<DatasetMeta | null>(null)
  const [profile, setProfile] = useState<DatasetProfile | null>(null)
  const [preview, setPreview] = useState<PreviewPage | null>(null)
  const [history, setHistory] = useState<HistoryEntry[]>([])
  const [canUndo, setCanUndo] = useState(false)
  const [canReset, setCanReset] = useState(false)
  const [options, setOptions] = useState<CleanRequest>(DEFAULT_OPTIONS)
  const [previewResult, setPreviewResult] = useState<CleaningResponse | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(initialSession !== null)
  const [previewing, setPreviewing] = useState(false)
  const [applying, setApplying] = useState(false)
  const [busyAction, setBusyAction] = useState<'undo' | 'reset' | null>(null)
  const [exporting, setExporting] = useState<ExportFormat | null>(null)
  const [confirmReset, setConfirmReset] = useState(false)
  const [pageLoading, setPageLoading] = useState(false)
  const [expired, setExpired] = useState(false)

  const handleFailure = useCallback(
    (failure: unknown) => {
      if (failure instanceof ApiError && failure.status === 404) {
        forgetDataset()
        setDatasetId(null)
        setExpired(true)
        setError(failure.message)
        notify({
          type: 'warning',
          title: 'Dataset unavailable',
          message: 'This dataset is no longer in the local library. Choose a saved file on Datasets, or upload it again to continue cleaning.',
          action: { label: 'Open Datasets', href: '/datasets' },
          dedupeKey: 'cleaning-session-expired',
        })
        return
      }
      const message = errorMessage(failure)
      setError(message)
      notify({
        type: 'error',
        title: 'Cleaning request failed',
        message,
        dedupeKey: 'cleaning-request-failed',
      })
    },
    [notify],
  )

  const loadDataset = useCallback(
    async (id: string) => {
      try {
        const [profileResult, previewResultPage, historyResult] = await Promise.all([
          fetchProfile(id),
          fetchPreview(id, 1, 20),
          fetchHistory(id),
        ])
        setDataset(profileResult.dataset)
        setProfile(profileResult.profile)
        setPreview(previewResultPage)
        setHistory(historyResult.history)
        setCanUndo(historyResult.can_undo)
        setCanReset(historyResult.history.length > 0)
        rememberDataset(profileResult.dataset)
        setExpired(false)
      } catch (failure) {
        handleFailure(failure)
      } finally {
        setLoading(false)
      }
    },
    [handleFailure],
  )

  useEffect(() => {
    if (!initialSession) return
    void loadDataset(initialSession.id)
  }, [initialSession, loadDataset])

  const editOptions = (change: (current: CleanRequest) => CleanRequest) => {
    setOptions((current) => change(current))
    setPreviewResult(null)
    setError(null)
  }

  const validate = (): string | null => {
    if (!dataset) return 'No dataset is loaded.'
    if (options.numeric_missing.strategy !== 'none' && !options.numeric_missing.columns.length) {
      return 'Choose at least one numeric column, or set missing numeric values to “Leave as they are”.'
    }
    if (options.text_missing.strategy !== 'none' && !options.text_missing.columns.length) {
      return 'Choose at least one text column, or set missing text values to “Leave as they are”.'
    }
    if (
      options.text_missing.strategy === 'custom' &&
      !(options.text_missing.custom_value ?? '').trim()
    ) {
      return 'Enter the value to fill missing text cells with.'
    }
    if (options.outliers.strategy !== 'none' && !options.outliers.columns.length) {
      return 'Choose at least one numeric column for outlier handling, or set it to “Leave as they are”.'
    }
    for (const pair of options.rename_columns) {
      if (!pair.source) return 'Choose the column to rename in every rename row.'
      if (!pair.target.trim()) return `Enter a new name for “${pair.source}”.`
    }
    if (options.drop_columns.length >= dataset.columns) {
      return 'At least one column must remain in the dataset.'
    }
    return null
  }

  const runPreview = async () => {
    if (!datasetId || previewing || applying) return
    const problem = validate()
    if (problem) {
      setError(problem)
      return
    }
    setPreviewing(true)
    setError(null)
    try {
      const result = await previewCleaning(datasetId, options)
      setPreviewResult(result)
      notify({
        type: 'info',
        title: result.results.length ? 'Cleaning preview ready' : 'No cleaning changes to preview',
        message: result.results.length
          ? `${result.results.length} step${result.results.length === 1 ? '' : 's'} previewed. Review the before-and-after below, then apply when ready.`
          : 'The selected options would not change any rows. Adjust the steps or apply as-is.',
        dedupeKey: 'cleaning-preview-ready',
      })
    } catch (failure) {
      handleFailure(failure)
    } finally {
      setPreviewing(false)
    }
  }

  const runApply = async () => {
    if (!datasetId || previewing || applying) return
    const problem = validate()
    if (problem) {
      setError(problem)
      return
    }
    setApplying(true)
    setError(null)
    try {
      const result = await applyCleaning(datasetId, options)
      setPreviewResult(result)
      setPreview(result.preview)
      setDataset(result.dataset)
      setHistory(result.history ?? [])
      setCanUndo(result.can_undo ?? false)
      setCanReset(result.can_reset ?? false)
      notify({
        type: result.applied > 0 ? 'success' : 'info',
        title: result.applied > 0 ? 'Cleaning applied' : 'Nothing was changed',
        message:
          result.message ??
          (result.applied > 0
            ? `Applied ${result.applied} cleaning step${result.applied === 1 ? '' : 's'}. You can undo this from Cleaning history.`
            : 'No cleaning options were selected. The dataset is unchanged.'),
        dedupeKey: 'cleaning-applied',
      })
      const refreshed = await fetchProfile(datasetId)
      setProfile(refreshed.profile)
      setDataset(refreshed.dataset)
      rememberDataset(refreshed.dataset)
    } catch (failure) {
      handleFailure(failure)
    } finally {
      setApplying(false)
    }
  }

  const runUndo = async () => {
    if (!datasetId || !canUndo || busyAction) return
    setBusyAction('undo')
    setError(null)
    try {
      const state = await undoCleaning(datasetId)
      setDataset(state.dataset)
      setPreview(state.preview)
      setHistory(state.history)
      setCanUndo(state.can_undo)
      setCanReset(state.can_reset)
      notify({
        type: 'success',
        title: 'Cleaning step undone',
        message: state.message ?? 'The last cleaning step was removed. The previous version is active again.',
        dedupeKey: 'cleaning-undo',
      })
      setPreviewResult(null)
      const refreshed = await fetchProfile(datasetId)
      setProfile(refreshed.profile)
      rememberDataset(refreshed.dataset)
    } catch (failure) {
      handleFailure(failure)
    } finally {
      setBusyAction(null)
    }
  }

  const runReset = async () => {
    if (!datasetId || !canReset || busyAction) return
    setBusyAction('reset')
    setError(null)
    try {
      const state = await resetDataset(datasetId)
      setDataset(state.dataset)
      setPreview(state.preview)
      setHistory(state.history)
      setCanUndo(state.can_undo)
      setCanReset(state.can_reset)
      notify({
        type: 'success',
        title: 'Dataset reset to original',
        message: state.message ?? 'All cleaning steps were removed. The original upload is active again.',
        dedupeKey: 'cleaning-reset',
      })
      setPreviewResult(null)
      const refreshed = await fetchProfile(datasetId)
      setProfile(refreshed.profile)
      rememberDataset(refreshed.dataset)
    } catch (failure) {
      handleFailure(failure)
    } finally {
      setBusyAction(null)
      setConfirmReset(false)
    }
  }

  const runExport = async (format: ExportFormat) => {
    if (!datasetId || exporting) return
    setExporting(format)
    setError(null)
    try {
      await downloadDataset(datasetId, format)
      notify({
        type: 'success',
        title: 'Download ready',
        message:
          format === 'summary'
            ? 'The cleaning summary was downloaded as Markdown.'
            : `The cleaned data was downloaded as ${format.toUpperCase()}.`,
        dedupeKey: `export-${format}`,
      })
    } catch (failure) {
      const message = errorMessage(failure)
      setError(message)
      notify({
        type: 'error',
        title: 'Export failed',
        message,
        dedupeKey: 'export-failed',
      })
    } finally {
      setExporting(null)
    }
  }

  const changePage = async (page: number) => {
    if (!datasetId || pageLoading) return
    setPageLoading(true)
    try {
      const next = await fetchPreview(datasetId, page, preview?.page_size ?? 20)
      setPreview(next)
    } catch (failure) {
      handleFailure(failure)
    } finally {
      setPageLoading(false)
    }
  }

  const numericColumns = profile?.columns.filter((column) => column.kind === 'numeric') ?? []
  const fillableNumeric = numericColumns.filter((column) => !column.identifier_like)
  const textColumns =
    profile?.columns.filter((column) => column.kind !== 'numeric' && column.kind !== 'date') ?? []
  const columnTypes = new Map(profile?.columns.map((column) => [column.name, column.kind]) ?? [])
  const busy = previewing || applying || busyAction !== null
  const riskyReasons: string[] = []
  if (options.remove_duplicates) {
    riskyReasons.push('Duplicate rows will be reduced to the first copy of each row.')
  }
  if (options.numeric_missing.strategy === 'drop_rows') {
    riskyReasons.push('Rows with missing numeric values in the selected columns will be removed.')
  }
  if (options.text_missing.strategy === 'drop_rows') {
    riskyReasons.push('Rows with missing text values in the selected columns will be removed.')
  }
  if (options.outliers.strategy === 'remove') {
    riskyReasons.push('Rows containing numeric outliers in the selected columns will be removed.')
  }

  return (
    <div className="page-container space-y-5">
      <PageHeader
        title="Data cleaning"
        description="Choose the fixes you want, preview the before and after, then apply. Every step can be undone or reset to the original upload."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {dataset && (
              <Button asChild size="sm">
                <Link to="/analytics">
                  <BarChart3 className="size-4" /> Analyze this dataset
                </Link>
              </Button>
            )}
            <Button asChild variant="outline" size="sm">
              <Link to="/upload">
                <UploadCloud className="size-4" /> Upload a different file
              </Link>
            </Button>
          </div>
        }
      />

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50/80 px-3.5 py-2.5 text-[12.5px] leading-relaxed text-red-900"
        >
          <AlertTriangle className="mt-0.5 size-4 shrink-0 text-red-600" />
          <span>{error}</span>
        </div>
      )}

<ConfirmDialog
        open={confirmReset}
        onOpenChange={setConfirmReset}
        title="Reset all cleaning changes?"
        description="This removes every applied cleaning step and restores the exact file you uploaded. It cannot be undone after the reset, although you can clean the file again."
        confirmLabel="Reset to original"
        pending={busyAction === 'reset'}
        onConfirm={() => void runReset()}
        details={
          <div className="rounded-lg border border-border/70 bg-secondary/40 p-3 text-[11.5px] leading-relaxed text-slate-700">
            <p className="font-semibold text-slate-900">
              {history.length} cleaning step{history.length === 1 ? '' : 's'} will be removed.
            </p>
            <p className="mt-0.5">Your original upload is preserved in the local library and will be active again.</p>
          </div>
        }
      />

      {loading && (
        <div className="space-y-4">
          <Skeleton className="h-32 w-full rounded-xl" />
          <div className="grid gap-4 lg:grid-cols-3">
            <Skeleton className="h-96 rounded-xl lg:col-span-2" />
            <Skeleton className="h-64 rounded-xl" />
          </div>
        </div>
      )}

      {!loading && (!datasetId || !dataset || !profile || !preview) && (
        <Card>
          <CardContent className="flex flex-col items-center px-6 py-12 text-center">
            <span className="grid size-12 place-items-center rounded-2xl bg-primary-soft text-primary">
              <Wand2 className="size-6" />
            </span>
            <h3 className="mt-3 text-base font-semibold text-slate-900">
              {expired ? 'This dataset is unavailable' : 'No dataset is loaded yet'}
            </h3>
            <p className="mt-1.5 max-w-md text-[12.5px] leading-relaxed text-muted-foreground">
              {expired
                ? 'It is no longer in the local library. Choose another saved file on Datasets, or upload it again to keep cleaning it.'
                : 'Start on the Upload data page. Saved datasets stay available after a refresh or backend restart.'}
            </p>
            <Button asChild className="mt-4" size="sm">
              <Link to="/upload">
                <UploadCloud className="size-4" /> Go to Upload data
              </Link>
            </Button>
          </CardContent>
        </Card>
      )}

      {!loading && datasetId && dataset && profile && preview && (
        <>
          <Card className="border-primary/20">
            <CardContent className="space-y-4 p-5">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0">
                  <p className="truncate text-[14px] font-semibold text-slate-900">
                    {dataset.filename}
                  </p>
                  <p className="mt-0.5 text-[11.5px] text-slate-600">
                    {formatNumber(dataset.rows)} rows × {formatNumber(dataset.columns)} columns ·{' '}
                    {formatNumber(dataset.cleaning_steps)} cleaning step
                    {dataset.cleaning_steps === 1 ? '' : 's'} applied
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={!canUndo || busy}
                    onClick={() => void runUndo()}
                  >
                    {busyAction === 'undo' ? (
                      <Loader2 className="size-3.5 animate-spin" />
                    ) : (
                      <Undo2 className="size-3.5" />
                    )}
                    Undo last step
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={!canReset || busy}
                    onClick={() => setConfirmReset(true)}
                  >
                    <RotateCcw className="size-3.5" /> Reset to original
                  </Button>
                </div>
              </div>

              <div className="grid gap-3 lg:grid-cols-[1.4fr_1fr]">
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {[
                    { label: 'Rows', value: formatNumber(profile.summary.rows) },
                    { label: 'Columns', value: formatNumber(profile.summary.columns) },
                    { label: 'Missing cells', value: formatNumber(profile.summary.missing_cells) },
                    { label: 'Duplicate rows', value: formatNumber(profile.summary.duplicate_rows) },
                  ].map((stat) => (
                    <div key={stat.label} className="rounded-lg border border-border/70 px-3 py-2">
                      <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                        {stat.label}
                      </p>
                      <p className="mt-0.5 text-[15px] font-semibold tabular-nums text-slate-900">
                        {stat.value}
                      </p>
                    </div>
                  ))}
                </div>

                <div className="rounded-lg border border-border/70 px-3 py-2">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                      Quality score
                    </p>
                    <Badge
                      variant={
                        profile.summary.quality_score >= 90
                          ? 'success'
                          : profile.summary.quality_score >= 75
                            ? 'info'
                            : profile.summary.quality_score >= 60
                              ? 'warning'
                              : 'destructive'
                      }
                    >
                      {profile.summary.quality_label}
                    </Badge>
                  </div>
                  <p className="mt-0.5 text-[15px] font-semibold tabular-nums text-slate-900">
                    {profile.summary.quality_score} / 100
                  </p>
                  <Progress
                    value={profile.summary.quality_score}
                    className="mt-1.5 h-1.5"
                    aria-label="Data quality score"
                  />
                </div>
              </div>
            </CardContent>
          </Card>

          <div className="grid items-start gap-4 lg:grid-cols-3">
            <div className="space-y-4 lg:col-span-2">
              <Card data-tour="cleaning-controls">
                <CardHeader>
                  <CardTitle>Choose cleaning steps</CardTitle>
                  <CardDescription>
                    Defaults are safe: trim spaces and standardise clearly-formatted dates. Turn on
                    more only when you need it.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-6">
                  <section>
                    <p className="section-title">Text and formatting</p>
                    <div className="mt-2.5 grid gap-2 sm:grid-cols-2">
                      <CheckOption
                        checked={options.trim_whitespace}
                        onChange={(checked) =>
                          editOptions((current) => ({ ...current, trim_whitespace: checked }))
                        }
                        label="Trim leading and trailing spaces"
                        description="Removes stray spaces around text and category values."
                      />
                      <CheckOption
                        checked={options.standardize_dates}
                        onChange={(checked) =>
                          editOptions((current) => ({ ...current, standardize_dates: checked }))
                        }
                        label="Standardise dates"
                        description="Rewrites unambiguous dates as YYYY-MM-DD. Ambiguous formats are left alone."
                      />
                      <CheckOption
                        checked={options.standardize_text}
                        onChange={(checked) =>
                          editOptions((current) => ({ ...current, standardize_text: checked }))
                        }
                        label="Normalise spacing inside text"
                        description="Collapses repeated spaces and normalises unicode."
                      />
                      <CheckOption
                        checked={options.normalize_categories}
                        onChange={(checked) =>
                          editOptions((current) => ({ ...current, normalize_categories: checked }))
                        }
                        label="Unify inconsistent labels"
                        description="Makes North, north and NORTH use the most common spelling."
                      />
                      <CheckOption
                        checked={options.remove_duplicates}
                        onChange={(checked) =>
                          editOptions((current) => ({ ...current, remove_duplicates: checked }))
                        }
                        label="Remove duplicate rows"
                        description="Keeps the first copy of an identical row."
                      />
                      <CheckOption
                        checked={options.convert_types}
                        onChange={(checked) =>
                          editOptions((current) => ({ ...current, convert_types: checked }))
                        }
                        label="Write numbers as numbers on export"
                        description="Identifier-like columns stay text so leading zeros survive."
                      />
                    </div>
                  </section>

                  <section>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="section-title">Missing numeric values</p>
                        <p className="mt-0.5 text-[11.5px] text-muted-foreground">
                          Fill gaps with a summary value or drop affected rows. Identifiers are
                          skipped automatically.
                        </p>
                      </div>
                      <select
                        value={options.numeric_missing.strategy}
                        onChange={(event) =>
                          editOptions((current) => ({
                            ...current,
                            numeric_missing: {
                              ...current.numeric_missing,
                              strategy: event.target.value as CleanRequest['numeric_missing']['strategy'],
                            },
                          }))
                        }
                        className="h-9 rounded-lg border border-input bg-card px-2.5 text-[12px] text-slate-800"
                      >
                        <option value="none">Leave as they are</option>
                        <option value="mean">Fill with mean</option>
                        <option value="median">Fill with median</option>
                        <option value="zero">Fill with zero</option>
                        <option value="drop_rows">Drop rows with gaps</option>
                      </select>
                    </div>
                    {options.numeric_missing.strategy !== 'none' && (
                      <ColumnPicker
                        columns={fillableNumeric}
                        selected={options.numeric_missing.columns}
                        onToggle={(name) =>
                          editOptions((current) => ({
                            ...current,
                            numeric_missing: {
                              ...current.numeric_missing,
                              columns: toggle(current.numeric_missing.columns, name),
                            },
                          }))
                        }
                        emptyMessage="No fillable numeric columns were detected in this dataset."
                      />
                    )}
                  </section>

                  <section>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="section-title">Missing text values</p>
                        <p className="mt-0.5 text-[11.5px] text-muted-foreground">
                          Fill with the most common value, your own text, or drop the affected rows.
                        </p>
                      </div>
                      <select
                        value={options.text_missing.strategy}
                        onChange={(event) =>
                          editOptions((current) => ({
                            ...current,
                            text_missing: {
                              ...current.text_missing,
                              strategy: event.target.value as CleanRequest['text_missing']['strategy'],
                            },
                          }))
                        }
                        className="h-9 rounded-lg border border-input bg-card px-2.5 text-[12px] text-slate-800"
                      >
                        <option value="none">Leave as they are</option>
                        <option value="mode">Fill with most common value</option>
                        <option value="custom">Fill with my own text</option>
                        <option value="drop_rows">Drop rows with gaps</option>
                      </select>
                    </div>
                    {options.text_missing.strategy === 'custom' && (
                      <Input
                        value={options.text_missing.custom_value ?? ''}
                        onChange={(event) =>
                          editOptions((current) => ({
                            ...current,
                            text_missing: {
                              ...current.text_missing,
                              custom_value: event.target.value,
                            },
                          }))
                        }
                        placeholder="e.g. Not provided"
                        className="mt-2 sm:max-w-xs"
                        aria-label="Custom fill value for missing text"
                      />
                    )}
                    {options.text_missing.strategy !== 'none' && (
                      <ColumnPicker
                        columns={textColumns}
                        selected={options.text_missing.columns}
                        onToggle={(name) =>
                          editOptions((current) => ({
                            ...current,
                            text_missing: {
                              ...current.text_missing,
                              columns: toggle(current.text_missing.columns, name),
                            },
                          }))
                        }
                        emptyMessage="No text columns were detected in this dataset."
                      />
                    )}
                  </section>

                  <section>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="section-title">Numeric outliers</p>
                        <p className="mt-0.5 text-[11.5px] text-muted-foreground">
                          Uses the 1.5 × IQR rule. Capping, removing and flagging are all reversible.
                        </p>
                      </div>
                      <select
                        value={options.outliers.strategy}
                        onChange={(event) =>
                          editOptions((current) => ({
                            ...current,
                            outliers: {
                              ...current.outliers,
                              strategy: event.target.value as CleanRequest['outliers']['strategy'],
                            },
                          }))
                        }
                        className="h-9 rounded-lg border border-input bg-card px-2.5 text-[12px] text-slate-800"
                      >
                        <option value="none">Leave as they are</option>
                        <option value="cap">Cap to the normal range</option>
                        <option value="remove">Remove outlier rows</option>
                        <option value="flag">Add a yes/no flag column</option>
                      </select>
                    </div>
                    {options.outliers.strategy !== 'none' && (
                      <ColumnPicker
                        columns={fillableNumeric}
                        selected={options.outliers.columns}
                        onToggle={(name) =>
                          editOptions((current) => ({
                            ...current,
                            outliers: {
                              ...current.outliers,
                              columns: toggle(current.outliers.columns, name),
                            },
                          }))
                        }
                        emptyMessage="No numeric measurement columns were detected in this dataset."
                      />
                    )}
                  </section>

                  <section>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="section-title">Rename columns</p>
                        <p className="mt-0.5 text-[11.5px] text-muted-foreground">
                          Give a column a clearer name. Commas and line breaks are not allowed.
                        </p>
                      </div>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() =>
                          editOptions((current) => ({
                            ...current,
                            rename_columns: [
                              ...current.rename_columns,
                              { source: '', target: '' },
                            ],
                          }))
                        }
                      >
                        Add rename
                      </Button>
                    </div>
                    {options.rename_columns.length > 0 && (
                      <div className="mt-2.5 space-y-2">
                        {options.rename_columns.map((pair, index) => (
                          <div key={index} className="flex flex-wrap items-center gap-2">
                            <select
                              value={pair.source}
                              onChange={(event) =>
                                editOptions((current) => ({
                                  ...current,
                                  rename_columns: current.rename_columns.map((item, itemIndex) =>
                                    itemIndex === index
                                      ? { ...item, source: event.target.value }
                                      : item,
                                  ),
                                }))
                              }
                              className="h-9 min-w-[10rem] flex-1 rounded-lg border border-input bg-card px-2.5 text-[12px] text-slate-800"
                              aria-label={`Column to rename, row ${index + 1}`}
                            >
                              <option value="">Choose a column…</option>
                              {profile.columns.map((column) => (
                                <option key={column.name} value={column.name}>
                                  {column.name}
                                </option>
                              ))}
                            </select>
                            <span className="text-slate-400">→</span>
                            <Input
                              value={pair.target}
                              onChange={(event) =>
                                editOptions((current) => ({
                                  ...current,
                                  rename_columns: current.rename_columns.map((item, itemIndex) =>
                                    itemIndex === index
                                      ? { ...item, target: event.target.value }
                                      : item,
                                  ),
                                }))
                              }
                              placeholder="New column name"
                              className="min-w-[10rem] flex-1"
                              aria-label={`New name, row ${index + 1}`}
                            />
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              aria-label={`Remove rename row ${index + 1}`}
                              onClick={() =>
                                editOptions((current) => ({
                                  ...current,
                                  rename_columns: current.rename_columns.filter(
                                    (_, itemIndex) => itemIndex !== index,
                                  ),
                                }))
                              }
                            >
                              Remove
                            </Button>
                          </div>
                        ))}
                      </div>
                    )}
                  </section>

                  <section>
                    <p className="section-title">Drop columns</p>
                    <p className="mt-0.5 text-[11.5px] text-muted-foreground">
                      Only tick columns you no longer need. At least one column must remain.
                    </p>
                    <div className="mt-2 grid gap-1.5 sm:grid-cols-2">
                      {profile.columns.map((column) => {
                        const active = options.drop_columns.includes(column.name)
                        return (
                          <label
                            key={column.name}
                            className={cn(
                              'flex cursor-pointer items-center gap-2 rounded-md border px-2.5 py-1.5 text-[12px]',
                              active
                                ? 'border-red-200 bg-red-50/70 text-red-900'
                                : 'border-border bg-card text-slate-700',
                            )}
                          >
                            <input
                              type="checkbox"
                              checked={active}
                              onChange={() =>
                                editOptions((current) => ({
                                  ...current,
                                  drop_columns: toggle(current.drop_columns, column.name),
                                }))
                              }
                              className="size-3.5 accent-primary"
                            />
                            <span className="min-w-0 flex-1 truncate">{column.name}</span>
                            <Badge variant="outline">{columnTypes.get(column.name)}</Badge>
                          </label>
                        )
                      })}
                    </div>
                  </section>
                  {riskyReasons.length > 0 && (
                    <div
                      role="note"
                      className="rounded-lg border border-amber-200 bg-amber-50/70 p-3 text-[11.5px] leading-relaxed text-amber-900"
                    >
                      <p className="flex items-center gap-2 font-semibold">
                        <AlertTriangle className="size-3.5 shrink-0" /> This setup removes rows
                      </p>
                      <ul className="mt-1 list-disc space-y-0.5 pl-5">
                        {riskyReasons.map((reason) => (
                          <li key={reason}>{reason}</li>
                        ))}
                      </ul>
                      <p className="mt-1">
                        Preview the before-and-after first. Applying is reversible with “Undo last
                        step” or “Reset to original”.
                      </p>
                    </div>
                  )}
                </CardContent>
                <div className="flex flex-wrap items-center gap-2 border-t border-border/70 px-5 py-3">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={busy}
                    onClick={() => void runPreview()}
                  >
                    {previewing ? (
                      <Loader2 className="size-3.5 animate-spin" />
                    ) : (
                      <Sparkles className="size-3.5" />
                    )}
                    Preview changes
                  </Button>
                  <Button type="button" size="sm" disabled={busy} onClick={() => void runApply()}>
                    {applying ? (
                      <Loader2 className="size-3.5 animate-spin" />
                    ) : (
                      <Wand2 className="size-3.5" />
                    )}
                    Apply cleaning
                  </Button>
                  <p className="text-[11px] text-muted-foreground">
                    Preview never changes the stored dataset.
                  </p>
                </div>
              </Card>

              {previewResult && (
                <Card>
                  <CardHeader className="flex-row flex-wrap items-center justify-between gap-2">
                    <div>
                      <CardTitle>
                        {previewResult.preview_only ? 'Preview of changes' : 'Changes applied'}
                      </CardTitle>
                      <CardDescription>
                        {previewResult.preview_only
                          ? 'Nothing has been saved yet. Apply when this looks right.'
                          : previewResult.message ?? 'The stored dataset now matches this preview.'}
                      </CardDescription>
                    </div>
                    <Badge variant={previewResult.preview_only ? 'info' : 'success'}>
                      {previewResult.preview_only ? 'Preview only' : 'Applied'}
                    </Badge>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                      <SummaryStat
                        label="Rows"
                        before={previewResult.comparison.before.rows}
                        after={previewResult.comparison.after.rows}
                      />
                      <SummaryStat
                        label="Columns"
                        before={previewResult.comparison.before.columns}
                        after={previewResult.comparison.after.columns}
                        goodWhenLower={false}
                      />
                      <SummaryStat
                        label="Missing cells"
                        before={previewResult.comparison.before.missing_cells}
                        after={previewResult.comparison.after.missing_cells}
                      />
                      <SummaryStat
                        label="Duplicate rows"
                        before={previewResult.comparison.before.duplicate_rows}
                        after={previewResult.comparison.after.duplicate_rows}
                      />
                    </div>

                    {previewResult.results.length === 0 ? (
                      <p className="rounded-lg border border-dashed border-border p-3 text-[12px] text-muted-foreground">
                        No cleaning options were selected, so nothing would change.
                      </p>
                    ) : (
                      <ul className="space-y-2">
                        {previewResult.results.map((result, index) => (
                          <li
                            key={`${result.kind}-${index}`}
                            className="rounded-lg border border-border/70 p-3"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <p className="text-[12.5px] font-semibold text-slate-900">
                                {index + 1}. {result.label}
                              </p>
                              <div className="flex items-center gap-2">
                                <Badge variant="secondary">
                                  {formatNumber(result.cells_changed)} cell
                                  {result.cells_changed === 1 ? '' : 's'} changed
                                </Badge>
                                {result.rows_before !== result.rows_after && (
                                  <Badge variant="warning">
                                    {formatNumber(result.rows_before - result.rows_after)} row
                                    {result.rows_before - result.rows_after === 1 ? '' : 's'} removed
                                  </Badge>
                                )}
                              </div>
                            </div>
                            {result.details.length > 0 && (
                              <ul className="mt-1.5 space-y-0.5">
                                {result.details.map((detail) => (
                                  <li
                                    key={detail}
                                    className="text-[11.5px] leading-relaxed text-slate-600"
                                  >
                                    {detail}
                                  </li>
                                ))}
                              </ul>
                            )}
                            {result.warnings.length > 0 && (
                              <ul className="mt-1.5 space-y-0.5">
                                {result.warnings.map((warning) => (
                                  <li
                                    key={warning}
                                    className="flex items-start gap-1.5 text-[11.5px] leading-relaxed text-amber-800"
                                  >
                                    <AlertTriangle className="mt-0.5 size-3 shrink-0" />
                                    {warning}
                                  </li>
                                ))}
                              </ul>
                            )}
                          </li>
                        ))}
                      </ul>
                    )}

                    {previewResult.comparison.type_changes.length > 0 && (
                      <p className="text-[11.5px] text-muted-foreground">
                        Detected type changes:{' '}
                        {previewResult.comparison.type_changes
                          .map((change) => `${change.column} (${change.from} → ${change.to})`)
                          .join(', ')}
                      </p>
                    )}
                  </CardContent>
                </Card>
              )}

              <Card>
                <CardHeader className="flex-row flex-wrap items-center justify-between gap-2">
                  <div>
                    <CardTitle>Data preview</CardTitle>
                    <CardDescription>
                      {previewResult && !previewResult.preview_only
                        ? 'The cleaned data currently saved in the local library.'
                        : 'Current stored data. Preview or apply a step to update it.'}
                    </CardDescription>
                  </div>
                  <div className="flex items-center gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={preview.page <= 1 || pageLoading}
                      onClick={() => void changePage(preview.page - 1)}
                    >
                      Previous
                    </Button>
                    <span className="text-[11.5px] tabular-nums text-muted-foreground">
                      Page {preview.page} of {preview.total_pages}
                    </span>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={preview.page >= preview.total_pages || pageLoading}
                      onClick={() => void changePage(preview.page + 1)}
                    >
                      Next
                    </Button>
                  </div>
                </CardHeader>
                <CardContent>
                  {pageLoading ? (
                    <div className="space-y-2">
                      {Array.from({ length: 6 }).map((_, index) => (
                        <Skeleton key={index} className="h-8 w-full" />
                      ))}
                    </div>
                  ) : (
                    <DataPreviewTable preview={preview} />
                  )}
                </CardContent>
              </Card>
            </div>

            <div className="space-y-4">
              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2">
                    <History className="size-4 text-primary" /> Cleaning history
                  </CardTitle>
                  <CardDescription>
                    {history.length === 0
                      ? 'No steps have been applied yet.'
                      : `${history.length} step${history.length === 1 ? '' : 's'} can be undone one at a time.`}
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  {history.length === 0 ? (
                    <p className="rounded-lg border border-dashed border-border p-3 text-[11.5px] leading-relaxed text-muted-foreground">
                      Apply a cleaning step and it will be listed here, with what changed and any
                      warnings.
                    </p>
                  ) : (
                    <ol className="space-y-2.5">
                      {history.map((entry) => (
                        <li key={entry.index} className="rounded-lg border border-border/70 p-2.5">
                          <div className="flex items-start justify-between gap-2">
                            <p className="text-[12px] font-semibold leading-snug text-slate-900">
                              {entry.index}. {entry.label}
                            </p>
                            <Badge variant="secondary" className="shrink-0">
                              {formatNumber(entry.cells_changed)} cells
                            </Badge>
                          </div>
                          {entry.details.slice(0, 2).map((detail) => (
                            <p key={detail} className="mt-0.5 text-[11px] leading-relaxed text-muted-foreground">
                              {detail}
                            </p>
                          ))}
                          {entry.warnings.map((warning) => (
                            <p key={warning} className="mt-0.5 text-[11px] leading-relaxed text-amber-800">
                              {warning}
                            </p>
                          ))}
                        </li>
                      ))}
                    </ol>
                  )}
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2">
                    <Download className="size-4 text-primary" /> Export
                  </CardTitle>
                  <CardDescription>
                    Download the cleaned data or a record of every step. The original upload is never
                    modified.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="w-full justify-start"
                    disabled={exporting !== null}
                    onClick={() => void runExport('csv')}
                  >
                    {exporting === 'csv' ? (
                      <Loader2 className="size-4 animate-spin" />
                    ) : (
                      <FileDown className="size-4" />
                    )}
                    Cleaned data (.csv)
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="w-full justify-start"
                    disabled={exporting !== null}
                    onClick={() => void runExport('xlsx')}
                  >
                    {exporting === 'xlsx' ? (
                      <Loader2 className="size-4 animate-spin" />
                    ) : (
                      <FileSpreadsheet className="size-4" />
                    )}
                    Cleaned data (.xlsx)
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="w-full justify-start"
                    disabled={exporting !== null}
                    onClick={() => void runExport('summary')}
                  >
                    {exporting === 'summary' ? (
                      <Loader2 className="size-4 animate-spin" />
                    ) : (
                      <FileText className="size-4" />
                    )}
                    Cleaning summary (.md)
                  </Button>
                  <p className="pt-1 text-[11px] leading-relaxed text-muted-foreground">
                    Numeric columns are written as numbers when detected confidently; codes and IDs
                    stay text so leading zeros survive.
                  </p>
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle>Quality notes</CardTitle>
                  <CardDescription>What the automatic profile found.</CardDescription>
                </CardHeader>
                <CardContent>
                  <ul className="space-y-1.5">
                    {profile.summary.issues.map((issue) => (
                      <li
                        key={issue}
                        className="flex items-start gap-2 text-[11.5px] leading-relaxed text-slate-700"
                      >
                        <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-amber-500" />
                        {issue}
                      </li>
                    ))}
                  </ul>
                  {numericColumns.some((column) => column.identifier_like) && (
                    <p className="mt-3 rounded-md border border-border/70 bg-secondary/40 p-2.5 text-[11px] leading-relaxed text-muted-foreground">
                      Identifier-like numeric columns are protected: they are never averaged,
                      median-filled or treated as measurements.
                    </p>
                  )}
                </CardContent>
              </Card>
            </div>
          </div>
        </>
      )}
    </div>
  )
}
