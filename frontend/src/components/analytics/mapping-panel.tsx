import { useState } from 'react'
import { AlertTriangle, CheckCircle2, Sparkles, Wand2 } from 'lucide-react'

import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { useAnalytics } from '@/context/analytics-context'
import { useNotifications } from '@/context/notification-context'
import type { AnalyticsColumn, ColumnMapping, ColumnRole } from '@/lib/analytics'
import { cn } from '@/lib/utils'

const ROLES: Array<{
  key: ColumnRole
  label: string
  help: string
  numeric?: boolean
  date?: boolean
}> = [
  { key: 'date', label: 'Date', help: 'Order, transaction or event date', date: true },
  { key: 'revenue', label: 'Revenue', help: 'A column that already contains revenue/sales totals', numeric: true },
  { key: 'price', label: 'Unit price', help: 'Price per unit; multiplied by quantity when revenue is absent', numeric: true },
  { key: 'quantity', label: 'Quantity', help: 'Units sold or transacted', numeric: true },
  { key: 'order_id', label: 'Order identifier', help: 'Used to count unique orders; never summed', numeric: false },
  { key: 'customer_id', label: 'Customer identifier', help: 'Used to count unique customers; never summed', numeric: false },
  { key: 'product', label: 'Product name', help: 'Used for top-product breakdowns', numeric: false },
  { key: 'category', label: 'Product category', help: 'Used for category breakdowns and filters', numeric: false },
  { key: 'location', label: 'Location', help: 'City, state, region or store', numeric: false },
  { key: 'cost', label: 'Cost', help: 'Cost per row; profit = revenue − cost', numeric: true },
  { key: 'profit', label: 'Profit', help: 'A column that already contains profit', numeric: true },
]

const MONETARY: ColumnRole[] = ['revenue', 'price', 'cost', 'profit']

function supports(column: AnalyticsColumn, role: ColumnRole): boolean {
  const field = ROLES.find((item) => item.key === role)
  if (field?.date) return column.date_ratio >= 0.5
  if (field?.numeric) return column.numeric_ratio >= 0.6 && !column.identifier_like
  return column.kind !== 'date'
}

