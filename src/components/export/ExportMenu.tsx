import { useState } from 'react'
import { Download, FileSpreadsheet, FileText } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import {
  exportBrandedCsv,
  exportBrandedExcel,
  exportBrandedPdf,
  type BrandedExportInput,
} from '@/lib/export/brandedExport'
import { cn } from '@/lib/utils'

type Props = {
  disabled?: boolean
  className?: string
  size?: 'sm' | 'default'
  getExportData: () => BrandedExportInput | null | undefined
}

export default function ExportMenu({ disabled, className, size = 'sm', getExportData }: Props) {
  const [busy, setBusy] = useState(false)

  async function run(kind: 'pdf' | 'xlsx' | 'csv') {
    const data = getExportData()
    if (!data?.rows.length) {
      toast.error('Nothing to export')
      return
    }
    setBusy(true)
    try {
      if (kind === 'pdf') await exportBrandedPdf(data)
      else if (kind === 'xlsx') await exportBrandedExcel(data)
      else exportBrandedCsv(data)
      toast.success('Export ready')
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Export failed')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className={cn('inline-flex rounded-lg border border-[#E0E3E6] bg-white shadow-sm overflow-hidden', className)}>
      <Button
        type="button"
        variant="ghost"
        size={size}
        disabled={disabled || busy}
        className="rounded-none h-8 px-2.5 text-xs text-[#1F2937] hover:bg-[#F7F9FB]"
        onClick={() => void run('pdf')}
      >
        <FileText className="w-3.5 h-3.5 mr-1 text-[#31C48D]" />
        PDF
      </Button>
      <span className="w-px bg-[#E0E3E6] self-stretch" aria-hidden />
      <Button
        type="button"
        variant="ghost"
        size={size}
        disabled={disabled || busy}
        className="rounded-none h-8 px-2.5 text-xs text-[#1F2937] hover:bg-[#F7F9FB]"
        onClick={() => void run('xlsx')}
      >
        <FileSpreadsheet className="w-3.5 h-3.5 mr-1 text-[#F06292]" />
        Excel
      </Button>
      <span className="w-px bg-[#E0E3E6] self-stretch" aria-hidden />
      <Button
        type="button"
        variant="ghost"
        size={size}
        disabled={disabled || busy}
        className="rounded-none h-8 px-2.5 text-xs text-[#1F2937] hover:bg-[#F7F9FB]"
        onClick={() => void run('csv')}
      >
        <Download className="w-3.5 h-3.5 mr-1" />
        CSV
      </Button>
    </div>
  )
}
