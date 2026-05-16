import { PDFDocument, StandardFonts, rgb, degrees, type PDFPage, type PDFFont } from 'pdf-lib'

function stripDataUrlPng(b64OrDataUrl: string): Uint8Array {
  const raw = b64OrDataUrl.includes(',') ? b64OrDataUrl.split(',')[1]! : b64OrDataUrl
  const bin = atob(raw)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

function wrapLines(text: string, maxChars: number): string[] {
  const lines: string[] = []
  for (const para of text.split(/\n+/)) {
    let rest = para.trim()
    while (rest.length > 0) {
      if (rest.length <= maxChars) {
        lines.push(rest)
        break
      }
      let cut = rest.lastIndexOf(' ', maxChars)
      if (cut < maxChars * 0.5) cut = maxChars
      lines.push(rest.slice(0, cut).trimEnd())
      rest = rest.slice(cut).trimStart()
    }
    if (para === '') lines.push('')
  }
  return lines.length ? lines : ['']
}

function drawDiagonalWatermark(page: PDFPage, font: PDFFont, lines: string[]) {
  const { width, height } = page.getSize()
  const size = 13
  const colStep = 220
  const rowStep = 100
  for (const line of lines) {
    for (let x = -height; x < width + height; x += colStep) {
      for (let y = -width; y < height + width; y += rowStep) {
        page.drawText(line, {
          x,
          y,
          size,
          font,
          color: rgb(0.55, 0.58, 0.62),
          opacity: 0.07,
          rotate: degrees(-34),
        })
      }
    }
  }
}

/** Builds a simple A4 PDF with contract text, embedded signature image, and a tiled diagonal watermark. */
export async function buildSignedContractPdf(params: {
  title: string
  bodyText: string
  signerName: string
  signedAtLabel: string
  signaturePngBase64: string
  /** Shown in the PDF watermark layer (e.g. org + document class). */
  watermarkLines?: string[]
}): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  const page = doc.addPage([595.28, 841.89])
  const font = await doc.embedFont(StandardFonts.Helvetica)
  const fontBold = await doc.embedFont(StandardFonts.HelveticaBold)
  const margin = 48
  let y = 800

  const wm = params.watermarkLines?.length
    ? params.watermarkLines
    : ['HIFE WHOLESALE · SIGNED DOCUMENT · DO NOT ALTER', 'CONTROLLED COPY']
  drawDiagonalWatermark(page, font, wm)

  page.drawText(params.title, {
    x: margin,
    y,
    size: 14,
    font: fontBold,
    color: rgb(0.1, 0.12, 0.18),
  })
  y -= 28

  const bodyLines = wrapLines(params.bodyText.replace(/\r\n/g, '\n'), 92)
  for (const ln of bodyLines) {
    if (y < 200) break
    page.drawText(ln, {
      x: margin,
      y,
      size: 10,
      font,
      color: rgb(0.15, 0.17, 0.22),
      maxWidth: 595 - 2 * margin,
    })
    y -= 12
  }

  y = Math.min(y, 220)
  page.drawText('Signed electronically:', { x: margin, y, size: 10, font: fontBold, color: rgb(0.1, 0.12, 0.18) })
  y -= 14
  page.drawText(`${params.signerName} · ${params.signedAtLabel}`, { x: margin, y, size: 9, font, color: rgb(0.2, 0.22, 0.28) })
  y -= 16

  const pngBytes = stripDataUrlPng(params.signaturePngBase64)
  const img = await doc.embedPng(pngBytes)
  const w = 180
  const scale = w / img.width
  const h = img.height * scale
  page.drawImage(img, { x: margin, y: y - h, width: w, height: h })

  return doc.save()
}
