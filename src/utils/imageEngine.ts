import { PDFDocument } from 'pdf-lib'
import JSZip from 'jszip'
import DOMPurify from 'dompurify'

export type ImageOutputFormat =
  | 'image/png'
  | 'image/jpeg'
  | 'image/webp'
  | 'image/avif'
  | 'image/bmp'
  | 'image/x-icon'

export const ACCEPTED_IMAGE_EXTENSIONS =
  'image/*,.heic,.heif,.tif,.tiff,.svg,.bmp,.avif,.gif,.webp,.png,.jpg,.jpeg'

export function isSupportedImageFile(file: File): boolean {
  if (file.type.startsWith('image/')) return true
  const lower = file.name.toLowerCase()
  return /\.(png|jpe?g|webp|gif|bmp|avif|svg|heic|heif|tiff?|ico)$/i.test(lower)
}

export function getExtensionForImageFormat(format: ImageOutputFormat): string {
  switch (format) {
    case 'image/png':
      return 'png'
    case 'image/jpeg':
      return 'jpg'
    case 'image/webp':
      return 'webp'
    case 'image/avif':
      return 'avif'
    case 'image/bmp':
      return 'bmp'
    case 'image/x-icon':
      return 'ico'
  }
}

export interface PassportPreset {
  id: string
  name: string
  country: string
  widthMm: number
  heightMm: number
  widthPx300: number
  heightPx300: number
  recommendedBg: string
}

export const PASSPORT_PRESETS: PassportPreset[] = [
  {
    id: 'us-passport',
    name: 'US Passport / Visa (2×2 in)',
    country: 'United States',
    widthMm: 50.8,
    heightMm: 50.8,
    widthPx300: 600,
    heightPx300: 600,
    recommendedBg: '#FFFFFF',
  },
  {
    id: 'eu-uk-passport',
    name: 'UK / EU / Schengen (35×45 mm)',
    country: 'UK & Europe',
    widthMm: 35,
    heightMm: 45,
    widthPx300: 413,
    heightPx300: 531,
    recommendedBg: '#F1F5F9',
  },
  {
    id: 'india-passport',
    name: 'India Passport (35×45 mm)',
    country: 'India',
    widthMm: 35,
    heightMm: 45,
    widthPx300: 413,
    heightPx300: 531,
    recommendedBg: '#FFFFFF',
  },
  {
    id: 'pk-passport',
    name: 'Pakistan / CNIC / Visa (35×45 mm)',
    country: 'Pakistan',
    widthMm: 35,
    heightMm: 45,
    widthPx300: 413,
    heightPx300: 531,
    recommendedBg: '#1E64B4',
  },
  {
    id: 'canada-passport',
    name: 'Canada Passport (50×70 mm)',
    country: 'Canada',
    widthMm: 50,
    heightMm: 70,
    widthPx300: 591,
    heightPx300: 827,
    recommendedBg: '#FFFFFF',
  },
  {
    id: 'china-passport',
    name: 'China Visa / Passport (33×48 mm)',
    country: 'China',
    widthMm: 33,
    heightMm: 48,
    widthPx300: 390,
    heightPx300: 567,
    recommendedBg: '#FFFFFF',
  },
  {
    id: 'linkedin',
    name: 'LinkedIn Profile (800×800 px)',
    country: 'Social',
    widthMm: 67.7,
    heightMm: 67.7,
    widthPx300: 800,
    heightPx300: 800,
    recommendedBg: '#E2E8F0',
  },
  {
    id: 'instagram-post',
    name: 'Instagram Square (1080×1080 px)',
    country: 'Social',
    widthMm: 91.4,
    heightMm: 91.4,
    widthPx300: 1080,
    heightPx300: 1080,
    recommendedBg: '#FFFFFF',
  },
]

