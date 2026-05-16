import { useState } from 'react'
import { useSearchParams, Link } from 'react-router-dom'
import { useQuery, useMutation } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Plus, CheckCircle, XCircle, Pencil, Ban } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { cn } from '@/lib/utils'
import { supabase } from '../../lib/supabase'
import { queryClient } from '../../lib/queryClient'
import { queryKeys } from '../../lib/queryKeys'
import Modal from '../../components/ui/Modal'
import Badge from '../../components/ui/Badge'
import Spinner from '../../components/ui/Spinner'
import { Switch } from '../../components/ui/switch'
import { formatDate } from '../../lib/utils'
import { ROLE_HIERARCHY } from '../../types'
import type { Profile, AppRole, ProfileUpdate } from '../../types'
import type { BadgeVariant } from '../../components/ui/Badge'
import ModuleTogglesPanel from '../../modules/admin/ModuleTogglesPanel'
import UserModulesAccessEditor from '../../modules/admin/UserModulesAccessEditor'
import { userAccessSummary, parseUserModulesAccess } from '../../modules/admin/userModuleAccess'
import type { Json } from '../../types/database'

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL as string

function formatRole(role: string): string {
  return role.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())
}

const ASSIGNABLE_ROLES: AppRole[] = ROLE_HIERARCHY.filter((r) => r !== 'admin')

const selectCls = 'w-full rounded-md border border-border bg-background text-foreground px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring'

function useProfiles() {
  return useQuery({
    queryKey: queryKeys.profiles.all(),
    queryFn: async (): Promise<Profile[]> => {
      const { data, error } = await supabase.from('profiles').select('*').order('created_at', { ascending: false })
      if (error) throw error
      return data ?? []
    },
  })
}

function useUpdateProfile() {
  return useMutation({
    mutationFn: async ({ id, ...patch }: ProfileUpdate & { id: string }) => {
      const { error } = await supabase.from('profiles').update(patch).eq('id', id)
      if (error) throw error
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.profiles.all() })
      toast.success('User updated.')
    },
  })
}

// ── Create User Modal ─────────────────────────────────────────────

