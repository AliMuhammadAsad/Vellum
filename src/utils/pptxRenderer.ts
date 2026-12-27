import JSZip from 'jszip'
import { PDFDocument } from 'pdf-lib'
import { Document as DocxDocument, HeadingLevel, ImageRun, Packer, Paragraph, TextRun } from 'docx'
import { escapeHtml } from './docEngine'

const MAX_PPTX_FILE_BYTES = 100 * 1024 * 1024 // 100 MB raw file cap
const MAX_PPTX_DECOMPRESSED = 128 * 1024 * 1024 // 128 MB decompressed budget
const MAX_PPTX_SLIDES = 150
const MAX_GROUP_DEPTH = 20

interface ByteBudget {
  bytes: number
}

function consumeBudget(budget: ByteBudget, addedBytes: number) {
  budget.bytes += addedBytes
  if (budget.bytes > MAX_PPTX_DECOMPRESSED) {
    throw new Error('PowerPoint file exceeds the 128 MB safe processing limit.')
  }
}

export interface RenderedPptxSlide {
  slideNumber: number
  title: string
  lines: string[]
  dataUrl: string
  thumbDataUrl: string
  blob: Blob
  jpegBlob: Blob
}

export interface ParsedVisualPptx {
  fileName: string
  slideWidthPt: number
  slideHeightPt: number
  slides: RenderedPptxSlide[]
  slidesZipBlob: Blob
  mediaZipBlob: Blob | null
  mediaCount: number
}

type ColorScheme = Record<string, string>

interface ThemeData {
  scheme: ColorScheme
  fillStyles: Element[]
  bgFillStyles: Element[]
}

interface CoordTransform {
  offsetX: number
  offsetY: number
  scaleX: number
  scaleY: number
}

interface PlaceholderDef {
  rect: { x: number; y: number; w: number; h: number; rotDeg: number }
  isTitle: boolean
  defaultColor?: string
  defaultAlign?: string
}

function resolveRelTarget(basePath: string, target: string): string {
  const clean = target.replace(/\\/g, '/')
  if (clean.startsWith('/')) return clean.slice(1)
  const dirParts = basePath.split('/').slice(0, -1)
  for (const part of clean.split('/')) {
    if (part === '..') dirParts.pop()
    else if (part && part !== '.') dirParts.push(part)
  }
  return dirParts.join('/')
}

async function loadRelsMap(
  zip: JSZip,
  xmlPath: string,
  budget: ByteBudget,
): Promise<Map<string, { target: string; type: string }>> {
  const map = new Map<string, { target: string; type: string }>()
  const parts = xmlPath.split('/')
  const fileName = parts.pop() || ''
  const relsPath = [...parts, '_rels', `${fileName}.rels`].join('/')
  const relFile = zip.file(relsPath)
  if (!relFile) return map
  const xml = await relFile.async('text')
  consumeBudget(budget, xml.length * 2)
  const doc = new DOMParser().parseFromString(xml, 'application/xml')
  Array.from(doc.getElementsByTagNameNS('*', 'Relationship')).forEach((el) => {
    const id = el.getAttribute('Id')
    const target = el.getAttribute('Target')
    const type = el.getAttribute('Type') || ''
    if (id && target) {
      map.set(id, { target: resolveRelTarget(xmlPath, target), type })
    }
  })
  return map
}

function findDirectChild(el: Element | null, localName: string): Element | null {
  if (!el) return null
  for (let i = 0; i < el.children.length; i++) {
    if (el.children[i].localName === localName) return el.children[i]
  }
  return null
}

function parseTheme(themeDoc: Document | null): ThemeData {
  const scheme: ColorScheme = {
    dk1: '#0f172a',
    lt1: '#ffffff',
    dk2: '#1e293b',
    lt2: '#f1f5f9',
    accent1: '#4f46e5',
    accent2: '#ec4899',
    accent3: '#10b981',
    accent4: '#f59e0b',
    accent5: '#0ea5e9',
    accent6: '#8b5cf6',
    bg1: '#ffffff',
    bg2: '#f1f5f9',
    tx1: '#0f172a',
    tx2: '#334155',
  }
  const fillStyles: Element[] = []
  const bgFillStyles: Element[] = []
  if (!themeDoc) return { scheme, fillStyles, bgFillStyles }

  const clrScheme = themeDoc.getElementsByTagNameNS('*', 'clrScheme')[0]
  if (clrScheme) {
    Array.from(clrScheme.children).forEach((child) => {
      const key = child.localName
      const srgb = child.getElementsByTagNameNS('*', 'srgbClr')[0]?.getAttribute('val')
      const sys = child.getElementsByTagNameNS('*', 'sysClr')[0]?.getAttribute('lastClr')
      const val = srgb || sys
      if (val && /^[0-9a-fA-F]{6}$/.test(val)) {
        scheme[key] = `#${val}`
      }
    })
    scheme.bg1 = scheme.lt1
    scheme.bg2 = scheme.lt2
    scheme.tx1 = scheme.dk1
    scheme.tx2 = scheme.dk2
  }

  const fillStyleLst = themeDoc.getElementsByTagNameNS('*', 'fillStyleLst')[0]
  if (fillStyleLst) fillStyles.push(...Array.from(fillStyleLst.children))
  const bgFillStyleLst = themeDoc.getElementsByTagNameNS('*', 'bgFillStyleLst')[0]
  if (bgFillStyleLst) bgFillStyles.push(...Array.from(bgFillStyleLst.children))

  return { scheme, fillStyles, bgFillStyles }
}

