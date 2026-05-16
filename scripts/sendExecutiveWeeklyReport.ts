import { createClient } from '@supabase/supabase-js'
import { writeFile } from 'node:fs/promises'
import type { Database } from '../src/types/database.ts'
import { buildExecutiveWeeklyPayload } from '../src/modules/hife/reporting/executiveReportAggregate.ts'
import { buildExecutiveWeeklyPdf } from '../src/modules/hife/reporting/buildExecutiveWeeklyPdf.ts'
import { jubaTodayISO } from '../src/modules/hife/dailyFlow/jubaDate.ts'

function reqEnv(name: string): string {
  const v = process.env[name]?.trim()
  if (!v) throw new Error(`Missing required env: ${name}`)
  return v
}

async function main() {
  const dry = process.env.EXECUTIVE_REPORT_DRY_RUN === '1'
  const periodEnd = process.env.EXECUTIVE_REPORT_PERIOD_END?.trim() || jubaTodayISO()

  const url = reqEnv('SUPABASE_URL')
  const serviceKey = reqEnv('SUPABASE_SERVICE_ROLE_KEY')

  const supabase = createClient<Database>(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  })

  const { data: rows, error } = await supabase
    .from('weekly_reports')
    .select('profile_id, status, wins, challenges, compiled_snapshot, profiles(full_name)')
    .eq('period_end_date', periodEnd)

  if (error) throw error

  const payload = buildExecutiveWeeklyPayload({ period_end: periodEnd, rows: rows ?? [] })

  const { data: mgrSummaries, error: mgrErr } = await supabase
    .from('crm_weekly_manager_summaries')
    .select('coaching_notes, market_intelligence_notes, profiles(full_name)')
    .eq('period_end_date', periodEnd)

  if (mgrErr) throw mgrErr

  payload.manager_summaries = (mgrSummaries ?? []).map((row) => ({
    manager_name: ((row.profiles ?? {}) as { full_name?: string | null }).full_name?.trim() || 'Manager',
    coaching_notes: row.coaching_notes ?? '',
    market_intelligence_notes: row.market_intelligence_notes ?? '',
  }))
  const pdfBytes = await buildExecutiveWeeklyPdf(payload)
  const filename = `Executive-Weekly-${periodEnd}.pdf`

  if (dry) {
    const outPath = process.env.EXECUTIVE_REPORT_OUT?.trim() || filename
    await writeFile(outPath, pdfBytes)
    console.log(`Dry run OK → ${outPath} (${payload.submitted_count} submissions)`)
    return
  }

  const resendKey = reqEnv('RESEND_API_KEY')
  const from = reqEnv('RESEND_FROM')
  const toList = reqEnv('EXECUTIVE_REPORT_TO')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)

  const subject = `Executive Weekly Review · ${periodEnd} (${payload.submitted_count} reps)`

  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${resendKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from,
      to: toList,
      subject,
      html: `<p>Executive weekly rollup for rolling window ending <strong>${periodEnd}</strong> (Africa/Juba).</p>
<p><strong>${payload.submitted_count}</strong> submitted Friday reviews attached as PDF.</p>`,
      attachments: [
        {
          filename,
          content: Buffer.from(pdfBytes).toString('base64'),
        },
      ],
    }),
  })

  if (!res.ok) {
    const text = await res.text()
    throw new Error(`Resend API ${res.status}: ${text}`)
  }

  console.log(JSON.stringify(await res.json(), null, 2))
}

main().catch((err: unknown) => {
  console.error(err)
  process.exitCode = 1
})
