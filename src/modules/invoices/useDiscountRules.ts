import { useQuery } from '@tanstack/react-query'
import { wholesaleDb } from '@/lib/wholesaleDb'
import type { DiscountRuleRow } from './invoiceLineTypes'

export function useDiscountRules() {
  return useQuery({
    queryKey: ['discount_rules'],
    queryFn: async (): Promise<DiscountRuleRow[]> => {
      const { data, error } = await wholesaleDb
        .from('discount_rules')
        .select('*')
        .eq('is_active', true)
        .order('name')
      if (error) throw error
      return (data ?? []) as DiscountRuleRow[]
    },
  })
}

/** Apply bulk / bonus rule hints to a draft line. */
export function applyDiscountRule(
  line: {
    quantity: number
    unit_price: number
    bonus_qty_lsu: number
    line_discount_percent: number
    line_discount_amount: number
  },
  rule: DiscountRuleRow,
): { line_discount_percent: number; line_discount_amount: number; bonus_qty_lsu: number } {
  if (rule.rule_type === 'bulk_percent' && rule.discount_percent != null) {
    if (rule.min_qty_lsu == null || line.quantity >= rule.min_qty_lsu) {
      return {
        line_discount_percent: Number(rule.discount_percent),
        line_discount_amount: line.line_discount_amount,
        bonus_qty_lsu: line.bonus_qty_lsu,
      }
    }
  }
  if (rule.rule_type === 'bulk_fixed' && rule.discount_amount != null) {
    if (rule.min_qty_lsu == null || line.quantity >= rule.min_qty_lsu) {
      return {
        line_discount_percent: line.line_discount_percent,
        line_discount_amount: Number(rule.discount_amount),
        bonus_qty_lsu: line.bonus_qty_lsu,
      }
    }
  }
  if (rule.rule_type === 'bonus_units' && rule.buy_qty_lsu != null && rule.bonus_qty_lsu != null) {
    if (line.quantity >= rule.buy_qty_lsu) {
      const mult = Math.floor(line.quantity / rule.buy_qty_lsu)
      return {
        line_discount_percent: line.line_discount_percent,
        line_discount_amount: line.line_discount_amount,
        bonus_qty_lsu: mult * Number(rule.bonus_qty_lsu),
      }
    }
  }
  return {
    line_discount_percent: line.line_discount_percent,
    line_discount_amount: line.line_discount_amount,
    bonus_qty_lsu: line.bonus_qty_lsu,
  }
}
