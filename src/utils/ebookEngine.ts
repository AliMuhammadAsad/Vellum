import JSZip from 'jszip'
import { escapeHtml, sanitizeHtml } from './docEngine'

export interface EpubChapter {
  id: string
  title: string
  html: string
}

export interface ParsedEpub {
  title: string
  author: string
  language: string
  coverDataUrl?: string
  chapters: EpubChapter[]
}

const ALLOWED_COVER_MIMES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif'])
const MAX_EBOOK_DECOMPRESSED = 64 * 1024 * 1024 // 64 MB
const MAX_PALMDOC_RECORD_BYTES = 65_536
const MAX_PALMDOC_TOTAL_BYTES = 32 * 1024 * 1024 // 32 MB

function safeDecodeUriComponent(str: string): string {
  try {
    return decodeURIComponent(str)
  } catch {
    return str
  }
}

function serializeSanitizedXhtml(html: string): string {
  const doc = new DOMParser().parseFromString(sanitizeHtml(html), 'text/html')
  const serializer = new XMLSerializer()
  return Array.from(doc.body.childNodes)
    .map((node) => serializer.serializeToString(node))
    .join('\n')
}

function resolveRelativePath(baseDir: string, href: string): string {
  const cleanHref = href.split('#')[0]
  if (!baseDir) return cleanHref
  const stack = baseDir.split('/').filter(Boolean)
  for (const part of cleanHref.split('/')) {
    if (part === '..') stack.pop()
    else if (part && part !== '.') stack.push(part)
  }
  return stack.join('/')
}

export async function parseEpubFile(file: File): Promise<ParsedEpub> {
  const zip = await JSZip.loadAsync(await file.arrayBuffer())
  const parser = new DOMParser()
  let totalDecompressed = 0

  const readBoundedText = async (entry: JSZip.JSZipObject): Promise<string> => {
    const text = await entry.async('text')
    totalDecompressed += text.length * 2
    if (totalDecompressed > MAX_EBOOK_DECOMPRESSED) {
      throw new Error('EPUB exceeds the 64 MB safe decompression limit.')
    }
    return text
  }

  // 1. Locate OPF package path from META-INF/container.xml
  const containerFile = zip.file('META-INF/container.xml')
  if (!containerFile) {
    throw new Error('Invalid EPUB: missing META-INF/container.xml')
  }
  const containerXml = parser.parseFromString(await readBoundedText(containerFile), 'application/xml')
  const rootfileEl = containerXml.querySelector('rootfile')
  const opfPath = rootfileEl?.getAttribute('full-path')
  if (!opfPath) throw new Error('Invalid EPUB: could not locate OPF package.')

  const opfFile = zip.file(opfPath)
  if (!opfFile) throw new Error(`Invalid EPUB: missing ${opfPath}`)
  const opfDir = opfPath.includes('/') ? opfPath.slice(0, opfPath.lastIndexOf('/')) : ''
  const opfDoc = parser.parseFromString(await readBoundedText(opfFile), 'application/xml')

  const getMeta = (tag: string) =>
    opfDoc.getElementsByTagNameNS('*', tag)[0]?.textContent?.trim() || ''

  const title = getMeta('title') || file.name.replace(/\.epub$/i, '')
  const author = getMeta('creator') || 'Unknown Author'
  const language = getMeta('language') || 'en'

  // 2. Build manifest map
  const manifest = new Map<string, { href: string; mediaType: string; properties: string }>()
  Array.from(opfDoc.querySelectorAll('manifest > item')).forEach((item) => {
    const id = item.getAttribute('id')
    const href = item.getAttribute('href')
    if (id && href) {
      manifest.set(id, {
        href: safeDecodeUriComponent(href),
        mediaType: (item.getAttribute('media-type') || '').toLowerCase().trim(),
        properties: item.getAttribute('properties') || '',
      })
    }
  })

  // Optional cover image (strictly raster MIME allowlist)
  let coverDataUrl: string | undefined
  for (const [, entry] of manifest) {
    if (entry.properties.includes('cover-image') || entry.href.toLowerCase().includes('cover')) {
      if (ALLOWED_COVER_MIMES.has(entry.mediaType)) {
        const covFile = zip.file(resolveRelativePath(opfDir, entry.href))
        if (covFile) {
          const b64 = await covFile.async('base64')
          totalDecompressed += Math.ceil((b64.length * 3) / 4)
          if (totalDecompressed <= MAX_EBOOK_DECOMPRESSED) {
            coverDataUrl = `data:${entry.mediaType};base64,${b64}`
          }
          break
        }
      }
    }
  }

  // 3. Extract chapters in spine order
  const spineItems = Array.from(opfDoc.querySelectorAll('spine > itemref'))
  const chapters: EpubChapter[] = []

  for (let i = 0; i < spineItems.length; i++) {
    const idref = spineItems[i].getAttribute('idref')
    if (!idref) continue
    const item = manifest.get(idref)
    if (!item || !item.mediaType.includes('html')) continue

    const fullPath = resolveRelativePath(opfDir, item.href)
    const chapFile = zip.file(fullPath)
    if (!chapFile) continue

    const rawXhtml = await readBoundedText(chapFile)
    const chapDoc = parser.parseFromString(rawXhtml, 'text/html')
    const heading =
      chapDoc.querySelector('h1, h2, h3, title')?.textContent?.trim() || `Chapter ${chapters.length + 1}`
    const bodyHtml = sanitizeHtml(chapDoc.body?.innerHTML || '')
    const plainText = (chapDoc.body?.textContent || '').trim()
    if (!plainText && !bodyHtml.includes('<img')) continue

    chapters.push({
      id: `ch_${i}`,
      title: heading.slice(0, 90),
      html: bodyHtml,
    })
  }

  if (!chapters.length) {
    throw new Error('No readable chapters were found inside this EPUB.')
  }

  return { title, author, language, coverDataUrl, chapters }
}

