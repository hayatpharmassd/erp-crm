import { supabase } from './supabase'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any

/** Queries wholesale-pharma tables not yet in generated `database.ts`. */
export const wholesaleDb = {
  from: (table: string) => db.from(table),
  rpc: (fn: string, args?: Record<string, unknown>) => db.rpc(fn, args),
}