export const BACKGROUND_SWATCHES = [
  { name: 'Transparent', value: 'transparent' },
  { name: 'Pure White', value: '#FFFFFF' },
  { name: 'Off-White', value: '#F3F4F6' },
  { name: 'Passport Blue', value: '#1E64B4' },
  { name: 'Sky Blue', value: '#3B82F6' },
  { name: 'Light Blue', value: '#D6EAFF' },
  { name: 'Studio Gray', value: '#94A3B8' },
  { name: 'Crimson Red', value: '#C8102E' },
  { name: 'Deep Navy', value: '#0F172A' },
]

export function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('Could not decode image file.'))
    img.src = src
  })
}

/**
 * Decodes ANY image file (HEIC/HEIF, TIFF, SVG, PNG, JPG, WebP, BMP, AVIF, GIF)
 * into a clean HTMLCanvasElement 100% locally in the browser.
 */
export async function decodeAnyImageToCanvas(
  file: File,
  options?: { svgScale?: number; maxDimension?: number },
): Promise<HTMLCanvasElement> {
  const lower = file.name.toLowerCase()
  const maxDim = options?.maxDimension ?? 4096

  // 1. HEIC / HEIF (iPhone photos)
  if (lower.endsWith('.heic') || lower.endsWith('.heif') || file.type === 'image/heic' || file.type === 'image/heif') {
    const heic2anyMod = await import('heic2any')
    const heic2any = heic2anyMod.default
    const converted = await heic2any({ blob: file, toType: 'image/png', quality: 0.95 })
    const pngBlob = Array.isArray(converted) ? converted[0] : converted
    const url = URL.createObjectURL(pngBlob)
    try {
      const img = await loadImageElement(url)
      return drawScaledToCanvas(img, maxDim)
    } finally {
      URL.revokeObjectURL(url)
    }
  }

  // 2. TIFF / TIF
  if (lower.endsWith('.tif') || lower.endsWith('.tiff') || file.type === 'image/tiff') {
    const UTIF = (await import('utif2')).default
    const buf = await file.arrayBuffer()
    const ifds = UTIF.decode(buf)
    if (!ifds.length) throw new Error('No image frames found in TIFF file.')
    UTIF.decodeImage(buf, ifds[0])
    const rgba = UTIF.toRGBA8(ifds[0])
    const w = ifds[0].width
    const h = ifds[0].height
    const rawCanvas = document.createElement('canvas')
    rawCanvas.width = w
    rawCanvas.height = h
    const rawCtx = rawCanvas.getContext('2d')!
    const imgData = rawCtx.createImageData(w, h)
    imgData.data.set(rgba)
    rawCtx.putImageData(imgData, 0, 0)
    return clampCanvasSize(rawCanvas, maxDim)
  }

  // 3. SVG (sanitize with DOMPurify before rendering via Blob URL at requested scale)
  if (lower.endsWith('.svg') || file.type === 'image/svg+xml') {
    const rawText = await file.text()
    const cleanSvg = DOMPurify.sanitize(rawText, {
      USE_PROFILES: { svg: true, svgFilters: true },
      FORBID_TAGS: ['foreignObject', 'script'],
    })
    const blob = new Blob([cleanSvg], { type: 'image/svg+xml;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    try {
      const img = await loadImageElement(url)
      const svgScale = options?.svgScale ?? 2
      const baseW = img.naturalWidth || 512
      const baseH = img.naturalHeight || 512
      const targetW = Math.min(maxDim, Math.max(1, Math.round(baseW * svgScale)))
      const targetH = Math.min(maxDim, Math.max(1, Math.round(baseH * svgScale)))
      const canvas = document.createElement('canvas')
      canvas.width = targetW
      canvas.height = targetH
      const ctx = canvas.getContext('2d')!
      ctx.imageSmoothingEnabled = true
      ctx.imageSmoothingQuality = 'high'
      ctx.drawImage(img, 0, 0, targetW, targetH)
      return canvas
    } finally {
      URL.revokeObjectURL(url)
    }
  }

  // 4. Standard browser-supported images (PNG, JPEG, WebP, BMP, AVIF, GIF, ICO)
  const url = URL.createObjectURL(file)
  try {
    const img = await loadImageElement(url)
    return drawScaledToCanvas(img, maxDim)
  } finally {
    URL.revokeObjectURL(url)
  }
}

function drawScaledToCanvas(img: HTMLImageElement, maxDim: number): HTMLCanvasElement {
  const scale = Math.min(1, maxDim / Math.max(1, img.naturalWidth, img.naturalHeight))
  const w = Math.max(1, Math.round(img.naturalWidth * scale))
  const h = Math.max(1, Math.round(img.naturalHeight * scale))
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')!
  ctx.imageSmoothingEnabled = true
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(img, 0, 0, w, h)
  return canvas
}

function clampCanvasSize(src: HTMLCanvasElement, maxDim: number): HTMLCanvasElement {
  if (src.width <= maxDim && src.height <= maxDim) return src
  const scale = maxDim / Math.max(src.width, src.height)
  const out = document.createElement('canvas')
  out.width = Math.max(1, Math.round(src.width * scale))
  out.height = Math.max(1, Math.round(src.height * scale))
  const ctx = out.getContext('2d')!
  ctx.imageSmoothingEnabled = true
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(src, 0, 0, out.width, out.height)
  return out
}

/**
 * Pure binary Windows 32-bit BGRA BMP encoder.
 */
export function encodeCanvasToBmpBlob(canvas: HTMLCanvasElement): Blob {
  const w = canvas.width
  const h = canvas.height
  const ctx = canvas.getContext('2d')!
  const rgba = ctx.getImageData(0, 0, w, h).data
  const pixelBytes = w * h * 4
  const fileSize = 54 + pixelBytes
  const buf = new ArrayBuffer(fileSize)
  const view = new DataView(buf)

  // BITMAPFILEHEADER (14 bytes)
  view.setUint8(0, 0x42) // 'B'
  view.setUint8(1, 0x4d) // 'M'
  view.setUint32(2, fileSize, true)
  view.setUint32(10, 54, true)

  // BITMAPINFOHEADER (40 bytes)
  view.setUint32(14, 40, true)
  view.setInt32(18, w, true)
  view.setInt32(22, -h, true) // top-down DIB
  view.setUint16(26, 1, true)
  view.setUint16(28, 32, true)
  view.setUint32(34, pixelBytes, true)

  const out = new Uint8Array(buf, 54)
  for (let i = 0; i < rgba.length; i += 4) {
    out[i] = rgba[i + 2] // B
    out[i + 1] = rgba[i + 1] // G
    out[i + 2] = rgba[i] // R
    out[i + 3] = rgba[i + 3] // A
  }
  return new Blob([buf], { type: 'image/bmp' })
}

/**
 * Encodes a canvas into a multi-size Windows Favicon .ico (16x16, 32x32, 48x48 PNG frames).
 */
export async function encodeCanvasToIcoBlob(
  canvas: HTMLCanvasElement,
  sizes: number[] = [16, 32, 48],
): Promise<Blob> {
  const frames: { size: number; bytes: Uint8Array }[] = []
  for (const sz of sizes) {
    const c = document.createElement('canvas')
    c.width = sz
    c.height = sz
    const ctx = c.getContext('2d')!
    ctx.imageSmoothingEnabled = true
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(canvas, 0, 0, sz, sz)
    const blob = await new Promise<Blob>((resolve, reject) =>
      c.toBlob((b) => (b ? resolve(b) : reject(new Error('Failed to encode ICO frame.'))), 'image/png'),
    )
    frames.push({ size: sz, bytes: new Uint8Array(await blob.arrayBuffer()) })
  }

  const headerSize = 6 + frames.length * 16
  const totalSize = headerSize + frames.reduce((sum, f) => sum + f.bytes.byteLength, 0)
  const buf = new ArrayBuffer(totalSize)
  const view = new DataView(buf)
  const out = new Uint8Array(buf)

  // ICONDIR
  view.setUint16(0, 0, true) // reserved
  view.setUint16(2, 1, true) // type = ICO
  view.setUint16(4, frames.length, true)

  let offset = headerSize
  frames.forEach((frame, idx) => {
    const entryOffset = 6 + idx * 16
    view.setUint8(entryOffset, frame.size >= 256 ? 0 : frame.size)
    view.setUint8(entryOffset + 1, frame.size >= 256 ? 0 : frame.size)
    view.setUint8(entryOffset + 2, 0)
    view.setUint8(entryOffset + 3, 0)
    view.setUint16(entryOffset + 4, 1, true)
    view.setUint16(entryOffset + 6, 32, true)
    view.setUint32(entryOffset + 8, frame.bytes.byteLength, true)
    view.setUint32(entryOffset + 12, offset, true)
    out.set(frame.bytes, offset)
    offset += frame.bytes.byteLength
  })

  return new Blob([buf], { type: 'image/x-icon' })
}

/**
 * Generates a complete Favicon & App Icon Pack ZIP (favicon.ico + 16/32/48/180/192/512 PNGs).
 */
export async function generateFaviconPackZip(canvas: HTMLCanvasElement): Promise<Blob> {
  const zip = new JSZip()
  const ico = await encodeCanvasToIcoBlob(canvas, [16, 32, 48])
  zip.file('favicon.ico', ico)

  const pngTargets = [
    { name: 'favicon-16x16.png', size: 16 },
    { name: 'favicon-32x32.png', size: 32 },
    { name: 'favicon-48x48.png', size: 48 },
    { name: 'apple-touch-icon.png', size: 180 },
    { name: 'icon-192.png', size: 192 },
    { name: 'icon-512.png', size: 512 },
  ]

  for (const t of pngTargets) {
    const c = document.createElement('canvas')
    c.width = t.size
    c.height = t.size
    const ctx = c.getContext('2d')!
    ctx.imageSmoothingEnabled = true
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(canvas, 0, 0, t.size, t.size)
    const blob = await new Promise<Blob>((resolve, reject) =>
      c.toBlob((b) => (b ? resolve(b) : reject(new Error('Failed to encode icon PNG.'))), 'image/png'),
    )
    zip.file(t.name, blob)
  }

  return zip.generateAsync({ type: 'blob' })
}

export async function encodeCanvasToFormatBlob(
  canvas: HTMLCanvasElement,
  format: ImageOutputFormat,
  quality: number,
): Promise<Blob> {
  if (format === 'image/bmp') {
    return encodeCanvasToBmpBlob(canvas)
  }
  if (format === 'image/x-icon') {
    return encodeCanvasToIcoBlob(canvas, [16, 32, 48])
  }
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob((b) => resolve(b), format, quality),
  )
  if (blob) return blob
  // Fallback to WebP if browser doesn't support AVIF encoding
  if (format === 'image/avif') {
    return new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error('Failed to encode image.'))),
        'image/webp',
        quality,
      ),
    )
  }
  throw new Error(`Failed to encode image as ${format}.`)
}

