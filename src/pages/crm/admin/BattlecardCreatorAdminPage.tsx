import { useEffect, useMemo, useState } from 'react'
import { Link, Navigate } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { ArrowLeft, Clapperboard, Layers, Plus, Trash2 } from 'lucide-react'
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
import HifeCrmGate from '@/modules/hife/HifeCrmGate'
import { ChromeExecutiveShell } from '@/modules/hife/reporting/ExecutiveChrome'
import { effectiveAppRole } from '@/core/custody/custodyAccess'
import { useProductsRegistry } from '@/modules/hife/useProductsRegistry'
import { OBJECTION_TYPES } from '@/modules/hife/commercial/commercialVisitConstants'
import { BattlecardClinicalCard, BattlecardHookCard } from '@/modules/hife/commercial/BattlecardFieldCards'
import { parseClinicalProofLines } from '@/modules/hife/commercial/battlecardHelpers'
import {
  resolveTrainingVideoPlayUrl,
  youtubeIframeSrc,
} from '@/modules/hife/commercial/trainingVideoHelpers'
import Spinner from '@/components/ui/Spinner'
import { getErrorMessage, cn, clientRandomUUID } from '@/lib/utils'
import type { Database, Json } from '@/types/database'

type BattlecardRow = Database['public']['Tables']['crm_product_battlecards']['Row']

function emptyObjectionMap(): Record<(typeof OBJECTION_TYPES)[number], string> {
  return {
    price: '',
    availability: '',
    efficacy: '',
    side_effects: '',
    competitor_preference: '',
    other: '',
  }
}

/** Four-step detailing cadence — maps CRM SKU messaging to field execution (Communication & Influence). */
const MESSAGE_FOUR_STEPS = [
  { step: 1, title: 'Open', subtitle: 'Attention · relevance · hook', color: 'text-amber-200/90 border-amber-500/25 bg-amber-950/20' },
  { step: 2, title: 'Problem', subtitle: 'Clinical tension · why change now', color: 'text-rose-200/90 border-rose-500/25 bg-rose-950/20' },
  { step: 3, title: 'Proof & resolve', subtitle: 'Evidence · therapeutic answer', color: 'text-emerald-200/90 border-emerald-500/25 bg-emerald-950/20' },
  { step: 4, title: 'Activate', subtitle: 'Objections · competitor edge · refresher', color: 'text-violet-200/90 border-violet-500/25 bg-violet-950/20' },
] as const

