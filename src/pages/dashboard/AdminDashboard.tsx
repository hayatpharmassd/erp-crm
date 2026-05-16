import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery, useMutation } from '@tanstack/react-query'
import { toast } from 'sonner'
import { CheckCircle } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { useAuth } from '../../hooks/useAuth'
import { useAccounts } from '../../core/accounts/useAccounts'
import { useCustodySubmissions } from '../../core/custody/useCustodySubmissions'
import CustodyOversightPanel from '../../core/custody/CustodyOversightPanel'
import { useSettingsStore } from '../../store/useSettingsStore'
import {
  DOMAIN_GROUPS,
  LEAF_MODULE_KEYS,
  domainLabel,
  isOrgModuleEnabled,
} from '../../modules/admin/moduleConfig'
import ModuleTogglesPanel from '../../modules/admin/ModuleTogglesPanel'
import { useForexStore } from '../../store/useForexStore'
import Badge from '../../components/ui/Badge'
import { supabase } from '../../lib/supabase'
import { queryClient } from '../../lib/queryClient'
import { queryKeys } from '../../lib/queryKeys'
import { formatUSD, formatSSP, formatDate, formatCurrency, todayISO } from '../../lib/utils'
import { useCustomers } from '../../modules/invoices/useCustomers'
import { useCommercialExecPulse } from '../../modules/hife/useCommercialExecPulse'
import { computeAndInsertCashbookEntry } from '../../modules/cashbook/useAddCashbookEntry'
import ApproveExpenseClaimModal from '../../modules/expenses/ApproveExpenseClaimModal'
import type { Expense } from '../../modules/expenses/useExpenses'
import type { AppRole } from '../../types'
import {
  bundleLsuAsLargestOnly,
  bundleLsuForDisplay,
  type UomTier,
} from '@/lib/pharmaUnits'
import { useIndustryCapability } from '@/modules/industry'
import WholesaleOverviewPanel from '@/modules/wholesale/WholesaleOverviewPanel'
import ReorderAlertPanel from '@/modules/warehouse/ReorderAlertPanel'
import RepBattlePanel from '@/modules/commercial/RepBattlePanel'
import {
  erpAlertItemCls,
  erpAlertsPanelCls,
  erpCardCls,
  erpMetricCardCls,
  erpMetricLabelCls,
  erpMetricValueCls,
  ERP_POSITIVE,
  ERP_RECEIVABLES,
} from '@/lib/erpTheme'

const ASSIGNABLE_ROLES: AppRole[] = [
  'cashier',
  'store_manager',
  'wholesale_manager',
  'operations_manager',
  'sales_representative',
  'marketing_representative',
  'accounting_assistant',
  'accountant',
  'auditor',
  'ceo',
  'hr_admin',
]

const selectCls =
  'rounded-md border border-neutral-200 bg-white text-neutral-900 px-2 py-1 text-xs focus:outline-none focus:ring-2 focus:ring-neutral-300'

const cardCls = `${erpCardCls} p-4`
const insetStatCls = `${erpMetricCardCls} px-3 py-2`

interface PendingUser {
  id: string
  full_name: string
  email: string
  created_at: string
  department: string | null
}

interface PendingExpenseRow {
  id: string
  description: string | null
  amount: number
  currency: string
  date: string
  entry_kind: string | null
  status: string
}

interface Props {
  hideUserManagement?: boolean
}

type SmartAlertsPayload = {
  expiry_loss_batches: Array<{
    batch_id: string
    sku_id: string
    sku_brand: string | null
    expiry_date: string
    units_remaining: number | null
    units_expiring_soon: number | null
    units_sold_per_day_roll30: number | null
    inventory_risk_flag: string | null
    base_unit_label: string | null
  }>
  unreconciled_cash_above_threshold_usd_equiv: Array<{
    user_id: string
    full_name: string | null
    app_role: string
    unreconciled_usd: number
    unreconciled_ssp: number
    unreconciled_cash_holdings: number
  }>
  uom_leakage_cycle_counts: Array<{
    cycle_line_id: string
    batch_id: string
    sku_id: string
    sku_brand: string | null
    system_units_snapshot_lsu: number
    physical_units_counted_lsu: number
    variance_base_units: number
    counted_at: string
    base_unit_label: string | null
  }>
  cold_chain_clinical_risks: Array<{
    batch_id: string
    sku_id: string
    sku_brand: string | null
    gtin: string | null
    serial_number: string | null
    units_remaining: number | null
    cold_chain_route_risk: string | null
    route_code: string | null
    route_name: string | null
    has_gs1?: boolean | null
    high_value_clinical?: boolean | null
  }>
  cold_chain_standard_delivery_warnings?: Array<{
    delivery_note_id: string
    note_number: string
    delivery_date: string
    sku_id: string
    sku_brand: string | null
    quantity_lsu: number
    status: string
  }>
  forex_rate_used_usd_denominator_ssp_per_usd?: number
}

