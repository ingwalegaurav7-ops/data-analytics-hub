import { useState } from 'react'
import { CalendarRange, ChevronDown, Filter, Search, X } from 'lucide-react'

import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { useAnalytics } from '@/context/analytics-context'
import { useNotifications } from '@/context/notification-context'
import type {
  AnalyticsFilters,
  FilterOptions,
  NumericFilter,
} from '@/lib/analytics'
import { formatColumnLabel, formatNumber } from '@/lib/format'
import { cn } from '@/lib/utils'

function pluralize(label: string) {
  if (/[^aeiou]y$/i.test(label)) return `${label.slice(0, -1)}ies`
  if (/(s|x|z|ch|sh)$/i.test(label)) return `${label}es`
  return `${label}s`
}

function withCategory(
  filters: AnalyticsFilters,
  column: string,
  values: string[],
): AnalyticsFilters {
  const next = filters.categories.filter((item) => item.column !== column)
  if (values.length) next.push({ column, values })
  return { ...filters, categories: next }
}

function withNumeric(
  filters: AnalyticsFilters,
  column: string,
  min: number | null,
  max: number | null,
): AnalyticsFilters {
  const next = filters.numeric.filter((item) => item.column !== column)
  if (min !== null || max !== null) next.push({ column, min, max })
  return { ...filters, numeric: next }
}

function CategoryGroup({
  option,
  filters,
  onChange,
}: {
  option: FilterOptions['categories'][number]
  filters: AnalyticsFilters
  onChange: (next: AnalyticsFilters) => void
}) {
  const [search, setSearch] = useState('')
  const selected = filters.categories.find((item) => item.column === option.column)?.values ?? []
  const visible = option.values.filter((item) =>
    item.value.toLowerCase().includes(search.trim().toLowerCase()),
  )
  const active = selected.length > 0
  const label = formatColumnLabel(option.column)
  const optionCount = `${option.values.length}${option.truncated ? '+' : ''}`
  const allLabel = `All ${pluralize(label)} (${optionCount} ${
    option.values.length === 1 && !option.truncated ? 'option' : 'options'
  })`
  const selectedValues = selected.map((value) => ({
    value,
    count: option.values.find((item) => item.value === value)?.count,
  }))
  const selectedTitle = selectedValues
    .map((item) =>
      item.count === undefined ? item.value : `${item.value} (${formatNumber(item.count)})`,
    )
    .join(', ')

  const toggle = (value: string) => {
    const next = selected.includes(value)
      ? selected.filter((item) => item !== value)
      : [...selected, value]
    onChange(withCategory(filters, option.column, next))
  }

  return (
    <details
      className={cn(
        'group rounded-lg border',
        active ? 'border-primary/35 bg-primary-soft/20' : 'border-border bg-card',
      )}
    >
      <summary
        className="flex cursor-pointer list-none items-start gap-2 px-3 py-2"
        title={active ? selectedTitle : allLabel}
      >
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="truncate text-[12px] font-semibold text-slate-900">{label}</span>
            {active && (
              <Badge variant="secondary" className="h-5 px-1.5 text-[10px]">
                {selected.length} selected
              </Badge>
            )}
          </div>
          {active ? (
            <div className="mt-1 flex flex-wrap gap-1">
              {selectedValues.slice(0, 2).map((item) => (
                <span
                  key={item.value}
                  className="inline-flex max-w-full items-center gap-1 rounded border border-primary/25 bg-card px-1.5 py-0.5 text-[10px] text-primary"
                >
                  <span className="max-w-[9rem] truncate">{item.value}</span>
                  {item.count !== undefined && (
                    <span className="shrink-0 tabular-nums text-muted-foreground">
                      {formatNumber(item.count)}
                    </span>
                  )}
                </span>
              ))}
              {selected.length > 2 && (
                <span className="inline-flex items-center rounded border border-border bg-secondary px-1.5 py-0.5 text-[10px] text-muted-foreground">
                  +{selected.length - 2} more
                </span>
              )}
            </div>
          ) : (
            <p className="mt-0.5 truncate text-[10.5px] text-muted-foreground">{allLabel}</p>
          )}
        </div>
        <ChevronDown className="mt-0.5 size-3.5 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" />
      </summary>
      <div className="border-t border-border/70 p-2.5">
        <label className="relative block">
          <Search className="pointer-events-none absolute left-2 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder={`Search ${label}…`}
            className="h-8 pl-7 text-[11.5px]"
            aria-label={`Search values for ${label}`}
          />
        </label>
        <div className="mt-2 max-h-40 space-y-0.5 overflow-y-auto pr-1">
          {visible.length === 0 && (
            <p className="px-1 py-2 text-[11px] text-muted-foreground">No matching values.</p>
          )}
          {visible.map((item) => {
            const checked = selected.includes(item.value)
            return (
              <label
                key={item.value}
                className={cn(
                  'flex cursor-pointer items-center gap-2 rounded-md px-1.5 py-1 text-[11.5px]',
                  checked ? 'bg-primary-soft/60 text-primary' : 'text-slate-700 hover:bg-secondary',
                )}
              >
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={() => toggle(item.value)}
                  className="size-3.5 accent-primary"
                />
                <span className="min-w-0 flex-1 truncate">{item.value}</span>
                <span className="shrink-0 text-[10px] tabular-nums text-muted-foreground">
                  {formatNumber(item.count)}
                </span>
              </label>
            )
          })}
        </div>
        {active && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="mt-1 h-7 w-full text-[11px]"
            onClick={() => onChange(withCategory(filters, option.column, []))}
          >
            Clear {label}
          </Button>
        )}
      </div>
    </details>
  )
}

