import { useState, useMemo } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import Modal from '../../components/ui/Modal'
import { useAddCashbookEntry } from './useAddCashbookEntry'
import { useForexStore } from '../../store/useForexStore'
import { todayISO } from '../../lib/utils'
import type { LedgerType } from './useCashbookEntries'
import { useAllCustomers } from '../invoices/useCustomers'
import InvoiceCustomerSearchField from '../invoices/InvoiceCustomerSearchField'

interface Props {
  ledgerType: LedgerType
  onClose: () => void
}

export default function NewCashbookEntryModal({ ledgerType, onClose }: Props) {
  const mutation = useAddCashbookEntry()
  const forexRate = useForexStore((s) => s.forexRate)
  const isSSP = ledgerType === 'cash_ssp' || ledgerType === 'due_ssp'
  const isDueLedger = ledgerType === 'due_usd' || ledgerType === 'due_ssp'
  const { data: customers = [] } = useAllCustomers()

  const [date, setDate] = useState(todayISO())
  const [customerId, setCustomerId] = useState('')
  const [descriptionExtra, setDescriptionExtra] = useState('')
  const [amountIn, setAmountIn] = useState('')
  const [amountOut, setAmountOut] = useState('')
  const [rateUsed, setRateUsed] = useState(forexRate?.toString() ?? '')

  const selectedCustomer = useMemo(() => customers.find((c) => c.id === customerId), [customers, customerId])

  const composedDescription = useMemo(() => {
    const extra = descriptionExtra.trim()
    if (isDueLedger && selectedCustomer) {
      return extra ? `Due collection — ${selectedCustomer.name} — ${extra}` : `Due collection — ${selectedCustomer.name}`
    }
    return extra
  }, [isDueLedger, selectedCustomer, descriptionExtra])

  const submit = () => {
    const desc = composedDescription.trim()
    if (!desc) return
    const aIn = parseFloat(amountIn) || 0
    const aOut = parseFloat(amountOut) || 0
    if (aIn === 0 && aOut === 0) return
    mutation.mutate({
      ledger_type: ledgerType,
      date,
      description: desc,
      amount_in: aIn,
      amount_out: aOut,
      forex_rate_used: isSSP ? (parseFloat(rateUsed) || null) : null,
    }, { onSuccess: onClose })
  }

  const currency = ledgerType === 'cash_usd' || ledgerType === 'due_usd' ? 'USD' : 'SSP'

  return (
    <Modal
      title="New Cashbook Entry"
      onClose={onClose}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={submit} disabled={mutation.isPending}>
            {mutation.isPending ? 'Saving…' : 'Save'}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="space-y-1.5">
          <Label>Date</Label>
          <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </div>

        {isDueLedger ? (
          <>
            <InvoiceCustomerSearchField
              customers={customers}
              valueId={customerId}
              label="Description — invoice client"
              onChange={(id) => {
                setCustomerId(id)
                if (!id) setDescriptionExtra('')
              }}
            />
            <div className="space-y-1.5">
              <Label>Extra note (optional)</Label>
              <Input
                type="text"
                value={descriptionExtra}
                onChange={(e) => setDescriptionExtra(e.target.value)}
                placeholder="e.g. Cheque #123"
              />
            </div>
            <p className="text-xs text-muted-foreground rounded-md border border-border bg-muted/30 px-3 py-2">
              <span className="font-medium text-foreground">Posted description:</span>{' '}
              {composedDescription.trim() || '—'}
            </p>
          </>
        ) : (
          <div className="space-y-1.5">
            <Label>Description</Label>
            <Input type="text" value={descriptionExtra} onChange={(e) => setDescriptionExtra(e.target.value)}
              placeholder="e.g. Cash received from sales" />
          </div>
        )}

        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <Label>Amount In ({currency})</Label>
            <Input type="number" step="0.01" min="0" value={amountIn} onChange={(e) => setAmountIn(e.target.value)} placeholder="0.00" />
          </div>
          <div className="space-y-1.5">
            <Label>Amount Out ({currency})</Label>
            <Input type="number" step="0.01" min="0" value={amountOut} onChange={(e) => setAmountOut(e.target.value)} placeholder="0.00" />
          </div>
        </div>
        {isSSP && (
          <div className="space-y-1.5">
            <Label>Forex Rate Used (SSP per USD)</Label>
            <Input type="number" step="0.01" min="0" value={rateUsed} onChange={(e) => setRateUsed(e.target.value)}
              placeholder={forexRate?.toString() ?? 'e.g. 1300'} />
            {rateUsed && parseFloat(rateUsed) > 0 && (
              <p className="text-xs text-muted-foreground">
                USD equiv: {((parseFloat(amountIn) || parseFloat(amountOut) || 0) / parseFloat(rateUsed)).toFixed(2)}
              </p>
            )}
          </div>
        )}
        {mutation.error && (
          <p className="rounded-md bg-destructive/5 border border-destructive/20 px-3 py-2 text-sm text-destructive">
            {String(mutation.error)}
          </p>
        )}
      </div>
    </Modal>
  )
}