function hexToRgbTuple(hex: string): [number, number, number] {
  const clean = hex.replace('#', '')
  const n = parseInt(clean, 16)
  if (isNaN(n)) return [15, 23, 42]
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

function parseColorToRgbTuple(cssColor: string): [number, number, number] {
  if (cssColor.startsWith('#')) return hexToRgbTuple(cssColor)
  const nums = cssColor.match(/\d+/g)?.map(Number)
  if (nums && nums.length >= 3) return [nums[0], nums[1], nums[2]]
  return [15, 23, 42]
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const rn = r / 255
  const gn = g / 255
  const bn = b / 255
  const max = Math.max(rn, gn, bn)
  const min = Math.min(rn, gn, bn)
  let h = 0
  let s = 0
  const l = (max + min) / 2
  if (max !== min) {
    const d = max - min
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
    if (max === rn) h = (gn - bn) / d + (gn < bn ? 6 : 0)
    else if (max === gn) h = (bn - rn) / d + 2
    else h = (rn - gn) / d + 4
    h /= 6
  }
  return [h, s, l]
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  const hn = ((h % 1) + 1) % 1
  const sn = Math.max(0, Math.min(1, s))
  const ln = Math.max(0, Math.min(1, l))
  if (sn === 0) {
    const v = Math.round(ln * 255)
    return [v, v, v]
  }
  const hue2rgb = (p: number, q: number, tRaw: number) => {
    let t = tRaw
    if (t < 0) t += 1
    if (t > 1) t -= 1
    if (t < 1 / 6) return p + (q - p) * 6 * t
    if (t < 1 / 2) return q
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6
    return p
  }
  const q = ln < 0.5 ? ln * (1 + sn) : ln + sn - ln * sn
  const p = 2 * ln - q
  return [
    Math.round(hue2rgb(p, q, hn + 1 / 3) * 255),
    Math.round(hue2rgb(p, q, hn) * 255),
    Math.round(hue2rgb(p, q, hn - 1 / 3) * 255),
  ]
}

function resolveColorElement(
  colorEl: Element | null,
  scheme: ColorScheme,
  phClrOverride?: string | null,
): string | null {
  if (!colorEl) return null
  const tag = colorEl.localName
  const rawVal = colorEl.getAttribute('val') || ''
  let hex = '#1e293b'

  if (tag === 'srgbClr') {
    hex = `#${rawVal}`
  } else if (tag === 'schemeClr') {
    if (rawVal === 'phClr' && phClrOverride) {
      hex = phClrOverride
    } else {
      hex = scheme[rawVal] || '#1e293b'
    }
  } else if (tag === 'prstClr') {
    hex = rawVal === 'white' ? '#ffffff' : rawVal === 'black' ? '#000000' : '#1e293b'
  } else if (tag === 'sysClr') {
    const lastClr = colorEl.getAttribute('lastClr')
    hex = lastClr && /^[0-9a-fA-F]{6}$/.test(lastClr) ? `#${lastClr}` : '#1e293b'
  } else {
    return null
  }

  if (hex.startsWith('rgb')) {
    const nums = hex.match(/\d+/g)?.map(Number)
    if (nums && nums.length >= 3) {
      hex = `#${nums[0].toString(16).padStart(2, '0')}${nums[1].toString(16).padStart(2, '0')}${nums[2].toString(16).padStart(2, '0')}`
    }
  }
  if (!/^#[0-9a-fA-F]{6}$/.test(hex)) hex = '#1e293b'

  let [r, g, b] = hexToRgbTuple(hex)
  let alpha = 1

  const alphaEl = colorEl.getElementsByTagNameNS('*', 'alpha')[0]
  if (alphaEl) {
    const a = parseInt(alphaEl.getAttribute('val') || '100000', 10)
    if (!isNaN(a)) alpha = Math.max(0, Math.min(1, a / 100000))
  }

  // Apply OOXML color transforms in document order (shade/tint in RGB, hue/sat/lum in HSL)
  for (let i = 0; i < colorEl.children.length; i++) {
    const mod = colorEl.children[i]
    const name = mod.localName
    const val = parseInt(mod.getAttribute('val') || '0', 10)
    if (isNaN(val)) continue

    if (name === 'shade') {
      const f = val / 100000
      r = Math.round(r * f)
      g = Math.round(g * f)
      b = Math.round(b * f)
    } else if (name === 'tint') {
      const f = val / 100000
      r = Math.round(r * f + 255 * (1 - f))
      g = Math.round(g * f + 255 * (1 - f))
      b = Math.round(b * f + 255 * (1 - f))
    } else if (
      name === 'hueMod' ||
      name === 'hueOff' ||
      name === 'satMod' ||
      name === 'satOff' ||
      name === 'lumMod' ||
      name === 'lumOff'
    ) {
      let [h, s, l] = rgbToHsl(r, g, b)
      if (name === 'hueMod') h = h * (val / 100000)
      else if (name === 'hueOff') h = h + val / (60000 * 360)
      else if (name === 'satMod') s = Math.max(0, Math.min(1, s * (val / 100000)))
      else if (name === 'satOff') s = Math.max(0, Math.min(1, s + val / 100000))
      else if (name === 'lumMod') l = Math.max(0, Math.min(1, l * (val / 100000)))
      else if (name === 'lumOff') l = Math.max(0, Math.min(1, l + val / 100000))
      ;[r, g, b] = hslToRgb(h, s, l)
    }
  }

  r = Math.max(0, Math.min(255, r))
  g = Math.max(0, Math.min(255, g))
  b = Math.max(0, Math.min(255, b))
  return alpha < 0.995 ? `rgba(${r},${g},${b},${alpha.toFixed(3)})` : `rgb(${r},${g},${b})`
}

function resolveColorNode(
  container: Element | null,
  scheme: ColorScheme,
  phClrOverride?: string | null,
): string | null {
  if (!container) return null
  const srgbEl = container.getElementsByTagNameNS('*', 'srgbClr')[0]
  const schemeEl = container.getElementsByTagNameNS('*', 'schemeClr')[0]
  const prstEl = container.getElementsByTagNameNS('*', 'prstClr')[0]
  const sysEl = container.getElementsByTagNameNS('*', 'sysClr')[0]
  return resolveColorElement(srgbEl || schemeEl || prstEl || sysEl || null, scheme, phClrOverride)
}

function applyClrMap(baseScheme: ColorScheme, masterDoc: Document | null): ColorScheme {
  if (!masterDoc) return baseScheme
  const clrMap = masterDoc.getElementsByTagNameNS('*', 'clrMap')[0]
  if (!clrMap) return baseScheme
  const mapped: ColorScheme = { ...baseScheme }
  const keys = ['bg1', 'tx1', 'bg2', 'tx2', 'accent1', 'accent2', 'accent3', 'accent4', 'accent5', 'accent6', 'hlink', 'folHlink']
  for (const k of keys) {
    const target = clrMap.getAttribute(k)
    if (target && baseScheme[target]) {
      mapped[k] = baseScheme[target]
    }
  }
  return mapped
}

function applyBlipEffects(
  img: HTMLImageElement,
  mediaPath: string,
  blipFill: Element | null,
  scheme: ColorScheme,
  effectCache: Map<string, HTMLCanvasElement>,
  phClrOverride?: string | null,
): HTMLImageElement | HTMLCanvasElement {
  const blip = blipFill?.getElementsByTagNameNS('*', 'blip')[0]
  if (!blip) return img

  const duotone = findDirectChild(blip, 'duotone')
  const grayscl = findDirectChild(blip, 'grayscl')
  const alphaModFix = findDirectChild(blip, 'alphaModFix')
  if (!duotone && !grayscl && !alphaModFix) return img

  let c1: [number, number, number] | null = null
  let c2: [number, number, number] | null = null
  let cacheKey = `${mediaPath}|`

  if (duotone && duotone.children.length >= 2) {
    const col1 = resolveColorElement(duotone.children[0], scheme, phClrOverride)
    const col2 = resolveColorElement(duotone.children[1], scheme, phClrOverride)
    if (col1 && col2) {
      c1 = parseColorToRgbTuple(col1)
      c2 = parseColorToRgbTuple(col2)
      cacheKey += `duotone:${c1.join(',')}:${c2.join(',')}|`
    }
  }
  if (grayscl) cacheKey += 'gray|'
  const alphaAmt = alphaModFix ? parseInt(alphaModFix.getAttribute('amt') || '100000', 10) / 100000 : 1
  if (alphaAmt < 0.995) cacheKey += `a:${alphaAmt.toFixed(3)}|`

  if (!c1 && !grayscl && alphaAmt >= 0.995) return img
  if (effectCache.has(cacheKey)) return effectCache.get(cacheKey)!

  const maxW = 1280
  const maxH = 720
  const scale = Math.min(1, maxW / Math.max(1, img.naturalWidth), maxH / Math.max(1, img.naturalHeight))
  const cw = Math.max(1, Math.round(img.naturalWidth * scale))
  const ch = Math.max(1, Math.round(img.naturalHeight * scale))
  const off = document.createElement('canvas')
  off.width = cw
  off.height = ch
  const octx = off.getContext('2d')
  if (!octx) return img
  try {
    octx.drawImage(img, 0, 0, cw, ch)
    const imgData = octx.getImageData(0, 0, cw, ch)
    const d = imgData.data

    for (let i = 0; i < d.length; i += 4) {
      if (c1 && c2) {
        const lum = (0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]) / 255
        d[i] = Math.round(c1[0] + (c2[0] - c1[0]) * lum)
        d[i + 1] = Math.round(c1[1] + (c2[1] - c1[1]) * lum)
        d[i + 2] = Math.round(c1[2] + (c2[2] - c1[2]) * lum)
      } else if (grayscl) {
        const g = Math.round(0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2])
        d[i] = g
        d[i + 1] = g
        d[i + 2] = g
      }
      if (alphaAmt < 0.995) {
        d[i + 3] = Math.round(d[i + 3] * Math.max(0, Math.min(1, alphaAmt)))
      }
    }
    octx.putImageData(imgData, 0, 0)
    effectCache.set(cacheKey, off)
    return off
  } catch {
    return img
  }
}

