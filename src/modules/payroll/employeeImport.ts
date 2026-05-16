import { downloadCSV } from '../../lib/utils'
import type { Currency } from '../../types'
import type { EmployeeInput } from './useAddEmployee'

/** Template column order (human-readable). */
export const PAYROLL_EMPLOYEE_TEMPLATE_HEADERS = [
  'Full Name',
  'Position',
  'Department',
  'Currency',
  'Salary USD',
  'Salary SSP',
  'Hire Date',
  'Phone',
  'Email',
  'Tax %',
  'Other Deduction',
  'Other Deduction Label',
] as const

const EXAMPLE_ROW: string[] = [
  'Jane Doe',
  'Accountant',
  'Finance',
  'USD',
  '1200',
  '0',
  '2024-01-15',
  '+211900000000',
  'jane@example.com',
  '5',
  '50',
  'NHIF',
]

export const MAX_EMPLOYEE_IMPORT_FILE_BYTES = 2 * 1024 * 1024
const MAX_EMPLOYEE_IMPORT_ROWS = 1_000
const MAX_EMPLOYEE_IMPORT_COLUMNS = 50
const MAX_EMPLOYEE_IMPORT_CELLS = MAX_EMPLOYEE_IMPORT_ROWS * MAX_EMPLOYEE_IMPORT_COLUMNS
const REQUIRED_EMPLOYEE_IMPORT_FIELDS: (keyof EmployeeInput)[] = ['full_name']

/** Map normalized header text → EmployeeInput key. */
const HEADER_TO_FIELD: Record<string, keyof EmployeeInput | null> = {
  'full name': 'full_name',
  name: 'full_name',
  'employee name': 'full_name',
  position: 'position',
  title: 'position',
  department: 'department',
  dept: 'department',
  currency: 'currency',
  'salary usd': 'salary_usd',
  salary_usd: 'salary_usd',
  'usd salary': 'salary_usd',
  'salary ssp': 'salary_ssp',
  salary_ssp: 'salary_ssp',
  'ssp salary': 'salary_ssp',
  'hire date': 'hire_date',
  hire_date: 'hire_date',
  'start date': 'hire_date',
  phone: 'phone',
  mobile: 'phone',
  email: 'email',
  'tax %': 'tax_percentage',
  tax: 'tax_percentage',
  tax_percentage: 'tax_percentage',
  'tax percent': 'tax_percentage',
  'other deduction': 'other_deductions',
  other_deductions: 'other_deductions',
  'other deduction amount': 'other_deductions',
  'other deduction label': 'other_deductions_label',
  other_deductions_label: 'other_deductions_label',
  'deduction label': 'other_deductions_label',
}

export function downloadPayrollEmployeeTemplateCsv(): void {
  downloadCSV('payroll-staff-template.csv', [...PAYROLL_EMPLOYEE_TEMPLATE_HEADERS], [EXAMPLE_ROW])
}

export async function downloadPayrollEmployeeTemplateXlsx(): Promise<void> {
  const ExcelJS = await import('exceljs')
  const workbook = new ExcelJS.Workbook()
  const worksheet = workbook.addWorksheet('Staff')
  worksheet.addRow([...PAYROLL_EMPLOYEE_TEMPLATE_HEADERS])
  worksheet.addRow(EXAMPLE_ROW)
  worksheet.columns = PAYROLL_EMPLOYEE_TEMPLATE_HEADERS.map(() => ({ width: 18 }))
  const buffer = await workbook.xlsx.writeBuffer()
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = 'payroll-staff-template.xlsx'
  a.click()
  URL.revokeObjectURL(url)
}

function parseCSVLine(line: string): string[] {
  const result: string[] = []
  let current = ''
  let inQuotes = false
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"'
        i++
      } else inQuotes = !inQuotes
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

function splitCSV(text: string): string[][] {
  const lines = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim().split('\n')
  return lines.filter((l) => l.trim()).map((line) => parseCSVLine(line).map((c) => c.replace(/^"|"$/g, '')))
}

