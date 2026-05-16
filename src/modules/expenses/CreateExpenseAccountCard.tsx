import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import Modal from '../../components/ui/Modal'
import { useAddAccount } from '../../core/accounts/useAddAccount'
import type { Currency } from '../../types'

export default function CreateExpenseAccountCard() {
  const add = useAddAccount()
  const [open, setOpen] = useState(false)
  const [name, setName] = useState('')
  const [currency, setCurrency] = useState<Currency>('USD')

  const submit = () => {
    const n = name.trim()
    if (!n) return
    add.mutate(
      { name: n, type: 'expense', currency, is_system: false, is_active: true, balance: 0 },
      {
        onSuccess: () => {
          setName('')
          setOpen(false)
        },
      },
    )
  }

  return (
    <>
      <div className="rounded-xl border border-border bg-card p-4 mb-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-foreground">Expense GL accounts</h2>
          <p className="text-xs text-muted-foreground mt-1 max-w-xl">
            Create accounts such as Fuel or Repairs so claims and direct expenses can be coded correctly. Full chart editing stays under Settings.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <Button type="button" variant="outline" size="sm" asChild>
            <Link to="/settings/accounts">Chart of accounts</Link>
          </Button>
          <Button type="button" size="sm" onClick={() => setOpen(true)}>
            <Plus className="w-4 h-4 mr-1.5" />
            New expense account
          </Button>
        </div>
      </div>

      {open && (
        <Modal
          title="New expense account"
          onClose={() => { setOpen(false); setName('') }}
          footer={
            <>
              <Button type="button" variant="outline" onClick={() => { setOpen(false); setName('') }}>Cancel</Button>
              <Button type="button" onClick={submit} disabled={add.isPending || !name.trim()}>
                {add.isPending ? 'Creating…' : 'Create'}
              </Button>
            </>
          }
        >
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label>Account name</Label>
              <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Fuel — vehicles" autoFocus />
            </div>
            <div className="space-y-1.5">
              <Label>Currency</Label>
              <select
                value={currency}
                onChange={(e) => setCurrency(e.target.value as Currency)}
                className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm"
              >
                <option value="USD">USD</option>
                <option value="SSP">SSP</option>
              </select>
            </div>
            {add.error && (
              <p className="text-sm text-destructive">
                {(add.error as { message?: string })?.message ?? String(add.error)}
              </p>
            )}
          </div>
        </Modal>
      )}
    </>
  )
}