function buildFillFromElement(
  ctx: CanvasRenderingContext2D,
  fillEl: Element | null,
  x: number,
  y: number,
  w: number,
  h: number,
  scheme: ColorScheme,
  phClrOverride?: string | null,
): string | CanvasGradient | null {
  if (!fillEl) return null
  if (fillEl.localName === 'noFill') return null
  if (fillEl.localName === 'solidFill') {
    return resolveColorNode(fillEl, scheme, phClrOverride)
  }
  if (fillEl.localName === 'gradFill') {
    const gsList = fillEl.getElementsByTagNameNS('*', 'gs')
    const stops: { pos: number; color: string }[] = []
    Array.from(gsList).forEach((gs) => {
      const pos = Math.max(0, Math.min(1, parseInt(gs.getAttribute('pos') || '0', 10) / 100000))
      const color = resolveColorNode(gs, scheme, phClrOverride)
      if (color) stops.push({ pos, color })
    })
    if (stops.length >= 2) {
      stops.sort((a, b) => a.pos - b.pos)
      const pathEl = fillEl.getElementsByTagNameNS('*', 'path')[0]
      if (pathEl) {
        const cx = x + w * 0.45
        const cy = y + h * 0.55
        const r = Math.hypot(w, h) * 0.65
        const g = ctx.createRadialGradient(cx, cy, 4, cx, cy, Math.max(10, r))
        stops.forEach((s) => g.addColorStop(s.pos, s.color))
        return g
      }
      const lin = fillEl.getElementsByTagNameNS('*', 'lin')[0]
      const angDeg = lin ? parseInt(lin.getAttribute('ang') || '0', 10) / 60000 : 135
      const rad = (angDeg * Math.PI) / 180
      const cx = x + w / 2
      const cy = y + h / 2
      const dx = Math.cos(rad) * (w / 2)
      const dy = Math.sin(rad) * (h / 2)
      const g = ctx.createLinearGradient(cx - dx, cy - dy, cx + dx, cy + dy)
      stops.forEach((s) => g.addColorStop(s.pos, s.color))
      return g
    }
    if (stops.length === 1) return stops[0].color
  }
  return null
}

function resolveShapeFill(
  ctx: CanvasRenderingContext2D,
  spNode: Element,
  spPr: Element | null,
  x: number,
  y: number,
  w: number,
  h: number,
  theme: ThemeData,
): string | CanvasGradient | null {
  if (spPr) {
    if (findDirectChild(spPr, 'noFill')) return null
    const solid = findDirectChild(spPr, 'solidFill')
    if (solid) return buildFillFromElement(ctx, solid, x, y, w, h, theme.scheme)
    const grad = findDirectChild(spPr, 'gradFill')
    if (grad) return buildFillFromElement(ctx, grad, x, y, w, h, theme.scheme)
  }

  // Fallback to <p:style><a:fillRef idx="...">
  const style = findDirectChild(spNode, 'style')
  const fillRef = findDirectChild(style, 'fillRef')
  if (fillRef) {
    const idx = parseInt(fillRef.getAttribute('idx') || '0', 10)
    if (idx > 0) {
      const refColor = resolveColorNode(fillRef, theme.scheme)
      const styleEl =
        idx >= 1001
          ? theme.bgFillStyles[idx - 1001]
          : theme.fillStyles[idx - 1]
      if (styleEl) {
        return buildFillFromElement(ctx, styleEl, x, y, w, h, theme.scheme, refColor)
      }
      return refColor
    }
  }
  return null
}

function getXfrmRect(
  spPr: Element | null,
  tx: CoordTransform,
): { x: number; y: number; w: number; h: number; rotDeg: number } | null {
  if (!spPr) return null
  const xfrm = findDirectChild(spPr, 'xfrm')
  if (!xfrm) return null
  const off = findDirectChild(xfrm, 'off')
  const ext = findDirectChild(xfrm, 'ext')
  if (!off || !ext) return null
  const x = tx.offsetX + parseInt(off.getAttribute('x') || '0', 10) * tx.scaleX
  const y = tx.offsetY + parseInt(off.getAttribute('y') || '0', 10) * tx.scaleY
  const w = parseInt(ext.getAttribute('cx') || '0', 10) * tx.scaleX
  const h = parseInt(ext.getAttribute('cy') || '0', 10) * tx.scaleY
  const rotRaw = parseInt(xfrm.getAttribute('rot') || '0', 10)
  return { x, y, w, h, rotDeg: rotRaw ? rotRaw / 60000 : 0 }
}

function drawCustomOrPresetGeometry(
  ctx: CanvasRenderingContext2D,
  spPr: Element | null,
  x: number,
  y: number,
  w: number,
  h: number,
) {
  const custGeom = spPr ? findDirectChild(spPr, 'custGeom') : null
  if (custGeom) {
    const pathLst = findDirectChild(custGeom, 'pathLst')
    const pathEl = pathLst ? findDirectChild(pathLst, 'path') : null
    if (pathEl && pathEl.children.length > 0) {
      const pw = parseInt(pathEl.getAttribute('w') || '0', 10) || 1
      const ph = parseInt(pathEl.getAttribute('h') || '0', 10) || 1
      const sx = pw > 1 ? w / pw : 1
      const sy = ph > 1 ? h / ph : 1
      const pt = (el: Element | null) => ({
        px: x + parseInt(el?.getAttribute('x') || '0', 10) * sx,
        py: y + parseInt(el?.getAttribute('y') || '0', 10) * sy,
      })

      ctx.beginPath()
      for (let i = 0; i < pathEl.children.length; i++) {
        const cmd = pathEl.children[i]
        const name = cmd.localName
        if (name === 'moveTo') {
          const p = pt(findDirectChild(cmd, 'pt'))
          ctx.moveTo(p.px, p.py)
        } else if (name === 'lnTo') {
          const p = pt(findDirectChild(cmd, 'pt'))
          ctx.lineTo(p.px, p.py)
        } else if (name === 'cubicBezTo') {
          const pts = Array.from(cmd.children).filter((c) => c.localName === 'pt')
          if (pts.length >= 3) {
            const p1 = pt(pts[0])
            const p2 = pt(pts[1])
            const p3 = pt(pts[2])
            ctx.bezierCurveTo(p1.px, p1.py, p2.px, p2.py, p3.px, p3.py)
          }
        } else if (name === 'quadBezTo') {
          const pts = Array.from(cmd.children).filter((c) => c.localName === 'pt')
          if (pts.length >= 2) {
            const p1 = pt(pts[0])
            const p2 = pt(pts[1])
            ctx.quadraticCurveTo(p1.px, p1.py, p2.px, p2.py)
          }
        } else if (name === 'close') {
          ctx.closePath()
        }
      }
      return
    }
  }

  const geom = spPr?.getElementsByTagNameNS('*', 'prstGeom')[0]?.getAttribute('prst') || 'rect'
  ctx.beginPath()
  if (geom === 'ellipse') {
    ctx.ellipse(x + w / 2, y + h / 2, Math.abs(w) / 2, Math.abs(h) / 2, 0, 0, Math.PI * 2)
  } else if (geom === 'roundRect' || geom === 'snipRoundRect') {
    const r = Math.min(Math.abs(w), Math.abs(h)) * 0.08
    ctx.roundRect(x, y, w, h, r)
  } else {
    ctx.rect(x, y, w, h)
  }
}

