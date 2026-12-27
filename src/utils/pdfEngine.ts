import * as pdfjsLib from 'pdfjs-dist'
import {
  PDFCheckBox,
  PDFDict,
  PDFDocument,
  PDFDropdown,
  PDFName,
  PDFNumber,
  PDFRadioGroup,
  PDFRawStream,
  PDFTextField,
  degrees,
  rgb,
} from 'pdf-lib'
import { encryptPDF } from '@pdfsmaller/pdf-encrypt-lite'
import JSZip from 'jszip'
import { readFileAsArrayBuffer, stripExtension } from './formatters'
import { embedSmartPdfFonts, preparePdfDrawText } from './pdfUnicodeFont'

// Configure pdf.js worker from Next.js public folder
if (typeof window !== 'undefined') {
  pdfjsLib.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.mjs'
}

export interface PdfPageThumb {
  pageNumber: number
  dataUrl: string
  width: number
  height: number
}

export interface PdfRenderedPage {
  pageNumber: number
  dataUrl: string
  width: number
  height: number
  pdfWidth: number
  pdfHeight: number
}

export interface PdfExtractedBlock {
  type: 'h1' | 'h2' | 'p'
  text: string
}

export interface ImagePdfItem {
  id: string
  file: File
  name: string
  previewUrl: string
  width: number
  height: number
}

export interface ImageToPdfOptions {
  pageSize: 'A4' | 'Letter' | 'Fit'
  orientation: 'portrait' | 'landscape'
  margin: number // in pt (0, 20, 40, 60)
  layout: '1-up' | '2-up' | '4-up'
  fitMode: 'contain' | 'cover'
}

export type PdfAnnotation =
  | {
      id: string
      type: 'text'
      pageNumber: number
      x: number // normalized 0..1 from left
      y: number // normalized 0..1 from top
      text: string
      fontSize: number // in PDF pt
      color: string
      bold?: boolean
      italic?: boolean
      underline?: boolean
    }
  | {
      id: string
      type: 'rect' | 'highlight' | 'whiteout'
      pageNumber: number
      x: number
      y: number
      width: number // normalized 0..1
      height: number // normalized 0..1
      color: string
      opacity: number
    }
  | {
      id: string
      type: 'image'
      pageNumber: number
      x: number
      y: number
      width: number
      height: number
      dataUrl: string
    }
  | {
      id: string
      type: 'draw'
      pageNumber: number
      points: { x: number; y: number }[] // normalized 0..1
      color: string
      strokeWidth: number
    }

function hexToRgb(hex: string) {
  const clean = hex.replace('#', '')
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean
  const num = parseInt(full, 16)
  const r = ((num >> 16) & 255) / 255
  const g = ((num >> 8) & 255) / 255
  const b = (num & 255) / 255
  return rgb(isNaN(r) ? 0 : r, isNaN(g) ? 0 : g, isNaN(b) ? 0 : b)
}

export function hasNonLatinPdfChars(text: string): boolean {
  const normalized = text
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\u2013/g, '-')
    .replace(/\u2014/g, '--')
    .replace(/\u2026/g, '...')
    .replace(/\u2022/g, '*')
    .replace(/\u00A0/g, ' ')
    .replace(/\r?\n/g, ' ')
  return /[^\x20-\x7E\xA0-\xFF\u20AC]/.test(normalized)
}

async function loadUnencryptedPdf(data: ArrayBuffer, label = 'This PDF'): Promise<PDFDocument> {
  try {
    const doc = await PDFDocument.load(data.slice(0))
    if (doc.isEncrypted) {
      throw new Error(
        `${label} is password-protected. Unlock it first in PDF Suite -> Utilities -> Unlock PDF.`,
      )
    }
    return doc
  } catch (err) {
    const msg = String(err)
    if (/encrypt|password/i.test(msg)) {
      throw new Error(
        `${label} is password-protected. Unlock it first in PDF Suite -> Utilities -> Unlock PDF.`,
      )
    }
    throw err
  }
}

async function normalizeDataUrlForPdf(
  dataUrl: string,
): Promise<{ bytes: Uint8Array; format: 'png' | 'jpg' }> {
  const isPng = dataUrl.startsWith('data:image/png')
  const isJpg = dataUrl.startsWith('data:image/jpeg') || dataUrl.startsWith('data:image/jpg')
  if (isPng || isJpg) {
    const res = await fetch(dataUrl)
    return { bytes: new Uint8Array(await res.arrayBuffer()), format: isPng ? 'png' : 'jpg' }
  }
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image()
    el.onload = () => resolve(el)
    el.onerror = () => reject(new Error('Failed to decode annotation image.'))
    el.src = dataUrl
  })
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, img.naturalWidth)
  canvas.height = Math.max(1, img.naturalHeight)
  const ctx = canvas.getContext('2d')!
  ctx.drawImage(img, 0, 0)
  const blob = await canvasToBlobSafe(canvas, 'image/png')
  return { bytes: new Uint8Array(await blob.arrayBuffer()), format: 'png' }
}

export async function openPdfDocument(data: ArrayBuffer, password?: string) {
  const copy = data.slice(0)
  const loadingTask = pdfjsLib.getDocument({ data: copy, password })
  try {
    const pdf = await loadingTask.promise
    return {
      pdf,
      destroy: async () => {
        try {
          await loadingTask.destroy()
        } catch {
          // Ignore teardown errors if worker already closed
        }
      },
    }
  } catch (err) {
    await loadingTask.destroy().catch(() => {})
    throw err
  }
}

function canvasToBlobSafe(
  canvas: HTMLCanvasElement,
  type: string,
  quality?: number,
): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob)
      else reject(new Error('Failed to encode canvas image (out of memory or unsupported format).'))
    }, type, quality)
  })
}

export async function renderPdfThumbnails(
  data: ArrayBuffer,
  scale = 0.45,
): Promise<PdfPageThumb[]> {
  const { pdf, destroy } = await openPdfDocument(data)
  const thumbs: PdfPageThumb[] = []

  try {
    for (let i = 1; i <= pdf.numPages; i++) {
      const page = await pdf.getPage(i)
      const viewport = page.getViewport({ scale })
      const canvas = document.createElement('canvas')
      canvas.width = Math.max(1, Math.floor(viewport.width))
      canvas.height = Math.max(1, Math.floor(viewport.height))
      const ctx = canvas.getContext('2d')!
      ctx.fillStyle = '#ffffff'
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      await page.render({ canvasContext: ctx, viewport, canvas }).promise
      page.cleanup()
      thumbs.push({
        pageNumber: i,
        dataUrl: canvas.toDataURL('image/jpeg', 0.82),
        width: canvas.width,
        height: canvas.height,
      })
    }
    return thumbs
  } finally {
    await destroy()
  }
}