/**
 * Instant, 100% offline-capable smart background remover.
 * Samples border pixels (or user-clicked point) and performs a BFS flood-fill
 * with smooth feathering on edge pixels for clean cutouts.
 */
export function smartFloodFillRemoveBg(
  sourceCanvas: HTMLCanvasElement,
  options: {
    tolerance: number // 5..120
    feather: number // 0..40
    seedPoint?: { x: number; y: number } // optional normalized 0..1 click point
  },
): HTMLCanvasElement {
  const w = sourceCanvas.width
  const h = sourceCanvas.height
  const out = document.createElement('canvas')
  out.width = w
  out.height = h
  const ctx = out.getContext('2d')!
  ctx.drawImage(sourceCanvas, 0, 0)
  const imgData = ctx.getImageData(0, 0, w, h)
  const data = imgData.data

  // Collect reference background colors from corners/edges or user seed
  const refColors: [number, number, number][] = []
  const seeds: [number, number][] = []

  if (options.seedPoint) {
    const sx = Math.min(w - 1, Math.max(0, Math.round(options.seedPoint.x * w)))
    const sy = Math.min(h - 1, Math.max(0, Math.round(options.seedPoint.y * h)))
    seeds.push([sx, sy])
    const idx = (sy * w + sx) * 4
    refColors.push([data[idx], data[idx + 1], data[idx + 2]])
  } else {
    // Sample along top, left, and right edges (avoids cutting off shoulders at bottom center)
    const stepX = Math.max(1, Math.floor(w / 16))
    const stepY = Math.max(1, Math.floor(h / 16))
    for (let x = 0; x < w; x += stepX) {
      seeds.push([x, 0])
      const idx = x * 4
      refColors.push([data[idx], data[idx + 1], data[idx + 2]])
    }
    for (let y = 0; y < Math.floor(h * 0.72); y += stepY) {
      seeds.push([0, y], [w - 1, y])
      const idxL = y * w * 4
      const idxR = (y * w + (w - 1)) * 4
      refColors.push([data[idxL], data[idxL + 1], data[idxL + 2]])
      refColors.push([data[idxR], data[idxR + 1], data[idxR + 2]])
    }
  }

  // Average dominant background cluster (use median-like representative from corners)
  const tol = options.tolerance
  const feather = options.feather

  const minColorDist = (r: number, g: number, b: number) => {
    let best = 999
    for (let i = 0; i < refColors.length; i++) {
      const dr = r - refColors[i][0]
      const dg = g - refColors[i][1]
      const db = b - refColors[i][2]
      const d = Math.sqrt(dr * dr * 0.3 + dg * dg * 0.59 + db * db * 0.11) * 1.65
      if (d < best) best = d
    }
    return best
  }

  const visited = new Uint8Array(w * h)
  const alphaMask = new Float32Array(w * h)
  alphaMask.fill(1)

  const queue = new Int32Array(w * h)
  let head = 0
  let tail = 0

  for (const [sx, sy] of seeds) {
    const p = sy * w + sx
    if (!visited[p]) {
      visited[p] = 1
      queue[tail++] = p
    }
  }

  while (head < tail) {
    const p = queue[head++]
    const idx = p * 4
    const dist = minColorDist(data[idx], data[idx + 1], data[idx + 2])

    if (dist <= tol) {
      alphaMask[p] = 0
      const x = p % w
      const y = (p - x) / w

      if (x > 0 && !visited[p - 1]) {
        visited[p - 1] = 1
        queue[tail++] = p - 1
      }
      if (x < w - 1 && !visited[p + 1]) {
        visited[p + 1] = 1
        queue[tail++] = p + 1
      }
      if (y > 0 && !visited[p - w]) {
        visited[p - w] = 1
        queue[tail++] = p - w
      }
      if (y < h - 1 && !visited[p + w]) {
        visited[p + w] = 1
        queue[tail++] = p + w
      }
    } else if (feather > 0 && dist <= tol + feather) {
      const t = (dist - tol) / feather
      alphaMask[p] = Math.min(alphaMask[p], t)
    }
  }

  // Apply mask smoothly
  for (let i = 0; i < w * h; i++) {
    data[i * 4 + 3] = Math.round(data[i * 4 + 3] * alphaMask[i])
  }

  ctx.putImageData(imgData, 0, 0)
  return out
}