function sanitizeBulletChar(raw: string | null | undefined): string {
  if (!raw) return '▸'
  const code = raw.charCodeAt(0)
  // Wingdings / Symbol Private-Use-Area glyphs don't exist in standard web fonts
  if (code >= 0xe000 && code <= 0xf8ff) return '▸'
  if (code < 0x20) return '▸'
  return raw
}

function getPlaceholderKey(phEl: Element): string {
  const type = phEl.getAttribute('type') || ''
  const idx = phEl.getAttribute('idx') || ''
  return `${type}|${idx}`
}

function collectPlaceholders(
  doc: Document | null,
  tx: CoordTransform,
  scheme: ColorScheme,
  target: Map<string, PlaceholderDef>,
) {
  if (!doc) return
  const spTree = doc.getElementsByTagNameNS('*', 'spTree')[0]
  if (!spTree) return

  Array.from(spTree.getElementsByTagNameNS('*', 'sp')).forEach((sp) => {
    const nvSpPr = findDirectChild(sp, 'nvSpPr')
    const phEl = nvSpPr?.getElementsByTagNameNS('*', 'ph')[0]
    if (!phEl) return
    const spPr = findDirectChild(sp, 'spPr')
    const rect = getXfrmRect(spPr, tx)
    if (!rect || rect.w <= 0 || rect.h <= 0) return

    const phType = phEl.getAttribute('type') || ''
    const isTitle = phType === 'title' || phType === 'ctrTitle'
    const txBody = findDirectChild(sp, 'txBody')
    const lstStyle = findDirectChild(txBody, 'lstStyle')
    const lvl1 = findDirectChild(lstStyle, 'lvl1pPr')
    const lvl1DefRPr = findDirectChild(lvl1, 'defRPr')
    const firstP = txBody ? findDirectChild(txBody, 'p') : null
    const pPr = findDirectChild(firstP, 'pPr')
    const defRPr = findDirectChild(pPr, 'defRPr')
    const defColor =
      resolveColorNode(findDirectChild(defRPr, 'solidFill'), scheme) ||
      resolveColorNode(findDirectChild(lvl1DefRPr, 'solidFill'), scheme) ||
      undefined
    const defAlign =
      pPr?.getAttribute('algn') ||
      lvl1?.getAttribute('algn') ||
      (phType === 'ctrTitle' ? 'ctr' : undefined)

    const def: PlaceholderDef = { rect, isTitle, defaultColor: defColor, defaultAlign: defAlign }
    const exactKey = getPlaceholderKey(phEl)
    target.set(exactKey, def)
    if (phType) target.set(`${phType}|`, def)
    const idx = phEl.getAttribute('idx')
    if (idx) target.set(`|${idx}`, def)
  })
}

interface TextRunStyled {
  text: string
  bold: boolean
  italic: boolean
  underline: boolean
  fontSizePx: number
  color: string
  fontFamily: string
}

function drawTextBody(
  ctx: CanvasRenderingContext2D,
  txBody: Element,
  box: { x: number; y: number; w: number; h: number },
  scheme: ColorScheme,
  defaultColor: string,
  defaultAlign: string,
  isTitlePlaceholder: boolean,
  scaleFactor: number,
) {
  const bodyPr = findDirectChild(txBody, 'bodyPr')
  const padL = (parseInt(bodyPr?.getAttribute('lIns') || '91440', 10) / 914400) * 96 * scaleFactor
  const padR = (parseInt(bodyPr?.getAttribute('rIns') || '91440', 10) / 914400) * 96 * scaleFactor
  const padT = (parseInt(bodyPr?.getAttribute('tIns') || '45720', 10) / 914400) * 96 * scaleFactor
  const padB = (parseInt(bodyPr?.getAttribute('bIns') || '45720', 10) / 914400) * 96 * scaleFactor
  const anchor = bodyPr?.getAttribute('anchor') || (isTitlePlaceholder ? 'ctr' : 't')

  const normAutofit = bodyPr ? findDirectChild(bodyPr, 'normAutofit') : null
  const initialFontScale = normAutofit?.getAttribute('fontScale')
    ? Math.max(0.55, Math.min(1, parseInt(normAutofit.getAttribute('fontScale')!, 10) / 100000))
    : 1
  const lnSpcRed = normAutofit?.getAttribute('lnSpcReduction')
    ? Math.max(0, Math.min(0.3, parseInt(normAutofit.getAttribute('lnSpcReduction')!, 10) / 100000))
    : 0
  const baseLineMult = Math.max(1.06, 1.16 - lnSpcRed * 0.4)

  const innerX = box.x + padL
  const innerW = Math.max(20, box.w - padL - padR)
  const innerH = Math.max(20, box.h - padT - padB)

  const paragraphs = Array.from(txBody.children).filter((c) => c.localName === 'p')
  interface LaidOutLine {
    runs: { text: string; run: TextRunStyled; width: number }[]
    width: number
    height: number
    align: string
    indentPx: number
    bullet?: { char: string; color: string; sizePx: number }
  }

  const layoutAtScale = (fitScale: number): LaidOutLine[] => {
    const linesOut: LaidOutLine[] = []
    const effScale = scaleFactor * fitScale

    for (const pEl of paragraphs) {
      const pPr = findDirectChild(pEl, 'pPr')
      const align = pPr?.getAttribute('algn') || defaultAlign
      const lvl = parseInt(pPr?.getAttribute('lvl') || '0', 10) || 0
      const buNone = pPr ? !!findDirectChild(pPr, 'buNone') : false
      const buCharEl = pPr ? findDirectChild(pPr, 'buChar') : null
      const buClrEl = pPr ? findDirectChild(pPr, 'buClr') : null
      const hasBullet = !buNone && (!!buCharEl || (!isTitlePlaceholder && lvl > 0))
      const bulletChar = sanitizeBulletChar(buCharEl?.getAttribute('char'))
      const bulletColor = resolveColorNode(buClrEl, scheme) || scheme.accent2 || defaultColor

      const defRPr = pPr ? findDirectChild(pPr, 'defRPr') : null
      const basePt = isTitlePlaceholder ? 38 : Math.max(15, 20 - lvl * 2)

      const runs: TextRunStyled[] = []
      Array.from(pEl.children).forEach((child) => {
        if (child.localName === 'r') {
          const tEl = findDirectChild(child, 't')
          const text = tEl?.textContent || ''
          if (!text) return
          const rPr = findDirectChild(child, 'rPr')
          const szAttr = rPr?.getAttribute('sz') || defRPr?.getAttribute('sz')
          const pt = szAttr ? parseInt(szAttr, 10) / 100 : basePt
          const fontSizePx = Math.max(9, pt * 1.333 * effScale)
          const bold =
            rPr?.getAttribute('b') === '1' ||
            (rPr?.getAttribute('b') !== '0' && (defRPr?.getAttribute('b') === '1' || isTitlePlaceholder))
          const italic = rPr?.getAttribute('i') === '1'
          const underline = !!rPr?.getAttribute('u') && rPr?.getAttribute('u') !== 'none'
          const solidFill = rPr ? findDirectChild(rPr, 'solidFill') : null
          const defFill = defRPr ? findDirectChild(defRPr, 'solidFill') : null
          const color =
            resolveColorNode(solidFill, scheme) ||
            resolveColorNode(defFill, scheme) ||
            defaultColor
          const latin = rPr?.getElementsByTagNameNS('*', 'latin')[0]?.getAttribute('typeface')
          const fontFamily =
            latin && !latin.startsWith('+')
              ? `"${latin}", Inter, system-ui, sans-serif`
              : 'Inter, system-ui, sans-serif'
          runs.push({ text, bold, italic, underline, fontSizePx, color, fontFamily })
        } else if (child.localName === 'br') {
          runs.push({
            text: '\n',
            bold: false,
            italic: false,
            underline: false,
            fontSizePx: basePt * 1.333 * effScale,
            color: defaultColor,
            fontFamily: 'Inter, system-ui, sans-serif',
          })
        }
      })

      if (!runs.length) {
        linesOut.push({
          runs: [],
          width: 0,
          height: basePt * 0.65 * effScale,
          align,
          indentPx: 0,
        })
        continue
      }

      const indentPx = (lvl * 20 + (hasBullet ? 20 : 0)) * effScale
      const availW = Math.max(30, innerW - indentPx)
      let curLine: { text: string; run: TextRunStyled; width: number }[] = []
      let curW = 0
      let curMaxH = runs[0].fontSizePx * baseLineMult
      let isFirstLineOfPara = true

      const flushLine = () => {
        linesOut.push({
          runs: curLine,
          width: curW,
          height: curMaxH,
          align,
          indentPx,
          bullet:
            isFirstLineOfPara && hasBullet
              ? { char: bulletChar, color: bulletColor, sizePx: curLine[0]?.run.fontSizePx || basePt }
              : undefined,
        })
        curLine = []
        curW = 0
        curMaxH = runs[0].fontSizePx * baseLineMult
        isFirstLineOfPara = false
      }

      for (const run of runs) {
        if (run.text === '\n') {
          flushLine()
          continue
        }
        ctx.font = `${run.italic ? 'italic ' : ''}${run.bold ? '700 ' : '400 '}${run.fontSizePx}px ${run.fontFamily}`
        const tokens = run.text.split(/(\s+)/)
        for (const tok of tokens) {
          if (!tok) continue
          const tw = ctx.measureText(tok).width
          if (curW + tw > availW && curLine.length > 0 && tok.trim() !== '') {
            flushLine()
          }
          curLine.push({ text: tok, run, width: tw })
          curW += tw
          curMaxH = Math.max(curMaxH, run.fontSizePx * baseLineMult)
        }
      }
      if (curLine.length) flushLine()
      if (linesOut.length) linesOut[linesOut.length - 1].height += 4 * effScale
    }
    return linesOut
  }

  let fitScale = initialFontScale
  let allLines = layoutAtScale(fitScale)
  let totalTextH = allLines.reduce((s, l) => s + l.height, 0)
  while (totalTextH > innerH + 4 && fitScale > 0.66) {
    fitScale = Math.max(0.66, fitScale - 0.04)
    allLines = layoutAtScale(fitScale)
    totalTextH = allLines.reduce((s, l) => s + l.height, 0)
  }
  let cursorY = box.y + padT
  if (anchor === 'ctr') {
    cursorY = box.y + padT + Math.max(0, (innerH - totalTextH) / 2)
  } else if (anchor === 'b') {
    cursorY = box.y + padT + Math.max(0, innerH - totalTextH)
  }

  ctx.save()
  ctx.beginPath()
  ctx.rect(box.x - 4, box.y - 4, box.w + 8, box.h + 8)
  ctx.clip()

  for (const line of allLines) {
    let startX = innerX + line.indentPx
    if (line.align === 'ctr') {
      startX = innerX + Math.max(0, (innerW - line.width) / 2)
    } else if (line.align === 'r') {
      startX = innerX + Math.max(0, innerW - line.width)
    }

    if (line.bullet) {
      ctx.fillStyle = line.bullet.color
      ctx.font = `700 ${line.bullet.sizePx * 0.85}px Inter, system-ui, sans-serif`
      ctx.textBaseline = 'top'
      ctx.fillText(line.bullet.char, innerX + Math.max(0, line.indentPx - 18 * scaleFactor), cursorY + 2)
    }

    let x = startX
    for (const seg of line.runs) {
      const r = seg.run
      ctx.font = `${r.italic ? 'italic ' : ''}${r.bold ? '700 ' : '400 '}${r.fontSizePx}px ${r.fontFamily}`
      ctx.fillStyle = r.color
      ctx.textBaseline = 'top'
      ctx.fillText(seg.text, x, cursorY)
      if (r.underline && seg.text.trim()) {
        ctx.fillRect(x, cursorY + r.fontSizePx * 1.06, seg.width, Math.max(1.5, r.fontSizePx * 0.06))
      }
      x += seg.width
    }
    cursorY += line.height
  }

  ctx.restore()
}

