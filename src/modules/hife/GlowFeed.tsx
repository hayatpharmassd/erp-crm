import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Sparkles } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { toast } from 'sonner'
import { supabase } from '../../lib/supabase'
import { cn, getErrorMessage } from '../../lib/utils'
import { useAuth } from '../../hooks/useAuth'
import Spinner from '@/components/ui/Spinner'
import type { Tables } from '../../types/database'

type KudosRow = Tables<'kudos'> & {
  from_profile?: { full_name: string } | null
  to_profile?: { full_name: string } | null
}

async function fetchKudos(): Promise<KudosRow[]> {
  const { data, error } = await supabase
    .from('kudos')
    .select(`
      id,
      message,
      created_at,
      from_profile_id,
      to_profile_id,
      from_profile:profiles!kudos_from_profile_id_fkey(full_name),
      to_profile:profiles!kudos_to_profile_id_fkey(full_name)
    `)
    .order('created_at', { ascending: false })
    .limit(12)

  if (error) throw error
  return (data ?? []) as KudosRow[]
}

export default function GlowFeed({ variant = 'crm' }: { variant?: 'crm' | 'hr' }) {
  const { user } = useAuth()
  const qc = useQueryClient()
  const { data: feed = [], isLoading, error } = useQuery({
    queryKey: ['kudos', 'recent'],
    queryFn: fetchKudos,
    staleTime: 30_000,
  })

  const { data: peers = [], isLoading: peersLoad } = useQuery({
    queryKey: ['kudos', 'peer_picker'],
    queryFn: async () => {
      const { data, error: e } = await supabase.rpc('list_profiles_for_kudos', { p_limit: 200 })
      if (e) throw e
      return (data ?? []) as { id: string; full_name: string }[]
    },
  })

  const [toId, setToId] = useState('')
  const [message, setMessage] = useState('')

  const send = useMutation({
    mutationFn: async () => {
      if (!user?.id) throw new Error('Sign in to send kudos.')
      if (!toId) throw new Error('Pick a teammate.')
      const m = message.trim()
      if (m.length < 3) throw new Error('Say a bit more (3+ characters).')
      const { error } = await supabase.from('kudos').insert({
        from_profile_id: user.id,
        to_profile_id: toId,
        message: m,
      })
      if (error) throw error
    },
    onSuccess: () => {
      toast.success('Glow sent!')
      setMessage('')
      void qc.invalidateQueries({ queryKey: ['kudos', 'recent'] })
    },
    onError: (e) => toast.error(getErrorMessage(e)),
  })

  const shell =
    variant === 'hr'
      ? 'rounded-2xl border border-indigo-500/25 bg-gradient-to-br from-indigo-50/90 via-card to-sky-50/40 dark:from-indigo-950/35 dark:to-card shadow-md overflow-hidden'
      : 'rounded-xl border border-amber-500/35 bg-gradient-to-br from-amber-50/90 via-card to-rose-50/40 dark:from-amber-950/30 dark:to-card shadow-sm overflow-hidden'

  const headerTint =
    variant === 'hr'
      ? 'border-b border-indigo-500/20 bg-white/45 dark:bg-black/15'
      : 'border-b border-amber-500/25 bg-white/40 dark:bg-black/15'

  return (
    <div className={shell}>
      <div className={cn('px-4 py-3 flex items-center gap-2', headerTint)}>
        <Sparkles className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0" />
        <div>
          <h2 className="text-sm font-semibold tracking-tight">The Glow Feed</h2>
          <p className="text-[11px] text-muted-foreground">
            {variant === 'hr'
              ? 'Consistency beats spikes — spotlight disciplined execution.'
              : 'Peer shout-outs across HIFE CRM'}
          </p>
        </div>
      </div>

      <div className="p-4 space-y-4">
        {error ? (
          <p className="text-xs text-destructive">{getErrorMessage(error)}</p>
        ) : isLoading ? (
          <div className="flex justify-center py-6">
            <Spinner size="sm" />
          </div>
        ) : feed.length === 0 ? (
          <p className="text-xs text-muted-foreground">No kudos yet — be the first to recognize a teammate.</p>
        ) : (
          <ul className="space-y-3 max-h-64 overflow-y-auto pr-1">
            {feed.map((row) => (
              <li
                key={row.id}
                className="rounded-lg border border-border/80 bg-card/70 px-3 py-2 text-sm shadow-[0_0_24px_-8px_rgba(251,191,36,0.5)] dark:shadow-[0_0_28px_-10px_rgba(251,191,36,0.35)]"
              >
                <p className="text-xs text-muted-foreground mb-1">
                  <span className="font-medium text-foreground">{row.from_profile?.full_name ?? 'Someone'}</span>
                  {' → '}
                  <span className="font-medium text-foreground">{row.to_profile?.full_name ?? 'Teammate'}</span>
                  <span className="tabular-nums text-[10px] ml-2">
                    {row.created_at ? new Date(row.created_at).toLocaleString(undefined, { dateStyle: 'short', timeStyle: 'short' }) : ''}
                  </span>
                </p>
                <p className="leading-snug">{row.message}</p>
              </li>
            ))}
          </ul>
        )}

        <div className="rounded-lg border border-dashed border-amber-500/35 bg-muted/20 p-3 space-y-2">
          <p className="text-[11px] font-semibold text-foreground">Send appreciation</p>
          <div className="space-y-1.5">
            <Label htmlFor="glow-to" className="text-xs">
              Colleague
            </Label>
            <select
              id="glow-to"
              value={toId}
              onChange={(e) => setToId(e.target.value)}
              disabled={peersLoad}
              className="w-full rounded-md border border-input bg-background px-2 py-2 text-xs"
            >
              <option value="">Choose teammate…</option>
              {peers.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.full_name}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="glow-msg" className="text-xs">
              Message
            </Label>
            <Textarea
              id="glow-msg"
              rows={2}
              placeholder="Spotlight something great they did…"
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              className="text-sm resize-none"
            />
          </div>
          <Button type="button" size="sm" variant="secondary" disabled={send.isPending} onClick={() => send.mutate()}>
            {send.isPending ? 'Sending…' : 'Post to Glow Feed'}
          </Button>
        </div>
      </div>
    </div>
  )
}
