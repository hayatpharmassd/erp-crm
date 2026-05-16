import { useState, useRef } from 'react'
import { useMutation } from '@tanstack/react-query'
import { toast } from 'sonner'
import Modal from '../../components/ui/Modal'
import { supabase } from '../../lib/supabase'
import { queryClient } from '../../lib/queryClient'
import { queryKeys } from '../../lib/queryKeys'

interface Props { onClose: () => void }

interface ParsedRow {
  invoice_number: string
  customer_name: string
  contact_number: string
  location: string
  invoice_date: string
  payment_status: string
  total_amount: string
  total_paid: string
  sell_due: string
  [key: string]: string
}

// ERP column aliases → our canonical field names
const COLUMN_MAP: Record<string, string> = {
  'invoice no':       'invoice_number',
  'invoice number':   'invoice_number',
  'invoice_number':   'invoice_number',
  'customer name':    'customer_name',
  'customer_name':    'customer_name',
  'contact':          'contact_number',
  'contact number':   'contact_number',
  'contact_number':   'contact_number',
  'phone':            'contact_number',
  'location':         'location',
  'invoice date':     'invoice_date',
  'invoice_date':     'invoice_date',
  'date':             'invoice_date',
  'payment status':   'payment_status',
  'payment_status':   'payment_status',
  'status':           'payment_status',
  'total amount':     'total_amount',
  'total_amount':     'total_amount',
  'total':            'total_amount',
  'total paid':       'total_paid',
  'total_paid':       'total_paid',
  'paid':             'total_paid',
  'sell due':         'sell_due',
  'sell_due':         'sell_due',
  'balance':          'sell_due',
}

function parseCSVLine(line: string): string[] {
  const result: string[] = []
  let current = ''
  let inQuotes = false
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') { current += '"'; i++ }
      else inQuotes = !inQuotes
    } else if (ch === ',' && !inQuotes) {
      result.push(current.trim())
      current = ''
    } else {
      current += ch
    }
  }
  result.push(current.trim())
  return result
}

function parseCSV(text: string): ParsedRow[] {
  const lines = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim().split('\n')
  if (lines.length < 2) return []

  const rawHeaders = parseCSVLine(lines[0])
  const headers = rawHeaders.map((h) => {
    const normalized = h.toLowerCase().trim().replace(/^"|"$/g, '')
    return COLUMN_MAP[normalized] ?? normalized
  })

  return lines.slice(1).filter((l) => l.trim()).map((line) => {
    const values = parseCSVLine(line)
    const row: ParsedRow = {
      invoice_number: '', customer_name: '', contact_number: '',
      location: '', invoice_date: '', payment_status: 'Due',
      total_amount: '0', total_paid: '0', sell_due: '0',
    }
    headers.forEach((h, i) => { row[h] = (values[i] ?? '').replace(/^"|"$/g, '') })
    return row
  })
}

// Try to parse a date string from common formats: DD/MM/YYYY, YYYY-MM-DD, etc.
function normalizeDate(raw: string): string {
  if (!raw) return new Date().toISOString().split('T')[0]
  // Already ISO
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw
  // DD/MM/YYYY or DD/MM/YY
  const dmY = raw.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/)
  if (dmY) {
    const [, d, m, y] = dmY
    const year = y.length === 2 ? `20${y}` : y
    return `${year}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`
  }
  // Fallback
  const parsed = new Date(raw)
  if (!isNaN(parsed.getTime())) return parsed.toISOString().split('T')[0]
  return new Date().toISOString().split('T')[0]
}