export async function renderPdfPage(
  data: ArrayBuffer,
  pageNumber: number,
  scale = 1.6,
): Promise<PdfRenderedPage> {
  const { pdf, destroy } = await openPdfDocument(data)
  try {
    const page = await pdf.getPage(pageNumber)
    const baseViewport = page.getViewport({ scale: 1 })
    const viewport = page.getViewport({ scale })
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.floor(viewport.width))
    canvas.height = Math.max(1, Math.floor(viewport.height))
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    await page.render({ canvasContext: ctx, viewport, canvas }).promise
    page.cleanup()
    return {
      pageNumber,
      dataUrl: canvas.toDataURL('image/png'),
      width: canvas.width,
      height: canvas.height,
      pdfWidth: baseViewport.width,
      pdfHeight: baseViewport.height,
    }
  } finally {
    await destroy()
  }
}

export async function extractStructuredTextFromPdf(
  data: ArrayBuffer,
): Promise<{ pageCount: number; blocks: PdfExtractedBlock[] }> {
  const { pdf, destroy } = await openPdfDocument(data)
  const blocks: PdfExtractedBlock[] = []

  try {
    for (let i = 1; i <= pdf.numPages; i++) {
      const page = await pdf.getPage(i)
      const textContent = await page.getTextContent()
      page.cleanup()
      const items = textContent.items as Array<{
        str: string
        transform: number[]
        hasEOL?: boolean
      }>

      const lines: { y: number; fontSize: number; text: string }[] = []
      for (const item of items) {
        if (!item.str) continue
        const y = Math.round(item.transform[5] / 3) * 3
        const fontSize = Math.abs(item.transform[0]) || Math.abs(item.transform[3]) || 12
        const existing = lines.find((l) => Math.abs(l.y - y) <= 4)
        if (existing) {
          existing.text +=
            (existing.text.endsWith(' ') || item.str.startsWith(' ') ? '' : ' ') + item.str
          existing.fontSize = Math.max(existing.fontSize, fontSize)
        } else {
          lines.push({ y, fontSize, text: item.str })
        }
      }

      lines.sort((a, b) => b.y - a.y)

      const sizes = lines.map((l) => l.fontSize).sort((a, b) => a - b)
      const medianSize = sizes.length ? sizes[Math.floor(sizes.length / 2)] : 12

      let currentParagraph = ''
      let prevY: number | null = null

      const flushParagraph = () => {
        const cleaned = currentParagraph.replace(/\s+/g, ' ').trim()
        if (cleaned) {
          blocks.push({ type: 'p', text: cleaned })
        }
        currentParagraph = ''
      }

      for (const line of lines) {
        const trimmed = line.text.replace(/\s+/g, ' ').trim()
        if (!trimmed) continue

        const isLargeHeading = line.fontSize >= medianSize * 1.45 && trimmed.length < 140
        const isSubHeading = line.fontSize >= medianSize * 1.2 && trimmed.length < 140
        const largeGap = prevY !== null && Math.abs(prevY - line.y) > medianSize * 1.9

        if (isLargeHeading) {
          flushParagraph()
          blocks.push({ type: 'h1', text: trimmed })
        } else if (isSubHeading) {
          flushParagraph()
          blocks.push({ type: 'h2', text: trimmed })
        } else {
          if (largeGap) flushParagraph()
          currentParagraph += (currentParagraph ? ' ' : '') + trimmed
        }
        prevY = line.y
      }
      flushParagraph()
    }

    return { pageCount: pdf.numPages, blocks }
  } finally {
    await destroy()
  }
}

export async function mergePdfs(files: File[]): Promise<Uint8Array> {
  const merged = await PDFDocument.create()
  for (const file of files) {
    const buf = await readFileAsArrayBuffer(file)
    const src = await loadUnencryptedPdf(buf, `"${file.name}"`)
    const copiedPages = await merged.copyPages(src, src.getPageIndices())
    copiedPages.forEach((p) => merged.addPage(p))
  }
  return merged.save()
}

export async function organizePdf(
  data: ArrayBuffer,
  pageSpecs: { pageIndex: number; rotation: number }[],
): Promise<Uint8Array> {
  const src = await loadUnencryptedPdf(data, 'This PDF')
  const out = await PDFDocument.create()
  const indices = pageSpecs.map((s) => s.pageIndex)
  const copied = await out.copyPages(src, indices)

  copied.forEach((page, i) => {
    const extraRot = pageSpecs[i].rotation
    if (extraRot) {
      const current = page.getRotation().angle
      page.setRotation(degrees((current + extraRot) % 360))
    }
    out.addPage(page)
  })
  return out.save()
}

export async function splitPdfToZip(
  data: ArrayBuffer,
  baseName: string,
): Promise<Blob> {
  const src = await loadUnencryptedPdf(data, `"${baseName}"`)
  const zip = new JSZip()
  const total = src.getPageCount()
  for (let i = 0; i < total; i++) {
    const single = await PDFDocument.create()
    const [page] = await single.copyPages(src, [i])
    single.addPage(page)
    const bytes = await single.save()
    zip.file(
      `${stripExtension(baseName)}_page_${String(i + 1).padStart(3, '0')}.pdf`,
      bytes,
    )
  }
  return zip.generateAsync({ type: 'blob' })
}

async function fileToNormalizedImageBytes(file: File): Promise<{
  bytes: Uint8Array
  type: 'png' | 'jpg'
  width: number
  height: number
}> {
  const imgUrl = URL.createObjectURL(file)
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image()
      el.onload = () => resolve(el)
      el.onerror = () => reject(new Error('Failed to decode image'))
      el.src = imgUrl
    })
    const isPng = file.type === 'image/png'
    const isJpg = file.type === 'image/jpeg' || file.type === 'image/jpg'
    if (isPng || isJpg) {
      const buf = await readFileAsArrayBuffer(file)
      return {
        bytes: new Uint8Array(buf),
        type: isPng ? 'png' : 'jpg',
        width: img.naturalWidth,
        height: img.naturalHeight,
      }
    }
    const canvas = document.createElement('canvas')
    canvas.width = img.naturalWidth
    canvas.height = img.naturalHeight
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(img, 0, 0)
    const blob = await canvasToBlobSafe(canvas, 'image/jpeg', 0.92)
    const buf = await blob.arrayBuffer()
    return {
      bytes: new Uint8Array(buf),
      type: 'jpg',
      width: img.naturalWidth,
      height: img.naturalHeight,
    }
  } finally {
    URL.revokeObjectURL(imgUrl)
  }
}

