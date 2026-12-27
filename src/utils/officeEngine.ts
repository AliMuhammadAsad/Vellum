import JSZip from 'jszip'
import { PDFDocument, rgb } from 'pdf-lib'
import { escapeHtml } from './docEngine'
import { openPdfDocument } from './pdfEngine'
import { embedSmartPdfFonts, preparePdfDrawText } from './pdfUnicodeFont'

export interface TablePdfOptions {
  title?: string
  pageSize: 'A4' | 'Letter' | 'Legal' | 'A3'
  orientation: 'landscape' | 'portrait'
  fontSize: number
  columnMode: 'auto' | 'equal' | 'custom'
  includedColumns?: boolean[]
  columnWeights?: number[]
  showGridlines: boolean
  zebraStriping: boolean
  repeatHeader: boolean
  showPageNumbers: boolean
  marginPt?: number
}

export interface SpreadsheetSheet {
  name: string
  rows: string[][]
}

export interface PptxSlide {
  slideNumber: number
  title: string
  lines: string[]
}

export interface ParsedPptx {
  fileName: string
  slides: PptxSlide[]
  mediaImages: { name: string; dataUrl: string; blob: Blob }[]
  mediaZipBlob: Blob | null
}

const MAX_XLSX_COLS = 1024
const MAX_XLSX_ROWS = 50_000
const MAX_OFFICE_DECOMPRESSED = 128 * 1024 * 1024 // 128 MB

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = ''
  const chunk = 0x8000
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk))
  }
  return btoa(binary)
}

function colRefToIndex(ref: string): number {
  const letters = ref.replace(/\d+/g, '').toUpperCase()
  if (!letters || letters.length > 3) return -1
  let idx = 0
  for (let i = 0; i < letters.length; i++) {
    const code = letters.charCodeAt(i) - 64
    if (code < 1 || code > 26) return -1
    idx = idx * 26 + code
  }
  const zeroBased = idx - 1
  return zeroBased >= 0 && zeroBased < MAX_XLSX_COLS ? zeroBased : -1
}

function indexToColRef(index: number): string {
  let col = ''
  let n = index + 1
  while (n > 0) {
    const rem = (n - 1) % 26
    col = String.fromCharCode(65 + rem) + col
    n = Math.floor((n - 1) / 26)
  }
  return col
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

/**
 * RFC 4180 CSV / TSV parser.
 */
export function parseCsvText(text: string, delimiter?: string): string[][] {
  const clean = text.replace(/^\uFEFF/, '')
  const sep =
    delimiter ||
    (clean.split('\n')[0]?.includes('\t') && !clean.split('\n')[0]?.includes(',') ? '\t' : ',')
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let inQuotes = false

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i]
    if (inQuotes) {
      if (ch === '"' && clean[i + 1] === '"') {
        cell += '"'
        i++
      } else if (ch === '"') {
        inQuotes = false
      } else {
        cell += ch
      }
    } else if (ch === '"') {
      inQuotes = true
    } else if (ch === sep) {
      row.push(cell)
      cell = ''
    } else if (ch === '\r' && clean[i + 1] === '\n') {
      row.push(cell)
      rows.push(row)
      row = []
      cell = ''
      i++
    } else if (ch === '\n' || ch === '\r') {
      row.push(cell)
      rows.push(row)
      row = []
      cell = ''
    } else {
      cell += ch
    }
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell)
    rows.push(row)
  }
  return rows.filter((r) => r.some((c) => c.trim() !== ''))
}

export function rowsToCsv(rows: string[][]): string {
  return rows
    .map((row) =>
      row
        .map((cell) => {
          const s = String(cell ?? '')
          return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
        })
        .join(','),
    )
    .join('\r\n')
}

/**
 * Parses an Excel (.xlsx) workbook locally using JSZip + DOMParser (0 extra deps).
 */
