import { PDFDocument, StandardFonts, rgb } from 'pdf-lib'
import { newGxpAuditId } from '@/lib/export/gxpAuditId'
import type { VerificationLine } from '@/lib/regulatoryTypes'

export type VerificationPdfInput = {
  shipmentReference: string
  supplierName?: string | null
  arrivalPort?: string | null
  lines: VerificationLine[]
}

const INK = rgb(0.1, 0.1, 0.12)
const MUTED = rgb(0.35, 0.38, 0.42)
const BORDER = rgb(0.75, 0.78, 0.82)
const HEADER_BG = rgb(0.92, 0.94, 0.96)

function downloadBlob(filename: string, blob: Blob) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}

export async function buildVerificationImportPdf(input: VerificationPdfInput): Promise<void> {
  const auditId = newGxpAuditId()
  const doc = await PDFDocument.create()
  const font = await doc.embedFont(StandardFonts.Helvetica)
  const bold = await doc.embedFont(StandardFonts.HelveticaBold)
  const pageW = 595.28
  const pageH = 841.89
  const margin = 40
  let page = doc.addPage([pageW, pageH])
  let y = pageH - margin

  const drawCentered = (text: string, size: number, f = bold, color = INK) => {
    const w = f.widthOfTextAtSize(text, size)
    page.drawText(text, { x: (pageW - w) / 2, y, size, font: f, color })
    y -= size + 6
  }

  drawCentered('REPUBLIC OF SOUTH SUDAN', 11)
  drawCentered('DRUGS AND FOOD CONTROL AUTHORITY (DFCA)', 12)
  y -= 4
  drawCentered('APPLICATION FOR VERIFICATION OF PHARMACEUTICAL IMPORTS', 11)
  drawCentered('Reviewed January 2013', 9, font, MUTED)
  y -= 10

  page.drawText(`Shipment ref: ${input.shipmentReference}`, { x: margin, y, size: 9, font, color: INK })
  y -= 12
  if (input.supplierName) {
    page.drawText(`Supplier: ${input.supplierName}`, { x: margin, y, size: 9, font, color: INK })
    y -= 12
  }
  if (input.arrivalPort) {
    page.drawText(`Port of entry: ${input.arrivalPort}`, { x: margin, y, size: 9, font, color: INK })
    y -= 12
  }
  page.drawText(`Generated: ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC`, {
    x: margin,
    y,
    size: 8,
    font,
    color: MUTED,
  })
  y -= 18

  const cols = [
    { label: 'S/No', w: 28 },
    { label: 'Generic name', w: 88 },
    { label: 'Brand name', w: 88 },
    { label: 'Strength', w: 62 },
    { label: 'Qty', w: 40 },
    { label: 'Batch No.', w: 62 },
    { label: 'Expiry', w: 58 },
    { label: 'Country of origin', w: 72 },
  ]
  const rowH = 14
  const headerH = 18

  const drawTableHeader = () => {
    let x = margin
    page.drawRectangle({
      x: margin,
      y: y - headerH + 4,
      width: pageW - margin * 2,
      height: headerH,
      color: HEADER_BG,
      borderColor: BORDER,
      borderWidth: 0.5,
    })
    for (const col of cols) {
      page.drawText(col.label, { x: x + 2, y: y - 10, size: 7, font: bold, color: INK })
      x += col.w
    }
    y -= headerH
  }

  drawTableHeader()

  for (const line of input.lines) {
    if (y < margin + 60) {
      page = doc.addPage([pageW, pageH])
      y = pageH - margin
      drawTableHeader()
    }

    let x = margin
    const cells = [
      String(line.line_no),
      line.generic_name.slice(0, 42),
      line.brand_name.slice(0, 42),
      line.strength.slice(0, 28),
      String(line.quantity),
      line.batch_no.slice(0, 28),
      line.expiry_date ? line.expiry_date.slice(0, 10) : '—',
      line.country_of_origin.slice(0, 32),
    ]

    page.drawRectangle({
      x: margin,
      y: y - rowH + 2,
      width: pageW - margin * 2,
      height: rowH,
      borderColor: BORDER,
      borderWidth: 0.25,
    })

    for (let i = 0; i < cols.length; i++) {
      page.drawText(cells[i] ?? '—', { x: x + 2, y: y - 10, size: 7, font, color: INK })
      x += cols[i]!.w
    }
    y -= rowH
  }

  y -= 16
  page.drawText(
    'I certify that the above pharmaceutical products are as declared and are intended for import into South Sudan.',
    { x: margin, y, size: 8, font, color: INK, maxWidth: pageW - margin * 2 },
  )
  y -= 36
  page.drawLine({ start: { x: margin, y }, end: { x: margin + 180, y }, thickness: 0.5, color: BORDER })
  page.drawText('Authorized signatory', { x: margin, y: y - 12, size: 8, font, color: MUTED })
  page.drawLine({ start: { x: margin + 220, y }, end: { x: margin + 400, y }, thickness: 0.5, color: BORDER })
  page.drawText('Date / stamp', { x: margin + 220, y: y - 12, size: 8, font, color: MUTED })

  const pages = doc.getPages()
  pages.forEach((p, i) => {
    p.drawText(`GxP Audit ID: ${auditId}`, {
      x: margin,
      y: 24,
      size: 7,
      font,
      color: MUTED,
    })
    p.drawText(`Page ${i + 1} of ${pages.length}`, {
      x: pageW - margin - 60,
      y: 24,
      size: 7,
      font,
      color: MUTED,
    })
  })

  const bytes = await doc.save()
  const slug = input.shipmentReference.replace(/[^a-zA-Z0-9-_]+/g, '_').slice(0, 40)
  downloadBlob(`DFCA-Verification-${slug}.pdf`, new Blob([new Uint8Array(bytes)], { type: 'application/pdf' }))
}