/** Approximate Excel serial → YYYY-MM-DD (1900-based). */
function excelSerialToYMD(serial: number): string | null {
  if (!Number.isFinite(serial) || serial < 1 || serial > 800_000) return null
  const epochMs = Date.UTC(1899, 11, 30)
  const ms = epochMs + Math.round(serial * 86400_000)
  const d = new Date(ms)
  if (Number.isNaN(d.getTime())) return null
  return d.toISOString().slice(0, 10)
}

export function normalizeHireDate(raw: unknown): string | undefined {
  if (raw instanceof Date) {
    if (Number.isNaN(raw.getTime())) return undefined
    return raw.toISOString().slice(0, 10)
  }
  if (raw === '' || raw == null) return undefined
  if (typeof raw === 'number') {
    const fromSerial = excelSerialToYMD(raw)
    if (fromSerial) return fromSerial
    return undefined
  }
  const s = String(raw).trim()
  if (!s) return undefined
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s
  const dmY = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/)
  if (dmY) {
    const [, d, m, y] = dmY
    const year = y.length === 2 ? `20${y}` : y
    return `${year}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`
  }
  const parsed = new Date(s)
  if (!Number.isNaN(parsed.getTime())) return parsed.toISOString().split('T')[0]
  return undefined
}

function parseNum(raw: unknown, fallback = 0): number {
  if (raw === '' || raw == null) return fallback
  if (raw instanceof Date) return fallback
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : fallback
  const n = parseFloat(String(raw).replace(/,/g, '').trim())
  return Number.isFinite(n) ? n : fallback
}

function parseCurrency(raw: unknown): Currency {
  const u = String(raw ?? '').trim().toUpperCase()
  return u === 'SSP' ? 'SSP' : 'USD'
}

export interface ParsedEmployeeRow {
  rowIndex: number
  input: EmployeeInput | null
  errors: string[]
}

function rowToEmployee(row: Record<string, unknown>, rowIndex: number): ParsedEmployeeRow {
  const errors: string[] = []
  const full_name = String(row.full_name ?? '').trim()
  if (!full_name) {
    return { rowIndex, input: null, errors: ['Missing Full Name'] }
  }

  const currency = parseCurrency(row.currency)
  const salary_usd = parseNum(row.salary_usd)
  const salary_ssp = parseNum(row.salary_ssp)
  const tax_percentage = parseNum(row.tax_percentage)
  const other_deductions = parseNum(row.other_deductions)

  if (tax_percentage < 0 || tax_percentage > 100) errors.push('Tax % should be between 0 and 100')

  const input: EmployeeInput = {
    full_name,
    position: String(row.position ?? '').trim() || undefined,
    department: String(row.department ?? '').trim() || undefined,
    salary_usd,
    salary_ssp,
    currency,
    hire_date: normalizeHireDate(row.hire_date),
    phone: String(row.phone ?? '').trim() || undefined,
    email: String(row.email ?? '').trim() || undefined,
    tax_percentage,
    other_deductions,
    other_deductions_label: String(row.other_deductions_label ?? '').trim() || '',
  }

  return { rowIndex, input, errors }
}

/** Build column → field map from header row (normalized keys). */
function mapHeaders(headerCells: string[]): (keyof EmployeeInput | null)[] {
  return headerCells.map((h) => {
    const key = h.toLowerCase().trim().replace(/^"|"$/g, '').replace(/\s+/g, ' ')
    return HEADER_TO_FIELD[key] ?? HEADER_TO_FIELD[key.replace(/[_-]/g, ' ')] ?? null
  })
}

function aoaToObjects(aoa: unknown[][]): ParsedEmployeeRow[] {
  if (aoa.length < 2) return []
  const headerRow = aoa[0]!.map((c) => String(c ?? ''))
  const fieldPerCol = mapHeaders(headerRow)
  const recognizedFields = new Set(fieldPerCol.filter((field): field is keyof EmployeeInput => field != null))
  const missingRequired = REQUIRED_EMPLOYEE_IMPORT_FIELDS.filter((field) => !recognizedFields.has(field))
  if (missingRequired.length > 0) {
    throw new Error('Spreadsheet is missing a recognized Full Name column.')
  }
  const out: ParsedEmployeeRow[] = []
  for (let r = 1; r < aoa.length; r++) {
    const cells = aoa[r] ?? []
    const row: Record<string, unknown> = {}
    let any = false
    fieldPerCol.forEach((field, i) => {
      if (!field) return
      const v = cells[i]
      if (v !== '' && v != null && !(v instanceof Date && Number.isNaN(v.getTime()))) any = true
      row[field] = v
    })
    if (!any) continue
    out.push(rowToEmployee(row, r + 1))
  }
  return out
}