export async function imagesToPdf(
  items: ImagePdfItem[],
  options: ImageToPdfOptions,
): Promise<Uint8Array> {
  const pdf = await PDFDocument.create()
  const perPage = options.layout === '1-up' ? 1 : options.layout === '2-up' ? 2 : 4

  const baseDims =
    options.pageSize === 'A4'
      ? { w: 595.28, h: 841.89 }
      : { w: 612, h: 792 }

  for (let i = 0; i < items.length; i += perPage) {
    const chunk = items.slice(i, i + perPage)
    const embedded = []
    for (const item of chunk) {
      const norm = await fileToNormalizedImageBytes(item.file)
      const img =
        norm.type === 'png'
          ? await pdf.embedPng(norm.bytes)
          : await pdf.embedJpg(norm.bytes)
      embedded.push({ img, width: norm.width, height: norm.height })
    }

    if (options.pageSize === 'Fit' && perPage === 1) {
      const { img, width, height } = embedded[0]
      const page = pdf.addPage([width + options.margin * 2, height + options.margin * 2])
      page.drawImage(img, {
        x: options.margin,
        y: options.margin,
        width,
        height,
      })
      continue
    }

    const pageW = options.orientation === 'portrait' ? baseDims.w : baseDims.h
    const pageH = options.orientation === 'portrait' ? baseDims.h : baseDims.w
    const page = pdf.addPage([pageW, pageH])

    const m = options.margin
    const gap = perPage > 1 ? 14 : 0
    const cols =
      perPage === 4 ? 2 : perPage === 2 && options.orientation === 'landscape' ? 2 : 1
    const rows =
      perPage === 4 ? 2 : perPage === 2 && options.orientation === 'portrait' ? 2 : 1

    const cellW = (pageW - m * 2 - gap * (cols - 1)) / cols
    const cellH = (pageH - m * 2 - gap * (rows - 1)) / rows

    embedded.forEach((entry, idx) => {
      const col = idx % cols
      const row = Math.floor(idx / cols)
      const cellX = m + col * (cellW + gap)
      const cellY = pageH - m - (row + 1) * cellH - row * gap

      const scaleX = cellW / entry.width
      const scaleY = cellH / entry.height
      const scale =
        options.fitMode === 'cover'
          ? Math.max(scaleX, scaleY)
          : Math.min(scaleX, scaleY)
      const drawW = Math.min(cellW, entry.width * scale)
      const drawH = Math.min(cellH, entry.height * scale)
      const drawX = cellX + (cellW - drawW) / 2
      const drawY = cellY + (cellH - drawH) / 2

      page.drawImage(entry.img, {
        x: drawX,
        y: drawY,
        width: drawW,
        height: drawH,
      })
    })
  }

  return pdf.save()
}

export async function pdfToImages(
  data: ArrayBuffer,
  options: {
    format: 'image/png' | 'image/jpeg' | 'image/webp'
    quality: number
    scale: number
    baseName: string
  },
): Promise<{
  images: { pageNumber: number; dataUrl: string; fileName: string; blob: Blob }[]
  zipBlob: Blob
}> {
  const { pdf, destroy } = await openPdfDocument(data)
  const zip = new JSZip()
  const ext =
    options.format === 'image/png'
      ? 'png'
      : options.format === 'image/webp'
        ? 'webp'
        : 'jpg'
  const images: { pageNumber: number; dataUrl: string; fileName: string; blob: Blob }[] =
    []

  try {
    for (let i = 1; i <= pdf.numPages; i++) {
      const page = await pdf.getPage(i)
      const viewport = page.getViewport({ scale: options.scale })
      const canvas = document.createElement('canvas')
      canvas.width = Math.max(1, Math.floor(viewport.width))
      canvas.height = Math.max(1, Math.floor(viewport.height))
      const ctx = canvas.getContext('2d')!
      ctx.fillStyle = '#ffffff'
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      await page.render({ canvasContext: ctx, viewport, canvas }).promise
      page.cleanup()

      const blob = await canvasToBlobSafe(canvas, options.format, options.quality)
      const dataUrl = canvas.toDataURL(options.format, options.quality)
      const fileName = `${stripExtension(options.baseName)}_page_${String(i).padStart(3, '0')}.${ext}`
      zip.file(fileName, blob)
      images.push({ pageNumber: i, dataUrl, fileName, blob })
    }
  } finally {
    await destroy()
  }

  const zipBlob = await zip.generateAsync({ type: 'blob' })
  return { images, zipBlob }
}

export async function watermarkAndNumberPdf(
  data: ArrayBuffer,
  options: {
    watermarkText?: string
    watermarkOpacity?: number
    watermarkSize?: number
    watermarkColor?: string
    addPageNumbers?: boolean
    pageNumberPosition?: 'bottom-center' | 'bottom-right' | 'top-right'
    stripMetadata?: boolean
  },
): Promise<Uint8Array> {
  const pdf = await loadUnencryptedPdf(data, 'This PDF')
  const smart = await embedSmartPdfFonts(pdf, options.watermarkText || '')
  const font = smart.bold
  const regularFont = smart.regular
  const pages = pdf.getPages()
  const total = pages.length

  if (options.stripMetadata) {
    pdf.setTitle('')
    pdf.setAuthor('')
    pdf.setSubject('')
    pdf.setKeywords([])
    pdf.setProducer('Vellum Studio')
    pdf.setCreator('Vellum Studio')
  }

  pages.forEach((page, idx) => {
    const { width, height } = page.getSize()

    if (options.watermarkText && options.watermarkText.trim()) {
      const text = preparePdfDrawText(options.watermarkText.trim(), smart.isUnicode)
      const size = options.watermarkSize ?? 48
      const textWidth = font.widthOfTextAtSize(text, size)
      page.drawText(text, {
        x: width / 2 - textWidth / 2.6,
        y: height / 2 - size / 2,
        size,
        font,
        color: hexToRgb(options.watermarkColor ?? '#64748b'),
        opacity: options.watermarkOpacity ?? 0.22,
        rotate: degrees(38),
      })
    }

    if (options.addPageNumbers) {
      const label = `Page ${idx + 1} of ${total}`
      const size = 10
      const textW = regularFont.widthOfTextAtSize(label, size)
      let x = width / 2 - textW / 2
      let y = 20
      if (options.pageNumberPosition === 'bottom-right') {
        x = width - textW - 28
        y = 20
      } else if (options.pageNumberPosition === 'top-right') {
        x = width - textW - 28
        y = height - 28
      }
      page.drawText(label, {
        x,
        y,
        size,
        font: regularFont,
        color: rgb(0.35, 0.4, 0.48),
      })
    }
  })

  return pdf.save()
}

