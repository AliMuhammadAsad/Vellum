import fontkit from '@pdf-lib/fontkit'
import { PDFDocument, PDFFont, StandardFonts } from 'pdf-lib'

const NOTO_LATIN_URL =
  'https://cdn.jsdelivr.net/gh/notofonts/latin-greek-cyrillic@NotoSans-v2.013/fonts/NotoSans/hinted/ttf/NotoSans-Regular.ttf'
const NOTO_ARABIC_URL =
  'https://cdn.jsdelivr.net/gh/notofonts/arabic@NotoNaskhArabic-v2.016/fonts/NotoNaskhArabic/hinted/ttf/NotoNaskhArabic-Regular.ttf'
const MAX_FONT_BYTES = 5 * 1024 * 1024 // 5 MB safety cap

const fontBytesCache = new Map<string, Uint8Array>()

export function hasRtlCharacters(text: string): boolean {
  return /[\u0590-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/.test(text)
}

export function needsUnicodePdfFont(text: string): boolean {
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

async function fetchFontBytes(url: string): Promise<Uint8Array | null> {
  const cached = fontBytesCache.get(url)
  if (cached) return cached
  try {
    const signal =
      typeof AbortSignal !== 'undefined' && 'timeout' in AbortSignal
        ? AbortSignal.timeout(10_000)
        : undefined
    const res = await fetch(url, { signal })
    if (!res.ok) return null
    const contentLen = Number(res.headers.get('content-length') || 0)
    if (contentLen > MAX_FONT_BYTES) return null
    const buf = await res.arrayBuffer()
    if (buf.byteLength > MAX_FONT_BYTES) return null
    const bytes = new Uint8Array(buf)
    fontBytesCache.set(url, bytes)
    return bytes
  } catch {
    return null
  }
}

export interface SmartPdfFonts {
  regular: PDFFont
  bold: PDFFont
  italic: PDFFont
  boldItalic: PDFFont
  isUnicode: boolean
  isRtl: boolean
}

/**
 * Embeds standard Helvetica fonts for Latin text, or automatically registers
 * @pdf-lib/fontkit and embeds Noto Sans / Noto Naskh Arabic when non-Latin
 * or RTL scripts (Urdu, Arabic, Persian, Cyrillic, Greek, etc.) are detected.
 */
export async function embedSmartPdfFonts(
  pdf: PDFDocument,
  sampleText: string,
): Promise<SmartPdfFonts> {
  const regularStd = await pdf.embedFont(StandardFonts.Helvetica)
  const boldStd = await pdf.embedFont(StandardFonts.HelveticaBold)
  const italicStd = await pdf.embedFont(StandardFonts.HelveticaOblique)
  const boldItalicStd = await pdf.embedFont(StandardFonts.HelveticaBoldOblique)

  if (!needsUnicodePdfFont(sampleText)) {
    return {
      regular: regularStd,
      bold: boldStd,
      italic: italicStd,
      boldItalic: boldItalicStd,
      isUnicode: false,
      isRtl: false,
    }
  }

  const isRtl = hasRtlCharacters(sampleText)
  const url = isRtl ? NOTO_ARABIC_URL : NOTO_LATIN_URL
  const bytes = await fetchFontBytes(url)
  if (!bytes) {
    return {
      regular: regularStd,
      bold: boldStd,
      italic: italicStd,
      boldItalic: boldItalicStd,
      isUnicode: false,
      isRtl,
    }
  }

  try {
    pdf.registerFontkit(fontkit)
    const unicodeFont = await pdf.embedFont(bytes, { subset: true })
    return {
      regular: unicodeFont,
      bold: unicodeFont,
      italic: unicodeFont,
      boldItalic: unicodeFont,
      isUnicode: true,
      isRtl,
    }
  } catch {
    return {
      regular: regularStd,
      bold: boldStd,
      italic: italicStd,
      boldItalic: boldItalicStd,
      isUnicode: false,
      isRtl,
    }
  }
}

/**
 * Formats text safely for pdf-lib drawText(). When a Unicode font is embedded,
 * preserves full Unicode characters and reverses RTL visual runs for LTR layout.
 * When using standard WinAnsi fonts, safely replaces unsupported glyphs.
 */
export function preparePdfDrawText(text: string, isUnicode: boolean): string {
  const cleaned = text.replace(/\u00A0/g, ' ').replace(/\r/g, '')
  if (!isUnicode) {
    return cleaned
      .replace(/[\u2018\u2019]/g, "'")
      .replace(/[\u201C\u201D]/g, '"')
      .replace(/\u2013/g, '-')
      .replace(/\u2014/g, '--')
      .replace(/\u2026/g, '...')
      .replace(/\u2022/g, '*')
      .replace(/[^\x20-\x7E\xA0-\xFF\u20AC]/g, ' ')
  }
  if (!hasRtlCharacters(cleaned)) {
    return cleaned
  }
  // Visual RTL ordering for pdf-lib's LTR text drawing engine:
  // Reverse token order and reverse individual RTL character runs while keeping LTR/number runs intact
  const tokens = cleaned.split(/(\s+)/)
  return tokens
    .reverse()
    .map((tok) => (hasRtlCharacters(tok) ? Array.from(tok).reverse().join('') : tok))
    .join('')
}
