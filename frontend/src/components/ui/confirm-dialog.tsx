import type { ReactNode } from 'react'
import { AlertTriangle, Loader2 } from 'lucide-react'

import { Button } from '@/components/ui/button'
import {
  Modal,
  ModalContent,
  ModalDescription,
  ModalTitle,
} from '@/components/ui/modal'
import { cn } from '@/lib/utils'

interface ConfirmDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  description: string
  confirmLabel?: string
  cancelLabel?: string
  tone?: 'danger' | 'primary'
  details?: ReactNode
  pending?: boolean
  onConfirm: () => void
}

export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  tone = 'danger',
  details,
  pending = false,
  onConfirm,
}: ConfirmDialogProps) {
  return (
    <Modal open={open} onOpenChange={(next) => !pending && onOpenChange(next)}>
      <ModalContent className="max-w-md">
        <div className="flex items-start gap-3 pr-8">
          <span
            className={cn(
              'grid size-9 shrink-0 place-items-center rounded-lg',
              tone === 'danger' ? 'bg-red-50 text-red-700' : 'bg-primary-soft text-primary',
            )}
          >
            <AlertTriangle className="size-5" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <ModalTitle className="text-[15px] font-semibold text-slate-900">{title}</ModalTitle>
            <ModalDescription className="mt-1 text-[12px] leading-relaxed text-muted-foreground">
              {description}
            </ModalDescription>
          </div>
        </div>

        {details && <div className="mt-3">{details}</div>}

        <div className="mt-5 flex flex-wrap justify-end gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            autoFocus
            disabled={pending}
            onClick={() => onOpenChange(false)}
          >
            {cancelLabel}
          </Button>
          <Button
            type="button"
            variant={tone === 'danger' ? 'destructive' : 'default'}
            size="sm"
            disabled={pending}
            onClick={onConfirm}
          >
            {pending && <Loader2 className="size-3.5 animate-spin" />}
            {confirmLabel}
          </Button>
        </div>
      </ModalContent>
    </Modal>
  )
}