export async function compressPdfByRasterizing(
  data: ArrayBuffer,
  quality = 0.65,
  scale = 1.25,
): Promise<Uint8Array> {
  const { pdf: srcPdf, destroy } = await openPdfDocument(data)
  const outPdf = await PDFDocument.create()

  try {
    for (let i = 1; i <= srcPdf.numPages; i++) {
      const page = await srcPdf.getPage(i)
      const baseVp = page.getViewport({ scale: 1 })
      const renderVp = page.getViewport({ scale })
      const canvas = document.createElement('canvas')
      canvas.width = Math.max(1, Math.floor(renderVp.width))
      canvas.height = Math.max(1, Math.floor(renderVp.height))
      const ctx = canvas.getContext('2d')!
      ctx.fillStyle = '#ffffff'
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      await page.render({ canvasContext: ctx, viewport: renderVp, canvas }).promise
      page.cleanup()

      const blob = await canvasToBlobSafe(canvas, 'image/jpeg', quality)
      const jpgBytes = new Uint8Array(await blob.arrayBuffer())
      const embedded = await outPdf.embedJpg(jpgBytes)
      const newPage = outPdf.addPage([baseVp.width, baseVp.height])
      newPage.drawImage(embedded, {
        x: 0,
        y: 0,
        width: baseVp.width,
        height: baseVp.height,
      })
    }
  } finally {
    await destroy()
  }

  return outPdf.save()
}

