import { useEffect, useMemo, useState } from 'react'
import { AlertTriangle, ArrowDown, ArrowUp, ArrowUpDown, Loader2 } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { useAnalytics } from '@/context/analytics-context'
import { useNotifications } from '@/context/notification-context'
import { fetchAnalyticsTable, type AnalyticsTable } from '@/lib/analytics'
import { ApiError } from '@/lib/api'
import { formatMoney, formatNumber } from '@/lib/format'
import { cn } from '@/lib/utils'

const PAGE_SIZE = 25

export function AnalyticsDataTable({ compact = false }: { compact?: boolean }) {
  const { notify } = useNotifications()
  const {
    selectedId,
    version,
    mapping,
    filters,
    catalog,
    query,
    mappingConfirmed,
  } = useAnalytics()
  const [table, setTable] = useState<AnalyticsTable | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [page, setPage] = useState(1)
  const [sortBy, setSortBy] = useState<string | null>(null)
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc')

  const currency = query?.currency ?? mapping?.currency ?? null

  useEffect(() => {
    setPage(1)
  }, [selectedId, version, mapping, filters])

  useEffect(() => {
    if (!selectedId || !mapping || !mappingConfirmed) return
    let cancelled = false
    setLoading(true)
    setError(null)
    fetchAnalyticsTable(
      selectedId,
      version,
      mapping,
      filters,
      page,
      PAGE_SIZE,
      sortBy,
      sortDir,
    )
      .then((result) => {
        if (!cancelled) setTable(result)
      })
      .catch((failure: unknown) => {
        if (!cancelled) {
          const message =
            failure instanceof ApiError
              ? failure.message
              : 'The filtered table could not be loaded.'
          setError(message)
          notify({
            type: 'error',
            title: 'Filtered table could not load',
            message,
            dedupeKey: 'analytics-table-error',
          })
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [selectedId, version, mapping, filters, mappingConfirmed, page, sortBy, sortDir, notify])

  const monetaryColumns = useMemo(() => {
    if (!mapping) return new Set<string>()
    return new Set(
      [mapping.revenue, mapping.price, mapping.cost, mapping.profit].filter(
        (name): name is string => Boolean(name),
      ),
    )
  }, [mapping])

  const changeSort = (column: string) => {
    if (sortBy === column) {
      setSortDir((current) => (current === 'asc' ? 'desc' : 'asc'))
    } else {
      setSortBy(column)
      setSortDir('asc')
    }
  }

  if (!mappingConfirmed || !mapping) return null

  return (
    <div data-tour="data-table" className="space-y-3">
      {error && (
        <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[11.5px] text-red-900">
          <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
          {error}
        </div>
      )}

      <div className="relative overflow-x-auto rounded-lg border border-border/70">
        {loading && !table ? (
          <div className="space-y-2 p-3">
            {Array.from({ length: 8 }).map((_, index) => (
              <Skeleton key={index} className="h-7 w-full" />
            ))}
          </div>
        ) : table && table.rows.length ? (
          <table className="w-full min-w-[720px] border-collapse text-left">
            <thead className="bg-secondary/50">
              <tr className="text-[10.5px] uppercase tracking-wide text-muted-foreground">
                {table.columns.map((column) => (
                  <th key={column.name} scope="col" className="whitespace-nowrap px-3 py-2 font-semibold">
                    <button
                      type="button"
                      onClick={() => changeSort(column.name)}
                      className="inline-flex items-center gap-1 hover:text-slate-900"
                      title={`Sort by ${column.name}`}
                    >
                      {column.name}
                      {sortBy === column.name ? (
                        sortDir === 'asc' ? (
                          <ArrowUp className="size-3" />
                        ) : (
                          <ArrowDown className="size-3" />
                        )
                      ) : (
                        <ArrowUpDown className="size-3 opacity-40" />
                      )}
                    </button>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-border/60">
              {table.rows.map((row, rowIndex) => (
                <tr key={rowIndex} className="text-[11.5px] hover:bg-secondary/30">
                  {row.map((value, index) => {
                    const column = table.columns[index]
                    const money =
                      column &&
                      monetaryColumns.has(column.name) &&
                      value !== null &&
                      Number.isFinite(Number(String(value).replaceAll(',', '')))
                    return (
                      <td
                        key={`${rowIndex}-${index}`}
                        className={cn(
                          'max-w-[18rem] truncate whitespace-nowrap px-3 py-1.5 text-slate-700',
                          column?.kind === 'numeric' && 'text-right tabular-nums',
                        )}
                        title={value ?? ''}
                      >
                        {value === null ? (
                          <span className="text-slate-300">—</span>
                        ) : money ? (
                          formatMoney(Number(String(value).replaceAll(',', '')), currency)
                        ) : (
                          value
                        )}
                      </td>
                    )
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <div className="px-4 py-10 text-center">
            <p className="text-[12.5px] font-semibold text-slate-700">No rows match these filters</p>
            <p className="mt-1 text-[11px] text-muted-foreground">
              Clear a filter or choose a different date range.
            </p>
          </div>
        )}
      </div>

      {table && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-[11px] text-muted-foreground">
            Showing{' '}
            {table.total_rows
              ? formatNumber((table.page - 1) * table.page_size + 1)
              : 0}
            –{formatNumber(Math.min(table.page * table.page_size, table.total_rows))} of{' '}
            {formatNumber(table.total_rows)} filtered rows
            {!compact && catalog && ` · ${catalog.dataset.version_label}`}
          </p>
          <div className="flex items-center gap-2">
            {loading && <Loader2 className="size-3.5 animate-spin text-primary" />}
            <Button
              variant="outline"
              size="sm"
              disabled={table.page <= 1 || loading}
              onClick={() => setPage((current) => Math.max(1, current - 1))}
            >
              Previous
            </Button>
            <span className="text-[11px] tabular-nums text-muted-foreground">
              Page {table.page} of {table.total_pages}
            </span>
            <Button
              variant="outline"
              size="sm"
              disabled={table.page >= table.total_pages || loading}
              onClick={() => setPage((current) => current + 1)}
            >
              Next
            </Button>
          </div>
        </div>
      )}
    </div>
  )
}
