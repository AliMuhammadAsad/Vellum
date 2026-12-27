'use client'

import React, { useCallback, useEffect, useRef, useState } from 'react'
import { motion } from 'framer-motion'
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Bold,
  Check,
  Combine,
  Crop,
  Download,
  Eraser,
  Eye,
  FileEdit,
  FileImage,
  GripVertical,
  Highlighter,
  ImagePlus,
  Images,
  Italic,
  Layers,
  Loader2,
  Lock,
  MousePointer2,
  PenTool,
  Redo2,
  RotateCw,
  Scissors,
  Signature,
  Sliders,
  Square,
  Trash2,
  Type,
  Underline as UnderlineIcon,
  Undo2,
  Unlock,
  X,
} from 'lucide-react'
import { DropZone } from '../components/DropZone'
import { PdfAdvancedTools } from '../components/PdfAdvancedTools'
import { SignatureModal } from '../components/SignatureModal'
import { SmoothColorPicker } from '../components/SmoothColorPicker'
import type { HandoffPayload, StudioToolId } from '../types/studio'
import {
  downloadBlob,
  formatBytes,
  readFileAsArrayBuffer,
  readFileAsDataUrl,
  stripExtension,
  uid,
} from '../utils/formatters'
import {
  applyHeaderFooterAndMeta,
  applyPdfAnnotations,
  compressPdfByRasterizing,
  convertPdfToGrayscale,
  cropPdfMargins,
  extractEmbeddedImagesFromPdf,
  flattenPdfForms,
  hasNonLatinPdfChars,
  imagesToPdf,
  mergePdfs,
  openPdfDocument,
  organizePdf,
  parsePageRange,
  pdfToImages,
  protectPdf,
  renderPdfPage,
  renderPdfThumbnails,
  splitPdfToZip,
  unlockPdf,
  watermarkAndNumberPdf,
  type ImagePdfItem,
  type ImageToPdfOptions,
  type PdfAnnotation,
  type PdfPageThumb,
  type PdfRenderedPage,
} from '../utils/pdfEngine'

import { generateSamplePdfFile } from '../utils/sampleGenerator'

interface PdfSuiteProps {
  activeTool: StudioToolId
  onChangeTool: (tool: StudioToolId) => void
  handoff?: HandoffPayload | null
  onConsumeHandoff: () => void
  onDirtyChange?: (dirty: boolean) => void
  notify: (type: 'success' | 'error' | 'info', title: string, description?: string) => void
}

const PDF_TABS: { id: StudioToolId; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'pdf-edit', label: 'Edit & Annotate', icon: FileEdit },
  { id: 'pdf-merge', label: 'Merge PDFs', icon: Combine },
  { id: 'pdf-organize', label: 'Split & Organize', icon: Scissors },
  { id: 'pdf-from-images', label: 'Images to PDF', icon: FileImage },
  { id: 'pdf-to-images', label: 'PDF to Images', icon: Images },
  { id: 'pdf-tools', label: 'Watermark & Compress', icon: Sliders },
]