export async function applyPdfAnnotations(
  data: ArrayBuffer,
  annotations: PdfAnnotation[],
): Promise<Uint8Array> {
  const pdf = await loadUnencryptedPdf(data, 'This PDF')
  const allAnnText = annotations
    .filter((a): a is Extract<PdfAnnotation, { type: 'text' }> => a.type === 'text')
    .map((a) => a.text)
    .join(' ')
  const smart = await embedSmartPdfFonts(pdf, allAnnText)
  const fontRegular = smart.regular
  const fontBold = smart.bold
  const fontItalic = smart.italic
  const fontBoldItalic = smart.boldItalic

  // Any page with a whiteout/redaction box is flattened to pixels so underlying text is physically removed.
  const redactedPages = new Set(
    annotations.filter((a) => a.type === 'whiteout').map((a) => a.pageNumber),
  )

  const mapVisualToPdf = (
    nx: number,
    ny: number,
    width: number,
    height: number,
    rot: number,
  ): { x: number; y: number } => {
    if (rot === 90) return { x: ny * width, y: nx * height }
    if (rot === 180) return { x: (1 - nx) * width, y: ny * height }
    if (rot === 270) return { x: (1 - ny) * width, y: (1 - nx) * height }
    return { x: nx * width, y: (1 - ny) * height }
  }

  // 1. Vector annotations for non-redacted pages (with full rotation support)
  const pages = pdf.getPages()
  for (const ann of annotations) {
    if (redactedPages.has(ann.pageNumber)) continue
    const page = pages[ann.pageNumber - 1]
    if (!page) continue
    const { width, height } = page.getSize()
    const rot = ((page.getRotation().angle % 360) + 360) % 360
    const visW = rot === 90 || rot === 270 ? height : width
    const visH = rot === 90 || rot === 270 ? width : height

    if (ann.type === 'text') {
      const font =
        ann.bold && ann.italic
          ? fontBoldItalic
          : ann.bold
            ? fontBold
            : ann.italic
              ? fontItalic
              : fontRegular
      const color = hexToRgb(ann.color)
      const lines = ann.text.split(/\r?\n/).map((l) => preparePdfDrawText(l, smart.isUnicode))
      lines.forEach((line, i) => {
        const lineOffsetNormY = (ann.fontSize * (i + 1)) / visH
        const pt = mapVisualToPdf(ann.x, ann.y + lineOffsetNormY, width, height, rot)
        page.drawText(line, {
          x: pt.x,
          y: pt.y,
          size: ann.fontSize,
          font,
          color,
          rotate: rot ? degrees(rot) : undefined,
        })
        if (ann.underline && line.trim()) {
          const tw = font.widthOfTextAtSize(line, ann.fontSize)
          const pStart = mapVisualToPdf(
            ann.x,
            ann.y + (ann.fontSize * (i + 1) + 2) / visH,
            width,
            height,
            rot,
          )
          const pEnd = mapVisualToPdf(
            ann.x + tw / visW,
            ann.y + (ann.fontSize * (i + 1) + 2) / visH,
            width,
            height,
            rot,
          )
          page.drawLine({
            start: pStart,
            end: pEnd,
            thickness: Math.max(0.8, ann.fontSize * 0.06),
            color,
          })
        }
      })
    } else if (ann.type === 'rect' || ann.type === 'highlight') {
      const pBL = mapVisualToPdf(ann.x, ann.y + ann.height, width, height, rot)
      const pw = ann.width * visW
      const ph = ann.height * visH
      page.drawRectangle({
        x: pBL.x,
        y: pBL.y,
        width: pw,
        height: ph,
        color: hexToRgb(ann.color),
        opacity: ann.opacity,
        rotate: rot ? degrees(rot) : undefined,
      })
    } else if (ann.type === 'image') {
      const norm = await normalizeDataUrlForPdf(ann.dataUrl)
      const embedded =
        norm.format === 'png' ? await pdf.embedPng(norm.bytes) : await pdf.embedJpg(norm.bytes)
      const pBL = mapVisualToPdf(ann.x, ann.y + ann.height, width, height, rot)
      const pw = ann.width * visW
      const ph = ann.height * visH
      page.drawImage(embedded, {
        x: pBL.x,
        y: pBL.y,
        width: pw,
        height: ph,
        rotate: rot ? degrees(rot) : undefined,
      })
    } else if (ann.type === 'draw' && ann.points.length > 1) {
      const color = hexToRgb(ann.color)
      for (let i = 1; i < ann.points.length; i++) {
        const p1 = mapVisualToPdf(ann.points[i - 1].x, ann.points[i - 1].y, width, height, rot)
        const p2 = mapVisualToPdf(ann.points[i].x, ann.points[i].y, width, height, rot)
        page.drawLine({
          start: p1,
          end: p2,
          thickness: ann.strokeWidth,
          color,
        })
      }
    }
  }

  // 2. True Redaction: rasterize any page containing whiteout/redaction boxes onto a high-res canvas
  // and replace the page so underlying text objects are permanently destroyed.
  if (redactedPages.size > 0) {
    const { pdf: srcPdf, destroy } = await openPdfDocument(data)
    try {
      const sortedRedacted = Array.from(redactedPages).sort((a, b) => a - b)
      for (const pageNum of sortedRedacted) {
        const pageIdx = pageNum - 1
        if (pageIdx < 0 || pageIdx >= srcPdf.numPages) continue
        const jsPage = await srcPdf.getPage(pageNum)
        const baseVp = jsPage.getViewport({ scale: 1 })
        const scale = 2.0
        const renderVp = jsPage.getViewport({ scale })
        const canvas = document.createElement('canvas')
        canvas.width = Math.max(1, Math.floor(renderVp.width))
        canvas.height = Math.max(1, Math.floor(renderVp.height))
        const ctx = canvas.getContext('2d')!
        ctx.fillStyle = '#ffffff'
        ctx.fillRect(0, 0, canvas.width, canvas.height)
        await jsPage.render({ canvasContext: ctx, viewport: renderVp, canvas }).promise
        jsPage.cleanup()

        const cw = canvas.width
        const ch = canvas.height
        const pageAnns = annotations.filter((a) => a.pageNumber === pageNum)

        for (const ann of pageAnns) {
          if (ann.type === 'whiteout' || ann.type === 'rect' || ann.type === 'highlight') {
            ctx.save()
            ctx.globalAlpha = ann.type === 'whiteout' ? 1 : ann.opacity
            ctx.fillStyle = ann.type === 'whiteout' ? '#ffffff' : ann.color
            ctx.fillRect(ann.x * cw, ann.y * ch, ann.width * cw, ann.height * ch)
            ctx.restore()
          } else if (ann.type === 'text') {
            ctx.save()
            const fontPx = ann.fontSize * scale
            ctx.font = `${ann.italic ? 'italic ' : ''}${ann.bold ? 'bold ' : ''}${fontPx}px Helvetica, Arial, sans-serif`
            ctx.fillStyle = ann.color
            ctx.textBaseline = 'top'
            ann.text.split(/\r?\n/).forEach((line, i) => {
              const tx = ann.x * cw
              const ty = ann.y * ch + i * fontPx * 1.15
              ctx.fillText(line, tx, ty)
              if (ann.underline && line.trim()) {
                const tw = ctx.measureText(line).width
                ctx.fillRect(tx, ty + fontPx, tw, Math.max(1, fontPx * 0.06))
              }
            })
            ctx.restore()
          } else if (ann.type === 'image') {
            const imgEl = await new Promise<HTMLImageElement>((resolve, reject) => {
              const el = new Image()
              el.onload = () => resolve(el)
              el.onerror = () => reject(new Error('Failed to decode annotation image'))
              el.src = ann.dataUrl
            })
            ctx.drawImage(imgEl, ann.x * cw, ann.y * ch, ann.width * cw, ann.height * ch)
          } else if (ann.type === 'draw' && ann.points.length > 1) {
            ctx.save()
            ctx.strokeStyle = ann.color
            ctx.lineWidth = ann.strokeWidth * scale
            ctx.lineCap = 'round'
            ctx.lineJoin = 'round'
            ctx.beginPath()
            ctx.moveTo(ann.points[0].x * cw, ann.points[0].y * ch)
            for (let i = 1; i < ann.points.length; i++) {
              ctx.lineTo(ann.points[i].x * cw, ann.points[i].y * ch)
            }
            ctx.stroke()
            ctx.restore()
          }
        }

        const blob = await canvasToBlobSafe(canvas, 'image/jpeg', 0.94)
        const jpgBytes = new Uint8Array(await blob.arrayBuffer())
        const embedded = await pdf.embedJpg(jpgBytes)
        pdf.removePage(pageIdx)
        const flatPage = pdf.insertPage(pageIdx, [baseVp.width, baseVp.height])
        flatPage.drawImage(embedded, {
          x: 0,
          y: 0,
          width: baseVp.width,
          height: baseVp.height,
        })
      }
    } finally {
      await destroy()
    }
  }

  return pdf.save()
}

/**
 * Parse a human page range like "1-3, 5, 8-10" into 0-based page indices.
 */
export function parsePageRange(rangeStr: string, totalPages: number): number[] {
  const out: number[] = []
  const seen = new Set<number>()
  const parts = rangeStr
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
  for (const part of parts) {
    if (part.includes('-')) {
      const [aStr, bStr] = part.split('-').map((x) => x.trim())
      const a = Math.max(1, Math.min(totalPages, parseInt(aStr, 10)))
      const b = Math.max(1, Math.min(totalPages, parseInt(bStr, 10)))
      if (!isNaN(a) && !isNaN(b)) {
        const step = a <= b ? 1 : -1
        for (let p = a; step > 0 ? p <= b : p >= b; p += step) {
          if (!seen.has(p - 1)) {
            seen.add(p - 1)
            out.push(p - 1)
          }
        }
      }
    } else {
      const p = parseInt(part, 10)
      if (!isNaN(p) && p >= 1 && p <= totalPages && !seen.has(p - 1)) {
        seen.add(p - 1)
        out.push(p - 1)
      }
    }
  }
  return out
}

/**
 * Crop PDF margins by percentage (0..35%) from each edge on every page.
 */
export async function cropPdfMargins(
  data: ArrayBuffer,
  marginsPct: { top: number; bottom: number; left: number; right: number },
): Promise<Uint8Array> {
  const pdf = await loadUnencryptedPdf(data, 'This PDF')
  pdf.getPages().forEach((page) => {
    const { width, height } = page.getSize()
    const left = (marginsPct.left / 100) * width
    const right = (marginsPct.right / 100) * width
    const top = (marginsPct.top / 100) * height
    const bottom = (marginsPct.bottom / 100) * height
    const newW = Math.max(36, width - left - right)
    const newH = Math.max(36, height - top - bottom)
    page.setCropBox(left, bottom, newW, newH)
    page.setMediaBox(left, bottom, newW, newH)
  })
  return pdf.save()
}

