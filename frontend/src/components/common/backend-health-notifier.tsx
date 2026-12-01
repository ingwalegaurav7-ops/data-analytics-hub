import { useEffect, useRef } from 'react'

import { useNotifications } from '@/context/notification-context'
import { useBackendHealth } from '@/hooks/use-backend-health'

/**
 * Surfaces a persistent, actionable error when the API is unreachable instead
 * of leaving the failure to a page-level banner or a silent request.
 */
export function BackendHealthNotifier() {
  const { state } = useBackendHealth()
  const { notify } = useNotifications()
  const wasOffline = useRef(false)

  useEffect(() => {
    if (state.status === 'offline') {
      wasOffline.current = true
      notify({
        type: 'error',
        title: 'Backend is not reachable',
        message: `${state.message} Uploads, cleaning and analytics cannot run until it is back online.`,
        action: { label: 'Check system status', href: '/help' },
        dedupeKey: 'backend-connection',
      })
      return
    }

    if (state.status === 'online' && wasOffline.current) {
      wasOffline.current = false
      notify({
        type: 'success',
        title: 'Backend reconnected',
        message: 'The API is responding again. You can continue where you left off.',
        dedupeKey: 'backend-reconnected',
      })
    }
  }, [notify, state])

  return null
}
