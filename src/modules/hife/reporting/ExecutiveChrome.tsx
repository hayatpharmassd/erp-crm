import { cn } from '@/lib/utils'
import { erpCardCls } from '@/lib/erpTheme'

/** Light executive shell for CRM / analytics surfaces. */
export function ChromeExecutiveShell({
  eyebrow,
  title,
  subtitle,
  children,
  className,
  variant = 'default',
}: {
  eyebrow?: string
  title: string
  subtitle?: string
  children: React.ReactNode
  className?: string
  variant?: 'default' | 'analytics'
}) {
  return (
    <section
      className={cn(
        erpCardCls,
        'relative overflow-hidden text-[#1F2937]',
        variant === 'analytics' && 'ring-1 ring-[#E0E3E6]/80',
        className,
      )}
    >
      {variant === 'analytics' ? (
        <div
          className="pointer-events-none absolute inset-0 opacity-40 bg-[linear-gradient(to_right,rgba(224,227,230,0.6)_1px,transparent_1px),linear-gradient(to_bottom,rgba(224,227,230,0.6)_1px,transparent_1px)] bg-[size:28px_28px]"
          aria-hidden
        />
      ) : null}
      <div className="relative px-5 py-5 sm:px-7 sm:py-6 space-y-5">
        <header
          className={cn(
            'space-y-1.5 border-b border-[#E0E3E6] pb-4',
            variant === 'analytics' && 'rounded-xl border border-[#E0E3E6] bg-[#F7F9FB] px-4 py-3',
          )}
        >
          {eyebrow ? (
            <p className="text-[10px] font-semibold uppercase tracking-[0.22em] text-[#6B7280]">{eyebrow}</p>
          ) : null}
          <h2 className="text-xl sm:text-2xl font-semibold tracking-tight text-[#1F2937]">{title}</h2>
          {subtitle ? (
            <p className="text-xs sm:text-sm text-[#6B7280] max-w-3xl leading-relaxed">{subtitle}</p>
          ) : null}
        </header>
        {children}
      </div>
    </section>
  )
}
