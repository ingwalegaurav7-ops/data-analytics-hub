export type NotificationType = 'error' | 'warning' | 'success' | 'info'

export interface NotificationAction {
  label: string
  href?: string
}

export interface AppNotification {
  id: string
  type: NotificationType
  title: string
  message?: string
  action?: NotificationAction
  createdAt: number
  read: boolean
  /** Used only to collapse repeated messages while one is still active. */
  dedupeKey?: string
  /** Milliseconds; 0 means it stays until dismissed. */
  duration?: number
}

export interface NotifyInput {
  type: NotificationType
  title: string
  message?: string
  action?: NotificationAction
  duration?: number
  dedupeKey?: string
}

export const NOTIFICATION_STORAGE_KEY = 'data-analytics-hub.notifications.v1'
export const MAX_NOTIFICATION_HISTORY = 30
export const MAX_VISIBLE_NOTIFICATIONS = 3

export const DEFAULT_DURATIONS: Record<NotificationType, number> = {
  success: 4_000,
  info: 6_000,
  warning: 0,
  error: 0,
}

export const TYPE_LABELS: Record<NotificationType, string> = {
  error: 'Error',
  warning: 'Warning',
  success: 'Success',
  info: 'Information',
}

export function notificationDuration(notification: AppNotification): number {
  if (typeof notification.duration === 'number') return notification.duration
  return DEFAULT_DURATIONS[notification.type]
}

/**
 * Only compact, non-sensitive metadata belongs in browser storage. Error
 * details stay in the current session and are never written to disk.
 */
function storageMessage(notification: AppNotification): string | undefined {
  if (!notification.message) return undefined
  if (notification.type === 'error') {
    return 'Open the page for the full error details.'
  }
  return notification.message.slice(0, 300)
}

export function persistableNotification(notification: AppNotification) {
  return {
    id: notification.id,
    type: notification.type,
    title: notification.title.slice(0, 120),
    message: storageMessage(notification),
    action: notification.action?.label
      ? {
          label: notification.action.label.slice(0, 60),
          href: notification.action.href,
        }
      : undefined,
    createdAt: notification.createdAt,
    read: notification.read,
  }
}

function isNotificationType(value: unknown): value is NotificationType {
  return value === 'error' || value === 'warning' || value === 'success' || value === 'info'
}

export function readStoredNotifications(): AppNotification[] {
  if (typeof window === 'undefined') return []
  try {
    const raw = window.localStorage.getItem(NOTIFICATION_STORAGE_KEY)
    if (!raw) return []
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed
      .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
      .filter(
        (item) =>
          typeof item.id === 'string' &&
          isNotificationType(item.type) &&
          typeof item.title === 'string' &&
          typeof item.createdAt === 'number',
      )
      .slice(0, MAX_NOTIFICATION_HISTORY)
      .map((item) => ({
        id: item.id as string,
        type: item.type as NotificationType,
        title: item.title as string,
        message: typeof item.message === 'string' ? item.message : undefined,
        action:
          item.action && typeof item.action === 'object' &&
          typeof (item.action as { label?: unknown }).label === 'string'
            ? {
                label: (item.action as { label: string }).label,
                href:
                  typeof (item.action as { href?: unknown }).href === 'string'
                    ? (item.action as { href: string }).href
                    : undefined,
              }
            : undefined,
        createdAt: item.createdAt as number,
        read: Boolean(item.read),
      }))
  } catch {
    return []
  }
}

export function formatNotificationTime(createdAt: number): string {
  const seconds = Math.max(0, Math.round((Date.now() - createdAt) / 1000))
  if (seconds < 20) return 'Just now'
  if (seconds < 90) return `${seconds}s ago`
  const minutes = Math.round(seconds / 60)
  if (minutes < 60) return `${minutes} min ago`
  const hours = Math.round(minutes / 60)
  if (hours < 24) return `${hours}h ago`
  return new Date(createdAt).toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'short',
  })
}