async function loadImageFromZip(
  zip: JSZip,
  mediaPath: string,
  cache: Map<string, HTMLImageElement>,
  budget: ByteBudget,
): Promise<HTMLImageElement | null> {
  if (cache.has(mediaPath)) return cache.get(mediaPath)!
  const file = zip.file(mediaPath)
  if (!file) return null
  const lower = mediaPath.toLowerCase()
  const mime = lower.endsWith('.png')
    ? 'image/png'
    : lower.endsWith('.webp')
      ? 'image/webp'
      : lower.endsWith('.gif')
        ? 'image/gif'
        : lower.endsWith('.svg')
          ? 'image/svg+xml'
          : 'image/jpeg'
  const bytes = await file.async('uint8array')
  consumeBudget(budget, bytes.byteLength)
  const blob = new Blob([bytes.slice()], { type: mime })
  const url = URL.createObjectURL(blob)
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image()
      el.onload = () => resolve(el)
      el.onerror = () => reject(new Error('Image decode failed'))
      el.src = url
    })
    cache.set(mediaPath, img)
    return img
  } catch {
    return null
  } finally {
    URL.revokeObjectURL(url)
  }
}

function getBlipRelId(blipFill: Element | null): string | null {
  if (!blipFill) return null
  const blip = blipFill.getElementsByTagNameNS('*', 'blip')[0]
  if (!blip) return null
  return (
    blip.getAttribute('r:embed') ||
    blip.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'embed') ||
    null
  )
}