function CreateUserModal({ onClose }: { onClose: () => void }) {
  const [fullName, setFullName] = useState('')
  const [username, setUsername] = useState('')
  const [email, setEmail]       = useState('')
  const [password, setPassword] = useState('')
  const [showPw, setShowPw]     = useState(false)
  const [role, setRole]         = useState<AppRole>('accounting_assistant')
  const [department, setDept]   = useState('')
  const [modulesAccess, setModulesAccess] = useState<Json | null>(null)
  const [error, setError]       = useState<string | null>(null)
  const [pending, setPending]   = useState(false)
  const [success, setSuccess]   = useState(false)

  async function handleCreate() {
    if (!email.trim() || !password || !role) { setError('Email, password, and role are required.'); return }
    if (password.length < 6) { setError('Password must be at least 6 characters.'); return }
    setError(null); setPending(true)
    try {
      const { data: { session } } = await supabase.auth.getSession()
      const res = await fetch(`${SUPABASE_URL}/functions/v1/admin-create-user`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${session?.access_token}` },
        body: JSON.stringify({
          email: email.trim(),
          password,
          full_name: fullName.trim() || null,
          username: username.trim() || null,
          app_role: role,
          department: department.trim() || null,
          modules_access: modulesAccess,
        }),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error ?? 'Failed to create user')
      setSuccess(true)
      queryClient.invalidateQueries({ queryKey: queryKeys.profiles.all() })
      toast.success('User created.')
      setTimeout(() => onClose(), 1200)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setPending(false)
    }
  }

  return (
    <Modal title="Create New User" onClose={onClose}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={handleCreate} disabled={pending || success}>
            {success ? 'Created!' : pending ? 'Creating…' : 'Create User'}
          </Button>
        </>
      }>
      <div className="space-y-4">
        <div className="space-y-1.5"><Label>Full Name</Label><Input value={fullName} onChange={(e) => setFullName(e.target.value)} placeholder="Jane Smith" /></div>
        <div className="space-y-1.5">
          <Label>Username <span className="text-muted-foreground font-normal">(optional)</span></Label>
          <Input value={username} onChange={(e) => setUsername(e.target.value)} placeholder="3–32 chars: letters, numbers, . _ -" autoComplete="username" />
        </div>
        <div className="space-y-1.5"><Label>Email <span className="text-destructive">*</span></Label><Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="jane@company.com" /></div>
        <div className="space-y-1.5">
          <Label>Password <span className="text-destructive">*</span></Label>
          <div className="relative">
            <Input type={showPw ? 'text' : 'password'} value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Min. 6 characters" className="pr-14" />
            <button type="button" onClick={() => setShowPw((v) => !v)} className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-muted-foreground hover:text-foreground">
              {showPw ? 'Hide' : 'Show'}
            </button>
          </div>
        </div>
        <div className="space-y-1.5"><Label>Role <span className="text-destructive">*</span></Label>
          <select value={role} onChange={(e) => setRole(e.target.value as AppRole)} className={selectCls}>
            {ASSIGNABLE_ROLES.map((r) => <option key={r} value={r}>{r.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())}</option>)}
          </select>
        </div>
        <div className="space-y-1.5"><Label>Department (optional)</Label><Input value={department} onChange={(e) => setDept(e.target.value)} placeholder="e.g. Finance" /></div>
        <div className="border-t border-border pt-3">
          <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-2">Module access</p>
          <UserModulesAccessEditor value={modulesAccess} onChange={setModulesAccess} disabled={role === 'admin'} />
          {role === 'admin' && (
            <p className="text-xs text-muted-foreground mt-2">Admins always have access to all organization modules.</p>
          )}
        </div>
        {error   && <p className="text-sm text-destructive">{error}</p>}
        {success && <p className="text-sm text-emerald-600">User created successfully!</p>}
      </div>
    </Modal>
  )
}

// ── Approve Modal ─────────────────────────────────────────────────

function ApproveModal({ user, onClose }: { user: Profile; onClose: () => void }) {
  const mutation = useUpdateProfile()
  const [role, setRole]       = useState<AppRole>(ASSIGNABLE_ROLES[0])
  const [department, setDept] = useState(user.department ?? '')
  const [modulesAccess, setModulesAccess] = useState<Json | null>(user.modules_access ?? null)
  const [error, setError]     = useState<string | null>(null)

  async function handleApprove() {
    setError(null)
    try {
      await mutation.mutateAsync({ id: user.id, status: 'active', app_role: role, department: department.trim() || null, modules_access: role === 'admin' ? null : modulesAccess })
      onClose()
    } catch (e) { setError(e instanceof Error ? e.message : 'Failed to approve') }
  }

  return (
    <Modal title="Approve User" onClose={onClose} wide
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button className="bg-emerald-600 hover:bg-emerald-700" onClick={handleApprove} disabled={mutation.isPending}>{mutation.isPending ? 'Approving…' : 'Approve & Activate'}</Button></>}>
      <div className="space-y-4">
        <div className="rounded-lg bg-muted/50 p-3 text-sm">
          <p className="font-medium">{user.full_name || '(no name)'}</p>
          <p className="text-muted-foreground">{user.email}</p>
          <p className="text-xs text-muted-foreground mt-1">Registered {formatDate(user.created_at)}</p>
        </div>
        <div className="space-y-1.5"><Label>Assign role</Label>
          <select value={role} onChange={(e) => setRole(e.target.value as AppRole)} className={selectCls}>
            {ASSIGNABLE_ROLES.map((r) => <option key={r} value={r}>{formatRole(r)}</option>)}
          </select>
        </div>
        <div className="space-y-1.5"><Label>Department (optional)</Label><Input value={department} onChange={(e) => setDept(e.target.value)} placeholder="e.g. Finance" /></div>
        <div className="border-t border-border pt-3">
          <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-2">Module access</p>
          <UserModulesAccessEditor value={modulesAccess} onChange={setModulesAccess} disabled={role === 'admin'} />
        </div>
        <div className="rounded-lg border border-amber-200 bg-amber-50 dark:border-amber-800 dark:bg-amber-950/40 px-3 py-2.5 text-xs text-amber-800 dark:text-amber-300">
          The user will need to sign out and sign back in for role and module changes to take effect.
        </div>
        {error && <p className="text-sm text-destructive">{error}</p>}
      </div>
    </Modal>
  )
}

// ── Suspend / Reject Modal ────────────────────────────────────────

function SuspendModal({ user, mode, onClose }: { user: Profile; mode: 'suspend' | 'reject'; onClose: () => void }) {
  const mutation = useUpdateProfile()
  const [reason, setReason] = useState('')
  const [error, setError]   = useState<string | null>(null)
  const title   = mode === 'suspend' ? 'Suspend User' : 'Reject Registration'
  const btnText = mode === 'suspend' ? 'Suspend' : 'Reject'

  async function handleConfirm() {
    setError(null)
    if (!reason.trim()) { setError('A reason is required'); return }
    try {
      await mutation.mutateAsync({ id: user.id, status: 'suspended', status_note: reason.trim() })
      onClose()
    } catch (e) { setError(e instanceof Error ? e.message : 'Failed') }
  }

  return (
    <Modal title={title} onClose={onClose}
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button variant="destructive" onClick={handleConfirm} disabled={mutation.isPending}>{mutation.isPending ? `${btnText}ing…` : btnText}</Button></>}>
      <div className="space-y-4">
        <div className="rounded-lg bg-muted/50 p-3 text-sm">
          <p className="font-medium">{user.full_name || '(no name)'}</p>
          <p className="text-muted-foreground">{user.email}</p>
        </div>
        <div className="space-y-1.5">
          <Label>Reason <span className="text-destructive">*</span></Label>
          <Textarea rows={3} value={reason} onChange={(e) => setReason(e.target.value)}
            placeholder={mode === 'suspend' ? 'Reason for suspension…' : 'Reason for rejection…'} />
        </div>
        {error && <p className="text-sm text-destructive">{error}</p>}
      </div>
    </Modal>
  )
}

// ── Edit Role Modal ───────────────────────────────────────────────

function EditRoleModal({ user, onClose }: { user: Profile; onClose: () => void }) {
  const mutation = useUpdateProfile()
  const managersQ = useQuery({
    queryKey: ['profiles_field_manager_dropdown'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('profiles')
        .select('id, full_name')
        .eq('status', 'active')
        .in('app_role', ['wholesale_manager', 'operations_manager'])
        .order('full_name')
      if (error) throw error
      return data ?? []
    },
  })
  const [role, setRole] = useState<AppRole>(user.app_role)
  const [dept, setDept] = useState(user.department ?? '')
  const [fieldManagerId, setFieldManagerId] = useState(() => user.field_manager_profile_id ?? '')
  const [excludeFromFuelPayout, setExcludeFromFuelPayout] = useState(() => !!user.exclude_from_fuel_payout)
  const [fuelIncludedInSalary, setFuelIncludedInSalary] = useState(() => !!user.fuel_included_in_salary)
  const [vehicleType, setVehicleType] = useState(() => user.vehicle_type ?? 'none')
  const [modulesAccess, setModulesAccess] = useState<Json | null>(user.modules_access ?? null)
  const [error, setError] = useState<string | null>(null)

  async function handleSave() {
    setError(null)
    try {
      await mutation.mutateAsync({
        id: user.id,
        app_role: role,
        department: dept.trim() || null,
        modules_access: role === 'admin' ? null : modulesAccess,
        field_manager_profile_id:
          role === 'sales_representative' || role === 'marketing_representative'
            ? fieldManagerId || null
            : null,
        exclude_from_fuel_payout:
          role === 'sales_representative' || role === 'marketing_representative' ? excludeFromFuelPayout : false,
        fuel_included_in_salary:
          role === 'sales_representative' || role === 'marketing_representative' ? fuelIncludedInSalary : false,
        vehicle_type:
          role === 'sales_representative' || role === 'marketing_representative' ? vehicleType : 'none',
      })
      onClose()
    } catch (e) { setError(e instanceof Error ? e.message : 'Failed to save') }
  }

  return (
    <Modal title="Edit user" onClose={onClose} wide
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button onClick={handleSave} disabled={mutation.isPending}>{mutation.isPending ? 'Saving…' : 'Save changes'}</Button></>}>
      <div className="space-y-4">
        <div className="rounded-lg bg-muted/50 p-3 text-sm">
          <p className="font-medium">{user.full_name || '(no name)'}</p>
          <p className="text-muted-foreground">{user.email}</p>
        </div>
        <div className="space-y-1.5"><Label>Role</Label>
          <select
            value={role}
            onChange={(e) => {
              const next = e.target.value as AppRole
              setRole(next)
              if (next !== 'sales_representative' && next !== 'marketing_representative') {
                setFieldManagerId('')
              }
            }}
            className={selectCls}
          >
            {ROLE_HIERARCHY.map((r) => <option key={r} value={r}>{formatRole(r)}</option>)}
          </select>
        </div>
        {(role === 'sales_representative' || role === 'marketing_representative') ? (
          <div className="space-y-1.5">
            <Label>Field manager</Label>
            <select
              value={fieldManagerId}
              onChange={(e) => setFieldManagerId(e.target.value)}
              className={selectCls}
              disabled={managersQ.isLoading}
            >
              <option value="">— Not set —</option>
              {(managersQ.data ?? []).map((m) => (
                <option key={m.id} value={m.id}>{m.full_name || m.id.slice(0, 8)}</option>
              ))}
            </select>
            <p className="text-[11px] text-muted-foreground">
              Wholesale / Ops managers use this roster for joint visits, integrity views, and facility transfers.
            </p>
            <div className="flex items-center justify-between gap-3 rounded-lg border border-border bg-muted/20 px-3 py-2">
              <div>
                <p className="text-sm font-medium">Exclude from weekly fuel payout</p>
                <p className="text-[11px] text-muted-foreground">
                  For fixed high monthly package reps (e.g. USD 500/mo) — blocks performance-linked weekly advance.
                </p>
              </div>
              <Switch checked={excludeFromFuelPayout} onCheckedChange={setExcludeFromFuelPayout} />
            </div>
            <div className="flex items-center justify-between gap-3 rounded-lg border border-border bg-muted/20 px-3 py-2">
              <div>
                <p className="text-sm font-medium">Fuel included in salary</p>
                <p className="text-[11px] text-muted-foreground">
                  Rome: hides all performance fuel and voucher UIs for fixed all-in packages (e.g. USD 500/mo).
                </p>
              </div>
              <Switch checked={fuelIncludedInSalary} onCheckedChange={setFuelIncludedInSalary} />
            </div>
            <div className="space-y-1.5">
              <Label>Field vehicle type</Label>
              <select
                value={vehicleType}
                onChange={(e) => setVehicleType(e.target.value as 'car' | 'motorbike' | 'none')}
                className={selectCls}
              >
                <option value="none">None (no weekly fuel)</option>
                <option value="car">Car (USD 50 / week)</option>
                <option value="motorbike">Motorbike (USD 15 / week)</option>
              </select>
            </div>
          </div>
        ) : null}
        <div className="space-y-1.5"><Label>Department</Label><Input value={dept} onChange={(e) => setDept(e.target.value)} placeholder="e.g. Finance" /></div>
        <div className="border-t border-border pt-3">
          <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-2">Module access</p>
          <UserModulesAccessEditor value={modulesAccess} onChange={setModulesAccess} disabled={role === 'admin'} />
          {role === 'admin' && (
            <p className="text-xs text-muted-foreground mt-2">Admins always have access to all organization modules.</p>
          )}
        </div>
        <div className="rounded-lg border border-amber-200 bg-amber-50 dark:border-amber-800 dark:bg-amber-950/40 px-3 py-2.5 text-xs text-amber-800 dark:text-amber-300">
          The user must sign out and back in for navigation changes to apply.
        </div>
        {error && <p className="text-sm text-destructive">{error}</p>}
      </div>
    </Modal>
  )
}

// ── Tabs ──────────────────────────────────────────────────────────

function roleBadge(role: AppRole): BadgeVariant {
  if (role === 'admin') return 'purple'
  if (role === 'accountant' || role === 'auditor') return 'blue'
  if (role === 'accounting_assistant') return 'green'
  return 'gray'
}

function PendingTab({ users }: { users: Profile[] }) {
  const [approveTarget, setApproveTarget] = useState<Profile | null>(null)
  const [rejectTarget, setRejectTarget]   = useState<Profile | null>(null)

  if (users.length === 0) return <p className="px-4 py-8 text-sm text-muted-foreground">No pending registrations.</p>

  return (
    <>
      <div className="sm:hidden divide-y divide-border">
        {users.map((u) => (
          <div key={u.id} className="px-4 py-3">
            <p className="font-medium text-sm">{u.full_name || '—'}</p>
            <p className="text-xs text-muted-foreground mb-2">{u.email} · {formatDate(u.created_at)}</p>
            <div className="flex gap-2">
              <Button size="sm" className="h-7 text-xs bg-emerald-600 hover:bg-emerald-700" onClick={() => setApproveTarget(u)}>Approve</Button>
              <Button size="sm" variant="destructive" className="h-7 text-xs" onClick={() => setRejectTarget(u)}>Reject</Button>
            </div>
          </div>
        ))}
      </div>
      <div className="hidden sm:block overflow-x-auto">
        <Table>
          <TableHeader><TableRow><TableHead>Name</TableHead><TableHead>Email</TableHead><TableHead>Registered</TableHead><TableHead /></TableRow></TableHeader>
          <TableBody>
            {users.map((u) => (
              <TableRow key={u.id}>
                <TableCell className="font-medium">{u.full_name || '—'}</TableCell>
                <TableCell className="text-muted-foreground">{u.email}</TableCell>
                <TableCell className="text-muted-foreground">{formatDate(u.created_at)}</TableCell>
                <TableCell>
                  <div className="flex gap-2 justify-end">
                    <Button size="sm" className="h-7 text-xs bg-emerald-600 hover:bg-emerald-700" onClick={() => setApproveTarget(u)}><CheckCircle className="w-3.5 h-3.5 mr-1" />Approve</Button>
                    <Button size="sm" variant="destructive" className="h-7 text-xs" onClick={() => setRejectTarget(u)}><XCircle className="w-3.5 h-3.5 mr-1" />Reject</Button>
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      {approveTarget && <ApproveModal user={approveTarget} onClose={() => setApproveTarget(null)} />}
      {rejectTarget  && <SuspendModal user={rejectTarget} mode="reject" onClose={() => setRejectTarget(null)} />}
    </>
  )
}

function ActiveTab({ users }: { users: Profile[] }) {
  const [editTarget, setEditTarget]       = useState<Profile | null>(null)
  const [suspendTarget, setSuspendTarget] = useState<Profile | null>(null)

  if (users.length === 0) return <p className="px-4 py-8 text-sm text-muted-foreground">No active users.</p>

  return (
    <>
      <div className="sm:hidden divide-y divide-border">
        {users.map((u) => (
          <div key={u.id} className="px-4 py-3">
            <div className="flex items-center justify-between mb-1">
              <p className="font-medium text-sm">{u.full_name || '—'}</p>
              <Badge label={formatRole(u.app_role)} variant={roleBadge(u.app_role)} />
            </div>
            <p className="text-xs text-muted-foreground mb-1">{u.email}{u.department ? ` · ${u.department}` : ''}</p>
            <p className="text-xs text-muted-foreground mb-2">Modules: {userAccessSummary(parseUserModulesAccess(u.modules_access), u.app_role === 'admin')}</p>
            <div className="flex gap-2">
              <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => setEditTarget(u)}><Pencil className="w-3 h-3 mr-1" />Edit</Button>
              <Button size="sm" variant="outline" className="h-7 text-xs text-destructive hover:text-destructive" onClick={() => setSuspendTarget(u)}><Ban className="w-3 h-3 mr-1" />Suspend</Button>
            </div>
          </div>
        ))}
      </div>
      <div className="hidden sm:block overflow-x-auto">
        <Table>
          <TableHeader><TableRow><TableHead>Name</TableHead><TableHead>Email</TableHead><TableHead>Role</TableHead><TableHead>Modules</TableHead><TableHead>Department</TableHead><TableHead>Joined</TableHead><TableHead /></TableRow></TableHeader>
          <TableBody>
            {users.map((u) => (
              <TableRow key={u.id}>
                <TableCell className="font-medium">{u.full_name || '—'}</TableCell>
                <TableCell className="text-muted-foreground">{u.email}</TableCell>
                <TableCell><Badge label={formatRole(u.app_role)} variant={roleBadge(u.app_role)} /></TableCell>
                <TableCell className="text-xs text-muted-foreground">
                  {userAccessSummary(parseUserModulesAccess(u.modules_access), u.app_role === 'admin')}
                </TableCell>
                <TableCell className="text-muted-foreground">{u.department || '—'}</TableCell>
                <TableCell className="text-muted-foreground">{formatDate(u.created_at)}</TableCell>
                <TableCell>
                  <div className="flex gap-2 justify-end">
                    <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => setEditTarget(u)}><Pencil className="w-3 h-3 mr-1" />Edit</Button>
                    <Button size="sm" variant="outline" className="h-7 text-xs text-destructive hover:text-destructive" onClick={() => setSuspendTarget(u)}><Ban className="w-3 h-3 mr-1" />Suspend</Button>
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      {editTarget    && <EditRoleModal key={editTarget.id} user={editTarget} onClose={() => setEditTarget(null)} />}
      {suspendTarget && <SuspendModal user={suspendTarget} mode="suspend" onClose={() => setSuspendTarget(null)} />}
    </>
  )
}

function SuspendedTab({ users }: { users: Profile[] }) {
  const mutation = useUpdateProfile()

  if (users.length === 0) return <p className="px-4 py-8 text-sm text-muted-foreground">No suspended users.</p>

  async function reinstate(u: Profile) { await mutation.mutateAsync({ id: u.id, status: 'active' }) }

  return (
    <>
      <div className="sm:hidden divide-y divide-border">
        {users.map((u) => (
          <div key={u.id} className="px-4 py-3">
            <p className="font-medium text-sm">{u.full_name || '—'}</p>
            <p className="text-xs text-muted-foreground">{u.email} · <span className="capitalize">{u.app_role.replace(/_/g, ' ')}</span></p>
            {u.status_note && <p className="text-xs text-destructive mt-0.5 truncate">{u.status_note}</p>}
            <Button size="sm" className="mt-2 h-7 text-xs bg-emerald-600 hover:bg-emerald-700" onClick={() => reinstate(u)} disabled={mutation.isPending}>Reinstate</Button>
          </div>
        ))}
      </div>
      <div className="hidden sm:block overflow-x-auto">
        <Table>
          <TableHeader><TableRow><TableHead>Name</TableHead><TableHead>Email</TableHead><TableHead>Role</TableHead><TableHead>Suspended</TableHead><TableHead>Reason</TableHead><TableHead /></TableRow></TableHeader>
          <TableBody>
            {users.map((u) => (
              <TableRow key={u.id}>
                <TableCell className="font-medium">{u.full_name || '—'}</TableCell>
                <TableCell className="text-muted-foreground">{u.email}</TableCell>
                <TableCell className="text-muted-foreground capitalize">{u.app_role.replace(/_/g, ' ')}</TableCell>
                <TableCell className="text-muted-foreground">{formatDate(u.updated_at)}</TableCell>
                <TableCell className="text-muted-foreground max-w-[200px] truncate">{u.status_note || '—'}</TableCell>
                <TableCell>
                  <Button size="sm" className="h-7 text-xs bg-emerald-600 hover:bg-emerald-700" onClick={() => reinstate(u)} disabled={mutation.isPending}>Reinstate</Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </>
  )
}

// ── Page ──────────────────────────────────────────────────────────

type UserTabKey = 'pending' | 'active' | 'suspended'
type PageView = 'users' | 'modules'

export default function UsersPage() {
  const [searchParams, setSearchParams] = useSearchParams()
  const pageView: PageView = searchParams.get('view') === 'modules' ? 'modules' : 'users'
  const [tab, setTab]               = useState<UserTabKey>('pending')
  const [showCreate, setShowCreate] = useState(false)
  const { data: profiles = [], isLoading, error } = useProfiles()

  const pending   = profiles.filter((p) => p.status === 'pending')
  const active    = profiles.filter((p) => p.status === 'active')
  const suspended = profiles.filter((p) => p.status === 'suspended')
  const counts: Record<UserTabKey, number> = { pending: pending.length, active: active.length, suspended: suspended.length }

  function setPageView(view: PageView) {
    if (view === 'modules') setSearchParams({ view: 'modules' })
    else setSearchParams({})
  }

  const tabVariant: Record<UserTabKey, string> = {
    pending:   'bg-amber-50 text-amber-700 dark:bg-amber-950 dark:text-amber-400',
    active:    'bg-emerald-50 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-400',
    suspended: 'bg-red-50 text-destructive dark:bg-red-950',
  }

  return (
    <div>
      <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Administration</h1>
          <p className="text-sm text-muted-foreground">
            Manage users, roles, and which modules your team will use
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <Link to="/settings" className="text-primary hover:underline">Full settings</Link>
          <span className="text-muted-foreground">·</span>
          <Link to="/admin/audit-log" className="text-primary hover:underline">Audit log</Link>
        </div>
      </div>

      <div className="mb-6 flex border-b border-border">
        {([
          { id: 'users' as const, label: 'Users' },
          { id: 'modules' as const, label: 'Modules & company' },
        ]).map(({ id, label }) => (
          <button
            key={id}
            type="button"
            onClick={() => setPageView(id)}
            className={cn(
              'pb-2 px-1 mr-6 text-sm font-medium border-b-2 -mb-px transition-colors',
              pageView === id ? 'border-primary text-primary' : 'border-transparent text-muted-foreground hover:text-foreground',
            )}
          >
            {label}
            {id === 'users' && pending.length > 0 && (
              <span className="ml-1.5 rounded-full bg-amber-100 dark:bg-amber-900/40 px-1.5 py-0.5 text-[10px] text-amber-800 dark:text-amber-300">
                {pending.length} pending
              </span>
            )}
          </button>
        ))}
      </div>

      {pageView === 'modules' && (
        <div className="max-w-2xl">
          <ModuleTogglesPanel />
        </div>
      )}

      {pageView === 'users' && (
        <>
      <div className="mb-4 flex justify-end">
        <Button size="sm" onClick={() => setShowCreate(true)}>
          <Plus className="w-4 h-4 mr-1.5" />Create user
        </Button>
      </div>

      {error && (
        <div className="mb-4 rounded-lg bg-destructive/10 border border-destructive/20 px-4 py-3 text-sm text-destructive">
          Failed to load users. Make sure you are signed in as admin.
        </div>
      )}

      <div className="flex gap-2 mb-4">
        {(['pending', 'active', 'suspended'] as UserTabKey[]).map((t) => (
          <button key={t} type="button" onClick={() => setTab(t)}
            className={cn('px-3 py-1.5 rounded-full text-xs font-medium transition-colors flex items-center gap-1.5',
              tab === t ? tabVariant[t] : 'bg-muted text-muted-foreground hover:bg-muted/80')}>
            <span className="capitalize">{t}</span>
            <span className="inline-flex items-center justify-center rounded-full w-4 h-4 text-[10px] font-bold bg-current/20">
              {counts[t]}
            </span>
          </button>
        ))}
      </div>

      <div className="rounded-xl border border-border bg-card overflow-hidden">
        {isLoading ? (
          <div className="flex justify-center py-10"><Spinner size="md" /></div>
        ) : (
          <>
            {tab === 'pending'   && <PendingTab   users={pending}   />}
            {tab === 'active'    && <ActiveTab    users={active}    />}
            {tab === 'suspended' && <SuspendedTab users={suspended} />}
          </>
        )}
      </div>
      {showCreate && <CreateUserModal onClose={() => setShowCreate(false)} />}
        </>
      )}
    </div>
  )
}