/**
 * Parses a FictionBook 2 (.fb2) XML ebook locally into chapters & cover image.
 */
export async function parseFb2File(file: File): Promise<ParsedEpub> {
  const xml = await file.text()
  const doc = new DOMParser().parseFromString(xml, 'application/xml')
  const titleInfo = doc.getElementsByTagNameNS('*', 'title-info')[0]
  const title =
    titleInfo?.getElementsByTagNameNS('*', 'book-title')[0]?.textContent?.trim() ||
    file.name.replace(/\.fb2$/i, '')
  const firstName = titleInfo?.getElementsByTagNameNS('*', 'first-name')[0]?.textContent?.trim() || ''
  const lastName = titleInfo?.getElementsByTagNameNS('*', 'last-name')[0]?.textContent?.trim() || ''
  const author = `${firstName} ${lastName}`.trim() || 'Unknown Author'
  const language = titleInfo?.getElementsByTagNameNS('*', 'lang')[0]?.textContent?.trim() || 'en'

  let coverDataUrl: string | undefined
  const binaries = Array.from(doc.getElementsByTagNameNS('*', 'binary'))
  if (binaries.length) {
    const firstBin = binaries[0]
    const rawMime = (firstBin.getAttribute('content-type') || 'image/jpeg').toLowerCase().trim()
    const b64 = (firstBin.textContent || '').replace(/\s+/g, '')
    if (b64 && ALLOWED_COVER_MIMES.has(rawMime)) {
      coverDataUrl = `data:${rawMime};base64,${b64}`
    }
  }

  const body = doc.getElementsByTagNameNS('*', 'body')[0]
  const sections = body ? Array.from(body.children).filter((c) => c.localName === 'section') : []
  const chapters: EpubChapter[] = []

  const sectionToHtml = (sec: Element) => {
    const parts: string[] = []
    Array.from(sec.children).forEach((el) => {
      if (el.localName === 'title') {
        const t = (el.textContent || '').trim()
        if (t) parts.push(`<h2>${escapeHtml(t)}</h2>`)
      } else if (el.localName === 'p') {
        const t = (el.textContent || '').trim()
        if (t) parts.push(`<p>${escapeHtml(t)}</p>`)
      } else if (el.localName === 'subtitle') {
        const t = (el.textContent || '').trim()
        if (t) parts.push(`<h3>${escapeHtml(t)}</h3>`)
      } else if (el.localName === 'section') {
        parts.push(sectionToHtml(el))
      }
    })
    return parts.join('\n')
  }

  if (sections.length) {
    sections.forEach((sec, idx) => {
      const chTitle =
        sec.getElementsByTagNameNS('*', 'title')[0]?.textContent?.trim() || `Chapter ${idx + 1}`
      const html = sanitizeHtml(sectionToHtml(sec))
      if (html) chapters.push({ id: `fb2_${idx}`, title: chTitle.slice(0, 90), html })
    })
  } else if (body) {
    const html = sanitizeHtml(sectionToHtml(body))
    chapters.push({ id: 'fb2_0', title, html: html || '<p></p>' })
  }

  if (!chapters.length) throw new Error('No readable content found in this FB2 file.')
  return { title, author, language, coverDataUrl, chapters }
}

/**
 * Decompresses a PalmDOC LZ77 record (used by DRM-free MOBI / AZW3 ebooks).
 */
