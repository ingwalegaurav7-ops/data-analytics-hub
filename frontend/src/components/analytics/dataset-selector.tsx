import { Link } from 'react-router-dom'
import { Clock3, Database, History, UploadCloud } from 'lucide-react'

import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { useAnalytics } from '@/context/analytics-context'
import { formatAnalysisTime } from '@/lib/format'
import { cn } from '@/lib/utils'

export function DatasetSelector({
  showVersion = true,
  analyzedAt = null,
  analyzing = false,
  failed = false,
}: {
  showVersion?: boolean
  /** Timestamp of the calculation shown on this page, when it has one. */
  analyzedAt?: string | null
  analyzing?: boolean
  failed?: boolean
}) {
  const {
    datasets,
    selectedId,
    selectDataset,
    version,
    setVersion,
    catalog,
    query,
    queryLoading,
    mapping,
    sessionExpired,
  } = useAnalytics()

  if (!datasets.length) {
    return (
      <Button asChild size="sm" variant="outline">
        <Link to="/upload">
          <UploadCloud className="size-4" /> Upload data
        </Link>
      </Button>
    )
  }

  const cleaningSteps = catalog?.dataset.cleaning_steps ?? 0

  return (
    <div className="flex flex-wrap items-center gap-2">
      <label className="relative">
        <span className="sr-only">Choose uploaded dataset</span>
        <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground">
          <Database className="size-3.5" />
        </span>
        <select
          value={selectedId ?? ''}
          onChange={(event) => selectDataset(event.target.value || null)}
          className="h-8 max-w-[15rem] rounded-lg border border-input bg-card pl-8 pr-7 text-[12px] font-medium text-slate-800"
        >
          {datasets.map((dataset) => (
            <option key={dataset.id} value={dataset.id}>
              {dataset.filename}
            </option>
          ))}
        </select>
      </label>

      {showVersion && (
        <div
          className="inline-flex h-8 rounded-lg border border-border bg-secondary/50 p-0.5"
          role="group"
          aria-label="Choose data version"
        >
          {(
            [
              { value: 'cleaned' as const, label: cleaningSteps ? 'Cleaned' : 'Current' },
              { value: 'original' as const, label: 'Original' },
            ] as const
          ).map((item) => (
            <button
              key={item.value}
              type="button"
              onClick={() => setVersion(item.value)}
              className={cn(
                'rounded-md px-2.5 text-[11.5px] font-semibold transition-colors',
                version === item.value
                  ? 'bg-card text-primary shadow-sm'
                  : 'text-muted-foreground hover:text-slate-900',
              )}
              aria-pressed={version === item.value}
            >
              {item.label}
            </button>
          ))}
        </div>
      )}

      <Badge variant="success" className="h-8">
        {sessionExpired ? 'Dataset unavailable' : 'Saved data'}
      </Badge>

      <span
        className={cn(
          'inline-flex items-center gap-1 whitespace-nowrap text-[11px]',
          failed ? 'text-red-700' : 'text-muted-foreground',
        )}
      >
        <Clock3 className="size-3" />
        {failed
          ? 'Analysis failed'
          : (analyzedAt ?? query?.generated_at)
            ? `Analyzed ${formatAnalysisTime(analyzedAt ?? query!.generated_at)}`
            : queryLoading || analyzing
              ? 'Analysing…'
              : catalog
                ? 'Awaiting analysis'
                : 'Not analysed yet'}
      </span>

      {query && (
        <span className="hidden items-center gap-1 text-[11px] text-muted-foreground lg:inline-flex">
          <History className="size-3" />
          {query.filtered_rows.toLocaleString('en-IN')} of{' '}
          {query.total_rows.toLocaleString('en-IN')} rows
        </span>
      )}

      {!mapping && selectedId && (
        <span className="text-[11px] text-amber-700">Mapping not confirmed</span>
      )}
    </div>
  )
}
