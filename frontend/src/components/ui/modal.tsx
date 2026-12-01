import * as React from 'react'
import * as DialogPrimitive from '@radix-ui/react-dialog'
import { X } from 'lucide-react'

import { cn } from '@/lib/utils'

/**
 * A centred dialog. `ModalContent` is deliberately positioned with transforms
 * only (no enter animation) so it stays centred, and it scrolls internally on
 * short screens instead of pushing buttons off the viewport.
 */
const Modal = DialogPrimitive.Root
const ModalClose = DialogPrimitive.Close
const ModalTitle = DialogPrimitive.Title
const ModalDescription = DialogPrimitive.Description

const ModalContent = React.forwardRef<
  React.ComponentRef<typeof DialogPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Content> & { hideClose?: boolean }
>(({ className, children, hideClose = false, ...props }, ref) => (
  <DialogPrimitive.Portal>
    <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-[2px]" />
    <DialogPrimitive.Content
      ref={ref}
      className={cn(
        'fixed left-1/2 top-1/2 z-50 max-h-[92vh] w-[calc(100%-2rem)] max-w-xl -translate-x-1/2 -translate-y-1/2',
        'overflow-y-auto rounded-2xl border border-border bg-card p-5 shadow-popover sm:p-6',
        className,
      )}
      {...props}
    >
      {children}
      {!hideClose && (
        <DialogPrimitive.Close
          className="absolute right-3.5 top-3.5 grid size-8 place-items-center rounded-md text-slate-400 transition-colors hover:bg-secondary hover:text-slate-700"
          aria-label="Close"
        >
          <X className="size-4" />
        </DialogPrimitive.Close>
      )}
    </DialogPrimitive.Content>
  </DialogPrimitive.Portal>
))
ModalContent.displayName = 'ModalContent'

export { Modal, ModalClose, ModalContent, ModalTitle, ModalDescription }