async function drawSpTree(
  ctx: CanvasRenderingContext2D,
  spTree: Element | null,
  zip: JSZip,
  rels: Map<string, { target: string; type: string }>,
  theme: ThemeData,
  tx: CoordTransform,
  scaleFactor: number,
  imageCache: Map<string, HTMLImageElement>,
  effectCache: Map<string, HTMLCanvasElement>,
  placeholders: Map<string, PlaceholderDef>,
  skipPlaceholders: boolean,
  budget: ByteBudget,
  depth = 0,
) {
  if (!spTree || depth > MAX_GROUP_DEPTH) return

  for (let i = 0; i < spTree.children.length; i++) {
    const node = spTree.children[i]
    const tag = node.localName

    if (tag === 'pic') {
      const spPr = findDirectChild(node, 'spPr')
      const rect = getXfrmRect(spPr, tx)
      const blipFill = findDirectChild(node, 'blipFill')
      const rId = getBlipRelId(blipFill)
      if (!rect || !rId) continue
      const rel = rels.get(rId)
      if (!rel) continue
      const rawImg = await loadImageFromZip(zip, rel.target, imageCache, budget)
      if (!rawImg) continue
      const img = applyBlipEffects(rawImg, rel.target, blipFill, theme.scheme, effectCache)
      const imgW = img instanceof HTMLImageElement ? img.naturalWidth : img.width
      const imgH = img instanceof HTMLImageElement ? img.naturalHeight : img.height

      const srcRect = blipFill?.getElementsByTagNameNS('*', 'srcRect')[0]
      const l = (parseInt(srcRect?.getAttribute('l') || '0', 10) || 0) / 100000
      const t = (parseInt(srcRect?.getAttribute('t') || '0', 10) || 0) / 100000
      const r = (parseInt(srcRect?.getAttribute('r') || '0', 10) || 0) / 100000
      const b = (parseInt(srcRect?.getAttribute('b') || '0', 10) || 0) / 100000
      const sx = Math.max(0, l * imgW)
      const sy = Math.max(0, t * imgH)
      const sw = Math.max(1, imgW * (1 - l - r))
      const sh = Math.max(1, imgH * (1 - t - b))

      ctx.save()
      if (rect.rotDeg) {
        ctx.translate(rect.x + rect.w / 2, rect.y + rect.h / 2)
        ctx.rotate((rect.rotDeg * Math.PI) / 180)
        ctx.drawImage(img, sx, sy, sw, sh, -rect.w / 2, -rect.h / 2, rect.w, rect.h)
      } else {
        ctx.drawImage(img, sx, sy, sw, sh, rect.x, rect.y, rect.w, rect.h)
      }
      ctx.restore()
    } else if (tag === 'sp') {
      const nvSpPr = findDirectChild(node, 'nvSpPr')
      const phEl = nvSpPr?.getElementsByTagNameNS('*', 'ph')[0]
      const phType = phEl?.getAttribute('type') || ''
      if (skipPlaceholders && phEl) continue

      const spPr = findDirectChild(node, 'spPr')
      let rect = getXfrmRect(spPr, tx)
      let inheritedPh: PlaceholderDef | undefined

      if (phEl) {
        inheritedPh =
          placeholders.get(getPlaceholderKey(phEl)) ||
          (phType ? placeholders.get(`${phType}|`) : undefined) ||
          (phEl.getAttribute('idx') ? placeholders.get(`|${phEl.getAttribute('idx')}`) : undefined)
        if (!rect && inheritedPh) {
          rect = inheritedPh.rect
        }
      }
      if (!rect || rect.w <= 0 || rect.h <= 0) continue

      // Check for image-filled shape (<a:blipFill> inside <p:spPr>) with full duotone/effect support
      const spBlipFill = spPr ? findDirectChild(spPr, 'blipFill') : null
      const spBlipRid = getBlipRelId(spBlipFill)
      const spMediaTarget = spBlipRid && rels.has(spBlipRid) ? rels.get(spBlipRid)!.target : null
      const spRawImg = spMediaTarget ? await loadImageFromZip(zip, spMediaTarget, imageCache, budget) : null
      const spFillImg =
        spRawImg && spMediaTarget
          ? applyBlipEffects(spRawImg, spMediaTarget, spBlipFill, theme.scheme, effectCache)
          : null

      const fill = spFillImg ? null : resolveShapeFill(ctx, node, spPr, rect.x, rect.y, rect.w, rect.h, theme)
      const ln = spPr ? findDirectChild(spPr, 'ln') : null
      const strokeColor = ln ? resolveColorNode(findDirectChild(ln, 'solidFill'), theme.scheme) : null

      ctx.save()
      if (rect.rotDeg) {
        ctx.translate(rect.x + rect.w / 2, rect.y + rect.h / 2)
        ctx.rotate((rect.rotDeg * Math.PI) / 180)
        drawCustomOrPresetGeometry(ctx, spPr, -rect.w / 2, -rect.h / 2, rect.w, rect.h)
      } else {
        drawCustomOrPresetGeometry(ctx, spPr, rect.x, rect.y, rect.w, rect.h)
      }
      if (spFillImg) {
        ctx.save()
        ctx.clip()
        if (rect.rotDeg) {
          ctx.drawImage(spFillImg, -rect.w / 2, -rect.h / 2, rect.w, rect.h)
        } else {
          ctx.drawImage(spFillImg, rect.x, rect.y, rect.w, rect.h)
        }
        ctx.restore()
      } else if (fill) {
        ctx.fillStyle = fill
        ctx.fill()
      }
      if (strokeColor) {
        const wEmu = parseInt(ln?.getAttribute('w') || '12700', 10)
        ctx.lineWidth = Math.max(1, (wEmu / 914400) * 96 * scaleFactor)
        ctx.strokeStyle = strokeColor
        ctx.stroke()
      }
      ctx.restore()

      const txBody = findDirectChild(node, 'txBody')
      if (txBody && !skipPlaceholders) {
        const isTitle = phType === 'title' || phType === 'ctrTitle' || !!inheritedPh?.isTitle
        // Sample 3 horizontal points behind the text box to reliably pick crisp contrast
        let lumSum = 0
        const samplePts = [0.2, 0.5, 0.8]
        try {
          for (const frac of samplePts) {
            const sx = Math.max(0, Math.min(ctx.canvas.width - 1, Math.round(rect.x + rect.w * frac)))
            const sy = Math.max(0, Math.min(ctx.canvas.height - 1, Math.round(rect.y + rect.h * 0.5)))
            const px = ctx.getImageData(sx, sy, 1, 1).data
            lumSum += 0.299 * px[0] + 0.587 * px[1] + 0.114 * px[2]
          }
        } catch {
          lumSum = 255 * samplePts.length
        }
        const bgLum = lumSum / samplePts.length
        const defaultTextColor =
          inheritedPh?.defaultColor || (bgLum < 145 ? '#ffffff' : theme.scheme.tx1 || '#0f172a')
        const defaultAlign = inheritedPh?.defaultAlign || (phType === 'ctrTitle' ? 'ctr' : 'l')
        drawTextBody(ctx, txBody, rect, theme.scheme, defaultTextColor, defaultAlign, isTitle, scaleFactor)
      }
    } else if (tag === 'grpSp') {
      // Properly compute group-to-parent coordinate transform using <a:xfrm> (off/ext + chOff/chExt)
      const grpSpPr = findDirectChild(node, 'grpSpPr')
      const xfrm = findDirectChild(grpSpPr, 'xfrm')
      let childTx = tx
      if (xfrm) {
        const off = findDirectChild(xfrm, 'off')
        const ext = findDirectChild(xfrm, 'ext')
        const chOff = findDirectChild(xfrm, 'chOff')
        const chExt = findDirectChild(xfrm, 'chExt')
        if (off && ext && chOff && chExt) {
          const ox = parseInt(off.getAttribute('x') || '0', 10) || 0
          const oy = parseInt(off.getAttribute('y') || '0', 10) || 0
          const cx = parseInt(ext.getAttribute('cx') || '1', 10) || 1
          const cy = parseInt(ext.getAttribute('cy') || '1', 10) || 1
          const chOx = parseInt(chOff.getAttribute('x') || '0', 10) || 0
          const chOy = parseInt(chOff.getAttribute('y') || '0', 10) || 0
          const chCx = parseInt(chExt.getAttribute('cx') || '1', 10) || 1
          const chCy = parseInt(chExt.getAttribute('cy') || '1', 10) || 1
          const sx = (cx / chCx) * tx.scaleX
          const sy = (cy / chCy) * tx.scaleY
          childTx = {
            offsetX: tx.offsetX + ox * tx.scaleX - chOx * sx,
            offsetY: tx.offsetY + oy * tx.scaleY - chOy * sy,
            scaleX: sx,
            scaleY: sy,
          }
        }
      }
      await drawSpTree(
        ctx,
        node,
        zip,
        rels,
        theme,
        childTx,
        scaleFactor,
        imageCache,
        effectCache,
        placeholders,
        skipPlaceholders,
        budget,
        depth + 1,
      )
    }
  }
}

