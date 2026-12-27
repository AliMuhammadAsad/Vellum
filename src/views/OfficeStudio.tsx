'use client'

import React, { useCallback, useEffect, useState } from 'react'
import { motion } from 'framer-motion'
import {
  ArrowUpDown,
  Download,
  Eye,
  FileSpreadsheet,
  FileText,
  Images,
  Loader2,
  Plus,
  Presentation,
  Search,
  SlidersHorizontal,
  Table as TableIcon,
  Trash2,
  X,
} from 'lucide-react'
import { DropZone } from '../components/DropZone'
import { PdfPreviewModal } from '../components/PdfPreviewModal'
import type { HandoffPayload, StudioToolId } from '../types/studio'
import { escapeHtml } from '../utils/docEngine'
import { downloadBlob, downloadText, readFileAsText, stripExtension } from '../utils/formatters'
import { generateSampleXlsxFile } from '../utils/sampleGenerator'
import {
  buildXlsxBlob,
  extractTableRowsFromPdf,
  parseCsvText,
  parseXlsxFile,
  rowsToCsv,
  rowsToHtmlTable,
  rowsToJson,
  rowsToMarkdownTable,
  rowsToPdfBytes,
  sheetsToPdfBytes,
  type SpreadsheetSheet,
  type TablePdfOptions,
} from '../utils/officeEngine'
import {
  parseAndRenderPptxFile,
  visualPptxToDocxBlob,
  visualPptxToHtml,
  visualPptxToMarkdown,
  visualPptxToPdfBytes,
  type ParsedVisualPptx,
} from '../utils/pptxRenderer'

interface OfficeStudioProps {
  handoff?: HandoffPayload | null
  onConsumeHandoff: () => void
  onNavigate: (tool: StudioToolId, payload?: HandoffPayload) => void
  notify: (type: 'success' | 'error' | 'info', title: string, description?: string) => void
}

