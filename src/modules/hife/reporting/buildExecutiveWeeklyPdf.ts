import { PDFDocument, StandardFonts, rgb } from 'pdf-lib'
import type { PDFFont } from 'pdf-lib'
import type { ExecutiveWeeklyPayload } from './executiveReportAggregate.ts'

const PAGE_W = 595.28
const PAGE_H = 841.89
const MARGIN = 52

const ink = rgb(0.07, 0.09, 0.13)
const muted = rgb(0.38, 0.41, 0.45)
const accent = rgb(0.02, 0.62, 0.74)
const rail = rgb(0.88, 0.91, 0.94)
const panel = rgb(0.96, 0.98, 0.99)

function fmtPct(v: number | null): string {
  return v == null ? '—' : `${v}%`
}

function tierTriple(a: number | null, b: number | null, c: number | null): string {
  const bit = (v: number | null) => (v == null ? '—' : `${v}`)
  return `${bit(a)}/${bit(b)}/${bit(c)}`
}

function wrapLines(text: string, font: PDFFont, size: number, maxWidth: number): string[] {
  const words = text.split(/\s+/).filter(Boolean)
  const lines: string[] = []
  let cur = ''
  for (const w of words) {
    const trial = cur ? `${cur} ${w}` : w
    if (font.widthOfTextAtSize(trial, size) <= maxWidth) cur = trial
    else {
      if (cur) lines.push(cur)
      cur = w
    }
  }
  if (cur) lines.push(cur)
  return lines.length ? lines : ['']
}

function buildManagerCta(payload: ExecutiveWeeklyPayload): string[] {
  const lines: string[] = []
  const r = payload.rollup

  if (r.weighted_coverage_pct != null && r.weighted_coverage_pct < 72) {
    lines.push(
      `Weighted territory coverage is trailing (${r.weighted_coverage_pct}%): shift capacity toward untouched assignments this week.`,
    )
  }

  const weakTiers = r.tier_agg
    .map((t) => ({
      segment: t.segment,
      pct: t.assigned <= 0 ? null : Math.min(100, Math.round((t.visited / t.assigned) * 100)),
    }))
    .filter((x) => x.pct != null && x.pct < 65)

  if (weakTiers.length) {
    lines.push(
      `Territory tiers ${weakTiers.map((x) => `${x.segment} (${x.pct}%)`).join(', ')} warrant ride-alongs or reassignment tuning.`,
    )
  }

  if (r.org_order_conversion_pct != null && r.org_order_conversion_pct < 35 && r.total_pharm_visits >= 12) {
    lines.push(
      'Order conversion is soft versus pharmacy visit volume — tighten stocking asks and closing discipline on shelf walks.',
    )
  }

  if (r.org_comp_pressure_pct != null && r.org_comp_pressure_pct > 55) {
    lines.push(
      'Competitor shelf signals are elevated — deploy battlecards, bundles, and pharmacy manager commitments where pressure clusters.',
    )
  }

  if (r.total_stock_issues + r.total_expiry > 0) {
    lines.push(
      'Escalate consolidated stock-out and expiry risks with supply chain; chronically offending SKUs need systemic fixes.',
    )
  }

  if (r.avg_mindset != null && r.avg_mindset < 68) {
    lines.push(
      'Weekly narratives skew shallow versus expectations — coach reps to cite root causes, decisions, and explicit next steps.',
    )
  }

  if (!lines.length) {
    lines.push('Sustain momentum: recognise high performers publicly and keep the Friday review ritual crisp and evidence-based.')
  }

  return lines
}