/**
 * Convert a PDF to clean print-ready Grayscale.
 */
export async function convertPdfToGrayscale(
  data: ArrayBuffer,
  scale = 1.6,
): Promise<Uint8Array> {
  const { pdf: srcPdf, destroy } = await openPdfDocument(data)
  const outPdf = await PDFDocument.create()

  try {
    for (let i = 1; i <= srcPdf.numPages; i++) {
      const page = await srcPdf.getPage(i)
      const baseVp = page.getViewport({ scale: 1 })
      const renderVp = page.getViewport({ scale })
      const canvas = document.createElement('canvas')
      canvas.width = Math.max(1, Math.floor(renderVp.width))
      canvas.height = Math.max(1, Math.floor(renderVp.height))
      const ctx = canvas.getContext('2d')!
      ctx.fillStyle = '#ffffff'
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      await page.render({ canvasContext: ctx, viewport: renderVp, canvas }).promise
      page.cleanup()

      const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height)
      const d = imgData.data
      for (let p = 0; p < d.length; p += 4) {
        const lum = Math.round(0.299 * d[p] + 0.587 * d[p + 1] + 0.114 * d[p + 2])
        d[p] = lum
        d[p + 1] = lum
        d[p + 2] = lum
      }
      ctx.putImageData(imgData, 0, 0)

      const blob = await canvasToBlobSafe(canvas, 'image/jpeg', 0.88)
      const jpgBytes = new Uint8Array(await blob.arrayBuffer())
      const embedded = await outPdf.embedJpg(jpgBytes)
      const newPage = outPdf.addPage([baseVp.width, baseVp.height])
      newPage.drawImage(embedded, {
        x: 0,
        y: 0,
        width: baseVp.width,
        height: baseVp.height,
      })
    }
  } finally {
    await destroy()
  }

  return outPdf.save()
}

/**
 * Add custom Header & Footer text and update PDF document metadata.
 */
export async function applyHeaderFooterAndMeta(
  data: ArrayBuffer,
  options: {
    headerText?: string
    footerText?: string
    title?: string
    author?: string
    subject?: string
  },
): Promise<Uint8Array> {
  const pdf = await loadUnencryptedPdf(data, 'This PDF')
  const smart = await embedSmartPdfFonts(
    pdf,
    `${options.headerText || ''} ${options.footerText || ''}`,
  )
  const font = smart.regular

  if (options.title !== undefined && options.title.trim()) pdf.setTitle(options.title.trim())
  if (options.author !== undefined && options.author.trim()) pdf.setAuthor(options.author.trim())
  if (options.subject !== undefined && options.subject.trim()) pdf.setSubject(options.subject.trim())

  const pages = pdf.getPages()
  const total = pages.length
  const size = 9.5

  pages.forEach((page, idx) => {
    const { width, height } = page.getSize()
    const replaceVars = (str: string) =>
      str
        .replace(/\{page\}/gi, String(idx + 1))
        .replace(/\{total\}/gi, String(total))

    if (options.headerText?.trim()) {
      const text = preparePdfDrawText(replaceVars(options.headerText.trim()), smart.isUnicode)
      const w = font.widthOfTextAtSize(text, size)
      page.drawText(text, {
        x: width / 2 - w / 2,
        y: height - 24,
        size,
        font,
        color: rgb(0.35, 0.4, 0.48),
      })
    }
    if (options.footerText?.trim()) {
      const text = preparePdfDrawText(replaceVars(options.footerText.trim()), smart.isUnicode)
      const w = font.widthOfTextAtSize(text, size)
      page.drawText(text, {
        x: width / 2 - w / 2,
        y: 18,
        size,
        font,
        color: rgb(0.35, 0.4, 0.48),
      })
    }
  })

  return pdf.save()
}

/**
 * Encrypt a PDF with user/owner password and permission controls (RC4 128-bit).
 */
export async function protectPdf(
  data: ArrayBuffer,
  userPassword: string,
  options: {
    ownerPassword?: string
    allowPrinting: boolean
    allowCopying: boolean
    allowModifying: boolean
  },
): Promise<Uint8Array> {
  // Normalize via pdf-lib first so object streams are compatible with standard encryption
  const doc = await loadUnencryptedPdf(data, 'This PDF')
  const normalizedBytes = await doc.save({ useObjectStreams: false })
  return encryptPDF(normalizedBytes, userPassword, {
    ownerPassword: options.ownerPassword || userPassword,
    allowPrinting: options.allowPrinting,
    allowHighQualityPrint: options.allowPrinting,
    allowCopying: options.allowCopying,
    allowExtraction: options.allowCopying,
    allowModifying: options.allowModifying,
    allowAnnotating: options.allowModifying,
    allowAssembly: options.allowModifying,
    allowFillingForms: options.allowModifying,
  })
}

/**
 * Unlock a password-protected PDF using the user's known password.
 */
export async function unlockPdf(
  data: ArrayBuffer,
  password: string,
): Promise<Uint8Array> {
  const { pdf: srcPdf, destroy } = await openPdfDocument(data, password)
  const outPdf = await PDFDocument.create()

  try {
    for (let i = 1; i <= srcPdf.numPages; i++) {
      const page = await srcPdf.getPage(i)
      const baseVp = page.getViewport({ scale: 1 })
      const renderVp = page.getViewport({ scale: 2 })
      const canvas = document.createElement('canvas')
      canvas.width = Math.max(1, Math.floor(renderVp.width))
      canvas.height = Math.max(1, Math.floor(renderVp.height))
      const ctx = canvas.getContext('2d')!
      ctx.fillStyle = '#ffffff'
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      await page.render({ canvasContext: ctx, viewport: renderVp, canvas }).promise
      page.cleanup()

      const blob = await canvasToBlobSafe(canvas, 'image/jpeg', 0.94)
      const jpgBytes = new Uint8Array(await blob.arrayBuffer())
      const embedded = await outPdf.embedJpg(jpgBytes)
      const newPage = outPdf.addPage([baseVp.width, baseVp.height])
      newPage.drawImage(embedded, {
        x: 0,
        y: 0,
        width: baseVp.width,
        height: baseVp.height,
      })
    }
  } finally {
    await destroy()
  }

  return outPdf.save()
}

