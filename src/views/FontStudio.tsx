'use client'

import React, { useCallback, useEffect, useRef, useState } from 'react'
import { Copy, Download, Loader2, Type, X } from 'lucide-react'
import { DropZone } from '../components/DropZone'
import type { HandoffPayload } from '../types/studio'
import {
  convertFontBuffer,
  inspectAndLoadFont,
  type ParsedFontInfo,
  type SupportedFontType,
} from '../utils/fontEngine'
import { downloadBlob, formatBytes, stripExtension } from '../utils/formatters'

interface FontStudioProps {
  handoff?: HandoffPayload | null
  onConsumeHandoff: () => void
  notify: (type: 'success' | 'error' | 'info', title: string, description?: string) => void
}

const SAMPLE_GLYPHS =
  'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789!@#$%^&*()-_=+[]{}|;:\'",.<>?/€£¥©®™'.split(
    '',
  )

const WATERFALL_SIZES = [14, 18, 24, 34, 48]

export const FontStudio: React.FC<FontStudioProps> = ({
  handoff,
  onConsumeHandoff,
  notify,
}) => {
  const [fontFile, setFontFile] = useState<File | null>(null)
  const [fontBuffer, setFontBuffer] = useState<ArrayBuffer | null>(null)
  const [fontInfo, setFontInfo] = useState<ParsedFontInfo | null>(null)
  const loadedFontFaceRef = useRef<FontFace | null>(null)
  const isMountedRef = useRef(true)

  const releaseLoadedFontFace = useCallback(() => {
    if (loadedFontFaceRef.current) {
      document.fonts.delete(loadedFontFaceRef.current)
      loadedFontFaceRef.current = null
    }
  }, [])

  useEffect(() => {
    isMountedRef.current = true
    return () => {
      isMountedRef.current = false
      releaseLoadedFontFace()
    }
  }, [releaseLoadedFontFace])
  const [sampleText, setSampleText] = useState(
    'The quick brown fox jumps over the lazy dog. 0123456789',
  )
  const [previewSize, setPreviewSize] = useState(42)
  const [letterSpacing, setLetterSpacing] = useState(0)
  const [lineHeight, setLineHeight] = useState(1.3)
  const [busy, setBusy] = useState(false)

  const openFont = useCallback(
    async (file: File) => {
      setBusy(true)
      try {
        const { info, buffer, fontFace } = await inspectAndLoadFont(file)
        if (!isMountedRef.current) {
          if (fontFace) document.fonts.delete(fontFace)
          return
        }
        releaseLoadedFontFace()
        loadedFontFaceRef.current = fontFace
        setFontFile(file)
        setFontBuffer(buffer)
        setFontInfo(info)
        notify('success', `Loaded ${info.family}`, `${info.glyphCount} glyphs (${info.sourceType.toUpperCase()})`)
      } catch (e) {
        notify('error', 'Could not parse font file', String(e))
      } finally {
        setBusy(false)
      }
    },
    [notify, releaseLoadedFontFace],
  )

  useEffect(() => {
    if (!handoff?.file) return
    const f = handoff.file
    queueMicrotask(() => {
      void openFont(f)
      onConsumeHandoff()
    })
  }, [handoff, openFont, onConsumeHandoff])

  const exportFont = async (target: SupportedFontType) => {
    if (!fontBuffer || !fontInfo || !fontFile) return
    setBusy(true)
    try {
      const blob = await convertFontBuffer(fontBuffer, fontInfo.sourceType, target)
      downloadBlob(blob, `${stripExtension(fontFile.name)}.${target}`)
      notify('success', `Converted to .${target.toUpperCase()}`, formatBytes(blob.size))
    } catch (e) {
      notify('error', `Conversion to .${target.toUpperCase()} failed`, String(e))
    } finally {
      setBusy(false)
    }
  }

  const copyFontFaceCss = () => {
    if (!fontInfo || !fontFile) return
    const escapeCssStr = (s: string) =>
      Array.from(s, (ch) => (ch.charCodeAt(0) < 32 ? ' ' : ch))
        .join('')
        .replace(/\\/g, '\\\\')
        .replace(/'/g, "\\'")
    const safeFamily = escapeCssStr(fontInfo.family)
    const safeBase = escapeCssStr(stripExtension(fontFile.name).replace(/[^a-zA-Z0-9._-]/g, '-'))
    const css = `@font-face {\n  font-family: '${safeFamily}';\n  src: url('/fonts/${safeBase}.woff') format('woff'),\n       url('/fonts/${safeBase}.ttf') format('truetype');\n  font-weight: 400;\n  font-style: normal;\n  font-display: swap;\n}`
    void navigator.clipboard.writeText(css)
    notify('info', 'Copied @font-face CSS snippet')
  }

  return (
    <div className="space-y-5">
      <DropZone
        accept=".ttf,.otf,.woff,.svg,font/ttf,font/otf,font/woff"
        compact={!!fontFile}
        accent="indigo"
        onFiles={(files) => void openFont(files[0])}
        title={
          fontFile
            ? `Loaded: ${fontFile.name} (${formatBytes(fontFile.size)})`
            : 'Drop a TTF, OTF, WOFF, or SVG font file to preview & convert'
        }
        subtitle="Inspect glyphs, test live typography, copy @font-face CSS, and convert between TTF, OTF, WOFF, and SVG Font."
      />

      {busy && (
        <div className="flex items-center justify-center gap-2 text-xs font-semibold text-indigo-600 dark:text-indigo-400">
          <Loader2 className="h-4 w-4 animate-spin" /> Processing font locally...
        </div>
      )}

      {fontInfo && (
        <div className="space-y-5">
          {/* Metadata + Convert Actions */}
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center gap-3.5">
              <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-indigo-500/10 text-indigo-600 dark:text-indigo-400">
                <Type className="h-5 w-5" />
              </div>
              <div>
                <h2 className="font-display text-lg font-bold">
                  {fontInfo.family}{' '}
                  <span className="text-sm font-medium text-slate-500">({fontInfo.subfamily})</span>
                </h2>
                <p className="text-xs text-slate-500">
                  {fontInfo.glyphCount} glyphs • {fontInfo.unitsPerEm} UPM • Source:{' '}
                  {fontInfo.sourceType.toUpperCase()}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs">
              <button
                onClick={copyFontFaceCss}
                className="flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-2 font-semibold hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
              >
                <Copy className="h-3.5 w-3.5" /> @font-face CSS
              </button>
              {(['ttf', 'otf', 'woff', 'svg'] as const).map((fmt) => (
                <button
                  key={fmt}
                  onClick={() => void exportFont(fmt)}
                  className="flex items-center gap-1 rounded-xl bg-indigo-600 px-3.5 py-2 font-semibold text-white hover:bg-indigo-500"
                >
                  <Download className="h-3.5 w-3.5" /> .{fmt.toUpperCase()}
                </button>
              ))}
              <button
                onClick={() => {
                  releaseLoadedFontFace()
                  setFontFile(null)
                  setFontBuffer(null)
                  setFontInfo(null)
                }}
                title="Clear loaded font"
                className="flex items-center gap-1 rounded-xl border border-slate-200 px-3 py-2 font-semibold text-slate-600 hover:bg-rose-50 hover:text-rose-600 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-rose-950/50 dark:hover:text-rose-400"
              >
                <X className="h-3.5 w-3.5" /> Clear
              </button>
            </div>
          </div>

          {/* Interactive Specimen Tester */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
            <div className="mb-4 grid gap-4 text-xs sm:grid-cols-3">
              <label>
                <span className="mb-1 flex justify-between font-semibold">
                  <span>Font Size</span>
                  <span>{previewSize}px</span>
                </span>
                <input
                  type="range"
                  min={16}
                  max={96}
                  value={previewSize}
                  onChange={(e) => setPreviewSize(Number(e.target.value))}
                  className="w-full"
                />
              </label>
              <label>
                <span className="mb-1 flex justify-between font-semibold">
                  <span>Letter Spacing</span>
                  <span>{letterSpacing}px</span>
                </span>
                <input
                  type="range"
                  min={-4}
                  max={12}
                  step={0.5}
                  value={letterSpacing}
                  onChange={(e) => setLetterSpacing(Number(e.target.value))}
                  className="w-full"
                />
              </label>
              <label>
                <span className="mb-1 flex justify-between font-semibold">
                  <span>Line Height</span>
                  <span>{lineHeight}</span>
                </span>
                <input
                  type="range"
                  min={0.9}
                  max={2.2}
                  step={0.05}
                  value={lineHeight}
                  onChange={(e) => setLineHeight(Number(e.target.value))}
                  className="w-full"
                />
              </label>
            </div>

            <textarea
              value={sampleText}
              onChange={(e) => setSampleText(e.target.value)}
              rows={3}
              style={{
                fontFamily: `'${fontInfo.previewFontFamily}', sans-serif`,
                fontSize: `${previewSize}px`,
                letterSpacing: `${letterSpacing}px`,
                lineHeight,
              }}
              className="w-full resize-y rounded-xl border border-slate-200 bg-slate-50/70 p-4 text-slate-900 dark:border-slate-800 dark:bg-slate-950/60 dark:text-white"
            />

            {/* Type Waterfall */}
            <div className="mt-5 space-y-2 border-t border-slate-100 pt-4 dark:border-slate-800">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                Size Waterfall
              </span>
              {WATERFALL_SIZES.map((sz) => (
                <div key={sz} className="flex items-baseline gap-3 overflow-hidden">
                  <span className="w-10 shrink-0 font-mono text-[11px] text-slate-400">{sz}px</span>
                  <p
                    style={{
                      fontFamily: `'${fontInfo.previewFontFamily}', sans-serif`,
                      fontSize: `${sz}px`,
                    }}
                    className="truncate"
                  >
                    {sampleText || 'Vellum Typography Preview'}
                  </p>
                </div>
              ))}
            </div>
          </div>

          {/* Glyph Grid */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
            <h3 className="mb-3 text-xs font-bold uppercase tracking-wider text-slate-400">
              Character & Glyph Inspector
            </h3>
            <div className="grid grid-cols-8 gap-1.5 sm:grid-cols-12 md:grid-cols-16">
              {SAMPLE_GLYPHS.map((ch, idx) => (
                <div
                  key={idx}
                  style={{ fontFamily: `'${fontInfo.previewFontFamily}', sans-serif` }}
                  className="flex h-11 items-center justify-center rounded-lg border border-slate-100 bg-slate-50/70 text-lg hover:border-indigo-300 hover:bg-indigo-50 dark:border-slate-800 dark:bg-slate-950/50 dark:hover:border-indigo-700 dark:hover:bg-indigo-950/50"
                >
                  {ch}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
