import { Clock } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { performSignOut } from '../lib/auth/signOut'

export default function PendingPage() {
  return (
    <div className="flex h-screen items-center justify-center bg-background p-4">
      <div className="w-full max-w-sm rounded-xl border border-border bg-card p-8 shadow-sm text-center">
        <div className="flex justify-center mb-4">
          <div className="w-12 h-12 rounded-full bg-amber-50 dark:bg-amber-900/30 flex items-center justify-center">
            <Clock className="w-6 h-6 text-amber-600" />
          </div>
        </div>
        <h1 className="text-lg font-semibold mb-3">Account pending approval</h1>
        <p className="text-sm text-muted-foreground mb-8 leading-relaxed">
          Your account is awaiting admin approval. An administrator will review your request and
          assign your role. You will be notified once approved. You may close this page.
        </p>
        <Button variant="outline" className="w-full" onClick={() => void performSignOut()}>
          Sign out
        </Button>
      </div>
    </div>
  )
}