export const OfficeStudio: React.FC<OfficeStudioProps> = ({
  handoff,
  onConsumeHandoff,
  onNavigate,
  notify,
}) => {
  const [mode, setMode] = useState<'sheets' | 'pdf-to-excel' | 'pptx'>('sheets')
  const [busy, setBusy] = useState(false)

  // Excel / CSV state
  const [sheetFileName, setSheetFileName] = useState('')
  const [sheets, setSheets] = useState<SpreadsheetSheet[]>([])
  const [activeSheetIdx, setActiveSheetIdx] = useState(0)
  const [showPdfOpts, setShowPdfOpts] = useState(false)
  const [pdfPageSize, setPdfPageSize] = useState<TablePdfOptions['pageSize']>('A4')
  const [pdfOrientation, setPdfOrientation] = useState<TablePdfOptions['orientation']>('landscape')
  const [pdfFontSize, setPdfFontSize] = useState(9)
  const [pdfColumnMode, setPdfColumnMode] = useState<TablePdfOptions['columnMode']>('auto')
  const [pdfGridlines, setPdfGridlines] = useState(true)
  const [pdfZebra, setPdfZebra] = useState(true)
  const [pdfRepeatHeader, setPdfRepeatHeader] = useState(true)
  const [pdfPageNums, setPdfPageNums] = useState(true)
  const [includedCols, setIncludedCols] = useState<boolean[]>([])
  const [colWeights, setColWeights] = useState<number[]>([])
  const [sheetOutputName, setSheetOutputName] = useState('')
  const [editingCell, setEditingCell] = useState<{ r: number; c: number; value: string } | null>(null)
  const [tableFilter, setTableFilter] = useState('')
  const [sortSpec, setSortSpec] = useState<{ col: number; dir: 'asc' | 'desc' } | null>(null)
  const [exportAllSheetsPdf, setExportAllSheetsPdf] = useState(false)

  // PDF to Excel state
  const [pdfFileName, setPdfFileName] = useState('')
  const [pdfRows, setPdfRows] = useState<string[][]>([])

  // PowerPoint state
  const [pptx, setPptx] = useState<ParsedVisualPptx | null>(null)

  // PDF Preview modal state
  const [previewPdfBytes, setPreviewPdfBytes] = useState<Uint8Array | null>(null)
  const [previewPdfName, setPreviewPdfName] = useState('')

  const openSheetFile = useCallback(
    async (file: File) => {
      setBusy(true)
      try {
        const lower = file.name.toLowerCase()
        let parsed: SpreadsheetSheet[] = []
        if (lower.endsWith('.xlsx')) {
          parsed = await parseXlsxFile(file)
        } else {
          const text = await readFileAsText(file)
          parsed = [{ name: stripExtension(file.name), rows: parseCsvText(text) }]
        }
        setSheetFileName(file.name)
        setSheetOutputName(stripExtension(file.name))
        setSheets(parsed)
        setActiveSheetIdx(0)
        setEditingCell(null)
        const firstCols = Math.max(...(parsed[0]?.rows || [[]]).map((r) => r.length), 1)
        setIncludedCols(Array(firstCols).fill(true))
        setColWeights(Array(firstCols).fill(1))
        setMode('sheets')
        notify('success', `Loaded ${file.name}`, `${parsed.length} sheet(s), ${parsed[0]?.rows.length || 0} rows.`)
      } catch (e) {
        notify('error', 'Could not open spreadsheet', String(e))
      } finally {
        setBusy(false)
      }
    },
    [notify],
  )

  const openPptxFile = useCallback(
    async (file: File) => {
      setBusy(true)
      try {
        const parsed = await parseAndRenderPptxFile(file)
        setPptx(parsed)
        setMode('pptx')
        notify(
          'success',
          `Rendered ${parsed.slides.length} slide(s) from ${file.name}`,
          `${parsed.mediaCount} embedded image(s) detected.`,
        )
      } catch (e) {
        notify('error', 'Could not open PowerPoint', String(e))
      } finally {
        setBusy(false)
      }
    },
    [notify],
  )

  const openPdfForExcel = useCallback(
    async (file: File) => {
      setBusy(true)
      try {
        const rows = await extractTableRowsFromPdf(file)
        setPdfFileName(file.name)
        setPdfRows(rows)
        setMode('pdf-to-excel')
        notify('success', `Extracted ${rows.length} rows from ${file.name}`)
      } catch (e) {
        notify('error', 'PDF table extraction failed', String(e))
      } finally {
        setBusy(false)
      }
    },
    [notify],
  )

  useEffect(() => {
    if (!handoff?.file) return
    const f = handoff.file
    queueMicrotask(() => {
      const lower = f.name.toLowerCase()
      if (lower.endsWith('.pptx')) void openPptxFile(f)
      else if (lower.endsWith('.pdf')) void openPdfForExcel(f)
      else void openSheetFile(f)
      onConsumeHandoff()
    })
  }, [handoff, openPptxFile, openPdfForExcel, openSheetFile, onConsumeHandoff])

  const activeSheet = sheets[activeSheetIdx]

  const commitCellEdit = () => {
    if (!editingCell) return
    const { r, c, value } = editingCell
    setSheets((prev) =>
      prev.map((sheet, idx) => {
        if (idx !== activeSheetIdx) return sheet
        const nextRows = sheet.rows.map((row, rIdx) => {
          if (rIdx !== r) return row
          const copy = [...row]
          while (copy.length <= c) copy.push('')
          copy[c] = value
          return copy
        })
        return { ...sheet, rows: nextRows }
      }),
    )
    setEditingCell(null)
  }

  const addRow = () => {
    setSheets((prev) =>
      prev.map((sheet, idx) => {
        if (idx !== activeSheetIdx) return sheet
        const colCnt = Math.max(...sheet.rows.map((r) => r.length), 1)
        return { ...sheet, rows: [...sheet.rows, Array(colCnt).fill('')] }
      }),
    )
  }

  const deleteRow = (rowIdx: number) => {
    setSheets((prev) =>
      prev.map((sheet, idx) =>
        idx === activeSheetIdx ? { ...sheet, rows: sheet.rows.filter((_, i) => i !== rowIdx) } : sheet,
      ),
    )
  }

  const addColumn = () => {
    setSheets((prev) =>
      prev.map((sheet, idx) => {
        if (idx !== activeSheetIdx) return sheet
        const colNum = (sheet.rows[0]?.length || 0) + 1
        return {
          ...sheet,
          rows: sheet.rows.map((r, rIdx) => [...r, rIdx === 0 ? `Col ${colNum}` : '']),
        }
      }),
    )
    setIncludedCols((prev) => [...prev, true])
    setColWeights((prev) => [...prev, 1])
  }

  const deleteColumn = (colIdx: number) => {
    setSheets((prev) =>
      prev.map((sheet, idx) => {
        if (idx !== activeSheetIdx) return sheet
        if ((sheet.rows[0]?.length || 0) <= 1) return sheet
        return {
          ...sheet,
          rows: sheet.rows.map((r) => r.filter((_, c) => c !== colIdx)),
        }
      }),
    )
    setIncludedCols((prev) => prev.filter((_, c) => c !== colIdx))
    setColWeights((prev) => prev.filter((_, c) => c !== colIdx))
  }

  const toggleSortColumn = (colIdx: number) => {
    const nextDir: 'asc' | 'desc' =
      sortSpec?.col === colIdx && sortSpec.dir === 'asc' ? 'desc' : 'asc'
    setSortSpec({ col: colIdx, dir: nextDir })
    setSheets((prev) =>
      prev.map((sheet, idx) => {
        if (idx !== activeSheetIdx || sheet.rows.length < 2) return sheet
        const [header, ...body] = sheet.rows
        const sorted = [...body].sort((a, b) => {
          const va = (a[colIdx] ?? '').trim()
          const vb = (b[colIdx] ?? '').trim()
          const na = Number(va.replace(/[$,%]/g, ''))
          const nb = Number(vb.replace(/[$,%]/g, ''))
          const cmp =
            !isNaN(na) && !isNaN(nb) && va !== '' && vb !== ''
              ? na - nb
              : va.localeCompare(vb, undefined, { numeric: true, sensitivity: 'base' })
          return nextDir === 'asc' ? cmp : -cmp
        })
        return { ...sheet, rows: [header, ...sorted] }
      }),
    )
  }

  const exportSheetAs = async (
    rows: string[][],
    baseName: string,
    target: 'xlsx' | 'csv' | 'pdf' | 'json' | 'md' | 'html',
  ) => {
    setBusy(true)
    try {
      const base =
        (mode === 'sheets' && sheetOutputName.trim()) || stripExtension(baseName || 'spreadsheet')
      if (target === 'xlsx') {
        const blob = await buildXlsxBlob(
          mode === 'sheets' && sheets.length ? sheets : [{ name: base.slice(0, 31), rows }],
        )
        downloadBlob(blob, `${base}.xlsx`)
      } else if (target === 'csv') {
        downloadText(rowsToCsv(rows), `${base}.csv`, 'text/csv;charset=utf-8')
      } else if (target === 'json') {
        downloadText(rowsToJson(rows), `${base}.json`, 'application/json;charset=utf-8')
      } else if (target === 'md') {
        downloadText(rowsToMarkdownTable(rows), `${base}.md`, 'text/markdown;charset=utf-8')
      } else if (target === 'html') {
        const html = `<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(base)}</title><style>body{font-family:system-ui,sans-serif;padding:24px}table{border-collapse:collapse;width:100%}th,td{border:1px solid #cbd5e1;padding:8px;text-align:left}th{background:#f1f5f9}</style></head><body>${rowsToHtmlTable(rows, base)}</body></html>`
        downloadText(html, `${base}.html`, 'text/html;charset=utf-8')
      } else if (target === 'pdf') {
        const pdfOpts: TablePdfOptions = {
          title: base,
          pageSize: pdfPageSize,
          orientation: pdfOrientation,
          fontSize: pdfFontSize,
          columnMode: pdfColumnMode,
          includedColumns: mode === 'sheets' && includedCols.length ? includedCols : undefined,
          columnWeights: mode === 'sheets' && colWeights.length ? colWeights : undefined,
          showGridlines: pdfGridlines,
          zebraStriping: pdfZebra,
          repeatHeader: pdfRepeatHeader,
          showPageNumbers: pdfPageNums,
        }
        const bytes =
          mode === 'sheets' && exportAllSheetsPdf && sheets.length > 1
            ? await sheetsToPdfBytes(sheets, pdfOpts)
            : await rowsToPdfBytes(rows, pdfOpts)
        downloadBlob(new Blob([bytes.slice()], { type: 'application/pdf' }), `${base}.pdf`)
      }
      notify('success', `Exported as .${target.toUpperCase()}`)
    } catch (e) {
      notify('error', 'Export failed', String(e))
    } finally {
      setBusy(false)
    }
  }

  const previewSheetPdf = async (rows: string[][], baseName: string) => {
    setBusy(true)
    try {
      const base = stripExtension(baseName || 'spreadsheet')
      const pdfOpts: TablePdfOptions = {
        title: base,
        pageSize: pdfPageSize,
        orientation: pdfOrientation,
        fontSize: pdfFontSize,
        columnMode: pdfColumnMode,
        includedColumns: mode === 'sheets' && includedCols.length ? includedCols : undefined,
        columnWeights: mode === 'sheets' && colWeights.length ? colWeights : undefined,
        showGridlines: pdfGridlines,
        zebraStriping: pdfZebra,
        repeatHeader: pdfRepeatHeader,
        showPageNumbers: pdfPageNums,
      }
      const bytes =
        mode === 'sheets' && exportAllSheetsPdf && sheets.length > 1
          ? await sheetsToPdfBytes(sheets, pdfOpts)
          : await rowsToPdfBytes(rows, pdfOpts)
      setPreviewPdfBytes(bytes)
      setPreviewPdfName(`${base}.pdf`)
    } catch (e) {
      notify('error', 'PDF preview failed', String(e))
    } finally {
      setBusy(false)
    }
  }

  const previewPptxPdf = async () => {
    if (!pptx) return
    setBusy(true)
    try {
      const base = stripExtension(pptx.fileName)
      const bytes = await visualPptxToPdfBytes(pptx)
      setPreviewPdfBytes(bytes)
      setPreviewPdfName(`${base}.pdf`)
    } catch (e) {
      notify('error', 'PDF preview failed', String(e))
    } finally {
      setBusy(false)
    }
  }

  const exportPptxAs = async (target: 'pdf' | 'docx' | 'md' | 'txt') => {
    if (!pptx) return
    setBusy(true)
    const base = stripExtension(pptx.fileName)
    try {
      const md = visualPptxToMarkdown(pptx)
      if (target === 'md') {
        downloadText(md, `${base}.md`, 'text/markdown;charset=utf-8')
      } else if (target === 'txt') {
        const txt = pptx.slides
          .map((s) => `Slide ${s.slideNumber}: ${s.title}\n${s.lines.join('\n')}`)
          .join('\n\n')
        downloadText(txt, `${base}.txt`)
      } else if (target === 'docx') {
        const blob = await visualPptxToDocxBlob(pptx)
        downloadBlob(blob, `${base}.docx`)
      } else {
        const bytes = await visualPptxToPdfBytes(pptx)
        downloadBlob(new Blob([bytes.slice()], { type: 'application/pdf' }), `${base}.pdf`)
      }
      notify('success', `Exported presentation as .${target.toUpperCase()}`)
    } catch (e) {
      notify('error', 'Presentation export failed', String(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-full bg-slate-100 p-1 text-xs font-semibold dark:bg-slate-800">
          {(
            [
              { id: 'sheets', label: 'Excel & CSV Converter', icon: FileSpreadsheet },
              { id: 'pdf-to-excel', label: 'PDF to Excel / CSV', icon: TableIcon },
              { id: 'pptx', label: 'PowerPoint (.pptx)', icon: Presentation },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon
            return (
              <button
                key={tab.id}
                onClick={() => setMode(tab.id)}
                className={`relative flex items-center gap-1.5 rounded-full px-4 py-1.5 transition-colors ${
                  mode === tab.id
                    ? 'text-slate-900 dark:text-white'
                    : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-white'
                }`}
              >
                {mode === tab.id && (
                  <motion.span
                    layoutId="office-mode-pill"
                    transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                    className="absolute inset-0 rounded-full bg-white shadow-xs dark:bg-slate-700"
                  />
                )}
                <Icon className="relative z-10 h-3.5 w-3.5" />
                <span className="relative z-10">{tab.label}</span>
              </button>
            )
          })}
        </div>
        {busy && (
          <span className="flex items-center gap-1.5 text-xs font-semibold text-indigo-600 dark:text-indigo-400">
            <Loader2 className="h-3.5 w-3.5 animate-spin" /> Processing...
          </span>
        )}
      </div>

      {/* 1. EXCEL & CSV */}
      {mode === 'sheets' && (
        <div className="space-y-4">
          <DropZone
            accept=".xlsx,.csv,.tsv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            compact={sheets.length > 0}
            accent="indigo"
            onFiles={(files) => void openSheetFile(files[0])}
            title={
              sheetFileName
                ? `Loaded: ${sheetFileName}`
                : 'Drop an Excel (.xlsx) or CSV / TSV file to view, edit & convert'
            }
            subtitle="Double-click any cell to edit inline. Export to formatted PDF tables, Excel, CSV, JSON, Markdown, or HTML."
          />

          {!activeSheet && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-white px-4 py-3 text-xs dark:border-slate-800 dark:bg-slate-900">
              <div className="flex flex-wrap items-center gap-3 text-slate-600 dark:text-slate-300">
                <span className="font-semibold text-emerald-600 dark:text-emerald-400">✓ Inline cell editing</span>
                <span>• Custom PDF table layout &amp; live preview</span>
                <span>• Multi-sheet .xlsx support</span>
              </div>
              <button
                onClick={async () => {
                  const sample = await generateSampleXlsxFile()
                  void openSheetFile(sample)
                }}
                className="rounded-xl bg-indigo-50 px-3 py-1.5 font-semibold text-indigo-700 hover:bg-indigo-100 dark:bg-indigo-950/60 dark:text-indigo-300 dark:hover:bg-indigo-900/60"
              >
                Try with Sample Excel
              </button>
            </div>
          )}

          {activeSheet && (
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-1.5">
                  {sheets.map((s, idx) => (
                    <button
                      key={s.name + idx}
                      onClick={() => {
                        setActiveSheetIdx(idx)
                        const colCnt = Math.max(...s.rows.map((r) => r.length), 1)
                        setIncludedCols(Array(colCnt).fill(true))
                        setColWeights(Array(colCnt).fill(1))
                      }}
                      className={`rounded-full px-3 py-1 text-xs font-semibold ${
                        idx === activeSheetIdx
                          ? 'bg-indigo-600 text-white'
                          : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                      }`}
                    >
                      {s.name} ({s.rows.length} rows)
                    </button>
                  ))}
                </div>

                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                  <input
                    value={sheetOutputName}
                    onChange={(e) => setSheetOutputName(e.target.value)}
                    placeholder="Output filename"
                    title="Custom output filename"
                    className="w-36 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                  />
                  <button
                    onClick={() => setShowPdfOpts((s) => !s)}
                    className={`flex items-center gap-1.5 rounded-xl border px-3 py-1.5 font-semibold transition ${
                      showPdfOpts
                        ? 'border-rose-400 bg-rose-50 text-rose-700 dark:border-rose-800 dark:bg-rose-950/60 dark:text-rose-300'
                        : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700'
                    }`}
                  >
                    <SlidersHorizontal className="h-3.5 w-3.5" /> PDF Layout
                  </button>
                  <button
                    onClick={() => void previewSheetPdf(activeSheet.rows, sheetFileName)}
                    className="flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 py-1.5 font-semibold text-rose-700 hover:bg-rose-100 dark:border-rose-900 dark:bg-rose-950/50 dark:text-rose-300 dark:hover:bg-rose-900/60"
                  >
                    <Eye className="h-3.5 w-3.5" /> Preview PDF
                  </button>
                  {(['pdf', 'xlsx', 'csv', 'json', 'md', 'html'] as const).map((fmt) => (
                    <button
                      key={fmt}
                      onClick={() => void exportSheetAs(activeSheet.rows, sheetFileName, fmt)}
                      className={`flex items-center gap-1 rounded-xl px-3 py-1.5 font-semibold text-white ${
                        fmt === 'pdf'
                          ? 'bg-rose-600 hover:bg-rose-500'
                          : 'bg-slate-900 hover:bg-indigo-600 dark:bg-indigo-600 dark:hover:bg-indigo-500'
                      }`}
                    >
                      <Download className="h-3 w-3" /> .{fmt.toUpperCase()}
                    </button>
                  ))}
                  <button
                    onClick={() => {
                      setSheetFileName('')
                      setSheets([])
                      setActiveSheetIdx(0)
                    }}
                    title="Clear loaded spreadsheet"
                    className="flex items-center gap-1 rounded-xl border border-slate-200 px-2.5 py-1.5 font-semibold text-slate-600 hover:bg-rose-50 hover:text-rose-600 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-rose-950/50"
                  >
                    <X className="h-3.5 w-3.5" /> Clear
                  </button>
                </div>
              </div>

              {/* PDF Table Export Settings Panel */}
              {showPdfOpts && (
                <div className="mb-4 space-y-4 rounded-2xl border border-rose-200/80 bg-rose-50/40 p-4 text-xs dark:border-rose-900/50 dark:bg-rose-950/20">
                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    <div>
                      <span className="mb-1 block font-semibold">Page Size</span>
                      <div className="grid grid-cols-4 gap-1">
                        {(['A4', 'Letter', 'Legal', 'A3'] as const).map((sz) => (
                          <button
                            key={sz}
                            onClick={() => setPdfPageSize(sz)}
                            className={`rounded-lg py-1.5 font-semibold ${
                              pdfPageSize === sz
                                ? 'bg-rose-600 text-white'
                                : 'bg-white text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                            }`}
                          >
                            {sz}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div>
                      <span className="mb-1 block font-semibold">Orientation</span>
                      <div className="grid grid-cols-2 gap-1">
                        {(['landscape', 'portrait'] as const).map((ori) => (
                          <button
                            key={ori}
                            onClick={() => setPdfOrientation(ori)}
                            className={`rounded-lg py-1.5 font-semibold capitalize ${
                              pdfOrientation === ori
                                ? 'bg-rose-600 text-white'
                                : 'bg-white text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                            }`}
                          >
                            {ori}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div>
                      <span className="mb-1 flex justify-between font-semibold">
                        <span>Table Font Size</span>
                        <span>{pdfFontSize} pt</span>
                      </span>
                      <input
                        type="range"
                        min={6}
                        max={12}
                        step={0.5}
                        value={pdfFontSize}
                        onChange={(e) => setPdfFontSize(Number(e.target.value))}
                        className="mt-2 w-full accent-rose-600"
                      />
                    </div>

                    <div>
                      <span className="mb-1 block font-semibold">Column Widths</span>
                      <div className="grid grid-cols-3 gap-1">
                        {(
                          [
                            { id: 'auto', label: 'Auto' },
                            { id: 'equal', label: 'Equal' },
                            { id: 'custom', label: 'Custom' },
                          ] as const
                        ).map((m) => (
                          <button
                            key={m.id}
                            onClick={() => setPdfColumnMode(m.id)}
                            className={`rounded-lg py-1.5 font-semibold ${
                              pdfColumnMode === m.id
                                ? 'bg-rose-600 text-white'
                                : 'bg-white text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                            }`}
                          >
                            {m.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* Style toggles */}
                  <div className="flex flex-wrap items-center gap-4 pt-1">
                    <label className="flex items-center gap-1.5 font-semibold">
                      <input
                        type="checkbox"
                        checked={pdfGridlines}
                        onChange={(e) => setPdfGridlines(e.target.checked)}
                        className="accent-rose-600"
                      />
                      Gridlines
                    </label>
                    <label className="flex items-center gap-1.5 font-semibold">
                      <input
                        type="checkbox"
                        checked={pdfZebra}
                        onChange={(e) => setPdfZebra(e.target.checked)}
                        className="accent-rose-600"
                      />
                      Alternating Row Shading
                    </label>
                    <label className="flex items-center gap-1.5 font-semibold">
                      <input
                        type="checkbox"
                        checked={pdfRepeatHeader}
                        onChange={(e) => setPdfRepeatHeader(e.target.checked)}
                        className="accent-rose-600"
                      />
                      Repeat Header on Every Page
                    </label>
                    <label className="flex items-center gap-1.5 font-semibold">
                      <input
                        type="checkbox"
                        checked={pdfPageNums}
                        onChange={(e) => setPdfPageNums(e.target.checked)}
                        className="accent-rose-600"
                      />
                      Page Numbers
                    </label>
                    {sheets.length > 1 && (
                      <label className="flex items-center gap-1.5 font-semibold text-indigo-700 dark:text-indigo-300">
                        <input
                          type="checkbox"
                          checked={exportAllSheetsPdf}
                          onChange={(e) => setExportAllSheetsPdf(e.target.checked)}
                          className="accent-indigo-600"
                        />
                        Export All {sheets.length} Sheets into One PDF
                      </label>
                    )}
                  </div>

                  {/* Per-column visibility & custom width sliders */}
                  <div className="border-t border-rose-200/70 pt-3 dark:border-rose-900/40">
                    <span className="mb-2 block font-semibold text-slate-600 dark:text-slate-300">
                      Included Columns {pdfColumnMode === 'custom' ? '& Relative Widths' : '(Uncheck to hide from PDF)'}
                    </span>
                    <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                      {(activeSheet.rows[0] || []).map((hdr, cIdx) => (
                        <div
                          key={cIdx}
                          className="rounded-xl border border-slate-200 bg-white p-2 dark:border-slate-700 dark:bg-slate-900"
                        >
                          <label className="flex items-center gap-2 font-semibold">
                            <input
                              type="checkbox"
                              checked={includedCols[cIdx] !== false}
                              onChange={(e) =>
                                setIncludedCols((prev) => {
                                  const next = [...prev]
                                  next[cIdx] = e.target.checked
                                  return next
                                })
                              }
                              className="accent-rose-600"
                            />
                            <span className="truncate">{hdr || `Col ${cIdx + 1}`}</span>
                          </label>
                          {pdfColumnMode === 'custom' && includedCols[cIdx] !== false && (
                            <div className="mt-1.5 flex items-center gap-2">
                              <input
                                type="range"
                                min={0.5}
                                max={3}
                                step={0.25}
                                value={colWeights[cIdx] ?? 1}
                                onChange={(e) =>
                                  setColWeights((prev) => {
                                    const next = [...prev]
                                    next[cIdx] = Number(e.target.value)
                                    return next
                                  })
                                }
                                className="w-full accent-rose-600"
                              />
                              <span className="w-8 text-right font-mono text-[10px] text-slate-500">
                                {(colWeights[cIdx] ?? 1).toFixed(1)}×
                              </span>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {/* Table Row/Column & Filter Toolbar */}
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="relative flex-1 sm:max-w-xs">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                  <input
                    dir="auto"
                    value={tableFilter}
                    onChange={(e) => setTableFilter(e.target.value)}
                    placeholder="Filter rows..."
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 py-1.5 pl-8 pr-3 text-xs dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    onClick={addRow}
                    className="flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                  >
                    <Plus className="h-3.5 w-3.5" /> Row
                  </button>
                  <button
                    onClick={addColumn}
                    className="flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                  >
                    <Plus className="h-3.5 w-3.5" /> Column
                  </button>
                </div>
              </div>

              <div className="max-h-[460px] overflow-auto rounded-xl border border-slate-200 dark:border-slate-800">
                <table className="w-full border-collapse text-left text-xs">
                  <thead className="sticky top-0 bg-slate-100 dark:bg-slate-800">
                    <tr>
                      {(activeSheet.rows[0] || []).map((cell, i) => {
                        const isEd = editingCell?.r === 0 && editingCell?.c === i
                        return (
                          <th
                            key={i}
                            dir="auto"
                            onDoubleClick={() => setEditingCell({ r: 0, c: i, value: cell ?? '' })}
                            title="Double-click to edit header"
                            className="group cursor-text border-b border-r border-slate-200 px-3 py-2 font-bold dark:border-slate-700"
                          >
                            {isEd ? (
                              <input
                                autoFocus
                                dir="auto"
                                value={editingCell.value}
                                onChange={(e) =>
                                  setEditingCell((prev) => (prev ? { ...prev, value: e.target.value } : null))
                                }
                                onBlur={commitCellEdit}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') commitCellEdit()
                                  if (e.key === 'Escape') setEditingCell(null)
                                }}
                                className="w-full min-w-[70px] rounded bg-white px-1.5 py-0.5 text-xs font-bold text-slate-900 outline-none ring-2 ring-indigo-500 dark:bg-slate-900 dark:text-white"
                              />
                            ) : (
                              <div className="flex items-center justify-between gap-1.5">
                                <span className="truncate">{cell || `Col ${i + 1}`}</span>
                                <span className="flex shrink-0 items-center gap-0.5">
                                  <button
                                    onClick={(e) => {
                                      e.stopPropagation()
                                      toggleSortColumn(i)
                                    }}
                                    title="Sort column A-Z / Z-A"
                                    className={`rounded p-0.5 hover:bg-slate-200 dark:hover:bg-slate-700 ${
                                      sortSpec?.col === i ? 'text-indigo-600 dark:text-indigo-400' : 'text-slate-400'
                                    }`}
                                  >
                                    <ArrowUpDown className="h-3 w-3" />
                                  </button>
                                  {(activeSheet.rows[0]?.length || 0) > 1 && (
                                    <button
                                      onClick={(e) => {
                                        e.stopPropagation()
                                        deleteColumn(i)
                                      }}
                                      title="Delete column"
                                      className="rounded p-0.5 text-slate-400 opacity-0 hover:bg-rose-100 hover:text-rose-600 group-hover:opacity-100 dark:hover:bg-rose-950/60"
                                    >
                                      <X className="h-3 w-3" />
                                    </button>
                                  )}
                                </span>
                              </div>
                            )}
                          </th>
                        )
                      })}
                      <th className="w-8 border-b border-slate-200 px-1 py-2 dark:border-slate-700" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {activeSheet.rows
                      .slice(1)
                      .map((row, idx) => ({ row, actualRowIdx: idx + 1 }))
                      .filter(({ row }) => {
                        const q = tableFilter.trim().toLowerCase()
                        if (!q) return true
                        return row.some((c) => String(c ?? '').toLowerCase().includes(q))
                      })
                      .slice(0, 200)
                      .map(({ row, actualRowIdx }) => {
                      return (
                        <tr key={actualRowIdx} className="group hover:bg-slate-50 dark:hover:bg-slate-800/40">
                          {(activeSheet.rows[0] || row).map((_, cIdx) => {
                            const isEd = editingCell?.r === actualRowIdx && editingCell?.c === cIdx
                            return (
                              <td
                                key={cIdx}
                                dir="auto"
                                onDoubleClick={() =>
                                  setEditingCell({ r: actualRowIdx, c: cIdx, value: row[cIdx] ?? '' })
                                }
                                title="Double-click to edit cell"
                                className="cursor-text border-r border-slate-100 px-3 py-1.5 dark:border-slate-800"
                              >
                                {isEd ? (
                                  <input
                                    autoFocus
                                    dir="auto"
                                    value={editingCell.value}
                                    onChange={(e) =>
                                      setEditingCell((prev) =>
                                        prev ? { ...prev, value: e.target.value } : null,
                                      )
                                    }
                                    onBlur={commitCellEdit}
                                    onKeyDown={(e) => {
                                      if (e.key === 'Enter') commitCellEdit()
                                      if (e.key === 'Escape') setEditingCell(null)
                                    }}
                                    className="w-full min-w-[70px] rounded bg-white px-1.5 py-0.5 text-xs text-slate-900 outline-none ring-2 ring-indigo-500 dark:bg-slate-900 dark:text-white"
                                  />
                                ) : (
                                  row[cIdx] ?? ''
                                )}
                              </td>
                            )
                          })}
                          <td className="px-1 py-1 text-center">
                            <button
                              onClick={() => deleteRow(actualRowIdx)}
                              title="Delete row"
                              className="rounded p-1 text-slate-400 opacity-0 hover:bg-rose-50 hover:text-rose-600 group-hover:opacity-100 dark:hover:bg-rose-950/50 dark:hover:text-rose-400"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
              <p className="mt-2 text-[11px] text-slate-500">
                Tip: Double-click any cell or header to edit inline before exporting.
                {activeSheet.rows.length > 200
                  ? ` Previewing first 200 of ${activeSheet.rows.length} rows (all rows included on export).`
                  : ''}
              </p>
            </div>
          )}
        </div>
      )}

      {/* 2. PDF TO EXCEL */}
      {mode === 'pdf-to-excel' && (
        <div className="space-y-4">
          <DropZone
            accept=".pdf,application/pdf"
            compact={pdfRows.length > 0}
            accent="indigo"
            onFiles={(files) => void openPdfForExcel(files[0])}
            title={
              pdfFileName
                ? `Extracted from: ${pdfFileName} (${pdfRows.length} rows)`
                : 'Drop a PDF to extract tabular rows to Excel (.xlsx) or CSV'
            }
            subtitle="Groups text columns by horizontal spacing into clean spreadsheet rows."
          />

          {pdfRows.length > 0 && (
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-bold uppercase tracking-wider text-slate-400">
                  Extracted Table ({pdfRows.length} rows)
                </span>
                <div className="flex flex-wrap gap-1.5 text-xs">
                  {(['xlsx', 'csv', 'json', 'md'] as const).map((fmt) => (
                    <button
                      key={fmt}
                      onClick={() => void exportSheetAs(pdfRows, pdfFileName, fmt)}
                      className="flex items-center gap-1 rounded-xl bg-indigo-600 px-3.5 py-1.5 font-semibold text-white hover:bg-indigo-500"
                    >
                      <Download className="h-3.5 w-3.5" /> .{fmt.toUpperCase()}
                    </button>
                  ))}
                  <button
                    onClick={() => {
                      setPdfFileName('')
                      setPdfRows([])
                    }}
                    className="flex items-center gap-1 rounded-xl border border-slate-200 px-2.5 py-1.5 font-semibold text-slate-600 hover:bg-rose-50 hover:text-rose-600 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-rose-950/50 dark:hover:text-rose-400"
                  >
                    <X className="h-3.5 w-3.5" /> Clear
                  </button>
                </div>
              </div>
              <div className="max-h-[420px] overflow-auto rounded-xl border border-slate-200 dark:border-slate-800">
                <table className="w-full border-collapse text-left text-xs">
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {pdfRows.slice(0, 150).map((row, rIdx) => (
                      <tr key={rIdx} className={rIdx === 0 ? 'bg-slate-100 font-bold dark:bg-slate-800' : ''}>
                        {row.map((cell, cIdx) => (
                          <td
                            key={cIdx}
                            className="border-r border-slate-100 px-3 py-1.5 dark:border-slate-800"
                          >
                            {cell}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* 3. POWERPOINT (.pptx) */}
      {mode === 'pptx' && (
        <div className="space-y-4">
          <DropZone
            accept=".pptx,application/vnd.openxmlformats-officedocument.presentationml.presentation"
            compact={!!pptx}
            accent="indigo"
            onFiles={(files) => void openPptxFile(files[0])}
            title={
              pptx
                ? `Loaded: ${pptx.fileName} (${pptx.slides.length} slides)`
                : 'Drop a PowerPoint (.pptx) file to view slides & convert to PDF, Word, or Slide Images'
            }
            subtitle="Renders full visual slides (1 slide per PDF page at exact aspect ratio), exports Word (.docx), Slide PNGs, or Markdown locally."
          />

          {pptx && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
                <div>
                  <h3 className="font-display text-sm font-bold">{pptx.fileName}</h3>
                  <p className="text-xs text-slate-500">
                    {pptx.slides.length} rendered slide(s) • {Math.round(pptx.slideWidthPt)} × {Math.round(pptx.slideHeightPt)} pt • {pptx.mediaCount} embedded photo(s)
                  </p>
                </div>
                <div className="flex flex-wrap gap-2 text-xs">
                  <button
                    onClick={() =>
                      onNavigate('word-studio', {
                        html: visualPptxToHtml(pptx),
                        fileName: `${stripExtension(pptx.fileName)}.docx`,
                      })
                    }
                    className="flex items-center gap-1 rounded-xl bg-blue-50 px-3 py-2 font-semibold text-blue-700 hover:bg-blue-100 dark:bg-blue-950/60 dark:text-blue-300 dark:hover:bg-blue-900/60"
                  >
                    <FileText className="h-3.5 w-3.5" /> Open in Word
                  </button>
                  <button
                    onClick={() =>
                      onNavigate('markdown-studio', {
                        markdown: visualPptxToMarkdown(pptx),
                        fileName: `${stripExtension(pptx.fileName)}.md`,
                      })
                    }
                    className="flex items-center gap-1 rounded-xl bg-violet-50 px-3 py-2 font-semibold text-violet-700 hover:bg-violet-100 dark:bg-violet-950/60 dark:text-violet-300 dark:hover:bg-violet-900/60"
                  >
                    <FileText className="h-3.5 w-3.5" /> Open in Markdown
                  </button>
                  <button
                    onClick={() =>
                      downloadBlob(pptx.slidesZipBlob, `${stripExtension(pptx.fileName)}_slides.zip`)
                    }
                    className="flex items-center gap-1 rounded-xl border border-slate-200 px-3 py-2 font-semibold hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
                  >
                    <Images className="h-3.5 w-3.5" /> Slide PNGs (ZIP)
                  </button>
                  {pptx.mediaZipBlob && (
                    <button
                      onClick={() =>
                        downloadBlob(pptx.mediaZipBlob!, `${stripExtension(pptx.fileName)}_media.zip`)
                      }
                      className="flex items-center gap-1 rounded-xl border border-slate-200 px-3 py-2 font-semibold hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
                    >
                      <Images className="h-3.5 w-3.5" /> Raw Photos (ZIP)
                    </button>
                  )}
                  <button
                    onClick={() => void previewPptxPdf()}
                    className="flex items-center gap-1 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 font-semibold text-rose-700 hover:bg-rose-100 dark:border-rose-900 dark:bg-rose-950/50 dark:text-rose-300 dark:hover:bg-rose-900/60"
                  >
                    <Eye className="h-3.5 w-3.5" /> Preview PDF
                  </button>
                  {(['pdf', 'docx', 'md', 'txt'] as const).map((fmt) => (
                    <button
                      key={fmt}
                      onClick={() => void exportPptxAs(fmt)}
                      className={`flex items-center gap-1 rounded-xl px-3.5 py-2 font-semibold text-white ${
                        fmt === 'pdf'
                          ? 'bg-rose-600 hover:bg-rose-500'
                          : fmt === 'docx'
                            ? 'bg-blue-600 hover:bg-blue-500'
                            : 'bg-indigo-600 hover:bg-indigo-500'
                      }`}
                    >
                      <Download className="h-3.5 w-3.5" /> .{fmt.toUpperCase()}
                    </button>
                  ))}
                  <button
                    onClick={() => setPptx(null)}
                    className="flex items-center gap-1 rounded-xl border border-slate-200 px-3 py-2 font-semibold text-slate-600 hover:bg-rose-50 hover:text-rose-600 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-rose-950/50 dark:hover:text-rose-400"
                  >
                    <X className="h-3.5 w-3.5" /> Clear
                  </button>
                </div>
              </div>

              {/* Visual Slide Deck Grid */}
              <div className="grid gap-4 md:grid-cols-2">
                {pptx.slides.map((slide) => (
                  <div
                    key={slide.slideNumber}
                    className="group overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs transition hover:border-indigo-300 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-indigo-700"
                  >
                    <div className="relative bg-slate-100 dark:bg-slate-950">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={slide.dataUrl}
                        alt={`Slide ${slide.slideNumber}: ${slide.title}`}
                        className="block w-full object-contain"
                      />
                      <span className="absolute left-2.5 top-2.5 rounded-full bg-slate-900/75 px-2.5 py-0.5 text-[10px] font-bold text-white backdrop-blur-xs">
                        Slide {slide.slideNumber}
                      </span>
                      <button
                        onClick={() =>
                          downloadBlob(
                            slide.blob,
                            `${stripExtension(pptx.fileName)}_slide_${String(slide.slideNumber).padStart(2, '0')}.png`,
                          )
                        }
                        title="Download this slide as PNG"
                        className="absolute right-2.5 top-2.5 flex items-center gap-1 rounded-full bg-slate-900/75 px-2.5 py-1 text-[10px] font-semibold text-white opacity-0 backdrop-blur-xs transition hover:bg-indigo-600 group-hover:opacity-100"
                      >
                        <Download className="h-3 w-3" /> PNG
                      </button>
                    </div>
                    <div className="border-t border-slate-100 px-3.5 py-2.5 dark:border-slate-800">
                      <h4 className="truncate font-display text-xs font-bold text-slate-800 dark:text-slate-100">
                        {slide.title}
                      </h4>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
      <PdfPreviewModal
        pdfBytes={previewPdfBytes}
        fileName={previewPdfName}
        onClose={() => setPreviewPdfBytes(null)}
      />
    </div>
  )
}
