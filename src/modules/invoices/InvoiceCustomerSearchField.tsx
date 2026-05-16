import { useMemo, useState, useRef, useEffect } from 'react'
import { Check } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command'
import type { Customer } from '@/types'

export type InvoiceCustomerOption = Pick<Customer, 'id' | 'name' | 'contact_number' | 'customer_type'>

interface Props {
  customers: InvoiceCustomerOption[]
  valueId: string
  onChange: (id: string, customer: InvoiceCustomerOption | null) => void
  disabled?: boolean
  label?: string
  emptyHint?: string
}

export default function InvoiceCustomerSearchField({
  customers,
  valueId,
  onChange,
  disabled,
  label = 'Invoice customer',
  emptyHint = 'No customers match.',
}: Props) {
  const selected = useMemo(() => customers.find((c) => c.id === valueId) ?? null, [customers, valueId])
  const [open, setOpen] = useState(false)
  const wrapRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const close = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [open])

  return (
    <div className="space-y-1.5">
      {label && <label className="block text-sm font-medium text-foreground">{label}</label>}
      <div className="relative" ref={wrapRef}>
        <button
          type="button"
          disabled={disabled}
          onClick={() => !disabled && setOpen((o) => !o)}
          className={cn(
            'flex h-10 w-full items-center justify-between rounded-lg border border-input bg-background px-3 text-left text-sm ring-offset-background',
            'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
            disabled && 'cursor-not-allowed opacity-60',
            !disabled && 'hover:bg-muted/40',
          )}
        >
          <span className={cn('truncate', !selected && 'text-muted-foreground')}>
            {selected ? selected.name : 'Search or choose a client…'}
          </span>
        </button>
        {open && !disabled && (
          <>
            <div className="absolute left-0 right-0 top-full z-50 mt-1 overflow-hidden rounded-lg border border-border bg-popover shadow-md">
              <Command className="rounded-lg border-0">
                <CommandInput placeholder="Type to filter clients…" />
                <CommandList>
                  <CommandEmpty>{emptyHint}</CommandEmpty>
                  <CommandGroup>
                    <CommandItem
                      value="__clear__"
                      onSelect={() => {
                        onChange('', null)
                        setOpen(false)
                      }}
                      className="text-muted-foreground"
                    >
                      — Clear selection —
                    </CommandItem>
                    {customers.map((c) => (
                      <CommandItem
                        key={c.id}
                        value={`${c.name} ${c.contact_number ?? ''} ${c.customer_type ?? ''}`}
                        onSelect={() => {
                          onChange(c.id, c)
                          setOpen(false)
                        }}
                      >
                        <Check className={cn('mr-2 h-4 w-4 shrink-0', valueId === c.id ? 'opacity-100' : 'opacity-0')} />
                        <div className="min-w-0 flex-1">
                          <p className="truncate font-medium">{c.name}</p>
                          <p className="truncate text-xs text-muted-foreground capitalize">
                            {c.customer_type}
                            {c.contact_number ? ` · ${c.contact_number}` : ''}
                          </p>
                        </div>
                      </CommandItem>
                    ))}
                  </CommandGroup>
                </CommandList>
              </Command>
            </div>
          </>
        )}
      </div>
    </div>
  )
}
