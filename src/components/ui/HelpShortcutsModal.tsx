import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'

interface Props {
  onClose: () => void
}

const SHORTCUTS: { keys: string; label: string }[] = [
  { keys: '⌘ K / Ctrl+K', label: 'Open page finder' },
  { keys: 'n', label: 'New entry (on supported pages)' },
  { keys: '/', label: 'Focus search (cashbook)' },
  { keys: 'Esc', label: 'Close modal or dialog' },
  { keys: '?', label: 'Show this help' },
]

export default function HelpShortcutsModal({ onClose }: Props) {
  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose() }}>
      <DialogContent className="gap-0 overflow-hidden p-0 sm:max-w-md" showCloseButton>
        <DialogHeader className="border-b border-border px-6 py-4 text-left">
          <DialogTitle className="text-base">Keyboard shortcuts</DialogTitle>
        </DialogHeader>
        <div className="space-y-2.5 px-6 py-4">
          {SHORTCUTS.map(({ keys, label }) => (
            <div key={keys} className="flex items-center justify-between gap-4 text-sm">
              <span className="text-muted-foreground">{label}</span>
              <kbd className="shrink-0 rounded-md border border-border bg-muted px-2 py-1 font-mono text-[11px] font-medium text-foreground tabular-nums">
                {keys}
              </kbd>
            </div>
          ))}
          <p className="border-t border-border pt-3 text-xs text-muted-foreground">
            Shortcuts are disabled while typing in a field, except ⌘K / Ctrl+K to open the page finder.
          </p>
        </div>
      </DialogContent>
    </Dialog>
  )
}
