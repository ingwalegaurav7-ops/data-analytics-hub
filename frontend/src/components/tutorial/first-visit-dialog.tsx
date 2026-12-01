import { Compass, Sparkles } from 'lucide-react'

import { Modal, ModalContent, ModalDescription, ModalTitle } from '@/components/ui/modal'
import { Button } from '@/components/ui/button'
import { product } from '@/config/product'
import { tutorialSteps } from '@/config/tutorial'

interface FirstVisitDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  onStart: () => void
  onSkip: () => void
}

/**
 * Shown once per browser, on the first visit to the dashboard. Offers the tour
 * or a clean skip; either choice is remembered.
 */
export function FirstVisitDialog({ open, onOpenChange, onStart, onSkip }: FirstVisitDialogProps) {
  return (
    <Modal open={open} onOpenChange={onOpenChange}>
      <ModalContent className="max-w-md text-center">
        <span className="mx-auto grid size-12 place-items-center rounded-2xl bg-primary-soft text-primary">
          <Sparkles className="size-6" aria-hidden="true" />
        </span>

        <p className="mt-3.5 text-[10.5px] font-bold uppercase tracking-[0.12em] text-primary">
          Welcome
        </p>
        <ModalTitle className="mt-1 text-xl font-semibold tracking-tight text-slate-900">
          {product.name}
        </ModalTitle>
        <p className="mt-1.5 text-[11.5px] font-semibold tracking-wide text-primary/90">
          {product.tagline}
        </p>

        <ModalDescription className="mx-auto mt-3 max-w-sm text-[12.5px] leading-relaxed text-slate-600">
          {product.description}
        </ModalDescription>

        <div className="mt-5 flex flex-col gap-2">
          <Button onClick={onStart}>
            <Compass className="size-4" />
            Start tour
          </Button>
          <Button variant="ghost" size="sm" onClick={onSkip}>
            Skip for now
          </Button>
        </div>

        <p className="mt-3 text-[11px] text-muted-foreground">
          The tour takes about a minute — {tutorialSteps.length} short steps.
        </p>
      </ModalContent>
    </Modal>
  )
}