function decompressPalmDoc(input: Uint8Array): Uint8Array {
  const out: number[] = []
  let i = 0
  while (i < input.length) {
    if (out.length >= MAX_PALMDOC_RECORD_BYTES) {
      throw new Error('MOBI record exceeds safe decompression size.')
    }
    const byte = input[i++]
    if (byte === 0 || (byte >= 9 && byte <= 0x7f)) {
      out.push(byte)
    } else if (byte >= 1 && byte <= 8) {
      for (let k = 0; k < byte && i < input.length; k++) out.push(input[i++])
    } else if (byte >= 0x80 && byte <= 0xbf) {
      if (i >= input.length) break
      const next = input[i++]
      const pair = ((byte << 8) | next) & 0x3fff
      const dist = pair >> 3
      const len = (pair & 0x07) + 3
      if (dist <= 0 || dist > out.length) continue
      for (let k = 0; k < len; k++) {
        if (out.length >= MAX_PALMDOC_RECORD_BYTES) break
        const srcIdx = out.length - dist
        out.push(srcIdx >= 0 && srcIdx < out.length ? out[srcIdx] : 0x20)
      }
    } else {
      out.push(0x20, byte ^ 0x80)
    }
  }
  return new Uint8Array(out)
}

/**
 * Parses a DRM-free MOBI / AZW3 (PalmDOC) ebook locally.
 */
export async function parseMobiFile(file: File): Promise<ParsedEpub> {
  const buf = await file.arrayBuffer()
  const view = new DataView(buf)
  const bytes = new Uint8Array(buf)

  if (buf.byteLength < 86) throw new Error('Invalid MOBI / AZW3 file.')
  const rawTitle = new TextDecoder('utf-8')
    .decode(bytes.subarray(0, 32))
    .replace(/\0+$/, '')
    .replace(/_/g, ' ')
    .trim()
  const numRecords = view.getUint16(76, false)
  if (numRecords < 2 || 78 + numRecords * 8 > buf.byteLength) {
    throw new Error('Invalid or truncated MOBI / AZW3 record table.')
  }

  const offsets: number[] = []
  for (let r = 0; r < numRecords; r++) {
    offsets.push(view.getUint32(78 + r * 8, false))
  }

  // Record 0: PalmDOC header
  const rec0 = offsets[0]
  if (rec0 + 14 > buf.byteLength) {
    throw new Error('Invalid MOBI / AZW3 header offset.')
  }
  const compression = view.getUint16(rec0, false)
  const textRecordCount = view.getUint16(rec0 + 8, false)
  const encryptionType = view.getUint16(rec0 + 12, false)

  if (encryptionType !== 0) {
    throw new Error('This MOBI/AZW3 file is DRM-encrypted and cannot be opened.')
  }
  if (compression !== 1 && compression !== 2) {
    throw new Error('Unsupported MOBI compression (only uncompressed and PalmDOC LZ77 are supported).')
  }

  const chunks: Uint8Array[] = []
  const maxRec = Math.min(numRecords - 1, textRecordCount)
  let totalDecompressed = 0
  for (let r = 1; r <= maxRec; r++) {
    const start = offsets[r]
    const end = r + 1 < offsets.length ? offsets[r + 1] : buf.byteLength
    if (start > end || end > buf.byteLength) {
      throw new Error('Malformed MOBI / AZW3 record boundaries.')
    }
    const slice = bytes.subarray(start, end)
    const decoded = compression === 2 ? decompressPalmDoc(slice) : slice
    totalDecompressed += decoded.byteLength
    if (totalDecompressed > MAX_PALMDOC_TOTAL_BYTES) {
      throw new Error('MOBI / AZW3 file exceeds the 32 MB safe decompression limit.')
    }
    chunks.push(decoded)
  }

  const totalLen = chunks.reduce((s, c) => s + c.byteLength, 0)
  const combined = new Uint8Array(totalLen)
  let pos = 0
  for (const c of chunks) {
    combined.set(c, pos)
    pos += c.byteLength
  }

  const htmlRaw = new TextDecoder('utf-8', { fatal: false }).decode(combined)
  const title = rawTitle || file.name.replace(/\.(mobi|azw3)$/i, '')
  const chapters = splitHtmlIntoChapters(htmlRaw, title)
  return { title, author: 'MOBI / AZW3 Ebook', language: 'en', chapters }
}

export async function parseAnyEbookFile(file: File): Promise<ParsedEpub> {
  const lower = file.name.toLowerCase()
  if (lower.endsWith('.fb2')) return parseFb2File(file)
  if (lower.endsWith('.mobi') || lower.endsWith('.azw3')) return parseMobiFile(file)
  return parseEpubFile(file)
}

/**
 * Splits an HTML document into EPUB chapters at <h1>/<h2> boundaries.
 */
