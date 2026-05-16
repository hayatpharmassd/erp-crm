import { Navigate } from 'react-router-dom'
import { useAuth } from '../../hooks/useAuth'
import { useSettingsStore } from '../../store/useSettingsStore'
import { canAccessModule, parseUserModulesAccess } from '../admin/userModuleAccess'
import { canAccessHifeCrmNav } from './hifeCrmAccess'
import { effectiveAppRole } from '../../core/custody/custodyAccess'
import Spinner from '../../components/ui/Spinner'

export default function HifeCrmGate({ children }: { children: React.ReactNode }) {
  const { profile, role, session, isLoading } = useAuth()
  const modulesEnabled = useSettingsStore((s) => s.modulesEnabled)
  const effectiveRole = effectiveAppRole(profile, role, session)

  if (isLoading) {
    return (
      <div className="flex justify-center py-16">
        <Spinner size="md" />
      </div>
    )
  }

  const userAccess = parseUserModulesAccess(profile?.modules_access ?? null)
  const allowed = canAccessModule({
    module: 'hife_crm',
    orgModules: modulesEnabled,
    userAccess,
    roleAllowed: canAccessHifeCrmNav(effectiveRole),
    isAdmin: effectiveRole === 'admin',
  })

  if (!allowed) {
    return <Navigate to="/" replace />
  }

  return <>{children}</>
}
