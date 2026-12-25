import { PDFDocument } from 'pdf-lib'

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
    img.onerror = reject
    img.src = src
  })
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
    format: 'image/png' | 'image/jpeg' | 'image/webp'
    quality: number
    width?: number
    height?: number
    maintainAspect: boolean
    backgroundColor?: string
  },
): Promise<{ blob: Blob; width: number; height: number; previewUrl: string }> {
  const url = URL.createObjectURL(file)
  try {
    const img = await loadImageElement(url)
    let targetW = options.width || img.naturalWidth
    let targetH = options.height || img.naturalHeight

    if (options.maintainAspect) {
      if (options.width && !options.height) {
        targetH = Math.round((img.naturalHeight / img.naturalWidth) * options.width)
      } else if (options.height && !options.width) {
        targetW = Math.round((img.naturalWidth / img.naturalHeight) * options.height)
      } else if (options.width && options.height) {
        const ratio = Math.min(options.width / img.naturalWidth, options.height / img.naturalHeight)
        targetW = Math.round(img.naturalWidth * ratio)
        targetH = Math.round(img.naturalHeight * ratio)
      }
    }

    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, targetW)
    canvas.height = Math.max(1, targetH)
    const ctx = canvas.getContext('2d')!

    if (options.format === 'image/jpeg' || (options.backgroundColor && options.backgroundColor !== 'transparent')) {
      ctx.fillStyle = options.backgroundColor && options.backgroundColor !== 'transparent'
        ? options.backgroundColor
        : '#ffffff'
      ctx.fillRect(0, 0, canvas.width, canvas.height)
    }

    ctx.imageSmoothingEnabled = true
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height)

    const blob = await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error('Failed to encode converted image.'))),
        options.format,
        options.quality,
      ),
    )
    const previewUrl = canvas.toDataURL(options.format, Math.min(0.85, options.quality))
    return { blob, width: canvas.width, height: canvas.height, previewUrl }
  } finally {
    URL.revokeObjectURL(url)
  }
}
