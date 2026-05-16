import { useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ArrowLeft, Plus, Stethoscope, UserRound } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import Badge from '@/components/ui/Badge'
import Spinner from '@/components/ui/Spinner'
import HifeCrmGate from '@/modules/hife/HifeCrmGate'
import { useCrmDoctorsList, useCrmDoctorMutations } from '@/modules/hife/useCrmDoctors'
import { crmDoctorDisplayName, effectiveDoctorClassification } from '@/modules/hife/crmDoctorTypes'
import { segmentBadgeVariant } from '@/modules/hife/doctorClassification'
import { useAuth } from '@/hooks/useAuth'
import { getErrorMessage } from '@/lib/utils'

export default function CrmDoctorsListPage() {
  const navigate = useNavigate()
  const { user } = useAuth()
  const { data: doctors = [], isLoading, error } = useCrmDoctorsList()
  const { createDoctor } = useCrmDoctorMutations()
  const [q, setQ] = useState('')

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase()
    if (!needle) return doctors
    return doctors.filter((d) => {
      const hay = [
        crmDoctorDisplayName(d),
        d.medical_specialty,
        d.workplace_name,
        d.county,
        d.phone_primary,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
      return hay.includes(needle)
    })
  }, [doctors, q])

  async function addDoctor() {
    try {
      const id = await createDoctor.mutateAsync({
        assigned_rep_profile_id: user?.id ?? null,
        created_by_profile_id: user?.id ?? null,
      })
      toast.success('Doctor profile created — add details on the profile page.')
      navigate(`/crm/doctors/${id}`)
    } catch (e) {
      toast.error(getErrorMessage(e))
    }
  }

  return (
    <HifeCrmGate>
      <div className="space-y-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <Link
              to="/crm"
              className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground mb-3"
            >
              <ArrowLeft className="w-4 h-4" aria-hidden />
              HIFE CRM
            </Link>
            <h1 className="text-2xl font-semibold tracking-tight flex items-center gap-2">
              <Stethoscope className="w-6 h-6 text-primary" aria-hidden />
              Doctor CRM
            </h1>
            <p className="text-sm text-muted-foreground mt-1 max-w-xl">
              Med Rep discovery — flexible HCP profiles, A/B/C classification, and visit capture.
            </p>
          </div>
          <Button type="button" onClick={() => void addDoctor()} disabled={createDoctor.isPending}>
            <Plus className="w-4 h-4 mr-1.5" aria-hidden />
            New doctor
          </Button>
        </div>

        <Input
          placeholder="Search name, specialty, workplace, county, phone…"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          className="max-w-md"
        />

        {isLoading && (
          <div className="flex justify-center py-16">
            <Spinner />
          </div>
        )}

        {error && (
          <p className="text-sm text-destructive">{getErrorMessage(error)}</p>
        )}

        {!isLoading && !error && filtered.length === 0 && (
          <div className="rounded-xl border border-dashed border-border bg-muted/20 px-6 py-12 text-center">
            <UserRound className="w-10 h-10 text-muted-foreground mx-auto mb-3" aria-hidden />
            <p className="text-sm text-muted-foreground">
              {doctors.length === 0
                ? 'No doctors in the registry yet. Create your first profile to start detailing.'
                : 'No doctors match your search.'}
            </p>
          </div>
        )}

        {!isLoading && filtered.length > 0 && (
          <div className="rounded-xl border border-border bg-card overflow-hidden divide-y divide-border">
            {filtered.map((d) => {
              const seg = effectiveDoctorClassification(d)
              return (
                <Link
                  key={d.id}
                  to={`/crm/doctors/${d.id}`}
                  className="flex flex-wrap items-center gap-3 px-4 py-3 hover:bg-muted/40 transition-colors"
                >
                  <div className="min-w-0 flex-1">
                    <p className="font-medium truncate">{crmDoctorDisplayName(d)}</p>
                    <p className="text-xs text-muted-foreground truncate">
                      {[d.medical_specialty, d.workplace_name, d.county].filter(Boolean).join(' · ') ||
                        'Profile incomplete'}
                    </p>
                  </div>
                  <Badge label={seg} variant={segmentBadgeVariant(seg)} />
                  {d.last_contact_date && (
                    <span className="text-[11px] text-muted-foreground tabular-nums">
                      Last visit {d.last_contact_date}
                    </span>
                  )}
                </Link>
              )
            })}
          </div>
        )}
      </div>
    </HifeCrmGate>
  )
}
