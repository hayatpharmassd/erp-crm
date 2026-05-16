import { PDFDocument, StandardFonts, rgb } from 'pdf-lib'
import type { ImportFormLine } from '@/lib/regulatoryPipelineTypes'
import { AUTHENTICATION_OF_DRUGS_COLUMNS } from '@/lib/regulatoryPipelineTypes'

export type ImportForm2013Payload = {
  shipmentReference: string
  supplierName?: string | null
  arrivalPort?: string | null
  applicantName: string
  applicantAddress: string
  lines: ImportFormLine[]
}

const INK = rgb(0.1, 0.1, 0.12)
const MUTED = rgb(0.4, 0.42, 0.46)
const BORDER = rgb(0.82, 0.84, 0.86)
const HEADER_BG = rgb(0.93, 0.94, 0.96)

function downloadBlob(filename: string, blob: Blob) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}

function drawHeader(
  page: ReturnType<PDFDocument['addPage']>,
  font: Awaited<ReturnType<PDFDocument['embedFont']>>,
  bold: Awaited<ReturnType<PDFDocument['embedFont']>>,
  title: string,
  yStart: number,
  pageW: number,
): number {
  let y = yStart
  const center = (text: string, size: number, f = bold) => {
    const w = f.widthOfTextAtSize(text, size)
    page.drawText(text, { x: (pageW - w) / 2, y, size, font: f, color: INK })
    y -= size + 5
  }
  center('REPUBLIC OF SOUTH SUDAN', 11)
  center('MINISTRY OF HEALTH', 10)
  center('DRUG AND FOOD CONTROL AUTHORITY (DFCA)', 10)
  center(title, 11)
  center('Reviewed January 2013', 8, font)
  return y - 8
}

/** Mirrors «Particulars of Applicant» + «Authentication of Drugs» Word forms. */
export async function buildImportForm2013Pdf(payload: ImportForm2013Payload): Promise<void> {
  const doc = await PDFDocument.create()
  const font = await doc.embedFont(StandardFonts.Helvetica)
  const bold = await doc.embedFont(StandardFonts.HelveticaBold)
  const pageW = 595.28
  const pageH = 841.89
  const margin = 42

  // ── Page 1: Particulars of Applicant ────────────────────────────────────────
  let page = doc.addPage([pageW, pageH])
  let y = drawHeader(page, font, bold, 'PARTICULARS OF APPLICANT', pageH - margin, pageW)

  const fields: [string, string][] = [
    ['Name of applicant / importer:', payload.applicantName],
    ['Address:', payload.applicantAddress],
    ['Shipment reference:', payload.shipmentReference],
    ['Supplier / consignor:', payload.supplierName ?? '—'],
    ['Port of entry:', payload.arrivalPort ?? 'Juba / Nimule'],
    ['Date:', new Date().toLocaleDateString('en-GB')],
  ]

  for (const [label, value] of fields) {
    page.drawText(label, { x: margin, y, size: 9, font: bold, color: INK })
    page.drawText(value, { x: margin + 155, y, size: 9, font, color: INK })
    y -= 16
  }

  y -= 8
  page.drawText(
    'The undersigned declares that the particulars stated herein are true and that the products listed on the attached Authentication of Drugs certificate are for import into South Sudan in compliance with DFCA requirements.',
    { x: margin, y, size: 8, font, color: INK, maxWidth: pageW - margin * 2 },
  )
  y -= 40
  page.drawLine({ start: { x: margin, y }, end: { x: margin + 200, y }, thickness: 0.5, color: BORDER })
  page.drawText('Signature & stamp', { x: margin, y: y - 12, size: 8, font, color: MUTED })

  // ── Page 2+: Authentication of Drugs ────────────────────────────────────────
  page = doc.addPage([pageW, pageH])
  y = drawHeader(page, font, bold, 'AUTHENTICATION OF DRUGS', pageH - margin, pageW)

  const cols = [
    { w: 22 },
    { w: 72 },
    { w: 88 },
    { w: 72 },
    { w: 52 },
    { w: 48 },
    { w: 78 },
    { w: 58 },
    { w: 40 },
  ]
  const rowH = 13
  const headerH = 16

  const drawAuthHeader = () => {
    let x = margin
    page.drawRectangle({
      x: margin,
      y: y - headerH + 4,
      width: pageW - margin * 2,
      height: headerH,
      color: HEADER_BG,
      borderColor: BORDER,
      borderWidth: 0.4,
    })
    AUTHENTICATION_OF_DRUGS_COLUMNS.forEach((label, i) => {
      page.drawText(label, { x: x + 1, y: y - 10, size: 6, font: bold, color: INK })
      x += cols[i]!.w
    })
    y -= headerH
  }

  drawAuthHeader()

  for (const line of payload.lines) {
    if (y < margin + 50) {
      page = doc.addPage([pageW, pageH])
      y = pageH - margin - 20
      drawAuthHeader()
    }

    const cells = [
      String(line.line_no),
      line.brand_name.slice(0, 28),
      line.generic_name.slice(0, 34),
      line.strength.slice(0, 28),
      line.batch_no.slice(0, 18),
      line.expiry_date ? line.expiry_date.slice(0, 10) : '—',
      line.manufacturer.slice(0, 30),
      line.country_of_origin.slice(0, 22),
      String(line.quantity),
    ]

    let x = margin
    page.drawRectangle({
      x: margin,
      y: y - rowH + 2,
      width: pageW - margin * 2,
      height: rowH,
      borderColor: BORDER,
      borderWidth: 0.2,
    })
    cells.forEach((cell, i) => {
      page.drawText(cell, { x: x + 1, y: y - 9, size: 6, font, color: INK })
      x += cols[i]!.w
    })
    y -= rowH
  }

  page.drawText(
    'Generic names and strengths sourced from inventory_items master data.',
    { x: margin, y: y - 14, size: 7, font, color: MUTED },
  )

  const bytes = await doc.save()
  const slug = payload.shipmentReference.replace(/[^a-zA-Z0-9-_]+/g, '_').slice(0, 36)
  downloadBlob(`DFCA-Import-2013-${slug}.pdf`, new Blob([new Uint8Array(bytes)], { type: 'application/pdf' }))
}