/**
 * Client-side neural background removal via @imgly/background-removal.
 * Uses reliable jsDelivr / unpkg CDN publicPaths so staticimgly CORS/network blocks don't fail.
 */
export async function aiRemoveBackground(
  imageBlob: Blob,
  onProgress?: (label: string, ratio: number) => void,
): Promise<Blob> {
  const mod = await import('@imgly/background-removal')
  const removeBackground = mod.removeBackground
  const publicPaths = [
    'https://cdn.jsdelivr.net/npm/@imgly/background-removal-data@1.7.0/dist/',
    'https://unpkg.com/@imgly/background-removal-data@1.7.0/dist/',
  ]

  let lastError: unknown = null
  for (const publicPath of publicPaths) {
    try {
      return await removeBackground(imageBlob, {
        publicPath,
        model: 'isnet_fp16',
        progress: (key: string, current: number, total: number) => {
          if (onProgress && total > 0) {
            onProgress(key, Math.min(1, current / total))
          }
        },
      })
    } catch (err) {
      lastError = err
    }
  }
  throw lastError
}

/**
 * Generates a print-ready Passport Sheet (4x6 in, 5x7 in, or A4) at 300/450/600 DPI
 * with configurable copy count and optional dashed cut lines.
 */
export function generatePassportPrintSheet(
  photoCanvas: HTMLCanvasElement,
  options: {
    photoWidthMm: number
    photoHeightMm: number
    sheetSize: '4x6' | '5x7' | 'A4'
    showCutLines: boolean
    copies?: number
    dpi?: number
  },
): { canvas: HTMLCanvasElement; placed: number; maxCopies: number; sheetWidthMm: number; sheetHeightMm: number } {
  const dpi = options.dpi ?? 300
  const mmToPx = (mm: number) => Math.round((mm / 25.4) * dpi)

  const sheetWidthMm = options.sheetSize === '4x6' ? 152.4 : options.sheetSize === '5x7' ? 177.8 : 210
  const sheetHeightMm = options.sheetSize === '4x6' ? 101.6 : options.sheetSize === '5x7' ? 127 : 297

  const sheetW = mmToPx(sheetWidthMm)
  const sheetH = mmToPx(sheetHeightMm)

  const photoW = mmToPx(options.photoWidthMm)
  const photoH = mmToPx(options.photoHeightMm)
  const gap = mmToPx(3)
  const margin = mmToPx(5)

  const cols = Math.max(1, Math.floor((sheetW - margin * 2 + gap) / (photoW + gap)))
  const rows = Math.max(1, Math.floor((sheetH - margin * 2 + gap) / (photoH + gap)))
  const maxCopies = cols * rows
  const totalCopies = options.copies && options.copies > 0 ? Math.min(options.copies, maxCopies) : maxCopies

  const usedRows = Math.ceil(totalCopies / cols)
  const usedCols = Math.min(cols, totalCopies)
  const gridW = usedCols * photoW + (usedCols - 1) * gap
  const gridH = usedRows * photoH + (usedRows - 1) * gap
  const startX = Math.round((sheetW - gridW) / 2)
  const startY = Math.round((sheetH - gridH) / 2)

  const sheet = document.createElement('canvas')
  sheet.width = sheetW
  sheet.height = sheetH
  const ctx = sheet.getContext('2d')!
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, sheetW, sheetH)

  let placed = 0
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if (placed >= totalCopies) break
      const x = startX + c * (photoW + gap)
      const y = startY + r * (photoH + gap)
      ctx.drawImage(photoCanvas, x, y, photoW, photoH)

      if (options.showCutLines) {
        ctx.save()
        ctx.strokeStyle = '#cbd5e1'
        ctx.lineWidth = Math.max(2, Math.round(dpi / 150))
        ctx.setLineDash([Math.round(dpi / 38), Math.round(dpi / 50)])
        ctx.strokeRect(x, y, photoW, photoH)
        ctx.restore()
      }
      placed++
    }
  }

  return { canvas: sheet, placed, maxCopies, sheetWidthMm, sheetHeightMm }
}