/**
 * Flatten interactive AcroForm fields so form inputs become permanent non-editable content.
 */
export async function flattenPdfForms(
  data: ArrayBuffer,
): Promise<{ bytes: Uint8Array; fieldCount: number }> {
  const pdf = await loadUnencryptedPdf(data, 'This PDF')
  const form = pdf.getForm()
  const fields = form.getFields()
  const fieldCount = fields.length
  if (fieldCount > 0) {
    form.flatten()
  }
  const bytes = await pdf.save()
  return { bytes, fieldCount }
}

/**
 * Extracts raw embedded images (JPEG / FlateDecode PNG) directly from PDF XObjects
 * without rasterizing entire pages.
 */
export async function extractEmbeddedImagesFromPdf(
  data: ArrayBuffer,
  baseName: string,
): Promise<{
  images: { id: string; pageNumber: number; fileName: string; dataUrl: string; blob: Blob; width: number; height: number }[]
  zipBlob: Blob
}> {
  const pdf = await PDFDocument.load(data.slice(0), { ignoreEncryption: true })
  const zip = new JSZip()
  const results: {
    id: string
    pageNumber: number
    fileName: string
    dataUrl: string
    blob: Blob
    width: number
    height: number
  }[] = []
  const seenRefs = new Set<string>()
  let count = 0

  const pages = pdf.getPages()
  for (let pIdx = 0; pIdx < pages.length; pIdx++) {
    const page = pages[pIdx]
    const resources = page.node.Resources()
    if (!resources) continue
    const xObjectDict = resources.lookupMaybe(PDFName.of('XObject'), PDFDict)
    if (!xObjectDict) continue

    for (const [key, val] of xObjectDict.entries()) {
      const refTag = val.toString()
      if (seenRefs.has(refTag)) continue
      const lookedUp = pdf.context.lookup(val)
      if (!(lookedUp instanceof PDFRawStream)) continue
      const stream = lookedUp
      const subtype = stream.dict.lookup(PDFName.of('Subtype'))
      if (subtype !== PDFName.of('Image')) continue

      seenRefs.add(refTag)
      const widthObj = stream.dict.lookupMaybe(PDFName.of('Width'), PDFNumber)
      const heightObj = stream.dict.lookupMaybe(PDFName.of('Height'), PDFNumber)
      const width = widthObj?.asNumber() ?? 0
      const height = heightObj?.asNumber() ?? 0
      const filterObj = stream.dict.lookup(PDFName.of('Filter'))
      const filterName = filterObj?.toString() || ''

      if (filterName.includes('DCTDecode')) {
        // Direct JPEG bytes inside the PDF!
        count++
        const rawBytes = stream.contents
        const blob = new Blob([rawBytes.slice()], { type: 'image/jpeg' })
        const dataUrl = await new Promise<string>((resolve, reject) => {
          const r = new FileReader()
          r.onload = () => resolve(r.result as string)
          r.onerror = () => reject(new Error('Failed to encode embedded image.'))
          r.readAsDataURL(blob)
        })
        const fileName = `${stripExtension(baseName)}_img_${String(count).padStart(2, '0')}.jpg`
        zip.file(fileName, blob)
        results.push({
          id: `${pIdx}_${key.toString()}_${count}`,
          pageNumber: pIdx + 1,
          fileName,
          dataUrl,
          blob,
          width,
          height,
        })
      }
    }
  }

  const zipBlob = await zip.generateAsync({ type: 'blob' })
  return { images: results, zipBlob }
}

export interface PdfFormFieldInfo {
  name: string
  type: 'text' | 'checkbox' | 'dropdown' | 'radio'
  value: string | boolean
  options?: string[]
}

/**
 * Inspects fillable AcroForm fields inside a PDF.
 */
export async function inspectPdfFormFields(data: ArrayBuffer): Promise<PdfFormFieldInfo[]> {
  const pdf = await loadUnencryptedPdf(data, 'This PDF')
  const form = pdf.getForm()
  const fields: PdfFormFieldInfo[] = []
  for (const field of form.getFields()) {
    const name = field.getName()
    if (field instanceof PDFTextField) {
      fields.push({ name, type: 'text', value: field.getText() || '' })
    } else if (field instanceof PDFCheckBox) {
      fields.push({ name, type: 'checkbox', value: field.isChecked() })
    } else if (field instanceof PDFDropdown) {
      fields.push({
        name,
        type: 'dropdown',
        value: field.getSelected()[0] || '',
        options: field.getOptions(),
      })
    } else if (field instanceof PDFRadioGroup) {
      fields.push({
        name,
        type: 'radio',
        value: field.getSelected() || '',
        options: field.getOptions(),
      })
    }
  }
  return fields
}

/**
 * Fills AcroForm fields in a PDF and optionally flattens them into permanent content.
 * Supports Unicode/RTL text via automatic fontkit embedding when non-Latin text is supplied.
 */
export async function fillPdfFormFields(
  data: ArrayBuffer,
  values: Record<string, string | boolean>,
  flatten = false,
): Promise<Uint8Array> {
  const pdf = await loadUnencryptedPdf(data, 'This PDF')
  const form = pdf.getForm()
  const allText = Object.values(values)
    .filter((v): v is string => typeof v === 'string')
    .join(' ')
  const smart = await embedSmartPdfFonts(pdf, allText)

  for (const field of form.getFields()) {
    const name = field.getName()
    if (!(name in values)) continue
    const val = values[name]
    if (field instanceof PDFTextField) {
      field.setText(preparePdfDrawText(String(val ?? ''), smart.isUnicode))
    } else if (field instanceof PDFCheckBox) {
      if (val) field.check()
      else field.uncheck()
    } else if (field instanceof PDFDropdown && typeof val === 'string' && val) {
      field.select(val)
    } else if (field instanceof PDFRadioGroup && typeof val === 'string' && val) {
      field.select(val)
    }
  }
  if (smart.isUnicode) {
    form.updateFieldAppearances(smart.regular)
  }
  if (flatten) {
    form.flatten()
  }
  return pdf.save()
}

/**
 * Visually compares a matching page from two PDFs and returns side-by-side renders
 * plus a magenta pixel-diff highlight image and percentage of changed pixels.
 */