export function splitHtmlIntoChapters(html: string, fallbackTitle: string): EpubChapter[] {
  const parser = new DOMParser()
  const doc = parser.parseFromString(sanitizeHtml(html), 'text/html')
  const nodes = Array.from(doc.body.children)

  const chapters: EpubChapter[] = []
  let currentTitle = fallbackTitle || 'Chapter 1'
  let currentParts: string[] = []

  const flush = () => {
    if (currentParts.length) {
      chapters.push({
        id: `ch_${chapters.length + 1}`,
        title: currentTitle,
        html: currentParts.join('\n'),
      })
      currentParts = []
    }
  }

  for (const el of nodes) {
    const tag = el.tagName.toLowerCase()
    if ((tag === 'h1' || tag === 'h2') && currentParts.length > 0) {
      flush()
      currentTitle = el.textContent?.trim() || `Chapter ${chapters.length + 1}`
    } else if ((tag === 'h1' || tag === 'h2') && currentParts.length === 0) {
      currentTitle = el.textContent?.trim() || currentTitle
    }
    currentParts.push(el.outerHTML)
  }
  flush()

  if (!chapters.length) {
    chapters.push({
      id: 'ch_1',
      title: fallbackTitle || 'Chapter 1',
      html: sanitizeHtml(html) || '<p></p>',
    })
  }
  return chapters
}

/**
 * Compiles chapters into a spec-compliant EPUB 3.0 .epub Blob.
 */
export async function buildEpubBlob(options: {
  title: string
  author: string
  language?: string
  chapters: EpubChapter[]
}): Promise<Blob> {
  const zip = new JSZip()
  const lang = escapeHtml((options.language || 'en').replace(/[^a-zA-Z0-9-]/g, '') || 'en')
  const safeTitle = escapeHtml(options.title || 'Untitled Book')
  const safeAuthor = escapeHtml(options.author || 'Unknown Author')
  const bookId = `urn:uuid:vellum-${Date.now()}`
  const modified = new Date().toISOString().replace(/\.\d+Z$/, 'Z')

  // 1. mimetype MUST be first and uncompressed (STORE)
  zip.file('mimetype', 'application/epub+zip', { compression: 'STORE' })

  // 2. META-INF/container.xml
  zip.file(
    'META-INF/container.xml',
    `<?xml version="1.0" encoding="UTF-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles>
    <rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/>
  </rootfiles>
</container>`,
  )

  // 3. Chapter XHTML files
  const manifestItems: string[] = [
    `<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>`,
  ]
  const spineRefs: string[] = []
  const navLinks: string[] = []

  options.chapters.forEach((ch, idx) => {
    const fileName = `chapter-${idx + 1}.xhtml`
    const itemId = `chap${idx + 1}`
    const chTitle = escapeHtml(ch.title || `Chapter ${idx + 1}`)
    const cleanBody = serializeSanitizedXhtml(ch.html)

    zip.file(
      `OEBPS/${fileName}`,
      `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xml:lang="${lang}">
<head>
  <meta charset="utf-8"/>
  <title>${chTitle}</title>
  <style>body{font-family:Georgia,serif;line-height:1.7;margin:1.2em;color:#111}h1,h2,h3{font-family:system-ui,sans-serif}</style>
</head>
<body>
${cleanBody}
</body>
</html>`,
    )
    manifestItems.push(`<item id="${itemId}" href="${fileName}" media-type="application/xhtml+xml"/>`)
    spineRefs.push(`<itemref idref="${itemId}"/>`)
    navLinks.push(`<li><a href="${fileName}">${chTitle}</a></li>`)
  })

  // 4. OEBPS/nav.xhtml
  zip.file(
    'OEBPS/nav.xhtml',
    `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="${lang}">
<head><meta charset="utf-8"/><title>${safeTitle}</title></head>
<body>
  <nav epub:type="toc" id="toc">
    <h1>Table of Contents</h1>
    <ol>
      ${navLinks.join('\n      ')}
    </ol>
  </nav>
</body>
</html>`,
  )

  // 5. OEBPS/content.opf
  zip.file(
    'OEBPS/content.opf',
    `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="pub-id">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:identifier id="pub-id">${bookId}</dc:identifier>
    <dc:title>${safeTitle}</dc:title>
    <dc:creator>${safeAuthor}</dc:creator>
    <dc:language>${lang}</dc:language>
    <meta property="dcterms:modified">${modified}</meta>
  </metadata>
  <manifest>
    ${manifestItems.join('\n    ')}
  </manifest>
  <spine>
    ${spineRefs.join('\n    ')}
  </spine>
</package>`,
  )

  return zip.generateAsync({
    type: 'blob',
    mimeType: 'application/epub+zip',
    compression: 'DEFLATE',
  })
}
