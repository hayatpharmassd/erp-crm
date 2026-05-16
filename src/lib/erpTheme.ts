/** Shared light-mode ERP surface tokens (Product Lead spec). */
export const ERP_CHROME = '#F7F9FB'
export const ERP_MAIN = '#FFFFFF'
export const ERP_BORDER = '#E0E3E6'
export const ERP_TEXT = '#1F2937'
export const ERP_TEXT_MUTED = '#6B7280'
export const ERP_POSITIVE = '#31C48D'
export const ERP_RECEIVABLES = '#F06292'

/** White card, thin border, diffuse lift (HR-style). */
export const erpCardCls =
  'rounded-xl border bg-white p-4 text-center shadow-[0_1px_3px_rgba(31,41,55,0.06),0_4px_12px_rgba(31,41,55,0.04)]'

export const erpCardBorderStyle = { borderColor: ERP_BORDER }

/** Metric tile inside a card — label + centered value. */
export const erpMetricCardCls = `${erpCardCls} flex flex-col items-center justify-center`

export const erpMetricLabelCls =
  'text-[10px] font-semibold uppercase tracking-widest text-[#6B7280]'

export const erpMetricValueCls = 'mt-2 text-xl font-semibold tabular-nums text-[#1F2937]'

/** Smart alerts container — white card; children use colored left borders. */
export const erpAlertsPanelCls =
  'rounded-xl border bg-white p-4 shadow-[0_1px_3px_rgba(31,41,55,0.06),0_4px_12px_rgba(31,41,55,0.04)] space-y-3'

export const erpAlertItemCls = (accent: 'coral' | 'amber' | 'teal' | 'neutral') => {
  const border =
    accent === 'coral'
      ? 'border-l-[#F06292]'
      : accent === 'amber'
        ? 'border-l-amber-400'
        : accent === 'teal'
          ? 'border-l-[#31C48D]'
          : 'border-l-[#E0E3E6]'
  return `rounded-lg border border-[#E0E3E6] bg-white pl-3 pr-4 py-3 shadow-sm border-l-[3px] ${border}`
}

/** Chart palette (facility graph, analytics). */
export const ERP_CHART = {
  primary: '#31C48D',
  secondary: '#60A5FA',
  tertiary: '#A78BFA',
  accent: '#F06292',
  grid: '#E0E3E6',
  text: '#6B7280',
} as const
