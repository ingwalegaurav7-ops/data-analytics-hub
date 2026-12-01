import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  AlertTriangle,
  ArrowRight,
  BarChart3,
  CheckCircle2,
  Database,
  FileSpreadsheet,
  HardDrive,
  Loader2,
  Rows3,
  ShieldCheck,
  Sparkles,
  UploadCloud,
  Wand2,
  X,
} from 'lucide-react'

import { PageHeader } from '@/components/common/page-header'
import { DataPreviewTable } from '@/components/datasets/data-preview-table'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Progress } from '@/components/ui/progress'
import { Skeleton } from '@/components/ui/skeleton'
import { useNotifications } from '@/context/notification-context'
import {
  ApiError,
  fetchPreview,
  fetchProfile,
  uploadDataset,
  type DatasetProfile,
  type DatasetMeta,
  type PreviewPage,
  type UploadLimits,
} from '@/lib/api'
import { forgetDataset, readDatasetSession, rememberDataset } from '@/lib/dataset-session'
import { formatBytes, formatNumber } from '@/lib/format'
import { cn } from '@/lib/utils'

const DEFAULT_LIMITS: UploadLimits = {
  max_upload_mb: 15,
  max_rows: 200_000,
  max_saved_datasets: 100,
  persisted: true,
}

const ACCEPTED = '.csv,.xlsx,.xls'

function hasAcceptedExtension(name: string): boolean {
  return /\.(csv|xlsx|xls)$/i.test(name)
}

function errorMessage(error: unknown): string {
  if (error instanceof ApiError) return error.message
  return 'Something went wrong. Please try again.'
}

function qualityVariant(score: number): 'success' | 'info' | 'warning' | 'destructive' {
  if (score >= 90) return 'success'
  if (score >= 75) return 'info'
  if (score >= 60) return 'warning'
  return 'destructive'
}

interface LoadedDataset {
  dataset: DatasetMeta
  profile: DatasetProfile
  preview: PreviewPage
}

