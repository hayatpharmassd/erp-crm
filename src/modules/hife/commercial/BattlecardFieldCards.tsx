import { cn } from '@/lib/utils'

/** Premium Dark Chrome strips for hook + clinical proof (doctor visit + previews). */
export function BattlecardHookCard({
  hook,
  productLabel,
  className,
}: {
  hook: string
  productLabel?: string
  className?: string
}) {
  return (
    <div
      className={cn(
        'relative overflow-hidden rounded-xl border border-cyan-500/25 bg-gradient-to-br from-zinc-950 via-zinc-900 to-neutral-950',
        'shadow-[0_0_48px_-12px_rgba(56,189,248,0.35)] ring-1 ring-cyan-500/15',
        className,
      )}
    >
      <div
        className="pointer-events-none absolute inset-0 bg-[linear-gradient(to_right,rgba(255,255,255,0.035)_1px,transparent_1px),linear-gradient(to_bottom,rgba(255,255,255,0.035)_1px,transparent_1px)] bg-[size:20px_20px] opacity-40"
        aria-hidden
      />
      <div className="relative p-4 border-b border-white/[0.06] bg-black/30 backdrop-blur-sm">
        <p className="text-[10px] font-semibold uppercase tracking-[0.22em] text-cyan-300/90">Hook</p>
        {productLabel ? <p className="text-[11px] text-zinc-500 mt-1 truncate">{productLabel}</p> : null}
      </div>
      <p className="relative text-base sm:text-lg font-semibold leading-snug text-white tracking-tight px-4 py-4">{hook}</p>
    </div>
  )
}

export function BattlecardClinicalCard({
  lines,
  className,
}: {
  lines: string[]
  className?: string
}) {
  return (
    <div
      className={cn(
        'relative overflow-hidden rounded-xl border border-emerald-500/22 bg-gradient-to-br from-emerald-950/35 via-zinc-950 to-neutral-950',
        'shadow-[0_0_40px_-14px_rgba(52,211,153,0.28)] ring-1 ring-emerald-500/12',
        className,
      )}
    >
      <div className="relative px-4 py-3 border-b border-white/[0.06] bg-black/35 backdrop-blur-sm">
        <p className="text-[10px] font-semibold uppercase tracking-[0.22em] text-emerald-300/90">Clinical proof</p>
      </div>
      <ul className="relative space-y-3 px-4 py-4">
        {lines.length === 0 ? (
          <li className="text-sm text-zinc-500">No proof points configured.</li>
        ) : (
          lines.map((line, i) => (
            <li key={i} className="flex gap-3 text-sm text-zinc-100 leading-relaxed">
              <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-400 shadow-[0_0_10px_rgba(52,211,153,0.8)]" />
              <span>{line}</span>
            </li>
          ))
        )}
      </ul>
    </div>
  )
}
