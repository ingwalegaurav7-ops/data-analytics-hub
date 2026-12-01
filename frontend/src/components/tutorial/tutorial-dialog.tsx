import { ArrowLeft, ArrowRight, Check, Info } from 'lucide-react'

import { Modal, ModalContent, ModalDescription, ModalTitle } from '@/components/ui/modal'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Progress } from '@/components/ui/progress'
import { tutorialSteps } from '@/config/tutorial'

interface TutorialDialogProps {
  open: boolean
  stepIndex: number
  onClose: () => void
  onBack: () => void
  onNext: () => void
  onSkip: () => void
  onFinish: () => void
}

export function TutorialDialog({
  open,
  stepIndex,
  onClose,
  onBack,
  onNext,
  onSkip,
  onFinish,
}: TutorialDialogProps) {
  const total = tutorialSteps.length
  const step = tutorialSteps[stepIndex]
  const isFirst = stepIndex === 0
  const isLast = stepIndex === total - 1
  const Icon = step.icon

  return (
    <Modal open={open} onOpenChange={(next) => !next && onClose()}>
      <ModalContent className="max-w-2xl" hideClose aria-describedby="tutorial-summary" onEscapeKeyDown={(event) => event.preventDefault()}
        onPointerDownOutside={(event) => event.preventDefault()}
        onInteractOutside={(event) => event.preventDefault()}>
        <div className="flex items-start gap-3.5 pr-8">
          <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-primary-soft text-primary">
            <Icon className="size-5" aria-hidden="true" />
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-[10.5px] font-bold uppercase tracking-[0.12em] text-primary">
                {step.eyebrow}
              </p>
              <Badge variant="secondary" className="shrink-0">
                Step {stepIndex + 1} of {total}
              </Badge>
            </div>
            <ModalTitle className="mt-1 text-lg font-semibold leading-snug text-slate-900">
              {step.title}
            </ModalTitle>
          </div>
        </div>

        <Progress
          value={((stepIndex + 1) / total) * 100}
          className="mt-4 h-1.5"
          aria-label={`Step ${stepIndex + 1} of ${total}`}
        />

        <ModalDescription
          id="tutorial-summary"
          className="mt-4 text-[13px] leading-relaxed text-slate-600"
        >
          {step.summary}
        </ModalDescription>

        <div className="mt-4 rounded-xl border border-border/80 bg-secondary/40 p-4">
          <p className="text-[11px] font-bold uppercase tracking-[0.1em] text-slate-500">
            What to click
          </p>
          <ol className="mt-2.5 space-y-2">
            {step.clicks.map((click, index) => (
              <li key={click} className="flex items-start gap-2.5 text-[12.5px] text-slate-700">
                <span className="mt-px grid size-[18px] shrink-0 place-items-center rounded-full bg-card text-[10px] font-bold text-primary ring-1 ring-border">
                  {index + 1}
                </span>
                <span className="leading-relaxed">{click}</span>
              </li>
            ))}
          </ol>
        </div>

        <p className="mt-3 flex items-start gap-2 text-[12.5px] leading-relaxed text-slate-600">
          <ArrowRight className="mt-0.5 size-3.5 shrink-0 text-primary" aria-hidden="true" />
          <span>
            <span className="font-semibold text-slate-900">What happens next: </span>
            {step.next}
          </span>
        </p>

        {step.comingSoon && (
          <p className="mt-3 flex items-start gap-2 rounded-lg border border-amber-200/80 bg-amber-50/70 px-3 py-2.5 text-[12px] leading-relaxed text-amber-900">
            <Info className="mt-0.5 size-3.5 shrink-0 text-amber-600" aria-hidden="true" />
            <span>
              <span className="font-semibold">Coming soon — </span>
              {step.comingSoon}
            </span>
          </p>
        )}

        <div className="mt-5 flex flex-col-reverse gap-2 border-t border-border/70 pt-4 sm:flex-row sm:items-center">
          <Button variant="ghost" size="sm" className="sm:mr-auto" onClick={onSkip}>
            Skip
          </Button>

          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={onBack} disabled={isFirst}>
              <ArrowLeft className="size-3.5" />
              Back
            </Button>

            {isLast ? (
              <Button size="sm" onClick={onFinish}>
                <Check className="size-4" />
                Finish
              </Button>
            ) : (
              <Button size="sm" onClick={onNext}>
                Next
                <ArrowRight className="size-3.5" />
              </Button>
            )}
          </div>
        </div>
      </ModalContent>
    </Modal>
  )
}