export function UploadPage() {
  const { notify } = useNotifications()
  const inputRef = useRef<HTMLInputElement>(null)
  const [initialSession] = useState(readDatasetSession)
  const [loaded, setLoaded] = useState<LoadedDataset | null>(null)
  const [preview, setPreview] = useState<PreviewPage | null>(null)
  const [limits, setLimits] = useState<UploadLimits>(DEFAULT_LIMITS)
  const [file, setFile] = useState<File | null>(null)
  const [dragging, setDragging] = useState(false)
  const [resuming, setResuming] = useState(initialSession !== null)
  const [uploading, setUploading] = useState(false)
  const [previewLoading, setPreviewLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Restore the dataset this tab was last working on, if it is still alive.
  useEffect(() => {
    if (!initialSession) return
    let cancelled = false

    async function resume() {
      try {
        const [profileResult, previewResult] = await Promise.all([
          fetchProfile(initialSession!.id),
          fetchPreview(initialSession!.id, 1, 20),
        ])
        if (cancelled) return
        setLoaded({
          dataset: profileResult.dataset,
          profile: profileResult.profile,
          preview: previewResult,
        })
        setPreview(previewResult)
        rememberDataset(profileResult.dataset)
      } catch {
        // An expired token means there is nothing to resume; start fresh.
        if (!cancelled) forgetDataset()
      } finally {
        if (!cancelled) setResuming(false)
      }
    }

    void resume()
    return () => {
      cancelled = true
    }
  }, [initialSession])

  const chooseFile = useCallback((next: File | null) => {
    setError(null)
    if (!next) {
      setFile(null)
      return
    }
    if (!hasAcceptedExtension(next.name)) {
      setFile(null)
      const message = 'Choose a .csv, .xlsx or .xls file. Other file types cannot be read.'
      setError(message)
      notify({ type: 'error', title: 'Unsupported file type', message, dedupeKey: 'upload-file-type' })
      return
    }
    if (next.size > DEFAULT_LIMITS.max_upload_mb * 1024 * 1024) {
      setFile(null)
      const message = `That file is ${formatBytes(next.size)}. The limit is ${DEFAULT_LIMITS.max_upload_mb} MB per upload.`
      setError(message)
      notify({ type: 'error', title: 'File is too large', message, dedupeKey: 'upload-file-size' })
      return
    }
    if (next.size === 0) {
      setFile(null)
      const message = 'That file is empty. Choose a file that contains data.'
      setError(message)
      notify({ type: 'error', title: 'Empty file', message, dedupeKey: 'upload-file-empty' })
      return
    }
    setFile(next)
  }, [notify])

  const upload = async () => {
    if (!file || uploading) return
    setUploading(true)
    setError(null)
    try {
      const payload = await uploadDataset(file)
      setLoaded({
        dataset: payload.dataset,
        profile: payload.profile,
        preview: payload.preview,
      })
      setPreview(payload.preview)
      setLimits(payload.limits)
      rememberDataset(payload.dataset)
      setFile(null)
      if (inputRef.current) inputRef.current.value = ''
      notify({
        type: 'success',
        title: 'Dataset uploaded',
        message: `${payload.dataset.filename} is saved to your local dataset library. ${formatNumber(payload.dataset.rows)} rows × ${formatNumber(payload.dataset.columns)} columns are ready to analyse.`,
        action: { label: 'Clean this data', href: '/cleaning' },
        dedupeKey: 'upload-complete',
      })

      const summary = payload.profile.summary
      if (summary.quality_score < 75 || summary.issues.length > 0) {
        notify({
          type: 'warning',
          title: 'Review data quality before analysis',
          message: `Quality score ${summary.quality_score}/100. ${summary.issues.length} issue${summary.issues.length === 1 ? '' : 's'} found — you can continue and clean them, or analyse as-is.`,
          action: { label: 'Open cleaning', href: '/cleaning' },
          dedupeKey: 'upload-quality-warning',
        })
      }
    } catch (uploadError) {
      const message = errorMessage(uploadError)
      setError(message)
      notify({
        type: 'error',
        title: 'Upload failed',
        message,
        action: { label: 'Try again', href: '/upload' },
        dedupeKey: 'upload-failed',
      })
    } finally {
      setUploading(false)
    }
  }

  const startOver = () => {
    forgetDataset()
    setLoaded(null)
    setPreview(null)
    setFile(null)
    setError(null)
    setLimits(DEFAULT_LIMITS)
    if (inputRef.current) inputRef.current.value = ''
  }

  const changePage = async (page: number) => {
    if (!loaded || previewLoading) return
    setPreviewLoading(true)
    setError(null)
    try {
      const next = await fetchPreview(loaded.dataset.id, page, preview?.page_size ?? 20)
      setPreview(next)
    } catch (pageError) {
      const message = errorMessage(pageError)
      setError(message)
      notify({
        type: 'error',
        title: 'Preview could not be loaded',
        message,
        dedupeKey: 'upload-preview-error',
      })
    } finally {
      setPreviewLoading(false)
    }
  }

  return (
    <div className="page-container space-y-5">
      <PageHeader
        title="Upload data"
        description="Bring in a CSV or Excel file. The backend saves it to your local dataset library, profiles the columns and previews it before you clean anything."
        actions={
          loaded ? (
            <Button variant="outline" size="sm" onClick={startOver}>
              <UploadCloud className="size-4" /> Upload another file
            </Button>
          ) : undefined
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

      {resuming && (
        <Card>
          <CardContent className="flex items-center gap-3 p-5 text-[13px] text-muted-foreground">
            <Loader2 className="size-4 animate-spin" />
            Checking your local dataset library…
          </CardContent>
        </Card>
      )}

      {!resuming && !loaded && (
        <div className="grid gap-4 lg:grid-cols-3">
          <Card className="lg:col-span-2">
            <CardHeader>
              <CardTitle>Choose a file</CardTitle>
              <CardDescription>
                CSV, XLSX or legacy XLS. Saved locally on this backend so it survives refreshes and restarts.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div
                data-tour="upload-control"
                onDragOver={(event) => {
                  event.preventDefault()
                  setDragging(true)
                }}
                onDragLeave={() => setDragging(false)}
                onDrop={(event) => {
                  event.preventDefault()
                  setDragging(false)
                  chooseFile(event.dataTransfer.files?.[0] ?? null)
                }}
                className={cn(
                  'rounded-xl border-2 border-dashed px-5 py-10 text-center transition-colors',
                  dragging
                    ? 'border-primary bg-primary-soft/60'
                    : 'border-border bg-secondary/30 hover:border-primary/40',
                )}
              >
                <span className="mx-auto grid size-12 place-items-center rounded-2xl bg-primary-soft text-primary">
                  <UploadCloud className="size-6" aria-hidden="true" />
                </span>
                <p className="mt-3 text-[14px] font-semibold text-slate-900">
                  Drop your spreadsheet here
                </p>
                <p className="mt-1 text-[12px] text-muted-foreground">
                  or choose it from your computer
                </p>
                <input
                  ref={inputRef}
                  type="file"
                  accept={ACCEPTED}
                  className="sr-only"
                  onChange={(event) => chooseFile(event.target.files?.[0] ?? null)}
                />
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="mt-4 bg-card"
                  onClick={() => inputRef.current?.click()}
                >
                  <FileSpreadsheet className="size-4" /> Choose a file
                </Button>
                <p className="mt-3 text-[11px] text-muted-foreground">
                  Up to {limits.max_upload_mb} MB · {formatNumber(limits.max_rows)} rows
                </p>
              </div>

              {file && (
                <div className="flex flex-wrap items-center gap-3 rounded-lg border border-primary/20 bg-primary-soft/40 p-3">
                  <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-card text-primary">
                    <FileSpreadsheet className="size-4" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[13px] font-semibold text-slate-900">{file.name}</p>
                    <p className="text-[11.5px] text-muted-foreground">
                      {formatBytes(file.size)} · ready to upload
                    </p>
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    aria-label="Remove selected file"
                    onClick={() => chooseFile(null)}
                    disabled={uploading}
                  >
                    <X className="size-4" />
                  </Button>
                  <Button type="button" size="sm" onClick={() => void upload()} disabled={uploading}>
                    {uploading ? (
                      <>
                        <Loader2 className="size-4 animate-spin" /> Uploading…
                      </>
                    ) : (
                      <>
                        <UploadCloud className="size-4" /> Upload and profile
                      </>
                    )}
                  </Button>
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Before you upload</CardTitle>
              <CardDescription>What the backend does with the file.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {[
                {
                  icon: ShieldCheck,
                  title: 'Saved locally',
                  body: 'The original upload, cleaned copy and cleaning history stay in the backend data folder. Nothing is sent to a cloud service.',
                },
                {
                  icon: Sparkles,
                  title: 'Automatic profile',
                  body: 'Column types, missing values, duplicates, labels and date formats are checked for you.',
                },
                {
                  icon: Wand2,
                  title: 'Clean and reversible',
                  body: 'Every fix can be previewed first, then undone or reset to the original upload.',
                },
                {
                  icon: Database,
                  title: 'Reopen any time',
                  body: 'Find every saved file on the Datasets page. Delete it there when you no longer need it.',
                },
              ].map((item) => (
                <div key={item.title} className="flex items-start gap-2.5">
                  <span className="mt-0.5 grid size-7 shrink-0 place-items-center rounded-md bg-primary-soft text-primary">
                    <item.icon className="size-3.5" />
                  </span>
                  <div>
                    <p className="text-[12.5px] font-semibold text-slate-900">{item.title}</p>
                    <p className="mt-0.5 text-[11.5px] leading-relaxed text-muted-foreground">
                      {item.body}
                    </p>
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>
        </div>
      )}

      {!resuming && loaded && preview && (
        <>
          <Card className="border-primary/25 bg-primary-soft/30">
            <CardContent className="flex flex-col items-start gap-3 p-5 sm:flex-row sm:items-center">
              <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-card text-primary">
                <CheckCircle2 className="size-5" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-[14px] font-semibold text-slate-900">
                  {loaded.dataset.filename}
                </p>
                <p className="mt-0.5 text-[11.5px] text-slate-600">
                  {loaded.dataset.file_type} · {formatBytes(loaded.dataset.size_bytes)} ·{' '}
                  {formatNumber(loaded.dataset.rows)} rows ×{' '}
                  {formatNumber(loaded.dataset.columns)} columns · uploaded{' '}
                  {new Date(loaded.dataset.uploaded_at).toLocaleTimeString()}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button asChild size="sm">
                  <Link to="/cleaning">
                    Clean this data <ArrowRight className="size-4" />
                  </Link>
                </Button>
                <Button asChild variant="outline" size="sm">
                  <Link to="/analytics">
                    <BarChart3 className="size-4" /> Analyze
                  </Link>
                </Button>
                <Badge variant="success" className="h-8">
                  <CheckCircle2 className="size-3.5" /> Uploaded
                </Badge>
              </div>
            </CardContent>
          </Card>

          <div className="grid gap-4 lg:grid-cols-3">
            <Card>
              <CardHeader>
                <CardTitle>Data quality</CardTitle>
                <CardDescription>A transparent heuristic, not a guarantee.</CardDescription>
              </CardHeader>
              <CardContent>
                <div className="flex items-end justify-between gap-3">
                  <p className="text-3xl font-semibold tabular-nums text-slate-900">
                    {loaded.profile.summary.quality_score}
                    <span className="text-base font-normal text-muted-foreground"> / 100</span>
                  </p>
                  <Badge variant={qualityVariant(loaded.profile.summary.quality_score)}>
                    {loaded.profile.summary.quality_label}
                  </Badge>
                </div>
                <Progress
                  value={loaded.profile.summary.quality_score}
                  className="mt-2.5 h-2"
                  aria-label="Data quality score"
                />
                <p className="mt-2 text-[11px] text-muted-foreground">
                  Based on missing cells, duplicates, spacing, labels and dates.
                </p>

                <ul className="mt-4 space-y-1.5">
                  {loaded.profile.summary.issues.map((issue) => (
                    <li
                      key={issue}
                      className="flex items-start gap-2 text-[12px] leading-relaxed text-slate-700"
                    >
                      <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-amber-500" />
                      {issue}
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>At a glance</CardTitle>
                <CardDescription>Counts from the uploaded file.</CardDescription>
              </CardHeader>
              <CardContent>
                <dl className="grid grid-cols-2 gap-3">
                  {[
                    {
                      label: 'Rows',
                      value: formatNumber(loaded.profile.summary.rows),
                      icon: Rows3,
                    },
                    {
                      label: 'Columns',
                      value: formatNumber(loaded.profile.summary.columns),
                      icon: HardDrive,
                    },
                    {
                      label: 'Missing cells',
                      value: formatNumber(loaded.profile.summary.missing_cells),
                      icon: AlertTriangle,
                    },
                    {
                      label: 'Duplicate rows',
                      value: formatNumber(loaded.profile.summary.duplicate_rows),
                      icon: FileSpreadsheet,
                    },
                  ].map((stat) => (
                    <div key={stat.label} className="rounded-lg border border-border/70 p-3">
                      <dt className="flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-wide text-muted-foreground">
                        <stat.icon className="size-3" />
                        {stat.label}
                      </dt>
                      <dd className="mt-1 text-lg font-semibold tabular-nums text-slate-900">
                        {stat.value}
                      </dd>
                    </div>
                  ))}
                </dl>
                <p className="mt-3 text-[11px] leading-relaxed text-muted-foreground">
                  {loaded.profile.summary.missing_pct.toFixed(1)}% of all cells are empty. Cleaning
                  can fill, drop or leave them as they are.
                </p>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Detected columns</CardTitle>
                <CardDescription>Types are guessed from the values.</CardDescription>
              </CardHeader>
              <CardContent className="max-h-[19rem] space-y-1.5 overflow-y-auto pr-1">
                {loaded.profile.columns.map((column) => (
                  <div
                    key={column.name}
                    className="flex items-center gap-2 rounded-md border border-border/60 px-2.5 py-1.5"
                  >
                    <span className="min-w-0 flex-1 truncate text-[12px] font-medium text-slate-800">
                      {column.name}
                    </span>
                    <Badge variant="secondary">{column.kind_label}</Badge>
                    {column.missing_count > 0 && (
                      <span className="shrink-0 text-[10.5px] text-amber-700">
                        {column.missing_count} missing
                      </span>
                    )}
                  </div>
                ))}
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader className="flex-row flex-wrap items-center justify-between gap-2">
              <div>
                <CardTitle>Preview</CardTitle>
                <CardDescription>
                  Rows {formatNumber((preview.page - 1) * preview.page_size + 1)}–
                  {formatNumber(Math.min(preview.page * preview.page_size, preview.total_rows))} of{' '}
                  {formatNumber(preview.total_rows)}
                </CardDescription>
              </div>
              <div className="flex items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={preview.page <= 1 || previewLoading}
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
                  disabled={preview.page >= preview.total_pages || previewLoading}
                  onClick={() => void changePage(preview.page + 1)}
                >
                  Next
                </Button>
              </div>
            </CardHeader>
            <CardContent>
              {previewLoading ? (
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

          <p className="text-center text-[11px] text-muted-foreground">
            Ready to fix gaps and inconsistent formats?{' '}
            <Link to="/cleaning" className="font-semibold text-primary hover:underline">
              Open Data cleaning
            </Link>{' '}
            — every change is reversible.
          </p>
        </>
      )}
    </div>
  )
}