export default function CSVImportModal({ onClose }: Props) {
  const fileRef = useRef<HTMLInputElement>(null)
  const [rows,    setRows]    = useState<ParsedRow[]>([])
  const [error,   setError]   = useState<string | null>(null)
  const [result,  setResult]  = useState<{ imported: number; skipped: number } | null>(null)

  function handleFile(file: File) {
    setError(null)
    setResult(null)
    const reader = new FileReader()
    reader.onload = (e) => {
      const text = e.target?.result as string
      try {
        const parsed = parseCSV(text)
        if (parsed.length === 0) { setError('No data rows found. Check CSV format.'); return }
        setRows(parsed)
      } catch {
        setError('Failed to parse file. Make sure it is a valid CSV.')
      }
    }
    reader.readAsText(file)
  }

  const mutation = useMutation({
    mutationFn: async () => {
      const payload = rows.map((r) => ({
        invoice_number: r.invoice_number.trim(),
        customer_name:  r.customer_name.trim(),
        contact_number: r.contact_number.trim(),
        location:       r.location.trim(),
        invoice_date:   normalizeDate(r.invoice_date),
        payment_status: r.payment_status || 'Due',
        total_amount:   parseFloat(r.total_amount.replace(/[^0-9.]/g, '')) || 0,
        total_paid:     parseFloat(r.total_paid.replace(/[^0-9.]/g, ''))   || 0,
        sell_due:       parseFloat(r.sell_due.replace(/[^0-9.]/g, ''))     || 0,
      }))

      const { data, error } = await supabase.rpc('import_erp_invoices', { data: payload as never })
      if (error) throw error
      return data as { imported: number; skipped: number }
    },
    onSuccess: (data) => {
      setResult(data)
      queryClient.invalidateQueries({ queryKey: queryKeys.invoices.all() })
      queryClient.invalidateQueries({ queryKey: queryKeys.customers.outstanding() })
      queryClient.invalidateQueries({ queryKey: queryKeys.customers.all() })
      toast.success(`Imported ${data.imported} invoice${data.imported === 1 ? '' : 's'} (${data.skipped} skipped).`)
    },
  })

  return (
    <Modal
      title="Import Invoices from ERP CSV"
      onClose={onClose}
      wide
      footer={
        <>
          <button onClick={onClose} className="rounded-lg border border-gray-300 px-4 py-2 text-sm text-gray-700 hover:bg-gray-50">
            {result ? 'Close' : 'Cancel'}
          </button>
          {rows.length > 0 && !result && (
            <button
              onClick={() => mutation.mutate()}
              disabled={mutation.isPending}
              className="rounded-lg bg-blue-600 px-4 py-2 text-sm text-white hover:bg-blue-700 disabled:opacity-60"
            >
              {mutation.isPending ? 'Importing…' : `Import ${rows.length} rows`}
            </button>
          )}
        </>
      }
    >
      <div className="space-y-4">
        {/* Result banner */}
        {result && (
          <div className="rounded-lg border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-800">
            Import complete — <strong>{result.imported}</strong> imported, <strong>{result.skipped}</strong> skipped (duplicates).
          </div>
        )}

        {/* File input */}
        {!result && (
          <div>
            <p className="text-sm text-gray-600 mb-3">
              Upload a CSV exported from the ERP system. Column headers are auto-mapped.
              <br/>
              Expected columns: <span className="font-mono text-xs">Invoice No, Customer Name, Contact, Location, Invoice Date, Payment Status, Total Amount, Total Paid, Sell Due</span>
            </p>
            <input
              ref={fileRef}
              type="file"
              accept=".csv,.txt"
              onChange={(e) => { const f = e.target.files?.[0]; if (f) handleFile(f) }}
              className="block w-full text-sm text-gray-700 file:mr-4 file:py-2 file:px-4 file:rounded-lg file:border-0 file:text-sm file:font-medium file:bg-blue-50 file:text-blue-700 hover:file:bg-blue-100"
            />
          </div>
        )}

        {error && (
          <p className="rounded bg-red-50 px-3 py-2 text-sm text-red-600">{error}</p>
        )}

        {mutation.error && (
          <p className="rounded bg-red-50 px-3 py-2 text-sm text-red-600">{String(mutation.error)}</p>
        )}

        {/* Preview table */}
        {rows.length > 0 && !result && (
          <div>
            <p className="text-xs font-medium text-gray-500 uppercase tracking-wide mb-2">
              Preview — first {Math.min(rows.length, 10)} of {rows.length} rows
            </p>
            <div className="overflow-x-auto rounded-lg border border-gray-200">
              <table className="w-full text-xs">
                <thead>
                  <tr className="bg-gray-50 border-b border-gray-200">
                    {['Invoice #', 'Customer', 'Date', 'Total', 'Paid', 'Status'].map((h) => (
                      <th key={h} className="px-3 py-2 text-left font-medium text-gray-500">{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {rows.slice(0, 10).map((r, i) => (
                    <tr key={i} className="hover:bg-gray-50">
                      <td className="px-3 py-1.5 font-mono">{r.invoice_number}</td>
                      <td className="px-3 py-1.5 max-w-[120px] truncate">{r.customer_name}</td>
                      <td className="px-3 py-1.5">{r.invoice_date}</td>
                      <td className="px-3 py-1.5 text-right">{r.total_amount}</td>
                      <td className="px-3 py-1.5 text-right">{r.total_paid}</td>
                      <td className="px-3 py-1.5">{r.payment_status}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </Modal>
  )
}
