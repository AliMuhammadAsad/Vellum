'use client'

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { motion } from 'framer-motion'
import QRCode from 'qrcode'
import JsBarcode from 'jsbarcode'
import jsQR from 'jsqr'
import { diffLines, diffWords } from 'diff'
import {
  Archive,
  ArrowLeftRight,
  Barcode,
  BookOpen,
  Camera,
  CameraOff,
  Copy,
  Download,
  ExternalLink,
  FileCode2,
  FileDiff,
  FileSpreadsheet,
  FileText,
  Loader2,
  QrCode,
  ScanLine,
  ScanText,
  Type,
  Upload,
  X,
} from 'lucide-react'
import { DropZone } from '../components/DropZone'
import { SmoothColorPicker } from '../components/SmoothColorPicker'
import { ArchiveStudio } from './ArchiveStudio'
import { EbookStudio } from './EbookStudio'
import { FontStudio } from './FontStudio'
import { OfficeStudio } from './OfficeStudio'
import type { HandoffPayload, StudioToolId } from '../types/studio'
import { docxToHtml, escapeHtml, htmlToDocxBlob, htmlToMarkdown, pdfToMarkdown } from '../utils/docEngine'
import {
  downloadBlob,
  downloadText,
  readFileAsArrayBuffer,
  readFileAsDataUrl,
  readFileAsText,
  stripExtension,
} from '../utils/formatters'
import { openPdfDocument } from '../utils/pdfEngine'

interface UtilitiesStudioProps {
  activeTool: StudioToolId
  isActive?: boolean
  onChangeTool: (tool: StudioToolId) => void
  handoff?: HandoffPayload | null
  onConsumeHandoff: () => void
  onNavigate: (tool: StudioToolId, payload?: HandoffPayload) => void
  notify: (type: 'success' | 'error' | 'info', title: string, description?: string) => void
}

const UTIL_TABS: { id: StudioToolId; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'office-studio', label: 'Excel & PPTX', icon: FileSpreadsheet },
  { id: 'archive-studio', label: 'Archives', icon: Archive },
  { id: 'ebook-studio', label: 'Ebooks', icon: BookOpen },
  { id: 'font-studio', label: 'Fonts', icon: Type },
  { id: 'ocr-studio', label: 'OCR', icon: ScanText },
  { id: 'qr-studio', label: 'QR & Barcode', icon: QrCode },
  { id: 'diff-studio', label: 'Diff', icon: FileDiff },
]

const OCR_LANGS = [
  { code: 'eng', label: 'English' },
  { code: 'spa', label: 'Spanish' },
  { code: 'fra', label: 'French' },
  { code: 'deu', label: 'German' },
  { code: 'por', label: 'Portuguese' },
  { code: 'ara', label: 'Arabic' },
  { code: 'urd', label: 'Urdu' },
  { code: 'hin', label: 'Hindi' },
  { code: 'chi_sim', label: 'Chinese (Simplified)' },
]

