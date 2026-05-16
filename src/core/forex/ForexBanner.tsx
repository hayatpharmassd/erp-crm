import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useForexRate } from './useForexRate'
import { useSetForexRate } from './useSetForexRate'
import { useAuth } from '../../hooks/useAuth'

export default function ForexBanner() {
  const { data: todayRate, isLoading } = useForexRate()
  const setRate = useSetForexRate()
  const { can } = useAuth()
  const [value, setValue] = useState('')
  const [editing, setEditing] = useState(false)

  if (isLoading || todayRate) return null

  const canSet = can('operations_manager')

  const submit = () => {
    const n = parseFloat(value)
    if (!n || n <= 0) return
    setRate.mutate(n, { onSuccess: () => { setValue(''); setEditing(false) } })
  }

  return (
    <div className="flex items-center justify-between border-b border-amber-200 bg-amber-50 px-6 py-2.5 text-sm erp-chrome">
      <span className="text-amber-800 font-medium">No exchange rate set for today.</span>
      {canSet && (
        editing ? (
          <div className="flex items-center gap-2">
            <span className="text-amber-700 dark:text-amber-400">1 USD =</span>
            <Input
              type="number"
              step="0.01"
              min="0"
              placeholder="rate"
              value={value}
              onChange={(e) => setValue(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && submit()}
              className="w-28 h-7 text-sm border-amber-300 dark:border-amber-700"
              autoFocus
            />
            <span className="text-amber-700 dark:text-amber-400">SSP</span>
            <Button
              size="sm"
              onClick={submit}
              disabled={setRate.isPending}
              className="h-7 text-xs bg-amber-600 hover:bg-amber-700 text-white"
            >
              Set
            </Button>
            <button onClick={() => setEditing(false)} className="text-amber-600 dark:text-amber-400 text-xs hover:underline">
              Cancel
            </button>
          </div>
        ) : (
          <Button
            size="sm"
            onClick={() => setEditing(true)}
            className="h-7 text-xs bg-amber-600 hover:bg-amber-700 text-white"
          >
            Set Rate
          </Button>
        )
      )}
    </div>
  )
}
