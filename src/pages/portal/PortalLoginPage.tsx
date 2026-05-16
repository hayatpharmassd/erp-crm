import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { Link, useNavigate, useLocation } from 'react-router-dom'
import { Package } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useAuth } from '@/hooks/useAuth'

export default function PortalLoginPage() {
  const { signIn, isAuthenticated, profile } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const [identifier, setIdentifier] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  const from = (location.state as { from?: Location })?.from?.pathname ?? '/portal'

  useEffect(() => {
    if (!isAuthenticated) return
    if (profile?.app_role === 'customer_portal') {
      navigate(from, { replace: true })
    }
  }, [isAuthenticated, profile?.app_role, from, navigate])

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setError(null)
    setSubmitting(true)
    const { error: err } = await signIn(identifier, password)
    if (err) {
      setError(err.message)
      setSubmitting(false)
      return
    }
    navigate(from, { replace: true })
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-[#0f172a] to-[#1e293b] p-4">
      <div className="w-full max-w-md rounded-2xl border border-white/10 bg-white p-8 shadow-xl">
        <div className="flex items-center gap-2 mb-2 text-[#31C48D]">
          <Package className="w-6 h-6" />
          <span className="text-xs font-bold uppercase tracking-widest">B2B Portal</span>
        </div>
        <h1 className="text-xl font-semibold text-[#1F2937]">Customer sign in</h1>
        <p className="text-sm text-[#6B7280] mb-6 mt-1">
          View loyalty, Med-Points, balances, and submit requisitions to your cashier.
        </p>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <Label>Username or email</Label>
            <Input className="mt-1" value={identifier} onChange={(e) => setIdentifier(e.target.value)} required />
          </div>
          <div>
            <Label>Password</Label>
            <Input type="password" className="mt-1" value={password} onChange={(e) => setPassword(e.target.value)} required />
          </div>
          {error ? <p className="text-sm text-red-600">{error}</p> : null}
          <Button type="submit" className="w-full" disabled={submitting}>
            {submitting ? 'Signing in…' : 'Enter portal'}
          </Button>
        </form>
        <p className="text-xs text-center text-[#6B7280] mt-6">
          Staff user? <Link to="/login" className="text-[#31C48D] hover:underline">ERP login</Link>
        </p>
      </div>
    </div>
  )
}