export const PdfSuite: React.FC<PdfSuiteProps> = ({
  activeTool,
  onChangeTool,
  handoff,
  onConsumeHandoff,
  onDirtyChange,
  notify,
}) => {
  // ---------------- 1. PDF EDITOR STATE ----------------
  const [editFile, setEditFile] = useState<File | null>(null)
  const [editBuffer, setEditBuffer] = useState<ArrayBuffer | null>(null)
  const [editPageCount, setEditPageCount] = useState(0)
  const [editCurrentPage, setEditCurrentPage] = useState(1)
  const [renderedPage, setRenderedPage] = useState<PdfRenderedPage | null>(null)
  const [editMode, setEditMode] = useState<'select' | 'text' | 'draw' | 'highlight' | 'rect' | 'whiteout'>('text')
  const [editColor, setEditColor] = useState('#1e293b')
  const [editFontSize, setEditFontSize] = useState(16)
  const [editBold, setEditBold] = useState(false)
  const [editStrokeWidth, setEditStrokeWidth] = useState(2.5)
  const [annotations, setAnnotations] = useState<PdfAnnotation[]>([])
  const [selectedAnnId, setSelectedAnnId] = useState<string | null>(null)
  const [drawingPoints, setDrawingPoints] = useState<{ x: number; y: number }[] | null>(null)
  const [dragBox, setDragBox] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null)
  const [draggingAnn, setDraggingAnn] = useState<{ id: string; offsetX: number; offsetY: number } | null>(null)
  const [editingTextId, setEditingTextId] = useState<string | null>(null)
  const [resizingAnn, setResizingAnn] = useState<{
    id: string
    handle: 'nw' | 'ne' | 'sw' | 'se' | 'n' | 's' | 'e' | 'w'
    startX: number
    startY: number
    origX: number
    origY: number
    origW: number
    origH: number
    keepAspect: boolean
  } | null>(null)
  const [dragOrgIdx, setDragOrgIdx] = useState<number | null>(null)
  const [dragOverOrgIdx, setDragOverOrgIdx] = useState<number | null>(null)
  const [dragImgIdx, setDragImgIdx] = useState<number | null>(null)
  const [customMarginMode, setCustomMarginMode] = useState(false)
  const [sigModalOpen, setSigModalOpen] = useState(false)
  const [rangeInput, setRangeInput] = useState('')
  const [cropTop, setCropTop] = useState(0)
  const [cropBottom, setCropBottom] = useState(0)
  const [cropLeft, setCropLeft] = useState(0)
  const [cropRight, setCropRight] = useState(0)
  const [headerText, setHeaderText] = useState('')
  const [footerText, setFooterText] = useState('Page {page} of {total}')
  const [metaTitle, setMetaTitle] = useState('')
  const [metaAuthor, setMetaAuthor] = useState('')
  const [metaSubject, setMetaSubject] = useState('')
  const [protectPassword, setProtectPassword] = useState('')
  const [allowPrinting, setAllowPrinting] = useState(true)
  const [allowCopying, setAllowCopying] = useState(true)
  const [allowModifying, setAllowModifying] = useState(false)
  const [unlockPassword, setUnlockPassword] = useState('')
  const pageContainerRef = useRef<HTMLDivElement>(null)
  const insertImgInputRef = useRef<HTMLInputElement>(null)

  // ---------------- 2. MERGE STATE ----------------
  const [mergeList, setMergeList] = useState<{ id: string; file: File; pages: number }[]>([])

  // ---------------- 3. ORGANIZE / SPLIT STATE ----------------
  const [orgFile, setOrgFile] = useState<File | null>(null)
  const [orgBuffer, setOrgBuffer] = useState<ArrayBuffer | null>(null)
  const [orgPages, setOrgPages] = useState<
    (PdfPageThumb & { id: string; originalIndex: number; rotation: number; selected: boolean })[]
  >([])

  // ---------------- 4. IMAGES TO PDF STATE ----------------
  const [imgItems, setImgItems] = useState<ImagePdfItem[]>([])
  const [imgPdfOpts, setImgPdfOpts] = useState<ImageToPdfOptions>({
    pageSize: 'A4',
    orientation: 'portrait',
    margin: 24,
    layout: '1-up',
    fitMode: 'contain',
  })

  // ---------------- 5. PDF TO IMAGES STATE ----------------
  const [p2iFile, setP2iFile] = useState<File | null>(null)
  const [p2iFormat, setP2iFormat] = useState<'image/png' | 'image/jpeg' | 'image/webp'>('image/png')
  const [p2iScale, setP2iScale] = useState(2)
  const [p2iQuality, setP2iQuality] = useState(0.92)
  const [p2iResults, setP2iResults] = useState<
    { pageNumber: number; dataUrl: string; fileName: string; blob: Blob }[]
  >([])
  const [p2iZip, setP2iZip] = useState<Blob | null>(null)
  const [embeddedImgs, setEmbeddedImgs] = useState<
    { id: string; pageNumber: number; fileName: string; dataUrl: string; blob: Blob; width: number; height: number }[]
  >([])
  const [embeddedZip, setEmbeddedZip] = useState<Blob | null>(null)

  // ---------------- 6. UTILITIES (WATERMARK / COMPRESS) STATE ----------------
  const [utilFile, setUtilFile] = useState<File | null>(null)
  const [wmText, setWmText] = useState('CONFIDENTIAL')
  const [wmColor, setWmColor] = useState('#64748b')
  const [wmOpacity, setWmOpacity] = useState(0.22)
  const [wmSize, setWmSize] = useState(48)
  const [addPageNums, setAddPageNums] = useState(true)
  const [pageNumPos, setPageNumPos] = useState<'bottom-center' | 'bottom-right' | 'top-right'>('bottom-center')
  const [stripMeta, setStripMeta] = useState(false)
  const [compressQuality, setCompressQuality] = useState(0.65)
  const [compressScale, setCompressScale] = useState(1.25)
  const [compressStats, setCompressStats] = useState<{ orig: number; next: number } | null>(null)
  const [redoStack, setRedoStack] = useState<PdfAnnotation[]>([])
  const [editOutputName, setEditOutputName] = useState('')

  const [busy, setBusy] = useState(false)

  useEffect(() => {
    onDirtyChange?.(annotations.length > 0 || !!editFile)
  }, [annotations.length, editFile, onDirtyChange])

  const undoLastAnnotation = useCallback(() => {
    setAnnotations((prev) => {
      if (!prev.length) return prev
      const popped = prev[prev.length - 1]
      setRedoStack((r) => [...r, popped])
      return prev.slice(0, -1)
    })
  }, [])

  const redoLastAnnotation = useCallback(() => {
    setRedoStack((prev) => {
      if (!prev.length) return prev
      const restored = prev[prev.length - 1]
      setAnnotations((a) => [...a, restored])
      return prev.slice(0, -1)
    })
  }, [])

  // Keyboard shortcuts for PDF Editor (Undo, Redo, Delete selected, Escape)
  useEffect(() => {
    if (activeTool !== 'pdf-edit' || !editFile) return
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null
      const inInput =
        target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
      if (inInput) return

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        e.preventDefault()
        undoLastAnnotation()
      } else if (
        (e.ctrlKey || e.metaKey) &&
        (e.key.toLowerCase() === 'y' || (e.key.toLowerCase() === 'z' && e.shiftKey))
      ) {
        e.preventDefault()
        redoLastAnnotation()
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && selectedAnnId) {
        e.preventDefault()
        setAnnotations((prev) => prev.filter((a) => a.id !== selectedAnnId))
        setSelectedAnnId(null)
      } else if (e.key === 'Escape') {
        setSelectedAnnId(null)
        setEditingTextId(null)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [activeTool, editFile, selectedAnnId, undoLastAnnotation, redoLastAnnotation])

  // Render active editor page whenever page or buffer changes
  useEffect(() => {
    if (!editBuffer || !editCurrentPage) return
    let cancelled = false
    const startTimer = setTimeout(() => {
      if (!cancelled) setBusy(true)
    }, 0)
    renderPdfPage(editBuffer, editCurrentPage, 1.5)
      .then((res) => {
        if (!cancelled) setRenderedPage(res)
      })
      .catch((err) => {
        if (!cancelled) notify('error', 'Failed to render PDF page', String(err))
      })
      .finally(() => {
        clearTimeout(startTimer)
        if (!cancelled) setBusy(false)
      })
    return () => {
      cancelled = true
      clearTimeout(startTimer)
    }
  }, [editBuffer, editCurrentPage, notify])

  // ---------- EDITOR HANDLERS ----------
  const loadEditPdf = useCallback(
    async (file: File) => {
      try {
        setBusy(true)
        const buf = await readFileAsArrayBuffer(file)
        const { pdf: doc, destroy } = await openPdfDocument(buf)
        let numPages = 0
        try {
          numPages = doc.numPages
        } finally {
          await destroy()
        }
        setEditFile(file)
        setEditOutputName(`${stripExtension(file.name)}_edited`)
        setEditBuffer(buf)
        setEditPageCount(numPages)
        setEditCurrentPage(1)
        setAnnotations([])
        setRedoStack([])
        setSelectedAnnId(null)
        notify('success', `Loaded ${file.name}`, `${numPages} page(s) ready to edit`)
      } catch (e) {
        notify('error', 'Could not open PDF', String(e))
      } finally {
        setBusy(false)
      }
    },
    [notify],
  )

  const getNormalizedCoords = (e: React.PointerEvent | React.MouseEvent) => {
    const rect = pageContainerRef.current!.getBoundingClientRect()
    return {
      x: Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width)),
      y: Math.min(1, Math.max(0, (e.clientY - rect.top) / rect.height)),
    }
  }

  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!renderedPage) return
    if (editMode !== 'select') {
      try {
        e.currentTarget.setPointerCapture(e.pointerId)
      } catch {
        // ignore if pointer capture unavailable
      }
    }
    const pt = getNormalizedCoords(e)
    if (editMode === 'text') {
      const id = uid('txt')
      setAnnotations((prev) => [
        ...prev,
        {
          id,
          type: 'text',
          pageNumber: editCurrentPage,
          x: pt.x,
          y: pt.y,
          text: '',
          fontSize: editFontSize,
          color: editColor,
          bold: editBold,
          italic: false,
          underline: false,
        },
      ])
      setRedoStack([])
      setSelectedAnnId(id)
      setEditingTextId(id)
      setEditMode('select')
    } else if (editMode === 'draw') {
      setDrawingPoints([pt])
    } else if (editMode === 'highlight' || editMode === 'rect' || editMode === 'whiteout') {
      setDragBox({ x0: pt.x, y0: pt.y, x1: pt.x, y1: pt.y })
    } else if (editMode === 'select') {
      setSelectedAnnId(null)
      setEditingTextId(null)
    }
  }

  const handleCanvasPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!renderedPage) return
    const pt = getNormalizedCoords(e)
    if (resizingAnn) {
      const dx = pt.x - resizingAnn.startX
      const dy = pt.y - resizingAnn.startY
      const minSz = 0.03
      let { origX: x, origY: y, origW: w, origH: h } = resizingAnn
      const aspect = resizingAnn.origH / Math.max(0.001, resizingAnn.origW)
      const hd = resizingAnn.handle

      if (hd.includes('e')) w = Math.max(minSz, resizingAnn.origW + dx)
      if (hd.includes('s')) h = Math.max(minSz, resizingAnn.origH + dy)
      if (hd.includes('w')) {
        const nextW = Math.max(minSz, resizingAnn.origW - dx)
        x = resizingAnn.origX + (resizingAnn.origW - nextW)
        w = nextW
      }
      if (hd.includes('n')) {
        const nextH = Math.max(minSz, resizingAnn.origH - dy)
        y = resizingAnn.origY + (resizingAnn.origH - nextH)
        h = nextH
      }

      // Preserve aspect ratio when dragging corners of images/signatures
      if (resizingAnn.keepAspect && hd.length === 2) {
        h = w * aspect
        if (hd.includes('n')) {
          y = resizingAnn.origY + (resizingAnn.origH - h)
        }
      }

      setAnnotations((prev) =>
        prev.map((a) => {
          if (a.id !== resizingAnn.id || a.type === 'draw' || a.type === 'text') return a
          return {
            ...a,
            x: Math.max(0, Math.min(0.96, x)),
            y: Math.max(0, Math.min(0.96, y)),
            width: Math.min(1, w),
            height: Math.min(1, h),
          }
        }),
      )
      return
    }
    if (drawingPoints) {
      setDrawingPoints((prev) => (prev ? [...prev, pt] : null))
    } else if (dragBox) {
      setDragBox((prev) => (prev ? { ...prev, x1: pt.x, y1: pt.y } : null))
    } else if (draggingAnn) {
      setAnnotations((prev) =>
        prev.map((a) => {
          if (a.id !== draggingAnn.id || a.type === 'draw') return a
          return {
            ...a,
            x: Math.min(0.96, Math.max(0, pt.x - draggingAnn.offsetX)),
            y: Math.min(0.96, Math.max(0, pt.y - draggingAnn.offsetY)),
          }
        }),
      )
    }
  }

  const handleCanvasPointerUp = () => {
    if (resizingAnn) {
      setResizingAnn(null)
      return
    }
    if (drawingPoints && drawingPoints.length > 1) {
      setAnnotations((prev) => [
        ...prev,
        {
          id: uid('draw'),
          type: 'draw',
          pageNumber: editCurrentPage,
          points: drawingPoints,
          color: editColor,
          strokeWidth: editStrokeWidth,
        },
      ])
    }
    setDrawingPoints(null)

    if (dragBox) {
      const x = Math.min(dragBox.x0, dragBox.x1)
      const y = Math.min(dragBox.y0, dragBox.y1)
      const width = Math.abs(dragBox.x1 - dragBox.x0)
      const height = Math.abs(dragBox.y1 - dragBox.y0)
      if (width > 0.01 && height > 0.01) {
        const id = uid('box')
        setAnnotations((prev) => [
          ...prev,
          {
            id,
            type: editMode === 'highlight' ? 'highlight' : editMode === 'whiteout' ? 'whiteout' : 'rect',
            pageNumber: editCurrentPage,
            x,
            y,
            width,
            height,
            color: editMode === 'highlight' ? '#facc15' : editMode === 'whiteout' ? '#ffffff' : editColor,
            opacity: editMode === 'highlight' ? 0.38 : editMode === 'whiteout' ? 1 : 0.25,
          },
        ])
        setSelectedAnnId(id)
      }
    }
    setDragBox(null)
    setDraggingAnn(null)
  }

  const handleInsertImageAnnotation = async (file: File) => {
    try {
      const dataUrl = await readFileAsDataUrl(file)
      const img = new Image()
      await new Promise<void>((res, rej) => {
        img.onload = () => res()
        img.onerror = () => rej(new Error('Failed to decode image'))
        img.src = dataUrl
      })
      const aspect = img.naturalHeight / img.naturalWidth
      const wNorm = 0.28
      const pageAspect = renderedPage ? renderedPage.pdfWidth / renderedPage.pdfHeight : 0.7
      const hNorm = Math.min(0.5, wNorm * aspect * pageAspect)
      const id = uid('img')
      setAnnotations((prev) => [
        ...prev,
        {
          id,
          type: 'image',
          pageNumber: editCurrentPage,
          x: 0.35,
          y: 0.35,
          width: wNorm,
          height: hNorm,
          dataUrl,
        },
      ])
      setSelectedAnnId(id)
      setEditMode('select')
      notify('success', 'Image inserted', 'Drag it into position or resize in the toolbar.')
    } catch (e) {
      notify('error', 'Failed to insert image', String(e))
    }
  }

  const exportEditedPdf = async () => {
    if (!editBuffer || !editFile) return
    try {
      setBusy(true)
      const hasNonLatin = annotations.some((a) => a.type === 'text' && hasNonLatinPdfChars(a.text))
      const redactedCount = new Set(
        annotations.filter((a) => a.type === 'whiteout').map((a) => a.pageNumber),
      ).size
      const bytes = await applyPdfAnnotations(editBuffer, annotations)
      const outName = (editOutputName.trim() || `${stripExtension(editFile.name)}_edited`).replace(
        /\.pdf$/i,
        '',
      )
      downloadBlob(
        new Blob([bytes.slice()], { type: 'application/pdf' }),
        `${outName}.pdf`,
      )
      if (hasNonLatin) {
        notify(
          'info',
          'Non-Latin characters detected',
          'Standard PDF fonts only support Latin scripts and €. Non-Latin characters (e.g. Urdu/Arabic/CJK) may appear blank.',
        )
      }
      notify(
        'success',
        'Edited PDF downloaded',
        redactedCount > 0
          ? `${annotations.length} annotation(s) applied. ${redactedCount} redacted page(s) flattened so erased text cannot be copied.`
          : `${annotations.length} annotation(s) embedded cleanly.`,
      )
    } catch (e) {
      notify('error', 'Export failed', String(e))
    } finally {
      setBusy(false)
    }
  }

  // ---------- MERGE HANDLERS ----------
  const addMergeFiles = useCallback(
    async (files: File[]) => {
      const pdfs = files.filter(
        (f) => f.name.toLowerCase().endsWith('.pdf') || f.type === 'application/pdf',
      )
      if (!pdfs.length) return
      setBusy(true)
      try {
        const entries = await Promise.all(
          pdfs.map(async (file) => {
            const buf = await readFileAsArrayBuffer(file)
            const { pdf: doc, destroy } = await openPdfDocument(buf)
            let pages = 0
            try {
              pages = doc.numPages
            } finally {
              await destroy()
            }
            return { id: uid('m'), file, pages }
          }),
        )
        setMergeList((prev) => [...prev, ...entries])
      } catch (e) {
        notify('error', 'Error reading PDF', String(e))
      } finally {
        setBusy(false)
      }
    },
    [notify],
  )

  const runMerge = async () => {
    if (mergeList.length < 2) {
      notify('info', 'Add at least 2 PDFs to merge')
      return
    }
    setBusy(true)
    try {
      const bytes = await mergePdfs(mergeList.map((m) => m.file))
      downloadBlob(new Blob([bytes.slice()], { type: 'application/pdf' }), 'vellum_merged.pdf')
      notify('success', 'PDFs merged!', `${mergeList.length} files combined cleanly.`)
    } catch (e) {
      notify('error', 'Merge failed', String(e))
    } finally {
      setBusy(false)
    }
  }

  const previewMergedIn = async (destination: 'organize' | 'edit') => {
    if (mergeList.length < 2) {
      notify('info', 'Add at least 2 PDFs to preview merged pages')
      return
    }
    setBusy(true)
    try {
      const bytes = await mergePdfs(mergeList.map((m) => m.file))
      const mergedFile = new File([bytes.slice()], 'vellum_merged.pdf', {
        type: 'application/pdf',
      })
      if (destination === 'organize') {
        await loadOrganizePdf(mergedFile)
        onChangeTool('pdf-organize')
        notify('success', 'Merged preview ready', 'Drag pages to reorder, rotate, delete, or download.')
      } else {
        await loadEditPdf(mergedFile)
        onChangeTool('pdf-edit')
        notify('success', 'Opened merged PDF in Editor', 'Add text, sign, or annotate before exporting.')
      }
    } catch (e) {
      notify('error', 'Merge preview failed', String(e))
    } finally {
      setBusy(false)
    }
  }

  // ---------- ORGANIZE / SPLIT HANDLERS ----------
  const loadOrganizePdf = useCallback(
    async (file: File) => {
      setBusy(true)
      try {
        const buf = await readFileAsArrayBuffer(file)
        const thumbs = await renderPdfThumbnails(buf, 0.42)
        setOrgFile(file)
        setOrgBuffer(buf)
        setOrgPages(
          thumbs.map((t, i) => ({
            ...t,
            id: uid('pg'),
            originalIndex: i,
            rotation: 0,
            selected: true,
          })),
        )
      } catch (e) {
        notify('error', 'Could not load PDF pages', String(e))
      } finally {
        setBusy(false)
      }
    },
    [notify],
  )

  const exportOrganizedPdf = async (onlySelected = false) => {
    if (!orgBuffer || !orgFile) return
    const target = onlySelected ? orgPages.filter((p) => p.selected) : orgPages
    if (!target.length) {
      notify('info', 'No pages selected to export')
      return
    }
    setBusy(true)
    try {
      const bytes = await organizePdf(
        orgBuffer,
        target.map((p) => ({ pageIndex: p.originalIndex, rotation: p.rotation })),
      )
      downloadBlob(
        new Blob([bytes.slice()], { type: 'application/pdf' }),
        `${stripExtension(orgFile.name)}_${onlySelected ? 'extracted' : 'organized'}.pdf`,
      )
      notify('success', 'PDF exported', `${target.length} page(s) saved.`)
    } catch (e) {
      notify('error', 'Export failed', String(e))
    } finally {
      setBusy(false)
    }
  }

  const exportSplitZip = async () => {
    if (!orgBuffer || !orgFile) return
    setBusy(true)
    try {
      const zip = await splitPdfToZip(orgBuffer, orgFile.name)
      downloadBlob(zip, `${stripExtension(orgFile.name)}_split_pages.zip`)
      notify('success', 'Split complete', 'Every page exported into a ZIP archive.')
    } catch (e) {
      notify('error', 'Split failed', String(e))
    } finally {
      setBusy(false)
    }
  }

  // ---------- IMAGES TO PDF HANDLERS ----------
  const addImagesForPdf = useCallback(async (files: File[]) => {
    const imgs = files.filter((f) => f.type.startsWith('image/'))
    if (!imgs.length) return
    const added: ImagePdfItem[] = await Promise.all(
      imgs.map(async (file) => {
        const previewUrl = await readFileAsDataUrl(file)
        const el = new Image()
        await new Promise<void>((res, rej) => {
          el.onload = () => res()
          el.onerror = () => rej(new Error(`Could not load image: ${file.name}`))
          el.src = previewUrl
        })
        return {
          id: uid('imgpdf'),
          file,
          name: file.name,
          previewUrl,
          width: el.naturalWidth,
          height: el.naturalHeight,
        }
      }),
    )
    setImgItems((prev) => [...prev, ...added])
  }, [])

  // Handle incoming handoff files from Universal Dropzone
  useEffect(() => {
    if (!handoff) return
    queueMicrotask(() => {
      if (activeTool === 'pdf-edit' && handoff.file) {
        void loadEditPdf(handoff.file)
      } else if (activeTool === 'pdf-merge' && handoff.files?.length) {
        void addMergeFiles(handoff.files)
      } else if (activeTool === 'pdf-organize' && handoff.file) {
        void loadOrganizePdf(handoff.file)
      } else if (activeTool === 'pdf-from-images' && handoff.files?.length) {
        void addImagesForPdf(handoff.files)
      } else if (activeTool === 'pdf-to-images' && handoff.file) {
        setP2iFile(handoff.file)
        setP2iResults([])
        setP2iZip(null)
      } else if (activeTool === 'pdf-tools' && handoff.file) {
        setUtilFile(handoff.file)
      }
      onConsumeHandoff()
    })
  }, [
    handoff,
    activeTool,
    loadEditPdf,
    addMergeFiles,
    loadOrganizePdf,
    addImagesForPdf,
    onConsumeHandoff,
  ])

  const buildPdfFromImages = async () => {
    if (!imgItems.length) return
    setBusy(true)
    try {
      const bytes = await imagesToPdf(imgItems, imgPdfOpts)
      downloadBlob(new Blob([bytes.slice()], { type: 'application/pdf' }), 'vellum_images.pdf')
      notify('success', 'PDF created from images', `${imgItems.length} image(s) packed in ${imgPdfOpts.layout} layout.`)
    } catch (e) {
      notify('error', 'Failed to create PDF', String(e))
    } finally {
      setBusy(false)
    }
  }

  // ---------- PDF TO IMAGES HANDLERS ----------
  const runPdfToImages = async () => {
    if (!p2iFile) return
    setBusy(true)
    try {
      const buf = await readFileAsArrayBuffer(p2iFile)
      const res = await pdfToImages(buf, {
        format: p2iFormat,
        quality: p2iQuality,
        scale: p2iScale,
        baseName: p2iFile.name,
      })
      setP2iResults(res.images)
      setP2iZip(res.zipBlob)
      notify('success', 'Pages rendered!', `${res.images.length} image(s) ready to download.`)
    } catch (e) {
      notify('error', 'Conversion failed', String(e))
    } finally {
      setBusy(false)
    }
  }

  const runExtractEmbeddedImages = async () => {
    if (!p2iFile) return
    setBusy(true)
    try {
      const buf = await readFileAsArrayBuffer(p2iFile)
      const res = await extractEmbeddedImagesFromPdf(buf, p2iFile.name)
      setEmbeddedImgs(res.images)
      setEmbeddedZip(res.images.length ? res.zipBlob : null)
      if (res.images.length) {
        notify('success', `Extracted ${res.images.length} embedded image(s)`, 'Pulled raw photos directly from the PDF.')
      } else {
        notify('info', 'No embedded JPEG images found', 'Use "Render Pages" to export full pages as images instead.')
      }
    } catch (e) {
      notify('error', 'Image extraction failed', String(e))
    } finally {
      setBusy(false)
    }
  }

  // ---------- UTILITIES HANDLERS ----------
  const runWatermarkAndNumbers = async () => {
    if (!utilFile) return
    setBusy(true)
    try {
      if (wmText && hasNonLatinPdfChars(wmText)) {
        notify(
          'info',
          'Non-Latin watermark text',
          'Standard PDF fonts only support Latin characters and €. Non-Latin scripts may be omitted.',
        )
      }
      const buf = await readFileAsArrayBuffer(utilFile)
      const bytes = await watermarkAndNumberPdf(buf, {
        watermarkText: wmText,
        watermarkColor: wmColor,
        watermarkOpacity: wmOpacity,
        watermarkSize: wmSize,
        addPageNumbers: addPageNums,
        pageNumberPosition: pageNumPos,
        stripMetadata: stripMeta,
      })
      downloadBlob(
        new Blob([bytes.slice()], { type: 'application/pdf' }),
        `${stripExtension(utilFile.name)}_updated.pdf`,
      )
      notify('success', 'PDF updated!', 'Watermark, page numbers, and metadata settings applied.')
    } catch (e) {
      notify('error', 'Failed to process PDF', String(e))
    } finally {
      setBusy(false)
    }
  }

  const runCompressPdf = async () => {
    if (!utilFile) return
    setBusy(true)
    try {
      const buf = await readFileAsArrayBuffer(utilFile)
      const bytes = await compressPdfByRasterizing(buf, compressQuality, compressScale)
      setCompressStats({ orig: utilFile.size, next: bytes.byteLength })
      const savedPct = Math.round((1 - bytes.byteLength / utilFile.size) * 100)
      downloadBlob(
        new Blob([bytes.slice()], { type: 'application/pdf' }),
        `${stripExtension(utilFile.name)}_compressed.pdf`,
      )
      notify(
        'success',
        'Compressed PDF downloaded',
        `${formatBytes(utilFile.size)} -> ${formatBytes(bytes.byteLength)} (${savedPct >= 0 ? `${savedPct}% smaller` : `${Math.abs(savedPct)}% larger, try lower quality`})`,
      )
    } catch (e) {
      notify('error', 'Compression failed', String(e))
    } finally {
      setBusy(false)
    }
  }

  const handleInsertSignature = (dataUrl: string) => {
    const id = uid('sig')
    setAnnotations((prev) => [
      ...prev,
      {
        id,
        type: 'image',
        pageNumber: editCurrentPage,
        x: 0.35,
        y: 0.7,
        width: 0.28,
        height: 0.09,
        dataUrl,
      },
    ])
    setSelectedAnnId(id)
    setEditMode('select')
    notify('success', 'Signature placed!', 'Drag it into position or resize in the top bar.')
  }

  const extractByRange = async () => {
    if (!orgBuffer || !orgFile || !rangeInput.trim()) return
    const indices = parsePageRange(rangeInput, orgPages.length)
    if (!indices.length) {
      notify('error', 'Invalid page range', `Try something like 1-3, 5 (max page ${orgPages.length})`)
      return
    }
    setBusy(true)
    try {
      const bytes = await organizePdf(
        orgBuffer,
        indices.map((idx) => ({ pageIndex: idx, rotation: 0 })),
      )
      downloadBlob(
        new Blob([bytes.slice()], { type: 'application/pdf' }),
        `${stripExtension(orgFile.name)}_pages_${rangeInput.replace(/\s+/g, '')}.pdf`,
      )
      notify('success', 'Page range extracted', `${indices.length} page(s) exported.`)
    } catch (e) {
      notify('error', 'Range extraction failed', String(e))
    } finally {
      setBusy(false)
    }
  }

  const runCropPdf = async () => {
    if (!utilFile) return
    setBusy(true)
    try {
      const buf = await readFileAsArrayBuffer(utilFile)
      const bytes = await cropPdfMargins(buf, {
        top: cropTop,
        bottom: cropBottom,
        left: cropLeft,
        right: cropRight,
      })
      downloadBlob(
        new Blob([bytes.slice()], { type: 'application/pdf' }),
        `${stripExtension(utilFile.name)}_cropped.pdf`,
      )
      notify('success', 'PDF margins cropped')
    } catch (e) {
      notify('error', 'Crop failed', String(e))
    } finally {
      setBusy(false)
    }
  }

  const runGrayscalePdf = async () => {
    if (!utilFile) return
    setBusy(true)
    try {
      const buf = await readFileAsArrayBuffer(utilFile)
      const bytes = await convertPdfToGrayscale(buf, 1.6)
      downloadBlob(
        new Blob([bytes.slice()], { type: 'application/pdf' }),
        `${stripExtension(utilFile.name)}_grayscale.pdf`,
      )
      notify('success', 'Converted to print-friendly Grayscale PDF')
    } catch (e) {
      notify('error', 'Grayscale conversion failed', String(e))
    } finally {
      setBusy(false)
    }
  }

  const runHeaderFooterMeta = async () => {
    if (!utilFile) return
    setBusy(true)
    try {
      const buf = await readFileAsArrayBuffer(utilFile)
      const bytes = await applyHeaderFooterAndMeta(buf, {
        headerText,
        footerText,
        title: metaTitle,
        author: metaAuthor,
        subject: metaSubject,
      })
      downloadBlob(
        new Blob([bytes.slice()], { type: 'application/pdf' }),
        `${stripExtension(utilFile.name)}_formatted.pdf`,
      )
      notify('success', 'Headers, footers & metadata applied')
    } catch (e) {
      notify('error', 'Failed to apply headers/metadata', String(e))
    } finally {
      setBusy(false)
    }
  }

  const runProtectPdf = async () => {
    if (!utilFile) return
    if (!protectPassword.trim()) {
      notify('info', 'Enter a password to protect this PDF')
      return
    }
    setBusy(true)
    try {
      const buf = await readFileAsArrayBuffer(utilFile)
      const bytes = await protectPdf(buf, protectPassword, {
        allowPrinting,
        allowCopying,
        allowModifying,
      })
      downloadBlob(
        new Blob([bytes.slice()], { type: 'application/pdf' }),
        `${stripExtension(utilFile.name)}_protected.pdf`,
      )
      notify('success', 'PDF password-protected', 'Encrypted with 128-bit RC4 password protection.')
    } catch (e) {
      notify('error', 'Could not protect PDF', String(e))
    } finally {
      setBusy(false)
    }
  }

  const runUnlockPdf = async () => {
    if (!utilFile) return
    if (!unlockPassword.trim()) {
      notify('info', 'Enter the current PDF password to unlock it')
      return
    }
    setBusy(true)
    try {
      const buf = await readFileAsArrayBuffer(utilFile)
      const bytes = await unlockPdf(buf, unlockPassword)
      downloadBlob(
        new Blob([bytes.slice()], { type: 'application/pdf' }),
        `${stripExtension(utilFile.name)}_unlocked.pdf`,
      )
      notify('success', 'Unlocked PDF downloaded', 'Password protection removed cleanly.')
    } catch (e) {
      notify('error', 'Unlock failed (check password)', String(e))
    } finally {
      setBusy(false)
    }
  }

  const runFlattenForms = async () => {
    if (!utilFile) return
    setBusy(true)
    try {
      const buf = await readFileAsArrayBuffer(utilFile)
      const { bytes, fieldCount } = await flattenPdfForms(buf)
      downloadBlob(
        new Blob([bytes.slice()], { type: 'application/pdf' }),
        `${stripExtension(utilFile.name)}_flattened.pdf`,
      )
      notify(
        'success',
        'Flattened PDF downloaded',
        fieldCount > 0
          ? `Flattened ${fieldCount} interactive form field(s) into permanent content.`
          : 'No interactive AcroForm fields found; saved a clean copy.',
      )
    } catch (e) {
      notify('error', 'Flatten failed', String(e))
    } finally {
      setBusy(false)
    }
  }

  const pageAnnotations = annotations.filter((a) => a.pageNumber === editCurrentPage)

  return (
    <div className="mx-auto max-w-7xl px-4 pb-16 pt-6 sm:px-6">
      {/* Sub-navigation Apple-style gliding pills */}
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex flex-wrap items-center gap-0.5 rounded-full border border-slate-200/90 bg-slate-100/85 p-1 shadow-inner dark:border-slate-800 dark:bg-slate-900/90">
          {PDF_TABS.map((tab) => {
            const Icon = tab.icon
            const active = activeTool === tab.id
            return (
              <button
                key={tab.id}
                onClick={() => onChangeTool(tab.id)}
                className={`relative flex items-center gap-1.5 whitespace-nowrap rounded-full px-3.5 py-2 text-xs font-semibold transition-colors ${
                  active
                    ? 'text-white'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="pdf-suite-pill"
                    transition={{ type: 'spring', stiffness: 420, damping: 32, mass: 0.8 }}
                    className="absolute inset-0 rounded-full bg-rose-600 shadow-xs"
                  />
                )}
                <Icon className="relative z-10 h-3.5 w-3.5" />
                <span className="relative z-10">{tab.label}</span>
              </button>
            )
          })}
        </div>
        {busy && (
          <div className="flex items-center gap-2 rounded-full bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300">
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
            Processing locally...
          </div>
        )}
      </div>

      {/* ==================== 1. PDF EDITOR ==================== */}
      {activeTool === 'pdf-edit' && (
        <div>
          {!editFile ? (
            <div className="space-y-3">
              <DropZone
                accept=".pdf,application/pdf"
                accent="rose"
                onFiles={(files) => void loadEditPdf(files[0])}
                title="Drop a PDF to edit, annotate, sign, or redact"
                subtitle="Add text, insert logos/signatures, highlight, permanently redact, or draw freehand. Works with mouse & touch."
              />
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-white px-4 py-3 text-xs dark:border-slate-800 dark:bg-slate-900">
                <div className="flex flex-wrap items-center gap-3 text-slate-600 dark:text-slate-300">
                  <span className="font-semibold text-emerald-600 dark:text-emerald-400">✓ True Redaction (flattens page)</span>
                  <span>• Rotated scan support</span>
                  <span>• Ctrl+Z / Ctrl+Y undo & redo</span>
                </div>
                <button
                  onClick={async () => {
                    const sample = await generateSamplePdfFile()
                    void loadEditPdf(sample)
                  }}
                  className="rounded-xl bg-rose-50 px-3 py-1.5 font-semibold text-rose-700 hover:bg-rose-100 dark:bg-rose-950/60 dark:text-rose-300 dark:hover:bg-rose-900/60"
                >
                  Try with Sample PDF
                </button>
              </div>
              <p className="text-center text-[11px] text-slate-400 sm:hidden">
                Heavy PDF annotation & rendering works fastest on desktop or modern devices.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {/* Sticky Editor Toolbar (stays visible as you scroll long PDFs) */}
              <div className="sticky top-[68px] z-30 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white/95 p-3 shadow-sm backdrop-blur-md dark:border-slate-800 dark:bg-slate-900/95">
                <div className="flex flex-wrap items-center gap-1.5">
                  {(
                    [
                      { id: 'select', label: 'Select / Move', icon: MousePointer2 },
                      { id: 'text', label: 'Add Text', icon: Type },
                      { id: 'draw', label: 'Draw / Sign', icon: PenTool },
                      { id: 'highlight', label: 'Highlight', icon: Highlighter },
                      { id: 'rect', label: 'Box', icon: Square },
                      { id: 'whiteout', label: 'Redact (Flattens)', icon: Eraser },
                    ] as const
                  ).map((tool) => {
                    const Icon = tool.icon
                    return (
                      <button
                        key={tool.id}
                        onClick={() => setEditMode(tool.id)}
                        className={`flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
                          editMode === tool.id
                            ? 'bg-slate-900 text-white dark:bg-rose-600'
                            : 'bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700'
                        }`}
                      >
                        <Icon className="h-3.5 w-3.5" />
                        {tool.label}
                      </button>
                    )
                  })}

                  <button
                    onClick={() => setSigModalOpen(true)}
                    className="flex items-center gap-1.5 rounded-xl bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100 dark:bg-rose-950/60 dark:text-rose-300 dark:hover:bg-rose-900/60"
                  >
                    <Signature className="h-3.5 w-3.5" />
                    Sign PDF
                  </button>
                  <button
                    onClick={() => insertImgInputRef.current?.click()}
                    className="flex items-center gap-1.5 rounded-xl bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100 dark:bg-indigo-950/60 dark:text-indigo-300 dark:hover:bg-indigo-900/60"
                  >
                    <ImagePlus className="h-3.5 w-3.5" />
                    Insert Image
                  </button>
                  <input
                    ref={insertImgInputRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => {
                      if (e.target.files?.[0]) void handleInsertImageAnnotation(e.target.files[0])
                      e.target.value = ''
                    }}
                  />
                </div>

                {/* Color, Font size, Undo, Export */}
                <div className="flex flex-wrap items-center gap-2">
                  <SmoothColorPicker
                    value={editColor}
                    onChange={setEditColor}
                    title="Default annotation color"
                    className="h-8 w-8 cursor-pointer rounded-lg border border-slate-200 bg-transparent p-0.5 dark:border-slate-700"
                  />
                  {editMode === 'text' && (
                    <>
                      <select
                        value={editFontSize}
                        onChange={(e) => setEditFontSize(Number(e.target.value))}
                        className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-xs dark:border-slate-700 dark:bg-slate-800"
                      >
                        {[10, 12, 14, 16, 18, 22, 28, 36].map((s) => (
                          <option key={s} value={s}>
                            {s}px
                          </option>
                        ))}
                      </select>
                      <button
                        onClick={() => setEditBold((b) => !b)}
                        className={`rounded-lg px-2 py-1 text-xs font-bold ${
                          editBold ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                        }`}
                      >
                        B
                      </button>
                    </>
                  )}
                  {editMode === 'draw' && (
                    <input
                      type="range"
                      min={1}
                      max={8}
                      step={0.5}
                      value={editStrokeWidth}
                      onChange={(e) => setEditStrokeWidth(Number(e.target.value))}
                      className="w-20 accent-rose-600"
                    />
                  )}
                  <button
                    onClick={undoLastAnnotation}
                    disabled={!annotations.length}
                    className="rounded-xl border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-100 disabled:opacity-40 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                    title="Undo (Ctrl+Z)"
                  >
                    <Undo2 className="h-4 w-4" />
                  </button>
                  <button
                    onClick={redoLastAnnotation}
                    disabled={!redoStack.length}
                    className="rounded-xl border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-100 disabled:opacity-40 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                    title="Redo (Ctrl+Y)"
                  >
                    <Redo2 className="h-4 w-4" />
                  </button>
                  <button
                    onClick={() => {
                      setEditFile(null)
                      setEditBuffer(null)
                      setRenderedPage(null)
                      setAnnotations([])
                      setRedoStack([])
                    }}
                    className="rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                  >
                    New PDF
                  </button>
                  <button
                    onClick={exportEditedPdf}
                    className="flex items-center gap-1.5 rounded-xl bg-rose-600 px-4 py-1.5 text-xs font-semibold text-white shadow-xs hover:bg-rose-500"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Export PDF
                  </button>
                </div>
              </div>

              {/* Page Navigation + Output Filename */}
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs dark:border-slate-800 dark:bg-slate-900">
                <div className="flex items-center gap-2">
                  <span className="text-[11px] font-semibold text-slate-400">Output:</span>
                  <input
                    value={editOutputName}
                    onChange={(e) => setEditOutputName(e.target.value)}
                    className="w-48 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-xs font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                  />
                  <span className="text-[11px] text-slate-400">.pdf</span>
                </div>
                {annotations.some((a) => a.type === 'whiteout') && (
                  <span className="rounded-full bg-amber-50 px-2.5 py-0.5 text-[11px] font-semibold text-amber-700 dark:bg-amber-950/60 dark:text-amber-300">
                    Redacted pages will be flattened to pixels on export (text permanently erased)
                  </span>
                )}
                <div className="flex items-center gap-2">
                  <button
                    disabled={editCurrentPage <= 1}
                    onClick={() => setEditCurrentPage((p) => Math.max(1, p - 1))}
                    className="rounded-lg border border-slate-200 p-1 hover:bg-slate-100 disabled:opacity-40 dark:border-slate-700 dark:hover:bg-slate-800"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" />
                  </button>
                  <span className="font-mono font-semibold">
                    Page {editCurrentPage} / {editPageCount}
                  </span>
                  <button
                    disabled={editCurrentPage >= editPageCount}
                    onClick={() => setEditCurrentPage((p) => Math.min(editPageCount, p + 1))}
                    className="rounded-lg border border-slate-200 p-1 hover:bg-slate-100 disabled:opacity-40 dark:border-slate-700 dark:hover:bg-slate-800"
                  >
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              {/* Interactive PDF Page Canvas */}
              <div className="flex justify-center overflow-auto rounded-2xl border border-slate-200 bg-slate-200/70 p-4 dark:border-slate-800 dark:bg-slate-950/70">
                {renderedPage && (
                  <div
                    ref={pageContainerRef}
                    onPointerDown={handleCanvasPointerDown}
                    onPointerMove={handleCanvasPointerMove}
                    onPointerUp={handleCanvasPointerUp}
                    onPointerCancel={handleCanvasPointerUp}
                    className={`relative select-none shadow-2xl ${
                      editMode === 'select' ? 'cursor-default' : 'cursor-crosshair touch-none'
                    }`}
                    style={{ width: Math.min(820, renderedPage.width), maxWidth: '100%' }}
                  >
                    <img
                      src={renderedPage.dataUrl}
                      alt={`Page ${editCurrentPage}`}
                      draggable={false}
                      className="block w-full rounded-sm"
                    />

                    {/* SVG layer for freehand strokes */}
                    <svg
                      viewBox="0 0 100 100"
                      preserveAspectRatio="none"
                      className="pointer-events-none absolute inset-0 h-full w-full"
                    >
                      {pageAnnotations
                        .filter((a): a is Extract<PdfAnnotation, { type: 'draw' }> => a.type === 'draw')
                        .map((a) => (
                          <polyline
                            key={a.id}
                            fill="none"
                            stroke={a.color}
                            strokeWidth={a.strokeWidth * 0.22}
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            points={a.points.map((p) => `${p.x * 100},${p.y * 100}`).join(' ')}
                          />
                        ))}
                      {drawingPoints && (
                        <polyline
                          fill="none"
                          stroke={editColor}
                          strokeWidth={editStrokeWidth * 0.22}
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          points={drawingPoints.map((p) => `${p.x * 100},${p.y * 100}`).join(' ')}
                        />
                      )}
                    </svg>

                    {/* Live drag box preview */}
                    {dragBox && (
                      <div
                        className="pointer-events-none absolute border-2 border-dashed border-indigo-500 bg-indigo-400/20"
                        style={{
                          left: `${Math.min(dragBox.x0, dragBox.x1) * 100}%`,
                          top: `${Math.min(dragBox.y0, dragBox.y1) * 100}%`,
                          width: `${Math.abs(dragBox.x1 - dragBox.x0) * 100}%`,
                          height: `${Math.abs(dragBox.y1 - dragBox.y0) * 100}%`,
                        }}
                      />
                    )}

                    {/* Placed annotations with inline editing, floating contextual toolbar & direct corner/edge resize */}
                    {pageAnnotations.map((ann) => {
                      if (ann.type === 'draw') return null
                      const isSel = ann.id === selectedAnnId
                      const isEditing = ann.id === editingTextId

                      const startDrag = (e: React.PointerEvent) => {
                        e.stopPropagation()
                        if (isEditing) return
                        setSelectedAnnId(ann.id)
                        const pt = getNormalizedCoords(e)
                        setDraggingAnn({ id: ann.id, offsetX: pt.x - ann.x, offsetY: pt.y - ann.y })
                      }

                      const startResize = (
                        e: React.PointerEvent,
                        handle: 'nw' | 'ne' | 'sw' | 'se' | 'n' | 's' | 'e' | 'w',
                      ) => {
                        e.stopPropagation()
                        if (ann.type === 'text') return
                        const pt = getNormalizedCoords(e)
                        setResizingAnn({
                          id: ann.id,
                          handle,
                          startX: pt.x,
                          startY: pt.y,
                          origX: ann.x,
                          origY: ann.y,
                          origW: ann.width,
                          origH: ann.height,
                          keepAspect: ann.type === 'image',
                        })
                      }

                      if (ann.type === 'text') {
                        return (
                          <div
                            key={ann.id}
                            onPointerDown={startDrag}
                            onDoubleClick={(e) => {
                              e.stopPropagation()
                              setSelectedAnnId(ann.id)
                              setEditingTextId(ann.id)
                            }}
                            style={{
                              left: `${ann.x * 100}%`,
                              top: `${ann.y * 100}%`,
                            }}
                            className="absolute touch-none"
                          >
                            {/* Floating contextual toolbar right above text box */}
                            {isSel && (
                              <div
                                onPointerDown={(e) => e.stopPropagation()}
                                className="absolute -top-11 left-0 z-30 flex items-center gap-1 whitespace-nowrap rounded-full border border-slate-200 bg-white/95 px-2 py-1 text-xs shadow-lg backdrop-blur-md dark:border-slate-700 dark:bg-slate-900/95"
                              >
                                <button
                                  onClick={() =>
                                    setAnnotations((prev) =>
                                      prev.map((a) =>
                                        a.id === ann.id && a.type === 'text'
                                          ? { ...a, fontSize: Math.max(8, a.fontSize - 2) }
                                          : a,
                                      ),
                                    )
                                  }
                                  className="rounded-full px-1.5 py-0.5 font-bold hover:bg-slate-100 dark:hover:bg-slate-800"
                                  title="Decrease font size"
                                >
                                  -
                                </button>
                                <span className="min-w-[26px] text-center font-mono text-[11px] font-semibold">
                                  {ann.fontSize}
                                </span>
                                <button
                                  onClick={() =>
                                    setAnnotations((prev) =>
                                      prev.map((a) =>
                                        a.id === ann.id && a.type === 'text'
                                          ? { ...a, fontSize: Math.min(72, a.fontSize + 2) }
                                          : a,
                                      ),
                                    )
                                  }
                                  className="rounded-full px-1.5 py-0.5 font-bold hover:bg-slate-100 dark:hover:bg-slate-800"
                                  title="Increase font size"
                                >
                                  +
                                </button>
                                <div className="mx-0.5 h-4 w-px bg-slate-200 dark:bg-slate-700" />
                                <button
                                  onClick={() =>
                                    setAnnotations((prev) =>
                                      prev.map((a) =>
                                        a.id === ann.id && a.type === 'text' ? { ...a, bold: !a.bold } : a,
                                      ),
                                    )
                                  }
                                  className={`rounded-full p-1 ${ann.bold ? 'bg-indigo-600 text-white' : 'hover:bg-slate-100 dark:hover:bg-slate-800'}`}
                                  title="Bold"
                                >
                                  <Bold className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  onClick={() =>
                                    setAnnotations((prev) =>
                                      prev.map((a) =>
                                        a.id === ann.id && a.type === 'text' ? { ...a, italic: !a.italic } : a,
                                      ),
                                    )
                                  }
                                  className={`rounded-full p-1 ${ann.italic ? 'bg-indigo-600 text-white' : 'hover:bg-slate-100 dark:hover:bg-slate-800'}`}
                                  title="Italic"
                                >
                                  <Italic className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  onClick={() =>
                                    setAnnotations((prev) =>
                                      prev.map((a) =>
                                        a.id === ann.id && a.type === 'text' ? { ...a, underline: !a.underline } : a,
                                      ),
                                    )
                                  }
                                  className={`rounded-full p-1 ${ann.underline ? 'bg-indigo-600 text-white' : 'hover:bg-slate-100 dark:hover:bg-slate-800'}`}
                                  title="Underline"
                                >
                                  <UnderlineIcon className="h-3.5 w-3.5" />
                                </button>
                                <SmoothColorPicker
                                  value={ann.color}
                                  onChange={(hex) =>
                                    setAnnotations((prev) =>
                                      prev.map((a) =>
                                        a.id === ann.id && a.type === 'text' ? { ...a, color: hex } : a,
                                      ),
                                    )
                                  }
                                  className="h-5 w-5 cursor-pointer rounded-full border border-slate-300 bg-transparent p-0"
                                />
                                <button
                                  onClick={() => {
                                    setAnnotations((prev) => prev.filter((a) => a.id !== ann.id))
                                    setSelectedAnnId(null)
                                    setEditingTextId(null)
                                  }}
                                  className="rounded-full p-1 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/60"
                                  title="Delete"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            )}

                            {isEditing ? (
                              <textarea
                                autoFocus
                                value={ann.text}
                                placeholder="Type text..."
                                rows={Math.max(1, ann.text.split('\n').length)}
                                dir="auto"
                                onChange={(e) =>
                                  setAnnotations((prev) =>
                                    prev.map((a) =>
                                      a.id === ann.id && a.type === 'text' ? { ...a, text: e.target.value } : a,
                                    ),
                                  )
                                }
                                onKeyDown={(e) => {
                                  if (e.key === 'Escape') setEditingTextId(null)
                                }}
                                style={{
                                  color: ann.color,
                                  fontSize: `${ann.fontSize}px`,
                                  fontWeight: ann.bold ? 700 : 400,
                                  fontStyle: ann.italic ? 'italic' : 'normal',
                                  textDecoration: ann.underline ? 'underline' : 'none',
                                }}
                                className="min-w-[140px] resize rounded bg-white/85 px-1.5 py-0.5 leading-tight outline-none ring-2 ring-indigo-500"
                              />
                            ) : (
                              <div
                                dir="auto"
                                style={{
                                  color: ann.color,
                                  fontSize: `${ann.fontSize}px`,
                                  fontWeight: ann.bold ? 700 : 400,
                                  fontStyle: ann.italic ? 'italic' : 'normal',
                                  textDecoration: ann.underline ? 'underline' : 'none',
                                }}
                                className={`min-w-[60px] cursor-move whitespace-pre-wrap rounded px-1.5 py-0.5 leading-tight ${
                                  isSel
                                    ? 'bg-white/70 ring-2 ring-indigo-500'
                                    : 'hover:ring-1 hover:ring-indigo-400'
                                }`}
                              >
                                {ann.text || 'Double-click to type'}
                              </div>
                            )}
                          </div>
                        )
                      }

                      // Resizable Image, Signature, Highlight, Rect, Whiteout
                      return (
                        <div
                          key={ann.id}
                          onPointerDown={startDrag}
                          style={{
                            left: `${ann.x * 100}%`,
                            top: `${ann.y * 100}%`,
                            width: `${ann.width * 100}%`,
                            height: `${ann.height * 100}%`,
                          }}
                          className={`absolute cursor-move touch-none ${
                            isSel ? 'ring-2 ring-indigo-500' : 'hover:ring-1 hover:ring-indigo-400'
                          }`}
                        >
                          {/* Floating contextual toolbar above image/box */}
                          {isSel && (
                            <div
                              onPointerDown={(e) => e.stopPropagation()}
                              className="absolute -top-10 left-0 z-30 flex items-center gap-1 whitespace-nowrap rounded-full border border-slate-200 bg-white/95 px-2 py-1 text-xs shadow-lg backdrop-blur-md dark:border-slate-700 dark:bg-slate-900/95"
                            >
                              {ann.type !== 'image' && ann.type !== 'whiteout' && (
                                <SmoothColorPicker
                                  value={ann.color}
                                  onChange={(hex) =>
                                    setAnnotations((prev) =>
                                      prev.map((a) =>
                                        a.id === ann.id && (a.type === 'rect' || a.type === 'highlight')
                                          ? { ...a, color: hex }
                                          : a,
                                      ),
                                    )
                                  }
                                  className="h-5 w-5 cursor-pointer rounded-full border border-slate-300 bg-transparent p-0"
                                />
                              )}
                              <span className="px-1 text-[10px] font-semibold text-slate-500">
                                Drag corners to resize
                              </span>
                              <button
                                onClick={() => {
                                  setAnnotations((prev) => prev.filter((a) => a.id !== ann.id))
                                  setSelectedAnnId(null)
                                }}
                                className="rounded-full p-1 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/60"
                                title="Delete"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          )}

                          {ann.type === 'image' ? (
                            <img
                              src={ann.dataUrl}
                              alt="Inserted"
                              draggable={false}
                              className="h-full w-full object-fill"
                            />
                          ) : (
                            <div
                              className="h-full w-full"
                              style={{
                                backgroundColor: ann.type === 'whiteout' ? '#ffffff' : ann.color,
                                opacity: ann.type === 'whiteout' ? 1 : ann.opacity,
                              }}
                            />
                          )}

                          {/* Direct 4-corner + 4-edge drag handles */}
                          {isSel && (
                            <>
                              {(
                                [
                                  { h: 'nw', cls: '-left-1.5 -top-1.5 cursor-nwse-resize' },
                                  { h: 'ne', cls: '-right-1.5 -top-1.5 cursor-nesw-resize' },
                                  { h: 'sw', cls: '-left-1.5 -bottom-1.5 cursor-nesw-resize' },
                                  { h: 'se', cls: '-right-1.5 -bottom-1.5 cursor-nwse-resize' },
                                  { h: 'n', cls: 'left-1/2 -top-1.5 -translate-x-1/2 cursor-ns-resize' },
                                  { h: 's', cls: 'left-1/2 -bottom-1.5 -translate-x-1/2 cursor-ns-resize' },
                                  { h: 'w', cls: '-left-1.5 top-1/2 -translate-y-1/2 cursor-ew-resize' },
                                  { h: 'e', cls: '-right-1.5 top-1/2 -translate-y-1/2 cursor-ew-resize' },
                                ] as const
                              ).map((handle) => (
                                <span
                                  key={handle.h}
                                  onPointerDown={(e) => startResize(e, handle.h)}
                                  className={`absolute z-20 h-3.5 w-3.5 rounded-full border-2 border-indigo-600 bg-white shadow-sm touch-none ${handle.cls}`}
                                />
                              ))}
                            </>
                          )}
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* ==================== 2. MERGE PDFs ==================== */}
      {activeTool === 'pdf-merge' && (
        <div className="space-y-5">
          <DropZone
            accept=".pdf,application/pdf"
            multiple
            compact={mergeList.length > 0}
            accent="rose"
            onFiles={(files) => void addMergeFiles(files)}
            title="Drop multiple PDF files to merge"
            subtitle="Reorder them below, then combine into a single crisp PDF."
          />

          {mergeList.length > 0 && (
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="font-display text-base font-bold">
                    {mergeList.length} PDFs queued (
                    {mergeList.reduce((acc, m) => acc + m.pages, 0)} total pages)
                  </h3>
                  <p className="text-xs text-slate-500">Use arrows to change merge order.</p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    onClick={() => setMergeList([])}
                    className="rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                  >
                    Clear All
                  </button>
                  <button
                    onClick={() => void previewMergedIn('organize')}
                    className="flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white shadow-xs hover:bg-indigo-500"
                  >
                    <Eye className="h-3.5 w-3.5" />
                    Preview & Reorder Pages
                  </button>
                  <button
                    onClick={() => void previewMergedIn('edit')}
                    className="flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-100 dark:border-rose-900 dark:bg-rose-950/60 dark:text-rose-300 dark:hover:bg-rose-900/60"
                  >
                    <FileEdit className="h-3.5 w-3.5" />
                    Merge & Edit
                  </button>
                  <button
                    onClick={runMerge}
                    className="flex items-center gap-2 rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white shadow-xs hover:bg-rose-500"
                  >
                    <Combine className="h-4 w-4" />
                    Quick Download
                  </button>
                </div>
              </div>

              <div className="space-y-2">
                {mergeList.map((item, idx) => (
                  <div
                    key={item.id}
                    className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/70 px-4 py-3 dark:border-slate-800 dark:bg-slate-800/50"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-rose-500/10 text-xs font-bold text-rose-600 dark:text-rose-400">
                        {idx + 1}
                      </span>
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold">{item.file.name}</p>
                        <p className="text-xs text-slate-500">
                          {item.pages} page{item.pages > 1 ? 's' : ''} • {formatBytes(item.file.size)}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        disabled={idx === 0}
                        onClick={() =>
                          setMergeList((prev) => {
                            const copy = [...prev]
                            ;[copy[idx - 1], copy[idx]] = [copy[idx], copy[idx - 1]]
                            return copy
                          })
                        }
                        className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-200 disabled:opacity-30 dark:hover:bg-slate-700"
                      >
                        <ArrowUp className="h-4 w-4" />
                      </button>
                      <button
                        disabled={idx === mergeList.length - 1}
                        onClick={() =>
                          setMergeList((prev) => {
                            const copy = [...prev]
                            ;[copy[idx + 1], copy[idx]] = [copy[idx], copy[idx + 1]]
                            return copy
                          })
                        }
                        className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-200 disabled:opacity-30 dark:hover:bg-slate-700"
                      >
                        <ArrowDown className="h-4 w-4" />
                      </button>
                      <button
                        onClick={() => setMergeList((prev) => prev.filter((x) => x.id !== item.id))}
                        className="rounded-lg p-1.5 text-rose-500 hover:bg-rose-100 dark:hover:bg-rose-950/60"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* ==================== 3. ORGANIZE / SPLIT / ROTATE ==================== */}
      {activeTool === 'pdf-organize' && (
        <div className="space-y-5">
          {!orgFile ? (
            <DropZone
              accept=".pdf,application/pdf"
              accent="rose"
              onFiles={(files) => void loadOrganizePdf(files[0])}
              title="Drop a PDF to split, rotate, reorder, or delete pages"
              subtitle="Visual page thumbnails make organizing large PDFs effortless."
            />
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
                <div>
                  <h3 className="font-display text-sm font-bold">{orgFile.name}</h3>
                  <p className="text-xs text-slate-500">
                    {orgPages.length} pages • {orgPages.filter((p) => p.selected).length} selected
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <div className="flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1 dark:border-slate-700 dark:bg-slate-800">
                    <input
                      value={rangeInput}
                      onChange={(e) => setRangeInput(e.target.value)}
                      placeholder="Range e.g. 1-3, 5"
                      className="w-32 bg-transparent text-xs focus:outline-none"
                    />
                    <button
                      onClick={() => void extractByRange()}
                      className="rounded-lg bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-rose-600 dark:bg-slate-700"
                    >
                      Extract Range
                    </button>
                  </div>
                  <button
                    onClick={() => {
                      setOrgFile(null)
                      setOrgBuffer(null)
                      setOrgPages([])
                    }}
                    className="rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
                  >
                    Open Another
                  </button>
                  <button
                    onClick={exportSplitZip}
                    className="rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
                  >
                    Split Every Page (ZIP)
                  </button>
                  <button
                    onClick={() => void exportOrganizedPdf(true)}
                    className="rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-500"
                  >
                    Extract Selected ({orgPages.filter((p) => p.selected).length})
                  </button>
                  <button
                    onClick={() => void exportOrganizedPdf(false)}
                    className="flex items-center gap-1.5 rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-500"
                  >
                    <Download className="h-3.5 w-3.5" /> Save All Pages
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
                {orgPages.map((pg, idx) => (
                  <div
                    key={pg.id}
                    draggable
                    onDragStart={() => setDragOrgIdx(idx)}
                    onDragOver={(e) => {
                      e.preventDefault()
                      if (dragOverOrgIdx !== idx) setDragOverOrgIdx(idx)
                    }}
                    onDragLeave={() => {
                      if (dragOverOrgIdx === idx) setDragOverOrgIdx(null)
                    }}
                    onDrop={(e) => {
                      e.preventDefault()
                      if (dragOrgIdx !== null && dragOrgIdx !== idx) {
                        setOrgPages((prev) => {
                          const next = [...prev]
                          const [moved] = next.splice(dragOrgIdx, 1)
                          next.splice(idx, 0, moved)
                          return next
                        })
                      }
                      setDragOrgIdx(null)
                      setDragOverOrgIdx(null)
                    }}
                    onDragEnd={() => {
                      setDragOrgIdx(null)
                      setDragOverOrgIdx(null)
                    }}
                    className={`flex cursor-grab flex-col rounded-2xl border bg-white p-2.5 shadow-xs transition active:cursor-grabbing dark:bg-slate-900 ${
                      dragOverOrgIdx === idx
                        ? 'scale-[1.02] border-rose-500 ring-2 ring-rose-500/30'
                        : pg.selected
                          ? 'border-indigo-400 ring-2 ring-indigo-500/20'
                          : 'border-slate-200 opacity-75 dark:border-slate-800'
                    }`}
                  >
                    <div
                      onClick={() =>
                        setOrgPages((prev) =>
                          prev.map((p) => (p.id === pg.id ? { ...p, selected: !p.selected } : p)),
                        )
                      }
                      className="relative flex h-44 cursor-pointer items-center justify-center overflow-hidden rounded-xl bg-slate-100 dark:bg-slate-950"
                    >
                      <img
                        src={pg.dataUrl}
                        alt={`Page ${pg.pageNumber}`}
                        style={{ transform: `rotate(${pg.rotation}deg)` }}
                        className="max-h-full max-w-full object-contain transition-transform duration-200"
                      />
                      <span
                        className={`absolute left-2 top-2 flex h-5 w-5 items-center justify-center rounded-md text-[10px] font-bold ${
                          pg.selected ? 'bg-indigo-600 text-white' : 'bg-white/90 text-slate-500'
                        }`}
                      >
                        {pg.selected ? <Check className="h-3 w-3" /> : idx + 1}
                      </span>
                    </div>

                    <div className="mt-2 flex items-center justify-between">
                      <span className="flex items-center gap-1 text-[11px] font-semibold text-slate-500">
                        <GripVertical className="h-3.5 w-3.5 opacity-60" />
                        Pg {idx + 1}
                      </span>
                      <div className="flex items-center gap-0.5">
                        <button
                          disabled={idx === 0}
                          onClick={() =>
                            setOrgPages((prev) => {
                              const copy = [...prev]
                              ;[copy[idx - 1], copy[idx]] = [copy[idx], copy[idx - 1]]
                              return copy
                            })
                          }
                          className="rounded p-1 text-slate-500 hover:bg-slate-100 disabled:opacity-30 dark:hover:bg-slate-800"
                          title="Move left"
                        >
                          <ArrowLeft className="h-3.5 w-3.5" />
                        </button>
                        <button
                          disabled={idx === orgPages.length - 1}
                          onClick={() =>
                            setOrgPages((prev) => {
                              const copy = [...prev]
                              ;[copy[idx + 1], copy[idx]] = [copy[idx], copy[idx + 1]]
                              return copy
                            })
                          }
                          className="rounded p-1 text-slate-500 hover:bg-slate-100 disabled:opacity-30 dark:hover:bg-slate-800"
                          title="Move right"
                        >
                          <ArrowRight className="h-3.5 w-3.5" />
                        </button>
                        <button
                          onClick={() =>
                            setOrgPages((prev) =>
                              prev.map((p) =>
                                p.id === pg.id ? { ...p, rotation: (p.rotation + 90) % 360 } : p,
                              ),
                            )
                          }
                          className="rounded p-1 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                          title="Rotate 90°"
                        >
                          <RotateCw className="h-3.5 w-3.5" />
                        </button>
                        <button
                          onClick={() => setOrgPages((prev) => prev.filter((p) => p.id !== pg.id))}
                          className="rounded p-1 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/60"
                          title="Delete page"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      )}

      {/* ==================== 4. IMAGES TO PDF ==================== */}
      {activeTool === 'pdf-from-images' && (
        <div className="grid gap-6 lg:grid-cols-12">
          <div className="space-y-4 lg:col-span-8">
            <DropZone
              accept="image/*"
              multiple
              compact={imgItems.length > 0}
              accent="rose"
              onFiles={(files) => void addImagesForPdf(files)}
              title="Drop images (JPG, PNG, WebP) to build a PDF"
              subtitle="Arrange photos in any order and configure custom page layouts."
            />

            {imgItems.length > 0 && (
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                {imgItems.map((item, idx) => (
                  <div
                    key={item.id}
                    draggable
                    onDragStart={() => setDragImgIdx(idx)}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={(e) => {
                      e.preventDefault()
                      if (dragImgIdx !== null && dragImgIdx !== idx) {
                        setImgItems((prev) => {
                          const next = [...prev]
                          const [moved] = next.splice(dragImgIdx, 1)
                          next.splice(idx, 0, moved)
                          return next
                        })
                      }
                      setDragImgIdx(null)
                    }}
                    className="cursor-grab rounded-2xl border border-slate-200 bg-white p-2.5 active:cursor-grabbing dark:border-slate-800 dark:bg-slate-900"
                  >
                    <img
                      src={item.previewUrl}
                      alt={item.name}
                      className="h-36 w-full rounded-xl bg-slate-100 object-contain dark:bg-slate-950"
                    />
                    <div className="mt-2 flex items-center justify-between gap-1">
                      <span className="truncate text-[11px] font-medium text-slate-600 dark:text-slate-300">
                        {idx + 1}. {item.name}
                      </span>
                      <div className="flex items-center">
                        <button
                          disabled={idx === 0}
                          onClick={() =>
                            setImgItems((prev) => {
                              const c = [...prev]
                              ;[c[idx - 1], c[idx]] = [c[idx], c[idx - 1]]
                              return c
                            })
                          }
                          className="rounded p-1 text-slate-400 hover:text-slate-700 disabled:opacity-30 dark:hover:text-white"
                        >
                          <ArrowLeft className="h-3 w-3" />
                        </button>
                        <button
                          onClick={() => setImgItems((prev) => prev.filter((x) => x.id !== item.id))}
                          className="rounded p-1 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/50"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Layout Controls */}
          <div className="h-fit rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900 lg:col-span-4">
            <h3 className="font-display text-base font-bold">PDF Layout Settings</h3>
            <div className="mt-4 space-y-4 text-xs">
              <div>
                <label className="mb-1.5 block font-semibold text-slate-600 dark:text-slate-300">
                  Page Size
                </label>
                <div className="grid grid-cols-3 gap-1.5">
                  {(['A4', 'Letter', 'Fit'] as const).map((sz) => (
                    <button
                      key={sz}
                      onClick={() => setImgPdfOpts((o) => ({ ...o, pageSize: sz }))}
                      className={`rounded-xl py-2 font-semibold ${
                        imgPdfOpts.pageSize === sz
                          ? 'bg-rose-600 text-white'
                          : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                      }`}
                    >
                      {sz}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="mb-1.5 block font-semibold text-slate-600 dark:text-slate-300">
                  Orientation
                </label>
                <div className="grid grid-cols-2 gap-1.5">
                  {(['portrait', 'landscape'] as const).map((ori) => (
                    <button
                      key={ori}
                      onClick={() => setImgPdfOpts((o) => ({ ...o, orientation: ori }))}
                      className={`rounded-xl py-2 font-semibold capitalize ${
                        imgPdfOpts.orientation === ori
                          ? 'bg-rose-600 text-white'
                          : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                      }`}
                    >
                      {ori}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="mb-1.5 block font-semibold text-slate-600 dark:text-slate-300">
                  Images per Page (Grid)
                </label>
                <div className="grid grid-cols-3 gap-1.5">
                  {(['1-up', '2-up', '4-up'] as const).map((lay) => (
                    <button
                      key={lay}
                      onClick={() => setImgPdfOpts((o) => ({ ...o, layout: lay }))}
                      className={`rounded-xl py-2 font-semibold ${
                        imgPdfOpts.layout === lay
                          ? 'bg-rose-600 text-white'
                          : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                      }`}
                    >
                      {lay}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="mb-1.5 block font-semibold text-slate-600 dark:text-slate-300">
                  Page Margins
                </label>
                <div className="grid grid-cols-5 gap-1">
                  {(
                    [
                      { label: 'None', val: 0 },
                      { label: 'Small', val: 16 },
                      { label: 'Medium', val: 36 },
                      { label: 'Large', val: 56 },
                    ] as const
                  ).map((preset) => (
                    <button
                      key={preset.label}
                      onClick={() => {
                        setCustomMarginMode(false)
                        setImgPdfOpts((o) => ({ ...o, margin: preset.val }))
                      }}
                      className={`rounded-xl py-2 text-[11px] font-semibold ${
                        !customMarginMode && imgPdfOpts.margin === preset.val
                          ? 'bg-rose-600 text-white'
                          : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                      }`}
                    >
                      {preset.label}
                    </button>
                  ))}
                  <button
                    onClick={() => setCustomMarginMode(true)}
                    className={`rounded-xl py-2 text-[11px] font-semibold ${
                      customMarginMode
                        ? 'bg-rose-600 text-white'
                        : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                    }`}
                  >
                    Custom
                  </button>
                </div>
                {customMarginMode && (
                  <div className="mt-2 flex items-center gap-2">
                    <input
                      type="number"
                      min={0}
                      max={120}
                      value={imgPdfOpts.margin}
                      onChange={(e) =>
                        setImgPdfOpts((o) => ({
                          ...o,
                          margin: Math.max(0, Math.min(120, Number(e.target.value))),
                        }))
                      }
                      className="w-24 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 font-mono dark:border-slate-700 dark:bg-slate-800"
                    />
                    <span className="text-[11px] text-slate-500">
                      pt ({Math.round(imgPdfOpts.margin * 0.353)} mm)
                    </span>
                  </div>
                )}
              </div>

              {/* Live Page Preview */}
              <div className="rounded-2xl border border-slate-200 bg-slate-100/80 p-3 dark:border-slate-800 dark:bg-slate-950/60">
                <span className="mb-2 block text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  Live Page Preview ({imgPdfOpts.pageSize} {imgPdfOpts.orientation})
                </span>
                <div className="flex justify-center">
                  <div
                    style={{
                      aspectRatio:
                        imgPdfOpts.orientation === 'portrait'
                          ? imgPdfOpts.pageSize === 'Letter'
                            ? '612 / 792'
                            : '595 / 842'
                          : imgPdfOpts.pageSize === 'Letter'
                            ? '792 / 612'
                            : '842 / 595',
                      padding: `${Math.round((imgPdfOpts.margin / 600) * 180)}px`,
                    }}
                    className="grid w-44 gap-1 rounded border border-slate-300 bg-white shadow-md transition-all duration-200"
                  >
                    <div
                      className={`grid h-full w-full gap-1 ${
                        imgPdfOpts.layout === '4-up'
                          ? 'grid-cols-2 grid-rows-2'
                          : imgPdfOpts.layout === '2-up' && imgPdfOpts.orientation === 'landscape'
                            ? 'grid-cols-2 grid-rows-1'
                            : imgPdfOpts.layout === '2-up'
                              ? 'grid-cols-1 grid-rows-2'
                              : 'grid-cols-1 grid-rows-1'
                      }`}
                    >
                      {Array.from({
                        length: imgPdfOpts.layout === '4-up' ? 4 : imgPdfOpts.layout === '2-up' ? 2 : 1,
                      }).map((_, i) => (
                        <div
                          key={i}
                          className="flex items-center justify-center overflow-hidden rounded-[2px] bg-slate-100"
                        >
                          {imgItems[i] ? (
                            <img
                              src={imgItems[i].previewUrl}
                              alt=""
                              className={`h-full w-full ${imgPdfOpts.fitMode === 'cover' ? 'object-cover' : 'object-contain'}`}
                            />
                          ) : (
                            <span className="text-[9px] font-semibold text-slate-400">Img {i + 1}</span>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>

              <div className="mt-2 flex gap-2">
                {imgItems.length > 0 && (
                  <button
                    onClick={() => setImgItems([])}
                    className="flex items-center justify-center gap-1 rounded-xl border border-slate-200 px-3 py-3 text-xs font-semibold text-slate-600 hover:bg-rose-50 hover:text-rose-600 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-rose-950/50 dark:hover:text-rose-400"
                  >
                    <X className="h-3.5 w-3.5" /> Clear
                  </button>
                )}
                <button
                  disabled={!imgItems.length || busy}
                  onClick={buildPdfFromImages}
                  className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-rose-600 py-3 text-sm font-semibold text-white shadow-sm hover:bg-rose-500 disabled:opacity-40"
                >
                  <Download className="h-4 w-4" />
                  Generate PDF ({imgItems.length} images)
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ==================== 5. PDF TO IMAGES ==================== */}
      {activeTool === 'pdf-to-images' && (
        <div className="space-y-5">
          <DropZone
            accept=".pdf,application/pdf"
            compact={!!p2iFile}
            accent="rose"
            onFiles={(files) => {
              setP2iFile(files[0])
              setP2iResults([])
              setP2iZip(null)
            }}
            title={p2iFile ? `Loaded: ${p2iFile.name}` : 'Drop a PDF to export pages as PNG / JPG / WebP'}
            subtitle="Choose resolution & format, then download individual pages or all as a ZIP."
          />

          {p2iFile && (
            <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
              <div className="flex flex-wrap items-center gap-4 text-xs">
                <label className="flex items-center gap-2 font-semibold">
                  Format:
                  <select
                    value={p2iFormat}
                    onChange={(e) => setP2iFormat(e.target.value as typeof p2iFormat)}
                    className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-800"
                  >
                    <option value="image/png">PNG (Lossless)</option>
                    <option value="image/jpeg">JPEG (Smaller)</option>
                    <option value="image/webp">WebP (Modern)</option>
                  </select>
                </label>
                <label className="flex items-center gap-2 font-semibold">
                  Resolution:
                  <select
                    value={p2iScale}
                    onChange={(e) => setP2iScale(Number(e.target.value))}
                    className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-800"
                  >
                    <option value={1}>1× (72 DPI)</option>
                    <option value={1.5}>1.5× (108 DPI)</option>
                    <option value={2}>2× (144 DPI, Sharp)</option>
                    <option value={3}>3× (216 DPI, Print)</option>
                  </select>
                </label>
                {p2iFormat !== 'image/png' && (
                  <label className="flex items-center gap-2 font-semibold">
                    Quality ({Math.round(p2iQuality * 100)}%):
                    <input
                      type="range"
                      min={0.5}
                      max={1}
                      step={0.05}
                      value={p2iQuality}
                      onChange={(e) => setP2iQuality(Number(e.target.value))}
                      className="w-24 accent-rose-600"
                    />
                  </label>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  onClick={runPdfToImages}
                  className="rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-500"
                >
                  Render Pages
                </button>
                <button
                  onClick={() => void runExtractEmbeddedImages()}
                  className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-100 dark:border-rose-900 dark:bg-rose-950/60 dark:text-rose-300 dark:hover:bg-rose-900/60"
                >
                  Extract Embedded Photos
                </button>
                {p2iZip && (
                  <button
                    onClick={() => downloadBlob(p2iZip, `${stripExtension(p2iFile.name)}_images.zip`)}
                    className="flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-500"
                  >
                    <Download className="h-3.5 w-3.5" /> Pages (ZIP)
                  </button>
                )}
                {embeddedZip && (
                  <button
                    onClick={() => downloadBlob(embeddedZip, `${stripExtension(p2iFile.name)}_embedded_photos.zip`)}
                    className="flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500"
                  >
                    <Download className="h-3.5 w-3.5" /> Embedded Photos (ZIP)
                  </button>
                )}
                <button
                  onClick={() => {
                    setP2iFile(null)
                    setP2iResults([])
                    setP2iZip(null)
                    setEmbeddedImgs([])
                    setEmbeddedZip(null)
                  }}
                  className="flex items-center gap-1 rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-rose-50 hover:text-rose-600 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-rose-950/50 dark:hover:text-rose-400"
                >
                  <X className="h-3.5 w-3.5" /> Clear
                </button>
              </div>
            </div>
          )}

          {embeddedImgs.length > 0 && (
            <div className="space-y-3">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">
                Extracted Embedded Photos ({embeddedImgs.length})
              </h3>
              <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4">
                {embeddedImgs.map((img) => (
                  <div
                    key={img.id}
                    className="rounded-2xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900"
                  >
                    <img
                      src={img.dataUrl}
                      alt={img.fileName}
                      className="h-40 w-full rounded-lg bg-slate-100 object-contain dark:bg-slate-950"
                    />
                    <div className="mt-2.5 flex items-center justify-between gap-1">
                      <span className="truncate text-[11px] font-semibold">
                        Pg {img.pageNumber} ({img.width}×{img.height})
                      </span>
                      <button
                        onClick={() => downloadBlob(img.blob, img.fileName)}
                        className="rounded-lg bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-600 dark:bg-slate-800"
                      >
                        Save
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {p2iResults.length > 0 && (
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4">
              {p2iResults.map((img) => (
                <div
                  key={img.pageNumber}
                  className="rounded-2xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900"
                >
                  <img
                    src={img.dataUrl}
                    alt={img.fileName}
                    className="h-44 w-full rounded-lg bg-slate-100 object-contain dark:bg-slate-950"
                  />
                  <div className="mt-2.5 flex items-center justify-between">
                    <span className="text-xs font-semibold">Page {img.pageNumber}</span>
                    <button
                      onClick={() => downloadBlob(img.blob, img.fileName)}
                      className="rounded-lg bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-rose-600 dark:bg-slate-800"
                    >
                      Download
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ==================== 6. WATERMARK, PAGE NUMBERS & COMPRESS ==================== */}
      {activeTool === 'pdf-tools' && (
        <div className="space-y-5">
          <DropZone
            accept=".pdf,application/pdf"
            compact={!!utilFile}
            accent="rose"
            onFiles={(files) => setUtilFile(files[0])}
            title={
              utilFile
                ? `Loaded: ${utilFile.name} (${formatBytes(utilFile.size)})`
                : 'Drop a PDF to watermark, number pages, strip metadata, or compress'
            }
          />

          {utilFile && (
            <div className="space-y-4">
              <div className="flex items-center justify-between rounded-2xl border border-slate-200 bg-white px-4 py-2.5 text-xs dark:border-slate-800 dark:bg-slate-900">
                <span className="truncate font-semibold">
                  Active PDF: {utilFile.name} ({formatBytes(utilFile.size)})
                </span>
                <button
                  onClick={() => setUtilFile(null)}
                  className="flex items-center gap-1 rounded-xl border border-slate-200 px-3 py-1 font-semibold text-slate-600 hover:bg-rose-50 hover:text-rose-600 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-rose-950/50 dark:hover:text-rose-400"
                >
                  <X className="h-3.5 w-3.5" /> Clear PDF
                </button>
              </div>
              <div className="grid gap-5 md:grid-cols-2">
              {/* Watermark & Page Numbers */}
              <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
                <h3 className="font-display text-base font-bold">Watermark & Page Numbers</h3>
                <div className="mt-4 space-y-3 text-xs">
                  <div>
                    <label className="mb-1 block font-semibold">Watermark Text (leave empty for none)</label>
                    <input
                      value={wmText}
                      onChange={(e) => setWmText(e.target.value)}
                      className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 dark:border-slate-700 dark:bg-slate-800"
                    />
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    <label className="block">
                      <span className="mb-1 block font-semibold">Color</span>
                      <SmoothColorPicker
                        value={wmColor}
                        onChange={setWmColor}
                        className="h-9 w-full cursor-pointer rounded-lg border border-slate-200"
                      />
                    </label>
                    <label className="block">
                      <span className="mb-1 block font-semibold">Size ({wmSize}pt)</span>
                      <input
                        type="range"
                        min={20}
                        max={90}
                        value={wmSize}
                        onChange={(e) => setWmSize(Number(e.target.value))}
                        className="mt-2 w-full accent-rose-600"
                      />
                    </label>
                    <label className="block">
                      <span className="mb-1 block font-semibold">Opacity ({Math.round(wmOpacity * 100)}%)</span>
                      <input
                        type="range"
                        min={0.05}
                        max={0.6}
                        step={0.03}
                        value={wmOpacity}
                        onChange={(e) => setWmOpacity(Number(e.target.value))}
                        className="mt-2 w-full accent-rose-600"
                      />
                    </label>
                  </div>

                  <label className="flex items-center gap-2 pt-1 font-semibold">
                    <input
                      type="checkbox"
                      checked={addPageNums}
                      onChange={(e) => setAddPageNums(e.target.checked)}
                      className="accent-rose-600"
                    />
                    Add page numbers ("Page 1 of N")
                  </label>
                  {addPageNums && (
                    <select
                      value={pageNumPos}
                      onChange={(e) => setPageNumPos(e.target.value as typeof pageNumPos)}
                      className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 dark:border-slate-700 dark:bg-slate-800"
                    >
                      <option value="bottom-center">Bottom Center</option>
                      <option value="bottom-right">Bottom Right</option>
                      <option value="top-right">Top Right</option>
                    </select>
                  )}

                  <label className="flex items-center gap-2 font-semibold">
                    <input
                      type="checkbox"
                      checked={stripMeta}
                      onChange={(e) => setStripMeta(e.target.checked)}
                      className="accent-rose-600"
                    />
                    Strip author & document metadata for privacy
                  </label>

                  <button
                    onClick={runWatermarkAndNumbers}
                    className="mt-2 flex w-full items-center justify-center gap-2 rounded-xl bg-rose-600 py-2.5 text-sm font-semibold text-white hover:bg-rose-500"
                  >
                    <Download className="h-4 w-4" /> Apply & Download PDF
                  </button>
                </div>
              </div>

              {/* Compress PDF */}
              <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
                <h3 className="font-display text-base font-bold">Compress PDF Size</h3>
                <p className="mt-1 text-xs text-slate-500">
                  Rasterizes pages into JPEG images to shrink heavy scanned PDFs. Note: text will no longer be selectable, and already-compact PDFs may grow larger.
                </p>
                {compressStats && (
                  <div className="mt-3 flex items-center justify-between rounded-xl border border-indigo-200 bg-indigo-50/70 px-3 py-2 text-xs font-semibold text-indigo-800 dark:border-indigo-900 dark:bg-indigo-950/40 dark:text-indigo-200">
                    <span>
                      {formatBytes(compressStats.orig)} -&gt; {formatBytes(compressStats.next)}
                    </span>
                    <span
                      className={
                        compressStats.next <= compressStats.orig
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-amber-600 dark:text-amber-400'
                      }
                    >
                      {compressStats.next <= compressStats.orig
                        ? `-${Math.round((1 - compressStats.next / compressStats.orig) * 100)}% saved`
                        : `+${Math.round((compressStats.next / compressStats.orig - 1) * 100)}% larger`}
                    </span>
                  </div>
                )}
                <div className="mt-4 space-y-4 text-xs">
                  <div>
                    <label className="mb-1 flex justify-between font-semibold">
                      <span>JPEG Quality</span>
                      <span>{Math.round(compressQuality * 100)}%</span>
                    </label>
                    <input
                      type="range"
                      min={0.35}
                      max={0.92}
                      step={0.05}
                      value={compressQuality}
                      onChange={(e) => setCompressQuality(Number(e.target.value))}
                      className="w-full accent-indigo-600"
                    />
                  </div>
                  <div>
                    <label className="mb-1 flex justify-between font-semibold">
                      <span>Page Resolution Scale</span>
                      <span>{compressScale}×</span>
                    </label>
                    <input
                      type="range"
                      min={0.75}
                      max={2}
                      step={0.25}
                      value={compressScale}
                      onChange={(e) => setCompressScale(Number(e.target.value))}
                      className="w-full accent-indigo-600"
                    />
                  </div>
                  <button
                    onClick={runCompressPdf}
                    className="flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 py-2.5 text-sm font-semibold text-white hover:bg-indigo-500"
                  >
                    <Download className="h-4 w-4" /> Compress & Download PDF
                  </button>
                </div>
              </div>

              {/* Crop Margins & Grayscale */}
              <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
                <h3 className="flex items-center gap-2 font-display text-base font-bold">
                  <Crop className="h-4 w-4 text-rose-500" /> Crop Margins & Grayscale
                </h3>
                <p className="mt-1 text-xs text-slate-500">
                  Trim whitespace around every page or convert a color PDF into crisp black & white.
                </p>
                <div className="mt-4 space-y-3 text-xs">
                  <div className="grid grid-cols-2 gap-3">
                    {[
                      { label: 'Top', val: cropTop, set: setCropTop },
                      { label: 'Bottom', val: cropBottom, set: setCropBottom },
                      { label: 'Left', val: cropLeft, set: setCropLeft },
                      { label: 'Right', val: cropRight, set: setCropRight },
                    ].map((edge) => (
                      <label key={edge.label} className="block">
                        <span className="flex justify-between font-semibold">
                          <span>{edge.label} Trim</span>
                          <span>{edge.val}%</span>
                        </span>
                        <input
                          type="range"
                          min={0}
                          max={35}
                          value={edge.val}
                          onChange={(e) => edge.set(Number(e.target.value))}
                          className="w-full accent-rose-600"
                        />
                      </label>
                    ))}
                  </div>
                  <div className="grid grid-cols-2 gap-2 pt-1">
                    <button
                      onClick={runCropPdf}
                      className="flex items-center justify-center gap-1.5 rounded-xl bg-rose-600 py-2.5 text-xs font-semibold text-white hover:bg-rose-500"
                    >
                      <Crop className="h-3.5 w-3.5" /> Crop & Download
                    </button>
                    <button
                      onClick={runGrayscalePdf}
                      className="flex items-center justify-center gap-1.5 rounded-xl bg-slate-900 py-2.5 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-slate-700"
                    >
                      <Download className="h-3.5 w-3.5" /> Convert Grayscale
                    </button>
                  </div>
                </div>
              </div>

              {/* Headers, Footers & Metadata */}
              <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
                <h3 className="font-display text-base font-bold">Headers, Footers & Metadata</h3>
                <p className="mt-1 text-xs text-slate-500">
                  Use <code className="rounded bg-slate-100 px-1 dark:bg-slate-800">{'{page}'}</code> and{' '}
                  <code className="rounded bg-slate-100 px-1 dark:bg-slate-800">{'{total}'}</code> for dynamic numbering.
                </p>
                <div className="mt-4 space-y-2.5 text-xs">
                  <input
                    value={headerText}
                    onChange={(e) => setHeaderText(e.target.value)}
                    placeholder="Header text (e.g. Company Confidential)"
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 dark:border-slate-700 dark:bg-slate-800"
                  />
                  <input
                    value={footerText}
                    onChange={(e) => setFooterText(e.target.value)}
                    placeholder="Footer text (e.g. Page {page} of {total})"
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 dark:border-slate-700 dark:bg-slate-800"
                  />
                  <div className="grid grid-cols-3 gap-2">
                    <input
                      value={metaTitle}
                      onChange={(e) => setMetaTitle(e.target.value)}
                      placeholder="PDF Title"
                      className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2 dark:border-slate-700 dark:bg-slate-800"
                    />
                    <input
                      value={metaAuthor}
                      onChange={(e) => setMetaAuthor(e.target.value)}
                      placeholder="Author"
                      className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2 dark:border-slate-700 dark:bg-slate-800"
                    />
                    <input
                      value={metaSubject}
                      onChange={(e) => setMetaSubject(e.target.value)}
                      placeholder="Subject"
                      className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2 dark:border-slate-700 dark:bg-slate-800"
                    />
                  </div>
                  <button
                    onClick={runHeaderFooterMeta}
                    className="flex w-full items-center justify-center gap-2 rounded-xl bg-slate-900 py-2.5 text-xs font-semibold text-white hover:bg-indigo-600 dark:bg-indigo-600 dark:hover:bg-indigo-500"
                  >
                    <Download className="h-3.5 w-3.5" /> Apply & Download PDF
                  </button>
                </div>
              </div>

              {/* Protect PDF (Password Encryption) */}
              <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
                <h3 className="flex items-center gap-2 font-display text-base font-bold">
                  <Lock className="h-4 w-4 text-indigo-500" /> Protect PDF (Password)
                </h3>
                <p className="mt-1 text-xs text-slate-500">
                  Standard PDF password protection (RC4-128 compatibility encryption) and permission restrictions. Best for casual sharing rather than high-security archives.
                </p>
                <div className="mt-4 space-y-3 text-xs">
                  <input
                    type="password"
                    value={protectPassword}
                    onChange={(e) => setProtectPassword(e.target.value)}
                    placeholder="Enter password to open PDF..."
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 dark:border-slate-700 dark:bg-slate-800"
                  />
                  <div className="flex flex-wrap gap-4 pt-0.5">
                    <label className="flex items-center gap-1.5 font-semibold">
                      <input
                        type="checkbox"
                        checked={allowPrinting}
                        onChange={(e) => setAllowPrinting(e.target.checked)}
                        className="accent-indigo-600"
                      />
                      Allow Printing
                    </label>
                    <label className="flex items-center gap-1.5 font-semibold">
                      <input
                        type="checkbox"
                        checked={allowCopying}
                        onChange={(e) => setAllowCopying(e.target.checked)}
                        className="accent-indigo-600"
                      />
                      Allow Copying
                    </label>
                    <label className="flex items-center gap-1.5 font-semibold">
                      <input
                        type="checkbox"
                        checked={allowModifying}
                        onChange={(e) => setAllowModifying(e.target.checked)}
                        className="accent-indigo-600"
                      />
                      Allow Editing
                    </label>
                  </div>
                  <button
                    onClick={() => void runProtectPdf()}
                    className="flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 py-2.5 text-xs font-semibold text-white hover:bg-indigo-500"
                  >
                    <Lock className="h-3.5 w-3.5" /> Protect & Download PDF
                  </button>
                </div>
              </div>

              {/* Unlock PDF & Flatten Forms */}
              <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
                <h3 className="flex items-center gap-2 font-display text-base font-bold">
                  <Unlock className="h-4 w-4 text-emerald-500" /> Unlock PDF & Flatten Forms
                </h3>
                <p className="mt-1 text-xs text-slate-500">
                  Remove a known password (outputs high-res rasterized pages), or flatten fillable form fields.
                </p>
                <div className="mt-4 space-y-3 text-xs">
                  <div className="flex gap-2">
                    <input
                      type="password"
                      value={unlockPassword}
                      onChange={(e) => setUnlockPassword(e.target.value)}
                      placeholder="Current PDF password..."
                      className="flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 dark:border-slate-700 dark:bg-slate-800"
                    />
                    <button
                      onClick={() => void runUnlockPdf()}
                      className="flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 font-semibold text-white hover:bg-emerald-500"
                    >
                      <Unlock className="h-3.5 w-3.5" /> Unlock
                    </button>
                  </div>

                  <div className="border-t border-slate-100 pt-3 dark:border-slate-800">
                    <button
                      onClick={() => void runFlattenForms()}
                      className="flex w-full items-center justify-center gap-2 rounded-xl border border-slate-200 bg-slate-50 py-2.5 text-xs font-semibold text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
                    >
                      <Layers className="h-3.5 w-3.5 text-rose-500" /> Flatten Interactive Form Fields
                    </button>
                  </div>
                </div>
              </div>
            </div>
            </div>
          )}

          {/* Fillable Form Editor, Batch Watermark/Compress ZIP, and Visual PDF Pixel Diff */}
          <PdfAdvancedTools
            utilFile={utilFile}
            wmText={wmText}
            wmColor={wmColor}
            wmOpacity={wmOpacity}
            wmSize={wmSize}
            addPageNums={addPageNums}
            pageNumPos={pageNumPos}
            compressQuality={compressQuality}
            compressScale={compressScale}
            notify={notify}
          />
        </div>
      )}

      <SignatureModal
        open={sigModalOpen}
        onClose={() => setSigModalOpen(false)}
        onSave={handleInsertSignature}
      />
    </div>
  )
}
