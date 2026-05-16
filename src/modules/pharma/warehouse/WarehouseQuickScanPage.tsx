import { useEffect, useMemo, useRef, useState } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { toast } from 'sonner'
import { AlertOctagon, ScanLine, ShieldAlert } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { parseGs1DataMatrixClient } from '@/lib/gs1Parse'
import { loadRegulatorySubmissionsCsv } from '@/lib/loadRegulatorySubmissionsCsv'
import {
  buildRegulatoryLookup,
  checkRegulatoryScanStop,
  type RegulatoryScanStop,
} from '@/lib/regulatoryKillSwitch'
import { queryKeys } from '@/lib/queryKeys'
import { supabase } from '@/lib/supabase'
import { cn } from '@/lib/utils'

type ParseDisplay = {
  ok?: boolean
  gtin?: string | null
  expiry_date?: string | null
  batch_lot?: string | null
  serial_number?: string | null
}

export default function WarehouseQuickScanPage() {
  const [raw, setRaw] = useState('')
  const [cartonCode, setCartonCode] = useState('')
  const [regulatoryStop, setRegulatoryStop] = useState<RegulatoryScanStop | null>(null)
  const scanInputRef = useRef<HTMLInputElement>(null)

  const parseLocal = raw.trim() ? parseGs1DataMatrixClient(raw) : null

  const { data: regulatoryProducts = [] } = useQuery({
    queryKey: queryKeys.regulatory.pipeline(),
    queryFn: loadRegulatorySubmissionsCsv,
    staleTime: 60_000,
  })

  const regulatoryLookup = useMemo(
    () => buildRegulatoryLookup(regulatoryProducts),
    [regulatoryProducts],
  )

  const parseRpc = useMutation({
    mutationFn: async (scan: string) => {
      const { data, error } = await (
        supabase.rpc as (name: string, args: Record<string, string>) => ReturnType<typeof supabase.rpc>
      )('parse_gs1_datamatrix', { p_raw: scan })
      if (error) throw error
      return data as Record<string, unknown>
    },
  })

  const cartonCheckIn = useMutation({
    mutationFn: async (code: string) => {
      const { data, error } = await (
        supabase.rpc as (name: string, args: Record<string, string>) => ReturnType<typeof supabase.rpc>
      )('pharma_carton_gate_check_in', { p_carton_code: code })
      if (error) throw error
      return data as { ok?: boolean; packs_checked_in?: number }
    },
    onSuccess: (data) => {
      toast.success(`Carton checked in — ${data?.packs_checked_in ?? 0} packs → stock batches.`)
      setCartonCode('')
      scanInputRef.current?.focus()
    },
    onError: (e: Error) => toast.error(e.message),
  })

  useEffect(() => {
    scanInputRef.current?.focus()
  }, [])

  function applyRegulatoryGate(parsed: ParseDisplay | null) {
    if (!parsed?.ok) {
      setRegulatoryStop(null)
      return
    }
    const stop = checkRegulatoryScanStop(regulatoryLookup, {
      gtin: parsed.gtin,
      batch_lot: parsed.batch_lot,
    })
    setRegulatoryStop(stop)
    if (stop) {
      toast.error('REGULATORY STOP — movement blocked', { duration: 8000 })
    }
  }

  async function handleParse() {
    if (!raw.trim()) return
    let parsed: ParseDisplay | null = parseLocal
    try {
      const data = await parseRpc.mutateAsync(raw.trim())
      parsed = data as ParseDisplay
      toast.success('GS1 parsed (server validated).')
    } catch {
      if (parseLocal?.ok) toast.info('Parsed locally — apply to receipt manually.')
      else {
        toast.error('Could not parse GS1 string.')
        setRegulatoryStop(null)
        scanInputRef.current?.focus()
        return
      }
      parsed = parseLocal
    }
    applyRegulatoryGate(parsed)
    if (!checkRegulatoryScanStop(regulatoryLookup, { gtin: parsed?.gtin, batch_lot: parsed?.batch_lot })) {
      setRaw('')
    }
    scanInputRef.current?.focus()
  }

  const server = parseRpc.data
  const display: ParseDisplay | null =
    server && typeof server === 'object' && 'ok' in server
      ? (server as ParseDisplay)
      : parseLocal

  return (
    <div className="mx-auto max-w-2xl space-y-6 font-sans text-neutral-900">
      <header className="rounded-xl border border-neutral-200 bg-white p-6 shadow-sm">
        <div className="flex items-center gap-2">
          <ScanLine className="h-5 w-5 text-neutral-700" />
          <h1 className="text-lg font-semibold">Pharma warehouse — quick scan</h1>
        </div>
        <p className="mt-2 text-xs text-neutral-600">
          Scan a GS1 DataMatrix to extract GTIN, expiry (AI 17), and batch/lot (AI 10). Artepharm / APDL products
          not marked Approved trigger a regulatory hard stop. Carton gate check-in posts all internal packs to
          stock_batches.
        </p>
      </header>

      {regulatoryStop ? (
        <div
          role="alert"
          className="rounded-xl border-4 border-red-700 bg-red-600 p-5 text-white shadow-lg"
        >
          <div className="flex items-start gap-3">
            <AlertOctagon className="h-10 w-10 shrink-0" aria-hidden />
            <div>
              <p className="text-xs font-bold uppercase tracking-[0.2em]">Red regulatory stop</p>
              <h2 className="mt-1 text-xl font-black">{regulatoryStop.brandName}</h2>
              <p className="mt-2 text-sm font-medium">{regulatoryStop.genericName}</p>
              <p className="mt-2 text-sm opacity-95">{regulatoryStop.reason}</p>
              <dl className="mt-3 grid grid-cols-2 gap-2 text-xs">
                <div>
                  <dt className="opacity-80">Source</dt>
                  <dd className="font-semibold">{regulatoryStop.source}</dd>
                </div>
                <div>
                  <dt className="opacity-80">Status</dt>
                  <dd className="font-semibold">{regulatoryStop.approvalStatus}</dd>
                </div>
                <div>
                  <dt className="opacity-80">Days since submission</dt>
                  <dd className="font-semibold tabular-nums">{regulatoryStop.daysSinceSubmission}</dd>
                </div>
              </dl>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                className="mt-4 bg-white text-red-800 hover:bg-red-50"
                asChild
              >
                <Link to="/regulatory/pipeline">
                  <ShieldAlert className="h-4 w-4 mr-1" />
                  Open 18-month silence dashboard
                </Link>
              </Button>
            </div>
          </div>
        </div>
      ) : null}

      <section className="rounded-xl border border-neutral-200 bg-white p-4 shadow-sm space-y-3">
        <label
          htmlFor="gs1-scan-input"
          className="text-[10px] font-semibold uppercase tracking-widest text-neutral-500"
        >
          GS1 scan input
        </label>
        <Input
          id="gs1-scan-input"
          ref={scanInputRef}
          autoFocus
          value={raw}
          onChange={(e) => setRaw(e.target.value)}
          placeholder="(01)00812345678905(17)251231(10)LOT42"
          className="font-mono text-xs"
          onKeyDown={(e) => e.key === 'Enter' && void handleParse()}
        />
        <Button size="sm" onClick={() => void handleParse()} disabled={!raw.trim() || parseRpc.isPending}>
          Parse GS1
        </Button>

        {display?.ok ? (
          <dl
            className={cn(
              'grid grid-cols-2 gap-2 rounded-lg border p-3 text-xs',
              regulatoryStop ? 'border-red-300 bg-red-50' : 'border-neutral-200 bg-neutral-50',
            )}
          >
            <div>
              <dt className="text-neutral-500">GTIN</dt>
              <dd className="font-mono font-medium">{String(display.gtin ?? '—')}</dd>
            </div>
            <div>
              <dt className="text-neutral-500">Expiry</dt>
              <dd>{String(display.expiry_date ?? '—')}</dd>
            </div>
            <div>
              <dt className="text-neutral-500">Batch / lot</dt>
              <dd className="font-mono">{String(display.batch_lot ?? '—')}</dd>
            </div>
            <div>
              <dt className="text-neutral-500">Serial</dt>
              <dd className="font-mono">{String(display.serial_number ?? '—')}</dd>
            </div>
          </dl>
        ) : null}
      </section>

      <section className="rounded-xl border border-neutral-200 bg-white p-4 shadow-sm space-y-3">
        <label className="text-[10px] font-semibold uppercase tracking-widest text-neutral-500">
          Carton / SSCC gate check-in
        </label>
        <Input
          value={cartonCode}
          onChange={(e) => setCartonCode(e.target.value)}
          placeholder="Carton code or SSCC"
          className="font-mono text-xs"
        />
        <Button
          size="sm"
          variant="outline"
          disabled={!cartonCode.trim() || cartonCheckIn.isPending}
          onClick={() => cartonCheckIn.mutate(cartonCode.trim())}
        >
          Check in all packs
        </Button>
      </section>
    </div>
  )
}
