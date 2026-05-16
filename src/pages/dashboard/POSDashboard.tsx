import { useForexStore } from '../../store/useForexStore'
import { todayISO } from '../../lib/utils'

export default function POSDashboard() {
  const forexRate = useForexStore((s) => s.forexRate)
  const today = todayISO()
  const formatted = new Date(today).toLocaleDateString('en-US', {
    weekday: 'long', year: 'numeric', month: 'long', day: 'numeric',
  })

  return (
    <div>
      <div className="mb-6">
        <h1 className="text-2xl font-semibold tracking-tight">POS Dashboard</h1>
        <p className="text-sm text-muted-foreground mt-0.5">{formatted}</p>
      </div>

      <div className="rounded-xl border border-border bg-card p-6 mb-6 text-center">
        <p className="text-base font-semibold mb-1">Your sales are recorded by the cashier.</p>
        <p className="text-sm text-muted-foreground">Hand all cash and receipts to the cashier at end of shift.</p>
      </div>

      <div className="rounded-xl border border-border bg-card p-5 text-center">
        {forexRate ? (
          <>
            <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-widest mb-1">Today's Exchange Rate</p>
            <p className="text-2xl font-bold">1 USD = {forexRate.toLocaleString()} SSP</p>
          </>
        ) : (
          <p className="text-sm text-muted-foreground">Exchange rate not set today.</p>
        )}
      </div>
    </div>
  )
}
