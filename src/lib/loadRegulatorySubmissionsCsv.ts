import type { PipelineProduct } from './regulatoryPipelineTypes'

/** Parse regulatory_submissions_summary.csv (scanned dossier export). */
export async function loadRegulatorySubmissionsCsv(): Promise<PipelineProduct[]> {
  const res = await fetch('/data/regulatory_submissions_summary.csv')
  if (!res.ok) throw new Error('Could not load regulatory_submissions_summary.csv')
  const text = await res.text()
  return parseSubmissionsCsv(text)
}

export function parseSubmissionsCsv(csvText: string): PipelineProduct[] {
  const lines = csvText.trim().split(/\r?\n/)
  if (lines.length < 2) return []

  const headers = parseCsvRow(lines[0]!)
  const rows: PipelineProduct[] = []

  for (let i = 1; i < lines.length; i++) {
    const line = lines[i]?.trim()
    if (!line) continue
    const cols = parseCsvRow(line)
    const row: Record<string, string> = {}
    headers.forEach((h, idx) => {
      row[h] = cols[idx] ?? ''
    })

    rows.push({
      id: row.product_id || `row-${i}`,
      brandName: row.brand_name || '—',
      genericName: row.generic_name || '—',
      manufacturer: row.manufacturer || '—',
      gtin: (row.gtin ?? '').trim() || undefined,
      batchNo: row.batch_no || '—',
      expiry: '—',
      country: row.country || '—',
      approvalStatus: normalizeStatus(row.approval_status),
      annexIiPresent: (row.annex_ii_present ?? '').trim().toLowerCase() === 'yes',
      annexIiRaw: (row.annex_ii_present ?? '').trim(),
      dossierFolder: row.dossier_folder || '—',
      source: row.source || '—',
      scannedFileCount: 0,
      submissionDate: row.submission_date || new Date().toISOString().slice(0, 10),
    })
  }

  return rows
}

function parseCsvRow(line: string): string[] {
  const out: string[] = []
  let cur = ''
  let inQuotes = false
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]!
    if (ch === '"') {
      inQuotes = !inQuotes
      continue
    }
    if (ch === ',' && !inQuotes) {
      out.push(cur.trim())
      cur = ''
      continue
    }
    cur += ch
  }
  out.push(cur.trim())
  return out
}

function normalizeStatus(s: string): PipelineProduct['approvalStatus'] {
  const v = s.trim()
  if (v === 'Approved' || v === 'Under Review' || v === 'Submitted' || v === 'Rejected') return v
  if (/approv/i.test(v)) return 'Approved'
  if (/reject/i.test(v)) return 'Rejected'
  if (/review/i.test(v)) return 'Under Review'
  return 'Submitted'
}