export default function BattlecardCreatorAdminPage() {
  const qc = useQueryClient()
  const { profile, role, session } = useAuth()
  const effectiveRole = useMemo(() => effectiveAppRole(profile, role, session), [profile, role, session])
  const allowed = effectiveRole === 'admin' || effectiveRole === 'ceo'

  const { data: products = [], isLoading: loadProducts } = useProductsRegistry(allowed)
  const catalog = useMemo(
    () => products.filter((p) => p.is_ltr_exclusive && p.is_active && !p.deleted_at).sort((a, b) => a.brand_name.localeCompare(b.brand_name)),
    [products],
  )

  const [productId, setProductId] = useState('')
  const [hookText, setHookText] = useState('')
  const [problemStatement, setProblemStatement] = useState('')
  const [solutionPitch, setSolutionPitch] = useState('')
  const [competitorWeaknesses, setCompetitorWeaknesses] = useState('')
  const [trainingVideoUrl, setTrainingVideoUrl] = useState('')
  const [videoUploadBusy, setVideoUploadBusy] = useState(false)
  const [proofRows, setProofRows] = useState<{ key: string; text: string }[]>([{ key: clientRandomUUID(), text: '' }])
  const [objections, setObjections] = useState(emptyObjectionMap)

  const cardQ = useQuery({
    queryKey: ['crm_product_battlecard', productId],
    enabled: allowed && !!productId,
    queryFn: async (): Promise<BattlecardRow | null> => {
      const { data, error } = await supabase.from('crm_product_battlecards').select('*').eq('product_id', productId).maybeSingle()
      if (error) throw error
      return data as BattlecardRow | null
    },
  })

  useEffect(() => {
    const row = cardQ.data
    if (!productId) return
    if (cardQ.isLoading) return
    if (!row) {
      setHookText('')
      setProblemStatement('')
      setSolutionPitch('')
      setCompetitorWeaknesses('')
      setTrainingVideoUrl('')
      setProofRows([{ key: clientRandomUUID(), text: '' }])
      setObjections(emptyObjectionMap())
      return
    }
    setHookText(row.hook_text ?? '')
    setProblemStatement(row.problem_statement ?? '')
    setSolutionPitch(row.solution_pitch ?? '')
    setCompetitorWeaknesses(row.competitor_weaknesses ?? '')
    setTrainingVideoUrl(row.training_video_url ?? '')
    const lines = parseClinicalProofLines(row.clinical_proof_points)
    setProofRows(
      lines.length ? lines.map((t) => ({ key: clientRandomUUID(), text: t })) : [{ key: clientRandomUUID(), text: '' }],
    )
    const next = emptyObjectionMap()
    const raw = row.objection_responses
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
      const o = raw as Record<string, unknown>
      for (const k of OBJECTION_TYPES) {
        const v = o[k]
        next[k] = typeof v === 'string' ? v : ''
      }
    }
    setObjections(next)
  }, [productId, cardQ.data, cardQ.isLoading])

  const saveMutation = useMutation({
    mutationFn: async () => {
      if (!productId) throw new Error('Select a product.')
      const clinicalArr: Json = proofRows.map((r) => r.text.trim()).filter(Boolean)
      const objectionObj: Json = Object.fromEntries(
        OBJECTION_TYPES.map((k) => [k, objections[k].trim() || null]).filter(([, v]) => v != null),
      ) as Json

      const payload = {
        product_id: productId,
        hook_text: hookText.trim() || null,
        problem_statement: problemStatement.trim() || null,
        solution_pitch: solutionPitch.trim() || null,
        competitor_weaknesses: competitorWeaknesses.trim() || null,
        training_video_url: trainingVideoUrl.trim() || null,
        clinical_proof_points: clinicalArr,
        objection_responses: objectionObj,
      }

      const { error } = await supabase.from('crm_product_battlecards').upsert(payload, { onConflict: 'product_id' })
      if (error) throw error
    },
    onSuccess: async () => {
      toast.success('Battlecard saved.')
      await qc.invalidateQueries({ queryKey: ['crm_product_battlecard', productId] })
    },
    onError: (e) => toast.error(getErrorMessage(e)),
  })

  const previewLines = useMemo(() => proofRows.map((r) => r.text.trim()).filter(Boolean), [proofRows])

  const trainingYt = useMemo(() => youtubeIframeSrc(trainingVideoUrl), [trainingVideoUrl])

  const trainingPreviewQ = useQuery({
    queryKey: ['battlecard_training_preview', productId, trainingVideoUrl.trim()],
    enabled: !!productId && !!trainingVideoUrl.trim() && !trainingYt,
    queryFn: () => resolveTrainingVideoPlayUrl(trainingVideoUrl.trim()),
  })

  async function uploadTrainingVideo(file: File | null) {
    if (!file || !productId) return
    const okMp4 =
      (file.type && file.type.includes('mp4')) || file.name.toLowerCase().endsWith('.mp4')
    if (!okMp4) {
      toast.error('Lobby refreshers must be MP4 (aim for a tight 30–60 second cut).')
      return
    }
    setVideoUploadBusy(true)
    try {
      const maxBytes = 500 * 1024 * 1024
      if (file.size > maxBytes) throw new Error('Video too large (max 500 MB).')
      const safe = file.name.replace(/[^\w.-]+/g, '_')
      const path = `${productId}/${Date.now()}_${safe}`
      const { error } = await supabase.storage.from('product_videos').upload(path, file, {
        cacheControl: '3600',
        upsert: false,
        contentType: file.type || undefined,
      })
      if (error) throw error
      setTrainingVideoUrl(path)
      toast.success('Video uploaded — tap Save battlecard to publish.')
    } catch (e) {
      toast.error(getErrorMessage(e))
    } finally {
      setVideoUploadBusy(false)
    }
  }

  if (!allowed) {
    return (
      <HifeCrmGate>
        <Navigate to="/crm" replace />
      </HifeCrmGate>
    )
  }

  const selectedLabel = catalog.find((p) => p.id === productId)?.brand_name

  return (
    <HifeCrmGate>
      <div className="space-y-6 max-w-6xl">
        <Link to="/crm/products" className="inline-flex items-center gap-1.5 text-sm text-zinc-400 hover:text-white">
          <ArrowLeft className="w-4 h-4" />
          Product registry
        </Link>

        <ChromeExecutiveShell
          variant="analytics"
          eyebrow="Admin · Communication & Influence"
          title="Battlecard Creator"
          subtitle="Four-step message logic per CRM SKU (products): Open → Problem → Proof & resolve → Activate. Lobby MP4 refreshers sync to the doctor visit wizard."
        >
          <div className="flex flex-wrap gap-4 items-end">
            <div className="space-y-1.5 min-w-[260px] flex-1">
              <Label className="text-zinc-400 text-xs uppercase tracking-widest">Portfolio SKU</Label>
              <Select value={productId || undefined} onValueChange={setProductId}>
                <SelectTrigger className="bg-black/40 border-white/10 text-white">
                  <SelectValue placeholder={loadProducts ? 'Loading…' : 'Choose product'} />
                </SelectTrigger>
                <SelectContent className="bg-zinc-950 border-white/10">
                  {catalog.map((p) => (
                    <SelectItem key={p.id} value={p.id}>
                      {p.brand_name}
                      {p.generic_name ? ` · ${p.generic_name}` : ''}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <Button type="button" variant="outline" className="border-white/15 bg-black/40 gap-2" disabled={!productId || saveMutation.isPending} onClick={() => saveMutation.mutate()}>
              <Layers className="w-4 h-4 text-cyan-300" />
              {saveMutation.isPending ? 'Saving…' : 'Save battlecard'}
            </Button>
          </div>

          {!productId ? (
            <p className="text-sm text-zinc-500 mt-8">Choose an exclusive LTR product to author its battlecard.</p>
          ) : cardQ.isLoading ? (
            <div className="flex justify-center py-16">
              <Spinner size="md" />
            </div>
          ) : (
            <div className="mt-8 grid gap-8 xl:grid-cols-[minmax(0,1fr)_340px]">
              <div className="space-y-6">
                <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                  {MESSAGE_FOUR_STEPS.map((s) => (
                    <div
                      key={s.step}
                      className={cn(
                        'rounded-xl border px-3 py-2.5 text-[11px] leading-snug shadow-inner shadow-black/30',
                        s.color,
                      )}
                    >
                      <p className="font-semibold tracking-wide text-white/95">
                        {s.step}. {s.title}
                      </p>
                      <p className="text-zinc-500 mt-1">{s.subtitle}</p>
                    </div>
                  ))}
                </div>

                <section className="rounded-xl border border-white/[0.08] bg-black/35 p-5 space-y-4 shadow-inner shadow-black/40 ring-1 ring-amber-500/15">
                  <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-amber-200/85">
                    Step 1 · Open — hook
                  </p>
                  <div className="space-y-1.5">
                    <Label className="text-zinc-400 text-xs">Hook</Label>
                    <Textarea rows={4} className="bg-black/45 border-white/10 text-white" value={hookText} onChange={(e) => setHookText(e.target.value)} placeholder="Attention anchor — why listen in the next thirty seconds…" />
                  </div>
                </section>

                <section className="rounded-xl border border-white/[0.08] bg-black/35 p-5 space-y-4 shadow-inner shadow-black/40 ring-1 ring-rose-500/15">
                  <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-rose-200/85">
                    Step 2 · Problem — tension
                  </p>
                  <div className="space-y-1.5">
                    <Label className="text-zinc-400 text-xs">Problem statement</Label>
                    <Textarea rows={4} className="bg-black/45 border-white/10 text-zinc-100" value={problemStatement} onChange={(e) => setProblemStatement(e.target.value)} placeholder="Unmet need / guideline gap / friction the clinician feels…" />
                  </div>
                </section>

                <section className="rounded-xl border border-white/[0.08] bg-black/35 p-5 space-y-4 shadow-inner shadow-black/40 ring-1 ring-emerald-500/15">
                  <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-emerald-200/85">
                    Step 3 · Proof & resolve
                  </p>
                  <div className="flex justify-between items-center gap-2 flex-wrap">
                    <p className="text-[11px] text-zinc-500">Clinical proof bullets</p>
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      className="bg-white/10 gap-1"
                      onClick={() => setProofRows((rows) => [...rows, { key: clientRandomUUID(), text: '' }])}
                    >
                      <Plus className="w-3.5 h-3.5" /> Add bullet
                    </Button>
                  </div>
                  <ul className="space-y-3">
                    {proofRows.map((row, idx) => (
                      <li key={row.key} className="flex gap-2 items-start">
                        <span className="text-xs text-zinc-500 tabular-nums w-6 pt-2">{idx + 1}</span>
                        <Textarea
                          rows={2}
                          className="flex-1 bg-black/45 border-white/10 text-zinc-100 text-sm"
                          value={row.text}
                          onChange={(e) =>
                            setProofRows((prev) => prev.map((r) => (r.key === row.key ? { ...r, text: e.target.value } : r)))
                          }
                          placeholder="Evidence / endpoint / tolerability cue…"
                        />
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          className="shrink-0 text-zinc-500 hover:text-rose-300"
                          disabled={proofRows.length <= 1}
                          onClick={() => setProofRows((prev) => prev.filter((r) => r.key !== row.key))}
                        >
                          <Trash2 className="w-4 h-4" />
                        </Button>
                      </li>
                    ))}
                  </ul>
                  <div className="space-y-1.5 pt-2 border-t border-white/10">
                    <Label className="text-zinc-400 text-xs">Solution pitch</Label>
                    <Textarea rows={4} className="bg-black/45 border-white/10 text-zinc-100" value={solutionPitch} onChange={(e) => setSolutionPitch(e.target.value)} placeholder="Bridge proof to the brand’s role in the pathway of care…" />
                  </div>
                </section>

                <section className="rounded-xl border border-white/[0.08] bg-black/35 p-5 space-y-4 shadow-inner shadow-black/40 ring-1 ring-violet-500/15">
                  <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-violet-200/85">
                    Step 4 · Activate
                  </p>
                  <p className="text-[11px] text-zinc-500 leading-relaxed">
                    Scripted counters, competitor edge, and a 30–60s MP4 lobby refresher reps can launch during the visit.
                  </p>
                  <div className="space-y-3">
                    <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-zinc-400">Objection responses</p>
                    <div className="grid gap-4 sm:grid-cols-2">
                      {OBJECTION_TYPES.map((k) => (
                        <div key={k} className="space-y-1.5">
                          <Label className="text-zinc-400 text-[11px] capitalize">{k.replace(/_/g, ' ')}</Label>
                          <Textarea
                            rows={3}
                            className="bg-black/45 border-white/10 text-zinc-100 text-sm"
                            value={objections[k]}
                            onChange={(e) => setObjections((o) => ({ ...o, [k]: e.target.value }))}
                          />
                        </div>
                      ))}
                    </div>
                  </div>
                  <div className="rounded-xl border border-rose-500/20 bg-gradient-to-br from-rose-950/25 to-black/40 p-4 space-y-2 shadow-inner shadow-black/40">
                    <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-rose-200/85">Competitor weaknesses</p>
                    <Textarea
                      rows={4}
                      className="bg-black/45 border-white/10 text-zinc-100"
                      value={competitorWeaknesses}
                      onChange={(e) => setCompetitorWeaknesses(e.target.value)}
                      placeholder="Where rivals crack under formulary, adherence, or evidence pressure…"
                    />
                  </div>
                  <div className="rounded-xl border border-cyan-500/25 bg-gradient-to-br from-cyan-950/35 to-black/40 p-5 space-y-4 shadow-inner shadow-black/40">
                    <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-cyan-200/90 flex items-center gap-2">
                      <Clapperboard className="w-3.5 h-3.5 opacity-90" />
                      Lobby refresher · MP4 (30–60s)
                    </p>
                    <p className="text-[11px] text-zinc-500 leading-relaxed">
                      Upload a concise MP4 to Supabase <strong className="text-zinc-300">product_videos</strong>, or paste a YouTube / HTTPS link. Keep codecs conservative (H.264 + AAC) for instant playback on clinic Wi‑Fi.
                    </p>
                    <div className="space-y-1.5">
                      <Label className="text-zinc-400 text-xs">External URL</Label>
                      <Input
                        className="bg-black/45 border-white/10 text-white placeholder:text-zinc-600"
                        placeholder="https://… or youtu.be/…"
                        value={trainingVideoUrl}
                        onChange={(e) => setTrainingVideoUrl(e.target.value)}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label className="text-zinc-400 text-xs">Upload MP4</Label>
                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          type="file"
                          accept="video/mp4,.mp4"
                          disabled={videoUploadBusy}
                          className="text-xs text-zinc-300 file:mr-3 file:rounded-md file:border file:border-white/15 file:bg-white/10 file:px-2 file:py-1"
                          onChange={(e) => void uploadTrainingVideo(e.target.files?.[0] ?? null)}
                        />
                        {videoUploadBusy ? <span className="text-[11px] text-cyan-200/80">Uploading…</span> : null}
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="border-white/15 bg-black/40 text-zinc-200"
                        disabled={!trainingVideoUrl.trim()}
                        onClick={() => setTrainingVideoUrl('')}
                      >
                        Clear video
                      </Button>
                    </div>
                  </div>
                </section>
              </div>

              <div className="space-y-4 xl:sticky xl:top-4 self-start">
                <p className="text-[10px] font-semibold uppercase tracking-[0.22em] text-zinc-500 px-1">Field preview</p>
                {hookText.trim() ? (
                  <BattlecardHookCard hook={hookText.trim()} productLabel={selectedLabel} />
                ) : (
                  <div className="rounded-xl border border-dashed border-white/15 bg-black/25 px-4 py-8 text-center text-xs text-zinc-500">
                    Hook preview appears here.
                  </div>
                )}
                <BattlecardClinicalCard lines={previewLines} />
                {trainingVideoUrl.trim() ? (
                  <div className="rounded-xl border border-cyan-500/30 bg-black/50 p-4 ring-1 ring-cyan-400/15 space-y-2">
                    <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-cyan-200/85">Training preview</p>
                    <div className="relative rounded-lg overflow-hidden border border-white/10 bg-black aspect-video">
                      {trainingYt ? (
                        <iframe
                          title="Training preview"
                          src={trainingYt}
                          className="absolute inset-0 h-full w-full"
                          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                          allowFullScreen
                        />
                      ) : trainingPreviewQ.isLoading ? (
                        <div className="absolute inset-0 flex items-center justify-center text-[11px] text-zinc-500">
                          Resolving stream…
                        </div>
                      ) : trainingPreviewQ.data ? (
                        <video
                          src={trainingPreviewQ.data}
                          className="absolute inset-0 h-full w-full object-contain"
                          controls
                          playsInline
                        />
                      ) : (
                        <div className="absolute inset-0 flex items-center justify-center px-3 text-center text-[11px] text-zinc-500">
                          Could not load preview — check URL or upload permissions.
                        </div>
                      )}
                    </div>
                  </div>
                ) : null}
                {competitorWeaknesses.trim() ? (
                  <div className="rounded-xl border border-rose-500/25 bg-black/45 p-4 ring-1 ring-rose-500/10">
                    <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-rose-200/85 mb-2">Competitor weaknesses</p>
                    <p className="text-sm text-zinc-200 whitespace-pre-wrap leading-relaxed">{competitorWeaknesses.trim()}</p>
                  </div>
                ) : null}
              </div>
            </div>
          )}
        </ChromeExecutiveShell>
      </div>
    </HifeCrmGate>
  )
}