export function parseEmployeeImportCSV(text: string): ParsedEmployeeRow[] {
  if (new Blob([text]).size > MAX_EMPLOYEE_IMPORT_FILE_BYTES) {
    throw new Error('Import file is too large. Maximum size is 2 MB.')
  }
  const aoa = splitCSV(text) as unknown[][]
  validateImportGrid(aoa)
  return aoaToObjects(aoa)
}

export async function parseEmployeeImportExcel(buf: ArrayBuffer): Promise<ParsedEmployeeRow[]> {
  if (buf.byteLength > MAX_EMPLOYEE_IMPORT_FILE_BYTES) {
    throw new Error('Import file is too large. Maximum size is 2 MB.')
  }
  const ExcelJS = await import('exceljs')
  const workbook = new ExcelJS.Workbook()
  await workbook.xlsx.load(buf)
  const worksheet = workbook.worksheets[0]
  if (!worksheet) return []
  const rowCount = worksheet.actualRowCount
  const columnCount = worksheet.actualColumnCount
  if (rowCount > MAX_EMPLOYEE_IMPORT_ROWS) {
    throw new Error(`Spreadsheet has too many rows. Maximum is ${MAX_EMPLOYEE_IMPORT_ROWS}.`)
  }
  if (columnCount > MAX_EMPLOYEE_IMPORT_COLUMNS) {
    throw new Error(`Spreadsheet has too many columns. Maximum is ${MAX_EMPLOYEE_IMPORT_COLUMNS}.`)
  }
  if (rowCount * columnCount > MAX_EMPLOYEE_IMPORT_CELLS) {
    throw new Error(`Spreadsheet has too many cells. Maximum is ${MAX_EMPLOYEE_IMPORT_CELLS}.`)
  }
  const aoa: unknown[][] = []
  worksheet.eachRow({ includeEmpty: false }, (row) => {
    const values: unknown[] = []
    for (let i = 1; i <= columnCount; i++) {
      values.push(excelCellValue(row.getCell(i).value))
    }
    aoa.push(values)
  })
  validateImportGrid(aoa)
  return aoaToObjects(aoa)
}

function excelCellValue(value: import('exceljs').CellValue): unknown {
  if (value == null) return ''
  if (value instanceof Date) return value
  if (typeof value === 'object') {
    if ('result' in value) return value.result ?? ''
    if ('text' in value) return value.text ?? ''
    if ('richText' in value) return value.richText.map((part) => part.text).join('')
    if ('hyperlink' in value && 'text' in value) return value.text ?? value.hyperlink
  }
  return value
}

function validateImportGrid(aoa: unknown[][]): void {
  if (aoa.length > MAX_EMPLOYEE_IMPORT_ROWS) {
    throw new Error(`Import file has too many rows. Maximum is ${MAX_EMPLOYEE_IMPORT_ROWS}.`)
  }
  const maxColumns = aoa.reduce((max, row) => Math.max(max, Array.isArray(row) ? row.length : 0), 0)
  if (maxColumns > MAX_EMPLOYEE_IMPORT_COLUMNS) {
    throw new Error(`Import file has too many columns. Maximum is ${MAX_EMPLOYEE_IMPORT_COLUMNS}.`)
  }
  if (aoa.length * maxColumns > MAX_EMPLOYEE_IMPORT_CELLS) {
    throw new Error(`Import file has too many cells. Maximum is ${MAX_EMPLOYEE_IMPORT_CELLS}.`)
  }
}

export function isRowImportable(p: ParsedEmployeeRow): boolean {
  return p.input != null && p.errors.length === 0
}
