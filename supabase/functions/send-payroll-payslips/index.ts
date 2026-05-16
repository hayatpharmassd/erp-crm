import { serve } from 'https://deno.land/std@0.208.0/http/server.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

const PAYROLL_ROLES = new Set(['accounting_assistant', 'accountant', 'admin'])

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
}

function fmt(n: number) {
  return n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

type BonusLine = { label: string; amount: number }

function payslipHtml(opts: {
  company: string
  monthLabel: string
  fullName: string
  currency: string
  base: number
  bonuses: BonusLine[]
  gross: number
  tax: number
  other: number
  net: number
}) {
  const { company, monthLabel, fullName, currency, base, bonuses, gross, tax, other, net } = opts
  const bonusRows = bonuses
    .map(
      (b) =>
        `<tr><td style="padding:6px 0;border-bottom:1px solid #eee;color:#047857">${b.label}</td>
<td style="text-align:right;padding:6px 0;border-bottom:1px solid #eee;color:#047857">+${fmt(b.amount)} ${currency}</td></tr>`,
    )
    .join('')
  return `<!DOCTYPE html><html><body style="font-family:sans-serif;color:#111;max-width:520px">
<h2 style="margin:0 0 4px">${company}</h2>
<p style="color:#666;margin:0 0 16px">Payslip · ${monthLabel}</p>
<p><strong>${fullName}</strong></p>
<table style="width:100%;border-collapse:collapse;font-size:14px">
<tr><td style="padding:6px 0;border-bottom:1px solid #eee">Base salary</td>
<td style="text-align:right;padding:6px 0;border-bottom:1px solid #eee">${fmt(base)} ${currency}</td></tr>
${bonusRows}
<tr><td style="padding:6px 0;border-bottom:1px solid #eee;font-weight:600">Gross pay</td>
<td style="text-align:right;padding:6px 0;border-bottom:1px solid #eee;font-weight:600">${fmt(gross)} ${currency}</td></tr>
<tr><td style="padding:6px 0;border-bottom:1px solid #eee">Tax</td>
<td style="text-align:right;padding:6px 0;border-bottom:1px solid #eee">−${fmt(tax)} ${currency}</td></tr>
<tr><td style="padding:6px 0;border-bottom:1px solid #eee">Other</td>
<td style="text-align:right;padding:6px 0;border-bottom:1px solid #eee">−${fmt(other)} ${currency}</td></tr>
<tr><td style="padding:10px 0;font-weight:bold">Net pay</td>
<td style="text-align:right;padding:10px 0;font-weight:bold;color:#1d4ed8">${fmt(net)} ${currency}</td></tr>
</table>
<p style="font-size:12px;color:#888;margin-top:20px">Sign in to your account and open <strong>Profile → My payslips</strong> to download or print this payslip.</p>
</body></html>`
}

serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })

  try {
    const authHeader = req.headers.get('Authorization')
    if (!authHeader) return json({ error: 'Unauthorized' }, 401)

    const resendKey = Deno.env.get('RESEND_API_KEY')
    const fromEmail = Deno.env.get('PAYROLL_FROM_EMAIL') ?? 'Payroll <onboarding@resend.dev>'
    if (!resendKey) {
      return json({ ok: false, error: 'RESEND_API_KEY is not configured', sent: 0, skipped: 0, failed: 0 }, 503)
    }

    const callerClient = createClient(
      Deno.env.get('SUPABASE_URL') ?? '',
      Deno.env.get('SUPABASE_ANON_KEY') ?? '',
      { global: { headers: { Authorization: authHeader } } },
    )
    const { data: { user: caller }, error: callerErr } = await callerClient.auth.getUser()
    if (callerErr || !caller) return json({ error: 'Unauthorized' }, 401)

    const { data: profile } = await callerClient
      .from('profiles')
      .select('app_role')
      .eq('id', caller.id)
      .single()

    if (!profile?.app_role || !PAYROLL_ROLES.has(profile.app_role)) {
      return json({ error: 'Forbidden: payroll role required' }, 403)
    }

    const { payroll_run_id } = await req.json() as { payroll_run_id?: string }
    if (!payroll_run_id) return json({ error: 'payroll_run_id is required' }, 400)

    const admin = createClient(
      Deno.env.get('SUPABASE_URL') ?? '',
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '',
    )

    const { data: run, error: runErr } = await admin
      .from('payroll_runs')
      .select('id, month_label')
      .eq('id', payroll_run_id)
      .single()
    if (runErr || !run) return json({ error: 'Payroll run not found' }, 404)

    const { data: settings } = await admin.from('system_settings').select('modules_enabled').limit(1).single()
    const modules = settings?.modules_enabled as Record<string, unknown> | null
    const company = typeof modules?.company_name === 'string' && modules.company_name
      ? modules.company_name
      : 'Wholesale Business'

    const { data: items, error: itemsErr } = await admin
      .from('payroll_run_items')
      .select(`
        id, currency, salary_usd, salary_ssp, gross_pay_usd, gross_pay_ssp, net_pay_usd, net_pay_ssp,
        tax_deduction, other_deduction,
        bonus_year_end, bonus_sales_target, bonus_employee_of_month, end_of_service_payment,
        employee:employees(full_name, email, profile_id)
      `)
      .eq('payroll_run_id', payroll_run_id)

    if (itemsErr) return json({ error: itemsErr.message }, 500)

    let sent = 0
    let skipped = 0
    let failed = 0
    const errors: { email?: string; error: string }[] = []

    for (const item of items ?? []) {
      const emp = item.employee as {
        full_name: string
        email: string | null
        profile_id: string | null
      } | null

      let to = emp?.email?.trim() ?? ''
      if (emp?.profile_id) {
        const { data: prof } = await admin.from('profiles').select('email').eq('id', emp.profile_id).maybeSingle()
        if (prof?.email?.trim()) to = prof.email.trim()
      }

      if (!to) {
        skipped++
        await admin.from('payroll_run_items').update({
          payslip_email_error: 'No email on employee record or linked profile',
        }).eq('id', item.id)
        continue
      }

      const isUsd = item.currency === 'USD'
      const base = isUsd ? item.salary_usd : item.salary_ssp
      const gross = isUsd ? item.gross_pay_usd : item.gross_pay_ssp
      const net = isUsd ? item.net_pay_usd : item.net_pay_ssp
      const bonuses: BonusLine[] = [
        { label: 'Year-end bonus', amount: Number(item.bonus_year_end) || 0 },
        { label: 'Sales target bonus', amount: Number(item.bonus_sales_target) || 0 },
        { label: 'Employee of the month', amount: Number(item.bonus_employee_of_month) || 0 },
        { label: 'End of service', amount: Number(item.end_of_service_payment) || 0 },
      ].filter((b) => b.amount > 0)
      const subject = `${company} — Payslip ${run.month_label}`
      const html = payslipHtml({
        company,
        monthLabel: run.month_label,
        fullName: emp?.full_name ?? 'Employee',
        currency: item.currency,
        base,
        bonuses,
        gross,
        tax: item.tax_deduction,
        other: item.other_deduction,
        net,
      })

      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${resendKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ from: fromEmail, to: [to], subject, html }),
      })

      const payload = await res.json().catch(() => ({})) as { message?: string }

      if (res.ok) {
        sent++
        await admin.from('payroll_run_items').update({
          payslip_email_sent_at: new Date().toISOString(),
          payslip_email_error: null,
        }).eq('id', item.id)
      } else {
        failed++
        const errMsg = payload.message ?? `HTTP ${res.status}`
        errors.push({ email: to, error: errMsg })
        await admin.from('payroll_run_items').update({
          payslip_email_error: errMsg,
        }).eq('id', item.id)
      }
    }

    return json({ ok: failed === 0, sent, skipped, failed, errors })
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : 'Unexpected error' }, 500)
  }
})
