import { useRef, useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Download, FileSpreadsheet, Upload } from 'lucide-react'
import Modal from '../../components/ui/Modal'
import { Button } from '@/components/ui/button'
import { supabase } from '../../lib/supabase'
import { queryClient } from '../../lib/queryClient'
import { queryKeys } from '../../lib/queryKeys'
import { getErrorMessage } from '../../lib/utils'
import type { EmployeeInput } from './useAddEmployee'
import {
  downloadPayrollEmployeeTemplateCsv,
  downloadPayrollEmployeeTemplateXlsx,
  isRowImportable,
  parseEmployeeImportCSV,
  parseEmployeeImportExcel,
  type ParsedEmployeeRow,
} from './employeeImport'

interface Props {
  onClose: () => void
}

function toInsertRow(input: EmployeeInput) {
  return {
    full_name: input.full_name,
    position: input.position ?? null,
    department: input.department ?? null,
    salary_usd: input.salary_usd,
    salary_ssp: input.salary_ssp,
    currency: input.currency,
    hire_date: input.hire_date ?? null,
    phone: input.phone ?? null,
    email: input.email ?? null,
    tax_percentage: input.tax_percentage ?? 0,
    other_deductions: input.other_deductions ?? 0,
    other_deductions_label: input.other_deductions_label ?? '',
    is_active: true,
  }
}

export default function ImportEmployeesModal({ onClose }: Props) {
  const fileRef = useRef<HTMLInputElement>(null)
  const [parsed, setParsed] = useState<ParsedEmployeeRow[]>([])
  const [parseError, setParseError] = useState<string | null>(null)
  const [fileLabel, setFileLabel] = useState<string | null>(null)

  const importMutation = useMutation({
    mutationFn: async (rows: ParsedEmployeeRow[]) => {
      const importable = rows.filter(isRowImportable)
      if (!importable.length) throw new Error('No valid rows to import.')
      const failures: { row: number; message: string }[] = []
      let inserted = 0
      for (const pr of importable) {
        const input = pr.input!
        const { error } = await supabase.from('employees').insert(toInsertRow(input))
        if (error) failures.push({ row: pr.rowIndex, message: getErrorMessage(error) })
        else inserted += 1
      }
      return { inserted, failures }
    },
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: queryKeys.employees.all() })
      queryClient.invalidateQueries({ queryKey: queryKeys.hr.all() })
      queryClient.invalidateQueries({ queryKey: ['payroll', 'linkage_status'] })
      if (res.failures.length === 0) {
        toast.success(`Imported ${res.inserted} employee${res.inserted === 1 ? '' : 's'}.`)
        onClose()
        return
      }
      toast.warning(`Imported ${res.inserted}; ${res.failures.length} row(s) failed. See list below.`)
      setParseError(res.failures.map((f) => `Row ${f.row}: ${f.message}`).join('\n'))
    },
    onError: (e) => {
      toast.error(getErrorMessage(e))
    },
  })

  async function handleFile(file: File) {
    setParseError(null)
    setFileLabel(file.name)
    const ext = file.name.split('.').pop()?.toLowerCase() ?? ''
    try {
      if (ext === 'csv' || file.type === 'text/csv') {
        const text = await file.text()
        setParsed(parseEmployeeImportCSV(text))
        return
      }
      if (ext === 'xlsx' || file.type === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet') {
        const buf = await file.arrayBuffer()
        setParsed(await parseEmployeeImportExcel(buf))
        return
      }
      setParsed([])
      setParseError('Please choose a .csv or .xlsx file.')
    } catch (e) {
      setParsed([])
      setParseError(getErrorMessage(e))
    }
  }

  const importableCount = parsed.filter(isRowImportable).length
  const problemCount =
    parsed.filter((p) => p.input && p.errors.length > 0).length + parsed.filter((p) => !p.input).length

  return (
    <Modal
      title="Import staff"
      wide
      onClose={onClose}
      footer={
        <>
          <Button type="button" variant="outline" onClick={onClose} disabled={importMutation.isPending}>
            Cancel
          </Button>
          <Button
            type="button"
            onClick={() => importMutation.mutate(parsed)}
            disabled={importMutation.isPending || importableCount === 0}
          >
            {importMutation.isPending
              ? 'Importing…'
              : `Import ${importableCount} employee${importableCount === 1 ? '' : 's'}`}
          </Button>
        </>
      }
    >
      <div className="space-y-4 text-sm">
        <p className="text-muted-foreground">
          Download the template, fill it in Excel or another spreadsheet app, then upload the saved file here. Column
          names can vary slightly (for example &quot;Name&quot; or &quot;Full Name&quot;).
        </p>

        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" size="sm" onClick={() => downloadPayrollEmployeeTemplateCsv()}>
            <Download className="w-4 h-4 mr-1.5" />
            Template (.csv)
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              void downloadPayrollEmployeeTemplateXlsx().catch((e) => toast.error(getErrorMessage(e)))
            }}
          >
            <FileSpreadsheet className="w-4 h-4 mr-1.5" />
            Template (.xlsx)
          </Button>
          <Button type="button" variant="secondary" size="sm" onClick={() => fileRef.current?.click()}>
            <Upload className="w-4 h-4 mr-1.5" />
            Upload file
          </Button>
          <input
            ref={fileRef}
            type="file"
            accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0]
              e.target.value = ''
              if (f) void handleFile(f)
            }}
          />
        </div>

        {fileLabel && (
          <p className="text-xs text-muted-foreground">
            Loaded: <span className="font-medium text-foreground">{fileLabel}</span> — {parsed.length} data row
            {parsed.length === 1 ? '' : 's'}, {importableCount} ready to import
            {problemCount > 0 ? `, ${problemCount} with issues` : ''}.
          </p>
        )}

        {parseError && (
          <pre className="rounded-md border border-destructive/30 bg-destructive/5 p-3 text-xs whitespace-pre-wrap text-destructive max-h-32 overflow-y-auto">
            {parseError}
          </pre>
        )}

        {parsed.length > 0 && (
          <div className="rounded-md border border-border max-h-64 overflow-auto">
            <table className="w-full text-xs">
              <thead className="bg-muted/80 sticky top-0">
                <tr>
                  <th className="text-left p-2 font-medium">#</th>
                  <th className="text-left p-2 font-medium">Name</th>
                  <th className="text-left p-2 font-medium">Status</th>
                </tr>
              </thead>
              <tbody>
                {parsed.map((p) => (
                  <tr key={p.rowIndex} className="border-t border-border">
                    <td className="p-2 text-muted-foreground">{p.rowIndex}</td>
                    <td className="p-2">{p.input?.full_name ?? '—'}</td>
                    <td className="p-2">
                      {isRowImportable(p) ? (
                        <span className="text-emerald-600">Ready</span>
                      ) : (
                        <span className="text-destructive">
                          {p.errors.length ? p.errors.join('; ') : 'Skipped'}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </Modal>
  )
}
