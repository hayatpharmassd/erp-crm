import { serve } from 'https://deno.land/std@0.208.0/http/server.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
}

function randomPassword(len = 12) {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789!@#'
  let out = ''
  const arr = new Uint8Array(len)
  crypto.getRandomValues(arr)
  for (let i = 0; i < len; i++) out += chars[arr[i] % chars.length]
  return out
}

serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })

  try {
    const url = Deno.env.get('SUPABASE_URL')
    const svcKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
    const anonKey = Deno.env.get('SUPABASE_ANON_KEY')
    if (!url || !svcKey || !anonKey) return json({ error: 'Server not configured' }, 503)

    const authHeader = req.headers.get('Authorization')
    if (!authHeader) return json({ error: 'Unauthorized' }, 401)

    const caller = createClient(url, anonKey, {
      global: { headers: { Authorization: authHeader } },
    })
    const { data: userData, error: userErr } = await caller.auth.getUser()
    if (userErr || !userData.user) return json({ error: 'Unauthorized' }, 401)

    const sb = createClient(url, svcKey)
    const { data: profile, error: profErr } = await sb
      .from('profiles')
      .select('app_role')
      .eq('id', userData.user.id)
      .single()

    if (profErr || !profile) return json({ error: 'Profile not found' }, 403)
    const allowed = ['admin', 'ceo', 'wholesale_manager', 'store_manager', 'accountant']
    if (!allowed.includes(profile.app_role)) {
      return json({ error: 'Permission denied' }, 403)
    }

    const body = await req.json() as {
      customer_id?: string
      email?: string
      password?: string
      full_name?: string
    }

    if (!body.customer_id) return json({ error: 'customer_id required' }, 400)

    const { data: customer, error: custErr } = await sb
      .from('customers')
      .select('id, name, contact_number, portal_tracking_slug')
      .eq('id', body.customer_id)
      .single()

    if (custErr || !customer) return json({ error: 'Customer not found' }, 404)

    const { data: existing } = await sb
      .from('profiles')
      .select('id, email')
      .eq('customer_id', body.customer_id)
      .eq('app_role', 'customer_portal')
      .maybeSingle()

    if (existing) {
      return json({ error: 'Portal user already exists', email: existing.email }, 409)
    }

    const email =
      body.email?.trim() ||
      `portal+${customer.id.slice(0, 8)}@customers.wholesale.local`
    const password = body.password?.trim() || randomPassword()
    const fullName = body.full_name?.trim() || customer.name

    const { data: created, error: createErr } = await sb.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { full_name: fullName },
    })

    if (createErr || !created.user) {
      return json({ error: createErr?.message ?? 'Failed to create auth user' }, 500)
    }

    const { error: profileUpdErr } = await sb
      .from('profiles')
      .update({
        app_role: 'customer_portal',
        customer_id: customer.id,
        full_name: fullName,
        email,
        status: 'active',
      })
      .eq('id', created.user.id)

    if (profileUpdErr) {
      await sb.auth.admin.deleteUser(created.user.id)
      return json({ error: profileUpdErr.message }, 500)
    }

    let slug = customer.portal_tracking_slug
    if (!slug) {
      slug = customer.id.replace(/-/g, '').slice(0, 12).toLowerCase()
      await sb.from('customers').update({ portal_tracking_slug: slug }).eq('id', customer.id)
    }

    const { data: portalBase } = await sb.rpc('get_portal_base_url')
    const base = String(portalBase ?? Deno.env.get('PORTAL_BASE_URL') ?? 'https://app.wholesale.local').replace(
      /\/$/,
      '',
    )
    const loginUrl = `${base}/portal/login`
    const trackUrl = `${base}/portal/track/${slug}`

    const phone = customer.contact_number?.trim()
    let smsQueued = false

    if (phone) {
      const welcomeMsg =
        `Welcome to Wholesale B2B Portal, ${customer.name}! ` +
        `Login: ${loginUrl} · User: ${email} · Temp password: ${password} ` +
        `Track deliveries: ${trackUrl}`

      const { error: smsErr } = await sb.from('outbound_sms_queue').insert({
        customer_id: customer.id,
        phone_number: phone,
        message_body: welcomeMsg,
        tracking_url: loginUrl,
        status: 'pending',
      })

      if (!smsErr) {
        smsQueued = true
        try {
          await fetch(`${url}/functions/v1/manifest-dispatch-sms`, {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${svcKey}`,
              'Content-Type': 'application/json',
            },
          })
        } catch {
          /* processed on next dispatch */
        }
      }
    }

    return json({
      ok: true,
      user_id: created.user.id,
      email,
      temporary_password: password,
      portal_login_url: loginUrl,
      tracking_url: trackUrl,
      sms_queued: smsQueued,
    })
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : String(e) }, 500)
  }
})
