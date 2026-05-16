import { Toaster } from 'sonner'
import { useDarkModeStore } from '@/store/useDarkModeStore'

export default function ThemedToaster() {
  const dark = useDarkModeStore((s) => s.dark)
  return (
    <Toaster
      theme={dark ? 'dark' : 'light'}
      position="top-center"
      richColors
      closeButton
      toastOptions={{
        classNames: {
          toast: 'border-border bg-card text-card-foreground shadow-lg',
        },
      }}
    />
  )
}
