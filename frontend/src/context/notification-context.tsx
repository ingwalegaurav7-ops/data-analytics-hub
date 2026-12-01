import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'

import {
  MAX_NOTIFICATION_HISTORY,
  NOTIFICATION_STORAGE_KEY,
  persistableNotification,
  readStoredNotifications,
  type AppNotification,
  type NotifyInput,
} from '@/lib/notifications'

interface NotificationContextValue {
  active: AppNotification[]
  history: AppNotification[]
  unreadCount: number
  notify: (input: NotifyInput) => string
  dismiss: (id: string) => void
  markRead: (id: string) => void
  markAllRead: () => void
  clearHistory: () => void
}

const NotificationContext = createContext<NotificationContextValue | null>(null)

function createId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return crypto.randomUUID()
  }
  return `notification-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`
}

function dedupeSignature(input: NotifyInput): string {
  return [
    input.type,
    input.title.trim().toLowerCase(),
    (input.message ?? '').trim().toLowerCase(),
    input.action?.href ?? '',
  ].join('|')
}

/**
 * One notification source for uploads, cleaning, exports, analytics and the
 * dashboard. Toasts enforce a three-at-a-time limit; the bell keeps compact
 * history in localStorage with no dataset contents or raw error details.
 */
export function NotificationProvider({ children }: { children: ReactNode }) {
  const [active, setActive] = useState<AppNotification[]>([])
  const [history, setHistory] = useState<AppNotification[]>(readStoredNotifications)
  const activeRef = useRef<AppNotification[]>([])

  useEffect(() => {
    try {
      window.localStorage.setItem(
        NOTIFICATION_STORAGE_KEY,
        JSON.stringify(history.slice(0, MAX_NOTIFICATION_HISTORY).map(persistableNotification)),
      )
    } catch {
      // Storage can be unavailable; in-memory history still works.
    }
  }, [history])

  const dismiss = useCallback((id: string) => {
    const next = activeRef.current.filter((item) => item.id !== id)
    activeRef.current = next
    setActive(next)
    setHistory((current) =>
      current.map((item) => (item.id === id ? { ...item, read: true } : item)),
    )
  }, [])

  const notify = useCallback(
    (input: NotifyInput): string => {
      const dedupeKey = input.dedupeKey ?? dedupeSignature(input)
      const duplicate = activeRef.current.find((item) => item.dedupeKey === dedupeKey)
      if (duplicate) return duplicate.id

      const notification: AppNotification = {
        id: createId(),
        type: input.type,
        title: input.title,
        message: input.message,
        action: input.action,
        duration: input.duration,
        createdAt: Date.now(),
        read: false,
        dedupeKey,
      }

      const next = [...activeRef.current, notification]
      activeRef.current = next
      setActive(next)
      setHistory((current) => [notification, ...current].slice(0, MAX_NOTIFICATION_HISTORY))
      return notification.id
    },
    [],
  )

  const markRead = useCallback((id: string) => {
    setHistory((current) =>
      current.map((item) => (item.id === id ? { ...item, read: true } : item)),
    )
  }, [])

  const markAllRead = useCallback(() => {
    setHistory((current) => current.map((item) => (item.read ? item : { ...item, read: true })))
  }, [])

  const clearHistory = useCallback(() => {
    setHistory([])
    activeRef.current = []
    setActive([])
    try {
      window.localStorage.removeItem(NOTIFICATION_STORAGE_KEY)
    } catch {
      // Nothing else to clear if storage is unavailable.
    }
  }, [])

  const unreadCount = useMemo(
    () => history.reduce((count, item) => count + (item.read ? 0 : 1), 0),
    [history],
  )

  const value = useMemo<NotificationContextValue>(
    () => ({
      active,
      history,
      unreadCount,
      notify,
      dismiss,
      markRead,
      markAllRead,
      clearHistory,
    }),
    [active, history, unreadCount, notify, dismiss, markRead, markAllRead, clearHistory],
  )

  return <NotificationContext.Provider value={value}>{children}</NotificationContext.Provider>
}

export function useNotifications(): NotificationContextValue {
  const value = useContext(NotificationContext)
  if (!value) {
    throw new Error('useNotifications must be used inside <NotificationProvider>')
  }
  return value
}
