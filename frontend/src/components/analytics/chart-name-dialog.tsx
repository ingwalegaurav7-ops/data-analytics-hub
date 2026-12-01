import { useState, type ReactNode } from 'react'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Modal,
  ModalContent,
  ModalDescription,
  ModalTitle,
} from '@/components/ui/modal'

interface ChartNameDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  description: string
  initialName?: string
  submitLabel: string
  details?: ReactNode
  onSubmit: (name: string) => void
}

function ChartNameForm({
  onOpenChange,
  title,
  description,
  initialName,
  submitLabel,
  details,
  onSubmit,
}: Omit<ChartNameDialogProps, 'open'>) {
  const [name, setName] = useState(initialName ?? '')
  const trimmed = name.trim()

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        if (!trimmed) return
        onSubmit(trimmed)
        onOpenChange(false)
      }}
    >
      <ModalTitle className="pr-8 text-[15px] font-semibold text-slate-900">{title}</ModalTitle>
      <ModalDescription className="mt-1 text-[12px] leading-relaxed text-muted-foreground">
        {description}
      </ModalDescription>

      {details && <div className="mt-3">{details}</div>}

      <label className="mt-4 block space-y-1">
        <span className="text-[10.5px] font-semibold uppercase tracking-wide text-muted-foreground">
          Chart view name
        </span>
        <Input
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder="e.g. Electronics revenue by city"
          maxLength={60}
          autoFocus
          required
          aria-label="Chart view name"
          className="h-9 text-[12.5px]"
        />
      </label>
      <p className="mt-1 text-right text-[10px] tabular-nums text-muted-foreground">
        {name.length}/60
      </p>

      <div className="mt-4 flex flex-wrap justify-end gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => onOpenChange(false)}
        >
          Cancel
        </Button>
        <Button type="submit" size="sm" disabled={!trimmed}>
          {submitLabel}
        </Button>
      </div>
    </form>
  )
}

export function ChartNameDialog({ open, ...props }: ChartNameDialogProps) {
  return (
    <Modal open={open} onOpenChange={props.onOpenChange}>
      <ModalContent className="max-w-md">
        <ChartNameForm {...props} />
      </ModalContent>
    </Modal>
  )
}
