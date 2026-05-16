import { Plus, Trash2, Sparkles } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { calcLineTotal, sumLineTotals } from './invoiceLineMath'
import { useProductSkus } from './useProductSkus'
import { useDiscountRules, applyDiscountRule } from './useDiscountRules'
import { buildBonusLine, isBonusLine } from './discountLineHelpers'
import { usePharmaErpActive } from '@/modules/industry'
import { cn } from '@/lib/utils'
import InvoiceLineUomFields from './InvoiceLineUomFields'
import type { InvoiceLineDraft } from './invoiceLineTypes'

interface Props {
  lines: InvoiceLineDraft[]
  onChange: (lines: InvoiceLineDraft[]) => void
}

function emptyLine(): InvoiceLineDraft {
  return {
    sku_id: '',
    quantity: 1,
    unit_price: 0,
    sell_uom_code: 'LSU',
    line_discount_percent: 0,
    line_discount_amount: 0,
    bonus_qty_lsu: 0,
  }
}

export default function InvoiceLinesEditor({ lines, onChange }: Props) {
  const pharmaUomLock = usePharmaErpActive()
  const { data: skus = [], isLoading: skusLoading } = useProductSkus()
  const { data: rules = [] } = useDiscountRules()

  function updateLine(index: number, patch: Partial<InvoiceLineDraft>) {
    onChange(lines.map((l, i) => (i === index ? { ...l, ...patch } : l)))
  }

  function addLine() {
    onChange([...lines, emptyLine()])
  }

  function removeLine(index: number) {
    onChange(lines.filter((_, i) => i !== index))
  }

  function applyRule(index: number, ruleId: string) {
    const rule = rules.find((r) => r.id === ruleId)
    if (!rule) return
    const line = lines[index]
    if (isBonusLine(line)) return
    const applied = applyDiscountRule(line, rule)

    if (rule.rule_type === 'bonus_units' && applied.bonus_qty_lsu > 0) {
      const bonusLine = buildBonusLine({ ...line, discount_rule_id: rule.id }, applied.bonus_qty_lsu)
      const next = lines.map((l, i) =>
        i === index
          ? {
              ...l,
              line_discount_percent: applied.line_discount_percent,
              line_discount_amount: applied.line_discount_amount,
              bonus_qty_lsu: 0,
              discount_rule_id: rule.id,
              line_kind: 'sale' as const,
            }
          : l,
      )
      next.splice(index + 1, 0, bonusLine)
      onChange(next)
      return
    }

    updateLine(index, {
      ...applied,
      discount_rule_id: rule.id,
    })
  }

  const subtotal = sumLineTotals(lines.filter((l) => l.sku_id && !isBonusLine(l)))

  return (
    <div className="border rounded-lg p-3 space-y-3 bg-white border-[#E0E3E6]">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-medium text-[#1F2937]">Line items</p>
        <Button type="button" variant="outline" size="sm" onClick={addLine}>
          <Plus className="w-3.5 h-3.5 mr-1" />
          Add line
        </Button>
      </div>

      {lines.length === 0 ? (
        <p className="text-xs text-[#6B7280]">No lines — add SKU rows or use header total only.</p>
      ) : (
        <div className="space-y-3">
          {lines.map((line, i) => {
            const bonusRow = isBonusLine(line)
            return (
            <div
              key={line.id ?? i}
              className={cn(
                'grid gap-2 rounded-md border p-2 text-sm shadow-sm',
                bonusRow ? 'border-[#31C48D]/40 bg-[#31C48D]/5' : 'border-[#E0E3E6] bg-white',
              )}
            >
              {bonusRow ? (
                <p className="text-[10px] font-semibold uppercase tracking-widest text-[#31C48D] flex items-center gap-1">
                  <Sparkles className="w-3 h-3" />
                  Bonus line — $0.00 (FEFO stock deduction)
                </p>
              ) : null}
              <div className={pharmaUomLock ? 'grid sm:grid-cols-7 gap-2' : 'grid sm:grid-cols-6 gap-2'}>
                <div className="sm:col-span-2">
                  <label className="text-[10px] uppercase text-[#6B7280]">SKU</label>
                  <select
                    value={line.sku_id}
                    onChange={(e) => updateLine(i, { sku_id: e.target.value, quantity: 0 })}
                    className="mt-0.5 w-full rounded border border-[#E0E3E6] px-2 py-1.5 text-sm bg-white"
                    disabled={skusLoading || bonusRow}
                  >
                    <option value="">Select…</option>
                    {skus.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.brand_name}
                      </option>
                    ))}
                  </select>
                </div>

                {pharmaUomLock && line.sku_id ? (
                  <InvoiceLineUomFields
                    skuId={line.sku_id}
                    quantityLsu={line.quantity}
                    onQuantityLsuChange={(q) => updateLine(i, { quantity: q, sell_uom_code: 'PACK' })}
                  />
                ) : (
                  <div>
                    <label className="text-[10px] uppercase text-[#6B7280]">Qty LSU</label>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={line.quantity || ''}
                      onChange={(e) => updateLine(i, { quantity: parseFloat(e.target.value) || 0 })}
                      className="mt-0.5 w-full rounded border border-[#E0E3E6] px-2 py-1.5 text-sm bg-white"
                    />
                  </div>
                )}

                <div>
                  <label className="text-[10px] uppercase text-[#6B7280]">Unit price</label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={line.unit_price || ''}
                    onChange={(e) => updateLine(i, { unit_price: parseFloat(e.target.value) || 0 })}
                    disabled={bonusRow}
                    className="mt-0.5 w-full rounded border border-[#E0E3E6] px-2 py-1.5 text-sm bg-white disabled:opacity-60"
                  />
                </div>
                {!bonusRow ? (
                <>
                  <label className="text-[10px] uppercase text-[#6B7280]">Disc %</label>
                  <input
                    type="number"
                    min="0"
                    max="100"
                    step="0.01"
                    value={line.line_discount_percent || ''}
                    onChange={(e) =>
                      updateLine(i, { line_discount_percent: parseFloat(e.target.value) || 0 })
                    }
                    className="mt-0.5 w-full rounded border border-[#E0E3E6] px-2 py-1.5 text-sm bg-white"
                  />
                <div>
                  <label className="text-[10px] uppercase text-[#6B7280]">Disc $</label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={line.line_discount_amount || ''}
                    onChange={(e) =>
                      updateLine(i, { line_discount_amount: parseFloat(e.target.value) || 0 })
                    }
                    className="mt-0.5 w-full rounded border border-[#E0E3E6] px-2 py-1.5 text-sm bg-white"
                  />
                </div>
                </>
                ) : null}
              </div>

              <div className="flex flex-wrap items-end gap-2">
                {rules.length > 0 && !bonusRow ? (
                  <select
                    className="rounded border border-[#E0E3E6] px-2 py-1 text-xs max-w-[180px] bg-white"
                    defaultValue=""
                    onChange={(e) => {
                      if (e.target.value) applyRule(i, e.target.value)
                      e.target.value = ''
                    }}
                  >
                    <option value="">Apply discount rule…</option>
                    {rules.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name}
                      </option>
                    ))}
                  </select>
                ) : null}
                {line.bonus_qty_lsu > 0 ? (
                  <span className="text-xs text-[#31C48D] flex items-center gap-1">
                    <Sparkles className="w-3 h-3" />
                    Bonus {line.bonus_qty_lsu} LSU
                  </span>
                ) : null}
                <span className="text-xs font-mono ml-auto tabular-nums text-[#1F2937]">
                  Line: {bonusRow ? '0.00' : calcLineTotal(line).toFixed(2)}
                </span>
                <Button type="button" variant="ghost" size="icon" className="h-7 w-7" onClick={() => removeLine(i)}>
                  <Trash2 className="w-3.5 h-3.5 text-[#F06292]" />
                </Button>
              </div>
            </div>
          )})}
        </div>
      )}

      {lines.some((l) => l.sku_id) ? (
        <p className="text-sm font-medium text-right font-mono tabular-nums text-[#1F2937]">
          Subtotal: {subtotal.toFixed(2)}
        </p>
      ) : null}
    </div>
  )
}