function NumericRange({
  option,
  current,
  filters,
  onChange,
}: {
  option: FilterOptions['numeric'][number]
  current?: NumericFilter
  filters: AnalyticsFilters
  onChange: (next: AnalyticsFilters) => void
}) {
  const [min, setMin] = useState(current?.min != null ? String(current.min) : '')
  const [max, setMax] = useState(current?.max != null ? String(current.max) : '')
  const [error, setError] = useState<string | null>(null)
  const { notify } = useNotifications()

  const fail = (message: string) => {
    setError(message)
    notify({
      type: 'warning',
      title: 'Invalid numeric range',
      message: `${option.column}: ${message}`,
      dedupeKey: `filter-range-${option.column}-${message}`,
    })
  }

  const apply = () => {
    const parsedMin = min === '' ? null : Number(min)
    const parsedMax = max === '' ? null : Number(max)
    if (
      (parsedMin !== null && !Number.isFinite(parsedMin)) ||
      (parsedMax !== null && !Number.isFinite(parsedMax))
    ) {
      fail('Enter numbers or leave the box empty.')
      return
    }
    if (parsedMin !== null && parsedMax !== null && parsedMin > parsedMax) {
      fail('Minimum cannot be greater than maximum.')
      return
    }
    setError(null)
    onChange(withNumeric(filters, option.column, parsedMin, parsedMax))
  }

  return (
    <div className="rounded-lg border border-border bg-card p-2.5">
      <p className="truncate text-[11.5px] font-semibold text-slate-900">{option.column}</p>
      <p className="text-[10px] text-muted-foreground">
        Available {option.min.toLocaleString('en-IN')} – {option.max.toLocaleString('en-IN')}
      </p>
      <div className="mt-1.5 flex items-center gap-1.5">
        <Input
          type="number"
          value={min}
          onChange={(event) => setMin(event.target.value)}
          placeholder="Min"
          className={cn('h-8 text-[11.5px]', error && 'border-red-400')}
          aria-label={`Minimum ${option.column}`}
          aria-invalid={Boolean(error)}
        />
        <span className="text-slate-400">–</span>
        <Input
          type="number"
          value={max}
          onChange={(event) => setMax(event.target.value)}
          placeholder="Max"
          className={cn('h-8 text-[11.5px]', error && 'border-red-400')}
          aria-label={`Maximum ${option.column}`}
          aria-invalid={Boolean(error)}
        />
        <Button type="button" size="sm" variant="outline" onClick={apply}>
          Apply
        </Button>
      </div>
      {error && (
        <p role="alert" className="mt-1 text-[10.5px] text-red-700">
          {error}
        </p>
      )}
    </div>
  )
}

