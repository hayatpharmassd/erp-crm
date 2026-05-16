import { useMemo, useCallback } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  APP_ROUTE_REGISTRY,
  commandSearchBlob,
  hrefForAppRoute,
  sectionsInOrder,
} from '@/lib/appRoutes'
import { useCommandPaletteStore } from '@/store/useCommandPaletteStore'
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command'
import {
  Dialog,
  DialogContent,
  DialogTitle,
} from '@/components/ui/dialog'

export default function CommandPalette() {
  const open = useCommandPaletteStore((s) => s.open)
  const setOpen = useCommandPaletteStore((s) => s.setOpen)
  const navigate = useNavigate()

  const bySection = useMemo(() => {
    const m = new Map<string, typeof APP_ROUTE_REGISTRY>()
    for (const r of APP_ROUTE_REGISTRY) {
      const list = m.get(r.section) ?? []
      list.push(r)
      m.set(r.section, list)
    }
    return m
  }, [])

  const sectionOrder = useMemo(() => sectionsInOrder(), [])

  const go = useCallback(
    (path: string) => {
      navigate(hrefForAppRoute(path))
      setOpen(false)
    },
    [navigate, setOpen],
  )

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent
        showCloseButton
        className="top-[min(12rem,18vh)] max-w-lg translate-y-0 gap-0 overflow-hidden border-border p-0 sm:max-w-xl"
        onCloseAutoFocus={(e) => e.preventDefault()}
      >
        <DialogTitle className="sr-only">Go to page</DialogTitle>
        <Command shouldFilter className="rounded-none border-0 shadow-none">
          <CommandInput placeholder="Search pages, reports, settings…" />
          <CommandList>
            <CommandEmpty>No matching pages.</CommandEmpty>
            {sectionOrder.map((section) => {
              const items = bySection.get(section)
              if (!items?.length) return null
              return (
                <CommandGroup key={section} heading={section}>
                  {items.map((r) => (
                    <CommandItem
                      key={r.path === '' ? 'index' : r.path}
                      value={commandSearchBlob(r)}
                      onSelect={() => go(r.path)}
                    >
                      <span className="min-w-0 flex-1 truncate font-medium">{r.title}</span>
                      <span className="shrink-0 font-mono text-[10px] text-muted-foreground tabular-nums">
                        {r.path === '' ? '/' : `/${r.path}`}
                      </span>
                    </CommandItem>
                  ))}
                </CommandGroup>
              )
            })}
          </CommandList>
        </Command>
        <p className="border-t border-border bg-muted/40 px-3 py-2 text-[11px] text-muted-foreground">
          Tip: press <kbd className="rounded border border-border bg-background px-1 font-mono">/</kbd> on the
          cashbook to jump to its search field; use this palette from anywhere with{' '}
          <kbd className="rounded border border-border bg-background px-1 font-mono">⌘K</kbd> or{' '}
          <kbd className="rounded border border-border bg-background px-1 font-mono">Ctrl+K</kbd>.
        </p>
      </DialogContent>
    </Dialog>
  )
}
