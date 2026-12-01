import { FlaskConical } from 'lucide-react'

import { cn } from '@/lib/utils'

interface DemoBannerProps {
  className?: string
  message?: string
}

export function DemoBanner({
  className,
  message = 'All figures on this page are illustrative sample data, kept separate from any uploaded data.',
}: DemoBannerProps) {
  return (
    <div
      role="note"
      className={cn(
        'flex items-start gap-3 rounded-lg border border-amber-200/80 bg-amber-50/70 px-3.5 py-2.5',
        className,
      )}
    >
      <FlaskConical className="mt-0.5 size-4 shrink-0 text-amber-600" aria-hidden="true" />
      <p className="text-[12.5px] leading-relaxed text-amber-900">
        <span className="font-semibold">Demo data — </span>
        {message}
      </p>
    </div>
  )
}
