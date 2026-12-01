import { useState } from 'react'
import {
  Bookmark,
  Copy,
  FolderOpen,
  Pencil,
  Trash2,
} from 'lucide-react'

import { ChartNameDialog } from '@/components/analytics/chart-name-dialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import type { Aggregation, ChartSpec } from '@/lib/analytics'
import { formatColumnLabel, formatShortDate } from '@/lib/format'
import {
  chartTypeLabel,
  isSavedChartCompatible,
  savedFilterCount,
  type SavedChartSchemaColumn,
  type SavedChartView,
} from '@/lib/saved-charts'
import { cn } from '@/lib/utils'

const AGGREGATION_LABELS: Record<Aggregation, string> = {
  sum: 'Sum',
  avg: 'Average',
  count: 'Count rows',
  min: 'Minimum',
  max: 'Maximum',
}

const SORT_LABELS: Record<ChartSpec['sort'], string> = {
  value_desc: 'Largest first',
  value_asc: 'Smallest first',
  label_asc: 'Label A–Z',
  label_desc: 'Label Z–A',
}

function measureLabel(value: string | null): string {
  if (!value) return 'Rows'
  if (value === '__revenue__') return 'Revenue'
  if (value === '__profit__') return 'Profit'
  if (value === '__price__') return 'Price'
  if (value === '__cost__') return 'Cost'
  if (value === '__count__') return 'Row count'
  return formatColumnLabel(value)
}

function compatibilityNote(
  compatible: boolean,
  originalLoaded: boolean,
  hasCurrentDataset: boolean,
): string {
  if (!hasCurrentDataset) {
    return 'Select a dataset with the same columns, or upload one again, to reopen this view.'
  }
  if (!compatible && originalLoaded) {
    return 'The original dataset is loaded but not selected. Select it and confirm its mappings to open this view.'
  }
  if (!compatible) {
    return 'The original dataset is unavailable. Upload a dataset with the same columns to open this view.'
  }
  if (!originalLoaded) {
    return 'The original upload is no longer available. This view can open on the compatible dataset you have selected.'
  }
  return ''
}

