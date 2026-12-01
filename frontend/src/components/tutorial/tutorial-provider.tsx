import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'

import { TutorialDialog } from '@/components/tutorial/tutorial-dialog'
import {
  TUTORIAL_STORAGE_KEY,
  tutorialSteps,
  type TutorialStatus,
} from '@/config/tutorial'

interface TutorialContextValue {
  /** Total number of steps in the guided tour. */
  stepCount: number
  /** Open the tour, optionally jumping to a step id. */
  startTour: (stepId?: string) => void
  status: TutorialStatus
  /** True while the step-by-step tour dialog is on screen. */
  isTourOpen: boolean
}

const TutorialContext = createContext<TutorialContextValue | null>(null)

function readStatus(): TutorialStatus {
  if (typeof window === 'undefined') return 'unseen'
  try {
    const stored = window.localStorage.getItem(TUTORIAL_STORAGE_KEY)
    if (stored === 'completed' || stored === 'skipped') {
      return stored
    }
  } catch {
    // Private-mode browsers can throw on access; fall back to no tour.
  }
  return 'unseen'
}

function persistStatus(status: TutorialStatus) {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(TUTORIAL_STORAGE_KEY, status)
  } catch {
    // Storage unavailable: the tour still works for this session.
  }
}

/**
 * Owns the guided tour. The tour never starts automatically; it opens only
 * when a user explicitly calls startTour. Step movement is manual.
 */
export function TutorialProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<TutorialStatus>(readStatus)
  const [isTourOpen, setIsTourOpen] = useState(false)
  const [stepIndex, setStepIndex] = useState(0)

  // Clear any legacy automatic/resume tour state so the Dashboard opens normally.
  useEffect(() => {
    if (typeof window === 'undefined') return
    try {
      window.sessionStorage.removeItem('data-analytics-hub.tour-session.v1')
      window.sessionStorage.removeItem('data-analytics-hub.tour-auto-started.v1')
      if (window.localStorage.getItem(TUTORIAL_STORAGE_KEY) === 'in-progress') {
        window.localStorage.removeItem(TUTORIAL_STORAGE_KEY)
      }
    } catch {
      // Storage unavailable: ignore cleanup failures.
    }
  }, [])

  useEffect(() => {
    persistStatus(status)
  }, [status])

  const startTour = useCallback((stepId?: string) => {
    const index = stepId ? tutorialSteps.findIndex((step) => step.id === stepId) : 0
    setStepIndex(index >= 0 ? index : 0)
    setIsTourOpen(true)
  }, [])

  const handleNext = useCallback(() => {
    setStepIndex((current) => Math.min(current + 1, tutorialSteps.length - 1))
  }, [])

  const handleBack = useCallback(() => {
    setStepIndex((current) => Math.max(current - 1, 0))
  }, [])

  const handleSkip = useCallback(() => {
    setIsTourOpen(false)
    setStatus('skipped')
  }, [])

  const handleFinish = useCallback(() => {
    setIsTourOpen(false)
    setStatus('completed')
  }, [])

  const value = useMemo<TutorialContextValue>(
    () => ({ stepCount: tutorialSteps.length, startTour, status, isTourOpen }),
    [startTour, status, isTourOpen],
  )

  return (
    <TutorialContext.Provider value={value}>
      {children}

      <TutorialDialog
        open={isTourOpen}
        stepIndex={stepIndex}
        onClose={() => setIsTourOpen(false)}
        onBack={handleBack}
        onNext={handleNext}
        onSkip={handleSkip}
        onFinish={handleFinish}
      />
    </TutorialContext.Provider>
  )
}

export function useTutorial(): TutorialContextValue {
  const context = useContext(TutorialContext)
  if (!context) {
    throw new Error('useTutorial must be used inside <TutorialProvider>')
  }
  return context
}
