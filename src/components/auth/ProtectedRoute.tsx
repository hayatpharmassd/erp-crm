import { Navigate, useLocation } from 'react-router-dom'
import { useAuth } from '../../hooks/useAuth'

interface Props {
  children: React.ReactNode
}

export default function ProtectedRoute({ children }: Props) {
  const { isAuthenticated, isLoading, profile } = useAuth()
  const location = useLocation()

  if (isLoading) {
    return (
      <div className="flex h-screen items-center justify-center bg-gray-50">
        <div className="h-8 w-8 animate-spin rounded-full border-4 border-blue-600 border-t-transparent" />
      </div>
    )
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" state={{ from: location }} replace />
  }

  // Belt-and-suspenders: App.tsx handles this via signOut+replace,
  // but guard here in case a profile reload changes status mid-session.
  if (profile?.status === 'pending') {
    return <Navigate to="/pending" replace />
  }
  if (profile?.status === 'suspended') {
    return <Navigate to="/suspended" replace />
  }

  return <>{children}</>
}
