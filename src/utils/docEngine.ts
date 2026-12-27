import DOMPurify from 'dompurify'
import JSZip from 'jszip'
import mammoth from 'mammoth'
import { marked } from 'marked'
import TurndownService from 'turndown'
import hljs from 'highlight.js'
import {
  AlignmentType,
  BorderStyle,
  Document,
  HeadingLevel,
  Packer,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from 'docx'
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib'
import { embedSmartPdfFonts, preparePdfDrawText } from './pdfUnicodeFont'
import { extractStructuredTextFromPdf } from './pdfEngine'
import { readFileAsArrayBuffer } from './formatters'

// Configure marked for GFM + highlight.js
marked.setOptions({
  gfm: true,
  breaks: true,
})

const renderer = new marked.Renderer()
renderer.code = ({ text, lang }) => {
  if (lang?.trim().toLowerCase() === 'mermaid') {
    return `<pre><code class="language-mermaid">${escapeHtml(text)}</code></pre>`
  }
  const language = lang && hljs.getLanguage(lang) ? lang : undefined
  const highlighted = language
    ? hljs.highlight(text, { language }).value
    : hljs.highlightAuto(text).value
  return `<pre><code class="hljs language-${language || 'plaintext'}">${highlighted}</code></pre>`
}
marked.use({ renderer })

export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

/**
 * Strictly sanitize HTML before rendering via dangerouslySetInnerHTML or exporting.
 * Strips scripts, iframes, embeds, SVGs, event handlers, and unsafe URI schemes.
 */
export function sanitizeHtml(html: string): string {
  if (typeof window === 'undefined') return ''
  return DOMPurify.sanitize(html, {
    FORBID_TAGS: ['script', 'iframe', 'object', 'embed', 'svg', 'math', 'form', 'style', 'link', 'meta', 'base'],
    FORBID_ATTR: ['srcdoc', 'formaction'],
    ALLOWED_URI_REGEXP: /^(?:(?:https?|mailto|tel):|data:image\/(?:png|jpeg|jpg|webp|gif);base64,)/i,
  })
}

export function markdownToHtml(markdown: string): string {
  const raw = marked.parse(markdown, { async: false }) as string
  return sanitizeHtml(raw)
}

export function htmlToMarkdown(html: string): string {
  const td = new TurndownService({
    headingStyle: 'atx',
    codeBlockStyle: 'fenced',
    bulletListMarker: '-',
  })

  // Strikethrough
  td.addRule('strikethrough', {
    filter: ['del', 's'],
    replacement: (content) => `~~${content}~~`,
  })

  // Task list items
  td.addRule('taskListItem', {
    filter: (node) =>
      node.nodeName === 'LI' &&
      node.querySelector('input[type="checkbox"]') !== null,
    replacement: (content, node) => {
      const checkbox = (node as HTMLElement).querySelector(
        'input[type="checkbox"]',
      ) as HTMLInputElement | null
      const checked = checkbox?.checked ? 'x' : ' '
      const clean = content.replace(/^\s*\[[ xX]\]\s*/, '').trim()
      return `- [${checked}] ${clean}\n`
    },
  })

  // Simple GFM tables
  td.addRule('table', {
    filter: 'table',
    replacement: (_content, node) => {
      const table = node as HTMLTableElement
      const rows = Array.from(table.querySelectorAll('tr'))
      if (!rows.length) return ''
      const matrix = rows.map((tr) =>
        Array.from(tr.querySelectorAll('th, td')).map((cell) =>
          (cell.textContent || '').replace(/\s+/g, ' ').trim(),
        ),
      )
      const colCount = Math.max(...matrix.map((r) => r.length), 1)
      const pad = (r: string[]) => [...r, ...Array(Math.max(0, colCount - r.length)).fill('')]
      const header = `| ${pad(matrix[0]).join(' | ')} |`
      const sep = `| ${Array(colCount).fill('---').join(' | ')} |`
      const body = matrix
        .slice(1)
        .map((r) => `| ${pad(r).join(' | ')} |`)
        .join('\n')
      return `\n\n${header}\n${sep}${body ? `\n${body}` : ''}\n\n`
    },
  })

  return td.turndown(html)
}

export async function docxToHtml(file: File): Promise<string> {
  const arrayBuffer = await readFileAsArrayBuffer(file)
  const result = await mammoth.convertToHtml({ arrayBuffer })
  return sanitizeHtml(result.value)
}

/**
 * Parses an OpenDocument Text (.odt) file into clean sanitized HTML.
 */
export async function odtToHtml(file: File): Promise<string> {
  const zip = await JSZip.loadAsync(await readFileAsArrayBuffer(file))
  const contentFile = zip.file('content.xml')
  if (!contentFile) throw new Error('Invalid ODT file: missing content.xml')

  const xml = await contentFile.async('text')
  const doc = new DOMParser().parseFromString(xml, 'application/xml')
  const officeText = doc.getElementsByTagNameNS('*', 'text')[0]
  if (!officeText) throw new Error('No document body found in ODT file.')

  const parts: string[] = []
  const walkNode = (el: Element) => {
    const local = el.localName
    if (local === 'h') {
      const level = Math.min(4, Math.max(1, Number(el.getAttribute('text:outline-level')) || 2))
      const txt = (el.textContent || '').trim()
      if (txt) parts.push(`<h${level}>${escapeHtml(txt)}</h${level}>`)
    } else if (local === 'p') {
      const txt = (el.textContent || '').trim()
      if (txt) parts.push(`<p>${escapeHtml(txt)}</p>`)
    } else if (local === 'list') {
      const items = Array.from(el.children)
        .filter((c) => c.localName === 'list-item')
        .map((li) => `<li>${escapeHtml((li.textContent || '').trim())}</li>`)
        .filter((s) => s !== '<li></li>')
      if (items.length) parts.push(`<ul>${items.join('')}</ul>`)
    } else if (local === 'table') {
      const rows = Array.from(el.children)
        .filter((c) => c.localName === 'table-row')
        .map((tr, rIdx) => {
          const cells = Array.from(tr.children)
            .filter((c) => c.localName === 'table-cell')
            .map((cell) => {
              const tag = rIdx === 0 ? 'th' : 'td'
              return `<${tag}>${escapeHtml((cell.textContent || '').trim())}</${tag}>`
            })
            .join('')
          return `<tr>${cells}</tr>`
        })
        .join('')
      if (rows) parts.push(`<table><tbody>${rows}</tbody></table>`)
    } else {
      Array.from(el.children).forEach(walkNode)
    }
  }

  Array.from(officeText.children).forEach(walkNode)
  return sanitizeHtml(parts.join('\n') || '<p></p>')
}

/**
 * Parses a Rich Text Format (.rtf) file into clean sanitized HTML paragraphs.
 */
export function rtfToHtml(rtfText: string): string {
  const skipDestinations = new Set([
    'fonttbl',
    'colortbl',
    'stylesheet',
    'info',
    'pict',
    'object',
    'header',
    'footer',
    'headerl',
    'headerr',
    'footerl',
    'footerr',
    'listtable',
    'listoverridetable',
    'generator',
  ])

  const stack: { skip: boolean }[] = [{ skip: false }]
  let out = ''
  let i = 0
  const len = rtfText.length

  while (i < len) {
    const ch = rtfText[i]
    const curSkip = stack[stack.length - 1]?.skip ?? false

    if (ch === '{') {
      stack.push({ skip: curSkip })
      i++
      continue
    }
    if (ch === '}') {
      if (stack.length > 1) stack.pop()
      i++
      continue
    }
    if (ch === '\r' || ch === '\n') {
      i++
      continue
    }
    if (ch === '\\') {
      i++
      if (i >= len) break
      const next = rtfText[i]
      if (next === '\\' || next === '{' || next === '}') {
        if (!curSkip) out += next
        i++
        continue
      }
      if (next === '~') {
        if (!curSkip) out += ' '
        i++
        continue
      }
      if (next === '*') {
        stack[stack.length - 1].skip = true
        i++
        continue
      }
      if (next === "'") {
        const hex = rtfText.slice(i + 1, i + 3)
        const code = parseInt(hex, 16)
        if (!curSkip && !isNaN(code)) out += String.fromCharCode(code)
        i += 3
        continue
      }
      // Control word
      let word = ''
      while (i < len && /[a-zA-Z]/.test(rtfText[i])) {
        word += rtfText[i++]
      }
      let param = ''
      if (i < len && (rtfText[i] === '-' || /\d/.test(rtfText[i]))) {
        if (rtfText[i] === '-') param += rtfText[i++]
        while (i < len && /\d/.test(rtfText[i])) param += rtfText[i++]
      }
      if (i < len && rtfText[i] === ' ') i++

      if (skipDestinations.has(word)) {
        stack[stack.length - 1].skip = true
      } else if (!curSkip) {
        if (word === 'par' || word === 'line') out += '\n'
        else if (word === 'tab') out += '\t'
        else if (word === 'u' && param) {
          let code = parseInt(param, 10)
          if (code < 0) code += 65536
          out += String.fromCharCode(code)
          // Skip replacement char if present
          if (i < len && rtfText[i] === '?') i++
        }
      }
      continue
    }

    if (!curSkip) out += ch
    i++
  }

  const paragraphs = out
    .split(/\n+/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => `<p>${escapeHtml(p)}</p>`)
    .join('\n')

  return sanitizeHtml(paragraphs || '<p></p>')
}

export async function pdfToHtml(file: File): Promise<string> {
  const buf = await readFileAsArrayBuffer(file)
  const { blocks } = await extractStructuredTextFromPdf(buf)
  if (!blocks.length) {
    return '<p><em>No selectable text was found in this PDF (it may be a scanned image PDF).</em></p>'
  }
  const esc = (s: string) =>
    s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  return blocks
    .map((b) => `<${b.type}>${esc(b.text)}</${b.type}>`)
    .join('\n')
}

export async function pdfToMarkdown(file: File): Promise<string> {
  const buf = await readFileAsArrayBuffer(file)
  const { blocks } = await extractStructuredTextFromPdf(buf)
  if (!blocks.length) {
    return '_No selectable text was found in this PDF (it may be a scanned image PDF)._'
  }
  return blocks
    .map((b) => {
      if (b.type === 'h1') return `# ${b.text}`
      if (b.type === 'h2') return `## ${b.text}`
      return b.text
    })
    .join('\n\n')
}

function collectTextRuns(
  node: Node,
  style: { bold?: boolean; italics?: boolean; underline?: boolean; strike?: boolean; code?: boolean; color?: string } = {},
): TextRun[] {
  const runs: TextRun[] = []
  if (node.nodeType === Node.TEXT_NODE) {
    const text = node.textContent || ''
    if (text) {
      runs.push(
        new TextRun({
          text,
          bold: style.bold,
          italics: style.italics,
          underline: style.underline ? {} : undefined,
          strike: style.strike,
          font: style.code ? 'Courier New' : 'Calibri',
          color: style.color,
        }),
      )
    }
    return runs
  }

  if (node.nodeType !== Node.ELEMENT_NODE) return runs
  const el = node as HTMLElement
  const tag = el.tagName.toLowerCase()

  if (tag === 'br') {
    runs.push(new TextRun({ break: 1 }))
    return runs
  }

  const nextStyle = { ...style }
  if (tag === 'strong' || tag === 'b') nextStyle.bold = true
  if (tag === 'em' || tag === 'i') nextStyle.italics = true
  if (tag === 'u') nextStyle.underline = true
  if (tag === 's' || tag === 'del') nextStyle.strike = true
  if (tag === 'code') nextStyle.code = true

  const inlineColor = el.style?.color
  if (inlineColor) {
    if (inlineColor.startsWith('#')) {
      nextStyle.color = inlineColor.replace('#', '')
    } else {
      const rgbMatch = inlineColor.match(/^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i)
      if (rgbMatch) {
        const toHex = (n: string) => Math.min(255, Math.max(0, Number(n))).toString(16).padStart(2, '0')
        nextStyle.color = `${toHex(rgbMatch[1])}${toHex(rgbMatch[2])}${toHex(rgbMatch[3])}`
      }
    }
  }

  el.childNodes.forEach((child) => {
    runs.push(...collectTextRuns(child, nextStyle))
  })
  return runs
}

function getAlignment(el: HTMLElement) {
  const align = el.style?.textAlign
  if (align === 'center') return AlignmentType.CENTER
  if (align === 'right') return AlignmentType.RIGHT
  if (align === 'justify') return AlignmentType.JUSTIFIED
  return AlignmentType.LEFT
}

export async function htmlToDocxBlob(html: string): Promise<Blob> {
  const parser = new DOMParser()
  const docDom = parser.parseFromString(html, 'text/html')
  const children: (Paragraph | Table)[] = []

  const processElement = (el: HTMLElement) => {
    const tag = el.tagName.toLowerCase()
    if (tag === 'h1') {
      children.push(
        new Paragraph({
          heading: HeadingLevel.HEADING_1,
          alignment: getAlignment(el),
          children: collectTextRuns(el, { bold: true }),
          spacing: { before: 240, after: 120 },
        }),
      )
    } else if (tag === 'h2') {
      children.push(
        new Paragraph({
          heading: HeadingLevel.HEADING_2,
          alignment: getAlignment(el),
          children: collectTextRuns(el, { bold: true }),
          spacing: { before: 200, after: 100 },
        }),
      )
    } else if (tag === 'h3' || tag === 'h4') {
      children.push(
        new Paragraph({
          heading: HeadingLevel.HEADING_3,
          alignment: getAlignment(el),
          children: collectTextRuns(el, { bold: true }),
          spacing: { before: 160, after: 80 },
        }),
      )
    } else if (tag === 'p') {
      children.push(
        new Paragraph({
          alignment: getAlignment(el),
          children: collectTextRuns(el),
          spacing: { after: 140 },
        }),
      )
    } else if (tag === 'blockquote') {
      children.push(
        new Paragraph({
          indent: { left: 480 },
          border: {
            left: { color: '6366F1', space: 12, style: BorderStyle.SINGLE, size: 18 },
          },
          children: collectTextRuns(el, { italics: true, color: '475569' }),
          spacing: { before: 120, after: 120 },
        }),
      )
    } else if (tag === 'pre') {
      const text = el.textContent || ''
      text.split('\n').forEach((line) => {
        children.push(
          new Paragraph({
            shading: { type: ShadingType.CLEAR, fill: 'F1F5F9' },
            children: [new TextRun({ text: line || ' ', font: 'Courier New', size: 20 })],
            spacing: { after: 40 },
          }),
        )
      })
    } else if (tag === 'ul' || tag === 'ol') {
      const items = Array.from(el.children).filter((c) => c.tagName.toLowerCase() === 'li')
      items.forEach((li, idx) => {
        const prefix = tag === 'ol' ? `${idx + 1}. ` : '• '
        children.push(
          new Paragraph({
            indent: { left: 360 },
            children: [new TextRun({ text: prefix }), ...collectTextRuns(li)],
            spacing: { after: 80 },
          }),
        )
      })
    } else if (tag === 'table') {
      const trs = Array.from(el.querySelectorAll('tr'))
      const rows = trs.map(
        (tr) =>
          new TableRow({
            children: Array.from(tr.querySelectorAll('th, td')).map((cell) => {
              const isHeader = cell.tagName.toLowerCase() === 'th'
              return new TableCell({
                shading: isHeader
                  ? { type: ShadingType.CLEAR, fill: 'EEF2FF' }
                  : undefined,
                children: [
                  new Paragraph({
                    children: collectTextRuns(cell, isHeader ? { bold: true } : {}),
                  }),
                ],
              })
            }),
          }),
      )
      if (rows.length) {
        children.push(
          new Table({
            width: { size: 100, type: WidthType.PERCENTAGE },
            rows,
          }),
        )
      }
    } else if (tag === 'hr') {
      children.push(
        new Paragraph({
          border: {
            bottom: { color: 'CBD5E1', space: 1, style: BorderStyle.SINGLE, size: 6 },
          },
          spacing: { before: 120, after: 120 },
        }),
      )
    } else {
      Array.from(el.children).forEach((child) => processElement(child as HTMLElement))
    }
  }

  Array.from(docDom.body.children).forEach((child) => processElement(child as HTMLElement))

  if (!children.length) {
    const plain = docDom.body.textContent?.trim()
    if (plain) {
      children.push(new Paragraph({ children: [new TextRun(plain)] }))
    }
  }

  const wordDoc = new Document({
    sections: [{ properties: {}, children }],
  })
  return Packer.toBlob(wordDoc)
}

export async function markdownToDocxBlob(markdown: string): Promise<Blob> {
  const html = markdownToHtml(markdown)
  return htmlToDocxBlob(html)
}

export async function pdfToDocxBlob(file: File): Promise<Blob> {
  const html = await pdfToHtml(file)
  return htmlToDocxBlob(html)
}

export interface PdfPageSetupOptions {
  pageSize?: 'A4' | 'Letter' | 'Legal'
  orientation?: 'portrait' | 'landscape'
  marginPt?: number
  showPageNumbers?: boolean
  headerText?: string
  footerText?: string
}

/**
 * Converts HTML (from Word Studio, Markdown Studio, or .docx) into a clean,
 * real selectable-text vector PDF using pdf-lib (with automatic Unicode/RTL font embedding).
 */
export async function htmlToVectorPdfBytes(
  html: string,
  options?: PdfPageSetupOptions,
): Promise<Uint8Array> {
  const parser = new DOMParser()
  const dom = parser.parseFromString(html, 'text/html')
  const fullText = `${dom.body?.textContent || ''} ${options?.headerText || ''} ${options?.footerText || ''}`

  const pdf = await PDFDocument.create()
  const smart = await embedSmartPdfFonts(pdf, fullText)
  const fontRegular = smart.regular
  const fontBold = smart.bold
  const fontItalic = smart.italic
  const fontMono = smart.isUnicode ? smart.regular : await pdf.embedFont(StandardFonts.Courier)

  const dims =
    options?.pageSize === 'Letter'
      ? { w: 612, h: 792 }
      : options?.pageSize === 'Legal'
        ? { w: 612, h: 1008 }
        : { w: 595.28, h: 841.89 }
  const isLandscape = options?.orientation === 'landscape'
  const pageWidth = isLandscape ? dims.h : dims.w
  const pageHeight = isLandscape ? dims.w : dims.h
  const marginX = options?.marginPt ?? 54
  const marginTop = Math.max(48, (options?.marginPt ?? 54) + 4)
  const marginBottom = Math.max(48, (options?.marginPt ?? 54) + 2)
  const maxWidth = pageWidth - marginX * 2

  let page = pdf.addPage([pageWidth, pageHeight])
  let cursorY = pageHeight - marginTop

  const ensureSpace = (needed: number) => {
    if (cursorY - needed < marginBottom) {
      page = pdf.addPage([pageWidth, pageHeight])
      cursorY = pageHeight - marginTop
    }
  }

  const drawWrapped = (
    text: string,
    opts: {
      font: typeof fontRegular
      size: number
      color: ReturnType<typeof rgb>
      indent?: number
      lineHeight?: number
      spaceAfter?: number
      bgFill?: ReturnType<typeof rgb>
      leftBar?: ReturnType<typeof rgb>
    },
  ) => {
    const indent = opts.indent ?? 0
    const availW = maxWidth - indent
    const lineH = opts.lineHeight ?? opts.size * 1.45
    const paragraphs = text.split(/\r?\n/).map((p) => preparePdfDrawText(p, smart.isUnicode))

    for (const para of paragraphs) {
      const words = para.split(/\s+/).filter(Boolean)
      if (!words.length) {
        cursorY -= lineH * 0.5
        continue
      }
      const lines: string[] = []
      let current = ''
      for (const word of words) {
        const test = current ? `${current} ${word}` : word
        if (opts.font.widthOfTextAtSize(test, opts.size) <= availW) {
          current = test
        } else {
          if (current) lines.push(current)
          current = word
        }
      }
      if (current) lines.push(current)

      const blockHeight = lines.length * lineH
      if (opts.bgFill) {
        ensureSpace(blockHeight + 10)
        page.drawRectangle({
          x: marginX + indent - 6,
          y: cursorY - blockHeight - 4,
          width: availW + 12,
          height: blockHeight + 10,
          color: opts.bgFill,
        })
      }
      if (opts.leftBar) {
        ensureSpace(blockHeight + 4)
        page.drawRectangle({
          x: marginX + indent - 10,
          y: cursorY - blockHeight,
          width: 3,
          height: blockHeight + 2,
          color: opts.leftBar,
        })
      }

      for (const line of lines) {
        ensureSpace(lineH)
        page.drawText(line, {
          x: marginX + indent,
          y: cursorY - opts.size,
          size: opts.size,
          font: opts.font,
          color: opts.color,
        })
        cursorY -= lineH
      }
    }

    cursorY -= opts.spaceAfter ?? 8
  }

  const walk = (el: HTMLElement) => {
    const tag = el.tagName.toLowerCase()
    const text = (el.textContent || '').trim()

    if (tag === 'h1') {
      cursorY -= 6
      drawWrapped(text, {
        font: fontBold,
        size: 21,
        color: rgb(0.06, 0.09, 0.16),
        lineHeight: 28,
        spaceAfter: 10,
      })
    } else if (tag === 'h2') {
      cursorY -= 8
      drawWrapped(text, {
        font: fontBold,
        size: 15.5,
        color: rgb(0.1, 0.14, 0.24),
        lineHeight: 22,
        spaceAfter: 8,
      })
    } else if (tag === 'h3' || tag === 'h4') {
      cursorY -= 4
      drawWrapped(text, {
        font: fontBold,
        size: 12.5,
        color: rgb(0.15, 0.2, 0.3),
        lineHeight: 18,
        spaceAfter: 6,
      })
    } else if (tag === 'p') {
      if (text) {
        drawWrapped(text, {
          font: fontRegular,
          size: 11,
          color: rgb(0.15, 0.18, 0.25),
          spaceAfter: 9,
        })
      }
    } else if (tag === 'blockquote') {
      if (text) {
        drawWrapped(text, {
          font: fontItalic,
          size: 10.5,
          color: rgb(0.3, 0.35, 0.45),
          indent: 18,
          leftBar: rgb(0.39, 0.4, 0.95),
          spaceAfter: 10,
        })
      }
    } else if (tag === 'pre') {
      if (text) {
        drawWrapped(el.textContent || '', {
          font: fontMono,
          size: 9.2,
          color: rgb(0.12, 0.16, 0.24),
          indent: 10,
          lineHeight: 13.5,
          bgFill: rgb(0.95, 0.96, 0.98),
          spaceAfter: 12,
        })
      }
    } else if (tag === 'ul' || tag === 'ol') {
      const items = Array.from(el.children).filter((c) => c.tagName.toLowerCase() === 'li')
      items.forEach((li, idx) => {
        const prefix = tag === 'ol' ? `${idx + 1}. ` : '- '
        drawWrapped(`${prefix}${(li.textContent || '').trim()}`, {
          font: fontRegular,
          size: 10.8,
          color: rgb(0.15, 0.18, 0.25),
          indent: 16,
          spaceAfter: 5,
        })
      })
      cursorY -= 5
    } else if (tag === 'table') {
      const rows = Array.from(el.querySelectorAll('tr'))
      rows.forEach((tr, rIdx) => {
        const cells = Array.from(tr.querySelectorAll('th, td')).map((c) =>
          (c.textContent || '').replace(/\s+/g, ' ').trim(),
        )
        drawWrapped(cells.join('   |   '), {
          font: rIdx === 0 ? fontBold : fontRegular,
          size: 10,
          color: rgb(0.12, 0.16, 0.24),
          bgFill: rIdx === 0 ? rgb(0.94, 0.95, 0.99) : undefined,
          spaceAfter: 4,
        })
      })
      cursorY -= 8
    } else if (tag === 'hr') {
      ensureSpace(16)
      page.drawLine({
        start: { x: marginX, y: cursorY - 6 },
        end: { x: pageWidth - marginX, y: cursorY - 6 },
        thickness: 0.75,
        color: rgb(0.8, 0.84, 0.89),
      })
      cursorY -= 16
    } else {
      Array.from(el.children).forEach((child) => walk(child as HTMLElement))
    }
  }

  Array.from(dom.body.children).forEach((child) => walk(child as HTMLElement))

  const pages = pdf.getPages()
  const totalPages = pages.length
  pages.forEach((p, idx) => {
    const replaceVars = (s: string) =>
      preparePdfDrawText(
        s.replace(/\{page\}/gi, String(idx + 1)).replace(/\{total\}/gi, String(totalPages)),
        smart.isUnicode,
      )
    if (options?.headerText?.trim()) {
      const hdr = replaceVars(options.headerText.trim())
      const w = fontRegular.widthOfTextAtSize(hdr, 9)
      p.drawText(hdr, {
        x: pageWidth / 2 - w / 2,
        y: pageHeight - 26,
        size: 9,
        font: fontRegular,
        color: rgb(0.45, 0.5, 0.58),
      })
    }
    if (options?.footerText?.trim()) {
      const ftr = replaceVars(options.footerText.trim())
      const w = fontRegular.widthOfTextAtSize(ftr, 9)
      p.drawText(ftr, {
        x: pageWidth / 2 - w / 2,
        y: 22,
        size: 9,
        font: fontRegular,
        color: rgb(0.45, 0.5, 0.58),
      })
    } else if (options?.showPageNumbers !== false) {
      const label = `Page ${idx + 1} of ${totalPages}`
      const w = fontRegular.widthOfTextAtSize(label, 9)
      p.drawText(label, {
        x: pageWidth / 2 - w / 2,
        y: 22,
        size: 9,
        font: fontRegular,
        color: rgb(0.45, 0.5, 0.58),
      })
    }
  })

  return pdf.save()
}
