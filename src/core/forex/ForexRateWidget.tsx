import { useState } from 'react'
import { Pencil } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useForexStore } from '../../store/useForexStore'
import { useSetForexRate } from './useSetForexRate'
import { useAuth } from '../../hooks/useAuth'
import { getErrorMessage } from '../../lib/utils'

export default function ForexRateWidget() {
  const forexRate = useForexStore((s) => s.forexRate)
  const setRate   = useSetForexRate()
  const { can }   = useAuth()
  const [editing, setEditing] = useState(false)
  const [value, setValue]     = useState('')
  const [saveErr, setSaveErr] = useState<string | null>(null)

  const canEdit = can('operations_manager')

  const submit = () => {
    setSaveErr(null)
    const n = Number.parseFloat(value.replace(/,/g, ''))
    if (!Number.isFinite(n) || n <= 0) {
      setSaveErr('Enter a valid rate greater than zero.')
      return
    }
    setRate.mutate(n, {
      onSuccess: () => {
        setEditing(false)
        setValue('')
        setSaveErr(null)
      },
      onError: (e) => setSaveErr(getErrorMessage(e)),
    })
  }

  if (editing && canEdit) {
    return (
      <div className="flex flex-col items-start gap-1 text-sm">
        <div className="flex items-center gap-1.5">
          <span className="text-muted-foreground">1 USD =</span>
          <Input
            type="number"
            step="0.01"
            min="0"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') submit()
              if (e.key === 'Escape') { setEditing(false); setSaveErr(null) }
            }}
            className="w-24 h-7 text-sm"
            autoFocus
          />
          <span className="text-muted-foreground">SSP</span>
          <button type="button" onClick={submit} disabled={setRate.isPending} className="text-primary hover:underline text-xs">Save</button>
          <button type="button" onClick={() => { setEditing(false); setSaveErr(null) }} className="text-muted-foreground hover:underline text-xs">Cancel</button>
        </div>
        {saveErr ? <p className="text-xs text-destructive max-w-xs">{saveErr}</p> : null}
      </div>
    )
  }

  return (
    <div className="flex items-center gap-1.5 text-sm">
      {forexRate ? (
        <span className="text-muted-foreground">
          1 USD = <span className="font-medium text-foreground">{forexRate.toLocaleString()}</span> SSP
        </span>
      ) : (
        <span className="text-amber-600 text-xs">No rate today</span>
      )}
      {canEdit && (
        <Button
          variant="ghost"
          size="icon"
          className="h-6 w-6 text-muted-foreground hover:text-foreground"
          onClick={() => { setValue(forexRate?.toString() ?? ''); setSaveErr(null); setEditing(true) }}
          title="Edit rate"
        >
          <Pencil className="w-3 h-3" />
        </Button>
      )}
    </div>
  )
}
