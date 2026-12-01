import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Link } from 'react-router-dom'
import { AlertTriangle, CheckCircle2, Info, X } from 'lucide-react'

import { useNotifications } from '@/context/notification-context'
import {
  MAX_VISIBLE_NOTIFICATIONS,
  notificationDuration,
  TYPE_LABELS,
  type AppNotification,
  type NotificationType,
} from '@/lib/notifications'
import { cn } from '@/lib/utils'

const TONE: Record<
  NotificationType,
  {
    panel: string
    stripe: string
    iconWrap: string
    icon: typeof AlertTriangle
    label: string
  }
> = {
  error: {
    panel: 'border-red-200 bg-card',
    stripe: 'border-l-red-600',
    iconWrap: 'bg-red-50 text-red-700',
    icon: AlertTriangle,
    label: 'text-red-700',
  },
  warning: {
    panel: 'border-amber-200 bg-card',
    stripe: 'border-l-amber-500',
    iconWrap: 'bg-amber-50 text-amber-800',
    icon: AlertTriangle,
    label: 'text-amber-800',
  },
  success: {
    panel: 'border-emerald-200 bg-card',
    stripe: 'border-l-emerald-600',
    iconWrap: 'bg-emerald-50 text-emerald-700',
    icon: CheckCircle2,
    label: 'text-emerald-700',
  },
  info: {
    panel: 'border-sky-200 bg-card',
    stripe: 'border-l-sky-600',
    iconWrap: 'bg-sky-50 text-sky-700',
    icon: Info,
    label: 'text-sky-700',
  },
}

function ToastCard({
  notification,
  onDismiss,
}: {
  notification: AppNotification
  onDismiss: (id: string) => void
}) {
  const [closing, setClosing] = useState(false)
  const closingRef = useRef(false)
  const removeTimer = useRef<number | null>(null)
  const tone = TONE[notification.type]
  const Icon = tone.icon
  const duration = notificationDuration(notification)

  const close = useCallback(() => {
    if (closingRef.current) return
    closingRef.current = true
    setClosing(true)
    removeTimer.current = window.setTimeout(() => onDismiss(notification.id), 150)
  }, [notification.id, onDismiss])

  useEffect(() => {
    if (duration <= 0) return
    const timer = window.setTimeout(close, duration)
    return () => window.clearTimeout(timer)
  }, [close, duration, notification.id])

  useEffect(
    () => () => {
      if (removeTimer.current !== null) window.clearTimeout(removeTimer.current)
    },
    [],
  )

  return (
    <div
      role={
        notification.type === 'error' || notification.type === 'warning' ? 'alert' : 'status'
      }
      aria-atomic="true"
      tabIndex={0}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault()
          event.stopPropagation()
          close()
        }
      }}
      className={cn(
        'pointer-events-auto w-full overflow-hidden rounded-xl border border-l-4 shadow-popover outline-none',
        'focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2',
        tone.panel,
        tone.stripe,
        closing ? 'toast-leave' : 'toast-enter',
      )}
    >
      <div className="flex items-start gap-2.5 p-3.5">
        <span className={cn('mt-0.5 grid size-8 shrink-0 place-items-center rounded-lg', tone.iconWrap)}>
          <Icon className="size-4" aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <p className={cn('text-[10px] font-bold uppercase tracking-wider', tone.label)}>
            {TYPE_LABELS[notification.type]}
          </p>
          <p className="mt-0.5 text-[12.5px] font-semibold leading-snug text-slate-900">
            {notification.title}
          </p>
          {notification.message && (
            <p className="mt-1 break-words text-[11.5px] leading-relaxed text-slate-600">
              {notification.message}
            </p>
          )}
          {notification.action?.label && (
            <div className="mt-2">
              {notification.action.href ? (
                <Link
                  to={notification.action.href}
                  onClick={close}
                  className={cn(
                    'inline-flex items-center gap-1 rounded-md border border-slate-200 px-2 py-1 text-[11px] font-semibold hover:underline',
                    tone.label,
                  )}
                >
                  {notification.action.label}
                </Link>
              ) : (
                <button
                  type="button"
                  onClick={close}
                  className={cn(
                    'inline-flex items-center gap-1 rounded-md border border-slate-200 px-2 py-1 text-[11px] font-semibold hover:underline',
                    tone.label,
                  )}
                >
                  {notification.action.label}
                </button>
              )}
            </div>
          )}
        </div>
        <button
          type="button"
          onClick={close}
          className="mt-0.5 grid size-7 shrink-0 place-items-center rounded-md text-slate-400 transition-colors hover:bg-secondary hover:text-slate-700"
          aria-label={`Dismiss ${TYPE_LABELS[notification.type].toLowerCase()}: ${notification.title}`}
        >
          <X className="size-3.5" />
        </button>
      </div>
    </div>
  )
}

export function NotificationToaster() {
  const { active, dismiss } = useNotifications()
  if (typeof document === 'undefined') return null
  const visible = active.slice(0, MAX_VISIBLE_NOTIFICATIONS)

  return createPortal(
    <div
      role="region"
      aria-label="Notifications"
      aria-live="polite"
      aria-relevant="additions text"
      className="pointer-events-none fixed inset-x-4 top-20 z-[45] flex max-h-[calc(100vh-6rem)] flex-col gap-2 sm:inset-x-auto sm:bottom-5 sm:right-5 sm:top-auto sm:w-[23.5rem] sm:max-w-[calc(100vw-2.5rem)]"
    >
      {visible.map((notification) => (
        <ToastCard key={notification.id} notification={notification} onDismiss={dismiss} />
      ))}
    </div>,
    document.body,
  )
}
