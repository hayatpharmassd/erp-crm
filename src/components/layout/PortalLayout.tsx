import { Link, Outlet, useNavigate } from 'react-router-dom'
import { LogOut, Package } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useAuth } from '@/hooks/useAuth'

export default function PortalLayout() {
  const { profile, signOut } = useAuth()
  const navigate = useNavigate()

  return (
    <div className="min-h-screen bg-gradient-to-b from-[#0f172a] via-[#1e293b] to-[#F7F9FB] text-[#1F2937]">
      <header className="border-b border-white/10 bg-[#0f172a]/90 backdrop-blur text-white">
        <div className="max-w-5xl mx-auto px-4 h-14 flex items-center justify-between">
          <Link to="/portal" className="flex items-center gap-2 font-semibold">
            <Package className="w-5 h-5 text-[#31C48D]" />
            B2B Customer Portal
          </Link>
          <nav className="flex items-center gap-3 text-sm">
            <Link to="/portal/order" className="text-white/80 hover:text-white">
              Direct order
            </Link>
            <span className="text-white/50 hidden sm:inline">{profile?.full_name}</span>
            <Button
              size="sm"
              variant="ghost"
              className="text-white hover:bg-white/10"
              onClick={async () => {
                await signOut()
                navigate('/portal/login')
              }}
            >
              <LogOut className="w-4 h-4" />
            </Button>
          </nav>
        </div>
      </header>
      <main className="max-w-5xl mx-auto px-4 py-6">
        <Outlet />
      </main>
    </div>
  )
}