export async function parseXlsxFile(file: File): Promise<SpreadsheetSheet[]> {
  const zip = await JSZip.loadAsync(await file.arrayBuffer())
  const parser = new DOMParser()
  let totalDecompressed = 0

  const readBoundedText = async (entry: JSZip.JSZipObject): Promise<string> => {
    const text = await entry.async('text')
    totalDecompressed += text.length * 2
    if (totalDecompressed > MAX_OFFICE_DECOMPRESSED) {
      throw new Error('Spreadsheet exceeds the 128 MB safe decompression limit.')
    }
    return text
  }

  // 1. Shared strings table
  const sharedStrings: string[] = []
  const ssFile = zip.file('xl/sharedStrings.xml')
  if (ssFile) {
    const ssDoc = parser.parseFromString(await readBoundedText(ssFile), 'application/xml')
    Array.from(ssDoc.getElementsByTagNameNS('*', 'si')).forEach((si) => {
      const texts = Array.from(si.getElementsByTagNameNS('*', 't')).map((t) => t.textContent || '')
      sharedStrings.push(texts.join(''))
    })
  }

  // 2. Sheet names from xl/workbook.xml
  const sheetNames: string[] = []
  const wbFile = zip.file('xl/workbook.xml')
  if (wbFile) {
    const wbDoc = parser.parseFromString(await readBoundedText(wbFile), 'application/xml')
    Array.from(wbDoc.getElementsByTagNameNS('*', 'sheet')).forEach((el, idx) => {
      sheetNames.push(el.getAttribute('name') || `Sheet ${idx + 1}`)
    })
  }

  // 3. Locate worksheet XML files in order
  const sheetPaths = Object.keys(zip.files)
    .filter((p) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(p))
    .sort((a, b) => {
      const na = parseInt(a.match(/\d+/)?.[0] || '0', 10)
      const nb = parseInt(b.match(/\d+/)?.[0] || '0', 10)
      return na - nb
    })

  if (!sheetPaths.length) {
    throw new Error('No worksheets found inside this .xlsx file.')
  }

  const sheets: SpreadsheetSheet[] = []
  for (let sIdx = 0; sIdx < sheetPaths.length; sIdx++) {
    const xml = await readBoundedText(zip.file(sheetPaths[sIdx])!)
    const doc = parser.parseFromString(xml, 'application/xml')
    const rowEls = Array.from(doc.getElementsByTagNameNS('*', 'row'))
    const rows: string[][] = []

    for (const rowEl of rowEls) {
      if (rows.length >= MAX_XLSX_ROWS) break
      const cellEls = Array.from(rowEl.getElementsByTagNameNS('*', 'c'))
      const rowArr: string[] = []
      for (const cellEl of cellEls) {
        const ref = cellEl.getAttribute('r') || ''
        const colIdx = ref ? colRefToIndex(ref) : rowArr.length
        if (colIdx < 0 || colIdx >= MAX_XLSX_COLS) continue
        const type = cellEl.getAttribute('t') || ''
        let val = ''

        if (type === 's') {
          const idxStr = cellEl.getElementsByTagNameNS('*', 'v')[0]?.textContent || ''
          val = sharedStrings[parseInt(idxStr, 10)] ?? ''
        } else if (type === 'inlineStr') {
          val = Array.from(cellEl.getElementsByTagNameNS('*', 't'))
            .map((t) => t.textContent || '')
            .join('')
        } else if (type === 'b') {
          val = cellEl.getElementsByTagNameNS('*', 'v')[0]?.textContent === '1' ? 'TRUE' : 'FALSE'
        } else {
          val = cellEl.getElementsByTagNameNS('*', 'v')[0]?.textContent || ''
        }
        while (rowArr.length < colIdx) rowArr.push('')
        rowArr[colIdx] = val
      }
      if (rowArr.some((c) => c.trim() !== '')) rows.push(rowArr)
    }

    sheets.push({
      name: sheetNames[sIdx] || `Sheet ${sIdx + 1}`,
      rows,
    })
  }

  return sheets
}

/**
 * Generates a valid Office Open XML (.xlsx) workbook Blob from sheets.
 */