async function drawBackground(
  ctx: CanvasRenderingContext2D,
  doc: Document | null,
  zip: JSZip,
  rels: Map<string, { target: string; type: string }>,
  theme: ThemeData,
  themeRels: Map<string, { target: string; type: string }>,
  canvasW: number,
  canvasH: number,
  imageCache: Map<string, HTMLImageElement>,
  effectCache: Map<string, HTMLCanvasElement>,
  budget: ByteBudget,
): Promise<boolean> {
  if (!doc) return false
  const bg = doc.getElementsByTagNameNS('*', 'bg')[0]
  if (!bg) return false

  // 1. Direct <p:bgPr>
  const bgPr = findDirectChild(bg, 'bgPr')
  if (bgPr) {
    const blipFill = findDirectChild(bgPr, 'blipFill')
    const rId = getBlipRelId(blipFill)
    if (rId && rels.has(rId)) {
      const target = rels.get(rId)!.target
      const rawImg = await loadImageFromZip(zip, target, imageCache, budget)
      if (rawImg) {
        const img = applyBlipEffects(rawImg, target, blipFill, theme.scheme, effectCache)
        ctx.drawImage(img, 0, 0, canvasW, canvasH)
        return true
      }
    }
    const solid = findDirectChild(bgPr, 'solidFill')
    const grad = findDirectChild(bgPr, 'gradFill')
    const fill = buildFillFromElement(ctx, solid || grad, 0, 0, canvasW, canvasH, theme.scheme)
    if (fill) {
      ctx.fillStyle = fill
      ctx.fillRect(0, 0, canvasW, canvasH)
      return true
    }
  }

  // 2. Theme reference <p:bgRef idx="1001">
  const bgRef = findDirectChild(bg, 'bgRef')
  if (bgRef) {
    const idx = parseInt(bgRef.getAttribute('idx') || '0', 10)
    const refColor = resolveColorNode(bgRef, theme.scheme)
    const styleEl = idx >= 1001 ? theme.bgFillStyles[idx - 1001] : theme.fillStyles[idx - 1]
    if (styleEl && styleEl.localName === 'blipFill') {
      const rId = getBlipRelId(styleEl)
      if (rId && themeRels.has(rId)) {
        const target = themeRels.get(rId)!.target
        const rawImg = await loadImageFromZip(zip, target, imageCache, budget)
        if (rawImg) {
          const img = applyBlipEffects(rawImg, target, styleEl, theme.scheme, effectCache, refColor)
          ctx.drawImage(img, 0, 0, canvasW, canvasH)
          return true
        }
      }
    }
    const fill = styleEl
      ? buildFillFromElement(ctx, styleEl, 0, 0, canvasW, canvasH, theme.scheme, refColor)
      : refColor
    if (fill) {
      ctx.fillStyle = fill
      ctx.fillRect(0, 0, canvasW, canvasH)
      return true
    }
  }

  return false
}

/**
 * Parses and visually renders every slide of a PowerPoint (.pptx) deck onto
 * crisp HD canvases (preserving backgrounds, master/layout shapes, custom curves,
 * grouped shapes/logos, placeholder inheritance, photos, and styled text).
 */
export async function parseAndRenderPptxFile(file: File): Promise<ParsedVisualPptx> {
  if (file.size > MAX_PPTX_FILE_BYTES) {
    throw new Error('PowerPoint file exceeds the 100 MB safe browser processing limit.')
  }
  const zip = await JSZip.loadAsync(await file.arrayBuffer())
  const parser = new DOMParser()
  const budget: ByteBudget = { bytes: 0 }

  const readText = async (path: string): Promise<string | null> => {
    const f = zip.file(path)
    if (!f) return null
    const txt = await f.async('text')
    consumeBudget(budget, txt.length * 2)
    return txt
  }

  let sldCx = 12192000 // default 16:9 widescreen
  let sldCy = 6858000
  const presXml = await readText('ppt/presentation.xml')
  if (presXml) {
    const presDoc = parser.parseFromString(presXml, 'application/xml')
    const sldSz = presDoc.getElementsByTagNameNS('*', 'sldSz')[0]
    if (sldSz) {
      const parsedCx = parseInt(sldSz.getAttribute('cx') || '', 10)
      const parsedCy = parseInt(sldSz.getAttribute('cy') || '', 10)
      if (parsedCx > 0 && parsedCy > 0) {
        sldCx = parsedCx
        sldCy = parsedCy
      }
    }
  }

  const slideWidthPt = (sldCx / 914400) * 72
  const slideHeightPt = (sldCy / 914400) * 72
  const canvasW = 1280
  const canvasH = Math.min(2560, Math.max(360, Math.round(canvasW * (sldCy / sldCx))))
  const rootTx: CoordTransform = {
    offsetX: 0,
    offsetY: 0,
    scaleX: canvasW / sldCx,
    scaleY: canvasH / sldCy,
  }
  const scaleFactor = canvasW / ((sldCx / 914400) * 96)

  const themePath = Object.keys(zip.files).find((p) => /^ppt\/theme\/theme\d+\.xml$/i.test(p))
  const themeXml = themePath ? await readText(themePath) : null
  const themeDoc = themeXml ? parser.parseFromString(themeXml, 'application/xml') : null
  const baseTheme = parseTheme(themeDoc)
  const themeRels = themePath ? await loadRelsMap(zip, themePath, budget) : new Map()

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
  if (slidePaths.length > MAX_PPTX_SLIDES) {
    throw new Error(`PowerPoint has ${slidePaths.length} slides (safe browser limit is ${MAX_PPTX_SLIDES} slides).`)
  }

  const imageCache = new Map<string, HTMLImageElement>()
  const effectCache = new Map<string, HTMLCanvasElement>()
  const docCache = new Map<string, Document>()
  const relsCache = new Map<string, Map<string, { target: string; type: string }>>()

  const getCachedDoc = async (path: string): Promise<Document | null> => {
    if (docCache.has(path)) return docCache.get(path)!
    const xml = await readText(path)
    if (!xml) return null
    const doc = parser.parseFromString(xml, 'application/xml')
    docCache.set(path, doc)
    return doc
  }

  const getCachedRels = async (path: string) => {
    if (relsCache.has(path)) return relsCache.get(path)!
    const r = await loadRelsMap(zip, path, budget)
    relsCache.set(path, r)
    return r
  }

  const slides: RenderedPptxSlide[] = []
  const slidesZip = new JSZip()

  for (let i = 0; i < slidePaths.length; i++) {
    const slidePath = slidePaths[i]
    const slideDoc = await getCachedDoc(slidePath)
    if (!slideDoc) continue
    const slideRels = await getCachedRels(slidePath)

    let layoutPath: string | null = null
    for (const rel of slideRels.values()) {
      if (rel.type.includes('slideLayout')) {
        layoutPath = rel.target
        break
      }
    }
    const layoutDoc = layoutPath ? await getCachedDoc(layoutPath) : null
    const layoutRels = layoutPath ? await getCachedRels(layoutPath) : new Map()

    let masterPath: string | null = null
    for (const rel of layoutRels.values()) {
      if (rel.type.includes('slideMaster')) {
        masterPath = rel.target
        break
      }
    }
    const masterDoc = masterPath ? await getCachedDoc(masterPath) : null
    const masterRels = masterPath ? await getCachedRels(masterPath) : new Map()
    const theme: ThemeData = {
      ...baseTheme,
      scheme: applyClrMap(baseTheme.scheme, masterDoc),
    }

    // Collect inherited placeholder bounding boxes (Master -> Layout)
    const placeholders = new Map<string, PlaceholderDef>()
    collectPlaceholders(masterDoc, rootTx, theme.scheme, placeholders)
    collectPlaceholders(layoutDoc, rootTx, theme.scheme, placeholders)

    const paragraphs = Array.from(slideDoc.getElementsByTagNameNS('*', 'p'))
      .map((p) =>
        Array.from(p.getElementsByTagNameNS('*', 't'))
          .map((t) => t.textContent || '')
          .join('')
          .trim(),
      )
      .filter(Boolean)

    const canvas = document.createElement('canvas')
    canvas.width = canvasW
    canvas.height = canvasH
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    if (!ctx) throw new Error('Browser 2D canvas context unavailable.')
    ctx.fillStyle = theme.scheme.bg1 || '#ffffff'
    ctx.fillRect(0, 0, canvasW, canvasH)

    await drawBackground(ctx, masterDoc, zip, masterRels, theme, themeRels, canvasW, canvasH, imageCache, effectCache, budget)
    await drawBackground(ctx, layoutDoc, zip, layoutRels, theme, themeRels, canvasW, canvasH, imageCache, effectCache, budget)
    await drawBackground(ctx, slideDoc, zip, slideRels, theme, themeRels, canvasW, canvasH, imageCache, effectCache, budget)

    const masterTree = masterDoc?.getElementsByTagNameNS('*', 'spTree')[0] || null
    const layoutTree = layoutDoc?.getElementsByTagNameNS('*', 'spTree')[0] || null
    const slideTree = slideDoc.getElementsByTagNameNS('*', 'spTree')[0] || null

    await drawSpTree(ctx, masterTree, zip, masterRels, theme, rootTx, scaleFactor, imageCache, effectCache, placeholders, true, budget)
    await drawSpTree(ctx, layoutTree, zip, layoutRels, theme, rootTx, scaleFactor, imageCache, effectCache, placeholders, true, budget)
    await drawSpTree(ctx, slideTree, zip, slideRels, theme, rootTx, scaleFactor, imageCache, effectCache, placeholders, false, budget)

    const blob = await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error('Failed to render slide image.'))),
        'image/png',
      ),
    )
    const jpegBlob = await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error('Failed to encode slide JPEG.'))),
        'image/jpeg',
        0.92,
      ),
    )
    const dataUrl = canvas.toDataURL('image/jpeg', 0.9)

    // Compact 640px thumbnail for lightweight Markdown exports
    const thumbCanvas = document.createElement('canvas')
    thumbCanvas.width = 640
    thumbCanvas.height = Math.max(180, Math.round(640 * (canvasH / canvasW)))
    const tctx = thumbCanvas.getContext('2d')
    let thumbDataUrl = dataUrl
    if (tctx) {
      tctx.drawImage(canvas, 0, 0, thumbCanvas.width, thumbCanvas.height)
      thumbDataUrl = thumbCanvas.toDataURL('image/jpeg', 0.75)
    }

    slidesZip.file(`slide_${String(i + 1).padStart(2, '0')}.png`, blob)

    slides.push({
      slideNumber: i + 1,
      title: paragraphs[0] || `Slide ${i + 1}`,
      lines: paragraphs.slice(1),
      dataUrl,
      thumbDataUrl,
      blob,
      jpegBlob,
    })
  }

  const mediaPaths = Object.keys(zip.files).filter((p) =>
    /^ppt\/media\/.+\.(png|jpe?g|webp|gif|bmp)$/i.test(p),
  )
  let mediaZipBlob: Blob | null = null
  let packedMediaCount = 0
  if (mediaPaths.length) {
    const rawZip = new JSZip()
    const used = new Set<string>()
    for (const mp of mediaPaths) {
      const name = mp.split('/').pop() || 'media.png'
      let safeName = name
      let dup = 2
      while (used.has(safeName.toLowerCase())) {
        const dot = name.lastIndexOf('.')
        safeName = dot > 0 ? `${name.slice(0, dot)}_${dup++}${name.slice(dot)}` : `${name}_${dup++}`
      }
      used.add(safeName.toLowerCase())
      const bytes = await zip.file(mp)!.async('uint8array')
      if (budget.bytes + bytes.byteLength > MAX_PPTX_DECOMPRESSED) break
      budget.bytes += bytes.byteLength
      rawZip.file(safeName, bytes)
      packedMediaCount++
    }
    mediaZipBlob = await rawZip.generateAsync({ type: 'blob' })
  }

  const slidesZipBlob = await slidesZip.generateAsync({ type: 'blob' })

  return {
    fileName: file.name,
    slideWidthPt,
    slideHeightPt,
    slides,
    slidesZipBlob,
    mediaZipBlob,
    mediaCount: packedMediaCount,
  }
}

