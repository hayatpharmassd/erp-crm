import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { KeyRound, Smartphone } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { wholesaleDb } from '@/lib/wholesaleDb'
import { supabase } from '@/lib/supabase'

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL as string
import { queryKeys } from '@/lib/queryKeys'

interface Props {
  customerId: string
  customerName: string
  contactNumber?: string | null
}

export default function ProvisionPortalAccessButton({ customerId, customerName, contactNumber }: Props) {
  const qc = useQueryClient()
  const [open, setOpen] = useState(false)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [result, setResult] = useState<{
    email: string
    temporary_password: string
    portal_login_url: string
    sms_queued: boolean
  } | null>(null)

  const { data: portalAccess, isLoading } = useQuery({
    queryKey: queryKeys.customers.portalAccess(customerId),
    queryFn: async () => {
      const { data, error } = await wholesaleDb.rpc('get_customer_portal_access', {
        p_customer_id: customerId,
      })
      if (error) throw error
      return data as { has_portal: boolean; email?: string; status?: string }
    },
  })

  const provision = useMutation({
    mutationFn: async () => {
      const { data: { session } } = await supabase.auth.getSession()
      const res = await fetch(`${SUPABASE_URL}/functions/v1/provision-portal-access`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session?.access_token}`,
        },
        body: JSON.stringify({
          customer_id: customerId,
          email: email.trim() || undefined,
          password: password.trim() || undefined,
          full_name: customerName,
        }),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error ?? 'Provisioning failed')
      return json as {
        email: string
        temporary_password: string
        portal_login_url: string
        sms_queued: boolean
      }
    },
    onSuccess: (r) => {
      setResult(r)
      toast.success(r.sms_queued ? 'Portal access created — welcome SMS queued' : 'Portal access created')
      void qc.invalidateQueries({ queryKey: queryKeys.customers.portalAccess(customerId) })
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : 'Failed'),
  })

  if (isLoading) return null

  if (portalAccess?.has_portal) {
    return (
      <div className="rounded-lg border border-emerald-200 bg-emerald-50 dark:bg-emerald-950/30 dark:border-emerald-800 px-3 py-2 text-sm">
        <p className="font-medium text-emerald-800 dark:text-emerald-200 flex items-center gap-1">
          <KeyRound className="w-4 h-4" />
          B2B portal active
        </p>
        <p className="text-xs text-emerald-700 dark:text-emerald-300 mt-0.5">{portalAccess.email}</p>
      </div>
    )
  }

  return (
    <>
      <Button size="sm" variant="outline" onClick={() => setOpen(true)}>
        <Smartphone className="w-4 h-4 mr-1" />
        Provision portal access
      </Button>

      {open ? (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/40" onClick={() => !provision.isPending && setOpen(false)} />
          <div className="relative bg-white dark:bg-gray-900 rounded-xl shadow-xl max-w-md w-full p-5 space-y-4">
            <h3 className="font-semibold">Provision B2B portal — {customerName}</h3>
            <p className="text-xs text-muted-foreground">
              Creates a Supabase login with role <code>customer_portal</code> and queues a welcome SMS
              {contactNumber ? ` to ${contactNumber}` : ' (add contact number on customer to send SMS)'}.
            </p>

            {result ? (
              <div className="rounded-lg bg-[#F7F9FB] dark:bg-gray-800 p-3 text-sm space-y-1">
                <p>
                  <span className="text-muted-foreground">Email:</span> {result.email}
                </p>
                <p>
                  <span className="text-muted-foreground">Temp password:</span>{' '}
                  <code className="font-mono">{result.temporary_password}</code>
                </p>
                <p className="text-xs break-all">
                  <span className="text-muted-foreground">Login:</span> {result.portal_login_url}
                </p>
                <Button className="w-full mt-2" onClick={() => setOpen(false)}>
                  Done
                </Button>
              </div>
            ) : (
              <>
                <div>
                  <Label>Portal email (optional)</Label>
                  <Input
                    className="mt-1"
                    type="email"
                    placeholder="customer@pharmacy.ss"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                  />
                </div>
                <div>
                  <Label>Temporary password (optional — auto-generated)</Label>
                  <Input
                    className="mt-1"
                    type="text"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Auto-generate if blank"
                  />
                </div>
                <div className="flex gap-2 justify-end">
                  <Button variant="outline" onClick={() => setOpen(false)} disabled={provision.isPending}>
                    Cancel
                  </Button>
                  <Button onClick={() => provision.mutate()} disabled={provision.isPending}>
                    {provision.isPending ? 'Creating…' : 'Create & send welcome SMS'}
                  </Button>
                </div>
              </>
            )}
          </div>
        </div>
      ) : null}
    </>
  )
}
