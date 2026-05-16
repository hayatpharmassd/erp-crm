import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Banknote, CheckCircle2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import Spinner from '@/components/ui/Spinner'
import { wholesaleDb } from '@/lib/wholesaleDb'
import { erpCardCls } from '@/lib/erpTheme'
import { cn, formatSSP, formatUSD, todayISO } from '@/lib/utils'
import { useAuth } from '@/hooks/useAuth'

type RepHolding = {
  rep_profile_id: string
  full_name: string
  email: string
  unreconciled_usd: number
  unreconciled_ssp: number
  unreconciled_cash_holdings: number
}

type OpenInvoice = {
  id: string
  invoice_number: string
  balance_due: number
  customer_name: string
  created_by: string | null
}

type DepositLine = {
  invoice_id: string
  amount_usd: string
  amount_ssp: string
}

const FINANCE_ROLES = new Set(['accounting_assistant', 'accountant', 'admin', 'ceo'])

export default function CustodyReconciliationPage() {
  const { effectiveRole } = useAuth()
  const qc = useQueryClient()
  const canClear = FINANCE_ROLES.has(effectiveRole ?? '')

  const [selectedRepId, setSelectedRepId] = useState<string | null>(null)
  const [depositDate, setDepositDate] = useState(todayISO())
  const [notes, setNotes] = useState('')
  const [lines, setLines] = useState<DepositLine[]>([])

  const { data: reps = [], isLoading } = useQuery({
    queryKey: ['rep_custody_holdings'],
    queryFn: async () => {
      const { data, error } = await wholesaleDb
        .from('v_rep_custody_holdings')
        .select('*')
        .order('unreconciled_cash_holdings', { ascending: false })
      if (error) throw error
      return (data ?? []) as RepHolding[]
    },
  })

  const selectedRep = reps.find((r) => r.rep_profile_id === selectedRepId) ?? null

  const { data: openInvoices = [] } = useQuery({
    queryKey: ['rep_open_invoices_custody', selectedRepId],
    enabled: !!selectedRepId,
    queryFn: async () => {
      const { data, error } = await wholesaleDb
        .from('v_invoice_aging')
        .select('id, invoice_number, balance_due, customer_name, created_by')
        .eq('created_by', selectedRepId!)
        .gt('balance_due', 0)
        .order('invoice_date', { ascending: false })
        .limit(40)
      if (error) throw error
      return (data ?? []) as OpenInvoice[]
    },
  })

  const lineTotals = useMemo(() => {
    let usd = 0
    let ssp = 0
    for (const l of lines) {
      usd += parseFloat(l.amount_usd) || 0
      ssp += parseFloat(l.amount_ssp) || 0
    }
    return { usd, ssp }
  }, [lines])

  const confirmDeposit = useMutation({
    mutationFn: async () => {
      if (!selectedRepId) throw new Error('Select a rep')
      const payload = lines
        .filter((l) => l.invoice_id && ((parseFloat(l.amount_usd) || 0) > 0 || (parseFloat(l.amount_ssp) || 0) > 0))
        .map((l) => ({
          invoice_id: l.invoice_id,
          amount_usd: parseFloat(l.amount_usd) || 0,
          amount_ssp: parseFloat(l.amount_ssp) || 0,
        }))
      if (!payload.length) throw new Error('Add at least one invoice allocation')

      const { data, error } = await wholesaleDb.rpc('clear_rep_custody_deposit', {
        p_rep_profile_id: selectedRepId,
        p_deposit_date: depositDate,
        p_lines: payload,
        p_notes: notes.trim() || null,
      })
      if (error) throw error
      return data as { journal_entry_id?: string; clearances_logged?: number }
    },
    onSuccess: (result) => {
      toast.success(
        `Deposit confirmed — journal ${result?.journal_entry_id?.slice(0, 8) ?? '—'}, ${result?.clearances_logged ?? 0} invoice link(s)`,
      )
      setLines([])
      setNotes('')
      qc.invalidateQueries({ queryKey: ['rep_custody_holdings'] })
      qc.invalidateQueries({ queryKey: ['rep_open_invoices_custody', selectedRepId] })
      qc.invalidateQueries({ queryKey: ['cashbook'] })
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : 'Deposit failed'),
  })

  function selectRep(rep: RepHolding) {
    setSelectedRepId(rep.rep_profile_id)
    setLines([])
  }

  function addLine() {
    setLines((p) => [...p, { invoice_id: '', amount_usd: '', amount_ssp: '' }])
  }

  if (!canClear) {
    return (
      <div className={cn(erpCardCls, 'p-8 max-w-lg mx-auto text-center text-sm text-[#6B7280]')}>
        Custody reconciliation is available to accounting and admin roles.
      </div>
    )
  }

  return (
    <div className="space-y-6 max-w-6xl mx-auto text-[#1F2937]">
      <header className={cn(erpCardCls, 'p-6')}>
        <h1 className="text-xl font-semibold flex items-center gap-2">
          <Banknote className="w-5 h-5 text-[#31C48D]" />
          Cash-in-custody reconciliation
        </h1>
        <p className="text-sm text-[#6B7280] mt-1">
          Confirm bank deposits from sales reps. Each clearance links an invoice to a journal entry for triple-entry balance.
        </p>
      </header>

      <div className="grid lg:grid-cols-5 gap-4">
        <div className={cn(erpCardCls, 'lg:col-span-2 overflow-hidden')}>
          <p className="px-4 py-3 text-xs font-semibold uppercase tracking-widest text-[#6B7280] border-b border-[#E0E3E6]">
            Sales reps — unreconciled holdings
          </p>
          {isLoading ? (
            <div className="p-8 flex justify-center">
              <Spinner size="md" />
            </div>
          ) : reps.length === 0 ? (
            <p className="p-6 text-sm text-[#6B7280] text-center">No rep custody balances on file.</p>
          ) : (
            <div className="divide-y divide-[#E0E3E6] max-h-[32rem] overflow-y-auto">
              {reps.map((rep) => (
                <button
                  key={rep.rep_profile_id}
                  type="button"
                  onClick={() => selectRep(rep)}
                  className={cn(
                    'w-full text-left px-4 py-3 hover:bg-[#F7F9FB]',
                    selectedRepId === rep.rep_profile_id && 'bg-[#31C48D]/10',
                  )}
                >
                  <p className="text-sm font-medium">{rep.full_name}</p>
                  <p className="text-xs text-[#6B7280] mt-0.5">
                    {formatUSD(rep.unreconciled_usd)} USD · {formatSSP(rep.unreconciled_ssp)} SSP
                  </p>
                  <p className="text-[10px] text-[#6B7280] mt-1">
                    Equiv {formatUSD(rep.unreconciled_cash_holdings)}
                  </p>
                </button>
              ))}
            </div>
          )}
        </div>

        <div className={cn(erpCardCls, 'lg:col-span-3 p-4 space-y-4')}>
          {!selectedRep ? (
            <p className="text-sm text-[#6B7280] text-center py-12">Select a rep to confirm a deposit.</p>
          ) : (
            <>
              <div>
                <p className="font-medium">{selectedRep.full_name}</p>
                <p className="text-xs text-[#6B7280]">
                  Holdings: {formatUSD(selectedRep.unreconciled_usd)} USD · {formatSSP(selectedRep.unreconciled_ssp)} SSP
                </p>
              </div>

              <div className="grid sm:grid-cols-2 gap-3">
                <div>
                  <Label>Deposit date</Label>
                  <Input type="date" value={depositDate} onChange={(e) => setDepositDate(e.target.value)} className="mt-1" />
                </div>
                <div>
                  <Label>Notes</Label>
                  <Input value={notes} onChange={(e) => setNotes(e.target.value)} className="mt-1" placeholder="Bank ref…" />
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-semibold uppercase tracking-widest text-[#6B7280]">
                    Invoice allocations
                  </p>
                  <Button type="button" variant="outline" size="sm" onClick={addLine}>
                    Add invoice
                  </Button>
                </div>
                {lines.length === 0 ? (
                  <p className="text-xs text-[#6B7280] rounded border border-dashed border-[#E0E3E6] p-4 text-center">
                    Link each deposit slice to an invoice for the audit trail.
                  </p>
                ) : (
                  lines.map((line, i) => (
                    <div key={i} className="grid sm:grid-cols-4 gap-2 rounded border border-[#E0E3E6] p-2 bg-[#F7F9FB] text-sm">
                      <div className="sm:col-span-2">
                        <label className="text-[10px] text-[#6B7280]">Invoice</label>
                        <select
                          className="mt-0.5 w-full rounded border border-[#E0E3E6] bg-white px-2 py-1.5"
                          value={line.invoice_id}
                          onChange={(e) =>
                            setLines((p) => p.map((l, j) => (j === i ? { ...l, invoice_id: e.target.value } : l)))
                          }
                        >
                          <option value="">Select…</option>
                          {openInvoices.map((inv) => (
                            <option key={inv.id} value={inv.id}>
                              {inv.invoice_number} — {inv.customer_name} ({formatUSD(inv.balance_due)})
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="text-[10px] text-[#6B7280]">USD</label>
                        <Input
                          type="number"
                          min="0"
                          step="0.01"
                          value={line.amount_usd}
                          onChange={(e) =>
                            setLines((p) => p.map((l, j) => (j === i ? { ...l, amount_usd: e.target.value } : l)))
                          }
                          className="mt-0.5 h-8"
                        />
                      </div>
                      <div>
                        <label className="text-[10px] text-[#6B7280]">SSP</label>
                        <Input
                          type="number"
                          min="0"
                          step="0.01"
                          value={line.amount_ssp}
                          onChange={(e) =>
                            setLines((p) => p.map((l, j) => (j === i ? { ...l, amount_ssp: e.target.value } : l)))
                          }
                          className="mt-0.5 h-8"
                        />
                      </div>
                    </div>
                  ))
                )}
                <p className="text-xs text-[#6B7280] text-right">
                  Clearing total: {formatUSD(lineTotals.usd)} USD · {formatSSP(lineTotals.ssp)} SSP
                </p>
              </div>

              <Button
                size="sm"
                disabled={confirmDeposit.isPending || lines.length === 0}
                onClick={() => confirmDeposit.mutate()}
              >
                <CheckCircle2 className="w-4 h-4 mr-1" />
                Confirm deposit to cashbook
              </Button>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