/**
 * Wraps the high-DPI passport sheet into an exact physical-dimension PDF (72 pt = 1 inch)
 * so printing at 100% scale yields exact millimeter passport photos.
 */
export async function generatePassportSheetPdfBytes(
  sheetCanvas: HTMLCanvasElement,
  sheetWidthMm: number,
  sheetHeightMm: number,
): Promise<Uint8Array> {
  const blob = await new Promise<Blob>((resolve, reject) =>
    sheetCanvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('Failed to encode passport sheet image.'))),
      'image/jpeg',
      0.96,
    ),
  )
  const jpgBytes = new Uint8Array(await blob.arrayBuffer())
  const pdf = await PDFDocument.create()
  const ptW = (sheetWidthMm / 25.4) * 72
  const ptH = (sheetHeightMm / 25.4) * 72
  const page = pdf.addPage([ptW, ptH])
  const embedded = await pdf.embedJpg(jpgBytes)
  page.drawImage(embedded, { x: 0, y: 0, width: ptW, height: ptH })
  return pdf.save()
}

export async function convertImageFile(
  file: File,
  options: {
    format: ImageOutputFormat
    quality: number
    width?: number
    height?: number
    maintainAspect: boolean
    backgroundColor?: string
    svgScale?: number
    watermarkText?: string
  },
): Promise<{ blob: Blob; width: number; height: number; previewUrl: string }> {
  const srcCanvas = await decodeAnyImageToCanvas(file, {
    svgScale: options.svgScale ?? 2,
    maxDimension: 4096,
  })
  let targetW = options.width || srcCanvas.width
  let targetH = options.height || srcCanvas.height

  if (options.maintainAspect) {
    if (options.width && !options.height) {
      targetH = Math.round((srcCanvas.height / srcCanvas.width) * options.width)
    } else if (options.height && !options.width) {
      targetW = Math.round((srcCanvas.width / srcCanvas.height) * options.height)
    } else if (options.width && options.height) {
      const ratio = Math.min(options.width / srcCanvas.width, options.height / srcCanvas.height)
      targetW = Math.round(srcCanvas.width * ratio)
      targetH = Math.round(srcCanvas.height * ratio)
    }
  }

  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, targetW)
  canvas.height = Math.max(1, targetH)
  const ctx = canvas.getContext('2d')!

  if (
    options.format === 'image/jpeg' ||
    options.format === 'image/bmp' ||
    (options.backgroundColor && options.backgroundColor !== 'transparent')
  ) {
    ctx.fillStyle =
      options.backgroundColor && options.backgroundColor !== 'transparent'
        ? options.backgroundColor
        : '#ffffff'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
  }

  ctx.imageSmoothingEnabled = true
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(srcCanvas, 0, 0, canvas.width, canvas.height)

  if (options.watermarkText?.trim()) {
    const text = options.watermarkText.trim()
    const fontPx = Math.max(14, Math.round(Math.min(canvas.width, canvas.height) * 0.045))
    ctx.save()
    ctx.font = `700 ${fontPx}px Inter, system-ui, sans-serif`
    ctx.fillStyle = 'rgba(255, 255, 255, 0.72)'
    ctx.shadowColor = 'rgba(0, 0, 0, 0.45)'
    ctx.shadowBlur = 4
    ctx.textAlign = 'right'
    ctx.textBaseline = 'bottom'
    ctx.fillText(text, canvas.width - Math.round(fontPx * 0.7), canvas.height - Math.round(fontPx * 0.5))
    ctx.restore()
  }

  const blob = await encodeCanvasToFormatBlob(canvas, options.format, options.quality)
  const previewUrl = canvas.toDataURL('image/png')
  return { blob, width: canvas.width, height: canvas.height, previewUrl }
}

