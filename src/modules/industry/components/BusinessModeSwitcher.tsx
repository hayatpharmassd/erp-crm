import { cn } from '@/lib/utils'
import { Label } from '@/components/ui/label'
import { INDUSTRY_REGISTRY } from '../registry'
import { INDUSTRY_TYPES, type IndustryType } from '../types'

interface Props {
  value: IndustryType
  onChange: (next: IndustryType) => void
  compact?: boolean
  disabled?: boolean
}

export default function BusinessModeSwitcher({ value, onChange, compact, disabled }: Props) {
  return (
    <section className="rounded-xl border border-border bg-card overflow-hidden">
      <div className="border-b border-border bg-muted/40 px-4 py-3">
        <Label className="text-sm font-semibold text-foreground">Business mode</Label>
        {!compact && (
          <p className="text-xs text-muted-foreground mt-0.5 max-w-2xl">
            Reconfigures industry-specific sidebar links and invoice grid columns. The core ledger,
            journal, and cashbook stay unchanged — only extension modules toggle by mode.
          </p>
        )}
      </div>
      <div className={cn('grid gap-2 p-4', compact ? 'grid-cols-1 sm:grid-cols-2' : 'sm:grid-cols-2')}>
        {INDUSTRY_TYPES.map((type) => {
          const profile = INDUSTRY_REGISTRY[type]
          const selected = value === type
          return (
            <button
              key={type}
              type="button"
              disabled={disabled}
              onClick={() => onChange(type)}
              className={cn(
                'rounded-lg border px-3 py-2.5 text-left transition-colors',
                selected
                  ? 'border-primary bg-primary/5 ring-1 ring-primary/30'
                  : 'border-border bg-background hover:bg-muted/50',
                disabled && 'opacity-60 pointer-events-none',
              )}
            >
              <p className="text-sm font-medium text-foreground">{profile.label}</p>
              <p className="text-[11px] text-muted-foreground mt-0.5 leading-snug">{profile.shortDescription}</p>
            </button>
          )
        })}
      </div>
    </section>
  )
}
