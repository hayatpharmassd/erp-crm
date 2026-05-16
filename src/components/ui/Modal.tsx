import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog'

interface Props {
  title: string
  onClose: () => void
  children: React.ReactNode
  footer?: React.ReactNode
  wide?: boolean
  /** When true, escape / backdrop click cannot dismiss (gridlock modals). */
  blocking?: boolean
}

export default function Modal({ title, onClose, children, footer, wide, blocking }: Props) {
  return (
    <Dialog open onOpenChange={(open) => { if (!open && !blocking) onClose() }}>
      <DialogContent
        className={wide ? 'sm:max-w-2xl' : 'sm:max-w-lg'}
        onEscapeKeyDown={blocking ? (e) => e.preventDefault() : undefined}
        onPointerDownOutside={blocking ? (e) => e.preventDefault() : undefined}
      >
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>
        <div className="overflow-y-auto max-h-[65vh] py-1">{children}</div>
        {footer && <DialogFooter>{footer}</DialogFooter>}
      </DialogContent>
    </Dialog>
  )
}
