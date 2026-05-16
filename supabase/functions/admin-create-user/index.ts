import { serve } from 'https://deno.land/std@0.208.0/http/server.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })

  try {
    const authHeader = req.headers.get('Authorization')
    if (!authHeader) return json({ error: 'Unauthorized' }, 401)

    // Verify caller identity using anon client + caller's token
    const callerClient = createClient(
      Deno.env.get('SUPABASE_URL') ?? '',
      Deno.env.get('SUPABASE_ANON_KEY') ?? '',
      { global: { headers: { Authorization: authHeader } } },
    )
    const { data: { user: caller }, error: callerErr } = await callerClient.auth.getUser()
    if (callerErr || !caller) return json({ error: 'Unauthorized' }, 401)

    if (caller.app_metadata?.app_role !== 'admin') {
      return json({ error: 'Forbidden: admin only' }, 403)
    }

    const body = await req.json()
    const { email, password, full_name, app_role, department, username, modules_access } = body as {
      email?: string
      password?: string
      full_name?: string | null
      app_role?: string
      department?: string | null
      username?: string | null
      modules_access?: Record<string, unknown> | null
    }
    if (!email || !password || !app_role) {
      return json({ error: 'email, password, and app_role are required' }, 400)
    }

    let cleanUsername: string | null = null
    if (username != null && String(username).trim() !== '') {
      const u = String(username).trim()
      if (!/^[a-zA-Z0-9._-]{3,32}$/.test(u)) {
        return json({ error: 'Invalid username: use 3–32 characters (letters, numbers, . _ -)' }, 400)
      }
      cleanUsername = u
    }

    const adminClient = createClient(
      Deno.env.get('SUPABASE_URL') ?? '',
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '',
    )

    const { data: newUser, error: createErr } = await adminClient.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      app_metadata:  { app_role },
      user_metadata: {
        full_name: full_name || '',
        ...(cleanUsername ? { username: cleanUsername } : {}),
      },
    })
    if (createErr || !newUser.user) return json({ error: createErr?.message ?? 'Create failed' }, 400)

    // Trigger handle_new_user already inserted the profile row; UPDATE it with role/dept/status/username
    const profilePatch: Record<string, unknown> = {
      full_name: full_name || '',
      app_role,
      department: department || null,
      status: 'active',
      modules_access: app_role === 'admin' ? null : (modules_access ?? null),
    }
    if (cleanUsername) profilePatch.username = cleanUsername

    const { error: profileErr } = await adminClient
      .from('profiles')
      .update(profilePatch)
      .eq('id', newUser.user.id)

    if (profileErr) {
      await adminClient.auth.admin.deleteUser(newUser.user.id)
      const msg =
        profileErr.code === '23505'
          ? 'That username is already taken.'
          : profileErr.message
      return json({ error: msg }, 400)
    }

    return json({ user_id: newUser.user.id })
  } catch (err) {
    return json({ error: String(err) }, 500)
  }
})
