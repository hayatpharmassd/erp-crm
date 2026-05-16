import ExcelJS from 'exceljs'
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib'
import { auditExportCsv, logAuditExport, type AuditExportParams } from '@/lib/audit'
import { newGxpAuditId } from './gxpAuditId'

const BRAND = 'Pharma-Core'
const TEAL = rgb(0.19, 0.77, 0.55)
const INK = rgb(0.12, 0.16, 0.22)
const MUTED = rgb(0.42, 0.45, 0.5)
const BORDER = rgb(0.88, 0.89, 0.9)

export type BrandedExportInput = {
  title: string
  subtitle?: string
  filenameBase: string
  headers: string[]
  rows: (string | number | null | undefined)[][]
  audit: Omit<AuditExportParams, 'filename' | 'headers' | 'rows'>
}

function downloadBlob(filename: string, blob: Blob): void {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}

function drawBrandedFooter(
  page: ReturnType<PDFDocument['addPage']>,
  font: Awaited<ReturnType<PDFDocument['embedFont']>>,
  auditId: string,
  pageNum: number,
  pageCount: number,
): void {
  const { width } = page.getSize()
  const y = 28
  page.drawLine({ start: { x: 48, y: 40 }, end: { x: width - 48, y: 40 }, thickness: 0.5, color: BORDER })
  page.drawText(BRAND, { x: 48, y, size: 9, font, color: TEAL })
  page.drawText(`GxP Audit ID: ${auditId}`, { x: 48, y: y - 12, size: 7, font, color: MUTED })
  page.drawText(`Page ${pageNum} of ${pageCount}`, {
    x: width - 48 - font.widthOfTextAtSize(`Page ${pageNum} of ${pageCount}`, 7),
    y,
    size: 7,
    font,
    color: MUTED,
  })
}

export async function exportBrandedPdf(input: BrandedExportInput): Promise<void> {
  const auditId = newGxpAuditId()
  const doc = await PDFDocument.create()
  const font = await doc.embedFont(StandardFonts.Helvetica)
  const bold = await doc.embedFont(StandardFonts.HelveticaBold)
  const pageW = 595.28
  const pageH = 841.89
  const margin = 48
  const colW = (pageW - margin * 2) / Math.max(input.headers.length, 1)
  const rowH = 16
  const headerH = 22

  let page = doc.addPage([pageW, pageH])
  let y = pageH - margin

  page.drawText(BRAND, { x: margin, y, size: 14, font: bold, color: TEAL })
  y -= 20
  page.drawText(input.title, { x: margin, y, size: 16, font: bold, color: INK })
  y -= 18
  if (input.subtitle) {
    page.drawText(input.subtitle, { x: margin, y, size: 9, font, color: MUTED })
    y -= 14
  }
  page.drawText(`Generated ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC`, {
    x: margin,
    y,
    size: 8,
    font,
    color: MUTED,
  })
  y -= 24

  const pages: ReturnType<PDFDocument['addPage']>[] = [page]

  function ensureSpace(need: number) {
    if (y - need < margin + 50) {
      page = doc.addPage([pageW, pageH])
      pages.push(page)
      y = pageH - margin - 10
    }
  }

  ensureSpace(headerH)
  input.headers.forEach((h, i) => {
    page.drawRectangle({
      x: margin + i * colW,
      y: y - headerH,
      width: colW - 2,
      height: headerH,
      color: rgb(0.97, 0.98, 0.99),
      borderColor: BORDER,
      borderWidth: 0.5,
    })
    const label = h.length > 18 ? `${h.slice(0, 16)}…` : h
    page.drawText(label, {
      x: margin + i * colW + 4,
      y: y - headerH + 6,
      size: 7,
      font: bold,
      color: INK,
    })
  })
  y -= headerH

  for (const row of input.rows) {
    ensureSpace(rowH)
    row.forEach((cell, i) => {
      const text = cell == null ? '' : String(cell)
      const clipped = text.length > 24 ? `${text.slice(0, 22)}…` : text
      page.drawText(clipped, {
        x: margin + i * colW + 4,
        y: y - rowH + 4,
        size: 7,
        font,
        color: INK,
      })
    })
    y -= rowH
  }

  const pageCount = pages.length
  pages.forEach((p, idx) => drawBrandedFooter(p, font, auditId, idx + 1, pageCount))

  const bytes = await doc.save()
  downloadBlob(`${input.filenameBase}.pdf`, new Blob([bytes as BlobPart], { type: 'application/pdf' }))

  logAuditExport({
    ...input.audit,
    filename: `${input.filenameBase}.pdf`,
    headers: input.headers,
    rows: input.rows,
    resourceLabel: `${input.audit.resourceLabel ?? input.title} (PDF) · ${auditId}`,
  })
}

export async function exportBrandedExcel(input: BrandedExportInput): Promise<void> {
  const auditId = newGxpAuditId()
  const wb = new ExcelJS.Workbook()
  wb.creator = BRAND
  const ws = wb.addWorksheet('Export', { views: [{ state: 'frozen', ySplit: 4 }] })

  ws.mergeCells(1, 1, 1, Math.max(input.headers.length, 1))
  const titleCell = ws.getCell(1, 1)
  titleCell.value = BRAND
  titleCell.font = { bold: true, size: 14, color: { argb: 'FF31C48D' } }

  ws.mergeCells(2, 1, 2, Math.max(input.headers.length, 1))
  ws.getCell(2, 1).value = input.title
  ws.getCell(2, 1).font = { bold: true, size: 12 }

  ws.getCell(3, 1).value = input.subtitle ?? ''
  ws.getCell(4, 1).value = `GxP Audit ID: ${auditId}`

  const headerRow = ws.addRow(input.headers)
  headerRow.font = { bold: true, color: { argb: 'FF1F2937' } }
  headerRow.fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FFF7F9FB' },
  }
  headerRow.eachCell((c) => {
    c.border = { bottom: { style: 'thin', color: { argb: 'FFE0E3E6' } } }
  })

  for (const row of input.rows) {
    ws.addRow(row.map((c) => (c == null ? '' : c)))
  }

  ws.columns.forEach((col) => {
    col.width = 16
  })

  const buffer = await wb.xlsx.writeBuffer()
  downloadBlob(
    `${input.filenameBase}.xlsx`,
    new Blob([buffer], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    }),
  )

  logAuditExport({
    ...input.audit,
    filename: `${input.filenameBase}.xlsx`,
    headers: input.headers,
    rows: input.rows,
    resourceLabel: `${input.audit.resourceLabel ?? input.title} (Excel) · ${auditId}`,
  })
}

export function exportBrandedCsv(input: BrandedExportInput): void {
  const auditId = newGxpAuditId()
  auditExportCsv({
    ...input.audit,
    filename: `${input.filenameBase}.csv`,
    headers: input.headers,
    rows: input.rows,
    resourceLabel: `${input.audit.resourceLabel ?? input.title} (CSV) · ${auditId}`,
  })
}
