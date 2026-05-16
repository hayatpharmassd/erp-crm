import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import {
  Banknote, Shield, UserCheck, RefreshCw, Lock,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import Spinner from '@/components/ui/Spinner'
import Modal from '@/components/ui/Modal'
import { wholesaleDb } from '@/lib/wholesaleDb'
import { queryKeys } from '@/lib/queryKeys'
import { erpCardCls, erpMetricLabelCls, ERP_POSITIVE } from '@/lib/erpTheme'
import { cn, formatCurrency, formatDateTime } from '@/lib/utils'
import './posPulse.css'

type QueueOrder = {
  id: string
  order_ref: string
  total_amount: number
  currency: string
  is_new_pulse: boolean
  order_source?: string
  customer_name: string
  agent_name: string
  invoice_number: string
  created_at: string
}

type LedgerRow = {
  order_ref: string
  status: string
  total_amount: number
  currency: string
  paid_at: string | null
  customer_name: string
  invoice_number: string
}

type Register = {
  id: string
  status: string
  opened_at: string
  gross_sales_usd: number
  gross_sales_ssp: number
  net_cash_usd: number
  net_cash_ssp: number
  bank_transfer_due_usd: number
  bank_transfer_due_ssp: number
}

export default function PosCashierCommandPage() {
  const qc = useQueryClient()
  const [selectedRef, setSelectedRef] = useState<string | null>(null)
  const [reliefOpen, setReliefOpen] = useState(false)
  const [reliefMode, setReliefMode] = useState<'agent' | 'manager'>('agent')
  const [agentId, setAgentId] = useState('')
  const [agentPin, setAgentPin] = useState('')
  const [reliefCashUsd, setReliefCashUsd] = useState('0')
  const [reliefCashSsp, setReliefCashSsp] = useState('0')

  const { data, isLoading, refetch } = useQuery({
    queryKey: queryKeys.pos.cashierCommand(),
    queryFn: async () => {
      const { data: row, error } = await wholesaleDb.rpc('get_pos_cashier_command')
      if (error) throw error
      return row as {
        register: Register | null
        awaiting_queue: QueueOrder[]
        today_ledger: LedgerRow[]
        active_relief: Array<{ id: string; relief_type: string; agent_name: string | null }>
        business_date: string
      }
    },
    refetchInterval: 5_000,
  })

  const openRegister = useMutation({
    mutationFn: async () => {
      const { error } = await wholesaleDb.rpc('open_pos_register', {
        p_opening_usd: 0,
        p_opening_ssp: 0,
      })
      if (error) throw error
    },
    onSuccess: () => {
      toast.success('Register opened — zero-start confirmed')
      void qc.invalidateQueries({ queryKey: queryKeys.pos.cashierCommand() })
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : 'Failed to open register'),
  })

  const confirmCash = useMutation({
    mutationFn: async (orderRef: string) => {
      const { data: res, error } = await wholesaleDb.rpc('confirm_pos_cash_received', {
        p_order_ref: orderRef,
      })
      if (error) throw error
      return res as {
        receipt_slug?: string
        print_manifest?: boolean
        print_delivery_note?: boolean
        packing_url?: string
        invoice_number?: string
      }
    },
    onSuccess: (res) => {
      toast.success(`Cash confirmed — ${res.invoice_number ?? 'released'}`)
      if (res.receipt_slug) {
        window.open(`/sales/receipt/${res.receipt_slug}`, '_blank', 'noopener')
      }
      if (res.print_manifest || res.print_delivery_note) {
        window.open(res.packing_url ?? '/warehouse/packing', '_blank', 'noopener')
      }
      setSelectedRef(null)
      void qc.invalidateQueries({ queryKey: queryKeys.pos.cashierCommand() })
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : 'Confirmation failed'),
  })

  const reliefMutation = useMutation({
    mutationFn: async () => {
      if (reliefMode === 'agent') {
        const { error } = await wholesaleDb.rpc('start_pos_agent_relief', {
          p_agent_id: agentId,
          p_pin: agentPin,
          p_cash_usd: Number(reliefCashUsd) || 0,
          p_cash_ssp: Number(reliefCashSsp) || 0,
        })
        if (error) throw error
      } else {
        const { error } = await wholesaleDb.rpc('start_pos_manager_relief', {
          p_cash_usd: Number(reliefCashUsd) || 0,
          p_cash_ssp: Number(reliefCashSsp) || 0,
          p_register_session_id: data?.register?.id ?? null,
        })
        if (error) throw error
      }
    },
    onSuccess: () => {
      toast.success('Relief session started — handover logged')
      setReliefOpen(false)
      void refetch()
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : 'Relief failed'),
  })

  const handoverMutation = useMutation({
    mutationFn: async (reliefId: string) => {
      const { error } = await wholesaleDb.rpc('accept_pos_handover', {
        p_relief_session_id: reliefId,
      })
      if (error) throw error
    },
    onSuccess: () => {
      toast.success('Handover accepted — funds merged into register')
      void refetch()
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : 'Handover failed'),
  })

  const reg = data?.register
  const queue = data?.awaiting_queue ?? []
  const ledger = data?.today_ledger ?? []
  const registerOpen = reg?.status === 'open' || reg?.status === 'relief_active'

  return (
    <div className="min-h-full space-y-5" style={{ background: '#F7F9FB' }}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-widest text-[#6B7280]">Cashier gatekeeper</p>
          <h1 className="text-2xl font-semibold text-[#1F2937]">Command center</h1>
          <p className="text-xs text-[#6B7280] mt-1">
            Today&apos;s ledger only · archives to manager at midnight
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={() => void refetch()}>
            <RefreshCw className="w-4 h-4" />
          </Button>
          {!registerOpen ? (
            <Button
              className="bg-[#1F2937] text-white"
              disabled={openRegister.isPending}
              onClick={() => openRegister.mutate()}
            >
              {openRegister.isPending ? <Spinner size="sm" /> : 'Open register ($0)'}
            </Button>
          ) : (
            <Button variant="outline" onClick={() => setReliefOpen(true)}>
              <Lock className="w-4 h-4 mr-1" />
              Lock / Relief
            </Button>
          )}
        </div>
      </div>

      {isLoading ? (
        <div className="flex justify-center py-16"><Spinner size="md" /></div>
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-3">
            <div className={erpCardCls + ' text-left'}>
              <p className={erpMetricLabelCls}>Gross sales (USD)</p>
              <p className="text-2xl font-bold mt-1 tabular-nums">{formatCurrency(reg?.gross_sales_usd ?? 0, 'USD')}</p>
            </div>
            <div className={erpCardCls + ' text-left'}>
              <p className={erpMetricLabelCls}>Net cash (USD)</p>
              <p className="text-2xl font-bold mt-1 tabular-nums" style={{ color: ERP_POSITIVE }}>
                {formatCurrency(reg?.net_cash_usd ?? 0, 'USD')}
              </p>
            </div>
            <div className={erpCardCls + ' text-left'}>
              <p className={erpMetricLabelCls}>Bank transfer dues</p>
              <p className="text-2xl font-bold mt-1 tabular-nums text-amber-600">
                {formatCurrency(reg?.bank_transfer_due_usd ?? 0, 'USD')}
              </p>
            </div>
          </div>

          {data?.active_relief?.length ? (
            <div className="rounded-lg border border-amber-300 bg-amber-50 p-4 space-y-2">
              <p className="text-sm font-semibold text-amber-900">Active relief — accept handover to reconcile</p>
              {data.active_relief.map((r) => (
                <div key={r.id} className="flex items-center justify-between gap-2">
                  <span className="text-sm">
                    {r.relief_type === 'agent_relief' ? `Agent: ${r.agent_name ?? '—'}` : 'Manager-led session'}
                  </span>
                  <Button size="sm" onClick={() => handoverMutation.mutate(r.id)} disabled={handoverMutation.isPending}>
                    <UserCheck className="w-4 h-4 mr-1" />
                    Accept handover
                  </Button>
                </div>
              ))}
            </div>
          ) : null}

          <div className="grid gap-4 lg:grid-cols-2">
            <div className="rounded-xl border bg-white overflow-hidden" style={{ borderColor: '#E0E3E6' }}>
              <div className="px-4 py-3 border-b font-semibold text-sm flex items-center gap-2">
                <Banknote className="w-4 h-4 text-[#F06292]" />
                Awaiting payment ({queue.length})
              </div>
              {queue.length === 0 ? (
                <p className="text-sm text-[#6B7280] p-6 text-center">Queue empty</p>
              ) : (
                <ul className="divide-y max-h-80 overflow-y-auto">
                  {queue.map((o) => (
                    <li
                      key={o.order_ref}
                      className={cn(
                        'px-4 py-3 cursor-pointer transition-colors',
                        o.is_new_pulse && 'pos-pulse-awaiting',
                        selectedRef === o.order_ref ? 'bg-[#31C48D]/10' : 'hover:bg-[#F7F9FB]',
                        'pos-status-awaiting',
                      )}
                      onClick={() => setSelectedRef(o.order_ref)}
                    >
                      <p className="font-medium text-sm flex items-center gap-2">
                        {o.customer_name}
                        {o.order_source === 'b2b_portal' ? (
                          <span className="text-[10px] font-semibold uppercase px-1.5 py-0.5 rounded bg-violet-100 text-violet-800">
                            B2B
                          </span>
                        ) : null}
                      </p>
                      <p className="text-[10px] text-[#6B7280]">
                        {o.agent_name} · {o.invoice_number} · {formatDateTime(o.created_at)}
                      </p>
                      <p className="font-semibold tabular-nums mt-1">{formatCurrency(o.total_amount, o.currency)}</p>
                    </li>
                  ))}
                </ul>
              )}
              {selectedRef && registerOpen ? (
                <div className="p-4 border-t bg-[#F7F9FB]">
                  <Button
                    className="w-full h-14 text-lg font-bold bg-[#31C48D] hover:bg-[#2aa87a] text-white"
                    disabled={confirmCash.isPending}
                    onClick={() => confirmCash.mutate(selectedRef)}
                  >
                    {confirmCash.isPending ? <Spinner /> : 'CONFIRM CASH RECEIVED'}
                  </Button>
                  <p className="text-[10px] text-center text-[#6B7280] mt-2">
                    Releases invoice & packing print gridlock
                  </p>
                </div>
              ) : selectedRef && !registerOpen ? (
                <p className="text-xs text-[#F06292] p-3 text-center">Open register before confirming cash</p>
              ) : null}
            </div>

            <div className="rounded-xl border bg-white overflow-hidden" style={{ borderColor: '#E0E3E6' }}>
              <div className="px-4 py-3 border-b font-semibold text-sm">Today&apos;s ledger</div>
              {ledger.length === 0 ? (
                <p className="text-sm text-[#6B7280] p-6 text-center">No entries yet today</p>
              ) : (
                <ul className="divide-y max-h-96 overflow-y-auto text-sm">
                  {ledger.map((row) => (
                    <li
                      key={row.order_ref}
                      className={cn(
                        'px-4 py-2',
                        row.status === 'paid_released' ? 'pos-status-paid' : 'pos-status-awaiting',
                      )}
                    >
                      <div className="flex justify-between gap-2">
                        <span className="truncate">{row.customer_name}</span>
                        <span className="font-semibold tabular-nums shrink-0">
                          {formatCurrency(row.total_amount, row.currency)}
                        </span>
                      </div>
                      <p className="text-[10px] text-[#6B7280] font-mono">
                        {row.order_ref} · <span className={row.status === 'paid_released' ? 'text-[#31C48D]' : 'text-[#F06292]'}>
                          {row.status === 'paid_released' ? 'Paid & released' : row.status}
                        </span>
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </>
      )}

      {reliefOpen ? (
        <Modal title="Lock / Relief" onClose={() => setReliefOpen(false)} wide>
          <div className="space-y-4">
            <div className="flex gap-2">
              <Button
                variant={reliefMode === 'agent' ? 'default' : 'outline'}
                size="sm"
                onClick={() => setReliefMode('agent')}
              >
                Agent relief (PIN)
              </Button>
              <Button
                variant={reliefMode === 'manager' ? 'default' : 'outline'}
                size="sm"
                onClick={() => setReliefMode('manager')}
              >
                Manager-led
              </Button>
            </div>
            {reliefMode === 'agent' ? (
              <>
                <div>
                  <Label className="text-xs">Agent profile ID</Label>
                  <Input className="mt-1 font-mono text-xs" value={agentId} onChange={(e) => setAgentId(e.target.value)} placeholder="UUID from user admin" />
                </div>
                <div>
                  <Label className="text-xs">Agent PIN</Label>
                  <Input type="password" className="mt-1" value={agentPin} onChange={(e) => setAgentPin(e.target.value)} />
                </div>
              </>
            ) : (
              <p className="text-sm text-[#6B7280] flex items-center gap-2">
                <Shield className="w-4 h-4" />
                Manager-led cash session (logged as wholesale manager intervention)
              </p>
            )}
            <div className="grid grid-cols-2 gap-2">
              <div>
                <Label className="text-xs">Cash USD</Label>
                <Input type="number" className="mt-1" value={reliefCashUsd} onChange={(e) => setReliefCashUsd(e.target.value)} />
              </div>
              <div>
                <Label className="text-xs">Cash SSP</Label>
                <Input type="number" className="mt-1" value={reliefCashSsp} onChange={(e) => setReliefCashSsp(e.target.value)} />
              </div>
            </div>
            <Button className="w-full" onClick={() => reliefMutation.mutate()} disabled={reliefMutation.isPending}>
              Start relief session
            </Button>
          </div>
        </Modal>
      ) : null}
    </div>
  )
}