/**
 * Exports rendered visual PowerPoint slides as a 1-slide-per-page exact-aspect-ratio PDF.
 */
export async function visualPptxToPdfBytes(pptx: ParsedVisualPptx): Promise<Uint8Array> {
  const pdf = await PDFDocument.create()
  const w = Math.max(300, pptx.slideWidthPt)
  const h = Math.max(200, pptx.slideHeightPt)

  for (const slide of pptx.slides) {
    const jpgBytes = new Uint8Array(await slide.jpegBlob.arrayBuffer())
    const embedded = await pdf.embedJpg(jpgBytes)
    const page = pdf.addPage([w, h])
    page.drawImage(embedded, { x: 0, y: 0, width: w, height: h })
  }

  return pdf.save()
}

/**
 * Builds rich HTML containing each rendered visual slide image + structured heading & bullets
 * for seamless handoff into Word Studio.
 */
export function visualPptxToHtml(pptx: ParsedVisualPptx): string {
  return pptx.slides
    .map((s) => {
      const img = `<p><img src="${s.dataUrl}" alt="Slide ${s.slideNumber}" /></p>`
      const bullets = s.lines.length
        ? `<ul>${s.lines.map((l) => `<li>${escapeHtml(l)}</li>`).join('')}</ul>`
        : ''
      return `<h2>Slide ${s.slideNumber}: ${escapeHtml(s.title)}</h2>\n${img}\n${bullets}`
    })
    .join('\n<hr/>\n')
}

/**
 * Builds Markdown with compact embedded slide preview images + structured headings & bullet points.
 */
export function visualPptxToMarkdown(pptx: ParsedVisualPptx): string {
  return pptx.slides
    .map((s) => {
      const body = s.lines.map((l) => `- ${l}`).join('\n')
      return `## Slide ${s.slideNumber}: ${s.title}\n\n![Slide ${s.slideNumber}](${s.thumbDataUrl})${body ? `\n\n${body}` : ''}`
    })
    .join('\n\n---\n\n')
}

/**
 * Converts PowerPoint slides into a real Word (.docx) document with compact HD JPEG slide images
 * AND editable slide headings & bullet text below each slide.
 */
export async function visualPptxToDocxBlob(pptx: ParsedVisualPptx): Promise<Blob> {
  const children: Paragraph[] = []
  const aspect = pptx.slideHeightPt / Math.max(1, pptx.slideWidthPt)
  const imgWidthPx = 600
  const imgHeightPx = Math.round(imgWidthPx * aspect)

  for (const slide of pptx.slides) {
    children.push(
      new Paragraph({
        heading: HeadingLevel.HEADING_2,
        children: [new TextRun({ text: `Slide ${slide.slideNumber}: ${slide.title}`, bold: true })],
        spacing: { before: 240, after: 120 },
      }),
    )

    const imgBytes = new Uint8Array(await slide.jpegBlob.arrayBuffer())
    children.push(
      new Paragraph({
        children: [
          new ImageRun({
            type: 'jpg',
            data: imgBytes,
            transformation: { width: imgWidthPx, height: imgHeightPx },
          }),
        ],
        spacing: { after: 140 },
      }),
    )

    for (const line of slide.lines) {
      children.push(
        new Paragraph({
          indent: { left: 360 },
          children: [new TextRun({ text: `• ${line}` })],
          spacing: { after: 80 },
        }),
      )
    }
  }

  const doc = new DocxDocument({
    sections: [{ properties: {}, children }],
  })
  return Packer.toBlob(doc)
}