function SavedChartCard({
  view,
  currentSchema,
  currentDatasetId,
  loadedDatasetIds,
  onOpen,
  onRename,
  onDuplicate,
  onDelete,
}: {
  view: SavedChartView
  currentSchema: SavedChartSchemaColumn[] | null
  currentDatasetId: string | null
  loadedDatasetIds: string[]
  onOpen: () => void
  onRename: () => void
  onDuplicate: () => void
  onDelete: () => void
}) {
  const compatible = isSavedChartCompatible(view, currentSchema)
  const originalLoaded = loadedDatasetIds.includes(view.datasetId)
  const originalSelected = currentDatasetId === view.datasetId
  const note = compatibilityNote(compatible, originalLoaded, Boolean(currentSchema))
  const columns = view.schema.map((column) => formatColumnLabel(column.name))

  return (
    <article
      className={cn(
        'flex min-w-0 flex-col rounded-xl border p-3.5',
        compatible ? 'border-primary/20 bg-primary-soft/15' : 'border-border bg-card',
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="truncate text-[12.5px] font-semibold text-slate-900" title={view.name}>
            {view.name}
          </h3>
          <p className="mt-0.5 truncate text-[10.5px] text-muted-foreground" title={view.datasetName}>
            {view.datasetName} · saved {formatShortDate(new Date(view.updatedAt).toISOString())}
          </p>
        </div>
        <Badge
          variant={compatible ? 'success' : 'warning'}
          className="h-5 shrink-0 px-1.5 text-[9.5px]"
        >
          {compatible
            ? originalSelected
              ? 'Compatible'
              : 'Compatible dataset'
            : originalLoaded
              ? 'Not selected'
              : 'Needs dataset'}
        </Badge>
      </div>

      <div className="mt-2 space-y-1 text-[11px] text-slate-700">
        <p className="font-medium">
          {chartTypeLabel(view.spec.type)} · {formatColumnLabel(view.spec.x ?? 'x')} →{' '}
          {view.spec.type === 'histogram' ? 'Row count' : measureLabel(view.spec.y)}
        </p>
        <p className="text-[10.5px] text-muted-foreground">
          {AGGREGATION_LABELS[view.spec.aggregation]} · {SORT_LABELS[view.spec.sort]} · Top{' '}
          {view.spec.limit} · {savedFilterCount(view.filters)} filter
          {savedFilterCount(view.filters) === 1 ? '' : 's'}
        </p>
        <p className="truncate text-[10px] text-muted-foreground" title={columns.join(', ')}>
          Requires {columns.length} columns: {columns.slice(0, 3).join(', ')}
          {columns.length > 3 ? '…' : ''}
        </p>
      </div>

      {note && (
        <p
          className={cn(
            'mt-2 rounded-md px-2 py-1 text-[10px] leading-snug',
            compatible
              ? 'border border-emerald-200/70 bg-emerald-50/60 text-emerald-900'
              : 'border border-amber-200 bg-amber-50/70 text-amber-900',
          )}
        >
          {note}
        </p>
      )}

      <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-border/60 pt-2.5">
        <Button
          type="button"
          size="sm"
          variant={compatible ? 'default' : 'outline'}
          className="h-7 px-2.5 text-[11px]"
          disabled={!compatible}
          onClick={onOpen}
          title={
            compatible
              ? `Open ${view.name}`
              : 'This saved view needs a dataset with a compatible schema.'
          }
        >
          <FolderOpen className="size-3.5" /> Open
        </Button>
        <Button
          type="button"
          size="icon-sm"
          variant="ghost"
          onClick={onRename}
          title={`Rename ${view.name}`}
          aria-label={`Rename ${view.name}`}
        >
          <Pencil className="size-3.5" />
        </Button>
        <Button
          type="button"
          size="icon-sm"
          variant="ghost"
          onClick={onDuplicate}
          title={`Duplicate ${view.name}`}
          aria-label={`Duplicate ${view.name}`}
        >
          <Copy className="size-3.5" />
        </Button>
        <Button
          type="button"
          size="icon-sm"
          variant="ghost"
          className="ml-auto text-red-600 hover:bg-red-50 hover:text-red-700"
          onClick={onDelete}
          title={`Delete ${view.name}`}
          aria-label={`Delete ${view.name}`}
        >
          <Trash2 className="size-3.5" />
        </Button>
      </div>
    </article>
  )
}

export function SavedChartsPanel({
  views,
  currentSchema,
  currentDatasetId,
  loadedDatasetIds,
  onOpen,
  onRename,
  onDuplicate,
  onDelete,
}: {
  views: SavedChartView[]
  currentSchema: SavedChartSchemaColumn[] | null
  currentDatasetId: string | null
  loadedDatasetIds: string[]
  onOpen: (view: SavedChartView) => void
  onRename: (id: string, name: string) => void
  onDuplicate: (id: string) => void
  onDelete: (id: string) => void
}) {
  const [renaming, setRenaming] = useState<SavedChartView | null>(null)
  const [deleting, setDeleting] = useState<SavedChartView | null>(null)

  return (
    <>
      <Card id="saved-charts" data-tour="saved-charts" className="border-primary/15">
        <CardHeader className="flex-row flex-wrap items-start justify-between gap-2">
          <div>
            <CardTitle className="flex items-center gap-2 text-[14px]">
              <Bookmark className="size-4 text-primary" /> Saved Charts
              {views.length > 0 && (
                <Badge variant="secondary" className="h-5 px-1.5 text-[10px]">
                  {views.length}
                </Badge>
              )}
            </CardTitle>
            <CardDescription>
              Chart settings and filters saved in this browser only. Dataset rows are never stored.
            </CardDescription>
          </div>
        </CardHeader>
        <CardContent>
          {views.length === 0 ? (
            <div className="rounded-lg border border-dashed border-border px-4 py-7 text-center">
              <p className="text-[12px] font-medium text-slate-800">No saved chart views yet</p>
              <p className="mt-1 text-[11px] text-muted-foreground">
                Build a chart, then use <span className="font-semibold">Save chart</span> beside
                the Chart builder to keep its settings and filters.
              </p>
            </div>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {views.map((view) => (
                <SavedChartCard
                  key={view.id}
                  view={view}
                  currentSchema={currentSchema}
                  currentDatasetId={currentDatasetId}
                  loadedDatasetIds={loadedDatasetIds}
                  onOpen={() => onOpen(view)}
                  onRename={() => setRenaming(view)}
                  onDuplicate={() => onDuplicate(view.id)}
                  onDelete={() => setDeleting(view)}
                />
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <ChartNameDialog
        open={renaming !== null}
        onOpenChange={(open) => {
          if (!open) setRenaming(null)
        }}
        title="Rename chart view"
        description="Only the saved view's name changes. Its chart settings, filters and dataset are untouched."
        initialName={renaming?.name ?? ''}
        submitLabel="Rename"
        onSubmit={(name) => {
          if (renaming) onRename(renaming.id, name)
          setRenaming(null)
        }}
      />

      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => {
          if (!open) setDeleting(null)
        }}
        title="Delete saved chart view?"
        description="This removes the saved chart settings and filters from this browser. Your uploaded dataset and dashboard are unchanged."
        confirmLabel="Delete view"
        details={
          deleting ? (
            <p className="rounded-lg border border-border bg-secondary/40 px-3 py-2 text-[12px] font-medium text-slate-800">
              {deleting.name}
            </p>
          ) : null
        }
        onConfirm={() => {
          if (deleting) onDelete(deleting.id)
          setDeleting(null)
        }}
      />
    </>
  )
}
