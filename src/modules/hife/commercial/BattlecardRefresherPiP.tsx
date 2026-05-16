import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useQueryClient } from '@tanstack/react-query'
import { Clapperboard, PictureInPicture2, X } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { cn, getErrorMessage } from '@/lib/utils'
import { supabase } from '@/lib/supabase'
import {
  resolveTrainingVideoPlayUrl,
  youtubeIframeSrc,
} from './trainingVideoHelpers'

type Props = {
  title: string
  /** Raw DB value: https URL or storage path */
  trainingRaw: string
  battlecardId: string | null
  employeeId: string | null
  /** Signed or direct URL prefetched while reading the battlecard (skip cold resolve). */
  prefetchedSrc?: string | null
  className?: string
}

async function persistProgress(params: {
  employeeId: string
  battlecardId: string
  lastPositionSeconds: number
  markCompleted: boolean
}) {
  const { employeeId, battlecardId, lastPositionSeconds, markCompleted } = params
  const now = new Date().toISOString()

  const { data: existing, error: selErr } = await supabase
    .from('employee_video_views')
    .select('id, completed_at')
    .eq('employee_id', employeeId)
    .eq('battlecard_id', battlecardId)
    .maybeSingle()

  if (selErr) throw selErr

  const completedAt = markCompleted ? now : existing?.completed_at ?? null

  if (existing?.id) {
    const { error } = await supabase
      .from('employee_video_views')
      .update({
        last_position_seconds: lastPositionSeconds,
        completed_at: completedAt,
      })
      .eq('id', existing.id)
    if (error) throw error
  } else {
    const { error } = await supabase.from('employee_video_views').insert({
      employee_id: employeeId,
      battlecard_id: battlecardId,
      last_position_seconds: lastPositionSeconds,
      completed_at: completedAt,
    })
    if (error) throw error
  }
}