export async function comparePdfPagesVisually(
  bufA: ArrayBuffer,
  bufB: ArrayBuffer,
  pageNumber: number,
  scale = 1.25,
): Promise<{
  dataUrlA: string
  dataUrlB: string
  diffDataUrl: string
  diffPercent: number
  totalPagesA: number
  totalPagesB: number
}> {
  const [resA, resB] = await Promise.allSettled([openPdfDocument(bufA), openPdfDocument(bufB)])
  if (resA.status === 'rejected' || resB.status === 'rejected') {
    if (resA.status === 'fulfilled') await resA.value.destroy()
    if (resB.status === 'fulfilled') await resB.value.destroy()
    throw resA.status === 'rejected' ? resA.reason : (resB as PromiseRejectedResult).reason
  }
  const handleA = resA.value
  const handleB = resB.value
  try {
    const totalPagesA = handleA.pdf.numPages
    const totalPagesB = handleB.pdf.numPages

    const MAX_DIM = 2400
    const renderToCanvas = async (pdf: typeof handleA.pdf, pNum: number) => {
      const c = document.createElement('canvas')
      if (pNum > pdf.numPages) {
        c.width = 600
        c.height = 800
        const ctx = c.getContext('2d')!
        ctx.fillStyle = '#ffffff'
        ctx.fillRect(0, 0, c.width, c.height)
        return c
      }
      const page = await pdf.getPage(pNum)
      const baseVp = page.getViewport({ scale: 1 })
      const safeScale = Math.min(
        scale,
        MAX_DIM / Math.max(1, baseVp.width, baseVp.height),
      )
      const vp = page.getViewport({ scale: Math.max(0.1, safeScale) })
      c.width = Math.max(1, Math.floor(vp.width))
      c.height = Math.max(1, Math.floor(vp.height))
      const ctx = c.getContext('2d')!
      ctx.fillStyle = '#ffffff'
      ctx.fillRect(0, 0, c.width, c.height)
      await page.render({ canvasContext: ctx, viewport: vp, canvas: c }).promise
      page.cleanup()
      return c
    }

    const [cA, cB] = await Promise.all([
      renderToCanvas(handleA.pdf, pageNumber),
      renderToCanvas(handleB.pdf, pageNumber),
    ])

    const w = Math.max(cA.width, cB.width)
    const h = Math.max(cA.height, cB.height)

    const normA = document.createElement('canvas')
    normA.width = w
    normA.height = h
    const ctxA = normA.getContext('2d')!
    ctxA.fillStyle = '#ffffff'
    ctxA.fillRect(0, 0, w, h)
    ctxA.drawImage(cA, 0, 0)

    const normB = document.createElement('canvas')
    normB.width = w
    normB.height = h
    const ctxB = normB.getContext('2d')!
    ctxB.fillStyle = '#ffffff'
    ctxB.fillRect(0, 0, w, h)
    ctxB.drawImage(cB, 0, 0)

    const imgA = ctxA.getImageData(0, 0, w, h).data
    const imgB = ctxB.getImageData(0, 0, w, h).data

    const diffCanvas = document.createElement('canvas')
    diffCanvas.width = w
    diffCanvas.height = h
    const diffCtx = diffCanvas.getContext('2d')!
    const diffImg = diffCtx.createImageData(w, h)
    const out = diffImg.data

    let changedPixels = 0
    const totalPixels = w * h
    for (let i = 0; i < imgA.length; i += 4) {
      const dr = Math.abs(imgA[i] - imgB[i])
      const dg = Math.abs(imgA[i + 1] - imgB[i + 1])
      const db = Math.abs(imgA[i + 2] - imgB[i + 2])
      if (dr + dg + db > 38) {
        changedPixels++
        // Vivid magenta highlight for differences
        out[i] = 236
        out[i + 1] = 72
        out[i + 2] = 153
        out[i + 3] = 255
      } else {
        // Soft dimmed base image
        out[i] = Math.round(imgB[i] * 0.88 + 30)
        out[i + 1] = Math.round(imgB[i + 1] * 0.88 + 30)
        out[i + 2] = Math.round(imgB[i + 2] * 0.88 + 30)
        out[i + 3] = 255
      }
    }
    diffCtx.putImageData(diffImg, 0, 0)

    return {
      dataUrlA: normA.toDataURL('image/png'),
      dataUrlB: normB.toDataURL('image/png'),
      diffDataUrl: diffCanvas.toDataURL('image/png'),
      diffPercent: Number(((changedPixels / Math.max(1, totalPixels)) * 100).toFixed(2)),
      totalPagesA,
      totalPagesB,
    }
  } finally {
    await Promise.all([handleA.destroy(), handleB.destroy()])
  }
}

/**
 * Batch processes multiple PDFs (watermark/page-numbers or compress) and returns a ZIP.
 */
export async function batchProcessPdfsToZip(
  files: File[],
  mode: 'watermark' | 'compress',
  options: {
    watermarkText?: string
    watermarkColor?: string
    watermarkOpacity?: number
    watermarkSize?: number
    addPageNumbers?: boolean
    pageNumberPosition?: 'bottom-center' | 'bottom-right' | 'top-right'
    compressQuality?: number
    compressScale?: number
  },
): Promise<{ zipBlob: Blob; totalOrigBytes: number; totalOutBytes: number }> {
  const zip = new JSZip()
  const usedNames = new Set<string>()
  let totalOrigBytes = 0
  let totalOutBytes = 0

  for (const file of files) {
    totalOrigBytes += file.size
    const buf = await readFileAsArrayBuffer(file)
    const bytes =
      mode === 'compress'
        ? await compressPdfByRasterizing(buf, options.compressQuality ?? 0.65, options.compressScale ?? 1.25)
        : await watermarkAndNumberPdf(buf, {
            watermarkText: options.watermarkText,
            watermarkColor: options.watermarkColor,
            watermarkOpacity: options.watermarkOpacity,
            watermarkSize: options.watermarkSize,
            addPageNumbers: options.addPageNumbers,
            pageNumberPosition: options.pageNumberPosition,
          })
    totalOutBytes += bytes.byteLength
    const suffix = mode === 'compress' ? '_compressed' : '_watermarked'
    const base = `${stripExtension(file.name)}${suffix}`
    let entryName = `${base}.pdf`
    let dup = 2
    while (usedNames.has(entryName.toLowerCase())) {
      entryName = `${base}_${dup++}.pdf`
    }
    usedNames.add(entryName.toLowerCase())
    zip.file(entryName, bytes)
  }

  const zipBlob = await zip.generateAsync({ type: 'blob' })
  return { zipBlob, totalOrigBytes, totalOutBytes }
}