export interface PhotoExifSummary {
  hasExif: boolean
  hasGps: boolean
  tags: { label: string; value: string }[]
}

/**
 * Pure-TypeScript JPEG APP1 EXIF parser (zero dependencies).
 * Reads Make, Model, Software, DateTime, Orientation, and detects GPS IFD presence.
 */
export async function parseJpegExifMetadata(file: File): Promise<PhotoExifSummary> {
  const empty: PhotoExifSummary = { hasExif: false, hasGps: false, tags: [] }
  try {
    const buf = await file.slice(0, 131072).arrayBuffer()
    const view = new DataView(buf)
    if (view.byteLength < 12 || view.getUint16(0, false) !== 0xffd8) return empty

    let offset = 2
    while (offset + 4 < view.byteLength) {
      const marker = view.getUint16(offset, false)
      offset += 2
      if (marker === 0xffe1) {
        const len = view.getUint16(offset, false)
        if (len < 2) break
        const start = offset + 2
        if (start + 14 > view.byteLength || start + len > view.byteLength + 2) break
        const exifHeader =
          String.fromCharCode(
            view.getUint8(start),
            view.getUint8(start + 1),
            view.getUint8(start + 2),
            view.getUint8(start + 3),
          ) === 'Exif'
        if (!exifHeader) {
          offset += len
          continue
        }

        const tiffStart = start + 6
        const little = view.getUint16(tiffStart, false) === 0x4949
        const ifdOffset = view.getUint32(tiffStart + 4, little)
        const ifdStart = tiffStart + ifdOffset
        if (ifdStart + 2 > view.byteLength) return { hasExif: true, hasGps: false, tags: [] }

        const count = view.getUint16(ifdStart, little)
        const tagNames: Record<number, string> = {
          0x010f: 'Camera Make',
          0x0110: 'Camera Model',
          0x0131: 'Software',
          0x0132: 'Date Taken',
          0x0112: 'Orientation',
          0x013b: 'Artist',
          0x8298: 'Copyright',
        }
        const tags: { label: string; value: string }[] = []
        let hasGps = false

        for (let i = 0; i < count; i++) {
          const entry = ifdStart + 2 + i * 12
          if (entry + 12 > view.byteLength) break
          const tag = view.getUint16(entry, little)
          const type = view.getUint16(entry + 2, little)
          const numValues = view.getUint32(entry + 4, little)
          if (tag === 0x8825) {
            hasGps = true
            continue
          }
          const label = tagNames[tag]
          if (!label) continue
          if (type === 2 && numValues > 0 && numValues < 256) {
            const valOffset = numValues <= 4 ? entry + 8 : tiffStart + view.getUint32(entry + 8, little)
            if (valOffset + numValues <= view.byteLength) {
              const bytes = new Uint8Array(buf, valOffset, numValues)
              const str = new TextDecoder('utf-8').decode(bytes).replace(/\0+$/, '').trim()
              if (str) tags.push({ label, value: str })
            }
          } else if (type === 3 && numValues === 1) {
            const num = view.getUint16(entry + 8, little)
            tags.push({ label, value: String(num) })
          }
        }
        return { hasExif: true, hasGps, tags }
      } else if ((marker & 0xff00) !== 0xff00) {
        break
      } else {
        const segLen = view.getUint16(offset, false)
        if (segLen < 2) break
        offset += segLen
      }
    }
    return empty
  } catch {
    return empty
  }
}

