import * as React from 'react'
import { Collapsible as CollapsiblePrimitive } from 'radix-ui'
import { ChevronDown, type LucideIcon } from 'lucide-react'
import { cn } from '@/lib/utils'

export type NavGroupProps = {
  /** Section title shown on the trigger (e.g. Commercial Operations). */
  label: string
  /** Icon for the group trigger. */
  icon: LucideIcon
  /** When the sidebar rail is collapsed, groups flatten to icon-only links (no trigger). */
  collapsed?: boolean
  /** Radix default; keep false so the accordion stays compact until expanded. */
  defaultOpen?: boolean
  children: React.ReactNode
}

/**
 * Light-themed collapsible nav accordion — closed by default.
 */
export function NavGroup({ label, icon: Icon, collapsed, defaultOpen = false, children }: NavGroupProps) {
  const [open, setOpen] = React.useState(defaultOpen)

  if (collapsed) {
    return <div className="space-y-0.5">{children}</div>
  }

  return (
    <CollapsiblePrimitive.Root open={open} onOpenChange={setOpen} className="space-y-0.5">
      <CollapsiblePrimitive.Trigger
        type="button"
        className={cn(
          'flex w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-sm font-medium transition-colors outline-none',
          'text-neutral-700 hover:bg-neutral-100 hover:text-neutral-900',
          open && 'bg-neutral-100 text-neutral-900',
        )}
      >
        <Icon className="w-4 h-4 shrink-0 text-neutral-500" aria-hidden />
        <span className="flex-1 min-w-0 text-left truncate">{label}</span>
        <ChevronDown
          className={cn(
            'w-4 h-4 shrink-0 text-neutral-400 transition-transform duration-200',
            open && 'rotate-180',
          )}
          aria-hidden
        />
      </CollapsiblePrimitive.Trigger>
      <CollapsiblePrimitive.Content className="overflow-hidden data-[state=closed]:hidden">
        <div className="ml-2 border-l border-neutral-200 pl-2 space-y-0.5 py-0.5">{children}</div>
      </CollapsiblePrimitive.Content>
    </CollapsiblePrimitive.Root>
  )
}
