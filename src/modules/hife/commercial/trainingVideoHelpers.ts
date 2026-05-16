import { supabase } from '@/lib/supabase'

/** HQ field: https stream OR storage path inside `product_videos` bucket. */
export function isExternalTrainingVideoUrl(raw: string | null | undefined): boolean {
  if (!raw?.trim()) return false
  return /^https?:\/\//i.test(raw.trim())
}

/** Returns embed URL for iframe, or null if not a recognizable YouTube watch URL. */
export function youtubeIframeSrc(raw: string | null | undefined): string | null {
  if (!raw?.trim()) return null
  const s = raw.trim()
  if (!isExternalTrainingVideoUrl(s)) return null
  let videoId: string | null = null
  try {
    const u = new URL(s)
    const host = u.hostname.replace(/^www\./, '')
    if (host === 'youtu.be') {
      videoId = u.pathname.replace(/^\//, '').split('/')[0] || null
    } else if (host.endsWith('youtube.com')) {
      if (u.pathname.startsWith('/embed/')) return s.split('?')[0]
      if (u.pathname.startsWith('/shorts/')) {
        videoId = u.pathname.replace(/^\/shorts\//, '').split('/')[0] || null
      } else {
        videoId = u.searchParams.get('v')
      }
    }
  } catch {
    return null
  }
  if (!videoId || !/^[a-zA-Z0-9_-]{6,}$/.test(videoId)) return null
  return `https://www.youtube.com/embed/${videoId}?rel=0`
}

export async function resolveTrainingVideoPlayUrl(raw: string | null | undefined): Promise<string | null> {
  if (!raw?.trim()) return null
  const s = raw.trim()
  if (isExternalTrainingVideoUrl(s)) return s
  const { data, error } = await supabase.storage.from('product_videos').createSignedUrl(s, 3600)
  if (error || !data?.signedUrl) return null
  return data.signedUrl
}