/**
 * Extracts the top distinct dominant hex colors from a canvas image.
 */
export function extractDominantPalette(canvas: HTMLCanvasElement, count = 6): string[] {
  const sample = document.createElement('canvas')
  const sw = 64
  const sh = Math.max(1, Math.round((canvas.height / Math.max(1, canvas.width)) * sw))
  sample.width = sw
  sample.height = sh
  const ctx = sample.getContext('2d')!
  ctx.drawImage(canvas, 0, 0, sw, sh)
  const data = ctx.getImageData(0, 0, sw, sh).data

  const buckets = new Map<string, { r: number; g: number; b: number; n: number }>()
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 128) continue
    const qr = Math.round(data[i] / 24) * 24
    const qg = Math.round(data[i + 1] / 24) * 24
    const qb = Math.round(data[i + 2] / 24) * 24
    const key = `${qr},${qg},${qb}`
    const prev = buckets.get(key)
    if (prev) {
      prev.r += data[i]
      prev.g += data[i + 1]
      prev.b += data[i + 2]
      prev.n += 1
    } else {
      buckets.set(key, { r: data[i], g: data[i + 1], b: data[i + 2], n: 1 })
    }
  }

  const sorted = Array.from(buckets.values()).sort((a, b) => b.n - a.n)
  const picked: { r: number; g: number; b: number }[] = []

  for (const b of sorted) {
    const r = Math.min(255, Math.round(b.r / b.n))
    const g = Math.min(255, Math.round(b.g / b.n))
    const bl = Math.min(255, Math.round(b.b / b.n))
    const tooClose = picked.some(
      (p) => Math.hypot(p.r - r, p.g - g, p.b - bl) < 42,
    )
    if (!tooClose) {
      picked.push({ r, g, b: bl })
      if (picked.length >= count) break
    }
  }

  return picked.map(
    ({ r, g, b }) =>
      `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${b.toString(16).padStart(2, '0')}`,
  )
}
