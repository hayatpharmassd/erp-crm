import { useState } from 'react'
import { Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { cn } from '@/lib/utils'
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from '@/components/ui/table'
import { useAccounts } from '../../core/accounts/useAccounts'
import { useAddAccount } from '../../core/accounts/useAddAccount'
import { useUpdateAccount } from '../../core/accounts/useUpdateAccount'
import { supabase } from '../../lib/supabase'
import { formatCurrency } from '../../lib/utils'
import Spinner from '../../components/ui/Spinner'
import type { Account, AccountType, Currency } from '../../types'

const TYPES: AccountType[] = ['asset', 'liability', 'equity', 'expense', 'revenue']
const CURRENCIES: Currency[] = ['USD', 'SSP']

const selectCls = 'rounded-md border border-border bg-background text-foreground px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring'

function typeBadgeCls(type: string) {
  if (type === 'asset')     return 'bg-primary/10 text-primary border-primary/20'
  if (type === 'liability') return 'bg-destructive/10 text-destructive border-destructive/20'
  if (type === 'equity')    return 'bg-purple-50 text-purple-700 dark:bg-purple-950 dark:text-purple-400 border-purple-200 dark:border-purple-800'
  if (type === 'expense')   return 'bg-amber-50 text-amber-700 dark:bg-amber-950 dark:text-amber-400 border-amber-200 dark:border-amber-800'
  if (type === 'revenue')   return 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-400 border-emerald-200 dark:border-emerald-800'
  return 'bg-muted text-muted-foreground border-border'
}

function EditRow({ account, onDone }: { account: Account; onDone: () => void }) {
  const [name, setName] = useState(account.name)
  const update = useUpdateAccount()

  async function save() {
    await update.mutateAsync({ id: account.id, name })
    onDone()
  }

  return (
    <TableRow className="bg-primary/5">
      <TableCell>
        <Input value={name} onChange={e => setName(e.target.value)} className="w-full" />
      </TableCell>
      <TableCell>
        <span className={cn('inline-flex rounded-full px-2 py-0.5 text-xs font-medium capitalize border', typeBadgeCls(account.type))}>
          {account.type}
        </span>
      </TableCell>
      <TableCell className="text-muted-foreground text-sm">{account.currency}</TableCell>
      <TableCell className="font-mono tabular-nums text-sm text-right">{formatCurrency(account.balance, account.currency)}</TableCell>
      <TableCell>
        <span className={cn('text-xs', account.is_active ? 'text-emerald-600' : 'text-muted-foreground')}>
          {account.is_active ? 'Active' : 'Inactive'}
        </span>
      </TableCell>
      <TableCell>
        <div className="flex gap-2">
          <Button size="sm" onClick={save} disabled={update.isPending}>
            {update.isPending ? 'Saving…' : 'Save'}
          </Button>
          <Button variant="ghost" size="sm" onClick={onDone}>Cancel</Button>
        </div>
      </TableCell>
    </TableRow>
  )
}

function AccountRow({ account }: { account: Account }) {
  const [editing, setEditing]         = useState(false)
  const update = useUpdateAccount()
  const [deactivateErr, setDeactivateErr] = useState('')

  async function deactivate() {
    setDeactivateErr('')
    const { count } = await supabase
      .from('journal_lines')
      .select('id', { count: 'exact', head: true })
      .eq('account_id', account.id)

    if ((count ?? 0) > 0) {
      setDeactivateErr('Cannot deactivate — this account has journal entries.')
      return
    }
    await update.mutateAsync({ id: account.id, is_active: false })
  }

  async function reactivate() {
    await update.mutateAsync({ id: account.id, is_active: true })
  }

  if (editing) return <EditRow account={account} onDone={() => setEditing(false)} />

  return (
    <>
      <TableRow className={cn(!account.is_active && 'opacity-50')}>
        <TableCell className="font-medium">
          {account.name}
          {account.is_system && <span className="ml-1.5 text-xs text-muted-foreground">(system)</span>}
        </TableCell>
        <TableCell>
          <span className={cn('inline-flex rounded-full px-2 py-0.5 text-xs font-medium capitalize border', typeBadgeCls(account.type))}>
            {account.type}
          </span>
        </TableCell>
        <TableCell className="text-muted-foreground text-sm">{account.currency}</TableCell>
        <TableCell className="font-mono tabular-nums text-sm text-right">{formatCurrency(account.balance, account.currency)}</TableCell>
        <TableCell>
          <span className={cn('text-xs font-medium', account.is_active ? 'text-emerald-600' : 'text-muted-foreground')}>
            {account.is_active ? 'Active' : 'Inactive'}
          </span>
        </TableCell>
        <TableCell>
          <div className="flex gap-2">
            <Button variant="ghost" size="sm" onClick={() => setEditing(true)} className="h-7 text-xs">
              Edit
            </Button>
            {account.is_active ? (
              <Button variant="ghost" size="sm" onClick={deactivate} disabled={update.isPending} className="h-7 text-xs text-destructive hover:text-destructive">
                Deactivate
              </Button>
            ) : (
              <Button variant="ghost" size="sm" onClick={reactivate} disabled={update.isPending} className="h-7 text-xs text-emerald-600 hover:text-emerald-700">
                Reactivate
              </Button>
            )}
          </div>
        </TableCell>
      </TableRow>
      {deactivateErr && (
        <TableRow>
          <TableCell colSpan={6} className="pb-2">
            <p className="text-xs text-destructive">{deactivateErr}</p>
          </TableCell>
        </TableRow>
      )}
    </>
  )
}

function AddAccountForm({ onDone }: { onDone: () => void }) {
  const [name, setName]         = useState('')
  const [type, setType]         = useState<AccountType>('asset')
  const [currency, setCurrency] = useState<Currency>('USD')
  const [opening, setOpening]   = useState('')
  const [err, setErr]           = useState('')
  const add = useAddAccount()

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setErr('')
    if (!name.trim()) { setErr('Name is required.'); return }
    try {
      await add.mutateAsync({ name: name.trim(), type, currency, balance: parseFloat(opening) || 0 })
      onDone()
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : 'Failed to add account')
    }
  }

  return (
    <form onSubmit={submit} className="rounded-xl border border-border bg-card p-4 mt-4 space-y-4">
      <h3 className="text-sm font-semibold">Add New Account</h3>
      {err && <p className="text-xs text-destructive">{err}</p>}
      <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
        <div className="sm:col-span-2 space-y-1.5">
          <Label>Account Name</Label>
          <Input value={name} onChange={e => setName(e.target.value)} required />
        </div>
        <div className="space-y-1.5">
          <Label>Type</Label>
          <select value={type} onChange={e => setType(e.target.value as AccountType)} className={selectCls + ' w-full'}>
            {TYPES.map(t => <option key={t} value={t} className="capitalize">{t}</option>)}
          </select>
        </div>
        <div className="space-y-1.5">
          <Label>Currency</Label>
          <select value={currency} onChange={e => setCurrency(e.target.value as Currency)} className={selectCls + ' w-full'}>
            {CURRENCIES.map(c => <option key={c} value={c}>{c}</option>)}
          </select>
        </div>
        <div className="space-y-1.5">
          <Label>Opening Balance</Label>
          <Input
            type="number"
            step="0.01"
            value={opening}
            onChange={e => setOpening(e.target.value)}
            placeholder="0.00"
          />
        </div>
      </div>
      <div className="flex gap-2">
        <Button type="submit" disabled={add.isPending}>
          {add.isPending ? 'Adding…' : 'Add Account'}
        </Button>
        <Button type="button" variant="ghost" onClick={onDone}>Cancel</Button>
      </div>
    </form>
  )
}

