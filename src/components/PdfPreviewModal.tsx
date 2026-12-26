'use client'

import React, { useCallback, useEffect, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, Download, Loader2, X, ZoomIn, ZoomOut } from 'lucide-react'
import type { PDFDocumentProxy, RenderTask } from 'pdfjs-dist/types/src/display/api'
import { openPdfDocument } from '../utils/pdfEngine'
import { downloadBlob, formatBytes } from '../utils/formatters'

interface PdfPreviewModalProps {
  pdfBytes: Uint8Array | null
  fileName: string
  onClose: () => void
}

export const PdfPreviewModal: React.FC<PdfPreviewModalProps> = ({
  pdfBytes,
  fileName,
  onClose,
}) => {
  const [pageState, setPageState] = useState<{ bytes: Uint8Array | null; page: number }>({
    bytes: pdfBytes,
    page: 1,
  })
  const pageNumber = pageState.bytes === pdfBytes ? pageState.page : 1
  const setPageNumber = useCallback(
    (updater: number | ((p: number) => number)) => {
      setPageState((prev) => {
        const cur = prev.bytes === pdfBytes ? prev.page : 1
        const next = typeof updater === 'function' ? updater(cur) : updater
        return { bytes: pdfBytes, page: next }
      })
    },
    [pdfBytes],
  )
  const [numPages, setNumPages] = useState(1)
  const [zoom, setZoom] = useState(1.25)
  const [pageImage, setPageImage] = useState<string>('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [docReadyVersion, setDocReadyVersion] = useState(0)

  const docHandleRef = useRef<{ pdf: PDFDocumentProxy; destroy: () => Promise<void> } | null>(null)
  const renderTaskRef = useRef<RenderTask | null>(null)

  // Open & cache PDF document once per pdfBytes
  useEffect(() => {
    if (!pdfBytes) return
    let cancelled = false
    let localHandle: { pdf: PDFDocumentProxy; destroy: () => Promise<void> } | null = null

    const loadDoc = async () => {
      setLoading(true)
      setError(null)
      try {
        const buf = pdfBytes.slice().buffer
        const handle = await openPdfDocument(buf)
        if (cancelled) {
          await handle.destroy()
          return
        }
        localHandle = handle
        docHandleRef.current = handle
        setNumPages(handle.pdf.numPages)
        setDocReadyVersion((v) => v + 1)
      } catch (e) {
        if (!cancelled) {
          setError(String(e))
          setLoading(false)
        }
      }
    }

    void loadDoc()
    return () => {
      cancelled = true
      if (renderTaskRef.current) {
        try {
          renderTaskRef.current.cancel()
        } catch {
          // ignore
        }
        renderTaskRef.current = null
      }
      if (localHandle) {
        void localHandle.destroy()
        if (docHandleRef.current === localHandle) docHandleRef.current = null
      }
    }
  }, [pdfBytes])

  // Render active page at current zoom using cached PDF handle
  useEffect(() => {
    const handle = docHandleRef.current
    if (!pdfBytes || !handle) return
    let cancelled = false

    const renderPage = async () => {
      setLoading(true)
      setError(null)
      if (renderTaskRef.current) {
        try {
          renderTaskRef.current.cancel()
        } catch {
          // ignore
        }
        renderTaskRef.current = null
      }
      try {
        const safePage = Math.min(Math.max(1, pageNumber), handle.pdf.numPages)
        const page = await handle.pdf.getPage(safePage)
        if (cancelled) {
          page.cleanup()
          return
        }
        const viewport = page.getViewport({ scale: zoom * 1.4 })
        const canvas = document.createElement('canvas')
        canvas.width = Math.max(1, Math.floor(viewport.width))
        canvas.height = Math.max(1, Math.floor(viewport.height))
        const ctx = canvas.getContext('2d')!
        ctx.fillStyle = '#ffffff'
        ctx.fillRect(0, 0, canvas.width, canvas.height)
        const task = page.render({ canvasContext: ctx, viewport, canvas })
        renderTaskRef.current = task
        await task.promise
        page.cleanup()
        if (!cancelled) {
          setPageImage(canvas.toDataURL('image/png'))
        }
      } catch (e) {
        const msg = String(e)
        if (!cancelled && !msg.includes('RenderingCancelledException')) {
          setError(msg)
        }
      } finally {
        if (!cancelled) setLoading(false)
      }
    }

    void renderPage()
    return () => {
      cancelled = true
      if (renderTaskRef.current) {
        try {
          renderTaskRef.current.cancel()
        } catch {
          // ignore
        }
        renderTaskRef.current = null
      }
    }
  }, [pdfBytes, docReadyVersion, pageNumber, zoom])

  useEffect(() => {
    if (!pdfBytes) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
      if (e.key === 'ArrowRight') setPageNumber((p) => Math.min(numPages, p + 1))
      if (e.key === 'ArrowLeft') setPageNumber((p) => Math.max(1, p - 1))
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [pdfBytes, numPages, onClose, setPageNumber])

  if (!pdfBytes) return null

  const handleDownload = () => {
    const outName = fileName.toLowerCase().endsWith('.pdf') ? fileName : `${fileName}.pdf`
    downloadBlob(new Blob([pdfBytes.slice()], { type: 'application/pdf' }), outName)
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
          <div className="min-w-0">
            <h3 className="font-display truncate text-sm font-bold text-slate-900 dark:text-white">
              PDF Preview: {fileName}
            </h3>
            <p className="text-[11px] text-slate-500">
              {numPages} {numPages === 1 ? 'page' : 'pages'} • {formatBytes(pdfBytes.byteLength)}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            {/* Pagination */}
            <div className="flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-1.5 py-1 dark:border-slate-700 dark:bg-slate-800">
              <button
                onClick={() => setPageNumber((p) => Math.max(1, p - 1))}
                disabled={pageNumber <= 1}
                className="rounded-lg p-1 text-slate-600 hover:bg-slate-200 disabled:opacity-40 dark:text-slate-300 dark:hover:bg-slate-700"
                title="Previous page"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
              <span className="px-1.5 font-semibold tabular-nums">
                {pageNumber} / {numPages}
              </span>
              <button
                onClick={() => setPageNumber((p) => Math.min(numPages, p + 1))}
                disabled={pageNumber >= numPages}
                className="rounded-lg p-1 text-slate-600 hover:bg-slate-200 disabled:opacity-40 dark:text-slate-300 dark:hover:bg-slate-700"
                title="Next page"
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>

            {/* Zoom */}
            <div className="flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-1.5 py-1 dark:border-slate-700 dark:bg-slate-800">
              <button
                onClick={() => setZoom((z) => Math.max(0.75, Number((z - 0.25).toFixed(2))))}
                className="rounded-lg p-1 text-slate-600 hover:bg-slate-200 dark:text-slate-300 dark:hover:bg-slate-700"
                title="Zoom out"
              >
                <ZoomOut className="h-3.5 w-3.5" />
              </button>
              <span className="w-10 text-center font-mono text-[11px] font-semibold">
                {Math.round(zoom * 100)}%
              </span>
              <button
                onClick={() => setZoom((z) => Math.min(2.25, Number((z + 0.25).toFixed(2))))}
                className="rounded-lg p-1 text-slate-600 hover:bg-slate-200 dark:text-slate-300 dark:hover:bg-slate-700"
                title="Zoom in"
              >
                <ZoomIn className="h-3.5 w-3.5" />
              </button>
            </div>

            <button
              onClick={handleDownload}
              className="flex items-center gap-1.5 rounded-xl bg-rose-600 px-3.5 py-2 font-semibold text-white hover:bg-rose-500"
            >
              <Download className="h-3.5 w-3.5" /> Download PDF
            </button>

            <button
              onClick={onClose}
              className="rounded-xl border border-slate-200 p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:border-slate-700 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
              title="Close preview"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Viewport */}
        <div className="flex-1 overflow-auto bg-slate-100 p-6 dark:bg-slate-950">
          {loading && !pageImage ? (
            <div className="flex h-80 items-center justify-center gap-2 text-sm font-semibold text-slate-500">
              <Loader2 className="h-5 w-5 animate-spin text-rose-500" /> Rendering PDF preview...
            </div>
          ) : error ? (
            <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-xs text-rose-700 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300">
              Preview error: {error}
            </div>
          ) : (
            <div className="relative mx-auto flex w-fit flex-col items-center">
              {loading && (
                <div className="absolute right-3 top-3 rounded-full bg-slate-900/75 px-2.5 py-1 text-[11px] font-semibold text-white">
                  Updating...
                </div>
              )}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={pageImage}
                alt={`PDF page ${pageNumber}`}
                className="max-w-full rounded-lg border border-slate-200 bg-white shadow-lg dark:border-slate-800"
              />
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
