'use client'

import React, { useCallback, useEffect, useRef, useState } from 'react'
import { motion } from 'framer-motion'
import JSZip from 'jszip'
import {
  Brush,
  Download,
  Eraser,
  Eye,
  FlipHorizontal,
  FlipVertical,
  Grid2x2,
  Image as ImageIcon,
  Layers,
  Loader2,
  Lock,
  Palette,
  Pipette,
  Redo2,
  RotateCcw,
  RotateCw,
  Scissors,
  ShieldCheck,
  Sliders,
  Stamp,
  Undo2,
  Unlock,
  UserSquare2,
  Wand2,
} from 'lucide-react'
import { DropZone } from '../components/DropZone'
import { SmoothColorPicker } from '../components/SmoothColorPicker'
import type { HandoffPayload, StudioToolId } from '../types/studio'
import { generateSamplePhotoFile } from '../utils/sampleGenerator'
import {
  downloadBlob,
  formatBytes,
  readFileAsDataUrl,
  stripExtension,
  uid,
} from '../utils/formatters'
import {
  ACCEPTED_IMAGE_EXTENSIONS,
  aiRemoveBackground,
  BACKGROUND_SWATCHES,
  convertImageFile,
  decodeAnyImageToCanvas,
  encodeCanvasToFormatBlob,
  extractDominantPalette,
  generateFaviconPackZip,
  generatePassportPrintSheet,
  generatePassportSheetPdfBytes,
  getExtensionForImageFormat,
  isSupportedImageFile,
  loadImageElement,
  parseJpegExifMetadata,
  PASSPORT_PRESETS,
  smartFloodFillRemoveBg,
  type ImageOutputFormat,
  type PhotoExifSummary,
} from '../utils/imageEngine'

interface PhotoStudioProps {
  activeTool: StudioToolId
  onChangeTool: (tool: StudioToolId) => void
  handoff?: HandoffPayload | null
  onConsumeHandoff: () => void
  onDirtyChange?: (dirty: boolean) => void
  notify: (type: 'success' | 'error' | 'info', title: string, description?: string) => void
}

