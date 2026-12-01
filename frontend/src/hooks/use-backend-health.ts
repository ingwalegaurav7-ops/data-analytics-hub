import { useCallback, useEffect, useState } from 'react'

import { fetchHealth, type HealthResponse } from '@/lib/api'

export type HealthState =
  | { status: 'loading' }
  | { status: 'online'; data: HealthResponse }
  | { status: 'offline'; message: string }

export function useBackendHealth() {
  const [state, setState] = useState<HealthState>({ status: 'loading' })
  // Bumping this value re-runs the effect for a manual re-check.
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let cancelled = false

    fetchHealth()
      .then((data) => {
        if (!cancelled) setState({ status: 'online', data })
      })
      .catch((error: unknown) => {
        if (cancelled) return
        setState({
          status: 'offline',
          message:
            error instanceof Error && error.name === 'AbortError'
              ? 'The health check timed out.'
              : 'The backend is not reachable. Start FastAPI and refresh.',
        })
      })

    return () => {
      cancelled = true
    }
  }, [attempt])

  const recheck = useCallback(() => {
    setState({ status: 'loading' })
    setAttempt((value) => value + 1)
  }, [])

  return { state, recheck }
}