export async function buildXlsxBlob(sheets: SpreadsheetSheet[]): Promise<Blob> {
  const zip = new JSZip()
  const safeSheets = sheets.length ? sheets : [{ name: 'Sheet1', rows: [['']] }]

  const contentTypesOverrides = safeSheets
    .map(
      (_, i) =>
        `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`,
    )
    .join('\n  ')

  zip.file(
    '[Content_Types].xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  ${contentTypesOverrides}
</Types>`,
  )

  zip.file(
    '_rels/.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`,
  )

  const sheetDefs = safeSheets
    .map(
      (s, i) =>
        `<sheet name="${escapeXml(s.name.slice(0, 31) || `Sheet${i + 1}`)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`,
    )
    .join('\n    ')

  zip.file(
    'xl/workbook.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>
    ${sheetDefs}
  </sheets>
</workbook>`,
  )

  const wbRels = safeSheets
    .map(
      (_, i) =>
        `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`,
    )
    .join('\n  ')

  zip.file(
    'xl/_rels/workbook.xml.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  ${wbRels}
</Relationships>`,
  )

  safeSheets.forEach((sheet, sIdx) => {
    const rowsXml = sheet.rows
      .map((row, rIdx) => {
        const rowNum = rIdx + 1
        const cellsXml = row
          .map((val, cIdx) => {
            const ref = `${indexToColRef(cIdx)}${rowNum}`
            const str = String(val ?? '')
            if (str !== '' && /^-?\d+(\.\d+)?$/.test(str.trim())) {
              return `<c r="${ref}"><v>${str.trim()}</v></c>`
            }
            return `<c r="${ref}" t="inlineStr"><is><t>${escapeXml(str)}</t></is></c>`
          })
          .join('')
        return `<row r="${rowNum}">${cellsXml}</row>`
      })
      .join('\n    ')

    zip.file(
      `xl/worksheets/sheet${sIdx + 1}.xml`,
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <sheetData>
    ${rowsXml}
  </sheetData>
</worksheet>`,
    )
  })

  return zip.generateAsync({
    type: 'blob',
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  })
}

export function rowsToJson(rows: string[][]): string {
  if (!rows.length) return '[]'
  const headers = rows[0].map((h, i) => h.trim() || `column_${i + 1}`)
  const records = rows.slice(1).map((row) => {
    const obj: Record<string, string> = {}
    headers.forEach((h, i) => {
      obj[h] = row[i] ?? ''
    })
    return obj
  })
  return JSON.stringify(records, null, 2)
}

export function rowsToMarkdownTable(rows: string[][]): string {
  if (!rows.length) return ''
  const colCount = Math.max(...rows.map((r) => r.length), 1)
  const pad = (r: string[]) =>
    Array.from({ length: colCount }, (_, i) => (r[i] ?? '').replace(/\|/g, '\\|').replace(/\n/g, ' '))
  const header = `| ${pad(rows[0]).join(' | ')} |`
  const sep = `| ${Array(colCount).fill('---').join(' | ')} |`
  const body = rows
    .slice(1)
    .map((r) => `| ${pad(r).join(' | ')} |`)
    .join('\n')
  return `${header}\n${sep}${body ? `\n${body}` : ''}`
}

export function rowsToHtmlTable(rows: string[][], title?: string): string {
  if (!rows.length) return '<p>Empty table</p>'
  const colCount = Math.max(...rows.map((r) => r.length), 1)
  const ths = Array.from({ length: colCount }, (_, i) => `<th>${escapeHtml(rows[0][i] ?? '')}</th>`).join('')
  const bodyRows = rows
    .slice(1)
    .map(
      (r) =>
        `<tr>${Array.from({ length: colCount }, (_, i) => `<td>${escapeHtml(r[i] ?? '')}</td>`).join('')}</tr>`,
    )
    .join('\n')
  const heading = title ? `<h1>${escapeHtml(title)}</h1>\n` : ''
  return `${heading}<table><thead><tr>${ths}</tr></thead><tbody>${bodyRows}</tbody></table>`
}

/**
 * Renders spreadsheet rows into a real vector PDF table with borders, wrapped cells,
 * repeating headers, orientation/page-size controls, and customizable column widths.
 */
export async function rowsToPdfBytes(
  rows: string[][],
  optionsOrTitle?: string | TablePdfOptions,
): Promise<Uint8Array> {
  const opts: TablePdfOptions =
    typeof optionsOrTitle === 'string' || !optionsOrTitle
      ? {
          title: typeof optionsOrTitle === 'string' ? optionsOrTitle : undefined,
          pageSize: 'A4',
          orientation: 'landscape',
          fontSize: 9,
          columnMode: 'auto',
          showGridlines: true,
          zebraStriping: true,
          repeatHeader: true,
          showPageNumbers: true,
          marginPt: 36,
        }
      : optionsOrTitle

  const sampleText = `${opts.title || ''} ${rows.slice(0, 120).map((r) => r.join(' ')).join(' ')}`
  const pdf = await PDFDocument.create()
  const smart = await embedSmartPdfFonts(pdf, sampleText)
  const fontRegular = smart.regular
  const fontBold = smart.bold

  const pageDims: Record<TablePdfOptions['pageSize'], { w: number; h: number }> = {
    A4: { w: 595.28, h: 841.89 },
    Letter: { w: 612, h: 792 },
    Legal: { w: 612, h: 1008 },
    A3: { w: 841.89, h: 1190.55 },
  }
  const base = pageDims[opts.pageSize]
  const pageW = opts.orientation === 'landscape' ? base.h : base.w
  const pageH = opts.orientation === 'landscape' ? base.w : base.h
  const margin = opts.marginPt ?? 36
  const tableW = pageW - margin * 2
  const fontSize = Math.max(6, Math.min(14, opts.fontSize || 9))
  const cellPadX = 5
  const cellPadY = 4
  const lineH = fontSize * 1.32

  const rawColCount = Math.max(...rows.map((r) => r.length), 1)
  const activeIndices: number[] = []
  for (let c = 0; c < rawColCount; c++) {
    if (!opts.includedColumns || opts.includedColumns[c] !== false) {
      activeIndices.push(c)
    }
  }
  if (!activeIndices.length) activeIndices.push(0)

  const filteredRows = rows.map((r) =>
    activeIndices.map((idx) => preparePdfDrawText(String(r[idx] ?? ''), smart.isUnicode)),
  )
  const colCount = activeIndices.length

  // Compute column widths
  let weights: number[]
  if (opts.columnMode === 'custom' && opts.columnWeights?.length) {
    weights = activeIndices.map((idx) => Math.max(0.4, opts.columnWeights![idx] ?? 1))
  } else if (opts.columnMode === 'equal') {
    weights = Array(colCount).fill(1)
  } else {
    // Auto-fit: measure sample text width across first 80 rows
    const sample = filteredRows.slice(0, 80)
    weights = Array.from({ length: colCount }, (_, c) => {
      let maxW = 36
      for (const r of sample) {
        const w = fontRegular.widthOfTextAtSize((r[c] || '').slice(0, 60), fontSize) + cellPadX * 2
        if (w > maxW) maxW = w
      }
      return Math.min(260, maxW)
    })
  }
  const weightSum = weights.reduce((a, b) => a + b, 0) || 1
  const colWidths = weights.map((w) => (w / weightSum) * tableW)

  const wrapCell = (text: string, maxW: number, font: typeof fontRegular): string[] => {
    const avail = Math.max(12, maxW - cellPadX * 2)
    const words = text.split(/\s+/).filter(Boolean)
    if (!words.length) return ['']
    const lines: string[] = []
    let cur = ''
    for (const word of words) {
      const test = cur ? `${cur} ${word}` : word
      if (font.widthOfTextAtSize(test, fontSize) <= avail) {
        cur = test
      } else {
        if (cur) lines.push(cur)
        // Truncate single overly long token via binary search (O(log N))
        if (font.widthOfTextAtSize(word, fontSize) > avail) {
          let lo = 1
          let hi = Math.min(word.length, 512)
          while (lo < hi) {
            const mid = Math.ceil((lo + hi) / 2)
            if (font.widthOfTextAtSize(`${word.slice(0, mid)}..`, fontSize) <= avail) {
              lo = mid
            } else {
              hi = mid - 1
            }
          }
          cur = lo < word.length ? `${word.slice(0, lo)}..` : word.slice(0, lo)
        } else {
          cur = word
        }
      }
    }
    if (cur) lines.push(cur)
    return lines
  }

  let page = pdf.addPage([pageW, pageH])
  let cursorY = pageH - margin

  if (opts.title?.trim()) {
    const cleanTitle = preparePdfDrawText(opts.title.trim(), smart.isUnicode)
    page.drawText(cleanTitle, {
      x: margin,
      y: cursorY - 14,
      size: 14,
      font: fontBold,
      color: rgb(0.06, 0.09, 0.16),
    })
    cursorY -= 26
  }

  const headerRow = filteredRows[0] || []
  const bodyRows = filteredRows.slice(1)

  const drawRow = (cells: string[], isHeader: boolean, rowIndex: number) => {
    const font = isHeader ? fontBold : fontRegular
    const wrappedPerCol = cells.map((c, i) => wrapCell(c, colWidths[i], font))
    const maxLines = Math.max(...wrappedPerCol.map((l) => l.length), 1)
    const rowH = maxLines * lineH + cellPadY * 2

    if (cursorY - rowH < margin + 18) {
      page = pdf.addPage([pageW, pageH])
      cursorY = pageH - margin
      if (!isHeader && opts.repeatHeader && headerRow.length) {
        drawRow(headerRow, true, -1)
      }
    }

    const rowBottomY = cursorY - rowH

    // Background fill
    if (isHeader) {
      page.drawRectangle({
        x: margin,
        y: rowBottomY,
        width: tableW,
        height: rowH,
        color: rgb(0.93, 0.95, 0.98),
      })
    } else if (opts.zebraStriping && rowIndex % 2 === 1) {
      page.drawRectangle({
        x: margin,
        y: rowBottomY,
        width: tableW,
        height: rowH,
        color: rgb(0.98, 0.985, 0.995),
      })
    }

    // Cell text & borders
    let x = margin
    for (let c = 0; c < colCount; c++) {
      const cw = colWidths[c]
      const lines = wrappedPerCol[c]
      lines.forEach((line, lIdx) => {
        page.drawText(line, {
          x: x + cellPadX,
          y: cursorY - cellPadY - fontSize - lIdx * lineH + 1.5,
          size: fontSize,
          font,
          color: isHeader ? rgb(0.06, 0.09, 0.16) : rgb(0.18, 0.22, 0.3),
        })
      })

      if (opts.showGridlines) {
        page.drawRectangle({
          x,
          y: rowBottomY,
          width: cw,
          height: rowH,
          borderColor: isHeader ? rgb(0.75, 0.8, 0.88) : rgb(0.86, 0.89, 0.93),
          borderWidth: 0.5,
        })
      }
      x += cw
    }

    cursorY = rowBottomY
  }

  if (headerRow.length) drawRow(headerRow, true, -1)
  bodyRows.forEach((r, idx) => drawRow(r, false, idx))

  if (opts.showPageNumbers) {
    const pages = pdf.getPages()
    pages.forEach((p, idx) => {
      const label = `Page ${idx + 1} of ${pages.length}`
      const w = fontRegular.widthOfTextAtSize(label, 8.5)
      p.drawText(label, {
        x: pageW / 2 - w / 2,
        y: 16,
        size: 8.5,
        font: fontRegular,
        color: rgb(0.45, 0.5, 0.58),
      })
    })
  }

  return pdf.save()
}

/**
 * Exports all sheets of a workbook into one multi-section formatted PDF.
 */
export async function sheetsToPdfBytes(
  sheets: SpreadsheetSheet[],
  options: TablePdfOptions,
): Promise<Uint8Array> {
  const nonEmpty = sheets.filter((s) => s.rows.length > 0)
  if (!nonEmpty.length) return rowsToPdfBytes([['']], options)
  if (nonEmpty.length === 1) {
    return rowsToPdfBytes(nonEmpty[0].rows, { ...options, title: options.title || nonEmpty[0].name })
  }

  const merged = await PDFDocument.create()
  for (const sheet of nonEmpty) {
    const partBytes = await rowsToPdfBytes(sheet.rows, {
      ...options,
      title: `${options.title ? `${options.title} - ` : ''}${sheet.name}`,
      includedColumns: undefined,
      columnWeights: undefined,
    })
    const partDoc = await PDFDocument.load(partBytes)
    const copied = await merged.copyPages(partDoc, partDoc.getPageIndices())
    copied.forEach((p) => merged.addPage(p))
  }
  return merged.save()
}

/**
 * Extracts structured table rows from a PDF by clustering text items by Y line and X gaps.
 */
export async function extractTableRowsFromPdf(file: File): Promise<string[][]> {
  const { pdf, destroy } = await openPdfDocument(await file.arrayBuffer())
  const allRows: string[][] = []

  try {
    for (let p = 1; p <= pdf.numPages; p++) {
      const page = await pdf.getPage(p)
      const content = await page.getTextContent()
      page.cleanup()
      const items = (
        content.items as Array<{ str: string; transform: number[]; width?: number }>
      ).filter((it) => it.str && it.str.trim())

      // Group items onto rows by Y coordinate
      const lineMap = new Map<number, { x: number; text: string }[]>()
      for (const it of items) {
        const yKey = Math.round(it.transform[5] / 4) * 4
        const x = it.transform[4]
        const list = lineMap.get(yKey) || []
        list.push({ x, text: it.str.trim() })
        lineMap.set(yKey, list)
      }

      const sortedYs = Array.from(lineMap.keys()).sort((a, b) => b - a)
      for (const y of sortedYs) {
        const lineItems = lineMap.get(y)!.sort((a, b) => a.x - b.x)
        const cells: string[] = []
        let prevX: number | null = null
        for (const entry of lineItems) {
          if (prevX !== null && entry.x - prevX < 18 && cells.length > 0) {
            cells[cells.length - 1] += ` ${entry.text}`
          } else {
            cells.push(entry.text)
          }
          prevX = entry.x + entry.text.length * 4.5
        }
        if (cells.length) allRows.push(cells)
      }
    }
  } finally {
    await destroy()
  }

  return allRows
}

/**
 * Parses a PowerPoint (.pptx) presentation locally into slides + extracted media images.
 */
export async function parsePptxFile(file: File): Promise<ParsedPptx> {
  const zip = await JSZip.loadAsync(await file.arrayBuffer())
  const parser = new DOMParser()

  const slidePaths = Object.keys(zip.files)
    .filter((p) => /^ppt\/slides\/slide\d+\.xml$/i.test(p))
    .sort((a, b) => {
      const na = parseInt(a.match(/\d+/)?.[0] || '0', 10)
      const nb = parseInt(b.match(/\d+/)?.[0] || '0', 10)
      return na - nb
    })

  if (!slidePaths.length) {
    throw new Error('No slides found in this PowerPoint (.pptx) file.')
  }

  const slides: PptxSlide[] = []
  let totalDecompressed = 0
  for (let i = 0; i < slidePaths.length; i++) {
    const xml = await zip.file(slidePaths[i])!.async('text')
    totalDecompressed += xml.length * 2
    if (totalDecompressed > MAX_OFFICE_DECOMPRESSED) {
      throw new Error('PowerPoint file exceeds the 128 MB safe decompression limit.')
    }
    const doc = parser.parseFromString(xml, 'application/xml')
    const paragraphs = Array.from(doc.getElementsByTagNameNS('*', 'p'))
      .map((p) =>
        Array.from(p.getElementsByTagNameNS('*', 't'))
          .map((t) => t.textContent || '')
          .join('')
          .trim(),
      )
      .filter(Boolean)

    slides.push({
      slideNumber: i + 1,
      title: paragraphs[0] || `Slide ${i + 1}`,
      lines: paragraphs.slice(1),
    })
  }

  // Extract embedded media images (ppt/media/*) in a single pass
  const mediaPaths = Object.keys(zip.files).filter((p) =>
    /^ppt\/media\/.+\.(png|jpe?g|webp|gif|bmp)$/i.test(p),
  )
  const mediaImages: { name: string; dataUrl: string; blob: Blob }[] = []
  let mediaZipBlob: Blob | null = null

  if (mediaPaths.length) {
    const outZip = new JSZip()
    for (const mp of mediaPaths) {
      const name = mp.split('/').pop() || 'slide_image.png'
      const lower = name.toLowerCase()
      const mime = lower.endsWith('.png')
        ? 'image/png'
        : lower.endsWith('.webp')
          ? 'image/webp'
          : lower.endsWith('.gif')
            ? 'image/gif'
            : 'image/jpeg'
      const bytes = await zip.file(mp)!.async('uint8array')
      totalDecompressed += bytes.byteLength
      if (totalDecompressed > MAX_OFFICE_DECOMPRESSED) {
        throw new Error('PowerPoint media exceeds the 128 MB safe extraction limit.')
      }
      const blob = new Blob([bytes.slice()], { type: mime })
      mediaImages.push({ name, dataUrl: `data:${mime};base64,${uint8ToBase64(bytes)}`, blob })
      outZip.file(name, blob)
    }
    mediaZipBlob = await outZip.generateAsync({ type: 'blob' })
  }

  return { fileName: file.name, slides, mediaImages, mediaZipBlob }
}

export function pptxToMarkdown(pptx: ParsedPptx): string {
  return pptx.slides
    .map((s) => {
      const body = s.lines.map((l) => `- ${l}`).join('\n')
      return `## Slide ${s.slideNumber}: ${s.title}${body ? `\n\n${body}` : ''}`
    })
    .join('\n\n---\n\n')
}
