import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Upload } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/hooks/useAuth'
import { usePayrollEmployeeRow } from '@/modules/hr/leave/usePayrollEmployeeRow'
import { getErrorMessage } from '@/lib/utils'
import type { Database } from '@/types/database'

type Kind = Database['public']['Enums']['crm_onboarding_deliverable_kind']

const KIND_LABEL: Record<Kind, string> = {
  territory_map_upload: 'Territory map / coverage artifact',
  field_video_pitch: 'Field execution video',
  phase_reflection_video: 'Phase reflection clip',
}

export default function OnboardingDeliverablesUploadPanel({ profileId }: { profileId?: string }) {
  const qc = useQueryClient()
  const { user } = useAuth()
  const { data: emp } = usePayrollEmployeeRow(profileId)
  const [kind, setKind] = useState<Kind>('territory_map_upload')
  const [file, setFile] = useState<File | null>(null)

  const onboardingActive =
    !!emp?.commercial_onboarding_start_date && !emp.commercial_onboarding_completed_at

  const submitMutation = useMutation({
    mutationFn: async () => {
      if (!user?.id || !emp?.id || !file) throw new Error('Choose a file and ensure payroll linkage.')
      const maxBytes = 100 * 1024 * 1024
      if (file.size > maxBytes) throw new Error('File too large (max 100 MB).')
      const safe = file.name.replace(/[^\w.-]+/g, '_')
      const path = `${user.id}/${Date.now()}_${safe}`
      const { error: upErr } = await supabase.storage.from('onboarding-deliverables').upload(path, file, {
        cacheControl: '3600',
        upsert: false,
        contentType: file.type || undefined,
      })
      if (upErr) throw upErr

      const { data: phaseRaw, error: phErr } = await supabase.rpc('commercial_onboarding_phase_for_employee', {
        p_employee_id: emp.id,
      })
      if (phErr) throw phErr
      const phaseVal = typeof phaseRaw === 'number' ? phaseRaw : 1

      const { error: insErr } = await supabase.from('crm_onboarding_deliverables').insert({
        employee_id: emp.id,
        profile_id: user.id,
        kind,
        storage_path: path,
        original_filename: file.name,
        mime_type: file.type || null,
        file_size_bytes: file.size,
        phase_at_submit: Math.min(Math.max(phaseVal, 1), 4),
        review_status: 'pending_review',
      })
      if (insErr) throw insErr
    },
    onSuccess: async () => {
      toast.success('Deliverable uploaded for review.')
      setFile(null)
      await qc.invalidateQueries({ queryKey: ['crm_onboarding_deliverables_admin'] })
    },
    onError: (e) => toast.error(getErrorMessage(e)),
  })

  if (!profileId || !emp || !onboardingActive) return null

  return (
    <div className="mt-4 rounded-xl border border-white/10 bg-black/25 p-4 space-y-3 max-w-xl">
      <p className="text-[11px] font-semibold uppercase tracking-widest text-zinc-400">Submit deliverable</p>
      <div className="space-y-1.5">
        <Label className="text-xs text-zinc-500">Artifact type</Label>
        <Select value={kind} onValueChange={(v) => setKind(v as Kind)}>
          <SelectTrigger className="bg-black/40 border-white/10 text-white">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {(Object.keys(KIND_LABEL) as Kind[]).map((k) => (
              <SelectItem key={k} value={k}>
                {KIND_LABEL[k]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="space-y-1.5">
        <Label className="text-xs text-zinc-500">File (video, PDF, or image)</Label>
        <InputFile onPick={setFile} file={file} />
      </div>
      <Button type="button" size="sm" disabled={!file || submitMutation.isPending} onClick={() => submitMutation.mutate()} className="gap-2">
        <Upload className="w-3.5 h-3.5" />
        {submitMutation.isPending ? 'Uploading…' : 'Upload for HR review'}
      </Button>
      <p className="text-[10px] text-zinc-500 leading-relaxed">
        Uploads route to HR&apos;s onboarding console — keep clips concise and compliant with local consent norms.
      </p>
    </div>
  )
}

function InputFile({ file, onPick }: { file: File | null; onPick: (f: File | null) => void }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <input
        type="file"
        accept="video/mp4,video/webm,video/quicktime,image/png,image/jpeg,application/pdf"
        className="text-xs text-zinc-300 file:mr-3 file:rounded-md file:border file:border-white/15 file:bg-white/10 file:px-2 file:py-1"
        onChange={(e) => onPick(e.target.files?.[0] ?? null)}
      />
      {file ? (
        <span className="text-[11px] text-zinc-400 truncate max-w-[200px]" title={file.name}>
          {file.name}
        </span>
      ) : null}
    </div>
  )
}
