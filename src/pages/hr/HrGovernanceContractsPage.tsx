import { useState } from 'react'
import { Link, Navigate } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { ScrollText, Download } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/hooks/useAuth'
import Spinner from '@/components/ui/Spinner'
import { effectiveAppRole } from '@/core/custody/custodyAccess'
import type { AppRole } from '@/types'
import type { Database } from '@/types/database'
import { buildSignedContractPdf } from '@/modules/hr/buildSignedContractPdf'

type Template = Database['public']['Tables']['hr_contract_templates']['Row']

type AssignRow = {
  id: string
  expires_at: string
  signed_at: string | null
  signature_png_base64: string | null
  profile_id: string
  rep: { full_name: string | null; email: string | null } | null
  template: { title: string; body_text: string } | null
}

export default function HrGovernanceContractsPage() {
  const qc = useQueryClient()
  const { profile, role, session } = useAuth()
  const effectiveRole = effectiveAppRole(profile, role, session) as AppRole | null
  const allowed = effectiveRole === 'hr_admin' || effectiveRole === 'admin' || effectiveRole === 'ceo'

  const templatesQ = useQuery({
    queryKey: ['hr_contract_templates'],
    enabled: allowed,
    queryFn: async () => {
      const { data, error } = await supabase.from('hr_contract_templates').select('*').order('updated_at', { ascending: false })
      if (error) throw error
      return (data ?? []) as Template[]
    },
  })

  const assignQ = useQuery({
    queryKey: ['hr_contract_assignments_admin'],
    enabled: allowed,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('hr_contract_assignments')
        .select(
          'id, expires_at, signed_at, signature_png_base64, profile_id, rep:profiles!hr_contract_assignments_profile_id_fkey(full_name, email), template:hr_contract_templates(title, body_text)',
        )
        .order('expires_at', { ascending: true })
        .limit(100)
      if (error) throw error
      return (data ?? []) as AssignRow[]
    },
  })

  const repsQ = useQuery({
    queryKey: ['hr_contract_rep_picker'],
    enabled: allowed,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('profiles')
        .select('id, full_name, email')
        .eq('status', 'active')
        .in('app_role', ['sales_representative', 'marketing_representative'])
        .order('full_name')
        .limit(400)
      if (error) throw error
      return data ?? []
    },
  })

  const [tCountry, setTCountry] = useState<'SS' | 'KE'>('SS')
  const [tTitle, setTTitle] = useState('')
  const [tBody, setTBody] = useState('')

  const addTemplateM = useMutation({
    mutationFn: async () => {
      if (!tTitle.trim() || !tBody.trim()) throw new Error('Title and body are required.')
      const { error } = await supabase.from('hr_contract_templates').insert({
        country_code: tCountry,
        title: tTitle.trim(),
        body_text: tBody.trim(),
      })
      if (error) throw error
    },
    onSuccess: () => {
      toast.success('Template added.')
      void qc.invalidateQueries({ queryKey: ['hr_contract_templates'] })
      setTTitle('')
      setTBody('')
    },
    onError: (e: Error) => toast.error(e.message),
  })

  const [aProfile, setAProfile] = useState('')
  const [aTemplate, setATemplate] = useState('')
  const [aExpires, setAExpires] = useState('')

  const assignM = useMutation({
    mutationFn: async () => {
      if (!aProfile || !aTemplate || !aExpires) throw new Error('Rep, template, and expiry date are required.')
      const { error } = await supabase.from('hr_contract_assignments').insert({
        profile_id: aProfile,
        template_id: aTemplate,
        expires_at: aExpires,
      })
      if (error) throw error
    },
    onSuccess: () => {
      toast.success('Assignment created — rep will see it on Sign contract.')
      void qc.invalidateQueries({ queryKey: ['hr_contract_assignments_admin'] })
    },
    onError: (e: Error) => toast.error(e.message),
  })

  async function downloadSignedPdf(row: AssignRow) {
    if (!row.template?.body_text || !row.signature_png_base64 || !row.signed_at) {
      toast.error('Missing signature data for this assignment.')
      return
    }
    const signer = row.rep?.full_name?.trim() || row.rep?.email || 'Representative'
    const png = row.signature_png_base64.startsWith('data:')
      ? row.signature_png_base64
      : `data:image/png;base64,${row.signature_png_base64}`
    try {
      const bytes = await buildSignedContractPdf({
        title: row.template.title,
        bodyText: row.template.body_text,
        signerName: signer,
        signedAtLabel: new Date(row.signed_at).toLocaleString(),
        signaturePngBase64: png,
        watermarkLines: ['HIFE HR · STAFF CONTRACT · CONTROLLED COPY', 'SIGNED ELECTRONICALLY — DO NOT ALTER'],
      })
      const blob = new Blob([bytes as BlobPart], { type: 'application/pdf' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `staff-contract-${row.template.title.replace(/\s+/g, '-')}-${row.id.slice(0, 8)}.pdf`
      a.click()
      URL.revokeObjectURL(url)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'PDF build failed')
    }
  }

  if (!allowed) return <Navigate to="/" replace />

  return (
    <div className="max-w-4xl space-y-10">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight flex items-center gap-2">
          <ScrollText className="w-6 h-6" aria-hidden />
          Staff contracts (HR governance)
        </h1>
        <p className="text-sm text-muted-foreground mt-1">
          Publish templates and assign them to reps. Signed agreements use the in-app signature pad on the rep side;
          download watermarked PDFs from recent assignments below.
        </p>
        <Link to="/hr" className="text-xs text-primary underline-offset-4 hover:underline mt-2 inline-block">
          ← HR workspace
        </Link>
      </div>

      <section className="rounded-xl border border-border bg-card p-4 space-y-3">
        <p className="text-sm font-medium">New template</p>
        <div className="grid gap-2 sm:grid-cols-2">
          <div className="space-y-1">
            <Label>Country</Label>
            <Select value={tCountry} onValueChange={(v) => setTCountry(v as 'SS' | 'KE')}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="SS">South Sudan</SelectItem>
                <SelectItem value="KE">Kenya</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <Label>Title</Label>
            <Input value={tTitle} onChange={(e) => setTTitle(e.target.value)} placeholder="e.g. Zero-cost field charter" />
          </div>
        </div>
        <div className="space-y-1">
          <Label>Body</Label>
          <Textarea rows={8} value={tBody} onChange={(e) => setTBody(e.target.value)} className="font-mono text-xs" />
        </div>
        <Button type="button" disabled={addTemplateM.isPending} onClick={() => addTemplateM.mutate()}>
          Save template
        </Button>
      </section>

      <section className="rounded-xl border border-border bg-card p-4 space-y-3">
        <p className="text-sm font-medium">Assign to rep</p>
        <div className="grid gap-2 sm:grid-cols-2">
          <div className="space-y-1">
            <Label>Rep</Label>
            <Select value={aProfile || '__'} onValueChange={(v) => setAProfile(v === '__' ? '' : v)}>
              <SelectTrigger>
                <SelectValue placeholder="Select rep" />
              </SelectTrigger>
              <SelectContent className="max-h-64">
                <SelectItem value="__">Select…</SelectItem>
                {(repsQ.data ?? []).map((r) => (
                  <SelectItem key={r.id} value={r.id}>
                    {r.full_name ?? r.email}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <Label>Template</Label>
            <Select value={aTemplate || '__'} onValueChange={(v) => setATemplate(v === '__' ? '' : v)}>
              <SelectTrigger>
                <SelectValue placeholder="Template" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__">Select…</SelectItem>
                {(templatesQ.data ?? []).map((t) => (
                  <SelectItem key={t.id} value={t.id}>
                    {t.title}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
        <div className="space-y-1 max-w-xs">
          <Label>Expires</Label>
          <Input type="date" value={aExpires} onChange={(e) => setAExpires(e.target.value)} />
        </div>
        <Button type="button" disabled={assignM.isPending} onClick={() => assignM.mutate()}>
          Create assignment
        </Button>
      </section>

      <section>
        <p className="text-sm font-medium mb-2">Recent assignments</p>
        {assignQ.isLoading ? (
          <Spinner size="sm" />
        ) : (
          <ul className="text-sm space-y-1 border border-border rounded-lg divide-y max-h-64 overflow-auto">
            {(assignQ.data ?? []).map((row) => (
              <li key={row.id} className="p-2 flex flex-wrap justify-between gap-2 items-center">
                <span>{row.rep?.full_name ?? row.profile_id}</span>
                <span className="text-muted-foreground">{row.template?.title}</span>
                <span className="text-xs w-full tabular-nums flex flex-wrap items-center justify-between gap-2">
                  <span>
                    Expires {String(row.expires_at)} · {row.signed_at ? 'Signed' : 'Pending'}
                  </span>
                  {row.signed_at && row.signature_png_base64 ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-7 gap-1 text-xs"
                      onClick={() => void downloadSignedPdf(row)}
                    >
                      <Download className="w-3.5 h-3.5" aria-hidden />
                      Watermarked PDF
                    </Button>
                  ) : null}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}
