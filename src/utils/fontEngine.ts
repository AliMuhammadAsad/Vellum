export type SupportedFontType = 'ttf' | 'otf' | 'woff' | 'svg'

export interface ParsedFontInfo {
  family: string
  subfamily: string
  version: string
  copyright: string
  glyphCount: number
  unitsPerEm: number
  sourceType: SupportedFontType
  previewFontFamily: string
}

export function detectFontType(fileName: string): SupportedFontType {
  const lower = fileName.toLowerCase()
  if (lower.endsWith('.otf')) return 'otf'
  if (lower.endsWith('.woff')) return 'woff'
  if (lower.endsWith('.svg')) return 'svg'
  return 'ttf'
}

export async function inspectAndLoadFont(
  file: File,
): Promise<{ info: ParsedFontInfo; buffer: ArrayBuffer; fontFace: FontFace | null }> {
  const buffer = await file.arrayBuffer()
  const sourceType = detectFontType(file.name)
  const { Font } = await import('fonteditor-core')

  const font = Font.create(buffer, {
    type: sourceType,
    hinting: true,
    compound2simple: false,
  })
  const obj = font.get()
  const nameTable = (obj.name || {}) as Record<string, string | undefined>

  // Register live browser FontFace for instant specimen preview
  const previewFontFamily = `VellumPreview_${Date.now().toString(36)}`
  let loadedFace: FontFace | null = null
  try {
    const faceBuffer = sourceType === 'svg' ? (font.write({ type: 'ttf' }) as ArrayBuffer) : buffer.slice(0)
    const face = new FontFace(previewFontFamily, faceBuffer)
    await face.load()
    document.fonts.add(face)
    loadedFace = face
  } catch {
    // Fallback gracefully if FontFace cannot load an exotic font
  }

  return {
    buffer,
    fontFace: loadedFace,
    info: {
      family: nameTable.fontFamily || file.name.replace(/\.[^.]+$/, ''),
      subfamily: nameTable.fontSubFamily || 'Regular',
      version: nameTable.version || '1.0',
      copyright: nameTable.copyright || '',
      glyphCount: Array.isArray(obj.glyf) ? obj.glyf.length : 0,
      unitsPerEm: obj.head?.unitsPerEm || 1000,
      sourceType,
      previewFontFamily,
    },
  }
}

export async function convertFontBuffer(
  buffer: ArrayBuffer,
  sourceType: SupportedFontType,
  targetType: SupportedFontType,
): Promise<Blob> {
  const { Font } = await import('fonteditor-core')
  const font = Font.create(buffer.slice(0), {
    type: sourceType,
    hinting: true,
    compound2simple: targetType === 'otf',
  })
  const out = font.write({
    type: targetType,
    hinting: true,
  })

  const mimeMap: Record<SupportedFontType, string> = {
    ttf: 'font/ttf',
    otf: 'font/otf',
    woff: 'font/woff',
    svg: 'image/svg+xml;charset=utf-8',
  }

  if (typeof out === 'string') {
    return new Blob([out], { type: mimeMap[targetType] })
  }
  return new Blob([out as ArrayBuffer], { type: mimeMap[targetType] })
}
