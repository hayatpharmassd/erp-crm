import { useState } from 'react'
import { useLocation } from 'react-router-dom'
import { MessageSquarePlus } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import { Textarea } from '@/components/ui/textarea'
import { useAuth } from '@/hooks/useAuth'
import { supabase } from '@/lib/supabase'
import { getErrorMessage, cn } from '@/lib/utils'

interface Props {
  expanded?: boolean
  className?: string
}

export default function PmFeedbackButton({ expanded = true, className }: Props) {
  const { user, profile } = useAuth()
  const location = useLocation()
  const [open, setOpen] = useState(false)
  const [note, setNote] = useState('')
  const [saving, setSaving] = useState(false)

  async function submit() {
    const trimmed = note.trim()
    if (trimmed.length < 3) {
      toast.error('Please enter at least a few words of feedback.')
      return
    }
    if (!user?.id) {
      toast.error('Sign in to submit feedback.')
      return
    }

    setSaving(true)
    try {
      const { error } = await supabase.from('system_improvements').insert({
        profile_id: user.id,
        note: trimmed,
        page_path: location.pathname,
        app_role: profile?.app_role ?? null,
      })
      if (error) throw error
      toast.success('Feedback saved — thank you.')
      setNote('')
      setOpen(false)
    } catch (e) {
      toast.error(getErrorMessage(e))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <button
          type="button"
          className={cn(
            'flex w-full items-center rounded-md px-2 py-1.5 text-xs font-medium transition-colors gap-2',
            'text-neutral-600 hover:text-neutral-900 hover:bg-neutral-100',
            !expanded && 'justify-center',
            className,
          )}
          title="Send feedback"
        >
          <MessageSquarePlus className="w-3.5 h-3.5 shrink-0" aria-hidden />
          {expanded ? <span>Feedback</span> : null}
        </button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Share feedback</DialogTitle>
          <DialogDescription>
            Notes are saved for the product team. Include what you were trying to do and what would help.
          </DialogDescription>
        </DialogHeader>
        <Textarea
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="e.g. Doctor CRM — add bulk import from spreadsheet…"
          rows={5}
          className="resize-y min-h-[120px]"
          autoFocus
        />
        <DialogFooter className="gap-2 sm:gap-0">
          <Button type="button" variant="outline" onClick={() => setOpen(false)} disabled={saving}>
            Cancel
          </Button>
          <Button type="button" onClick={() => void submit()} disabled={saving}>
            {saving ? 'Saving…' : 'Save feedback'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
