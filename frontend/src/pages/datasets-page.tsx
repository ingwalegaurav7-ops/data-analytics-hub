import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import {
  AlertTriangle,
  BarChart3,
  Bot,
  CheckCircle2,
  Database,
  FileSpreadsheet,
  Loader2,
  RefreshCw,
  Rows3,
  Sparkles,
  Trash2,
  UploadCloud,
} from 'lucide-react'

import { PageHeader } from '@/components/common/page-header'
import { DataPreviewTable } from '@/components/datasets/data-preview-table'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { Skeleton } from '@/components/ui/skeleton'
import { useAnalytics } from '@/context/analytics-context'
import { useNotifications } from '@/context/notification-context'
import {
  ApiError,
  deleteDataset,
  fetchDatasets,
  fetchPreview,
  type DatasetListItem,
  type PreviewPage,
} from '@/lib/api'
import { forgetDataset, rememberDataset } from '@/lib/dataset-session'
import { formatBytes, formatNumber } from '@/lib/format'
import { cn } from '@/lib/utils'

type PreviewVersion = 'original' | 'cleaned'

function uploadedLabel(value: string): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return 'Unknown date'
  return date.toLocaleString(undefined, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

function errorMessage(error: unknown): string {
  if (error instanceof ApiError) return error.message
  return 'The local dataset library could not be loaded. Is the backend running?'
}

export function DatasetsPage() {
  const navigate = useNavigate()
  const { notify } = useNotifications()
  const { selectDataset, setVersion, setDashboardMode } = useAnalytics()

  const [items, setItems] = useState<DatasetListItem[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [previewVersion, setPreviewVersion] = useState<PreviewVersion>('original')
  const [preview, setPreview] = useState<PreviewPage | null>(null)
  const [previewLoading, setPreviewLoading] = useState(false)
  const [previewError, setPreviewError] = useState<string | null>(null)
  const [page, setPage] = useState(1)
  const [deleteTarget, setDeleteTarget] = useState<DatasetListItem | null>(null)
  const [deleting, setDeleting] = useState(false)

  const selected = useMemo(
    () => items.find((item) => item.id === selectedId) ?? null,
    [items, selectedId],
  )

  const loadLibrary = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const result = await fetchDatasets()
      setItems(result.datasets)
      setSelectedId((current) =>
        current && result.datasets.some((item) => item.id === current)
          ? current
          : (result.datasets[0]?.id ?? null),
      )
    } catch (loadError) {
      const message = errorMessage(loadError)
      setError(message)
      notify({
        type: 'error',
        title: 'Dataset library unavailable',
        message,
        dedupeKey: 'datasets-load-error',
      })
    } finally {
      setLoading(false)
    }
  }, [notify])

  useEffect(() => {
    void loadLibrary()
  }, [loadLibrary])

  useEffect(() => {
    if (!selected) {
      setPreview(null)
      setPreviewError(null)
      return
    }

    setPage(1)
    setPreviewVersion(selected.has_cleaned ? 'cleaned' : 'original')
  }, [selectedId, selected])

  useEffect(() => {
    if (!selectedId) {
      setPreview(null)
      setPreviewLoading(false)
      return
    }

    let cancelled = false
    setPreviewLoading(true)
    setPreviewError(null)
    fetchPreview(selectedId, page, 20, previewVersion)
      .then((result) => {
        if (!cancelled) setPreview(result)
      })
      .catch((previewFailure: unknown) => {
        if (cancelled) return
        const message = errorMessage(previewFailure)
        setPreviewError(message)
        setPreview(null)
        if (previewFailure instanceof ApiError && previewFailure.status === 404) {
          forgetDataset(selectedId)
          setItems((current) => current.filter((item) => item.id !== selectedId))
          setSelectedId(null)
          notify({
            type: 'warning',
            title: 'Dataset was removed',
            message: 'It is no longer in the local library. The list has been refreshed.',
            dedupeKey: 'dataset-preview-missing',
          })
        }
      })
      .finally(() => {
        if (!cancelled) setPreviewLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [selectedId, page, previewVersion, notify])

  const chooseDataset = (item: DatasetListItem) => {
    setSelectedId(item.id)
    setPage(1)
    setPreviewVersion(item.has_cleaned ? 'cleaned' : 'original')
  }

  const openDataset = (target: '/analytics' | '/assistant') => {
    if (!selected) return
    rememberDataset(selected)
    selectDataset(selected.id)
    setVersion(previewVersion)
    setDashboardMode('uploaded')
    navigate(target)
  }

  const confirmDelete = async () => {
    if (!deleteTarget || deleting) return
    const target = deleteTarget
    setDeleting(true)
    try {
      const result = await deleteDataset(target.id)
      forgetDataset(target.id)
      setDeleteTarget(null)
      setPreview(null)
      notify({
        type: 'success',
        title: 'Dataset deleted',
        message:
          result.message ??
          `${target.filename} and its saved assistant conversations were removed from this computer.`,
        dedupeKey: 'dataset-deleted',
      })
      await loadLibrary()
    } catch (deleteError) {
      const message = errorMessage(deleteError)
      notify({
        type: 'error',
        title: 'Dataset could not be deleted',
        message,
        dedupeKey: 'dataset-delete-error',
      })
    } finally {
      setDeleting(false)
    }
  }

  const totalBytes = items.reduce((sum, item) => sum + item.size_bytes, 0)
  const cleanedCount = items.filter((item) => item.has_cleaned).length

  return (
    <div className="page-container space-y-5">
      <PageHeader
        title="Datasets"
        description="Your saved CSV and Excel files, stored locally on this backend. Open any file in Analytics or the AI Assistant, switch between the original upload and cleaned data, or delete it permanently."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" size="sm" onClick={() => void loadLibrary()} disabled={loading}>
              <RefreshCw className={cn('size-4', loading && 'animate-spin')} />
              Refresh
            </Button>
            <Button asChild size="sm">
              <Link to="/upload">
                <UploadCloud className="size-4" /> Upload data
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
          <span className="flex-1">{error}</span>
          <Button variant="outline" size="sm" onClick={() => void loadLibrary()}>
            Try again
          </Button>
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-3">
        {[
          { label: 'Saved datasets', value: formatNumber(items.length), icon: Database },
          { label: 'Local storage used', value: formatBytes(totalBytes), icon: FileSpreadsheet },
          { label: 'With cleaning applied', value: formatNumber(cleanedCount), icon: Sparkles },
        ].map((stat) => (
          <Card key={stat.label}>
            <CardContent className="flex items-center gap-3 p-4">
              <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-primary-soft text-primary">
                <stat.icon className="size-4" />
              </span>
              <div className="min-w-0">
                <p className="text-[10.5px] font-semibold uppercase tracking-wide text-muted-foreground">
                  {stat.label}
                </p>
                <p className="mt-0.5 text-lg font-semibold tabular-nums text-slate-900">
                  {stat.value}
                </p>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      {loading && !items.length ? (
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
          <Skeleton className="h-80 rounded-xl" />
          <Skeleton className="h-80 rounded-xl" />
        </div>
      ) : items.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center px-6 py-12 text-center">
            <span className="grid size-12 place-items-center rounded-2xl bg-primary-soft text-primary">
              <Database className="size-6" />
            </span>
            <h3 className="mt-3 text-base font-semibold text-slate-900">No saved datasets yet</h3>
            <p className="mt-1.5 max-w-md text-[12.5px] leading-relaxed text-muted-foreground">
              Upload a CSV or Excel file once and it will stay in this local library — across
              refreshes and backend restarts — until you delete it.
            </p>
            <Button asChild size="sm" className="mt-4">
              <Link to="/upload">
                <UploadCloud className="size-4" /> Upload your first file
              </Link>
            </Button>
          </CardContent>
        </Card>
      ) : (
        <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
          <Card className="overflow-hidden">
            <CardHeader className="border-b border-border/70 pb-3">
              <CardTitle>Saved files</CardTitle>
              <CardDescription>
                Select a file to preview it. Cleaning status and row counts are saved with it.
              </CardDescription>
            </CardHeader>
            <CardContent className="p-0">
              <div className="overflow-x-auto">
                <table className="min-w-full border-collapse text-left text-[12px]">
                  <thead className="bg-secondary/60">
                    <tr>
                      <th className="border-b border-border px-4 py-2.5 text-[10.5px] font-semibold uppercase tracking-wide text-muted-foreground">
                        File
                      </th>
                      <th className="border-b border-border px-3 py-2.5 text-[10.5px] font-semibold uppercase tracking-wide text-muted-foreground">
                        Size
                      </th>
                      <th className="border-b border-border px-3 py-2.5 text-[10.5px] font-semibold uppercase tracking-wide text-muted-foreground">
                        Rows × columns
                      </th>
                      <th className="border-b border-border px-3 py-2.5 text-[10.5px] font-semibold uppercase tracking-wide text-muted-foreground">
                        Status
                      </th>
                      <th className="border-b border-border px-4 py-2.5 text-right text-[10.5px] font-semibold uppercase tracking-wide text-muted-foreground">
                        Actions
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {items.map((item) => {
                      const active = item.id === selectedId
                      return (
                        <tr
                          key={item.id}
                          className={cn(
                            'border-b border-border/60 last:border-b-0',
                            active ? 'bg-primary-soft/45' : 'hover:bg-secondary/30',
                          )}
                        >
                          <td className="px-4 py-3 align-top">
                            <button
                              type="button"
                              onClick={() => chooseDataset(item)}
                              className="flex max-w-[18rem] items-start gap-2 text-left"
                              aria-pressed={active}
                            >
                              <span className="mt-0.5 grid size-7 shrink-0 place-items-center rounded-md bg-card text-primary ring-1 ring-border/70">
                                <FileSpreadsheet className="size-3.5" />
                              </span>
                              <span className="min-w-0">
                                <span className="block truncate font-semibold text-slate-900">
                                  {item.filename}
                                </span>
                                <span className="mt-0.5 block text-[10.5px] text-muted-foreground">
                                  {item.file_type} · uploaded {uploadedLabel(item.uploaded_at)}
                                </span>
                              </span>
                            </button>
                          </td>
                          <td className="whitespace-nowrap px-3 py-3 align-top tabular-nums text-slate-700">
                            {formatBytes(item.size_bytes)}
                          </td>
                          <td className="whitespace-nowrap px-3 py-3 align-top tabular-nums text-slate-700">
                            {formatNumber(item.rows)} × {formatNumber(item.columns)}
                          </td>
                          <td className="px-3 py-3 align-top">
                            {item.has_cleaned ? (
                              <Badge variant="success">
                                <CheckCircle2 className="size-3" /> Cleaned
                              </Badge>
                            ) : (
                              <Badge variant="secondary">Original only</Badge>
                            )}
                          </td>
                          <td className="px-4 py-3 align-top">
                            <div className="flex items-center justify-end gap-1">
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon-sm"
                                aria-label={`Open ${item.filename} in Analytics`}
                                title="Open in Analytics"
                                onClick={() => {
                                  chooseDataset(item)
                                  rememberDataset(item)
                                  selectDataset(item.id)
                                  setVersion(
                                    item.has_cleaned ? 'cleaned' : 'original',
                                  )
                                  setDashboardMode('uploaded')
                                  navigate('/analytics')
                                }}
                              >
                                <BarChart3 className="size-3.5" />
                              </Button>
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon-sm"
                                aria-label={`Ask about ${item.filename} in the AI Assistant`}
                                title="Open in AI Assistant"
                                onClick={() => {
                                  chooseDataset(item)
                                  rememberDataset(item)
                                  selectDataset(item.id)
                                  setVersion(
                                    item.has_cleaned ? 'cleaned' : 'original',
                                  )
                                  setDashboardMode('uploaded')
                                  navigate('/assistant')
                                }}
                              >
                                <Bot className="size-3.5" />
                              </Button>
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon-sm"
                                aria-label={`Delete ${item.filename}`}
                                title="Delete permanently"
                                className="text-red-700 hover:bg-red-50 hover:text-red-800"
                                onClick={() => setDeleteTarget(item)}
                              >
                                <Trash2 className="size-3.5" />
                              </Button>
                            </div>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            </CardContent>
          </Card>

          <Card className="overflow-hidden">
            {selected ? (
              <>
                <CardHeader className="border-b border-border/70 pb-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <CardTitle className="truncate">{selected.filename}</CardTitle>
                      <CardDescription className="mt-1">
                        {selected.file_type} · {formatBytes(selected.size_bytes)} · uploaded{' '}
                        {uploadedLabel(selected.uploaded_at)}
                      </CardDescription>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      <Button
                        type="button"
                        size="sm"
                        variant={previewVersion === 'original' ? 'default' : 'outline'}
                        onClick={() => {
                          setPreviewVersion('original')
                          setPage(1)
                        }}
                      >
                        Original
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant={previewVersion === 'cleaned' ? 'default' : 'outline'}
                        onClick={() => {
                          setPreviewVersion('cleaned')
                          setPage(1)
                        }}
                        disabled={!selected.has_cleaned}
                        title={
                          selected.has_cleaned
                            ? 'Preview the cleaned data'
                            : 'No cleaning steps have been applied'
                        }
                      >
                        Cleaned
                      </Button>
                    </div>
                  </div>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    <Badge variant="secondary">
                      <Rows3 className="size-3" /> {formatNumber(selected.rows)} rows ×{' '}
                      {formatNumber(selected.columns)} columns
                    </Badge>
                    {selected.has_cleaned && (
                      <Badge variant="info">
                        {selected.cleaning_steps} step
                        {selected.cleaning_steps === 1 ? '' : 's'} saved
                      </Badge>
                    )}
                    {!selected.has_cleaned && (
                      <Badge variant="secondary">
                        Original: {formatNumber(selected.original_rows)} rows
                      </Badge>
                    )}
                  </div>
                </CardHeader>
                <CardContent className="space-y-3 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-[11px] text-muted-foreground">
                      {previewVersion === 'original'
                        ? 'Previewing the file exactly as uploaded.'
                        : 'Previewing the saved cleaning result.'}
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      <Button size="sm" onClick={() => openDataset('/analytics')}>
                        <BarChart3 className="size-3.5" /> Open Analytics
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => openDataset('/assistant')}
                      >
                        <Bot className="size-3.5" /> Ask Assistant
                      </Button>
                    </div>
                  </div>

                  {previewLoading ? (
                    <div className="space-y-2">
                      {Array.from({ length: 7 }).map((_, index) => (
                        <Skeleton key={index} className="h-8 w-full" />
                      ))}
                    </div>
                  ) : previewError ? (
                    <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50/70 p-3 text-[12px] text-red-900">
                      <AlertTriangle className="mt-0.5 size-4 shrink-0" />
                      {previewError}
                    </div>
                  ) : preview ? (
                    <>
                      <DataPreviewTable preview={preview} />
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-[10.5px] tabular-nums text-muted-foreground">
                          Showing rows{' '}
                          {formatNumber((preview.page - 1) * preview.page_size + 1)}–
                          {formatNumber(
                            Math.min(preview.page * preview.page_size, preview.total_rows),
                          )}{' '}
                          of {formatNumber(preview.total_rows)}
                        </p>
                        <div className="flex items-center gap-1.5">
                          <Button
                            variant="outline"
                            size="sm"
                            disabled={preview.page <= 1 || previewLoading}
                            onClick={() => setPage((current) => Math.max(1, current - 1))}
                          >
                            Previous
                          </Button>
                          <span className="text-[11px] tabular-nums text-muted-foreground">
                            {preview.page} / {Math.max(1, preview.total_pages)}
                          </span>
                          <Button
                            variant="outline"
                            size="sm"
                            disabled={
                              preview.page >= preview.total_pages || previewLoading
                            }
                            onClick={() => setPage((current) => current + 1)}
                          >
                            Next
                          </Button>
                        </div>
                      </div>
                    </>
                  ) : (
                    <div className="flex items-center gap-2 rounded-lg border border-border/70 p-4 text-[12px] text-muted-foreground">
                      <Loader2 className="size-4 animate-spin" /> Loading preview…
                    </div>
                  )}
                </CardContent>
              </>
            ) : (
              <CardContent className="flex min-h-80 flex-col items-center justify-center px-6 py-10 text-center">
                <Database className="size-7 text-muted-foreground" />
                <p className="mt-2 text-[13px] font-semibold text-slate-900">
                  Select a saved file
                </p>
                <p className="mt-1 max-w-xs text-[11.5px] text-muted-foreground">
                  Its first rows, versions and next actions will appear here.
                </p>
              </CardContent>
            )}
          </Card>
        </div>
      )}

      <p className="text-center text-[10.5px] leading-relaxed text-muted-foreground">
        Files are stored locally under the backend data folder. Deleting a dataset also deletes its
        saved AI Assistant conversations; cleaning an export never changes the original upload.
      </p>

      <ConfirmDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => !open && !deleting && setDeleteTarget(null)}
        title="Delete this dataset permanently?"
        description="This removes the original file, the cleaned copy, all cleaning history and every saved assistant conversation for both versions. It cannot be undone."
        confirmLabel="Delete dataset"
        pending={deleting}
        details={
          deleteTarget ? (
            <div className="rounded-lg border border-border/70 bg-secondary/30 px-3 py-2 text-[12px]">
              <p className="font-semibold text-slate-900">{deleteTarget.filename}</p>
              <p className="mt-0.5 text-[10.5px] text-muted-foreground">
                {formatNumber(deleteTarget.rows)} rows × {formatNumber(deleteTarget.columns)}{' '}
                columns · {formatBytes(deleteTarget.size_bytes)}
              </p>
            </div>
          ) : null
        }
        onConfirm={() => void confirmDelete()}
      />
    </div>
  )
}
