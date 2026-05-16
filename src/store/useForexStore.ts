import { create } from 'zustand'

interface ForexState {
  forexRate: number | null
  setForexRate: (rate: number | null) => void
}

export const useForexStore = create<ForexState>((set) => ({
  forexRate: null,
  setForexRate: (forexRate) => set({ forexRate }),
}))