export default function AdminDashboard({ hideUserManagement = false }: Props) {
  const { profile, user, effectiveRole } = useAuth()
  const forexRate = useForexStore((s) => s.forexRate)
  const { data: accounts = [] } = useAccounts()
  const { data: discrepancies = [] } = useCustodySubmissions('discrepancy')
  const modulesEnabled = useSettingsStore((s) => s.modulesEnabled)

  const [approvingId, setApprovingId] = useState<string | null>(null)
  const [approveRole, setApproveRole] = useState<AppRole>('cashier')
  const [approveClaimExpense, setApproveClaimExpense] = useState<Expense | null>(null)
  const [showModuleToggles, setShowModuleToggles] = useState(false)

  const { data: pendingExpenses = [] } = useQuery({
    queryKey: ['pending_expenses_admin'],
    queryFn: async (): Promise<PendingExpenseRow[]> => {
      const { data } = await supabase
        .from('expenses')
        .select('id, description, amount, currency, date, entry_kind, status')
        .eq('status', 'pending_approval')
        .order('created_at', { ascending: true })
        .limit(10)
      return (data ?? []) as PendingExpenseRow[]
    },
  })

  const approveExpenseMutation = useMutation({
    mutationFn: async (row: PendingExpenseRow) => {
      const { error } = await supabase
        .from('expenses')
        .update({
          status: 'approved',
          approved_at: new Date().toISOString(),
          approved_by: user?.id ?? null,
        })
        .eq('id', row.id)
      if (error) throw error

      if (row.entry_kind !== 'claim') {
        try {
          const ledgerType = row.currency === 'SSP' ? 'cash_ssp' : 'cash_usd'
          await computeAndInsertCashbookEntry({
            ledger_type: ledgerType,
            date: row.date,
            description: `Expense: ${row.description ?? ''}`,
            amount_in: 0,
            amount_out: row.amount,
            forex_rate_used: row.currency === 'SSP' ? (forexRate ?? null) : null,
            source: 'expense',
            source_id: row.id,
            created_by: user?.id ?? null,
          })
        } catch {
          /* best-effort */
        }
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['pending_expenses_admin'] })
      queryClient.invalidateQueries({ queryKey: queryKeys.expenses.all() })
      queryClient.invalidateQueries({ queryKey: ['cashbook'] })
      queryClient.invalidateQueries({ queryKey: queryKeys.accounts.all() })
      toast.success('Expense approved.')
    },
  })

  const { data: pendingUsers = [] } = useQuery({
    queryKey: queryKeys.pendingUsers.count(),
    queryFn: async (): Promise<PendingUser[]> => {
      const { data } = await supabase
        .from('profiles')
        .select('id, full_name, email, created_at, department')
        .eq('status', 'pending')
        .order('created_at', { ascending: true })
      return (data ?? []) as PendingUser[]
    },
  })

  const { data: todayActivity } = useQuery({
    queryKey: ['today_activity_admin'],
    queryFn: async () => {
      const today = todayISO()
      const [colls, exps, subs] = await Promise.all([
        supabase.from('daily_collections').select('id').eq('date', today).is('deleted_at', null),
        supabase.from('expenses').select('id').eq('date', today),
        supabase.from('custody_submissions').select('id').eq('submission_date', today),
      ])
      return {
        collections: colls.data?.length ?? 0,
        expenses: exps.data?.length ?? 0,
        submissions: subs.data?.length ?? 0,
      }
    },
  })

  const { data: lastForex } = useQuery({
    queryKey: ['last_forex_admin'],
    queryFn: async () => {
      const { data } = await supabase
        .from('forex_rates')
        .select('rate, effective_date')
        .order('effective_date', { ascending: false })
        .limit(1)
        .single()
      return data
    },
  })

  const { data: commercialPulse } = useCommercialExecPulse(
    effectiveRole === 'admin' || effectiveRole === 'ceo',
  )

  const approveMutation = useMutation({
    mutationFn: async ({ id, role }: { id: string; role: AppRole }) => {
      const { error } = await supabase.from('profiles').update({ status: 'active', app_role: role }).eq('id', id)
      if (error) throw error
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.pendingUsers.count() })
      queryClient.invalidateQueries({ queryKey: queryKeys.profiles.all() })
      setApprovingId(null)
      toast.success('User approved.')
    },
  })

  const { data: customers = [] } = useCustomers()
  const totalReceivables = customers.reduce((s, c) => s + c.total_outstanding, 0)
  const openInvoiceCount = customers.reduce((s, c) => s + c.open_invoices, 0)

  const netEquityUsd = accounts
    .filter((a) => a.type === 'asset')
    .reduce((s, a) => s + (a.currency === 'USD' ? a.balance : (forexRate ? a.balance / forexRate : 0)), 0)
  const totalLiabils = accounts
    .filter((a) => a.type === 'liability')
    .reduce((s, a) => s + (a.currency === 'USD' ? a.balance : (forexRate ? a.balance / forexRate : 0)), 0)
  const netEquity = netEquityUsd - totalLiabils

  const totalUSD = accounts.filter((a) => a.currency === 'USD').reduce((s, a) => s + a.balance, 0)
  const totalSSP = accounts.filter((a) => a.currency === 'SSP').reduce((s, a) => s + a.balance, 0)

  const enabledLeafCount = LEAF_MODULE_KEYS.filter((k) => isOrgModuleEnabled(modulesEnabled, k)).length

  const financeInsightsEnabled =
    effectiveRole === 'admin' ||
    effectiveRole === 'ceo' ||
    effectiveRole === 'accountant' ||
    effectiveRole === 'accounting_assistant' ||
    effectiveRole === 'auditor'

  const pharmaOperationalAlerts = useIndustryCapability('expiry_tracking')

  const { data: smartAlertsPayload } = useQuery({
    queryKey: ['admin_smart_alerts', forexRate],
    enabled: financeInsightsEnabled,
    queryFn: async (): Promise<SmartAlertsPayload | null> => {
      const { data, error } = await supabase.rpc('get_admin_smart_alerts', {
        p_rate_ssp_per_usd: forexRate ?? null,
        p_refresh_velocity: true,
      })
      if (error) throw error
      return (data ?? null) as SmartAlertsPayload | null
    },
  })
  const expiryAlerts = useMemo(() => smartAlertsPayload?.expiry_loss_batches ?? [], [smartAlertsPayload?.expiry_loss_batches])
  const custodyRepAlerts =
    smartAlertsPayload?.unreconciled_cash_above_threshold_usd_equiv ?? []
  const uomLeakageAlerts = useMemo(() => smartAlertsPayload?.uom_leakage_cycle_counts ?? [], [smartAlertsPayload?.uom_leakage_cycle_counts])
  const coldChainAlerts = useMemo(() => smartAlertsPayload?.cold_chain_clinical_risks ?? [], [smartAlertsPayload?.cold_chain_clinical_risks])
  const coldChainDnAlerts = smartAlertsPayload?.cold_chain_standard_delivery_warnings ?? []

  const pharmaSkuIds = useMemo(() => {
    const s = new Set<string>()
    expiryAlerts.forEach((e) => s.add(e.sku_id))
    uomLeakageAlerts.forEach((e) => s.add(e.sku_id))
    coldChainAlerts.forEach((e) => s.add(e.sku_id))
    return [...s]
  }, [expiryAlerts, uomLeakageAlerts, coldChainAlerts])

  type TierRow = {
    sku_id: string
    tier_rank: number
    uom_code: string
    display_label: string
    lsu_per_package: number
  }

  const { data: uomTiersRows = [] } = useQuery({
    queryKey: ['admin_uom_matrix', pharmaSkuIds.slice().sort().join(',')],
    enabled: financeInsightsEnabled && pharmaSkuIds.length > 0,
    queryFn: async (): Promise<TierRow[]> => {
      const { data, error } = await supabase
        .from('unit_conversion_matrix')
        .select('sku_id,tier_rank,uom_code,display_label,lsu_per_package')
        .in('sku_id', pharmaSkuIds)
        .order('tier_rank', { ascending: true })
      if (error) throw error
      return (data ?? []) as TierRow[]
    },
  })

  const tiersBySku = useMemo(() => {
    const m = new Map<string, UomTier[]>()
    for (const r of uomTiersRows) {
      const row: UomTier = {
        tier_rank: Number(r.tier_rank),
        uom_code: r.uom_code,
        display_label: r.display_label,
        lsu_per_package: Number(r.lsu_per_package),
      }
      const cur = m.get(r.sku_id) ?? []
      cur.push(row)
      m.set(r.sku_id, cur)
    }
    return m
  }, [uomTiersRows])

  const noPharmaOperationalAlerts =
    expiryAlerts.length === 0 &&
    custodyRepAlerts.length === 0 &&
    uomLeakageAlerts.length === 0 &&
    coldChainAlerts.length === 0 &&
    coldChainDnAlerts.length === 0

  const orgPulseLinks = (
    <>
      <Link
        to="/crm"
        className="rounded-lg border border-neutral-200 bg-white px-3 py-1.5 text-xs font-medium text-neutral-800 shadow-sm hover:bg-neutral-50"
      >
        HIFE CRM
      </Link>
      <Link
        to="/crm/admin/facilities"
        className="rounded-lg border border-neutral-200 bg-white px-3 py-1.5 text-xs font-medium text-neutral-800 shadow-sm hover:bg-neutral-50"
      >
        Facility graph
      </Link>
      <Link
        to="/crm/admin/rep-assignments"
        className="rounded-lg border border-neutral-200 bg-white px-3 py-1.5 text-xs font-medium text-neutral-800 shadow-sm hover:bg-neutral-50"
      >
        Rep assignments
      </Link>
      <Link
        to="/payroll"
        className="rounded-lg border border-neutral-200 bg-white px-3 py-1.5 text-xs font-medium text-neutral-800 shadow-sm hover:bg-neutral-50"
      >
        Payroll / employees
      </Link>
      <Link
        to="/hr"
        className="rounded-lg border border-neutral-200 bg-white px-3 py-1.5 text-xs font-medium text-neutral-800 shadow-sm hover:bg-neutral-50"
      >
        HR workspace
      </Link>
    </>
  )

  return (
    <div className="space-y-6 max-w-6xl mx-auto font-sans text-[#1F2937]">
      <header className={`${erpCardCls} p-6 sm:p-8`}>
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-[#1F2937]">Dashboard</h1>
          <p className="text-sm text-[#6B7280] mt-1">Welcome, {profile?.full_name || profile?.email}</p>
        </div>

        {(effectiveRole === 'admin' || effectiveRole === 'ceo') && (
          <section className="mt-8 space-y-4 border-t border-neutral-200 pt-6">
            <div className="flex flex-wrap gap-2">{orgPulseLinks}</div>
            <div>
              <h2 className="text-[10px] font-semibold text-neutral-500 uppercase tracking-widest">
                HIFE commercial — org pulse
              </h2>
              <p className="text-xs text-neutral-600 mt-1 max-w-xl">
                Full navigation and CRM access as superuser. Link field logins to{' '}
                <code className="rounded border border-neutral-200 bg-neutral-50 px-1 py-0 text-[10px] text-neutral-800">
                  employees.profile_id
                </code>{' '}
                in Payroll so reps see territory widgets; you always see org-wide metrics here.
              </p>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className={insetStatCls}>
                <p className="text-[10px] text-neutral-500 uppercase tracking-wider">Clinics</p>
                <p className="text-lg font-semibold">{commercialPulse?.clinicCount ?? '—'}</p>
              </div>
              <div className={insetStatCls}>
                <p className="text-[10px] text-neutral-500 uppercase tracking-wider">Pharmacies</p>
                <p className="text-lg font-semibold">{commercialPulse?.pharmacyCount ?? '—'}</p>
              </div>
              <div className={insetStatCls}>
                <p className="text-[10px] text-neutral-500 uppercase tracking-wider">Open commitments</p>
                <p className="text-lg font-semibold">{commercialPulse?.openCommitments ?? '—'}</p>
              </div>
              <div className={insetStatCls}>
                <p className="text-[10px] text-neutral-500 uppercase tracking-wider">Seeding in flight</p>
                <p className="text-lg font-semibold">{commercialPulse?.seedingPipeline ?? '—'}</p>
              </div>
            </div>
            {(commercialPulse?.scoredFieldRepCount ?? 0) > 0 ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className={insetStatCls}>
                  <p className="text-[10px] text-neutral-500 uppercase tracking-wider">Avg rep performance score</p>
                  <p className="text-lg font-semibold">
                    {commercialPulse?.avgRepPerformanceScore != null
                      ? commercialPulse.avgRepPerformanceScore.toFixed(1)
                      : '—'}
                  </p>
                  <p className="text-[10px] text-neutral-600 mt-0.5">
                    Evening rollup submissions · {commercialPulse?.scoredFieldRepCount} reps with scores
                  </p>
                </div>
                <div className={insetStatCls}>
                  <p className="text-[10px] text-neutral-500 uppercase tracking-wider">Avg territory health score</p>
                  <p className="text-lg font-semibold">
                    {commercialPulse?.avgTerritoryHealthScore != null
                      ? commercialPulse.avgTerritoryHealthScore.toFixed(1)
                      : '—'}
                  </p>
                  <p className="text-[10px] text-neutral-600 mt-0.5">
                    Pharmacy stock / expiry signals aggregated nightly rhythm
                  </p>
                </div>
              </div>
            ) : (
              <p className="text-[11px] text-neutral-600">
                Field performance averages appear after reps submit their first{' '}
                <strong className="text-neutral-900">evening rollup</strong> from CRM.
              </p>
            )}
          </section>
        )}
      </header>

      <div className="grid gap-4 lg:grid-cols-2 mb-2">
        <WholesaleOverviewPanel />
        <ReorderAlertPanel />
      </div>

      <RepBattlePanel className="mb-2" />

      <section>
        <h2 className="mb-3 text-[10px] font-semibold text-[#6B7280] uppercase tracking-widest">System Overview</h2>
        {financeInsightsEnabled ? (
          <div className={erpAlertsPanelCls}>
            <h3 className="text-[10px] font-semibold text-[#6B7280] uppercase tracking-widest">Smart Alerts</h3>
            {pharmaOperationalAlerts && noPharmaOperationalAlerts ? (
              <p className="rounded-lg border border-[#E0E3E6] bg-white px-3 py-2 text-xs text-[#6B7280] text-center">
                No pharma smart alerts flagged (expiry, custody, LSU cycle variance, cold-chain logistics).
              </p>
            ) : null}
            {pharmaOperationalAlerts && expiryAlerts.length > 0 ? (
              <div className={erpAlertItemCls('coral')}>
                <p className="text-[10px] font-semibold uppercase tracking-widest text-[#F06292]">Expiry loss risk</p>
                <p className="mt-1 text-xs text-neutral-700">
                  Batches flagged when on-hand LSU exceeds seasonal-adjusted 30‑day clearance before expiry (GS1
                  inventory lanes).
                </p>
                <ul className="mt-3 space-y-2 text-sm text-neutral-900">
                  {expiryAlerts.slice(0, 8).map((b) => {
                    const tiers = tiersBySku.get(b.sku_id) ?? []
                    const rem = Number(b.units_remaining ?? 0)
                    const qtyLine =
                      tiers.length > 0
                        ? bundleLsuAsLargestOnly(rem, tiers)
                        : `${Number.isFinite(rem) ? rem : '—'} ${b.base_unit_label ?? 'LSU'}`.trim()
                    const detail =
                      tiers.length > 0 && bundleLsuForDisplay(rem, tiers) !== qtyLine
                        ? bundleLsuForDisplay(rem, tiers)
                        : null
                    return (
                      <li
                        key={b.batch_id}
                        className="flex flex-wrap items-baseline justify-between gap-2 border-b border-neutral-100 pb-2 last:border-b-0 last:pb-0"
                      >
                        <span className="font-medium">
                          {b.sku_brand ?? b.sku_id}
                          <span className="ml-2 font-normal text-neutral-600 tabular-nums">
                            · expiry {formatDate(b.expiry_date)}
                          </span>
                        </span>
                        <span className="max-w-[min(20rem,100%)] text-right text-xs tabular-nums text-neutral-700">
                          <span className="font-medium text-neutral-900">{qtyLine}</span>
                          {detail ? (
                            <span className="mt-0.5 block text-[11px] font-normal text-neutral-600">{detail}</span>
                          ) : null}
                          <span className="mt-0.5 block text-[11px] text-neutral-500">
                            {Number.isFinite(rem) ? `${rem} LSU` : '—'} ·{' '}
                            {b.units_sold_per_day_roll30 != null
                              ? `${b.units_sold_per_day_roll30.toFixed(2)} LSU/day roll30`
                              : 'no velocity'}
                          </span>
                        </span>
                      </li>
                    )
                  })}
                </ul>
              </div>
            ) : null}
            {pharmaOperationalAlerts && uomLeakageAlerts.length > 0 ? (
              <div className={erpAlertItemCls('coral')}>
                <p className="text-[10px] font-semibold uppercase tracking-widest text-[#F06292]">UOM leakage</p>
                <p className="mt-1 text-xs text-neutral-700">
                  Physical cycle counts differ from book LSU snapshots — resolve or acknowledge in inventory controls.
                </p>
                <ul className="mt-3 space-y-2 text-sm text-neutral-900">
                  {uomLeakageAlerts.slice(0, 8).map((u) => {
                    const tiers = tiersBySku.get(u.sku_id) ?? []
                    const phys = Number(u.physical_units_counted_lsu)
                    const sys = Number(u.system_units_snapshot_lsu)
                    const pkPhys =
                      tiers.length > 0 ? bundleLsuAsLargestOnly(phys, tiers) : `${phys} ${u.base_unit_label ?? 'LSU'}`
                    const pkSys =
                      tiers.length > 0 ? bundleLsuAsLargestOnly(sys, tiers) : `${sys} ${u.base_unit_label ?? 'LSU'}`
                    return (
                      <li
                        key={u.cycle_line_id}
                        className="flex flex-wrap items-baseline justify-between gap-2 border-b border-neutral-100 pb-2 last:border-b-0 last:pb-0"
                      >
                        <span className="font-medium">
                          {u.sku_brand ?? u.sku_id}
                          <span className="ml-2 text-xs font-normal text-neutral-600">
                            batch {u.batch_id.slice(0, 8)}…
                          </span>
                        </span>
                        <span className="text-right text-xs tabular-nums text-neutral-800">
                          Δ {Number(u.variance_base_units).toFixed(2)} LSU
                          <span className="mt-0.5 block text-[11px] text-neutral-600">
                            count {pkPhys} vs book {pkSys}
                          </span>
                        </span>
                      </li>
                    )
                  })}
                </ul>
              </div>
            ) : null}
            {pharmaOperationalAlerts && coldChainAlerts.length > 0 ? (
              <div className={erpAlertItemCls('amber')}>
                <p className="text-[10px] font-semibold uppercase tracking-widest text-amber-700">
                  Cold chain clinical risk
                </p>
                <p className="mt-1 text-xs text-neutral-700">
                  Cold-chain SKU on a refrigerated logging route without a compliant 72h temperature log — serialized
                  or high clinical value lots highlighted for GS1 traceability.
                </p>
                <ul className="mt-3 space-y-2 text-sm text-neutral-900">
                  {coldChainAlerts.slice(0, 8).map((r) => {
                    const tiers = tiersBySku.get(r.sku_id) ?? []
                    const rem = Number(r.units_remaining ?? 0)
                    const packLine =
                      tiers.length > 0
                        ? bundleLsuAsLargestOnly(rem, tiers)
                        : `${Number.isFinite(rem) ? rem : '—'} LSU`
                    return (
                      <li
                        key={r.batch_id}
                        className="flex flex-wrap items-baseline justify-between gap-2 border-b border-neutral-100 pb-2 last:border-b-0 last:pb-0"
                      >
                        <span className="font-medium">
                          {r.sku_brand ?? r.sku_id}
                          <span className="ml-2 text-xs font-normal text-neutral-600">
                            {r.route_code ?? '—'} / {r.route_name ?? 'route'}
                          </span>
                        </span>
                        <span className="text-right text-xs tabular-nums text-neutral-800">
                          {packLine}
                          <span className="mt-0.5 block text-[11px] text-neutral-600">
                            GTIN {r.gtin ?? '—'} · Ser {r.serial_number ?? '—'}
                          </span>
                        </span>
                      </li>
                    )
                  })}
                </ul>
              </div>
            ) : null}
            {pharmaOperationalAlerts && coldChainDnAlerts.length > 0 ? (
              <div className={erpAlertItemCls('amber')}>
                <p className="text-[10px] font-semibold uppercase tracking-widest text-amber-700">
                  High priority — cold chain on standard delivery note
                </p>
                <p className="mt-1 text-xs text-neutral-700">
                  Requires-cold-chain SKU on a standard delivery note — reclassify before release.
                </p>
                <ul className="mt-3 space-y-2 text-sm text-neutral-900">
                  {coldChainDnAlerts.slice(0, 8).map((w) => (
                    <li
                      key={`${w.delivery_note_id}-${w.sku_id}`}
                      className="flex flex-wrap justify-between gap-2 border-b border-neutral-100 pb-2 last:border-b-0"
                    >
                      <span className="font-medium">
                        {w.note_number} · {w.sku_brand ?? w.sku_id.slice(0, 8)}
                      </span>
                      <span className="text-xs tabular-nums text-neutral-600">
                        {w.quantity_lsu} LSU · {w.status} · {formatDate(w.delivery_date)}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
            {custodyRepAlerts.length > 0 ? (
              <div className={erpAlertItemCls('amber')}>
                <p className="text-[10px] font-semibold uppercase tracking-widest text-amber-700">
                  Unreconciled field cash (&gt;$1,000 USD equivalent)
                </p>
                <p className="mt-1 text-xs text-neutral-700">
                  Rep custody balances mirrored from custody until physically handed over to accounting.
                </p>
                <ul className="mt-3 space-y-2 text-sm text-neutral-900">
                  {custodyRepAlerts.slice(0, 8).map((c) => (
                    <li
                      key={c.user_id}
                      className="flex flex-wrap items-baseline justify-between gap-2 border-b border-neutral-100 pb-2 last:border-b-0 last:pb-0"
                    >
                      <span className="font-medium">
                        {c.full_name ?? '—'}
                        <span className="ml-2 font-normal text-neutral-600">({c.app_role.replace(/_/g, ' ')})</span>
                      </span>
                      <span className="text-right text-xs tabular-nums text-neutral-800">
                        {formatUSD(c.unreconciled_usd)} USD · {formatSSP(c.unreconciled_ssp)} SSP
                        <span className="ml-2 text-neutral-600">equiv {formatUSD(c.unreconciled_cash_holdings)}</span>
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </div>
        ) : null}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className={erpMetricCardCls}>
            <p className={erpMetricLabelCls}>Accounts (USD)</p>
            <p className={erpMetricValueCls}>{formatUSD(totalUSD)}</p>
          </div>
          <div className={erpMetricCardCls}>
            <p className={erpMetricLabelCls}>Accounts (SSP)</p>
            <p className={erpMetricValueCls}>{formatSSP(totalSSP)}</p>
          </div>
          <div className={erpMetricCardCls}>
            <p className={erpMetricLabelCls}>Net Equity</p>
            <p className={erpMetricValueCls} style={{ color: netEquity >= 0 ? ERP_POSITIVE : ERP_RECEIVABLES }}>
              {formatUSD(netEquity)}
            </p>
          </div>
          {!hideUserManagement && (
            <Link
              to="/admin/users"
              className={cn(
                cardCls,
                'flex flex-col transition-colors hover:bg-amber-50/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-300',
              )}
            >
              <p className="text-[10px] font-semibold text-neutral-600 uppercase tracking-widest">Pending approvals</p>
              <p
                className={`mt-2 text-xl font-semibold tabular-nums ${pendingUsers.length > 0 ? 'text-neutral-900' : 'text-neutral-500'}`}
              >
                {pendingUsers.length}
              </p>
              <p className="mt-1 text-xs font-medium tabular-nums" style={{ color: '#b8982c' }}>
                View all →
              </p>
            </Link>
          )}
        </div>
        <div className={`${erpMetricCardCls} mt-3`}>
          <p className={erpMetricLabelCls} style={{ color: ERP_RECEIVABLES }}>
            Total Receivables Outstanding
          </p>
          <p className={erpMetricValueCls} style={{ color: ERP_RECEIVABLES }}>
            {formatUSD(totalReceivables)}
          </p>
          <p className="text-xs text-[#6B7280] tabular-nums mt-1">
            {openInvoiceCount} open invoice{openInvoiceCount !== 1 ? 's' : ''}
          </p>
        </div>
      </section>

      <section>
        <div className="mb-3 flex items-end justify-between gap-2">
          <h2 className="text-[10px] font-semibold text-neutral-500 uppercase tracking-widest">Cash in Custody</h2>
          <Link to="/custody" className="text-xs text-primary underline-offset-4 hover:underline shrink-0 font-medium">
            Full view
          </Link>
        </div>
        <div className={cardCls}>
          <CustodyOversightPanel compact />
        </div>
      </section>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        {!hideUserManagement && (
          <div className={cardCls}>
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-sm font-semibold text-neutral-900">Pending approvals</h2>
                <span
                  className="inline-flex min-h-[22px] min-w-[22px] items-center justify-center rounded-md border px-2 text-xs font-semibold tabular-nums"
                  style={{
                    color: '#7a6820',
                    borderColor: 'rgba(212, 175, 55, 0.45)',
                    backgroundColor: 'rgba(212, 175, 55, 0.14)',
                  }}
                >
                  {pendingUsers.length}
                </span>
              </div>
              <Link to="/admin/users" className="text-xs text-primary underline-offset-4 hover:underline">
                View all
              </Link>
            </div>
            {pendingUsers.length === 0 ? (
              <p className="text-sm text-neutral-600">No pending users.</p>
            ) : (
              <div className="space-y-3">
                {pendingUsers.slice(0, 4).map((u) => (
                  <div key={u.id}>
                    <div className="flex items-start justify-between text-sm">
                      <div className="min-w-0">
                        <p className="font-medium truncate text-neutral-900">{u.full_name || u.email}</p>
                        <p className="text-xs text-neutral-500 truncate">{u.email}</p>
                      </div>
                      <Button size="sm" className="shrink-0 ml-2" onClick={() => setApprovingId(approvingId === u.id ? null : u.id)}>
                        Approve
                      </Button>
                    </div>
                    {approvingId === u.id && (
                      <div className="mt-2 flex items-center gap-2">
                        <select
                          value={approveRole}
                          onChange={(e) => setApproveRole(e.target.value as AppRole)}
                          className={selectCls + ' flex-1'}
                        >
                          {ASSIGNABLE_ROLES.map((r) => (
                            <option key={r} value={r}>
                              {r.replace(/_/g, ' ')}
                            </option>
                          ))}
                        </select>
                        <Button size="sm" disabled={approveMutation.isPending} onClick={() => approveMutation.mutate({ id: u.id, role: approveRole })}>
                          Confirm
                        </Button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        <div className={cardCls}>
          <h2 className="mb-3 text-sm font-semibold text-neutral-900">Today&apos;s Activity</h2>
          <div className="space-y-3 text-sm">
            {[
              { label: 'Collections', value: todayActivity?.collections ?? 0 },
              { label: 'Expenses', value: todayActivity?.expenses ?? 0 },
              { label: 'Custody Submissions', value: todayActivity?.submissions ?? 0 },
              { label: 'Discrepancies', value: discrepancies.length },
            ].map((item) => (
              <div key={item.label} className="flex justify-between gap-4">
                <span className="text-neutral-600">{item.label}</span>
                <span className={`font-semibold tabular-nums ${item.value === 0 ? 'text-neutral-400' : 'text-neutral-900'}`}>{item.value}</span>
              </div>
            ))}
          </div>
        </div>

        <div className={cardCls}>
          <h2 className="mb-3 text-sm font-semibold text-neutral-900">System Health</h2>
          <div className="space-y-3 text-sm">
            <div className="flex justify-between gap-3">
              <span className="text-neutral-600">Forex rate</span>
              <span className="font-medium text-xs text-neutral-900 tabular-nums text-right">
                {lastForex ? `${lastForex.rate.toLocaleString()} (${lastForex.effective_date})` : 'Not set'}
              </span>
            </div>
            <div className="flex justify-between gap-3">
              <span className="text-neutral-600">Discrepancies today</span>
              <span className={cn('font-semibold tabular-nums', discrepancies.length > 0 ? 'text-red-600' : 'text-emerald-600')}>
                {discrepancies.length}
              </span>
            </div>
          </div>
        </div>
      </div>

      {pendingExpenses.length > 0 && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 shadow-sm">
          <h2 className="mb-3 text-sm font-semibold text-amber-900 flex flex-wrap items-center gap-2">
            Pending expense approvals
            <span
              className="inline-flex min-h-[22px] items-center justify-center rounded-md border px-2 py-0.5 text-xs font-semibold tabular-nums bg-white shadow-sm"
              style={{
                color: '#735f18',
                borderColor: 'rgba(212, 175, 55, 0.5)',
              }}
            >
              {pendingExpenses.length}
            </span>
          </h2>
          <div className="space-y-2">
            {pendingExpenses.map((e) => (
              <div
                key={e.id}
                className="flex items-center justify-between gap-3 rounded-lg bg-white border border-neutral-200 shadow-sm px-3 py-2 text-sm"
              >
                <div className="min-w-0">
                  <p className="font-medium truncate text-neutral-900">{e.description}</p>
                  <p className="text-xs text-neutral-600 tabular-nums">
                    {e.date} · {formatCurrency(e.amount, e.currency)}
                  </p>
                </div>
                <Button
                  size="sm"
                  disabled={approveExpenseMutation.isPending}
                  onClick={() => {
                    if (e.entry_kind === 'claim') {
                      setApproveClaimExpense(e as Expense)
                    } else {
                      approveExpenseMutation.mutate(e)
                    }
                  }}
                >
                  Approve
                </Button>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className={cardCls}>
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-sm font-semibold text-neutral-900 flex flex-wrap items-center gap-2">
              Discrepancy Alerts
              {discrepancies.length > 0 && (
                <span className="inline-flex rounded-md border border-red-200 bg-red-50 px-2 py-0.5 text-xs font-semibold tabular-nums text-red-700">
                  {discrepancies.length}
                </span>
              )}
            </h2>
            {discrepancies.length > 0 && (
              <Link to="/reports/discrepancy" className="text-xs text-primary hover:underline">
                View details →
              </Link>
            )}
          </div>
          {discrepancies.length === 0 ? (
            <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-3 shadow-sm">
              <CheckCircle className="h-4 w-4 text-emerald-600 shrink-0" />
              <p className="text-sm text-emerald-800 font-medium">No discrepancies</p>
            </div>
          ) : (
            <div className="space-y-2">
              {discrepancies.slice(0, 5).map((s) => (
                <div key={s.id} className="flex items-start justify-between gap-2 text-sm">
                  <div className="min-w-0">
                    <p className="font-medium truncate text-neutral-900">
                      {s.from_profile?.full_name || 'WM'} → {s.to_profile?.full_name || 'AA'}
                    </p>
                    <p className="text-xs text-neutral-500">{formatDate(s.submission_date)}</p>
                    {s.discrepancy_note && (
                      <p className="text-xs text-red-600 truncate max-w-[220px]">{s.discrepancy_note}</p>
                    )}
                  </div>
                  <Badge label="Discrepancy" variant="red" />
                </div>
              ))}
              {discrepancies.length > 5 && (
                <Link to="/reports/discrepancy" className="block text-xs text-primary hover:underline pt-1">
                  +{discrepancies.length - 5} more — view all
                </Link>
              )}
            </div>
          )}
        </div>

        <div className={cardCls}>
          <div className="mb-3 flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-neutral-900">Modules (ERP · Accounting · HR · CRM)</h2>
            <Link to="/admin/users?view=modules" className="text-xs text-primary hover:underline shrink-0">
              Full settings →
            </Link>
          </div>
          <p className="text-sm text-neutral-600 mb-3">
            <span className="font-semibold tabular-nums text-neutral-900">{enabledLeafCount}</span> of{' '}
            {LEAF_MODULE_KEYS.length} feature modules active organization-wide.
          </p>
          <div className="space-y-3 mb-3">
            {DOMAIN_GROUPS.map((domain) => {
              const domainOn = isOrgModuleEnabled(modulesEnabled, domain.domainKey)
              const leavesOn = domain.modules.filter((m) => isOrgModuleEnabled(modulesEnabled, m.key)).length
              return (
                <div
                  key={domain.id}
                  className="flex items-center justify-between gap-2 text-xs rounded-lg border border-neutral-200 bg-neutral-50 px-2 py-1.5 shadow-sm"
                >
                  <span className="font-medium text-neutral-900">{domainLabel(domain.domainKey)}</span>
                  <Badge label={domainOn ? `${leavesOn}/${domain.modules.length} on` : 'Off'} variant={domainOn && leavesOn > 0 ? 'green' : 'gray'} />
                </div>
              )
            })}
          </div>
          <Button type="button" variant="outline" size="sm" className="w-full" onClick={() => setShowModuleToggles((v) => !v)}>
            {showModuleToggles ? 'Hide module toggles' : 'Edit organization modules'}
          </Button>
          {showModuleToggles && (
            <div className="mt-4 border-t border-neutral-200 pt-4">
              <ModuleTogglesPanel compact showExpenseThreshold={false} showUserManagementLink />
            </div>
          )}
        </div>
      </div>

      {approveClaimExpense && (
        <ApproveExpenseClaimModal expense={approveClaimExpense} onClose={() => setApproveClaimExpense(null)} />
      )}
    </div>
  )
}
