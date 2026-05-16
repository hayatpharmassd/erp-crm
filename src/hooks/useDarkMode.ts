import { useDarkModeStore } from '../store/useDarkModeStore'

export function useDarkMode() {
  const dark   = useDarkModeStore((s) => s.dark)
  const toggle = useDarkModeStore((s) => s.toggle)
  return { dark, toggle }
}