export default function ChartOfAccountsPage() {
  const { data: accounts = [], isLoading } = useAccounts()
  const [showAdd, setShowAdd]         = useState(false)
  const [showInactive, setShowInactive] = useState(false)

  const displayed = showInactive ? accounts : accounts.filter(a => a.is_active)

  const byType = TYPES.map(t => ({
    type: t,
    items: displayed.filter(a => a.type === t),
  })).filter(g => g.items.length > 0)

  return (
    <div>
      <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Chart of Accounts</h1>
          <p className="text-sm text-muted-foreground mt-0.5">Manage your organization's accounts</p>
        </div>
        <div className="flex items-center gap-3">
          <label className="flex items-center gap-1.5 text-sm text-muted-foreground cursor-pointer">
            <input
              type="checkbox"
              checked={showInactive}
              onChange={e => setShowInactive(e.target.checked)}
              className="rounded border-border"
            />
            Show inactive
          </label>
          <Button onClick={() => setShowAdd(s => !s)}>
            <Plus className="w-4 h-4 mr-1.5" />Add Account
          </Button>
        </div>
      </div>

      {showAdd && <AddAccountForm onDone={() => setShowAdd(false)} />}

      {isLoading ? (
        <div className="flex justify-center py-10"><Spinner size="md" /></div>
      ) : (
        <div className="space-y-6 mt-4">
          {byType.map(({ type, items }) => (
            <div key={type}>
              <h2 className="mb-2 text-[10px] font-semibold text-muted-foreground uppercase tracking-widest capitalize">
                {type} Accounts
              </h2>
              <div className="rounded-xl border border-border bg-card overflow-hidden">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Name</TableHead>
                      <TableHead>Type</TableHead>
                      <TableHead>Currency</TableHead>
                      <TableHead className="text-right">Balance</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead>Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {items.map(a => <AccountRow key={a.id} account={a} />)}
                  </TableBody>
                </Table>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
