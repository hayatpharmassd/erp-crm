import { serve } from 'https://deno.land/std@0.208.0/http/server.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers':
    'authorization, x-client-info, apikey, content-type, x-crm-push-secret',
}

/** Mirror of HIFE CRM nav roles — caller must be one of these. */
const HIFE_CRM_INVOKER_ROLES = new Set([
  'admin',
  'ceo',
  'hr_admin',
  'accountant',
  'accounting_assistant',
  'wholesale_manager',
  'operations_manager',
  'cashier',
])

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
}

/**
 * Blind fulfillment: push body is pharmacy name + quantity only.
 * Requires Authorization (user JWT). Optional CRM_PUSH_SECRET + x-crm-push-secret when set.
 */
serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })

  try {
    const pushSecret = Deno.env.get('CRM_PUSH_SECRET')
    const hdrSecret = req.headers.get('x-crm-push-secret')
    if (pushSecret && hdrSecret !== pushSecret) {
      return json({ error: 'Forbidden' }, 403)
    }

    const url = Deno.env.get('SUPABASE_URL')
    const anonKey = Deno.env.get('SUPABASE_ANON_KEY')
    const svcKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
    if (!url || !anonKey || !svcKey) {
      return json({ error: 'Server not configured' }, 503)
    }

    const authHeader = req.headers.get('Authorization')
    if (!authHeader) return json({ error: 'Unauthorized' }, 401)

    const callerClient = createClient(url, anonKey, {
      global: { headers: { Authorization: authHeader } },
    })
    const {
      data: { user: caller },
      error: callerErr,
    } = await callerClient.auth.getUser()
    if (callerErr || !caller) return json({ error: 'Unauthorized' }, 401)

    const sb = createClient(url, svcKey)
    const { data: prof, error: profErr } = await sb
      .from('profiles')
      .select('app_role')
      .eq('id', caller.id)
      .maybeSingle()
    if (profErr || !prof?.app_role || !HIFE_CRM_INVOKER_ROLES.has(prof.app_role as string)) {
      return json({ error: 'Forbidden' }, 403)
    }

    const body = (await req.json()) as { commitment_id?: string }
    const commitmentId = body?.commitment_id
    if (!commitmentId) {
      return json({ error: 'commitment_id required' }, 400)
    }

    const { data: commitment, error: cErr } = await sb
      .from('crm_commitments')
      .select('id, quantity, pharmacy_customer_id, employee_id')
      .eq('id', commitmentId)
      .maybeSingle()

    if (cErr) return json({ error: cErr.message }, 500)
    if (!commitment) return json({ error: 'Commitment not found' }, 404)

    const pharmacyId = commitment.pharmacy_customer_id as string | null
    if (!pharmacyId) {
      return json({ ok: true, skipped: true, reason: 'no_pharmacy' }, 200)
    }

    const { data: pharmacy, error: pErr } = await sb
      .from('customers')
      .select('name, assigned_sr_employee_id')
      .eq('id', pharmacyId)
      .maybeSingle()

    if (pErr) return json({ error: pErr.message }, 500)

    const pharmacyName = (pharmacy?.name as string) ?? 'Pharmacy'
    const qty = Number(commitment.quantity) || 0
    const notifyBody = `${pharmacyName}: ${qty} units`
    const title = 'HIFE — fulfillment'

    const srEmpId = pharmacy?.assigned_sr_employee_id as string | null
    if (!srEmpId) {
      return json({ ok: true, skipped: true, reason: 'no_assigned_sr' }, 200)
    }

    const { data: emp } = await sb.from('employees').select('profile_id').eq('id', srEmpId).maybeSingle()
    const srProfileId = (emp?.profile_id as string | null) ?? null
    if (!srProfileId) {
      return json({ ok: true, skipped: true, reason: 'sr_no_profile' }, 200)
    }

    const { data: srProfile } = await sb
      .from('profiles')
      .select('expo_push_token')
      .eq('id', srProfileId)
      .maybeSingle()

    const expoToken = srProfile?.expo_push_token as string | null
    let pushed = false
    if (expoToken) {
      const expoRes = await fetch('https://exp.host/--/api/v2/push/send', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'Accept-Encoding': 'gzip',
        },
        body: JSON.stringify({
          to: expoToken,
          title,
          body: notifyBody,
          data: { type: 'hife_fulfillment', commitment_id: commitmentId, blind: true },
        }),
      })
      pushed = expoRes.ok
    }

    if (pushed || !expoToken) {
      await sb
        .from('crm_commitments')
        .update({ fulfillment_notified_at: new Date().toISOString() })
        .eq('id', commitmentId)
    }

    return json({ ok: true, pushed, had_token: !!expoToken })
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : 'Failed' }, 500)
  }
})
