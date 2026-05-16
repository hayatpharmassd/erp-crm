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

/** Drain outbound_sms_queue; rebuild tracking URLs from get_portal_base_url when missing. */
serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })

  try {
    const url = Deno.env.get('SUPABASE_URL')
    const svcKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
    if (!url || !svcKey) return json({ error: 'Server not configured' }, 503)

    const sb = createClient(url, svcKey)
    const twilioSid = Deno.env.get('TWILIO_ACCOUNT_SID')
    const twilioToken = Deno.env.get('TWILIO_AUTH_TOKEN')
    const twilioFrom = Deno.env.get('TWILIO_FROM_NUMBER')

    const { data: baseRow, error: baseErr } = await sb.rpc('get_portal_base_url')
    if (baseErr) return json({ error: baseErr.message }, 500)
    const portalBase = String(baseRow ?? Deno.env.get('PORTAL_BASE_URL') ?? 'https://app.wholesale.local').replace(
      /\/$/,
      '',
    )

    const { data: pending, error } = await sb
      .from('outbound_sms_queue')
      .select('id, phone_number, message_body, tracking_url, customer_id, manifest_id')
      .eq('status', 'pending')
      .order('created_at', { ascending: true })
      .limit(50)

    if (error) return json({ error: error.message }, 500)
    if (!pending?.length) {
      return json({ processed: 0, mode: twilioSid ? 'twilio' : 'log', portal_base_url: portalBase })
    }

    let sent = 0
    let failed = 0

    for (const row of pending) {
      try {
        let body = row.message_body
        if (row.tracking_url && !body.includes(row.tracking_url)) {
          const fixedUrl = row.tracking_url.startsWith('http')
            ? row.tracking_url
            : `${portalBase}${row.tracking_url.startsWith('/') ? '' : '/'}${row.tracking_url}`
          if (!body.includes(portalBase)) {
            body = body.replace(/https?:\/\/[^\s]+/, fixedUrl)
          }
        }

        if (twilioSid && twilioToken && twilioFrom) {
          const auth = btoa(`${twilioSid}:${twilioToken}`)
          const res = await fetch(
            `https://api.twilio.com/2010-04-01/Accounts/${twilioSid}/Messages.json`,
            {
              method: 'POST',
              headers: {
                Authorization: `Basic ${auth}`,
                'Content-Type': 'application/x-www-form-urlencoded',
              },
              body: new URLSearchParams({
                To: row.phone_number,
                From: twilioFrom,
                Body: body,
              }),
            },
          )
          const resBody = await res.text()
          if (!res.ok) throw new Error(resBody)
          await sb
            .from('outbound_sms_queue')
            .update({
              status: 'sent',
              sent_at: new Date().toISOString(),
              message_body: body,
              provider_response: resBody.slice(0, 500),
            })
            .eq('id', row.id)
        } else {
          console.log('[SMS stub]', row.phone_number, body)
          await sb
            .from('outbound_sms_queue')
            .update({
              status: 'sent',
              sent_at: new Date().toISOString(),
              message_body: body,
              provider_response: `stub (${portalBase}); set TWILIO_* to send live`,
            })
            .eq('id', row.id)
        }
        sent++
      } catch (e) {
        failed++
        await sb
          .from('outbound_sms_queue')
          .update({
            status: 'failed',
            provider_response: e instanceof Error ? e.message : String(e),
          })
          .eq('id', row.id)
      }
    }

    return json({
      processed: pending.length,
      sent,
      failed,
      mode: twilioSid ? 'twilio' : 'log',
      portal_base_url: portalBase,
    })
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : String(e) }, 500)
  }
})