export const PhotoStudio: React.FC<PhotoStudioProps> = ({
  activeTool,
  onChangeTool,
  handoff,
  onConsumeHandoff,
  onDirtyChange,
  notify,
}) => {
  // ---------------- SINGLE PHOTO & PASSPORT STUDIO ----------------
  const [photoFile, setPhotoFile] = useState<File | null>(null)

  useEffect(() => {
    onDirtyChange?.(!!photoFile)
  }, [photoFile, onDirtyChange])
  const [originalCanvas, setOriginalCanvas] = useState<HTMLCanvasElement | null>(null)
  const [workingCanvas, setWorkingCanvas] = useState<HTMLCanvasElement | null>(null) // holds transparent cutout or original
  const [natW, setNatW] = useState(0)
  const [natH, setNatH] = useState(0)

  // Output dimensions & passport preset
  const [activePresetId, setActivePresetId] = useState<string>('custom')
  const [outWidth, setOutWidth] = useState(600)
  const [outHeight, setOutHeight] = useState(600)
  const [lockAspect, setLockAspect] = useState(true)
  const [showGuides, setShowGuides] = useState(false)

  // Framing & transform
  const [zoom, setZoom] = useState(1)
  const [panX, setPanX] = useState(0)
  const [panY, setPanY] = useState(0)
  const [rotation, setRotation] = useState(0)
  const [flipH, setFlipH] = useState(false)
  const [flipV, setFlipV] = useState(false)

  // Background & Masking
  const [bgColor, setBgColor] = useState<string>('transparent')
  const [bgRemoved, setBgRemoved] = useState(false)
  const [tolerance, setTolerance] = useState(32)
  const [feather, setFeather] = useState(14)
  const [canvasTool, setCanvasTool] = useState<'move' | 'eyedropper' | 'erase' | 'restore'>('move')
  const [brushSize, setBrushSize] = useState(26)
  const [aiProgress, setAiProgress] = useState<string | null>(null)

  // Color Adjustments
  const [brightness, setBrightness] = useState(100)
  const [contrast, setContrast] = useState(100)
  const [saturation, setSaturation] = useState(100)
  const [blur, setBlur] = useState(0)
  const [grayscale, setGrayscale] = useState(0)
  const [sepia, setSepia] = useState(0)

  // Export format
  const [exportFormat, setExportFormat] = useState<ImageOutputFormat>('image/png')
  const [exportQuality, setExportQuality] = useState(0.94)
  const [cornerRadiusPct, setCornerRadiusPct] = useState(0)
  const [comparingOriginal, setComparingOriginal] = useState(false)
  const [estimatedBytes, setEstimatedBytes] = useState<number | null>(null)
  const [photoOutputName, setPhotoOutputName] = useState('')
  const [panelTab, setPanelTab] = useState<'background' | 'resize' | 'adjust' | 'watermark' | 'sheet'>('background')
  const [wmEnabled, setWmEnabled] = useState(false)
  const [wmText, setWmText] = useState('© Vellum')
  const [wmColor, setWmColor] = useState('#ffffff')
  const [wmOpacity, setWmOpacity] = useState(0.45)
  const [wmSizePct, setWmSizePct] = useState(6)
  const [wmPosition, setWmPosition] = useState<'bottom-right' | 'center' | 'tiled'>('bottom-right')
  const [wmLogoImg, setWmLogoImg] = useState<HTMLImageElement | null>(null)
  const [sheetSize, setSheetSize] = useState<'4x6' | '5x7' | 'A4'>('4x6')
  const [sheetDpi, setSheetDpi] = useState<300 | 450 | 600>(300)
  const [sheetCopies, setSheetCopies] = useState<number>(0) // 0 = auto fill
  const [showCutLines, setShowCutLines] = useState(true)

  const previewCanvasRef = useRef<HTMLCanvasElement>(null)
  const sheetPreviewRef = useRef<HTMLCanvasElement>(null)
  const isPointerDownRef = useRef(false)
  const [maskRevision, setMaskRevision] = useState(0)
  const [exifInfo, setExifInfo] = useState<PhotoExifSummary | null>(null)
  const [paletteColors, setPaletteColors] = useState<string[]>([])
  const undoStackRef = useRef<ImageData[]>([])
  const redoStackRef = useRef<ImageData[]>([])
  const [historyCounts, setHistoryCounts] = useState({ undo: 0, redo: 0 })

  const pushCanvasSnapshot = useCallback((canvas: HTMLCanvasElement | null) => {
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    const snap = ctx.getImageData(0, 0, canvas.width, canvas.height)
    undoStackRef.current = [...undoStackRef.current.slice(-14), snap]
    redoStackRef.current = []
    setHistoryCounts({ undo: undoStackRef.current.length, redo: 0 })
  }, [])

  const undoPhotoEdit = useCallback(() => {
    if (!workingCanvas || !undoStackRef.current.length) return
    const ctx = workingCanvas.getContext('2d')
    if (!ctx) return
    const current = ctx.getImageData(0, 0, workingCanvas.width, workingCanvas.height)
    const prev = undoStackRef.current.pop()!
    redoStackRef.current.push(current)
    ctx.putImageData(prev, 0, 0)
    setHistoryCounts({ undo: undoStackRef.current.length, redo: redoStackRef.current.length })
    setMaskRevision((r) => r + 1)
  }, [workingCanvas])

  const redoPhotoEdit = useCallback(() => {
    if (!workingCanvas || !redoStackRef.current.length) return
    const ctx = workingCanvas.getContext('2d')
    if (!ctx) return
    const current = ctx.getImageData(0, 0, workingCanvas.width, workingCanvas.height)
    const next = redoStackRef.current.pop()!
    undoStackRef.current.push(current)
    ctx.putImageData(next, 0, 0)
    setHistoryCounts({ undo: undoStackRef.current.length, redo: redoStackRef.current.length })
    setMaskRevision((r) => r + 1)
  }, [workingCanvas])

  useEffect(() => {
    if (activeTool !== 'photo-studio' || !photoFile) return
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null
      const inInput =
        target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
      if (inInput) return
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        e.preventDefault()
        undoPhotoEdit()
      } else if (
        (e.ctrlKey || e.metaKey) &&
        (e.key.toLowerCase() === 'y' || (e.key.toLowerCase() === 'z' && e.shiftKey))
      ) {
        e.preventDefault()
        redoPhotoEdit()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [activeTool, photoFile, undoPhotoEdit, redoPhotoEdit])

  // ---------------- BATCH CONVERTER STATE ----------------
  const [batchFiles, setBatchFiles] = useState<
    {
      id: string
      file: File
      previewUrl: string
      converted?: { blob: Blob; width: number; height: number; previewUrl: string }
    }[]
  >([])
  const [batchFormat, setBatchFormat] = useState<ImageOutputFormat>('image/webp')
  const [batchQuality, setBatchQuality] = useState(0.88)
  const [batchSvgScale, setBatchSvgScale] = useState(2)
  const [batchMaxW, setBatchMaxW] = useState<string>('')
  const [batchMaxH, setBatchMaxH] = useState<string>('')
  const [batchRenamePrefix, setBatchRenamePrefix] = useState('')
  const [batchWatermarkText, setBatchWatermarkText] = useState('')
  const [batchBusy, setBatchBusy] = useState(false)

  // Load ANY image (HEIC, TIFF, SVG, PNG, JPG, WebP, BMP, AVIF, GIF) into canvases
  const loadPhoto = useCallback(
    async (file: File) => {
      try {
        const orig = await decodeAnyImageToCanvas(file, { svgScale: 2, maxDimension: 2400 })
        const w = orig.width
        const h = orig.height

        const work = document.createElement('canvas')
        work.width = w
        work.height = h
        work.getContext('2d')!.drawImage(orig, 0, 0)

        setPhotoFile(file)
        setPhotoOutputName(`${stripExtension(file.name)}_vellum`)
        setOriginalCanvas(orig)
        setWorkingCanvas(work)
        undoStackRef.current = []
        redoStackRef.current = []
        setHistoryCounts({ undo: 0, redo: 0 })
        setPaletteColors(extractDominantPalette(orig, 6))
        void parseJpegExifMetadata(file).then(setExifInfo)
        setNatW(w)
        setNatH(h)
        setOutWidth(w)
        setOutHeight(h)
        setActivePresetId('custom')
        setZoom(1)
        setPanX(0)
        setPanY(0)
        setRotation(0)
        setFlipH(false)
        setFlipV(false)
        setBgRemoved(false)
        setBgColor('transparent')
        setBrightness(100)
        setContrast(100)
        setSaturation(100)
        setBlur(0)
        setGrayscale(0)
        setSepia(0)
        setMaskRevision((r) => r + 1)
        notify('success', `Loaded ${file.name}`, `${w} × ${h} px ready to edit.`)
      } catch (e) {
        notify('error', 'Could not load image', String(e))
      }
    },
    [notify],
  )

  // Compose final image onto any target canvas
  const renderCompositeToCanvas = useCallback(
    (target: HTMLCanvasElement, includeGuides = false, forceOriginal = false) => {
      const src = forceOriginal && originalCanvas ? originalCanvas : workingCanvas
      if (!src) return
      target.width = Math.max(1, outWidth)
      target.height = Math.max(1, outHeight)
      const ctx = target.getContext('2d')!
      ctx.clearRect(0, 0, target.width, target.height)

      // Optional rounded corners / circle avatar clip
      ctx.save()
      if (!forceOriginal && cornerRadiusPct > 0) {
        const r = (Math.min(target.width, target.height) * cornerRadiusPct) / 100
        ctx.beginPath()
        ctx.roundRect(0, 0, target.width, target.height, r)
        ctx.clip()
      }

      // 1. Background fill
      if (!forceOriginal && bgColor !== 'transparent') {
        ctx.fillStyle = bgColor
        ctx.fillRect(0, 0, target.width, target.height)
      }

      // 2. Transform & filters
      ctx.save()
      if (!forceOriginal) {
        ctx.filter = `brightness(${brightness}%) contrast(${contrast}%) saturate(${saturation}%) blur(${blur}px) grayscale(${grayscale}%) sepia(${sepia}%)`
      }

      const coverScale = Math.max(target.width / src.width, target.height / src.height)
      const drawScale = coverScale * zoom

      ctx.translate(target.width / 2 + panX * target.width, target.height / 2 + panY * target.height)
      ctx.rotate((rotation * Math.PI) / 180)
      ctx.scale(flipH ? -1 : 1, flipV ? -1 : 1)

      const drawW = src.width * drawScale
      const drawH = src.height * drawScale
      ctx.drawImage(src, -drawW / 2, -drawH / 2, drawW, drawH)
      ctx.restore()

      // 2b. Optional Image/Text Watermark
      if (!forceOriginal && wmEnabled) {
        ctx.save()
        ctx.globalAlpha = wmOpacity
        const fontPx = Math.max(12, Math.round((Math.min(target.width, target.height) * wmSizePct) / 100))
        ctx.font = `700 ${fontPx}px Inter, system-ui, sans-serif`
        ctx.fillStyle = wmColor
        ctx.shadowColor = 'rgba(0,0,0,0.35)'
        ctx.shadowBlur = 4

        if (wmLogoImg) {
          const logoW = Math.max(32, Math.round((target.width * (wmSizePct * 3)) / 100))
          const logoH = Math.round((wmLogoImg.naturalHeight / Math.max(1, wmLogoImg.naturalWidth)) * logoW)
          if (wmPosition === 'center') {
            ctx.drawImage(wmLogoImg, (target.width - logoW) / 2, (target.height - logoH) / 2, logoW, logoH)
          } else if (wmPosition === 'tiled') {
            const stepX = logoW + 60
            const stepY = logoH + 60
            for (let y = 20; y < target.height; y += stepY) {
              for (let x = 20; x < target.width; x += stepX) {
                ctx.drawImage(wmLogoImg, x, y, logoW, logoH)
              }
            }
          } else {
            ctx.drawImage(wmLogoImg, target.width - logoW - 20, target.height - logoH - 20, logoW, logoH)
          }
        } else if (wmText.trim()) {
          const txt = wmText.trim()
          if (wmPosition === 'center') {
            ctx.textAlign = 'center'
            ctx.textBaseline = 'middle'
            ctx.translate(target.width / 2, target.height / 2)
            ctx.rotate(-0.45)
            ctx.fillText(txt, 0, 0)
          } else if (wmPosition === 'tiled') {
            ctx.textAlign = 'center'
            ctx.textBaseline = 'middle'
            const step = Math.max(120, fontPx * 5)
            for (let y = -target.height * 0.2; y < target.height * 1.2; y += step) {
              for (let x = -target.width * 0.2; x < target.width * 1.2; x += step) {
                ctx.save()
                ctx.translate(x, y)
                ctx.rotate(-0.45)
                ctx.fillText(txt, 0, 0)
                ctx.restore()
              }
            }
          } else {
            ctx.textAlign = 'right'
            ctx.textBaseline = 'bottom'
            ctx.fillText(txt, target.width - 20, target.height - 18)
          }
        }
        ctx.restore()
      }

      ctx.restore()

      // 3. Optional Passport Head/Eye Framing Guides (preview only)
      if (includeGuides) {
        ctx.save()
        ctx.strokeStyle = 'rgba(79, 70, 229, 0.7)'
        ctx.lineWidth = Math.max(1.5, target.width / 320)
        ctx.setLineDash([8, 6])
        ctx.beginPath()
        ctx.ellipse(
          target.width / 2,
          target.height * 0.44,
          target.width * 0.25,
          target.height * 0.31,
          0,
          0,
          Math.PI * 2,
        )
        ctx.stroke()
        ctx.strokeStyle = 'rgba(16, 185, 129, 0.75)'
        ctx.beginPath()
        ctx.moveTo(0, target.height * 0.42)
        ctx.lineTo(target.width, target.height * 0.42)
        ctx.stroke()
        ctx.restore()
      }
    },
    [
      originalCanvas,
      workingCanvas,
      outWidth,
      outHeight,
      cornerRadiusPct,
      bgColor,
      brightness,
      contrast,
      saturation,
      blur,
      grayscale,
      sepia,
      zoom,
      panX,
      panY,
      rotation,
      flipH,
      flipV,
      wmEnabled,
      wmText,
      wmColor,
      wmOpacity,
      wmSizePct,
      wmPosition,
      wmLogoImg,
    ],
  )

  // Re-render live preview whenever any edit state or activeTool changes (fixes redraw after switching tabs)
  useEffect(() => {
    if (activeTool !== 'photo-studio' || !previewCanvasRef.current || !workingCanvas) return
    renderCompositeToCanvas(previewCanvasRef.current, showGuides && !comparingOriginal, comparingOriginal)
  }, [activeTool, renderCompositeToCanvas, workingCanvas, showGuides, comparingOriginal, maskRevision])

  // Live scaled preview of the printable passport sheet when on the Sheet tab
  useEffect(() => {
    if (activeTool !== 'photo-studio' || panelTab !== 'sheet' || !sheetPreviewRef.current || !workingCanvas) return
    const single = document.createElement('canvas')
    renderCompositeToCanvas(single, false, false)
    const preset = PASSPORT_PRESETS.find((p) => p.id === activePresetId)
    const photoWidthMm = preset ? preset.widthMm : (outWidth / 300) * 25.4
    const photoHeightMm = preset ? preset.heightMm : (outHeight / 300) * 25.4
    const { canvas: sheet } = generatePassportPrintSheet(single, {
      photoWidthMm,
      photoHeightMm,
      sheetSize,
      showCutLines,
      copies: sheetCopies > 0 ? sheetCopies : undefined,
      dpi: 96,
    })
    const target = sheetPreviewRef.current
    target.width = sheet.width
    target.height = sheet.height
    const ctx = target.getContext('2d')!
    ctx.clearRect(0, 0, target.width, target.height)
    ctx.drawImage(sheet, 0, 0)
  }, [
    activeTool,
    panelTab,
    renderCompositeToCanvas,
    workingCanvas,
    activePresetId,
    outWidth,
    outHeight,
    sheetSize,
    showCutLines,
    sheetCopies,
    maskRevision,
  ])

  // Estimate final output file size (debounced) for passport portal KB limits
  useEffect(() => {
    let cancelled = false
    const timer = setTimeout(() => {
      if (!workingCanvas) {
        if (!cancelled) setEstimatedBytes(null)
        return
      }
      const c = document.createElement('canvas')
      renderCompositeToCanvas(c, false, false)
      void encodeCanvasToFormatBlob(c, exportFormat, exportQuality)
        .then((blob) => {
          if (!cancelled) setEstimatedBytes(blob.size)
        })
        .catch(() => {})
    }, 220)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [renderCompositeToCanvas, workingCanvas, exportFormat, exportQuality, maskRevision])

  // Apply passport preset
  const applyPreset = (presetId: string) => {
    setActivePresetId(presetId)
    const preset = PASSPORT_PRESETS.find((p) => p.id === presetId)
    if (!preset) return
    setOutWidth(preset.widthPx300)
    setOutHeight(preset.heightPx300)
    setShowGuides(true)
    if (bgRemoved && bgColor === 'transparent') {
      setBgColor(preset.recommendedBg)
    }
    notify('info', `Applied ${preset.name}`, `${preset.widthPx300} × ${preset.heightPx300} px (300 DPI)`)
  }

  // Instant Smart Flood-Fill Background Removal
  const runSmartRemoveBg = (seedPoint?: { x: number; y: number }) => {
    if (!originalCanvas) return
    pushCanvasSnapshot(workingCanvas)
    const result = smartFloodFillRemoveBg(originalCanvas, {
      tolerance,
      feather,
      seedPoint,
    })
    setWorkingCanvas(result)
    setBgRemoved(true)
    if (bgColor === 'transparent') {
      setBgColor('#FFFFFF')
    }
    setMaskRevision((r) => r + 1)
    notify(
      'success',
      'Background removed!',
      'Pick Pure White, Passport Blue, or any custom color below. Use Erase/Restore brush to fine-tune.',
    )
  }

  // Optional online deep segmentation cutout
  const runAiRemoveBg = async () => {
    if (!originalCanvas) return
    pushCanvasSnapshot(workingCanvas)
    try {
      setAiProgress('Downloading cutout weights (first run only)...')
      const blob = await new Promise<Blob>((res, rej) =>
        originalCanvas.toBlob(
          (b) => (b ? res(b) : rej(new Error('Failed to read canvas'))),
          'image/png',
        ),
      )
      const outBlob = await aiRemoveBackground(blob, (_key, ratio) => {
        setAiProgress(`Isolating subject... ${Math.round(ratio * 100)}%`)
      })
      const url = URL.createObjectURL(outBlob)
      let img: HTMLImageElement
      try {
        img = await loadImageElement(url)
      } finally {
        URL.revokeObjectURL(url)
      }

      const cut = document.createElement('canvas')
      cut.width = originalCanvas.width
      cut.height = originalCanvas.height
      cut.getContext('2d')!.drawImage(img, 0, 0, cut.width, cut.height)

      setWorkingCanvas(cut)
      setBgRemoved(true)
      if (bgColor === 'transparent') setBgColor('#FFFFFF')
      setMaskRevision((r) => r + 1)
      notify('success', 'Background removed!', 'Pick Pure White, Passport Blue, or any custom color below.')
    } catch {
      const fallback = smartFloodFillRemoveBg(originalCanvas, { tolerance, feather })
      setWorkingCanvas(fallback)
      setBgRemoved(true)
      if (bgColor === 'transparent') setBgColor('#FFFFFF')
      setMaskRevision((r) => r + 1)
      notify(
        'info',
        'Used Instant Local Cutout',
        'External CDN was blocked on your network, so local edge removal was applied instead.',
      )
    } finally {
      setAiProgress(null)
    }
  }

  const resetBackground = () => {
    if (!originalCanvas) return
    pushCanvasSnapshot(workingCanvas)
    const copy = document.createElement('canvas')
    copy.width = originalCanvas.width
    copy.height = originalCanvas.height
    copy.getContext('2d')!.drawImage(originalCanvas, 0, 0)
    setWorkingCanvas(copy)
    setBgRemoved(false)
    setBgColor('transparent')
    setMaskRevision((r) => r + 1)
  }

  // Interactive Canvas Brush (Erase / Restore) & Eyedropper
  const applyBrushAtEvent = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!workingCanvas || !originalCanvas || !previewCanvasRef.current) return
    const rect = previewCanvasRef.current.getBoundingClientRect()
    const nx = (e.clientX - rect.left) / rect.width
    const ny = (e.clientY - rect.top) / rect.height

    if (canvasTool === 'eyedropper') {
      runSmartRemoveBg({ x: nx, y: ny })
      setCanvasTool('move')
      return
    }

    if (canvasTool !== 'erase' && canvasTool !== 'restore') return

    // Map preview normalized coords back to workingCanvas coords
    const coverScale = Math.max(outWidth / workingCanvas.width, outHeight / workingCanvas.height)
    const drawScale = coverScale * zoom
    const drawW = workingCanvas.width * drawScale
    const drawH = workingCanvas.height * drawScale
    const offsetX = outWidth / 2 + panX * outWidth - drawW / 2
    const offsetY = outHeight / 2 + panY * outHeight - drawH / 2

    const pxInOut = nx * outWidth
    const pyInOut = ny * outHeight
    const wx = (pxInOut - offsetX) / drawScale
    const wy = (pyInOut - offsetY) / drawScale
    const r = (brushSize / drawScale) * (outWidth / Math.max(1, rect.width))

    const wCtx = workingCanvas.getContext('2d')!
    wCtx.save()
    if (canvasTool === 'erase') {
      wCtx.globalCompositeOperation = 'destination-out'
      wCtx.beginPath()
      wCtx.arc(wx, wy, r, 0, Math.PI * 2)
      wCtx.fill()
    } else if (canvasTool === 'restore') {
      wCtx.beginPath()
      wCtx.arc(wx, wy, r, 0, Math.PI * 2)
      wCtx.clip()
      wCtx.drawImage(originalCanvas, 0, 0)
    }
    wCtx.restore()
    setMaskRevision((rev) => rev + 1)
  }

  // Download Single Edited Photo
  const downloadEditedPhoto = async () => {
    if (!workingCanvas || !photoFile) return
    try {
      const out = document.createElement('canvas')
      renderCompositeToCanvas(out, false)
      const ext = getExtensionForImageFormat(exportFormat)
      const blob = await encodeCanvasToFormatBlob(out, exportFormat, exportQuality)
      const base = photoOutputName.trim() || `${stripExtension(photoFile.name)}_vellum`
      downloadBlob(blob, `${base}.${ext}`)
      notify('success', 'Photo downloaded', `${out.width} × ${out.height} px (${formatBytes(blob.size)})`)
    } catch (e) {
      notify('error', 'Download failed', String(e))
    }
  }

  const downloadFaviconPack = async () => {
    if (!workingCanvas || !photoFile) return
    try {
      const out = document.createElement('canvas')
      renderCompositeToCanvas(out, false)
      const zip = await generateFaviconPackZip(out)
      downloadBlob(zip, `${stripExtension(photoFile.name)}_favicon_pack.zip`)
      notify('success', 'Favicon & App Icon Pack downloaded', 'Includes favicon.ico + 16/32/48/180/192/512 PNGs.')
    } catch (e) {
      notify('error', 'Icon pack failed', String(e))
    }
  }

  // Download Printable Passport Sheet (JPG or exact-scale PDF)
  const downloadPassportSheet = async (format: 'jpg' | 'pdf') => {
    if (!workingCanvas || !photoFile) return
    const single = document.createElement('canvas')
    renderCompositeToCanvas(single, false)
    const preset = PASSPORT_PRESETS.find((p) => p.id === activePresetId)
    const photoWidthMm = preset ? preset.widthMm : (outWidth / 300) * 25.4
    const photoHeightMm = preset ? preset.heightMm : (outHeight / 300) * 25.4

    const { canvas: sheet, placed, sheetWidthMm, sheetHeightMm } = generatePassportPrintSheet(single, {
      photoWidthMm,
      photoHeightMm,
      sheetSize,
      showCutLines,
      copies: sheetCopies > 0 ? sheetCopies : undefined,
      dpi: sheetDpi,
    })

    if (format === 'pdf') {
      const pdfBytes = await generatePassportSheetPdfBytes(sheet, sheetWidthMm, sheetHeightMm)
      downloadBlob(
        new Blob([pdfBytes.slice()], { type: 'application/pdf' }),
        `${stripExtension(photoFile.name)}_passport_${sheetSize}_${sheetDpi}dpi.pdf`,
      )
      notify('success', `Printable ${sheetSize} PDF downloaded`, `${placed} photo(s) at ${sheetDpi} DPI (exact print scale).`)
      return
    }

    sheet.toBlob(
      (blob) => {
        if (!blob) {
          notify(
            'error',
            'Could not encode printable sheet',
            'The selected DPI may exceed browser canvas memory limits. Try 300 DPI or a smaller sheet.',
          )
          return
        }
        downloadBlob(blob, `${stripExtension(photoFile.name)}_passport_${sheetSize}_${sheetDpi}dpi.jpg`)
        notify('success', `Printable ${sheetSize} JPG downloaded`, `${placed} photo(s) at ${sheetDpi} DPI.`)
      },
      'image/jpeg',
      0.96,
    )
  }

  // ---------------- BATCH CONVERTER HANDLERS ----------------
  const addBatchFiles = useCallback(
    async (files: File[]) => {
      const imgs = files.filter(isSupportedImageFile)
      if (!imgs.length) return
      setBatchBusy(true)
      try {
        const items = await Promise.all(
          imgs.map(async (file) => {
            const lower = file.name.toLowerCase()
            let previewUrl = ''
            if (lower.endsWith('.heic') || lower.endsWith('.heif') || lower.endsWith('.tif') || lower.endsWith('.tiff')) {
              const canvas = await decodeAnyImageToCanvas(file, { maxDimension: 600 })
              previewUrl = canvas.toDataURL('image/jpeg', 0.8)
            } else {
              previewUrl = await readFileAsDataUrl(file)
            }
            return { id: uid('b'), file, previewUrl }
          }),
        )
        setBatchFiles((prev) => [...prev, ...items])
      } catch (e) {
        notify('error', 'Failed to read some images', String(e))
      } finally {
        setBatchBusy(false)
      }
    },
    [notify],
  )

  useEffect(() => {
    if (!handoff) return
    queueMicrotask(() => {
      if (activeTool === 'photo-studio' && handoff.file) {
        void loadPhoto(handoff.file)
        if (handoff.photoMode === 'passport') {
          setPanelTab('background')
          setShowGuides(true)
        }
      } else if (activeTool === 'photo-convert' && handoff.files?.length) {
        void addBatchFiles(handoff.files)
      }
      onConsumeHandoff()
    })
  }, [handoff, activeTool, loadPhoto, addBatchFiles, onConsumeHandoff])

  const runBatchConvert = async () => {
    if (!batchFiles.length) return
    setBatchBusy(true)
    try {
      const updated = await Promise.all(
        batchFiles.map(async (item) => {
          const converted = await convertImageFile(item.file, {
            format: batchFormat,
            quality: batchQuality,
            width: batchMaxW ? Number(batchMaxW) : undefined,
            height: batchMaxH ? Number(batchMaxH) : undefined,
            maintainAspect: true,
            svgScale: batchSvgScale,
            watermarkText: batchWatermarkText.trim() || undefined,
          })
          return { ...item, converted }
        }),
      )
      setBatchFiles(updated)
      notify('success', `Converted ${updated.length} image(s)`, 'Download individually or all as ZIP.')
    } catch (e) {
      notify('error', 'Batch conversion failed', String(e))
    } finally {
      setBatchBusy(false)
    }
  }

  const downloadBatchZip = async () => {
    const zip = new JSZip()
    const usedNames = new Set<string>()
    const ext = getExtensionForImageFormat(batchFormat)
    const prefix = batchRenamePrefix.trim()
    batchFiles.forEach((item, idx) => {
      if (item.converted) {
        const base = prefix
          ? `${prefix}_${String(idx + 1).padStart(2, '0')}`
          : stripExtension(item.file.name)
        let outName = `${base}.${ext}`
        let dup = 2
        while (usedNames.has(outName.toLowerCase())) {
          outName = `${base}_${dup++}.${ext}`
        }
        usedNames.add(outName.toLowerCase())
        zip.file(outName, item.converted.blob)
      }
    })
    const blob = await zip.generateAsync({ type: 'blob' })
    downloadBlob(blob, `vellum_converted_images.zip`)
  }

  return (
    <div className="mx-auto max-w-7xl px-4 pb-16 pt-6 sm:px-6">
      {/* Sub-navigation Apple-style gliding pills */}
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex items-center gap-0.5 rounded-full border border-slate-200/90 bg-slate-100/85 p-1 shadow-inner dark:border-slate-800 dark:bg-slate-900/90">
          {(
            [
              { id: 'photo-studio' as StudioToolId, label: 'Photo & Passport Editor', icon: UserSquare2 },
              { id: 'photo-convert' as StudioToolId, label: 'Batch Format Converter', icon: Layers },
            ]
          ).map((tab) => {
            const Icon = tab.icon
            const active = activeTool === tab.id
            return (
              <button
                key={tab.id}
                onClick={() => onChangeTool(tab.id)}
                className={`relative flex items-center gap-1.5 whitespace-nowrap rounded-full px-4 py-2 text-xs font-semibold transition-colors ${
                  active
                    ? 'text-white'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="photo-suite-pill"
                    transition={{ type: 'spring', stiffness: 420, damping: 32, mass: 0.8 }}
                    className="absolute inset-0 rounded-full bg-emerald-600 shadow-xs"
                  />
                )}
                <Icon className="relative z-10 h-3.5 w-3.5" />
                <span className="relative z-10">{tab.label}</span>
              </button>
            )
          })}
        </div>

        {aiProgress && (
          <div className="flex items-center gap-2 rounded-full bg-emerald-50 px-3.5 py-1.5 text-xs font-semibold text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
            {aiProgress}
          </div>
        )}
      </div>

      {/* ==================== 1. PHOTO & PASSPORT EDITOR ==================== */}
      {activeTool === 'photo-studio' && (
        <div>
          {!photoFile ? (
            <div className="space-y-3">
              <DropZone
                accept={ACCEPTED_IMAGE_EXTENSIONS}
                accent="emerald"
                onFiles={(files) => void loadPhoto(files[0])}
                title="Drop any photo or press Ctrl+V to paste from clipboard"
                subtitle="Supports PNG, JPG, HEIC, SVG, TIFF, WebP, BMP, AVIF. Remove & replace backgrounds, crop passport sizes, and print sheets."
              />
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-white px-4 py-3 text-xs dark:border-slate-800 dark:bg-slate-900">
                <div className="flex flex-wrap items-center gap-3 text-slate-600 dark:text-slate-300">
                  <span className="font-semibold text-emerald-600 dark:text-emerald-400">✓ Instant offline BG removal</span>
                  <span>• Passport 300/600 DPI PDF sheets</span>
                  <span>• Deep Cutout downloads model from CDN on first use</span>
                </div>
                <button
                  onClick={async () => {
                    const sample = await generateSamplePhotoFile()
                    void loadPhoto(sample)
                  }}
                  className="rounded-xl bg-emerald-50 px-3 py-1.5 font-semibold text-emerald-700 hover:bg-emerald-100 dark:bg-emerald-950/60 dark:text-emerald-300 dark:hover:bg-emerald-900/60"
                >
                  Try with Sample Portrait
                </button>
              </div>
            </div>
          ) : (
            <div className="grid gap-6 lg:grid-cols-12">
              {/* Left: Live Canvas Stage */}
              <div className="space-y-4 lg:col-span-7">
                {/* Quick Canvas Toolbar */}
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-white px-3.5 py-2.5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
                  <div className="flex flex-wrap items-center gap-1">
                    <button
                      onClick={() => setRotation((r) => (r - 90) % 360)}
                      className="rounded-lg p-2 text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
                      title="Rotate Left"
                    >
                      <RotateCcw className="h-4 w-4" />
                    </button>
                    <button
                      onClick={undoPhotoEdit}
                      disabled={historyCounts.undo === 0}
                      className="rounded-lg p-2 text-slate-600 hover:bg-slate-100 disabled:opacity-35 dark:text-slate-300 dark:hover:bg-slate-800"
                      title="Undo (Ctrl+Z)"
                    >
                      <Undo2 className="h-4 w-4" />
                    </button>
                    <button
                      onClick={redoPhotoEdit}
                      disabled={historyCounts.redo === 0}
                      className="rounded-lg p-2 text-slate-600 hover:bg-slate-100 disabled:opacity-35 dark:text-slate-300 dark:hover:bg-slate-800"
                      title="Redo (Ctrl+Y)"
                    >
                      <Redo2 className="h-4 w-4" />
                    </button>
                    <button
                      onClick={() => setRotation((r) => (r + 90) % 360)}
                      className="rounded-lg p-2 text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
                      title="Rotate Right"
                    >
                      <RotateCw className="h-4 w-4" />
                    </button>
                    <button
                      onClick={() => setFlipH((f) => !f)}
                      className={`rounded-lg p-2 ${flipH ? 'bg-emerald-600 text-white' : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'}`}
                      title="Flip Horizontal"
                    >
                      <FlipHorizontal className="h-4 w-4" />
                    </button>
                    <button
                      onClick={() => setFlipV((f) => !f)}
                      className={`rounded-lg p-2 ${flipV ? 'bg-emerald-600 text-white' : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'}`}
                      title="Flip Vertical"
                    >
                      <FlipVertical className="h-4 w-4" />
                    </button>
                    <div className="mx-1 h-5 w-px bg-slate-200 dark:bg-slate-700" />
                    <button
                      onClick={() => setShowGuides((g) => !g)}
                      className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold ${
                        showGuides
                          ? 'bg-indigo-600 text-white'
                          : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                      }`}
                    >
                      Passport Guides
                    </button>
                    <button
                      onMouseDown={() => setComparingOriginal(true)}
                      onMouseUp={() => setComparingOriginal(false)}
                      onMouseLeave={() => setComparingOriginal(false)}
                      className={`flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold select-none ${
                        comparingOriginal
                          ? 'bg-amber-500 text-white'
                          : 'bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
                      }`}
                      title="Press and hold to compare with original photo"
                    >
                      <Eye className="h-3.5 w-3.5" />
                      Hold to Compare
                    </button>
                  </div>

                  <div className="flex items-center gap-2 text-xs">
                    <span className="font-mono font-semibold text-slate-500">
                      {outWidth} × {outHeight} px
                    </span>
                    <button
                      onClick={() => {
                        setPhotoFile(null)
                        setOriginalCanvas(null)
                        setWorkingCanvas(null)
                        undoStackRef.current = []
                        redoStackRef.current = []
                        setHistoryCounts({ undo: 0, redo: 0 })
                        setExifInfo(null)
                        setPaletteColors([])
                      }}
                      className="rounded-lg border border-slate-200 px-2.5 py-1 font-semibold hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
                    >
                      New Photo
                    </button>
                  </div>
                </div>

                {/* Live Canvas Viewport */}
                <div className="flex min-h-[440px] items-center justify-center overflow-hidden rounded-3xl border border-slate-200 bg-checkerboard p-6 shadow-inner dark:border-slate-800">
                  <canvas
                    ref={previewCanvasRef}
                    onMouseDown={(e) => {
                      isPointerDownRef.current = true
                      if (canvasTool === 'erase' || canvasTool === 'restore') {
                        pushCanvasSnapshot(workingCanvas)
                      }
                      applyBrushAtEvent(e)
                    }}
                    onMouseMove={(e) => {
                      if (isPointerDownRef.current) applyBrushAtEvent(e)
                    }}
                    onMouseUp={() => {
                      isPointerDownRef.current = false
                    }}
                    onMouseLeave={() => {
                      isPointerDownRef.current = false
                    }}
                    className={`max-h-[520px] max-w-full rounded-lg shadow-2xl ring-1 ring-slate-900/10 ${
                      canvasTool === 'eyedropper' || canvasTool === 'erase' || canvasTool === 'restore'
                        ? 'cursor-crosshair'
                        : 'cursor-default'
                    }`}
                  />
                </div>

                {/* Framing Zoom & Pan Sliders */}
                <div className="grid gap-3 rounded-2xl border border-slate-200 bg-white p-4 text-xs dark:border-slate-800 dark:bg-slate-900 sm:grid-cols-3">
                  <label className="block">
                    <span className="mb-1 flex justify-between font-semibold">
                      <span>Zoom</span>
                      <span>{Math.round(zoom * 100)}%</span>
                    </span>
                    <input
                      type="range"
                      min={0.5}
                      max={2.5}
                      step={0.02}
                      value={zoom}
                      onChange={(e) => setZoom(Number(e.target.value))}
                      className="w-full accent-emerald-600"
                    />
                  </label>
                  <label className="block">
                    <span className="mb-1 flex justify-between font-semibold">
                      <span>Position X</span>
                      <span>{Math.round(panX * 100)}%</span>
                    </span>
                    <input
                      type="range"
                      min={-0.5}
                      max={0.5}
                      step={0.01}
                      value={panX}
                      onChange={(e) => setPanX(Number(e.target.value))}
                      className="w-full accent-emerald-600"
                    />
                  </label>
                  <label className="block">
                    <span className="mb-1 flex justify-between font-semibold">
                      <span>Position Y</span>
                      <span>{Math.round(panY * 100)}%</span>
                    </span>
                    <input
                      type="range"
                      min={-0.5}
                      max={0.5}
                      step={0.01}
                      value={panY}
                      onChange={(e) => setPanY(Number(e.target.value))}
                      className="w-full accent-emerald-600"
                    />
                  </label>
                </div>

                {/* Color Palette Extractor + EXIF Privacy Inspector */}
                <div className="grid gap-3 sm:grid-cols-2">
                  {paletteColors.length > 0 && (
                    <div className="rounded-2xl border border-slate-200 bg-white p-3.5 text-xs shadow-xs dark:border-slate-800 dark:bg-slate-900">
                      <span className="mb-2 block text-[11px] font-bold uppercase tracking-wider text-slate-400">
                        Extracted Color Palette (Click to copy)
                      </span>
                      <div className="flex flex-wrap gap-1.5">
                        {paletteColors.map((hex) => (
                          <button
                            key={hex}
                            onClick={() => {
                              void navigator.clipboard.writeText(hex)
                              notify('info', `Copied ${hex}`)
                            }}
                            title={`Copy ${hex}`}
                            className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 font-mono text-[11px] font-semibold hover:border-indigo-400 dark:border-slate-700 dark:bg-slate-800"
                          >
                            <span
                              className="h-3.5 w-3.5 rounded-full border border-slate-300 dark:border-slate-600"
                              style={{ backgroundColor: hex }}
                            />
                            {hex}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="rounded-2xl border border-slate-200 bg-white p-3.5 text-xs shadow-xs dark:border-slate-800 dark:bg-slate-900">
                    <div className="mb-2 flex items-center justify-between gap-2">
                      <span className="flex items-center gap-1 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                        <ShieldCheck className="h-3.5 w-3.5 text-emerald-500" /> EXIF &amp; Privacy
                      </span>
                      <button
                        onClick={() => void downloadEditedPhoto()}
                        className="rounded-lg bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-100 dark:bg-emerald-950/60 dark:text-emerald-300 dark:hover:bg-emerald-900/60"
                      >
                        Strip EXIF &amp; Save
                      </button>
                    </div>
                    {exifInfo?.hasExif ? (
                      <div className="space-y-1 text-[11px] text-slate-600 dark:text-slate-300">
                        {exifInfo.hasGps && (
                          <p className="font-semibold text-amber-600 dark:text-amber-400">
                            GPS location metadata detected! Exporting strips all GPS &amp; EXIF tags.
                          </p>
                        )}
                        {exifInfo.tags.slice(0, 4).map((t) => (
                          <p key={t.label} className="truncate">
                            <span className="font-semibold text-slate-500">{t.label}:</span> {t.value}
                          </p>
                        ))}
                      </div>
                    ) : (
                      <p className="text-[11px] text-slate-500">
                        No EXIF camera/GPS metadata detected. All downloads automatically strip hidden metadata.
                      </p>
                    )}
                  </div>
                </div>
              </div>

              {/* Right: Studio Inspector Panel */}
              <div className="space-y-4 lg:col-span-5">
                <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
                  {/* Panel Tabs */}
                  <div className="grid grid-cols-5 gap-1 rounded-full bg-slate-100 p-1 text-xs font-semibold dark:bg-slate-800">
                    {(
                      [
                        { id: 'background', label: 'BG', icon: Palette },
                        { id: 'resize', label: 'Size', icon: UserSquare2 },
                        { id: 'adjust', label: 'Adjust', icon: Sliders },
                        { id: 'watermark', label: 'Mark', icon: Stamp },
                        { id: 'sheet', label: 'Sheet', icon: Grid2x2 },
                      ] as const
                    ).map((t) => {
                      const Icon = t.icon
                      return (
                        <button
                          key={t.id}
                          onClick={() => setPanelTab(t.id)}
                          className={`relative flex items-center justify-center gap-1 rounded-full py-2 transition-colors ${
                            panelTab === t.id
                              ? 'text-slate-900 dark:text-white'
                              : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-white'
                          }`}
                        >
                          {panelTab === t.id && (
                            <motion.span
                              layoutId="photo-panel-pill"
                              transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                              className="absolute inset-0 rounded-full bg-white shadow-xs dark:bg-slate-700"
                            />
                          )}
                          <Icon className="relative z-10 h-3.5 w-3.5" />
                          <span className="relative z-10 hidden sm:inline">{t.label}</span>
                        </button>
                      )
                    })}
                  </div>

                  {/* TAB 1: BACKGROUND REMOVER & REPLACER */}
                  {panelTab === 'background' && (
                    <div className="mt-4 space-y-4 text-xs">
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          onClick={() => runSmartRemoveBg()}
                          className="flex items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 px-3 py-2.5 font-semibold text-white shadow-xs hover:opacity-95"
                        >
                          <Wand2 className="h-4 w-4" />
                          Remove Background
                        </button>
                        <button
                          disabled={!!aiProgress}
                          onClick={() => void runAiRemoveBg()}
                          title="Uses downloadable segmentation weights for complex backgrounds"
                          className="flex items-center justify-center gap-1.5 rounded-xl bg-slate-900 px-3 py-2.5 font-semibold text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-slate-700 dark:hover:bg-slate-600"
                        >
                          <Scissors className="h-4 w-4" />
                          Deep Cutout
                        </button>
                      </div>

                      {/* Smart Remove Sensitivity */}
                      <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/40">
                        <div className="mb-2 flex items-center justify-between">
                          <span className="font-semibold text-slate-700 dark:text-slate-200">
                            Instant Remove Controls
                          </span>
                          <button
                            onClick={() => setCanvasTool(canvasTool === 'eyedropper' ? 'move' : 'eyedropper')}
                            className={`flex items-center gap-1 rounded-lg px-2 py-1 font-semibold ${
                              canvasTool === 'eyedropper'
                                ? 'bg-indigo-600 text-white'
                                : 'bg-white text-slate-700 ring-1 ring-slate-200 dark:bg-slate-800 dark:text-slate-200 dark:ring-slate-700'
                            }`}
                          >
                            <Pipette className="h-3 w-3" /> Click BG Color
                          </button>
                        </div>
                        <div className="grid grid-cols-2 gap-3">
                          <label>
                            <span className="flex justify-between text-[11px] text-slate-500">
                              <span>Tolerance</span>
                              <span>{tolerance}</span>
                            </span>
                            <input
                              type="range"
                              min={8}
                              max={95}
                              value={tolerance}
                              onChange={(e) => setTolerance(Number(e.target.value))}
                              className="w-full accent-emerald-600"
                            />
                          </label>
                          <label>
                            <span className="flex justify-between text-[11px] text-slate-500">
                              <span>Edge Feather</span>
                              <span>{feather}</span>
                            </span>
                            <input
                              type="range"
                              min={0}
                              max={35}
                              value={feather}
                              onChange={(e) => setFeather(Number(e.target.value))}
                              className="w-full accent-emerald-600"
                            />
                          </label>
                        </div>
                      </div>

                      {/* Background Color Swatches (White, Passport Blue, etc.) */}
                      <div>
                        <div className="mb-2 flex items-center justify-between">
                          <span className="font-semibold text-slate-700 dark:text-slate-200">
                            Passport & Studio Background Color
                          </span>
                          {bgRemoved && (
                            <button
                              onClick={resetBackground}
                              className="text-[11px] font-semibold text-rose-600 hover:underline"
                            >
                              Restore Original BG
                            </button>
                          )}
                        </div>
                        <div className="grid grid-cols-5 gap-2">
                          {BACKGROUND_SWATCHES.map((sw) => (
                            <button
                              key={sw.name}
                              onClick={() => setBgColor(sw.value)}
                              title={sw.name}
                              className={`flex flex-col items-center gap-1 rounded-xl border p-1.5 transition ${
                                bgColor === sw.value
                                  ? 'border-emerald-500 ring-2 ring-emerald-500/25'
                                  : 'border-slate-200 hover:border-slate-300 dark:border-slate-700'
                              }`}
                            >
                              <span
                                className={`h-6 w-full rounded-md border border-slate-200 ${
                                  sw.value === 'transparent' ? 'bg-checkerboard' : ''
                                }`}
                                style={sw.value !== 'transparent' ? { backgroundColor: sw.value } : undefined}
                              />
                              <span className="w-full truncate text-center text-[10px] font-medium">
                                {sw.name.split(' ')[0]}
                              </span>
                            </button>
                          ))}
                          <label
                            title="Custom color"
                            className="flex cursor-pointer flex-col items-center gap-1 rounded-xl border border-slate-200 p-1.5 dark:border-slate-700"
                          >
                            <SmoothColorPicker
                              value={bgColor === 'transparent' ? '#ffffff' : bgColor}
                              onChange={setBgColor}
                              className="h-6 w-full cursor-pointer rounded border-0 bg-transparent p-0"
                            />
                            <span className="text-[10px] font-medium">Custom</span>
                          </label>
                        </div>
                      </div>

                      {/* Manual Refine Brush */}
                      <div className="rounded-xl border border-slate-200 p-3 dark:border-slate-800">
                        <span className="mb-2 block font-semibold text-slate-700 dark:text-slate-200">
                          Refine Cutout Brush (Draw on Photo)
                        </span>
                        <div className="flex items-center gap-2">
                          <button
                            onClick={() => setCanvasTool(canvasTool === 'erase' ? 'move' : 'erase')}
                            className={`flex flex-1 items-center justify-center gap-1.5 rounded-lg py-1.5 font-semibold ${
                              canvasTool === 'erase'
                                ? 'bg-rose-600 text-white'
                                : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200'
                            }`}
                          >
                            <Eraser className="h-3.5 w-3.5" /> Erase BG
                          </button>
                          <button
                            onClick={() => setCanvasTool(canvasTool === 'restore' ? 'move' : 'restore')}
                            className={`flex flex-1 items-center justify-center gap-1.5 rounded-lg py-1.5 font-semibold ${
                              canvasTool === 'restore'
                                ? 'bg-emerald-600 text-white'
                                : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200'
                            }`}
                          >
                            <Brush className="h-3.5 w-3.5" /> Restore
                          </button>
                        </div>
                        {(canvasTool === 'erase' || canvasTool === 'restore') && (
                          <label className="mt-2.5 block">
                            <span className="flex justify-between text-[11px] text-slate-500">
                              <span>Brush Size</span>
                              <span>{brushSize} px</span>
                            </span>
                            <input
                              type="range"
                              min={6}
                              max={80}
                              value={brushSize}
                              onChange={(e) => setBrushSize(Number(e.target.value))}
                              className="w-full accent-emerald-600"
                            />
                          </label>
                        )}
                      </div>
                    </div>
                  )}

                  {/* TAB 2: RESIZE & PASSPORT PRESETS */}
                  {panelTab === 'resize' && (
                    <div className="mt-4 space-y-4 text-xs">
                      <div>
                        <span className="mb-2 block font-semibold text-slate-700 dark:text-slate-200">
                          Exact Pixel Dimensions
                        </span>
                        <div className="flex items-center gap-2">
                          <div className="flex-1">
                            <label className="text-[10px] text-slate-500">Width (px)</label>
                            <input
                              type="number"
                              min={16}
                              max={6000}
                              value={outWidth}
                              onChange={(e) => {
                                const v = Math.max(16, Number(e.target.value))
                                setOutWidth(v)
                                setActivePresetId('custom')
                                if (lockAspect && natW > 0) {
                                  setOutHeight(Math.round((v / natW) * natH))
                                }
                              }}
                              className="mt-0.5 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-mono dark:border-slate-700 dark:bg-slate-800"
                            />
                          </div>
                          <button
                            onClick={() => setLockAspect((l) => !l)}
                            className={`mt-4 rounded-xl border p-2 ${
                              lockAspect
                                ? 'border-emerald-300 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/60'
                                : 'border-slate-200 text-slate-400 dark:border-slate-700'
                            }`}
                            title="Lock aspect ratio"
                          >
                            {lockAspect ? <Lock className="h-4 w-4" /> : <Unlock className="h-4 w-4" />}
                          </button>
                          <div className="flex-1">
                            <label className="text-[10px] text-slate-500">Height (px)</label>
                            <input
                              type="number"
                              min={16}
                              max={6000}
                              value={outHeight}
                              onChange={(e) => {
                                const v = Math.max(16, Number(e.target.value))
                                setOutHeight(v)
                                setActivePresetId('custom')
                                if (lockAspect && natH > 0) {
                                  setOutWidth(Math.round((v / natH) * natW))
                                }
                              }}
                              className="mt-0.5 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-mono dark:border-slate-700 dark:bg-slate-800"
                            />
                          </div>
                        </div>
                      </div>

                      <div>
                        <span className="mb-2 block font-semibold text-slate-700 dark:text-slate-200">
                          Passport, Visa & Social Presets (300 DPI)
                        </span>
                        <div className="grid max-h-64 grid-cols-1 gap-1.5 overflow-y-auto pr-1">
                          {PASSPORT_PRESETS.map((p) => (
                            <button
                              key={p.id}
                              onClick={() => applyPreset(p.id)}
                              className={`flex items-center justify-between rounded-xl border px-3 py-2 text-left transition ${
                                activePresetId === p.id
                                  ? 'border-emerald-500 bg-emerald-50/70 dark:bg-emerald-950/40'
                                  : 'border-slate-200 hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800/60'
                              }`}
                            >
                              <div>
                                <p className="font-semibold text-slate-800 dark:text-slate-100">{p.name}</p>
                                <p className="text-[11px] text-slate-500">
                                  {p.widthPx300} × {p.heightPx300} px
                                </p>
                              </div>
                              <span
                                className="h-4 w-4 rounded-full border border-slate-300"
                                style={{ backgroundColor: p.recommendedBg }}
                                title={`Recommended BG: ${p.recommendedBg}`}
                              />
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                  )}

                  {/* TAB 3: ADJUSTMENTS & FILTERS */}
                  {panelTab === 'adjust' && (
                    <div className="mt-4 space-y-3 text-xs">
                      {[
                        { label: 'Brightness', val: brightness, set: setBrightness, min: 40, max: 180, unit: '%' },
                        { label: 'Contrast', val: contrast, set: setContrast, min: 40, max: 180, unit: '%' },
                        { label: 'Saturation', val: saturation, set: setSaturation, min: 0, max: 200, unit: '%' },
                        { label: 'Blur', val: blur, set: setBlur, min: 0, max: 12, unit: 'px' },
                        { label: 'Grayscale', val: grayscale, set: setGrayscale, min: 0, max: 100, unit: '%' },
                        { label: 'Sepia', val: sepia, set: setSepia, min: 0, max: 100, unit: '%' },
                        { label: 'Corner Radius (50% = Circle)', val: cornerRadiusPct, set: setCornerRadiusPct, min: 0, max: 50, unit: '%' },
                      ].map((adj) => (
                        <label key={adj.label} className="block">
                          <span className="mb-1 flex justify-between font-semibold">
                            <span>{adj.label}</span>
                            <span>
                              {adj.val}
                              {adj.unit}
                            </span>
                          </span>
                          <input
                            type="range"
                            min={adj.min}
                            max={adj.max}
                            value={adj.val}
                            onChange={(e) => adj.set(Number(e.target.value))}
                            className="w-full accent-emerald-600"
                          />
                        </label>
                      ))}
                      <button
                        onClick={() => {
                          setBrightness(100)
                          setContrast(100)
                          setSaturation(100)
                          setBlur(0)
                          setGrayscale(0)
                          setSepia(0)
                        }}
                        className="w-full rounded-xl border border-slate-200 py-2 font-semibold hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
                      >
                        Reset Adjustments
                      </button>
                    </div>
                  )}

                  {/* TAB 4: IMAGE / TEXT WATERMARK */}
                  {panelTab === 'watermark' && (
                    <div className="mt-4 space-y-3.5 text-xs">
                      <label className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 font-semibold dark:border-slate-700 dark:bg-slate-800/60">
                        <span>Enable Photo Watermark</span>
                        <input
                          type="checkbox"
                          checked={wmEnabled}
                          onChange={(e) => setWmEnabled(e.target.checked)}
                          className="h-4 w-4 accent-emerald-600"
                        />
                      </label>

                      <div>
                        <span className="mb-1 block font-semibold">Watermark Text</span>
                        <input
                          value={wmText}
                          onChange={(e) => {
                            setWmText(e.target.value)
                            setWmEnabled(true)
                          }}
                          placeholder="e.g. © Your Brand"
                          className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 dark:border-slate-700 dark:bg-slate-800"
                        />
                      </div>

                      <div className="grid grid-cols-3 gap-1.5">
                        {(
                          [
                            { id: 'bottom-right', label: 'Corner' },
                            { id: 'center', label: 'Diagonal' },
                            { id: 'tiled', label: 'Tiled Grid' },
                          ] as const
                        ).map((pos) => (
                          <button
                            key={pos.id}
                            onClick={() => {
                              setWmPosition(pos.id)
                              setWmEnabled(true)
                            }}
                            className={`rounded-xl py-2 font-semibold ${
                              wmPosition === pos.id
                                ? 'bg-emerald-600 text-white'
                                : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                            }`}
                          >
                            {pos.label}
                          </button>
                        ))}
                      </div>

                      <div className="grid grid-cols-3 gap-2">
                        <label>
                          <span className="mb-1 block font-semibold">Color</span>
                          <SmoothColorPicker
                            value={wmColor}
                            onChange={setWmColor}
                            className="h-8 w-full cursor-pointer rounded-lg border border-slate-200"
                          />
                        </label>
                        <label>
                          <span className="mb-1 block font-semibold">Size ({wmSizePct}%)</span>
                          <input
                            type="range"
                            min={2}
                            max={16}
                            value={wmSizePct}
                            onChange={(e) => setWmSizePct(Number(e.target.value))}
                            className="mt-2 w-full accent-emerald-600"
                          />
                        </label>
                        <label>
                          <span className="mb-1 block font-semibold">Opacity ({Math.round(wmOpacity * 100)}%)</span>
                          <input
                            type="range"
                            min={0.1}
                            max={1}
                            step={0.05}
                            value={wmOpacity}
                            onChange={(e) => setWmOpacity(Number(e.target.value))}
                            className="mt-2 w-full accent-emerald-600"
                          />
                        </label>
                      </div>

                      <div className="flex items-center justify-between gap-2 rounded-xl border border-dashed border-slate-300 p-3 dark:border-slate-700">
                        <label className="cursor-pointer font-semibold text-indigo-600 hover:underline dark:text-indigo-400">
                          {wmLogoImg ? 'Replace Logo PNG' : 'Or upload Logo PNG watermark'}
                          <input
                            type="file"
                            accept="image/*"
                            className="hidden"
                            onChange={async (e) => {
                              const f = e.target.files?.[0]
                              if (!f) return
                              const url = await readFileAsDataUrl(f)
                              const img = await loadImageElement(url)
                              setWmLogoImg(img)
                              setWmEnabled(true)
                              notify('success', 'Logo watermark applied')
                            }}
                          />
                        </label>
                        {wmLogoImg && (
                          <button
                            onClick={() => setWmLogoImg(null)}
                            className="text-[11px] font-semibold text-rose-600 hover:underline"
                          >
                            Use Text Instead
                          </button>
                        )}
                      </div>
                    </div>
                  )}

                  {/* TAB 5: PRINTABLE PASSPORT SHEET */}
                  {panelTab === 'sheet' && (
                    <div className="mt-4 space-y-4 text-xs">
                      <p className="leading-relaxed text-slate-500">
                        Tile your edited photo onto a print-ready sheet at exact millimeter scale.
                      </p>

                      <div>
                        <span className="mb-1.5 block font-semibold">Paper Size</span>
                        <div className="grid grid-cols-3 gap-1.5">
                          {(
                            [
                              { id: '4x6', label: '4 × 6 in' },
                              { id: '5x7', label: '5 × 7 in' },
                              { id: 'A4', label: 'A4 Sheet' },
                            ] as const
                          ).map((sz) => (
                            <button
                              key={sz.id}
                              onClick={() => setSheetSize(sz.id)}
                              className={`rounded-xl py-2 font-semibold ${
                                sheetSize === sz.id
                                  ? 'bg-emerald-600 text-white'
                                  : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                              }`}
                            >
                              {sz.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div>
                        <span className="mb-1.5 block font-semibold">Photos per Sheet</span>
                        <div className="flex flex-wrap items-center gap-1.5">
                          {[0, 2, 4, 6, 8, 12].map((cnt) => (
                            <button
                              key={cnt}
                              onClick={() => setSheetCopies(cnt)}
                              className={`rounded-xl px-3 py-1.5 font-semibold ${
                                sheetCopies === cnt
                                  ? 'bg-emerald-600 text-white'
                                  : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                              }`}
                            >
                              {cnt === 0 ? 'Auto Fill' : cnt}
                            </button>
                          ))}
                          <input
                            type="number"
                            min={1}
                            max={48}
                            value={sheetCopies || ''}
                            placeholder="Custom"
                            onChange={(e) => setSheetCopies(Math.max(0, Number(e.target.value)))}
                            className="w-20 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-mono dark:border-slate-700 dark:bg-slate-800"
                          />
                        </div>
                      </div>

                      <div>
                        <span className="mb-1.5 block font-semibold">Print Resolution (DPI)</span>
                        <div className="grid grid-cols-3 gap-1.5">
                          {([300, 450, 600] as const).map((dpi) => (
                            <button
                              key={dpi}
                              onClick={() => setSheetDpi(dpi)}
                              className={`rounded-xl py-2 font-semibold ${
                                sheetDpi === dpi
                                  ? 'bg-indigo-600 text-white'
                                  : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                              }`}
                            >
                              {dpi} DPI
                            </button>
                          ))}
                        </div>
                      </div>

                      <label className="flex items-center gap-2 font-semibold">
                        <input
                          type="checkbox"
                          checked={showCutLines}
                          onChange={(e) => setShowCutLines(e.target.checked)}
                          className="accent-emerald-600"
                        />
                        Include dashed cut guidelines
                      </label>

                      {/* Live Sheet Layout Preview */}
                      <div className="rounded-2xl border border-slate-200 bg-slate-100/80 p-3 dark:border-slate-800 dark:bg-slate-950/60">
                        <span className="mb-2 block text-[11px] font-bold uppercase tracking-wider text-slate-400">
                          Live Sheet Preview ({sheetSize}, {sheetDpi} DPI)
                        </span>
                        <div className="flex justify-center">
                          <canvas
                            ref={sheetPreviewRef}
                            className="max-h-48 max-w-full rounded border border-slate-300 bg-white shadow-sm"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <button
                          onClick={() => void downloadPassportSheet('jpg')}
                          className="flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 py-2.5 text-xs font-semibold text-white shadow-xs hover:bg-emerald-500"
                        >
                          <Download className="h-3.5 w-3.5" /> Download JPG
                        </button>
                        <button
                          onClick={() => void downloadPassportSheet('pdf')}
                          className="flex items-center justify-center gap-1.5 rounded-xl bg-rose-600 py-2.5 text-xs font-semibold text-white shadow-xs hover:bg-rose-500"
                        >
                          <Download className="h-3.5 w-3.5" /> Download PDF
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                {/* Export Card */}
                <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
                  <div className="grid grid-cols-2 gap-3 text-xs">
                    <label>
                      <span className="mb-1 block font-semibold">Output Format</span>
                      <select
                        value={exportFormat}
                        onChange={(e) => setExportFormat(e.target.value as ImageOutputFormat)}
                        className="w-full rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2 font-semibold dark:border-slate-700 dark:bg-slate-800"
                      >
                        <option value="image/png">PNG (Lossless / Transparent)</option>
                        <option value="image/jpeg">JPEG (Passport / Web)</option>
                        <option value="image/webp">WebP (Compact)</option>
                        <option value="image/avif">AVIF (Next-Gen)</option>
                        <option value="image/bmp">BMP (Bitmap)</option>
                        <option value="image/x-icon">ICO (Favicon 16/32/48)</option>
                      </select>
                    </label>
                    <label>
                      <span className="mb-1 flex justify-between font-semibold">
                        <span>Quality</span>
                        <span>{Math.round(exportQuality * 100)}%</span>
                      </span>
                      <input
                        type="range"
                        min={0.5}
                        max={1}
                        step={0.02}
                        value={exportQuality}
                        onChange={(e) => setExportQuality(Number(e.target.value))}
                        className="mt-2 w-full accent-emerald-600"
                      />
                    </label>
                  </div>
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-1.5">
                      <span className="text-[11px] font-semibold text-slate-400">Filename:</span>
                      <input
                        value={photoOutputName}
                        onChange={(e) => setPhotoOutputName(e.target.value)}
                        className="w-40 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-xs font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                      />
                    </div>
                    {estimatedBytes !== null && photoFile && (
                      <div className="flex items-center gap-1.5 rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-semibold dark:bg-slate-800">
                        <span className="text-slate-500">
                          {formatBytes(photoFile.size)} -&gt; {formatBytes(estimatedBytes)}
                        </span>
                        <span
                          className={
                            estimatedBytes <= photoFile.size
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-amber-600 dark:text-amber-400'
                          }
                        >
                          {estimatedBytes <= photoFile.size
                            ? `(-${Math.round((1 - estimatedBytes / photoFile.size) * 100)}%)`
                            : `(+${Math.round((estimatedBytes / photoFile.size - 1) * 100)}%)`}
                        </span>
                      </div>
                    )}
                  </div>
                  <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-3">
                    <button
                      onClick={() => void downloadEditedPhoto()}
                      className="flex items-center justify-center gap-2 rounded-xl bg-emerald-600 py-3 text-sm font-semibold text-white shadow-sm hover:bg-emerald-500 sm:col-span-2"
                    >
                      <Download className="h-4 w-4" />
                      Download {estimatedBytes ? `(~${formatBytes(estimatedBytes)})` : ''}
                    </button>
                    <button
                      onClick={() => void downloadFaviconPack()}
                      title="Download favicon.ico + 16, 32, 48, 180, 192, 512 PNG icon pack"
                      className="flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 py-3 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                    >
                      <Download className="h-3.5 w-3.5" />
                      Icon Pack
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ==================== 2. BATCH FORMAT CONVERTER & RESIZER ==================== */}
      {activeTool === 'photo-convert' && (
        <div className="space-y-5">
          <DropZone
            accept={ACCEPTED_IMAGE_EXTENSIONS}
            multiple
            compact={batchFiles.length > 0}
            accent="emerald"
            onFiles={(files) => void addBatchFiles(files)}
            title="Drop photos (HEIC, SVG, TIFF, PNG, JPG, WebP, BMP, AVIF, GIF)"
            subtitle="Convert iPhone HEIC, rasterize SVG, decode TIFF, or batch convert to PNG, JPEG, WebP, AVIF, BMP, or ICO."
          />

          {batchFiles.length > 0 && (
            <>
              <div className="flex flex-wrap items-end justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-4 text-xs dark:border-slate-800 dark:bg-slate-900">
                <div className="flex flex-wrap items-end gap-3">
                  <label>
                    <span className="mb-1 block font-semibold">Target Format</span>
                    <select
                      value={batchFormat}
                      onChange={(e) => setBatchFormat(e.target.value as ImageOutputFormat)}
                      className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-semibold dark:border-slate-700 dark:bg-slate-800"
                    >
                      <option value="image/webp">WebP</option>
                      <option value="image/jpeg">JPEG</option>
                      <option value="image/png">PNG</option>
                      <option value="image/avif">AVIF</option>
                      <option value="image/bmp">BMP</option>
                      <option value="image/x-icon">ICO (Favicon)</option>
                    </select>
                  </label>
                  <label>
                    <span className="mb-1 block font-semibold">SVG Scale</span>
                    <select
                      value={batchSvgScale}
                      onChange={(e) => setBatchSvgScale(Number(e.target.value))}
                      className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2 font-semibold dark:border-slate-700 dark:bg-slate-800"
                    >
                      <option value={1}>1×</option>
                      <option value={2}>2×</option>
                      <option value={4}>4×</option>
                    </select>
                  </label>
                  <label>
                    <span className="mb-1 block font-semibold">Quality ({Math.round(batchQuality * 100)}%)</span>
                    <input
                      type="range"
                      min={0.4}
                      max={1}
                      step={0.05}
                      value={batchQuality}
                      onChange={(e) => setBatchQuality(Number(e.target.value))}
                      className="w-28 accent-emerald-600"
                    />
                  </label>
                  <label>
                    <span className="mb-1 block font-semibold">Max Width (px)</span>
                    <input
                      type="number"
                      placeholder="Original"
                      value={batchMaxW}
                      onChange={(e) => setBatchMaxW(e.target.value)}
                      className="w-24 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2 font-mono dark:border-slate-700 dark:bg-slate-800"
                    />
                  </label>
                  <label>
                    <span className="mb-1 block font-semibold">Max Height (px)</span>
                    <input
                      type="number"
                      placeholder="Original"
                      value={batchMaxH}
                      onChange={(e) => setBatchMaxH(e.target.value)}
                      className="w-24 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2 font-mono dark:border-slate-700 dark:bg-slate-800"
                    />
                  </label>
                  <label>
                    <span className="mb-1 block font-semibold">Bulk Rename Prefix</span>
                    <input
                      type="text"
                      placeholder="e.g. product"
                      value={batchRenamePrefix}
                      onChange={(e) => setBatchRenamePrefix(e.target.value)}
                      className="w-32 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2 dark:border-slate-700 dark:bg-slate-800"
                    />
                  </label>
                  <label>
                    <span className="mb-1 block font-semibold">Bulk Watermark</span>
                    <input
                      type="text"
                      placeholder="e.g. © Vellum"
                      value={batchWatermarkText}
                      onChange={(e) => setBatchWatermarkText(e.target.value)}
                      className="w-36 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2 dark:border-slate-700 dark:bg-slate-800"
                    />
                  </label>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    onClick={() => setBatchFiles([])}
                    className="rounded-xl border border-slate-200 px-3 py-2 font-semibold hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
                  >
                    Clear
                  </button>
                  <button
                    disabled={batchBusy}
                    onClick={runBatchConvert}
                    className="flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 font-semibold text-white hover:bg-emerald-500"
                  >
                    <ImageIcon className="h-3.5 w-3.5" />
                    {batchBusy ? 'Converting...' : `Convert All (${batchFiles.length})`}
                  </button>
                  {batchFiles.some((b) => b.converted) && (
                    <button
                      onClick={downloadBatchZip}
                      className="flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 font-semibold text-white hover:bg-indigo-500"
                    >
                      <Download className="h-3.5 w-3.5" /> ZIP All
                    </button>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4">
                {batchFiles.map((item) => (
                  <div
                    key={item.id}
                    className="rounded-2xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900"
                  >
                    <img
                      src={item.converted?.previewUrl || item.previewUrl}
                      alt={item.file.name}
                      className="h-36 w-full rounded-xl bg-checkerboard object-contain"
                    />
                    <p className="mt-2 truncate text-xs font-semibold">{item.file.name}</p>
                    <p className="text-[11px] text-slate-500">
                      {formatBytes(item.file.size)}
                      {item.converted ? ` → ${formatBytes(item.converted.blob.size)}` : ''}
                    </p>
                    {item.converted && (
                      <button
                        onClick={() => {
                          const ext = getExtensionForImageFormat(batchFormat)
                          downloadBlob(item.converted!.blob, `${stripExtension(item.file.name)}.${ext}`)
                        }}
                        className="mt-2 w-full rounded-lg bg-slate-900 py-1.5 text-[11px] font-semibold text-white hover:bg-emerald-600 dark:bg-slate-800"
                      >
                        Download ({item.converted.width}×{item.converted.height})
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      )}
    </div>
  )
}
