import { useMemo, useState } from 'react'
import { Link, Navigate } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { FilePenLine, Download } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/hooks/useAuth'
import Spinner from '@/components/ui/Spinner'
import { effectiveAppRole } from '@/core/custody/custodyAccess'
import type { AppRole } from '@/types'
import SignaturePad from '@/modules/hr/SignaturePad'
import { buildSignedContractPdf } from '@/modules/hr/buildSignedContractPdf'

type Row = {
  id: string
  expires_at: string
  signed_at: string | null
  signature_png_base64: string | null
  template: { title: string; body_text: string; country_code: string; version_label: string } | null
}

export default function RepContractSignPage() {
  const qc = useQueryClient()
  const { profile, role, session, user } = useAuth()
  const effectiveRole = effectiveAppRole(profile, role, session) as AppRole | null
  const allowed =
    effectiveRole === 'sales_representative' ||
    effectiveRole === 'marketing_representative' ||
    effectiveRole === 'admin' ||
    effectiveRole === 'ceo'

  const q = useQuery({
    queryKey: ['hr_contract_assignments_mine', user?.id],
    enabled: allowed && !!user?.id,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('hr_contract_assignments')
        .select('id, expires_at, signed_at, signature_png_base64, template:hr_contract_templates(title, body_text, country_code, version_label)')
        .eq('profile_id', user!.id)
        .order('expires_at', { ascending: true })
      if (error) throw error
      return (data ?? []) as Row[]
    },
  })

  const pending = useMemo(() => (q.data ?? []).find((r) => !r.signed_at) ?? null, [q.data])
  const [sig, setSig] = useState<string | null>(null)

  const saveM = useMutation({
    mutationFn: async () => {
      if (!pending?.id || !sig) throw new Error('Sign in the pad first.')
      const raw = sig.includes(',') ? sig.split(',')[1]! : sig
      const { error } = await supabase
        .from('hr_contract_assignments')
        .update({
          signature_png_base64: raw,
          signed_at: new Date().toISOString(),
        })
        .eq('id', pending.id)
      if (error) throw error
    },
    onSuccess: () => {
      toast.success('Contract signed and stored.')
      setSig(null)
      void qc.invalidateQueries({ queryKey: ['hr_contract_assignments_mine'] })
    },
    onError: (e: Error) => toast.error(e.message),
  })

  async function downloadPdfFor(row: Row) {
    if (!row.template || !row.signature_png_base64 || !row.signed_at) {
      toast.error('Missing signature data.')
      return
    }
    const png = row.signature_png_base64.startsWith('data:')
      ? row.signature_png_base64
      : `data:image/png;base64,${row.signature_png_base64}`
    const bytes = await buildSignedContractPdf({
      title: row.template.title,
      bodyText: row.template.body_text,
      signerName: profile?.full_name ?? user?.email ?? 'Representative',
      signedAtLabel: new Date(row.signed_at).toLocaleString(),
      signaturePngBase64: png,
      watermarkLines: ['HIFE WHOLESALE · STAFF CONTRACT · SIGNED COPY', 'CONTROLLED DOCUMENT — DO NOT ALTER'],
    })
    const blob = new Blob([bytes as BlobPart], { type: 'application/pdf' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `contract-${row.template.title.replace(/\s+/g, '-')}.pdf`
    a.click()
    URL.revokeObjectURL(url)
  }

  if (!allowed || !user?.id) return <Navigate to="/" replace />

  return (
    <div className="max-w-2xl space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight flex items-center gap-2">
          <FilePenLine className="w-6 h-6" aria-hidden />
          Contract signature
        </h1>
        <p className="text-sm text-muted-foreground mt-1">
          Read the terms, sign on-screen, then save. You can download a PDF with your signature overlaid.
        </p>
        <Link to="/crm" className="text-xs text-primary underline-offset-4 hover:underline mt-2 inline-block">
          ← CRM home
        </Link>
      </div>

      {q.isLoading ? (
        <Spinner size="md" />
      ) : !pending ? (
        <p className="text-sm text-muted-foreground rounded-lg border border-border p-4">
          No pending contract assignments. HR will issue one when needed.
        </p>
      ) : (
        <div className="space-y-4 rounded-xl border border-border bg-card p-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              {pending.template?.country_code} · {pending.template?.version_label}
            </p>
            <h2 className="text-lg font-semibold mt-1">{pending.template?.title}</h2>
            <p className="text-xs text-muted-foreground mt-1">Expires {pending.expires_at}</p>
          </div>
          <div className="rounded-lg border border-border/80 bg-muted/30 p-3 max-h-64 overflow-auto text-sm whitespace-pre-wrap">
            {pending.template?.body_text}
          </div>
          <SignaturePad onChange={setSig} />
          <div className="flex flex-wrap gap-2">
            <Button type="button" disabled={saveM.isPending || !sig} onClick={() => saveM.mutate()}>
              {saveM.isPending ? 'Saving…' : 'Save signature'}
            </Button>
          </div>
        </div>
      )}

      {q.data?.some((r) => r.signed_at) ? (
        <div className="text-sm">
          <p className="font-medium mb-2">Signed</p>
          <ul className="space-y-2 text-muted-foreground">
            {q.data
              .filter((r) => r.signed_at && r.signature_png_base64)
              .map((r) => (
                <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 border border-border rounded-md p-2">
                  <span>
                    {r.template?.title} · {r.signed_at ? new Date(r.signed_at).toLocaleDateString() : ''}
                  </span>
                  <Button type="button" size="sm" variant="outline" className="gap-1 shrink-0" onClick={() => void downloadPdfFor(r)}>
                    <Download className="w-3.5 h-3.5" aria-hidden />
                    PDF
                  </Button>
                </li>
              ))}
          </ul>
        </div>
      ) : null}
    </div>
  )
}