export function BattlecardRefresherPiP({
  title,
  trainingRaw,
  battlecardId,
  employeeId,
  prefetchedSrc,
  className,
}: Props) {
  const qc = useQueryClient()
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const [open, setOpen] = useState(false)
  const [resolved, setResolved] = useState<string | null>(null)
  const [resolving, setResolving] = useState(false)
  const lastPersist = useRef(0)

  const ytEmbed = youtubeIframeSrc(trainingRaw)
  const isYoutube = !!ytEmbed

  const refreshResolved = useCallback(async () => {
    setResolving(true)
    try {
      const url = await resolveTrainingVideoPlayUrl(trainingRaw)
      setResolved(url)
    } finally {
      setResolving(false)
    }
  }, [trainingRaw])

  useEffect(() => {
    if (!open) return
    if (isYoutube) {
      setResolved(null)
      setResolving(false)
      return
    }
    if (prefetchedSrc) {
      setResolved(prefetchedSrc)
      setResolving(false)
      return
    }
    void refreshResolved()
  }, [open, isYoutube, prefetchedSrc, trainingRaw, refreshResolved])

  useEffect(() => {
    if (open) return
    const v = videoRef.current
    try {
      v?.pause()
    } catch {
      /* noop */
    }
  }, [open])

  const track = useCallback(
    async (seconds: number, markCompleted: boolean) => {
      if (!employeeId || !battlecardId) return
      try {
        await persistProgress({
          employeeId,
          battlecardId,
          lastPositionSeconds: Math.max(0, Math.floor(seconds)),
          markCompleted,
        })
        await qc.invalidateQueries({ queryKey: ['employee_training_video_completion', employeeId] })
        await qc.invalidateQueries({ queryKey: ['ewa_trust_preview', employeeId] })
      } catch (e) {
        console.warn('[LobbyRefresher]', e)
      }
    },
    [battlecardId, employeeId, qc],
  )

  const maybeThrottleTrack = useCallback(
    (seconds: number) => {
      const now = Date.now()
      if (now - lastPersist.current < 12_000) return
      lastPersist.current = now
      void track(seconds, false)
    },
    [track],
  )

  const handleMarkComplete = async () => {
    const v = videoRef.current
    const sec = v && !Number.isNaN(v.currentTime) ? v.currentTime : 0
    try {
      await track(sec || 0, true)
      toast.success('Training marked complete.')
    } catch (e) {
      toast.error(getErrorMessage(e))
    }
  }

  const handleNativePip = async () => {
    const el = videoRef.current
    if (!el || !document.pictureInPictureEnabled) {
      toast.message('Picture-in-Picture is not available on this browser.')
      return
    }
    try {
      if (document.pictureInPictureElement === el) {
        await document.exitPictureInPicture()
      } else {
        await el.requestPictureInPicture()
      }
    } catch (e) {
      toast.error(getErrorMessage(e))
    }
  }

  const overlay =
    open &&
    createPortal(
      <>
        <button
          type="button"
          className="fixed inset-0 z-[68] bg-black/45 backdrop-blur-[3px] motion-safe:animate-in motion-safe:fade-in duration-150"
          aria-label="Dismiss video overlay"
          onClick={() => setOpen(false)}
        />
        <div
          className={cn(
            'fixed bottom-4 right-4 z-[70] w-[min(400px,calc(100vw-1.25rem))]',
            'motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-2 duration-200',
          )}
          role="dialog"
          aria-label="Training refresher video"
          style={{ contain: 'layout paint style', transform: 'translateZ(0)' }}
        >
          <div className="rounded-2xl border border-cyan-400/35 bg-zinc-950/96 shadow-[0_28px_100px_-16px_rgba(34,211,238,0.55)] ring-1 ring-white/10 backdrop-blur-xl overflow-hidden">
            <div className="flex items-center justify-between gap-2 border-b border-white/10 px-3 py-2.5 bg-gradient-to-r from-cyan-950/80 to-black/60">
              <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-cyan-100/95 truncate pr-2">
                {title}
              </p>
              <div className="flex items-center gap-1 shrink-0">
                {!isYoutube && resolved && !resolving ? (
                  <button
                    type="button"
                    className="rounded-lg p-2 text-zinc-400 hover:text-white hover:bg-white/10 transition-colors"
                    title="Native picture-in-picture"
                    onClick={() => void handleNativePip()}
                  >
                    <PictureInPicture2 className="w-4 h-4" />
                  </button>
                ) : null}
                <button
                  type="button"
                  className="rounded-lg p-2 text-zinc-400 hover:text-rose-300 hover:bg-white/10 transition-colors"
                  onClick={() => setOpen(false)}
                  aria-label="Close refresher"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="p-3 space-y-3">
              <div className="relative overflow-hidden rounded-xl border border-white/12 bg-black aspect-video isolate">
                {isYoutube && ytEmbed ? (
                  <iframe
                    title={title}
                    src={`${ytEmbed}&playsinline=1`}
                    className="absolute inset-0 h-full w-full"
                    allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                    allowFullScreen
                    loading="lazy"
                  />
                ) : resolving ? (
                  <div className="absolute inset-0 flex items-center justify-center text-xs font-medium text-white/55 bg-black">
                    Priming stream…
                  </div>
                ) : resolved ? (
                  <video
                    key={resolved}
                    ref={videoRef}
                    src={resolved}
                    className="absolute inset-0 h-full w-full object-contain bg-black"
                    controls
                    playsInline
                    preload="metadata"
                    onTimeUpdate={(e) => maybeThrottleTrack(e.currentTarget.currentTime)}
                    onEnded={(e) => void track(e.currentTarget.currentTime, true)}
                  />
                ) : (
                  <div className="absolute inset-0 flex items-center justify-center px-3 text-center text-xs text-white/50 bg-black">
                    Could not resolve video. Ask HQ to verify the upload or URL.
                  </div>
                )}
              </div>

              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  className="flex-1 min-w-[120px] bg-white/12 border-white/12 text-white hover:bg-white/18"
                  disabled={!employeeId || !battlecardId}
                  onClick={() => void handleMarkComplete()}
                >
                  Mark complete
                </Button>
                {!employeeId || !battlecardId ? (
                  <p className="text-[10px] text-white/45 w-full leading-relaxed">
                    Link payroll to record completion &amp; unlock EWA trust signals.
                  </p>
                ) : null}
              </div>
            </div>
          </div>
        </div>
      </>,
      document.body,
    )

  return (
    <>
      <Button
        type="button"
        size="sm"
        variant="outline"
        className={cn(
          'gap-2 border-cyan-500/40 bg-black/55 text-cyan-50 hover:bg-cyan-950/45 hover:text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]',
          className,
        )}
        onClick={() => setOpen(true)}
      >
        <Clapperboard className="w-4 h-4 text-cyan-300" />
        Lobby refresher
      </Button>
      {overlay}
    </>
  )
}
