import { Lock } from 'lucide-react'
import Badge from '@/components/ui/Badge'

interface Props {
  hustleIndex: number | null
  academicPride: number | null
  integrityScore: number | null
}

function ScoreBar({ label, value }: { label: string; value: number | null }) {
  const v = value ?? 0
  return (
    <div>
      <div className="flex justify-between text-xs mb-1">
        <span className="text-muted-foreground">{label}</span>
        <span className="font-mono font-medium">{value != null ? `${value}/5` : '—'}</span>
      </div>
      <div className="h-2 rounded-full bg-muted overflow-hidden">
        <div
          className="h-full bg-primary rounded-full transition-all"
          style={{ width: `${Math.min(100, (v / 5) * 100)}%` }}
        />
      </div>
    </div>
  )
}

/** Admin / CEO only — Architecture §1.1 hidden HCP metadata. */
export default function HifePsychographicsPanel({
  hustleIndex,
  academicPride,
  integrityScore,
}: Props) {
  return (
    <section className="rounded-xl border border-amber-200/80 dark:border-amber-800 bg-amber-50/40 dark:bg-amber-950/20 p-4">
      <div className="flex items-center gap-2 mb-3">
        <Lock className="w-4 h-4 text-amber-700 dark:text-amber-400" />
        <h2 className="text-sm font-semibold">Psychographics</h2>
        <Badge label="Admin only" variant="gray" />
      </div>
      <p className="text-xs text-muted-foreground mb-4">
        Hustle index, academic pride, and integrity scores are visible only to CEO and admin (Black Box).
      </p>
      <div className="space-y-3">
        <ScoreBar label="Hustle index" value={hustleIndex} />
        <ScoreBar label="Academic pride" value={academicPride} />
        <ScoreBar label="Integrity score" value={integrityScore} />
      </div>
    </section>
  )
}
