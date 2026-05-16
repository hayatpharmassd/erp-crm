import { create } from 'zustand'

const KEY = 'theme'

function getInitial(): boolean {
  return false
}

function apply(dark: boolean) {
  if (dark) {
    document.documentElement.classList.add('dark')
    localStorage.setItem(KEY, 'dark')
  } else {
    document.documentElement.classList.remove('dark')
    localStorage.setItem(KEY, 'light')
  }
}

interface DarkModeStore {
  dark: boolean
  toggle: () => void
  set: (dark: boolean) => void
}

export const useDarkModeStore = create<DarkModeStore>((set, get) => ({
  dark: getInitial(),
  toggle: () => {
    const next = !get().dark
    apply(next)
    set({ dark: next })
  },
  set: (dark: boolean) => {
    apply(dark)
    set({ dark })
  },
}))
