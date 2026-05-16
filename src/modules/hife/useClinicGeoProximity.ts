import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { haversineMeters } from '@/lib/geo'

type GeoWatchStatus =
  | 'idle'
  | 'unsupported'
  | 'prompt'
  | 'denied'
  | 'error'
  | 'noclinic'
  | 'outside'
  | 'within'

export function useClinicGeoProximity(opts: {
  clinicLat: number | null | undefined
  clinicLng: number | null | undefined
  radiusMeters: number | null | undefined
  /** When false, skips geolocation entirely. */
  watch: boolean
}) {
  const { clinicLat, clinicLng, radiusMeters, watch } = opts
  const radius = radiusMeters ?? 200

  const watchRef = useRef<number | null>(null)
  const [lat, setLat] = useState<number | null>(null)
  const [lng, setLng] = useState<number | null>(null)
  const [accuracyM, setAccuracyM] = useState<number | null>(null)
  const [status, setStatus] = useState<GeoWatchStatus>('idle')
  const [errorMessage, setErrorMessage] = useState<string | null>(null)

  const distanceM = useMemo(() => {
    if (lat == null || lng == null || clinicLat == null || clinicLng == null) return null
    return haversineMeters(lat, lng, clinicLat, clinicLng)
  }, [lat, lng, clinicLat, clinicLng])

  const withinRadius = useMemo(() => {
    if (distanceM == null) return false
    return distanceM <= radius
  }, [distanceM, radius])

  const applyPosition = useCallback(
    (pos: GeolocationPosition) => {
      setLat(pos.coords.latitude)
      setLng(pos.coords.longitude)
      setAccuracyM(pos.coords.accuracy != null ? pos.coords.accuracy : null)
      if (clinicLat == null || clinicLng == null) {
        setStatus('noclinic')
        return
      }
      const d = haversineMeters(pos.coords.latitude, pos.coords.longitude, clinicLat, clinicLng)
      setStatus(d <= radius ? 'within' : 'outside')
    },
    [clinicLat, clinicLng, radius],
  )

  useEffect(() => {
    setErrorMessage(null)
    if (!watch) {
      if (watchRef.current != null) {
        navigator.geolocation.clearWatch(watchRef.current)
        watchRef.current = null
      }
      setLat(null)
      setLng(null)
      setAccuracyM(null)
      setStatus('idle')
      return
    }

    if (clinicLat == null || clinicLng == null) {
      setStatus('noclinic')
      return
    }

    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setStatus('unsupported')
      return
    }

    const onErr = (e: GeolocationPositionError) => {
      if (e.code === e.PERMISSION_DENIED) setStatus('denied')
      else if (e.code === e.TIMEOUT) setStatus('error')
      else {
        setStatus('error')
        setErrorMessage(e.message || 'Location error')
      }
    }

    setStatus('prompt')
    const id = navigator.geolocation.watchPosition(applyPosition, onErr, {
      enableHighAccuracy: true,
      maximumAge: 15_000,
      timeout: 25_000,
    })
    watchRef.current = id
    return () => {
      navigator.geolocation.clearWatch(id)
      watchRef.current = null
    }
  }, [watch, clinicLat, clinicLng, radius, applyPosition])

  return {
    status,
    lat,
    lng,
    accuracyM,
    distanceM,
    withinRadius,
    radiusMeters: radius,
    errorMessage,
  }
}
