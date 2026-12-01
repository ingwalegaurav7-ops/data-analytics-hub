/** The locale used for every user-facing number and currency in the app. */
export const APP_LOCALE = 'en-IN'

/** The app-wide default currency. Display only — no exchange-rate conversion. */
export const CURRENCY = 'INR'

/**
 * Format a number as Indian Rupees using Indian digit grouping (lakh/crore
 * style, e.g. 482650 -> "₹4,82,650").
 *
 * With `compact`, values shrink to Indian short units where the locale
 * provides them: 482650 -> "₹4.8L", 48000000 -> "₹4.8Cr".
 */
export function formatCurrency(value: number, compact = false): string {
  return new Intl.NumberFormat(APP_LOCALE, {
    style: 'currency',
    currency: CURRENCY,
    notation: compact ? 'compact' : 'standard',
    maximumFractionDigits: compact ? 1 : 0,
  }).format(value)
}

/** Format a plain number with Indian thousands/lakh separators. */
export function formatNumber(value: number): string {
  return new Intl.NumberFormat(APP_LOCALE).format(value)
}

/**
 * Format an uploaded dataset's money with its chosen currency. Indian digit
 * grouping is kept, and no exchange-rate conversion happens here.
 */
export function formatMoney(
  value: number,
  currency: string | null | undefined,
  compact = false,
): string {
  if (!currency) {
    return compact
      ? new Intl.NumberFormat(APP_LOCALE, {
          notation: 'compact',
          maximumFractionDigits: 1,
        }).format(value)
      : formatNumber(value)
  }
  try {
    return new Intl.NumberFormat(APP_LOCALE, {
      style: 'currency',
      currency,
      notation: compact ? 'compact' : 'standard',
      maximumFractionDigits: compact ? 1 : Number.isInteger(value) ? 0 : 2,
    }).format(value)
  } catch {
    return formatNumber(value)
  }
}

export type MetricFormat = 'currency' | 'number' | 'percent' | 'text'

/** One formatter for KPI cards, chart axes, tooltips and table summaries. */
export function formatMetricValue(
  value: number | string | null | undefined,
  format: MetricFormat,
  currency: string | null | undefined,
  compact = false,
  decimals?: number,
): string {
  if (value === null || value === undefined) return '—'
  if (format === 'text') return String(value)
  const number = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(number)) return String(value)
  if (format === 'currency') {
    if (decimals === undefined) return formatMoney(number, currency, compact)
    if (!currency) {
      return new Intl.NumberFormat(APP_LOCALE, {
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals,
      }).format(number)
    }
    try {
      return new Intl.NumberFormat(APP_LOCALE, {
        style: 'currency',
        currency,
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals,
      }).format(number)
    } catch {
      return formatNumber(number)
    }
  }
  if (format === 'percent') return `${number.toFixed(decimals ?? 1)}%`
  if (decimals !== undefined) {
    return new Intl.NumberFormat(APP_LOCALE, {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    }).format(number)
  }
  if (compact) {
    return new Intl.NumberFormat(APP_LOCALE, {
      notation: 'compact',
      maximumFractionDigits: 1,
    }).format(number)
  }
  return new Intl.NumberFormat(APP_LOCALE, { maximumFractionDigits: 2 }).format(number)
}

/** Turn a raw column key into a compact display label, e.g. payment_method. */
export function formatColumnLabel(column: string): string {
  return column
    .replace(/[_-]+/g, ' ')
    .replace(/\b\w/g, (character) => character.toUpperCase())
    .trim()
}

/** "Just now", "4 min ago" or a clock time — honest about when analysis ran. */
export function formatAnalysisTime(iso: string | null): string {
  if (!iso) return 'Not analysed yet'
  const then = new Date(iso).getTime()
  if (!Number.isFinite(then)) return 'Unknown time'
  const seconds = Math.max(0, Math.round((Date.now() - then) / 1000))
  if (seconds < 20) return 'Just now'
  if (seconds < 90) return `${seconds}s ago`
  const minutes = Math.round(seconds / 60)
  if (minutes < 60) return `${minutes} min ago`
  return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
}

/** Format a decimal as a signed percentage, e.g. 12.4 -> "+12.4%". */
export function formatDelta(value: number): string {
  const sign = value > 0 ? '+' : ''
  return `${sign}${value.toFixed(1)}%`
}

/** Format an ISO date string as "12 Aug 2026". */
export function formatShortDate(iso: string): string {
  return new Date(iso).toLocaleDateString('en-US', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  })
}

/** Format a file size in bytes into a human readable string. */
export function formatBytes(bytes: number): string {
  if (bytes === 0) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB']
  const exponent = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1)
  return `${(bytes / 1024 ** exponent).toFixed(exponent === 0 ? 0 : 1)} ${units[exponent]}`
}
