import { Link, useNavigate } from 'react-router-dom'
import { AlertTriangle, Bell, CheckCircle2, Info } from 'lucide-react'

import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { useNotifications } from '@/context/notification-context'
import {
  formatNotificationTime,
  TYPE_LABELS,
  type AppNotification,
  type NotificationType,
} from '@/lib/notifications'
import { cn } from '@/lib/utils'

const TONE: Record<
  NotificationType,
  { icon: typeof Info; className: string }
> = {
  error: { icon: AlertTriangle, className: 'text-red-700 bg-red-50' },
  warning: { icon: AlertTriangle, className: 'text-amber-800 bg-amber-50' },
  success: { icon: CheckCircle2, className: 'text-emerald-700 bg-emerald-50' },
  info: { icon: Info, className: 'text-sky-700 bg-sky-50' },
}

function HistoryRow({
  notification,
  onRead,
}: {
  notification: AppNotification
  onRead: (notification: AppNotification) => void
}) {
  const tone = TONE[notification.type]
  const Icon = tone.icon
  return (
    <DropdownMenuItem
      onSelect={() => onRead(notification)}
      className="items-start gap-2.5 px-3 py-2.5"
    >
      <span className={cn('mt-0.5 grid size-7 shrink-0 place-items-center rounded-md', tone.className)}>
        <Icon className="size-3.5" aria-hidden="true" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1.5">
          <span
            className={cn(
              'truncate text-[12px] text-slate-900',
              notification.read ? 'font-medium' : 'font-semibold',
            )}
          >
            {notification.title}
          </span>
          {!notification.read && (
            <span
              className="size-1.5 shrink-0 rounded-full bg-primary"
              aria-label="Unread"
            />
          )}
        </span>
        {notification.message && (
          <span className="mt-0.5 block text-[10.5px] leading-snug text-muted-foreground">
            {notification.message}
          </span>
        )}
        <span className="mt-1 flex items-center gap-1.5 text-[10px] text-muted-foreground">
          <span className="font-semibold uppercase tracking-wide">
            {TYPE_LABELS[notification.type]}
          </span>
          <span aria-hidden="true">·</span>
          <time dateTime={new Date(notification.createdAt).toISOString()}>
            {formatNotificationTime(notification.createdAt)}
          </time>
        </span>
      </span>
    </DropdownMenuItem>
  )
}

export function NotificationBell() {
  const navigate = useNavigate()
  const { history, unreadCount, markRead, markAllRead, clearHistory } = useNotifications()

  const openNotification = (notification: AppNotification) => {
    markRead(notification.id)
    if (notification.action?.href) navigate(notification.action.href)
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="relative"
          aria-label={
            unreadCount > 0
              ? `Notifications, ${unreadCount} unread`
              : 'Notifications'
          }
        >
          <Bell className="size-[18px]" />
          {unreadCount > 0 && (
            <span className="absolute right-1 top-1 grid min-h-4 min-w-4 place-items-center rounded-full bg-red-600 px-1 text-[9px] font-bold leading-none text-white ring-2 ring-card">
              {unreadCount > 9 ? '9+' : unreadCount}
            </span>
          )}
        </Button>
      </DropdownMenuTrigger>

      <DropdownMenuContent align="end" className="w-[22rem] max-w-[calc(100vw-1.5rem)] p-0">
        <div className="flex items-start justify-between gap-2 px-3 py-2.5">
          <div>
            <p className="text-[13px] font-semibold text-slate-900">Notifications</p>
            <p className="text-[10.5px] text-muted-foreground">
              {unreadCount ? `${unreadCount} unread` : 'You are all caught up'}
            </p>
          </div>
          <div className="flex items-center gap-1">
            <DropdownMenuItem
              className="h-7 px-2 text-[10.5px]"
              disabled={!unreadCount}
              onSelect={(event) => {
                event.preventDefault()
                markAllRead()
              }}
            >
              Mark all read
            </DropdownMenuItem>
            <DropdownMenuItem
              className="h-7 px-2 text-[10.5px]"
              disabled={!history.length}
              onSelect={(event) => {
                event.preventDefault()
                clearHistory()
              }}
            >
              Clear
            </DropdownMenuItem>
          </div>
        </div>
        <DropdownMenuSeparator className="mx-0 my-0" />
        {history.length === 0 ? (
          <div className="px-4 py-8 text-center">
            <Bell className="mx-auto size-6 text-slate-300" />
            <p className="mt-2 text-[12px] font-semibold text-slate-700">No notifications yet</p>
            <p className="mt-1 text-[10.5px] leading-relaxed text-muted-foreground">
              Uploads, cleaning results and analysis problems will appear here.
            </p>
          </div>
        ) : (
          <div className="max-h-[19rem] overflow-y-auto p-1.5">
            {history.slice(0, 12).map((notification) => (
              <HistoryRow
                key={notification.id}
                notification={notification}
                onRead={openNotification}
              />
            ))}
          </div>
        )}
        <DropdownMenuSeparator className="mx-0 my-0" />
        <div className="flex items-center justify-between gap-2 px-3 py-2">
          <p className="text-[9.5px] leading-snug text-muted-foreground">
            Stored on this device. Dataset contents are never saved here.
          </p>
          <Link
            to="/help"
            className="shrink-0 text-[10px] font-semibold text-primary hover:underline"
          >
            Help
          </Link>
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