export async function buildExecutiveWeeklyPdf(payload: ExecutiveWeeklyPayload): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  const font = await doc.embedFont(StandardFonts.Helvetica)
  const bold = await doc.embedFont(StandardFonts.HelveticaBold)

  let page = doc.addPage([PAGE_W, PAGE_H])
  let y = PAGE_H - MARGIN

  const ensureSpace = (need: number) => {
    if (y < MARGIN + need) {
      page = doc.addPage([PAGE_W, PAGE_H])
      y = PAGE_H - MARGIN
    }
  }

  const drawRule = () => {
    page.drawLine({
      start: { x: MARGIN, y },
      end: { x: PAGE_W - MARGIN, y },
      thickness: 0.55,
      color: rail,
    })
    y -= 18
  }

  const heading = (size: number, text: string, useBold = false) => {
    ensureSpace(size + 22)
    page.drawText(text, {
      x: MARGIN,
      y,
      size,
      font: useBold ? bold : font,
      color: ink,
    })
    y -= size + 12
  }

  /** Hero band */
  page.drawRectangle({
    x: 0,
    y: PAGE_H - 118,
    width: PAGE_W,
    height: 118,
    color: rgb(0.05, 0.07, 0.14),
  })
  page.drawText('Executive Weekly Review', {
    x: MARGIN,
    y: PAGE_H - 54,
    size: 23,
    font: bold,
    color: rgb(1, 1, 1),
  })
  page.drawText(`Rolling 7-day window · Africa/Juba · ${payload.period_start} \u2192 ${payload.period_end}`, {
    x: MARGIN,
    y: PAGE_H - 80,
    size: 10,
    font,
    color: rgb(0.72, 0.8, 0.86),
  })
  page.drawText(
    `Generated ${payload.generated_at_iso.slice(0, 16)} UTC · ${payload.submitted_count} submitted reviews`,
    {
      x: MARGIN,
      y: PAGE_H - 96,
      size: 9,
      font,
      color: rgb(0.52, 0.62, 0.72),
    },
  )

  y = PAGE_H - 138

  heading(13, 'Portfolio KPIs', true)
  const r = payload.rollup
  const summaryLines = [
    `Weighted territory coverage: ${fmtPct(r.weighted_coverage_pct)}`,
    `Share of wallet · Order conversion (orders \u00f7 pharmacy visits): ${fmtPct(r.org_order_conversion_pct)}`,
    `Share of wallet · Competitor pressure (presence signals \u00f7 visits): ${fmtPct(r.org_comp_pressure_pct)}`,
    `Share of wallet · Orders \u00f7 competitor-presence visits: ${fmtPct(r.org_wallet_vs_comp_pct)}`,
    `Rep mindset index (narrative depth): ${r.avg_mindset ?? '—'}`,
    `Critical volume · Stock issues: ${r.total_stock_issues} · Expiry alerts: ${r.total_expiry}`,
  ]
  for (const line of summaryLines) {
    ensureSpace(36)
    page.drawText(line, { x: MARGIN, y, size: 10, font, color: ink })
    y -= 14
  }
  y -= 6
  drawRule()

  heading(13, 'A / B / C coverage (% of assigned facilities visited)', true)
  const barW = PAGE_W - 2 * MARGIN - 132
  const barX = MARGIN + 108
  for (const tier of r.tier_agg) {
    ensureSpace(48)
    const pct = tier.assigned <= 0 ? null : Math.min(100, Math.round((tier.visited / tier.assigned) * 100))
    page.drawText(`Tier ${tier.segment}`, {
      x: MARGIN,
      y: y - 4,
      size: 11,
      font: bold,
      color: ink,
    })
    page.drawText(`${tier.visited} / ${tier.assigned}`, {
      x: MARGIN + 56,
      y: y - 4,
      size: 9,
      font,
      color: muted,
    })
    page.drawRectangle({
      x: barX,
      y: y - 20,
      width: barW,
      height: 15,
      borderColor: rail,
      borderWidth: 0.7,
      color: panel,
    })
    if (pct != null && pct > 0) {
      page.drawRectangle({
        x: barX,
        y: y - 20,
        width: (barW * pct) / 100,
        height: 15,
        color: accent,
      })
    }
    page.drawText(fmtPct(pct), {
      x: barX + barW + 8,
      y: y - 4,
      size: 10,
      font: bold,
      color: ink,
    })
    y -= 38
  }
  y -= 8
  drawRule()

  heading(13, 'Rep scorecard', true)
  const col = {
    name: MARGIN,
    mindset: MARGIN + 118,
    cov: MARGIN + 168,
    tier: MARGIN + 202,
    sow: MARGIN + 272,
    alert: MARGIN + 498,
  }

  ensureSpace(24)
  page.drawText('Rep', { x: col.name, y, size: 8, font: bold, color: ink })
  page.drawText('Mindset', { x: col.mindset, y, size: 8, font: bold, color: ink })
  page.drawText('Cov', { x: col.cov, y, size: 8, font: bold, color: ink })
  page.drawText('A/B/C %', { x: col.tier, y, size: 8, font: bold, color: ink })
  page.drawText('Orders · Comp · Conv', { x: col.sow, y, size: 8, font: bold, color: ink })
  page.drawText('Stk·Exp', { x: col.alert, y, size: 8, font: bold, color: ink })
  y -= 13

  for (const rep of payload.reps) {
    ensureSpace(40)
    const nm = rep.full_name.length > 20 ? `${rep.full_name.slice(0, 18)}\u2026` : rep.full_name
    page.drawText(nm, { x: col.name, y, size: 8.5, font, color: ink })
    page.drawText(String(rep.mindset_score), { x: col.mindset, y, size: 8.5, font, color: ink })
    page.drawText(fmtPct(rep.coverage_pct), { x: col.cov, y, size: 8.5, font, color: ink })
    page.drawText(tierTriple(rep.tier_a_pct, rep.tier_b_pct, rep.tier_c_pct), {
      x: col.tier,
      y,
      size: 8,
      font,
      color: ink,
    })
    const sowLine = `${rep.sow_orders} · ${rep.sow_competitor_signals} · ${fmtPct(rep.sow_order_conversion_pct)}`
    page.drawText(sowLine, { x: col.sow, y, size: 7.5, font, color: ink })
    page.drawText(`${rep.stock_issues} · ${rep.expiry_alerts}`, {
      x: col.alert,
      y,
      size: 8.5,
      font,
      color: ink,
    })
    y -= 14
  }

  if (!payload.reps.length) {
    ensureSpace(28)
    page.drawText('No submitted weekly reviews for this period.', {
      x: MARGIN,
      y,
      size: 10,
      font,
      color: muted,
    })
    y -= 18
  }

  y -= 10
  drawRule()

  heading(13, 'Critical stock & expiry signals', true)
  const stockLines = payload.critical_alerts.stock_issues
  const expLines = payload.critical_alerts.expiry_risks
  if (!stockLines.length && !expLines.length) {
    ensureSpace(28)
    page.drawText('No narrative alerts compiled for this cohort.', {
      x: MARGIN,
      y,
      size: 10,
      font,
      color: muted,
    })
    y -= 18
  } else {
    const chunk = (title: string, items: string[]) => {
      ensureSpace(26)
      page.drawText(title, { x: MARGIN, y, size: 10, font: bold, color: ink })
      y -= 14
      for (const raw of items.slice(0, 28)) {
        const prefixed = `\u2022 ${raw}`
        for (const ln of wrapLines(prefixed, font, 9, PAGE_W - 2 * MARGIN)) {
          ensureSpace(22)
          page.drawText(ln, { x: MARGIN, y, size: 9, font, color: ink })
          y -= 12
        }
      }
      y -= 6
    }
    if (stockLines.length) chunk('Stock-outs / critical shelf gaps', stockLines)
    if (expLines.length) chunk('Expiry / shelf-life risks', expLines)
  }

  y -= 8
  drawRule()

  heading(13, 'Manager summary', true)
  const mgrNotes = payload.manager_summaries ?? []
  if (!mgrNotes.length) {
    ensureSpace(28)
    page.drawText('No manager coaching notes submitted for this period.', {
      x: MARGIN,
      y,
      size: 10,
      font,
      color: muted,
    })
    y -= 18
  } else {
    for (const block of mgrNotes) {
      ensureSpace(30)
      page.drawText(block.manager_name, {
        x: MARGIN,
        y,
        size: 11,
        font: bold,
        color: ink,
      })
      y -= 14
      for (const ln of wrapLines(block.coaching_notes.trim() || '—', font, 10, PAGE_W - 2 * MARGIN)) {
        ensureSpace(22)
        page.drawText(ln, { x: MARGIN + 6, y, size: 10, font, color: ink })
        y -= 13
      }
      if (block.market_intelligence_notes?.trim()) {
        ensureSpace(22)
        page.drawText('Market intelligence', {
          x: MARGIN + 6,
          y,
          size: 9,
          font: bold,
          color: muted,
        })
        y -= 12
        for (const ln of wrapLines(block.market_intelligence_notes.trim(), font, 9, PAGE_W - 2 * MARGIN - 8)) {
          ensureSpace(20)
          page.drawText(ln, { x: MARGIN + 10, y, size: 9, font, color: ink })
          y -= 11
        }
      }
      y -= 8
    }
  }

  y -= 8
  drawRule()

  heading(13, 'Manager call to action', true)
  for (const line of buildManagerCta(payload)) {
    for (const ln of wrapLines(line, font, 10, PAGE_W - 2 * MARGIN - 14)) {
      ensureSpace(26)
      page.drawText(ln, { x: MARGIN + 8, y, size: 10, font, color: ink })
      y -= 13
    }
    y -= 4
  }

  /** Footer on each page */
  const pages = doc.getPages()
  let idx = 1
  for (const p of pages) {
    const footer = `HIFE Executive Reporting · Page ${idx} / ${pages.length}`
    p.drawText(footer, {
      x: MARGIN,
      y: 28,
      size: 8,
      font,
      color: muted,
    })
    idx += 1
  }

  return doc.save()
}