export function MappingPanel() {
  const { catalog, mapping, confirmMapping } = useAnalytics()
  const { notify } = useNotifications()
  const [draft, setDraft] = useState<ColumnMapping | null>(mapping)
  const [error, setError] = useState<string | null>(null)

  if (!catalog) return null
  const current = draft ?? catalog.suggestions
  const used = ROLES.map((role) => current[role.key]).filter(
    (value): value is string => Boolean(value),
  )
  const duplicated = used.filter((value, index) => used.indexOf(value) !== index)
  const hasMoney = ROLES.some(
    (role) => MONETARY.includes(role.key) && Boolean(current[role.key]),
  )
  const currencyMissing = hasMoney && !current.currency

  const change = (next: Partial<ColumnMapping>) => {
    setDraft({ ...current, ...next })
    setError(null)
  }

  const confirm = () => {
    if (duplicated.length) {
      const message =
        'Each column can have only one role. Choose a different column for the duplicate role.'
      setError(message)
      notify({
        type: 'warning',
        title: 'Duplicate mapping needs attention',
        message: `“${duplicated[0]}” is used for more than one role. Change one role before analysing.`,
        dedupeKey: 'mapping-duplicate',
      })
      return
    }
    if (currencyMissing) {
      const message = 'Choose a currency for the money columns before analysing.'
      setError(message)
      notify({
        type: 'warning',
        title: 'Currency is required',
        message: `${message} Values are displayed in the chosen currency and are never converted.`,
        dedupeKey: 'mapping-currency-missing',
      })
      return
    }
    const monetary = ROLES.some(
      (role) => MONETARY.includes(role.key) && Boolean(current[role.key]),
    )
    if (!monetary) {
      // A generic dataset does not need a currency, and no symbol is invented.
      confirmMapping({ ...current, currency: null })
      return
    }
    confirmMapping(current)
  }

  return (
    <Card className="border-primary/25">
      <CardHeader className="flex-row flex-wrap items-start justify-between gap-3">
        <div>
          <CardTitle className="flex items-center gap-2">
            <Wand2 className="size-4 text-primary" />
            Review column mappings
          </CardTitle>
          <CardDescription>
            These are suggestions from the column names and values — not assumptions. Confirm or
            correct them before any KPI is calculated.
          </CardDescription>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => {
            setDraft(catalog.suggestions)
            setError(null)
          }}
        >
          <Sparkles className="size-3.5" /> Use suggested mappings
        </Button>
      </CardHeader>

      <CardContent className="space-y-4">
        {catalog.warnings.length > 0 && (
          <div className="space-y-1.5 rounded-lg border border-amber-200 bg-amber-50/70 p-3">
            {catalog.warnings.map((warning) => (
              <p key={warning} className="flex items-start gap-2 text-[11.5px] text-amber-900">
                <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
                {warning}
              </p>
            ))}
          </div>
        )}

        <div className="grid gap-2.5 md:grid-cols-2">
          {ROLES.map((role) => {
            const options = catalog.columns.filter((column) => supports(column, role.key))
            const suggested = catalog.suggestions[role.key]
            const confidence = catalog.columns.find((column) => column.name === suggested)
              ?.suggested_confidence
            return (
              <label
                key={role.key}
                className={cn(
                  'rounded-lg border p-2.5',
                  current[role.key] ? 'border-primary/20 bg-primary-soft/20' : 'border-border',
                )}
              >
                <span className="flex items-center justify-between gap-2">
                  <span className="text-[12px] font-semibold text-slate-900">{role.label}</span>
                  {role.key === 'date' && current.date && (
                    <Badge variant="secondary" className="text-[10px]">
                      {catalog.dataset.version_label}
                    </Badge>
                  )}
                </span>
                <span className="mt-0.5 block text-[10.5px] leading-snug text-muted-foreground">
                  {role.help}
                </span>
                <select
                  className="mt-2 h-8 w-full rounded-md border border-input bg-card px-2 text-[12px] text-slate-800"
                  value={current[role.key] ?? ''}
                  onChange={(event) => change({ [role.key]: event.target.value || null })}
                >
                  <option value="">Not used</option>
                  {options.map((column) => (
                    <option key={column.name} value={column.name}>
                      {column.name}
                    </option>
                  ))}
                </select>
                {suggested && current[role.key] === suggested && confidence ? (
                  <span className="mt-1 inline-flex items-center gap-1 text-[10px] text-emerald-700">
                    <CheckCircle2 className="size-3" />
                    Suggested from data ({Math.round(confidence * 100)}% confidence)
                  </span>
                ) : (
                  <span className="mt-1 block text-[10px] text-muted-foreground">
                    {role.key === 'order_id' || role.key === 'customer_id'
                      ? 'Identifiers are counted, never summed.'
                      : 'Leave as “Not used” if this column does not mean that.'}
                  </span>
                )}
              </label>
            )
          })}
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <label className="rounded-lg border border-border p-3">
            <span className="text-[12px] font-semibold text-slate-900">
              Currency for money columns
            </span>
            <span className="mt-0.5 block text-[10.5px] text-muted-foreground">
              {catalog.detected_currency.code
                ? `Detected ${catalog.detected_currency.code} from ${catalog.detected_currency.source}. You can correct it.`
                : hasMoney
                  ? 'No currency was detected. Choose one — values are never converted.'
                  : 'No money columns are mapped, so no currency is needed.'}
            </span>
            <select
              value={current.currency ?? ''}
              onChange={(event) => change({ currency: event.target.value || null })}
              className="mt-2 h-8 w-full rounded-md border border-input bg-card px-2 text-[12px] text-slate-800"
              disabled={!hasMoney}
            >
              <option value="">{hasMoney ? 'Choose currency…' : 'Not applicable'}</option>
              {['INR', 'USD', 'EUR', 'GBP', 'AED'].map((code) => (
                <option key={code} value={code}>
                  {code}
                </option>
              ))}
            </select>
          </label>

          <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-border p-3">
            <input
              type="checkbox"
              checked={current.rows_are_orders}
              onChange={(event) => change({ rows_are_orders: event.target.checked })}
              className="mt-0.5 size-4 accent-primary"
            />
            <span>
              <span className="block text-[12px] font-semibold text-slate-900">
                Each row is one order
              </span>
              <span className="mt-0.5 block text-[10.5px] leading-relaxed text-muted-foreground">
                Only tick this if it is true. It lets the app use row count as the order count when
                no order identifier is mapped.
              </span>
            </span>
          </label>
        </div>

        {duplicated.length > 0 && (
          <p className="flex items-center gap-2 text-[11.5px] text-red-700">
            <AlertTriangle className="size-3.5" />
            “{duplicated[0]}” is selected for more than one role.
          </p>
        )}
        {error && (
          <p className="flex items-center gap-2 text-[11.5px] text-red-700">
            <AlertTriangle className="size-3.5" />
            {error}
          </p>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-[10.5px] text-muted-foreground">
            {catalog.columns.length} columns · {catalog.dataset.rows.toLocaleString('en-IN')} rows ·{' '}
            {catalog.dataset.version_label}. Mappings are used by Dashboard and Analytics.
          </p>
          <Button type="button" size="sm" onClick={confirm} disabled={currencyMissing}>
            <CheckCircle2 className="size-4" /> Confirm mappings and analyze
          </Button>
        </div>
      </CardContent>
    </Card>
  )
}