export function AnalyticsFiltersPanel() {
  const { query, filters, setFilters, clearFilters, queryLoading } = useAnalytics()
  const { notify } = useNotifications()
  const [dateError, setDateError] = useState<string | null>(null)
  const options = query?.filter_options
  if (!options) return null

  const activeCategories = filters.categories.flatMap((item) =>
    item.values.map((value) => ({ column: item.column, value })),
  )
  const activeCount =
    activeCategories.length + filters.numeric.length + (filters.date ? 1 : 0)
  const hasAny =
    options.date ||
    options.categories.length > 0 ||
    options.numeric.length > 0

  if (!hasAny) {
    return (
      <Card>
        <CardContent className="p-4 text-[12px] text-muted-foreground">
          No filters are available for the mapped columns in this dataset.
        </CardContent>
      </Card>
    )
  }

  return (
    <Card>
      <CardHeader className="flex-row flex-wrap items-center justify-between gap-2 pb-3">
        <CardTitle className="flex items-center gap-2 text-[14px]">
          <Filter className="size-4 text-primary" /> Filters
          {activeCount > 0 && <Badge variant="secondary">{activeCount} active</Badge>}
          {queryLoading && <span className="text-[10.5px] text-muted-foreground">Updating…</span>}
        </CardTitle>
        {activeCount > 0 && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => {
              clearFilters()
              setDateError(null)
              notify({
                type: 'info',
                title: 'Filters cleared',
                message: 'KPIs, charts and the table now show the full selected dataset version.',
                dedupeKey: 'filters-cleared',
              })
            }}
          >
            <X className="size-3.5" /> Clear all filters
          </Button>
        )}
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="grid gap-2.5 md:grid-cols-2 xl:grid-cols-3">
          {options.date && (
            <div className="rounded-lg border border-border bg-card p-2.5">
              <p className="flex items-center gap-1.5 truncate text-[11.5px] font-semibold text-slate-900">
                <CalendarRange className="size-3.5 text-primary" /> {options.date.column}
              </p>
              <p className="text-[10px] text-muted-foreground">
                Data from {options.date.min} to {options.date.max}
              </p>
              <div className="mt-1.5 flex items-center gap-1.5">
                <Input
                  type="date"
                  value={filters.date?.start ?? ''}
                  min={options.date.min}
                  max={filters.date?.end ?? options.date.max}
                  onChange={(event) => {
                    const start = event.target.value
                    const end = filters.date?.end ?? options.date?.max ?? ''
                    if (start && end && start > end) {
                      setDateError('Start date must be on or before the end date.')
                      notify({
                        type: 'warning',
                        title: 'Invalid date range',
                        message: 'Choose a start date on or before the end date. The current filter was not applied.',
                        dedupeKey: 'filter-date-range',
                      })
                      return
                    }
                    setDateError(null)
                    if (start && end) {
                      setFilters({
                        ...filters,
                        date: { column: options.date!.column, start, end },
                      })
                    } else if (!start) {
                      setFilters({ ...filters, date: null })
                    }
                  }}
                  className={cn('h-8 text-[11px]', dateError && 'border-red-400')}
                  aria-label="Filter start date"
                  aria-invalid={Boolean(dateError)}
                  aria-describedby={dateError ? 'date-filter-error' : undefined}
                />
                <span className="text-slate-400">–</span>
                <Input
                  type="date"
                  value={filters.date?.end ?? ''}
                  min={filters.date?.start ?? options.date.min}
                  max={options.date.max}
                  onChange={(event) => {
                    const end = event.target.value
                    const start = filters.date?.start ?? options.date?.min ?? ''
                    if (end && start && start > end) {
                      setDateError('End date must be on or after the start date.')
                      notify({
                        type: 'warning',
                        title: 'Invalid date range',
                        message: 'Choose an end date on or after the start date. The current filter was not applied.',
                        dedupeKey: 'filter-date-range',
                      })
                      return
                    }
                    setDateError(null)
                    if (end && start) {
                      setFilters({
                        ...filters,
                        date: { column: options.date!.column, start, end },
                      })
                    } else if (!end) {
                      setFilters({ ...filters, date: null })
                    }
                  }}
                  className={cn('h-8 text-[11px]', dateError && 'border-red-400')}
                  aria-label="Filter end date"
                  aria-invalid={Boolean(dateError)}
                  aria-describedby={dateError ? 'date-filter-error' : undefined}
                />
              </div>
              {dateError && (
                <p id="date-filter-error" role="alert" className="mt-1 text-[10.5px] text-red-700">
                  {dateError}
                </p>
              )}
            </div>
          )}

          {options.categories.map((option) => (
            <CategoryGroup
              key={option.column}
              option={option}
              filters={filters}
              onChange={setFilters}
            />
          ))}

          {options.numeric.map((option) => {
            const current = filters.numeric.find((item) => item.column === option.column)
            return (
              <NumericRange
                key={`${option.column}-${current?.min ?? ''}-${current?.max ?? ''}`}
                option={option}
                current={current}
                filters={filters}
                onChange={setFilters}
              />
            )
          })}
        </div>

        {activeCount > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 border-t border-border/70 pt-2.5">
            <span className="text-[10.5px] font-semibold uppercase tracking-wide text-muted-foreground">
              Active
            </span>
            {filters.date && (
              <button
                type="button"
                onClick={() => {
                  setDateError(null)
                  setFilters({ ...filters, date: null })
                }}
                className="inline-flex items-center gap-1 rounded-md border border-primary/25 bg-primary-soft/50 px-2 py-0.5 text-[10.5px] text-primary"
              >
                {filters.date.column}: {filters.date.start} → {filters.date.end}
                <X className="size-3" />
              </button>
            )}
            {activeCategories.map((item) => (
              <button
                key={`${item.column}-${item.value}`}
                type="button"
                onClick={() => {
                  const current =
                    filters.categories.find((filter) => filter.column === item.column)?.values ??
                    []
                  setFilters(
                    withCategory(
                      filters,
                      item.column,
                      current.filter((value) => value !== item.value),
                    ),
                  )
                }}
                className="inline-flex items-center gap-1 rounded-md border border-primary/25 bg-primary-soft/50 px-2 py-0.5 text-[10.5px] text-primary"
              >
                {formatColumnLabel(item.column)}: {item.value}
                <X className="size-3" />
              </button>
            ))}
            {filters.numeric.map((item) => (
              <button
                key={item.column}
                type="button"
                onClick={() => setFilters(withNumeric(filters, item.column, null, null))}
                className="inline-flex items-center gap-1 rounded-md border border-primary/25 bg-primary-soft/50 px-2 py-0.5 text-[10.5px] text-primary"
              >
                {item.column}: {item.min ?? '—'}–{item.max ?? '—'}
                <X className="size-3" />
              </button>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  )
}
