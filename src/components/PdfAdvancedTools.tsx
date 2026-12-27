'use client'

import React, { useEffect, useState } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  CheckSquare,
  Download,
  FileDiff,
  Files,
  Loader2,
  X,
} from 'lucide-react'
import { DropZone } from './DropZone'
import { downloadBlob, formatBytes, readFileAsArrayBuffer, stripExtension } from '../utils/formatters'
import {
  batchProcessPdfsToZip,
  comparePdfPagesVisually,
  fillPdfFormFields,
  inspectPdfFormFields,
  type PdfFormFieldInfo,
} from '../utils/pdfEngine'

interface PdfAdvancedToolsProps {
  utilFile: File | null
  wmText: string
  wmColor: string
  wmOpacity: number
  wmSize: number
  addPageNums: boolean
  pageNumPos: 'bottom-center' | 'bottom-right' | 'top-right'
  compressQuality: number
  compressScale: number
  notify: (type: 'success' | 'error' | 'info', title: string, description?: string) => void
}

export const PdfAdvancedTools: React.FC<PdfAdvancedToolsProps> = ({
  utilFile,
  wmText,
  wmColor,
  wmOpacity,
  wmSize,
  addPageNums,
  pageNumPos,
  compressQuality,
  compressScale,
  notify,
}) => {
  // 1. Fillable Form Editor state
  const [formFields, setFormFields] = useState<PdfFormFieldInfo[]>([])
  const [formValues, setFormValues] = useState<Record<string, string | boolean>>({})
  const [formLoading, setFormLoading] = useState(false)
  const [formScanned, setFormScanned] = useState(false)

  // 2. Visual PDF Compare state
  const [cmpFileA, setCmpFileA] = useState<File | null>(null)
  const [cmpFileB, setCmpFileB] = useState<File | null>(null)
  const [cmpPage, setCmpPage] = useState(1)
  const [cmpBusy, setCmpBusy] = useState(false)
  const [cmpResult, setCmpResult] = useState<{
    dataUrlA: string
    dataUrlB: string
    diffDataUrl: string
    diffPercent: number
    totalPagesA: number
    totalPagesB: number
  } | null>(null)

  // 3. Batch Watermark / Compress state
  const [batchFiles, setBatchFiles] = useState<File[]>([])
  const [batchMode, setBatchMode] = useState<'watermark' | 'compress'>('compress')
  const [batchBusy, setBatchBusy] = useState(false)
  const [batchStats, setBatchStats] = useState<{ orig: number; out: number } | null>(null)

  // Auto-inspect fillable form fields when utilFile changes
  useEffect(() => {
    let cancelled = false
    const scan = async () => {
      if (!utilFile) {
        if (!cancelled) {
          setFormFields([])
          setFormValues({})
          setFormScanned(false)
        }
        return
      }
      setFormLoading(true)
      try {
        const buf = await readFileAsArrayBuffer(utilFile)
        const detected = await inspectPdfFormFields(buf)
        if (!cancelled) {
          setFormFields(detected)
          const init: Record<string, string | boolean> = {}
          detected.forEach((f) => {
            init[f.name] = f.value
          })
          setFormValues(init)
          setFormScanned(true)
        }
      } catch {
        if (!cancelled) {
          setFormFields([])
          setFormScanned(true)
        }
      } finally {
        if (!cancelled) setFormLoading(false)
      }
    }
    void scan()
    return () => {
      cancelled = true
    }
  }, [utilFile])

  // Visual PDF Compare runner
  useEffect(() => {
    let cancelled = false
    const run = async () => {
      if (!cmpFileA || !cmpFileB) {
        if (!cancelled) setCmpResult(null)
        return
      }
      setCmpBusy(true)
      try {
        const [bufA, bufB] = await Promise.all([
          readFileAsArrayBuffer(cmpFileA),
          readFileAsArrayBuffer(cmpFileB),
        ])
        const res = await comparePdfPagesVisually(bufA, bufB, cmpPage, 1.15)
        if (!cancelled) setCmpResult(res)
      } catch (e) {
        if (!cancelled) notify('error', 'Visual PDF compare failed', String(e))
      } finally {
        if (!cancelled) setCmpBusy(false)
      }
    }
    void run()
    return () => {
      cancelled = true
    }
  }, [cmpFileA, cmpFileB, cmpPage, notify])

  const saveFilledForm = async (flatten: boolean) => {
    if (!utilFile) return
    setFormLoading(true)
    try {
      const buf = await readFileAsArrayBuffer(utilFile)
      const bytes = await fillPdfFormFields(buf, formValues, flatten)
      downloadBlob(
        new Blob([bytes.slice()], { type: 'application/pdf' }),
        `${stripExtension(utilFile.name)}_${flatten ? 'filled_flat' : 'filled'}.pdf`,
      )
      notify(
        'success',
        flatten ? 'Filled & Flattened PDF saved' : 'Filled PDF saved',
        `${formFields.length} form field(s) updated.`,
      )
    } catch (e) {
      notify('error', 'Could not save PDF form', String(e))
    } finally {
      setFormLoading(false)
    }
  }

  const runBatchProcess = async () => {
    if (!batchFiles.length) return
    setBatchBusy(true)
    try {
      const { zipBlob, totalOrigBytes, totalOutBytes } = await batchProcessPdfsToZip(
        batchFiles,
        batchMode,
        {
          watermarkText: wmText,
          watermarkColor: wmColor,
          watermarkOpacity: wmOpacity,
          watermarkSize: wmSize,
          addPageNumbers: addPageNums,
          pageNumberPosition: pageNumPos,
          compressQuality,
          compressScale,
        },
      )
      setBatchStats({ orig: totalOrigBytes, out: totalOutBytes })
      downloadBlob(zipBlob, `vellum_batch_${batchMode}_${batchFiles.length}_pdfs.zip`)
      notify(
        'success',
        `Batch ${batchMode} complete!`,
        `${batchFiles.length} PDF(s) packaged into ZIP (${formatBytes(totalOrigBytes)} -> ${formatBytes(totalOutBytes)}).`,
      )
    } catch (e) {
      notify('error', 'Batch processing failed', String(e))
    } finally {
      setBatchBusy(false)
    }
  }

  const maxCmpPages = cmpResult ? Math.max(cmpResult.totalPagesA, cmpResult.totalPagesB) : 1

  return (
    <div className="space-y-6">
      {/* 1. FILLABLE FORM EDITOR (shown whenever a PDF is loaded in Utilities) */}
      {utilFile && (
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="flex items-center gap-2 font-display text-base font-bold">
                <CheckSquare className="h-4 w-4 text-indigo-500" /> Fillable PDF Form Editor
              </h3>
              <p className="mt-0.5 text-xs text-slate-500">
                {formLoading
                  ? 'Scanning PDF for interactive AcroForm fields...'
                  : formFields.length > 0
                    ? `Detected ${formFields.length} fillable form field(s) in ${utilFile.name}. Fill them below and save or flatten.`
                    : formScanned
                      ? 'No interactive AcroForm fields detected in this PDF (use Edit & Annotate to type directly onto flat PDFs).'
                      : 'Load a fillable PDF above to edit its form fields.'}
              </p>
            </div>
            {formFields.length > 0 && (
              <div className="flex flex-wrap gap-2 text-xs">
                <button
                  onClick={() => void saveFilledForm(false)}
                  disabled={formLoading}
                  className="flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 font-semibold text-white hover:bg-indigo-500"
                >
                  <Download className="h-3.5 w-3.5" /> Save Filled PDF
                </button>
                <button
                  onClick={() => void saveFilledForm(true)}
                  disabled={formLoading}
                  className="flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 font-semibold text-rose-700 hover:bg-rose-100 dark:border-rose-900 dark:bg-rose-950/60 dark:text-rose-300 dark:hover:bg-rose-900/60"
                >
                  <Download className="h-3.5 w-3.5" /> Save &amp; Flatten
                </button>
              </div>
            )}
          </div>

          {formFields.length > 0 && (
            <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {formFields.map((field) => (
                <div
                  key={field.name}
                  className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-xs dark:border-slate-800 dark:bg-slate-950/60"
                >
                  <label className="block font-semibold text-slate-700 dark:text-slate-200">
                    <span className="mb-1 block truncate" title={field.name}>
                      {field.name}
                    </span>
                    {field.type === 'text' && (
                      <input
                        dir="auto"
                        type="text"
                        value={String(formValues[field.name] ?? '')}
                        onChange={(e) =>
                          setFormValues((prev) => ({ ...prev, [field.name]: e.target.value }))
                        }
                        className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-900"
                      />
                    )}
                    {field.type === 'checkbox' && (
                      <span className="mt-1 flex items-center gap-2">
                        <input
                          type="checkbox"
                          checked={Boolean(formValues[field.name])}
                          onChange={(e) =>
                            setFormValues((prev) => ({ ...prev, [field.name]: e.target.checked }))
                          }
                          className="accent-indigo-600"
                        />
                        <span className="text-slate-500">Checked</span>
                      </span>
                    )}
                    {(field.type === 'dropdown' || field.type === 'radio') && (
                      <select
                        value={String(formValues[field.name] ?? '')}
                        onChange={(e) =>
                          setFormValues((prev) => ({ ...prev, [field.name]: e.target.value }))
                        }
                        className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-900"
                      >
                        <option value="">Select...</option>
                        {(field.options || []).map((opt) => (
                          <option key={opt} value={opt}>
                            {opt}
                          </option>
                        ))}
                      </select>
                    )}
                  </label>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* 2. BATCH WATERMARK & COMPRESS (MULTIPLE PDFs -> ZIP) */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="flex items-center gap-2 font-display text-base font-bold">
              <Files className="h-4 w-4 text-rose-500" /> Batch Watermark &amp; Compress (ZIP)
            </h3>
            <p className="mt-0.5 text-xs text-slate-500">
              Drop multiple PDFs at once to compress or watermark all of them using your settings above, packaged into a single ZIP.
            </p>
          </div>
          <div className="flex items-center gap-2 text-xs">
            <div className="inline-flex rounded-full bg-slate-100 p-0.5 dark:bg-slate-800">
              {(['compress', 'watermark'] as const).map((m) => (
                <button
                  key={m}
                  onClick={() => setBatchMode(m)}
                  className={`rounded-full px-3 py-1 font-semibold capitalize ${
                    batchMode === m
                      ? 'bg-rose-600 text-white'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {m}
                </button>
              ))}
            </div>
            {batchFiles.length > 0 && (
              <>
                <button
                  onClick={() => void runBatchProcess()}
                  disabled={batchBusy}
                  className="flex items-center gap-1.5 rounded-xl bg-rose-600 px-3.5 py-1.5 font-semibold text-white hover:bg-rose-500 disabled:opacity-50"
                >
                  {batchBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
                  Run on {batchFiles.length} PDF(s)
                </button>
                <button
                  onClick={() => {
                    setBatchFiles([])
                    setBatchStats(null)
                  }}
                  className="flex items-center gap-1 rounded-xl border border-slate-200 px-2.5 py-1.5 font-semibold text-slate-600 hover:bg-rose-50 hover:text-rose-600 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-rose-950/50 dark:hover:text-rose-400"
                >
                  <X className="h-3.5 w-3.5" /> Clear
                </button>
              </>
            )}
          </div>
        </div>

        <DropZone
          accept=".pdf,application/pdf"
          multiple
          compact
          accent="rose"
          onFiles={(files) => {
            const pdfs = files.filter((f) => f.name.toLowerCase().endsWith('.pdf') || f.type === 'application/pdf')
            if (pdfs.length) setBatchFiles((prev) => [...prev, ...pdfs])
          }}
          title={
            batchFiles.length
              ? `${batchFiles.length} PDF(s) queued for batch ${batchMode}`
              : 'Drop multiple PDFs for batch compression or watermarking'
          }
          subtitle="All files are processed locally and bundled into a single .ZIP download."
        />

        {batchStats && (
          <div className="mt-3 flex items-center justify-between rounded-xl border border-indigo-200 bg-indigo-50/70 px-3.5 py-2 text-xs font-semibold text-indigo-800 dark:border-indigo-900 dark:bg-indigo-950/40 dark:text-indigo-200">
            <span>
              Total: {formatBytes(batchStats.orig)} -&gt; {formatBytes(batchStats.out)}
            </span>
            <span>
              {batchStats.out <= batchStats.orig
                ? `-${Math.round((1 - batchStats.out / Math.max(1, batchStats.orig)) * 100)}% saved`
                : `+${Math.round((batchStats.out / Math.max(1, batchStats.orig) - 1) * 100)}% larger`}
            </span>
          </div>
        )}
      </div>

      {/* 3. VISUAL PDF COMPARE (PIXEL-DIFF OVERLAY) */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="flex items-center gap-2 font-display text-base font-bold">
              <FileDiff className="h-4 w-4 text-fuchsia-500" /> Visual PDF Compare (Pixel Diff)
            </h3>
            <p className="mt-0.5 text-xs text-slate-500">
              Compare two PDFs visually side-by-side with changed pixels highlighted in magenta.
            </p>
          </div>
          {(cmpFileA || cmpFileB) && (
            <button
              onClick={() => {
                setCmpFileA(null)
                setCmpFileB(null)
                setCmpResult(null)
                setCmpPage(1)
              }}
              className="flex items-center gap-1 rounded-xl border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-600 hover:bg-rose-50 hover:text-rose-600 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-rose-950/50 dark:hover:text-rose-400"
            >
              <X className="h-3.5 w-3.5" /> Clear Both
            </button>
          )}
        </div>

        <div className="grid gap-3 md:grid-cols-2">
          <DropZone
            accept=".pdf,application/pdf"
            compact
            accent="indigo"
            onFiles={(f) => {
              setCmpFileA(f[0])
              setCmpPage(1)
            }}
            title={cmpFileA ? `Original (A): ${cmpFileA.name}` : 'Drop Original PDF (Version A)'}
            subtitle="Baseline PDF document"
          />
          <DropZone
            accept=".pdf,application/pdf"
            compact
            accent="rose"
            onFiles={(f) => {
              setCmpFileB(f[0])
              setCmpPage(1)
            }}
            title={cmpFileB ? `Revised (B): ${cmpFileB.name}` : 'Drop Revised PDF (Version B)'}
            subtitle="Updated PDF document"
          />
        </div>

        {cmpBusy && (
          <div className="mt-4 flex items-center justify-center gap-2 py-8 text-xs font-semibold text-fuchsia-600 dark:text-fuchsia-400">
            <Loader2 className="h-4 w-4 animate-spin" /> Rendering visual pixel diff...
          </div>
        )}

        {cmpResult && !cmpBusy && (
          <div className="mt-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-100/80 px-3.5 py-2 text-xs dark:bg-slate-800/80">
              <span className="font-semibold">
                Page {cmpPage} Difference:{' '}
                <span className={cmpResult.diffPercent > 0 ? 'text-fuchsia-600 dark:text-fuchsia-400' : 'text-emerald-600 dark:text-emerald-400'}>
                  {cmpResult.diffPercent}% pixels changed
                </span>
              </span>
              <div className="flex items-center gap-2">
                <button
                  disabled={cmpPage <= 1}
                  onClick={() => setCmpPage((p) => Math.max(1, p - 1))}
                  className="rounded-lg border border-slate-200 bg-white p-1 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-900"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                </button>
                <span className="font-mono font-semibold">
                  Page {cmpPage} / {maxCmpPages}
                </span>
                <button
                  disabled={cmpPage >= maxCmpPages}
                  onClick={() => setCmpPage((p) => Math.min(maxCmpPages, p + 1))}
                  className="rounded-lg border border-slate-200 bg-white p-1 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-900"
                >
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            <div className="grid gap-3 md:grid-cols-3">
              {[
                { label: 'Version A', src: cmpResult.dataUrlA },
                { label: 'Version B', src: cmpResult.dataUrlB },
                { label: 'Visual Diff (Changes in Magenta)', src: cmpResult.diffDataUrl },
              ].map((pane) => (
                <div
                  key={pane.label}
                  className="overflow-hidden rounded-xl border border-slate-200 bg-slate-50 p-2 dark:border-slate-800 dark:bg-slate-950"
                >
                  <p className="mb-1.5 text-center text-[11px] font-bold text-slate-500">{pane.label}</p>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={pane.src} alt={pane.label} className="w-full rounded border border-slate-200 bg-white dark:border-slate-800" />
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
