import { Navigate, useLocation } from 'react-router-dom'
import { useAuth } from '@/hooks/useAuth'

interface Props {
  children: React.ReactNode
}

/** Routes limited to customer_portal profiles linked to a customer record. */
export default function PortalProtectedRoute({ children }: Props) {
  const { isAuthenticated, isLoading, profile } = useAuth()
  const location = useLocation()

  if (isLoading) {
    return (
      <div className="flex h-screen items-center justify-center bg-[#F7F9FB]">
        <div className="h-8 w-8 animate-spin rounded-full border-4 border-[#31C48D] border-t-transparent" />
      </div>
    )
  }

  if (!isAuthenticated) {
    return <Navigate to="/portal/login" state={{ from: location }} replace />
  }

  if (profile?.app_role !== 'customer_portal') {
    return <Navigate to="/" replace />
  }

  if (profile?.status === 'pending') return <Navigate to="/pending" replace />
  if (profile?.status === 'suspended') return <Navigate to="/suspended" replace />

  return <>{children}</>
}
