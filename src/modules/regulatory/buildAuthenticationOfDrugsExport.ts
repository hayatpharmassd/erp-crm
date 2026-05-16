import ExcelJS from 'exceljs'
import type { AuthenticationDrugLine } from '@/lib/regulatoryPipelineTypes'
import { AUTHENTICATION_OF_DRUGS_COLUMNS } from '@/lib/regulatoryPipelineTypes'

export type AuthenticationExportMeta = {
  importerName?: string
  shipmentReference?: string
  portOfEntry?: string
}

function downloadBlob(filename: string, blob: Blob) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}

/**
 * Builds the DFCA «Authentication of Drugs» 9-column certificate table.
 * Layout matches the standard MoH import authentication Word form (open in Excel or Word).
 */
export async function buildAuthenticationOfDrugsExport(
  lines: AuthenticationDrugLine[],
  meta: AuthenticationExportMeta = {},
): Promise<void> {
  const wb = new ExcelJS.Workbook()
  const ws = wb.addWorksheet('Authentication of Drugs', {
    views: [{ state: 'frozen', ySplit: 8 }],
  })

  ws.mergeCells('A1:I1')
  ws.getCell('A1').value = 'REPUBLIC OF SOUTH SUDAN'
  ws.getCell('A1').font = { bold: true, size: 12 }
  ws.getCell('A1').alignment = { horizontal: 'center' }

  ws.mergeCells('A2:I2')
  ws.getCell('A2').value = 'MINISTRY OF HEALTH — DRUG AND FOOD CONTROL AUTHORITY (DFCA)'
  ws.getCell('A2').font = { bold: true, size: 11 }
  ws.getCell('A2').alignment = { horizontal: 'center' }

  ws.mergeCells('A3:I3')
  ws.getCell('A3').value = 'AUTHENTICATION OF DRUGS (IMPORT CERTIFICATE)'
  ws.getCell('A3').font = { bold: true, size: 11, underline: true }
  ws.getCell('A3').alignment = { horizontal: 'center' }

  ws.getCell('A5').value = 'Importer / Consignee:'
  ws.getCell('B5').value = meta.importerName ?? 'Hayat Pharma Co. Ltd.'
  ws.getCell('E5').value = 'Shipment ref:'
  ws.getCell('F5').value = meta.shipmentReference ?? '—'
  ws.getCell('A6').value = 'Port of entry:'
  ws.getCell('B6').value = meta.portOfEntry ?? 'Juba / Nimule'
  ws.getCell('E6').value = 'Date:'
  ws.getCell('F6').value = new Date().toLocaleDateString('en-GB')

  const headerRow = 8
  AUTHENTICATION_OF_DRUGS_COLUMNS.forEach((label, i) => {
    const cell = ws.getCell(headerRow, i + 1)
    cell.value = label
    cell.font = { bold: true, size: 9 }
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FFE8EEF4' },
    }
    cell.border = {
      top: { style: 'thin' },
      left: { style: 'thin' },
      bottom: { style: 'thin' },
      right: { style: 'thin' },
    }
    cell.alignment = { wrapText: true, vertical: 'middle' }
  })

  const colWidths = [6, 22, 24, 20, 14, 12, 28, 14, 12]
  colWidths.forEach((w, i) => {
    ws.getColumn(i + 1).width = w
  })

  lines.forEach((line, idx) => {
    const r = headerRow + 1 + idx
    const values = [
      line.serialNo,
      line.brandName,
      line.genericName,
      line.dosageFormStrength,
      line.batchNumber,
      line.expiryDate,
      line.manufacturer,
      line.countryOfOrigin,
      line.quantitySupplied,
    ]
    values.forEach((v, i) => {
      const cell = ws.getCell(r, i + 1)
      cell.value = v
      cell.font = { size: 9 }
      cell.border = {
        top: { style: 'thin' },
        left: { style: 'thin' },
        bottom: { style: 'thin' },
        right: { style: 'thin' },
      }
      cell.alignment = { wrapText: true, vertical: 'top' }
    })
  })

  const certRow = headerRow + lines.length + 3
  ws.mergeCells(`A${certRow}:I${certRow + 2}`)
  ws.getCell(`A${certRow}`).value =
    'I certify that the pharmaceutical products listed above are authentic, properly labelled, and intended for import into South Sudan in accordance with DFCA requirements.'
  ws.getCell(`A${certRow}`).alignment = { wrapText: true }

  ws.getCell(`A${certRow + 4}`).value = 'Authorized signatory: _________________________'
  ws.getCell(`E${certRow + 4}`).value = 'Official stamp: _________________________'
  ws.getCell(`A${certRow + 5}`).value = 'Date: _________________________'

  const buffer = await wb.xlsx.writeBuffer()
  const slug = (meta.shipmentReference ?? 'shipment').replace(/[^a-zA-Z0-9-_]+/g, '_').slice(0, 32)
  downloadBlob(
    `DFCA-Authentication-of-Drugs-${slug}.xlsx`,
    new Blob([buffer], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    }),
  )
}
