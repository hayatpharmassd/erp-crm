import { Plus, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useProductSkus } from '@/modules/invoices/useProductSkus'
import { useDiscountRules, applyDiscountRule } from '@/modules/invoices/useDiscountRules'
import type { DocumentLineDraft } from './documentLineTypes'

interface Props {
  lines: DocumentLineDraft[]
  onChange: (lines: DocumentLineDraft[]) => void
  readOnly?: boolean
}

function emptyLine(lineNo: number): DocumentLineDraft {
  return {
    line_no: lineNo,
    sku_id: '',
    quantity_lsu: 1,
    unit_price: 0,
    sell_uom_code: 'LSU',
    line_discount_percent: 0,
    bonus_qty_lsu: 0,
  }
}

function lineSubtotal(l: DocumentLineDraft): number {
  const gross = l.quantity_lsu * l.unit_price
  return gross * (1 - (l.line_discount_percent || 0) / 100)
}

export default function DocumentLinesEditor({ lines, onChange, readOnly }: Props) {
  const { data: skus = [], isLoading: skusLoading } = useProductSkus()
  const { data: rules = [] } = useDiscountRules()

  function updateLine(index: number, patch: Partial<DocumentLineDraft>) {
    onChange(lines.map((l, i) => (i === index ? { ...l, ...patch } : l)))
  }

  function addLine() {
    onChange([...lines, emptyLine(lines.length + 1)])
  }

  function removeLine(index: number) {
    onChange(lines.filter((_, i) => i !== index).map((l, i) => ({ ...l, line_no: i + 1 })))
  }

  function applyRule(index: number, ruleId: string) {
    const rule = rules.find((r) => r.id === ruleId)
    if (!rule) return
    const line = lines[index]
    const applied = applyDiscountRule(
      {
        quantity: line.quantity_lsu,
        unit_price: line.unit_price,
        bonus_qty_lsu: line.bonus_qty_lsu,
        line_discount_percent: line.line_discount_percent,
        line_discount_amount: 0,
      },
      rule,
    )
    updateLine(index, {
      line_discount_percent: applied.line_discount_percent,
      bonus_qty_lsu: applied.bonus_qty_lsu,
    })
  }

  const subtotal = lines.filter((l) => l.sku_id).reduce((s, l) => s + lineSubtotal(l), 0)

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <p className="text-xs font-semibold uppercase tracking-widest text-[#6B7280]">Document lines</p>
        {!readOnly ? (
          <Button type="button" variant="outline" size="sm" onClick={addLine}>
            <Plus className="w-3.5 h-3.5 mr-1" />
            Add line
          </Button>
        ) : null}
      </div>

      {lines.length === 0 ? (
        <p className="text-xs text-[#6B7280]">No lines yet.</p>
      ) : (
        <div className="space-y-2">
          {lines.map((line, i) => (
            <div key={line.id ?? i} className="grid sm:grid-cols-6 gap-2 rounded border border-[#E0E3E6] bg-white p-2 text-sm">
              <div className="sm:col-span-2">
                <label className="text-[10px] text-[#6B7280]">SKU</label>
                <select
                  value={line.sku_id}
                  disabled={readOnly || skusLoading}
                  onChange={(e) => updateLine(i, { sku_id: e.target.value })}
                  className="mt-0.5 w-full rounded border px-2 py-1.5 text-sm"
                >
                  <option value="">Select…</option>
                  {skus.map((s) => (
                    <option key={s.id} value={s.id}>{s.brand_name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-[10px] text-[#6B7280]">Qty LSU</label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  disabled={readOnly}
                  value={line.quantity_lsu || ''}
                  onChange={(e) => updateLine(i, { quantity_lsu: parseFloat(e.target.value) || 0 })}
                  className="mt-0.5 w-full rounded border px-2 py-1.5 text-sm"
                />
              </div>
              <div>
                <label className="text-[10px] text-[#6B7280]">Unit price</label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  disabled={readOnly}
                  value={line.unit_price || ''}
                  onChange={(e) => updateLine(i, { unit_price: parseFloat(e.target.value) || 0 })}
                  className="mt-0.5 w-full rounded border px-2 py-1.5 text-sm"
                />
              </div>
              <div>
                <label className="text-[10px] text-[#6B7280]">Disc %</label>
                <input
                  type="number"
                  min="0"
                  max="100"
                  step="0.01"
                  disabled={readOnly}
                  value={line.line_discount_percent || ''}
                  onChange={(e) => updateLine(i, { line_discount_percent: parseFloat(e.target.value) || 0 })}
                  className="mt-0.5 w-full rounded border px-2 py-1.5 text-sm"
                />
              </div>
              <div className="flex items-end gap-1">
                {!readOnly && rules.length > 0 ? (
                  <select
                    className="rounded border px-1 py-1 text-xs flex-1"
                    defaultValue=""
                    onChange={(e) => {
                      if (e.target.value) applyRule(i, e.target.value)
                      e.target.value = ''
                    }}
                  >
                    <option value="">Rule…</option>
                    {rules.map((r) => (
                      <option key={r.id} value={r.id}>{r.name}</option>
                    ))}
                  </select>
                ) : null}
                {!readOnly ? (
                  <Button type="button" variant="ghost" size="icon" className="h-7 w-7 shrink-0" onClick={() => removeLine(i)}>
                    <Trash2 className="w-3.5 h-3.5 text-destructive" />
                  </Button>
                ) : (
                  <span className="text-xs font-mono tabular-nums ml-auto">{lineSubtotal(line).toFixed(2)}</span>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {lines.some((l) => l.sku_id) ? (
        <p className="text-sm font-medium text-right font-mono">Subtotal: {subtotal.toFixed(2)}</p>
      ) : null}
    </div>
  )
}
