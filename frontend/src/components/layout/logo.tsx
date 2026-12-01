import { cn } from '@/lib/utils'

interface WordmarkProps {
  /** Use light text for dark surfaces such as the sidebar. */
  variant?: 'light' | 'dark' | 'sidebar'
  showWordmark?: boolean
  className?: string
}

/**
 * The product mark. Kept as a component (rather than a text constant) so the
 * wordmark and the sidebar/topbar branding stay in one place.
 */
export function Logo({ variant = 'dark', showWordmark = true, className }: WordmarkProps) {
  return (
    <div className={cn('flex min-w-0 items-center gap-2.5', className)}>
      <span
        className={cn(
          'grid size-8 shrink-0 place-items-center rounded-lg',
          variant === 'sidebar'
            ? 'bg-sidebar-brand'
            : variant === 'light'
              ? 'bg-white/15'
              : 'bg-primary',
        )}
      >
        <svg viewBox="0 0 24 24" className="size-[18px]" aria-hidden="true">
          <rect x="4" y="12" width="3.6" height="8" rx="0.9" fill="currentColor" className="text-white" />
          <rect x="10.2" y="8" width="3.6" height="12" rx="0.9" fill="currentColor" className="text-white/80" />
          <rect x="16.4" y="4" width="3.6" height="16" rx="0.9" fill="currentColor" className="text-white" />
        </svg>
      </span>
      {showWordmark && (
        <span
          className={cn(
            'min-w-0 text-[13.5px] font-bold leading-tight tracking-tight',
            variant === 'sidebar'
              ? 'text-sidebar-foreground'
              : variant === 'light'
                ? 'text-white'
                : 'text-slate-900',
          )}
        >
          Data Analytics Hub
        </span>
      )}
    </div>
  )
}