export const UtilitiesStudio: React.FC<UtilitiesStudioProps> = ({
  activeTool,
  isActive = true,
  onChangeTool,
  handoff,
  onConsumeHandoff,
  onNavigate,
  notify,
}) => {
  // ==================== 1. OCR STATE ====================
  const [ocrFile, setOcrFile] = useState<File | null>(null)
  const [ocrLang, setOcrLang] = useState('eng')
  const [ocrRunning, setOcrRunning] = useState(false)
  const [ocrStatus, setOcrStatus] = useState('')
  const [ocrProgress, setOcrProgress] = useState(0)
  const [ocrText, setOcrText] = useState('')

  // ==================== 2. QR & BARCODE STATE ====================
  const [qrSubTab, setQrSubTab] = useState<'qr' | 'barcode' | 'scan'>('qr')
  const [qrPreset, setQrPreset] = useState<'text' | 'wifi' | 'email' | 'phone'>('text')
  const [qrValue, setQrValue] = useState('https://example.com')
  const [wifiSsid, setWifiSsid] = useState('')
  const [wifiPass, setWifiPass] = useState('')
  const [wifiSec, setWifiSec] = useState<'WPA' | 'WEP' | 'nopass'>('WPA')
  const [qrFg, setQrFg] = useState('#0f172a')
  const [qrBg, setQrBg] = useState('#ffffff')
  const [qrSize, setQrSize] = useState(320)
  const [qrEcc, setQrEcc] = useState<'L' | 'M' | 'Q' | 'H'>('M')
  const [qrDataUrl, setQrDataUrl] = useState('')
  const [qrSvg, setQrSvg] = useState('')

  // Barcode state
  const [bcValue, setBcValue] = useState('VELLUM-2026')
  const [bcFormat, setBcFormat] = useState('CODE128')
  const [bcLineColor, setBcLineColor] = useState('#0f172a')
  const [bcBgColor, setBcBgColor] = useState('#ffffff')
  const [bcWidth, setBcWidth] = useState(2)
  const [bcHeight, setBcHeight] = useState(90)
  const [bcDisplayValue, setBcDisplayValue] = useState(true)
  const [bcError, setBcError] = useState('')
  const barcodeSvgRef = useRef<SVGSVGElement>(null)

  // QR Scanner state
  const [scanResult, setScanResult] = useState('')
  const [cameraActive, setCameraActive] = useState(false)
  const videoRef = useRef<HTMLVideoElement>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const rafRef = useRef<number | null>(null)
  const cameraSessionIdRef = useRef(0)

  // ==================== 3. DIFF COMPARE STATE ====================
  const [diffNameA, setDiffNameA] = useState('Original')
  const [diffNameB, setDiffNameB] = useState('Modified')
  const [diffTextA, setDiffTextA] = useState(
    'Vellum Studio\n100% browser-based document tools.\nSupports PDF, Word, and Markdown.\nNo login required.',
  )
  const [diffTextB, setDiffTextB] = useState(
    'Vellum Open Studio\n100% browser-based document and photo tools.\nSupports PDF, Word, Markdown, OCR, and QR codes.\nNo login or uploads required.',
  )
  const [diffMode, setDiffMode] = useState<'lines' | 'words'>('lines')

  // ---------------- OCR LOGIC ----------------
  const runOcrOnFile = useCallback(
    async (file: File, lang: string) => {
      setOcrFile(file)
      setOcrRunning(true)
      setOcrProgress(0)
      setOcrStatus('Initializing local OCR engine...')
      setOcrText('')
      let worker: Awaited<ReturnType<(typeof import('tesseract.js'))['createWorker']>> | null = null
      try {
        const Tesseract = await import('tesseract.js')
        worker = await Tesseract.createWorker(lang, 1, {
          logger: (m) => {
            if (m.status) setOcrStatus(m.status)
            if (typeof m.progress === 'number') setOcrProgress(Math.round(m.progress * 100))
          },
        })

        const isPdf = file.name.toLowerCase().endsWith('.pdf') || file.type === 'application/pdf'
        let combined = ''

        if (isPdf) {
          const buf = await readFileAsArrayBuffer(file)
          const { pdf, destroy } = await openPdfDocument(buf)
          try {
            for (let p = 1; p <= pdf.numPages; p++) {
              setOcrStatus(`Scanning PDF page ${p} of ${pdf.numPages}...`)
              const page = await pdf.getPage(p)
              const viewport = page.getViewport({ scale: 2 })
              const canvas = document.createElement('canvas')
              canvas.width = Math.max(1, Math.floor(viewport.width))
              canvas.height = Math.max(1, Math.floor(viewport.height))
              const ctx = canvas.getContext('2d')!
              ctx.fillStyle = '#ffffff'
              ctx.fillRect(0, 0, canvas.width, canvas.height)
              await page.render({ canvasContext: ctx, viewport, canvas }).promise
              const { data } = await worker.recognize(canvas)
              page.cleanup()
              combined += (pdf.numPages > 1 ? `--- Page ${p} ---\n` : '') + data.text.trim() + '\n\n'
              setOcrText(combined.trim())
            }
          } finally {
            await destroy()
          }
        } else {
          const dataUrl = await readFileAsDataUrl(file)
          const { data } = await worker.recognize(dataUrl)
          combined = data.text.trim()
          setOcrText(combined)
        }

        notify('success', 'OCR extraction complete', `Extracted text from ${file.name}.`)
      } catch (e) {
        notify('error', 'OCR failed', String(e))
      } finally {
        if (worker) {
          await worker.terminate().catch(() => {})
        }
        setOcrRunning(false)
        setOcrStatus('')
      }
    },
    [notify],
  )

  useEffect(() => {
    if (!handoff) return
    queueMicrotask(() => {
      if (activeTool === 'ocr-studio' && handoff.file) {
        void runOcrOnFile(handoff.file, ocrLang)
      }
      onConsumeHandoff()
    })
  }, [handoff, activeTool, ocrLang, runOcrOnFile, onConsumeHandoff])

  // ---------------- QR PAYLOAD & GENERATION ----------------
  const computedQrPayload = useMemo(() => {
    if (qrPreset === 'wifi') {
      const escWifi = (v: string) => v.replace(/([\\;,:"])/g, '\\$1')
      return `WIFI:T:${wifiSec};S:${escWifi(wifiSsid)};P:${escWifi(wifiPass)};;`
    }
    if (qrPreset === 'email') {
      return qrValue.startsWith('mailto:') ? qrValue : `mailto:${qrValue}`
    }
    if (qrPreset === 'phone') {
      return qrValue.startsWith('tel:') ? qrValue : `tel:${qrValue}`
    }
    return qrValue || ' '
  }, [qrPreset, qrValue, wifiSsid, wifiPass, wifiSec])

  useEffect(() => {
    if (activeTool !== 'qr-studio' || qrSubTab !== 'qr') return
    let cancelled = false
    const opts = {
      width: qrSize,
      margin: 2,
      errorCorrectionLevel: qrEcc,
      color: { dark: qrFg, light: qrBg },
    }
    Promise.all([
      QRCode.toDataURL(computedQrPayload, opts),
      QRCode.toString(computedQrPayload, { ...opts, type: 'svg' }),
    ])
      .then(([url, svg]) => {
        if (!cancelled) {
          setQrDataUrl(url)
          setQrSvg(svg)
        }
      })
      .catch(() => {
        // Ignore transient invalid states while typing
      })
    return () => {
      cancelled = true
    }
  }, [activeTool, qrSubTab, computedQrPayload, qrSize, qrEcc, qrFg, qrBg])

  // ---------------- BARCODE GENERATION ----------------
  useEffect(() => {
    if (activeTool !== 'qr-studio' || qrSubTab !== 'barcode' || !barcodeSvgRef.current) return
    const timer = setTimeout(() => {
      if (!barcodeSvgRef.current) return
      try {
        JsBarcode(barcodeSvgRef.current, bcValue || '123456', {
          format: bcFormat,
          lineColor: bcLineColor,
          background: bcBgColor,
          width: bcWidth,
          height: bcHeight,
          displayValue: bcDisplayValue,
          margin: 12,
        })
        setBcError('')
      } catch (err) {
        setBcError(err instanceof Error ? err.message : 'Invalid value for selected barcode format')
      }
    }, 0)
    return () => clearTimeout(timer)
  }, [activeTool, qrSubTab, bcValue, bcFormat, bcLineColor, bcBgColor, bcWidth, bcHeight, bcDisplayValue])

  const downloadBarcodePng = () => {
    if (!barcodeSvgRef.current) return
    const svgXml = new XMLSerializer().serializeToString(barcodeSvgRef.current)
    const img = new Image()
    img.onload = () => {
      const c = document.createElement('canvas')
      c.width = img.width * 2
      c.height = img.height * 2
      const ctx = c.getContext('2d')!
      ctx.fillStyle = bcBgColor
      ctx.fillRect(0, 0, c.width, c.height)
      ctx.drawImage(img, 0, 0, c.width, c.height)
      c.toBlob((blob) => {
        if (blob) downloadBlob(blob, `barcode_${bcFormat}.png`)
      }, 'image/png')
    }
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgXml)}`
  }

  // ---------------- QR SCANNER (IMAGE & WEBCAM) ----------------
  const stopCamera = useCallback(() => {
    cameraSessionIdRef.current += 1
    if (rafRef.current) cancelAnimationFrame(rafRef.current)
    rafRef.current = null
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop())
      streamRef.current = null
    }
    setCameraActive(false)
  }, [])

  // Always release webcam when leaving Utilities Studio, hiding tab, or unmounting
  useEffect(() => {
    if (!isActive) {
      queueMicrotask(() => stopCamera())
    }
  }, [isActive, stopCamera])

  useEffect(() => {
    const onVis = () => {
      if (document.hidden) stopCamera()
    }
    document.addEventListener('visibilitychange', onVis)
    return () => {
      document.removeEventListener('visibilitychange', onVis)
      stopCamera()
    }
  }, [stopCamera])

  const startCameraScanner = async () => {
    stopCamera()
    const sessionId = ++cameraSessionIdRef.current
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' },
      })
      if (sessionId !== cameraSessionIdRef.current) {
        stream.getTracks().forEach((t) => t.stop())
        return
      }
      streamRef.current = stream
      setCameraActive(true)
      setScanResult('')
      setTimeout(() => {
        if (sessionId !== cameraSessionIdRef.current || !videoRef.current || !streamRef.current) return
        videoRef.current.srcObject = stream
        void videoRef.current.play()

        const canvas = document.createElement('canvas')
        const ctx = canvas.getContext('2d')!

        const tick = () => {
          const v = videoRef.current
          if (!v || !streamRef.current) return
          if (v.readyState === v.HAVE_ENOUGH_DATA && v.videoWidth > 0) {
            canvas.width = v.videoWidth
            canvas.height = v.videoHeight
            ctx.drawImage(v, 0, 0, canvas.width, canvas.height)
            const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height)
            const code = jsQR(imgData.data, imgData.width, imgData.height)
            if (code?.data) {
              setScanResult(code.data)
              notify('success', 'QR Code scanned!')
              stopCamera()
              return
            }
          }
          rafRef.current = requestAnimationFrame(tick)
        }
        rafRef.current = requestAnimationFrame(tick)
      }, 60)
    } catch (e) {
      notify('error', 'Camera unavailable', String(e))
    }
  }

  const scanQrFromImageFile = async (file: File) => {
    try {
      const url = await readFileAsDataUrl(file)
      const img = new Image()
      await new Promise<void>((res, rej) => {
        img.onload = () => res()
        img.onerror = () => rej(new Error('Failed to decode image'))
        img.src = url
      })
      const c = document.createElement('canvas')
      c.width = img.naturalWidth
      c.height = img.naturalHeight
      const ctx = c.getContext('2d')!
      ctx.drawImage(img, 0, 0)
      const imgData = ctx.getImageData(0, 0, c.width, c.height)
      const code = jsQR(imgData.data, imgData.width, imgData.height)
      if (code?.data) {
        setScanResult(code.data)
        notify('success', 'QR Code decoded from image')
      } else {
        notify('error', 'No QR code detected in this image')
      }
    } catch (e) {
      notify('error', 'Failed to scan image', String(e))
    }
  }

  // ---------------- DIFF COMPARE LOGIC ----------------
  const loadFileIntoDiff = async (file: File, side: 'A' | 'B') => {
    try {
      const lower = file.name.toLowerCase()
      let text = ''
      if (lower.endsWith('.docx')) {
        const html = await docxToHtml(file)
        text = htmlToMarkdown(html)
      } else if (lower.endsWith('.pdf')) {
        text = await pdfToMarkdown(file)
      } else {
        text = await readFileAsText(file)
      }
      if (side === 'A') {
        setDiffNameA(file.name)
        setDiffTextA(text)
      } else {
        setDiffNameB(file.name)
        setDiffTextB(text)
      }
      notify('success', `Loaded ${file.name} into Side ${side}`)
    } catch (e) {
      notify('error', 'Failed to load file for diff', String(e))
    }
  }

  const diffParts = useMemo(() => {
    return diffMode === 'lines' ? diffLines(diffTextA, diffTextB) : diffWords(diffTextA, diffTextB)
  }, [diffMode, diffTextA, diffTextB])

  const diffStats = useMemo(() => {
    let added = 0
    let removed = 0
    diffParts.forEach((p) => {
      const count = diffMode === 'lines' ? p.value.split('\n').filter(Boolean).length : p.value.trim().split(/\s+/).filter(Boolean).length
      if (p.added) added += count
      else if (p.removed) removed += count
    })
    return { added, removed }
  }, [diffParts, diffMode])

  const isFilesGroup =
    activeTool === 'office-studio' ||
    activeTool === 'archive-studio' ||
    activeTool === 'ebook-studio' ||
    activeTool === 'font-studio'

  const visibleTabs = isFilesGroup
    ? UTIL_TABS.filter((t) =>
        t.id === 'office-studio' ||
        t.id === 'archive-studio' ||
        t.id === 'ebook-studio' ||
        t.id === 'font-studio',
      )
    : UTIL_TABS.filter(
        (t) => t.id === 'ocr-studio' || t.id === 'qr-studio' || t.id === 'diff-studio',
      )

  return (
    <div className="mx-auto max-w-7xl px-4 pb-16 pt-6 sm:px-6">
      {/* Apple-style gliding sub-pills */}
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex flex-wrap items-center gap-0.5 rounded-full border border-slate-200/90 bg-slate-100/85 p-1 shadow-inner dark:border-slate-800 dark:bg-slate-900/90">
          {visibleTabs.map((tab) => {
            const Icon = tab.icon
            const active = activeTool === tab.id
            return (
              <button
                key={tab.id}
                onClick={() => {
                  stopCamera()
                  onChangeTool(tab.id)
                }}
                className={`relative flex items-center gap-1.5 whitespace-nowrap rounded-full px-4 py-2 text-xs font-semibold transition-colors ${
                  active
                    ? 'text-white'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="util-suite-pill"
                    transition={{ type: 'spring', stiffness: 420, damping: 32, mass: 0.8 }}
                    className="absolute inset-0 rounded-full bg-indigo-600 shadow-xs"
                  />
                )}
                <Icon className="relative z-10 h-3.5 w-3.5" />
                <span className="relative z-10">{tab.label}</span>
              </button>
            )
          })}
          {isFilesGroup && (
            <button
              onClick={() => onChangeTool('converter-hub')}
              className="relative flex items-center gap-1.5 whitespace-nowrap rounded-full px-4 py-2 text-xs font-semibold text-slate-600 transition-colors hover:text-slate-900 dark:text-slate-300 dark:hover:text-white"
            >
              <span>Doc Converter</span>
            </button>
          )}
        </div>
      </div>

      {/* ==================== 0. OFFICE, ARCHIVE, EBOOK & FONT STUDIOS ==================== */}
      {activeTool === 'office-studio' && (
        <OfficeStudio
          handoff={handoff}
          onConsumeHandoff={onConsumeHandoff}
          onNavigate={onNavigate}
          notify={notify}
        />
      )}

      {activeTool === 'archive-studio' && (
        <ArchiveStudio
          handoff={handoff}
          onConsumeHandoff={onConsumeHandoff}
          onNavigate={onNavigate}
          notify={notify}
        />
      )}

      {activeTool === 'ebook-studio' && (
        <EbookStudio
          handoff={handoff}
          onConsumeHandoff={onConsumeHandoff}
          onNavigate={onNavigate}
          notify={notify}
        />
      )}

      {activeTool === 'font-studio' && (
        <FontStudio
          handoff={handoff}
          onConsumeHandoff={onConsumeHandoff}
          notify={notify}
        />
      )}

      {/* ==================== 1. OCR SCANNER ==================== */}
      {activeTool === 'ocr-studio' && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
            <div>
              <h2 className="font-display text-base font-bold">OCR Text Scanner (Scanned PDF & Images)</h2>
              <p className="text-xs text-slate-500">
                Runs Tesseract locally in WebAssembly. First run downloads the selected language pack once.
              </p>
            </div>
            <div className="flex items-center gap-2 text-xs">
              <label className="font-semibold text-slate-600 dark:text-slate-300">Language:</label>
              <select
                value={ocrLang}
                onChange={(e) => setOcrLang(e.target.value)}
                className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-semibold dark:border-slate-700 dark:bg-slate-800"
              >
                {OCR_LANGS.map((l) => (
                  <option key={l.code} value={l.code}>
                    {l.label}
                  </option>
                ))}
              </select>
              {ocrFile && !ocrRunning && (
                <>
                  <button
                    onClick={() => void runOcrOnFile(ocrFile, ocrLang)}
                    className="rounded-xl bg-indigo-600 px-3.5 py-2 font-semibold text-white hover:bg-indigo-500"
                  >
                    Re-Scan
                  </button>
                  <button
                    onClick={() => {
                      setOcrFile(null)
                      setOcrText('')
                      setOcrProgress(0)
                    }}
                    className="flex items-center gap-1 rounded-xl border border-slate-200 px-3 py-2 font-semibold text-slate-600 hover:bg-rose-50 hover:text-rose-600 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-rose-950/50 dark:hover:text-rose-400"
                  >
                    <X className="h-3.5 w-3.5" /> Clear
                  </button>
                </>
              )}
            </div>
          </div>

          <DropZone
            accept=".pdf,application/pdf,image/*"
            compact={!!ocrFile}
            accent="indigo"
            onFiles={(files) => void runOcrOnFile(files[0], ocrLang)}
            title={
              ocrFile
                ? `Loaded: ${ocrFile.name}`
                : 'Drop a scanned PDF/photo or press Ctrl+V to paste an image'
            }
            subtitle="Supports multi-page scanned PDFs, PNG, JPG, and WebP. Downloads language data from CDN on first run; fastest on desktop."
          />

          {ocrRunning && (
            <div className="rounded-2xl border border-indigo-200 bg-indigo-50/70 p-4 dark:border-indigo-900/60 dark:bg-indigo-950/40">
              <div className="mb-2 flex items-center justify-between text-xs font-semibold text-indigo-800 dark:text-indigo-200">
                <span className="flex items-center gap-2">
                  <Loader2 className="h-4 w-4 animate-spin" /> {ocrStatus || 'Scanning...'}
                </span>
                <span>{ocrProgress}%</span>
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-indigo-200/70 dark:bg-indigo-900">
                <div
                  className="h-full rounded-full bg-indigo-600 transition-all duration-150"
                  style={{ width: `${ocrProgress}%` }}
                />
              </div>
            </div>
          )}

          {ocrText && (
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-bold uppercase tracking-wider text-slate-400">
                  Extracted Text ({ocrText.trim().split(/\s+/).length} words)
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    onClick={() => {
                      void navigator.clipboard.writeText(ocrText)
                      notify('info', 'Copied OCR text')
                    }}
                    className="flex items-center gap-1 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-semibold hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
                  >
                    <Copy className="h-3.5 w-3.5" /> Copy
                  </button>
                  <button
                    onClick={() =>
                      downloadText(ocrText, `${stripExtension(ocrFile?.name || 'ocr')}.txt`)
                    }
                    className="rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-semibold hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
                  >
                    .TXT
                  </button>
                  <button
                    onClick={async () => {
                      const html = ocrText
                        .split(/\n{2,}/)
                        .map((p) => `<p>${escapeHtml(p).replace(/\n/g, '<br/>')}</p>`)
                        .join('')
                      const blob = await htmlToDocxBlob(html)
                      downloadBlob(blob, `${stripExtension(ocrFile?.name || 'ocr')}.docx`)
                      notify('success', 'Downloaded Word (.docx)')
                    }}
                    className="flex items-center gap-1 rounded-xl bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-500"
                  >
                    <Download className="h-3.5 w-3.5" /> .DOCX
                  </button>
                  <button
                    onClick={() =>
                      onNavigate('word-studio', {
                        markdown: ocrText,
                        fileName: `${stripExtension(ocrFile?.name || 'ocr')}.docx`,
                      })
                    }
                    className="flex items-center gap-1 rounded-xl bg-blue-50 px-3 py-1.5 text-xs font-semibold text-blue-700 hover:bg-blue-100 dark:bg-blue-950/60 dark:text-blue-300 dark:hover:bg-blue-900/60"
                  >
                    <FileText className="h-3.5 w-3.5" /> Open in Word
                  </button>
                  <button
                    onClick={() =>
                      onNavigate('markdown-studio', {
                        markdown: ocrText,
                        fileName: `${stripExtension(ocrFile?.name || 'ocr')}.md`,
                      })
                    }
                    className="flex items-center gap-1 rounded-xl bg-violet-50 px-3 py-1.5 text-xs font-semibold text-violet-700 hover:bg-violet-100 dark:bg-violet-950/60 dark:text-violet-300 dark:hover:bg-violet-900/60"
                  >
                    <FileCode2 className="h-3.5 w-3.5" /> Open in Markdown
                  </button>
                </div>
              </div>
              <textarea
                value={ocrText}
                onChange={(e) => setOcrText(e.target.value)}
                rows={14}
                className="w-full rounded-xl border border-slate-200 bg-slate-50/70 p-4 font-mono text-sm leading-relaxed focus:border-indigo-400 focus:outline-none dark:border-slate-700 dark:bg-slate-950/60"
              />
            </div>
          )}
        </div>
      )}

      {/* ==================== 2. QR CODE & BARCODE STUDIO ==================== */}
      {activeTool === 'qr-studio' && (
        <div className="space-y-5">
          {/* Sub-mode switcher */}
          <div className="inline-flex rounded-full bg-slate-100 p-1 text-xs font-semibold dark:bg-slate-800">
            {(
              [
                { id: 'qr', label: 'QR Generator', icon: QrCode },
                { id: 'barcode', label: 'Barcode Generator', icon: Barcode },
                { id: 'scan', label: 'QR Scanner', icon: ScanLine },
              ] as const
            ).map((m) => {
              const Icon = m.icon
              return (
                <button
                  key={m.id}
                  onClick={() => {
                    stopCamera()
                    setQrSubTab(m.id)
                  }}
                  className={`relative flex items-center gap-1.5 rounded-full px-4 py-1.5 transition-colors ${
                    qrSubTab === m.id
                      ? 'text-slate-900 dark:text-white'
                      : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-white'
                  }`}
                >
                  {qrSubTab === m.id && (
                    <motion.span
                      layoutId="qr-sub-pill"
                      transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                      className="absolute inset-0 rounded-full bg-white shadow-xs dark:bg-slate-700"
                    />
                  )}
                  <Icon className="relative z-10 h-3.5 w-3.5" />
                  <span className="relative z-10">{m.label}</span>
                </button>
              )
            })}
          </div>

          {/* QR GENERATOR */}
          {qrSubTab === 'qr' && (
            <div className="grid gap-6 lg:grid-cols-12">
              <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 text-xs dark:border-slate-800 dark:bg-slate-900 lg:col-span-7">
                <div className="flex flex-wrap gap-1.5">
                  {(
                    [
                      { id: 'text', label: 'URL / Text' },
                      { id: 'wifi', label: 'Wi-Fi Login' },
                      { id: 'email', label: 'Email' },
                      { id: 'phone', label: 'Phone' },
                    ] as const
                  ).map((p) => (
                    <button
                      key={p.id}
                      onClick={() => setQrPreset(p.id)}
                      className={`rounded-full px-3.5 py-1.5 font-semibold ${
                        qrPreset === p.id
                          ? 'bg-indigo-600 text-white'
                          : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                      }`}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>

                {qrPreset === 'wifi' ? (
                  <div className="grid gap-3 sm:grid-cols-3">
                    <input
                      value={wifiSsid}
                      onChange={(e) => setWifiSsid(e.target.value)}
                      placeholder="Wi-Fi Network Name (SSID)"
                      className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 dark:border-slate-700 dark:bg-slate-800"
                    />
                    <input
                      value={wifiPass}
                      onChange={(e) => setWifiPass(e.target.value)}
                      placeholder="Password"
                      className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 dark:border-slate-700 dark:bg-slate-800"
                    />
                    <select
                      value={wifiSec}
                      onChange={(e) => setWifiSec(e.target.value as typeof wifiSec)}
                      className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 font-semibold dark:border-slate-700 dark:bg-slate-800"
                    >
                      <option value="WPA">WPA / WPA2</option>
                      <option value="WEP">WEP</option>
                      <option value="nopass">Open (No Password)</option>
                    </select>
                  </div>
                ) : (
                  <textarea
                    value={qrValue}
                    onChange={(e) => setQrValue(e.target.value)}
                    rows={3}
                    placeholder={
                      qrPreset === 'email'
                        ? 'name@example.com'
                        : qrPreset === 'phone'
                          ? '+15551234567'
                          : 'Enter URL or text...'
                    }
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm focus:border-indigo-400 focus:outline-none dark:border-slate-700 dark:bg-slate-800"
                  />
                )}

                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <label>
                    <span className="mb-1 block font-semibold">Foreground</span>
                    <SmoothColorPicker
                      value={qrFg}
                      onChange={setQrFg}
                      className="h-9 w-full cursor-pointer rounded-lg border border-slate-200"
                    />
                  </label>
                  <label>
                    <span className="mb-1 block font-semibold">Background</span>
                    <SmoothColorPicker
                      value={qrBg}
                      onChange={setQrBg}
                      className="h-9 w-full cursor-pointer rounded-lg border border-slate-200"
                    />
                  </label>
                  <label>
                    <span className="mb-1 block font-semibold">Size ({qrSize}px)</span>
                    <input
                      type="range"
                      min={160}
                      max={1024}
                      step={32}
                      value={qrSize}
                      onChange={(e) => setQrSize(Number(e.target.value))}
                      className="mt-2.5 w-full accent-indigo-600"
                    />
                  </label>
                  <label>
                    <span className="mb-1 block font-semibold">Error Correction</span>
                    <select
                      value={qrEcc}
                      onChange={(e) => setQrEcc(e.target.value as typeof qrEcc)}
                      className="w-full rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2 font-semibold dark:border-slate-700 dark:bg-slate-800"
                    >
                      <option value="L">Low (7%)</option>
                      <option value="M">Medium (15%)</option>
                      <option value="Q">Quartile (25%)</option>
                      <option value="H">High (30%)</option>
                    </select>
                  </label>
                </div>
              </div>

              <div className="flex flex-col items-center justify-center rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900 lg:col-span-5">
                {qrDataUrl && (
                  <img
                    src={qrDataUrl}
                    alt="Generated QR Code"
                    className="h-60 w-60 rounded-2xl border border-slate-200 object-contain p-2 shadow-sm"
                  />
                )}
                <div className="mt-5 flex w-full gap-2">
                  <button
                    onClick={async () => {
                      const res = await fetch(qrDataUrl)
                      downloadBlob(await res.blob(), 'vellum_qrcode.png')
                      notify('success', 'QR Code PNG downloaded')
                    }}
                    className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-indigo-600 py-2.5 text-xs font-semibold text-white hover:bg-indigo-500"
                  >
                    <Download className="h-3.5 w-3.5" /> Download PNG
                  </button>
                  <button
                    onClick={() => {
                      downloadText(qrSvg, 'vellum_qrcode.svg', 'image/svg+xml;charset=utf-8')
                      notify('success', 'QR Code SVG downloaded')
                    }}
                    className="flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-slate-200 py-2.5 text-xs font-semibold hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
                  >
                    <Download className="h-3.5 w-3.5" /> Download SVG
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* BARCODE GENERATOR */}
          {qrSubTab === 'barcode' && (
            <div className="grid gap-6 lg:grid-cols-12">
              <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 text-xs dark:border-slate-800 dark:bg-slate-900 lg:col-span-6">
                <div className="grid gap-3 sm:grid-cols-2">
                  <label>
                    <span className="mb-1 block font-semibold">Barcode Value</span>
                    <input
                      value={bcValue}
                      onChange={(e) => setBcValue(e.target.value)}
                      className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-sm dark:border-slate-700 dark:bg-slate-800"
                    />
                  </label>
                  <label>
                    <span className="mb-1 block font-semibold">Format</span>
                    <select
                      value={bcFormat}
                      onChange={(e) => setBcFormat(e.target.value)}
                      className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-semibold dark:border-slate-700 dark:bg-slate-800"
                    >
                      <option value="CODE128">CODE128 (Universal)</option>
                      <option value="CODE39">CODE39</option>
                      <option value="EAN13">EAN-13 (12-13 digits)</option>
                      <option value="UPC">UPC (12 digits)</option>
                      <option value="ITF14">ITF-14 (14 digits)</option>
                      <option value="MSI">MSI (Numeric)</option>
                    </select>
                  </label>
                </div>

                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <label>
                    <span className="mb-1 block font-semibold">Bar Color</span>
                    <SmoothColorPicker
                      value={bcLineColor}
                      onChange={setBcLineColor}
                      className="h-9 w-full cursor-pointer rounded-lg border border-slate-200"
                    />
                  </label>
                  <label>
                    <span className="mb-1 block font-semibold">Background</span>
                    <SmoothColorPicker
                      value={bcBgColor}
                      onChange={setBcBgColor}
                      className="h-9 w-full cursor-pointer rounded-lg border border-slate-200"
                    />
                  </label>
                  <label>
                    <span className="mb-1 block font-semibold">Bar Width ({bcWidth})</span>
                    <input
                      type="range"
                      min={1}
                      max={4}
                      step={0.5}
                      value={bcWidth}
                      onChange={(e) => setBcWidth(Number(e.target.value))}
                      className="mt-2.5 w-full accent-indigo-600"
                    />
                  </label>
                  <label>
                    <span className="mb-1 block font-semibold">Height ({bcHeight}px)</span>
                    <input
                      type="range"
                      min={40}
                      max={160}
                      step={10}
                      value={bcHeight}
                      onChange={(e) => setBcHeight(Number(e.target.value))}
                      className="mt-2.5 w-full accent-indigo-600"
                    />
                  </label>
                </div>

                <label className="flex items-center gap-2 font-semibold">
                  <input
                    type="checkbox"
                    checked={bcDisplayValue}
                    onChange={(e) => setBcDisplayValue(e.target.checked)}
                    className="accent-indigo-600"
                  />
                  Show human-readable text below bars
                </label>

                {bcError && <p className="font-semibold text-rose-600">{bcError}</p>}
              </div>

              <div className="flex flex-col items-center justify-center rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900 lg:col-span-6">
                <div className="flex max-w-full items-center justify-center overflow-x-auto rounded-2xl border border-slate-200 bg-white p-4">
                  <svg ref={barcodeSvgRef} />
                </div>
                <div className="mt-5 flex w-full gap-2">
                  <button
                    onClick={downloadBarcodePng}
                    className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-indigo-600 py-2.5 text-xs font-semibold text-white hover:bg-indigo-500"
                  >
                    <Download className="h-3.5 w-3.5" /> Download PNG
                  </button>
                  <button
                    onClick={() => {
                      if (!barcodeSvgRef.current) return
                      const xml = new XMLSerializer().serializeToString(barcodeSvgRef.current)
                      downloadText(xml, `barcode_${bcFormat}.svg`, 'image/svg+xml;charset=utf-8')
                      notify('success', 'Barcode SVG downloaded')
                    }}
                    className="flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-slate-200 py-2.5 text-xs font-semibold hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
                  >
                    <Download className="h-3.5 w-3.5" /> Download SVG
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* QR SCANNER */}
          {qrSubTab === 'scan' && (
            <div className="grid gap-6 lg:grid-cols-12">
              <div className="space-y-4 lg:col-span-6">
                <DropZone
                  accept="image/*"
                  compact
                  accent="indigo"
                  onFiles={(files) => void scanQrFromImageFile(files[0])}
                  title="Drop or upload a QR code image to decode"
                  subtitle="Works with screenshots, PNG, JPG, and WebP."
                />
                <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-bold">Live Webcam Scanner</span>
                    {!cameraActive ? (
                      <button
                        onClick={() => void startCameraScanner()}
                        className="flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-500"
                      >
                        <Camera className="h-3.5 w-3.5" /> Start Camera
                      </button>
                    ) : (
                      <button
                        onClick={stopCamera}
                        className="flex items-center gap-1.5 rounded-xl bg-rose-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-rose-500"
                      >
                        <CameraOff className="h-3.5 w-3.5" /> Stop Camera
                      </button>
                    )}
                  </div>
                  {cameraActive && (
                    <video
                      ref={videoRef}
                      playsInline
                      muted
                      className="mt-4 w-full rounded-xl border border-slate-200 bg-black"
                    />
                  )}
                </div>
              </div>

              <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 lg:col-span-6">
                <h3 className="font-display text-sm font-bold uppercase tracking-wider text-slate-400">
                  Decoded Result
                </h3>
                {scanResult ? (
                  <div className="mt-3 space-y-3">
                    <div className="break-all rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 font-mono text-sm text-emerald-900 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-200">
                      {scanResult}
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button
                        onClick={() => {
                          void navigator.clipboard.writeText(scanResult)
                          notify('info', 'Copied scanned value')
                        }}
                        className="flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-600"
                      >
                        <Copy className="h-3.5 w-3.5" /> Copy Value
                      </button>
                      {(() => {
                        try {
                          const parsed = new URL(scanResult)
                          if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null
                          return (
                            <a
                              href={parsed.toString()}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="flex items-center gap-1.5 rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
                            >
                              <ExternalLink className="h-3.5 w-3.5" /> Open ({parsed.hostname})
                            </a>
                          )
                        } catch {
                          return null
                        }
                      })()}
                    </div>
                  </div>
                ) : (
                  <p className="mt-6 text-xs text-slate-500">
                    Upload an image or start the webcam scanner to decode a QR code locally.
                  </p>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* ==================== 3. DIFF COMPARE ==================== */}
      {activeTool === 'diff-studio' && (
        <div className="space-y-5">
          {/* Controls bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 text-xs dark:border-slate-800 dark:bg-slate-900">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-full bg-emerald-50 px-3 py-1 font-bold text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                +{diffStats.added} added
              </span>
              <span className="rounded-full bg-rose-50 px-3 py-1 font-bold text-rose-700 dark:bg-rose-950/60 dark:text-rose-300">
                -{diffStats.removed} removed
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                onClick={() => {
                  setDiffNameA('Original')
                  setDiffNameB('Modified')
                  setDiffTextA('')
                  setDiffTextB('')
                }}
                className="flex items-center gap-1 rounded-xl border border-slate-200 px-3 py-1.5 font-semibold text-slate-600 hover:bg-rose-50 hover:text-rose-600 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-rose-950/50 dark:hover:text-rose-400"
              >
                <X className="h-3.5 w-3.5" /> Clear Both
              </button>
              <button
                onClick={() => {
                  const tmpText = diffTextA
                  const tmpName = diffNameA
                  setDiffTextA(diffTextB)
                  setDiffNameA(diffNameB)
                  setDiffTextB(tmpText)
                  setDiffNameB(tmpName)
                }}
                className="flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-1.5 font-semibold hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
              >
                <ArrowLeftRight className="h-3.5 w-3.5" /> Swap A / B
              </button>
              <div className="inline-flex rounded-full bg-slate-100 p-0.5 dark:bg-slate-800">
                {(['lines', 'words'] as const).map((mode) => (
                  <button
                    key={mode}
                    onClick={() => setDiffMode(mode)}
                    className={`rounded-full px-3 py-1 font-semibold capitalize ${
                      diffMode === mode
                        ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-700 dark:text-white'
                        : 'text-slate-500'
                    }`}
                  >
                    {mode} Diff
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Two inputs */}
          <div className="grid gap-4 md:grid-cols-2">
            {(
              [
                { side: 'A' as const, name: diffNameA, text: diffTextA, setText: setDiffTextA },
                { side: 'B' as const, name: diffNameB, text: diffTextB, setText: setDiffTextB },
              ]
            ).map((pane) => (
              <div
                key={pane.side}
                className="overflow-hidden rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900"
              >
                <div className="flex items-center justify-between border-b border-slate-100 bg-slate-50/70 px-4 py-2.5 text-xs dark:border-slate-800 dark:bg-slate-950/40">
                  <span className="truncate font-bold text-slate-700 dark:text-slate-200">
                    {pane.side}: {pane.name}
                  </span>
                  <label className="flex cursor-pointer items-center gap-1 rounded-lg bg-white px-2.5 py-1 font-semibold text-indigo-600 ring-1 ring-slate-200 hover:bg-indigo-50 dark:bg-slate-800 dark:text-indigo-300 dark:ring-slate-700 dark:hover:bg-slate-700">
                    <Upload className="h-3 w-3" /> Load File
                    <input
                      type="file"
                      accept=".pdf,.docx,.md,.txt,.html,.json,.ts,.js,.css"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0]
                        if (f) void loadFileIntoDiff(f, pane.side)
                        e.target.value = ''
                      }}
                    />
                  </label>
                </div>
                <textarea
                  value={pane.text}
                  onChange={(e) => pane.setText(e.target.value)}
                  rows={8}
                  placeholder={`Paste text or load a PDF / Word / Markdown file for Side ${pane.side}...`}
                  className="w-full resize-y bg-transparent p-4 font-mono text-xs leading-relaxed focus:outline-none"
                />
              </div>
            ))}
          </div>

          {/* Highlighted Diff Output */}
          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs dark:border-slate-800 dark:bg-slate-900">
            <div className="border-b border-slate-100 bg-slate-50/70 px-4 py-2.5 text-xs font-bold uppercase tracking-wider text-slate-400 dark:border-slate-800 dark:bg-slate-950/40">
              Highlighted Differences
            </div>
            <div className="max-h-[460px] overflow-auto p-4 font-mono text-xs leading-relaxed">
              {diffMode === 'lines' ? (
                <div className="space-y-0.5">
                  {diffParts.map((part, idx) => (
                    <pre
                      key={idx}
                      className={`whitespace-pre-wrap rounded px-2.5 py-0.5 ${
                        part.added
                          ? 'bg-emerald-100/80 text-emerald-950 dark:bg-emerald-950/60 dark:text-emerald-200'
                          : part.removed
                            ? 'bg-rose-100/80 text-rose-950 line-through dark:bg-rose-950/60 dark:text-rose-200'
                            : 'text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      {part.added ? '+ ' : part.removed ? '- ' : '  '}
                      {part.value.replace(/\n$/, '')}
                    </pre>
                  ))}
                </div>
              ) : (
                <div className="whitespace-pre-wrap">
                  {diffParts.map((part, idx) => (
                    <span
                      key={idx}
                      className={
                        part.added
                          ? 'rounded bg-emerald-200/80 px-0.5 text-emerald-950 dark:bg-emerald-900/70 dark:text-emerald-100'
                          : part.removed
                            ? 'rounded bg-rose-200/80 px-0.5 text-rose-950 line-through dark:bg-rose-900/70 dark:text-rose-100'
                            : ''
                      }
                    >
                      {part.value}
                    </span>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
