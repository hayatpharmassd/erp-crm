/** Sequential GS1 element parser (mirrors public.parse_gs1_datamatrix). */

export interface Gs1ParseResult {
  ok: boolean
  gtin?: string | null
  expiry_yymmdd?: string | null
  expiry_date?: string | null
  batch_lot?: string | null
  serial_number?: string | null
  raw?: string
  error?: string
}

const GS = '\x1D'
const FIXED_AIS: Record<string, number> = { '01': 14, '17': 6 }

function parseHumanReadable(v: string): Gs1ParseResult {
  const gtin = v.match(/\(01\)(\d{8,14})/)?.[1]
  const expiry = v.match(/\(17\)(\d{6})/)?.[1]
  const batch = v.match(/\(10\)([^()]+)/)?.[1]?.trim()
  const serial = v.match(/\(21\)([^()]+)/)?.[1]?.trim()
  return buildResult(v, gtin, expiry, batch, serial)
}

/** Next element boundary for variable-length AIs (10, 21). */
export function variableFieldEnd(s: string, start: number, currentAi: '10' | '21'): number {
  const tail = s.slice(start)
  if (currentAi === '10' && tail.startsWith('21')) return start
  if (currentAi === '21' && tail.startsWith('10')) return start

  let i = start
  while (i < s.length) {
    if (s[i] === GS) return i
    if (i > start && isNextElementAiAt(s, i, currentAi)) return i
    i++
  }
  return s.length
}

function isFixedAiAt(s: string, i: number): boolean {
  const tail = s.slice(i)
  if (tail.startsWith('01') && /^\d{14}/.test(tail.slice(2))) return true
  if (tail.startsWith('17') && /^\d{6}/.test(tail.slice(2))) return true
  return false
}

function isNextElementAiAt(s: string, i: number, currentAi: '10' | '21'): boolean {
  const tail = s.slice(i)
  if (currentAi === '10' && tail.startsWith('21')) return true
  if (currentAi === '21' && tail.startsWith('10')) return true
  return isFixedAiAt(s, i)
}

/** Walk compact / FNC1-delimited element strings without naive whole-string regex. */
export function parseElementString(v: string): Gs1ParseResult {
  let gtin: string | undefined
  let expiry: string | undefined
  let batch: string | undefined
  let serial: string | undefined

  let pos = 0
  while (pos < v.length) {
    if (v[pos] === GS) {
      pos++
      continue
    }

    const ai = v.slice(pos, pos + 2)
    if (!/^\d{2}$/.test(ai) || !(ai in FIXED_AIS || ai === '10' || ai === '21')) {
      pos++
      continue
    }

    pos += 2

    if (ai === '01') {
      gtin = v.slice(pos, pos + 14)
      if (gtin.length < 14 || !/^\d{14}$/.test(gtin)) return buildResult(v, undefined, expiry, batch, serial)
      pos += 14
      continue
    }

    if (ai === '17') {
      expiry = v.slice(pos, pos + 6)
      if (expiry.length < 6 || !/^\d{6}$/.test(expiry)) return buildResult(v, gtin, undefined, batch, serial)
      pos += 6
      continue
    }

    if (ai === '10') {
      const end = variableFieldEnd(v, pos, '10')
      const lot = v.slice(pos, end).trim()
      if (lot) batch = lot
      if (end === pos && v.slice(pos).startsWith('21')) {
        pos = pos
      } else {
        pos = end === pos ? pos + 1 : end
      }
      continue
    }

    if (ai === '21') {
      const end = variableFieldEnd(v, pos, '21')
      const ser = v.slice(pos, end).trim()
      if (ser) serial = ser
      if (end === pos && v.slice(pos).startsWith('10')) {
        pos = pos
      } else {
        pos = end === pos ? pos + 1 : end
      }
      continue
    }
  }

  return buildResult(v, gtin, expiry, batch, serial)
}

function buildResult(
  raw: string,
  gtin?: string,
  expiry?: string,
  batch?: string,
  serial?: string,
): Gs1ParseResult {
  let expiry_date: string | undefined
  if (expiry && expiry.length === 6) {
    const yy = 2000 + parseInt(expiry.slice(0, 2), 10)
    expiry_date = `${yy}-${expiry.slice(2, 4)}-${expiry.slice(4, 6)}`
  }

  return {
    ok: !!gtin && /^\d{8,14}$/.test(gtin),
    gtin: gtin ?? null,
    expiry_yymmdd: expiry ?? null,
    expiry_date: expiry_date ?? null,
    batch_lot: batch || null,
    serial_number: serial || null,
    raw,
  }
}

export function parseGs1DataMatrixClient(raw: string): Gs1ParseResult {
  const v = raw.trim()
  if (!v) return { ok: false, error: 'empty' }
  if (/\(01\)/.test(v)) return parseHumanReadable(v)
  return parseElementString(v)
}
