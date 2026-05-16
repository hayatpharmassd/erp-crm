import { useCallback, useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Eraser } from 'lucide-react'
import { cn } from '@/lib/utils'

type Point = { x: number; y: number }

function getPoint(e: React.MouseEvent<HTMLCanvasElement> | React.TouchEvent<HTMLCanvasElement>, canvas: HTMLCanvasElement): Point {
  const rect = canvas.getBoundingClientRect()
  const scaleX = canvas.width / rect.width
  const scaleY = canvas.height / rect.height
  if ('touches' in e && e.touches[0]) {
    return {
      x: (e.touches[0].clientX - rect.left) * scaleX,
      y: (e.touches[0].clientY - rect.top) * scaleY,
    }
  }
  const me = e as React.MouseEvent<HTMLCanvasElement>
  return {
    x: (me.clientX - rect.left) * scaleX,
    y: (me.clientY - rect.top) * scaleY,
  }
}

export interface SignaturePadProps {
  className?: string
  width?: number
  height?: number
  /** Called with PNG data URL (includes data:image/png;base64, prefix). */
  onChange?: (dataUrl: string | null) => void
}

/** Lightweight canvas signature capture for HR contracts (no extra npm deps). */
export default function SignaturePad({ className, width = 560, height = 200, onChange }: SignaturePadProps) {
  const ref = useRef<HTMLCanvasElement>(null)
  const drawing = useRef(false)
  const dirty = useRef(false)
  const [hasInk, setHasInk] = useState(false)

  const emit = useCallback(() => {
    const c = ref.current
    if (!c || !onChange) return
    if (!dirty.current) {
      onChange(null)
      setHasInk(false)
      return
    }
    onChange(c.toDataURL('image/png'))
    setHasInk(true)
  }, [onChange])

  useEffect(() => {
    const c = ref.current
    if (!c) return
    const ctx = c.getContext('2d')
    if (!ctx) return
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, c.width, c.height)
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    ctx.strokeStyle = '#111827'
    ctx.lineWidth = 2.2
    dirty.current = false
  }, [width, height])

  const lineTo = (p: Point) => {
    const c = ref.current
    const ctx = c?.getContext('2d')
    if (!ctx || !c) return
    ctx.lineTo(p.x, p.y)
    ctx.stroke()
    dirty.current = true
  }

  const start = (e: React.MouseEvent<HTMLCanvasElement> | React.TouchEvent<HTMLCanvasElement>) => {
    const c = ref.current
    if (!c) return
    const ctx = c.getContext('2d')
    if (!ctx) return
    drawing.current = true
    const p = getPoint(e, c)
    ctx.beginPath()
    ctx.moveTo(p.x, p.y)
  }

  const move = (e: React.MouseEvent<HTMLCanvasElement> | React.TouchEvent<HTMLCanvasElement>) => {
    if (!drawing.current) return
    const c = ref.current
    if (!c) return
    lineTo(getPoint(e, c))
  }

  const end = () => {
    if (!drawing.current) return
    drawing.current = false
    emit()
  }

  const clear = () => {
    const c = ref.current
    const ctx = c?.getContext('2d')
    if (!ctx || !c) return
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, c.width, c.height)
    drawing.current = false
    dirty.current = false
    setHasInk(false)
    onChange?.(null)
  }

  return (
    <div className={cn('space-y-2', className)}>
      <canvas
        ref={ref}
        width={width}
        height={height}
        className="w-full max-w-full touch-none rounded-lg border border-border bg-white cursor-crosshair"
        aria-label="Signature pad"
        onMouseDown={start}
        onMouseMove={move}
        onMouseUp={end}
        onMouseLeave={end}
        onTouchStart={(e) => {
          e.preventDefault()
          start(e)
        }}
        onTouchMove={(e) => {
          e.preventDefault()
          move(e)
        }}
        onTouchEnd={(e) => {
          e.preventDefault()
          end()
        }}
      />
      <Button type="button" variant="outline" size="sm" onClick={clear} className="gap-1.5">
        <Eraser className="w-3.5 h-3.5" aria-hidden />
        Clear
      </Button>
      {!hasInk ? <p className="text-[11px] text-muted-foreground">Sign above — export is PNG with white background.</p> : null}
    </div>
  )
}
