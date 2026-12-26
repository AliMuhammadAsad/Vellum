'use client'

import React, { useCallback, useEffect, useState } from 'react'
import {
  ArrowRight,
  Download,
  FileCode2,
  FileText,
  Loader2,
  RefreshCw,
  X,
} from 'lucide-react'
import { DropZone } from '../components/DropZone'
import type { HandoffPayload, StudioToolId } from '../types/studio'
import {
  docxToHtml,
  escapeHtml,
  htmlToDocxBlob,
  htmlToMarkdown,
  htmlToVectorPdfBytes,
  markdownToHtml,
  odtToHtml,
  pdfToHtml,
  rtfToHtml,
  sanitizeHtml,
} from '../utils/docEngine'
import {
  downloadBlob,
  downloadText,
  formatBytes,
  readFileAsText,
  stripExtension,
} from '../utils/formatters'

interface ConverterHubProps {
  handoff?: HandoffPayload | null
  onConsumeHandoff: () => void
  onNavigate: (tool: StudioToolId, payload?: HandoffPayload) => void
  notify: (type: 'success' | 'error' | 'info', title: string, description?: string) => void
}

type TargetFormat = 'pdf' | 'docx' | 'md' | 'html'

export const ConverterHub: React.FC<ConverterHubProps> = ({
  handoff,
  onConsumeHandoff,
  onNavigate,
  notify,
}) => {
  const [sourceFile, setSourceFile] = useState<File | null>(null)
  const [sourceHtml, setSourceHtml] = useState<string>('')
  const [sourceMd, setSourceMd] = useState<string>('')
  const [busy, setBusy] = useState(false)

  const loadSource = useCallback(
    async (file: File) => {
      setBusy(true)
      try {
        const lower = file.name.toLowerCase()
        let html = ''
        let md = ''
        if (lower.endsWith('.docx')) {
          html = await docxToHtml(file)
          md = htmlToMarkdown(html)
        } else if (lower.endsWith('.odt')) {
          html = await odtToHtml(file)
          md = htmlToMarkdown(html)
        } else if (lower.endsWith('.rtf')) {
          html = rtfToHtml(await readFileAsText(file))
          md = htmlToMarkdown(html)
        } else if (lower.endsWith('.pdf')) {
          html = await pdfToHtml(file)
          md = htmlToMarkdown(html)
        } else if (lower.endsWith('.md') || lower.endsWith('.markdown')) {
          md = await readFileAsText(file)
          html = markdownToHtml(md)
        } else if (lower.endsWith('.html') || lower.endsWith('.htm')) {
          html = sanitizeHtml(await readFileAsText(file))
          md = htmlToMarkdown(html)
        } else {
          const txt = await readFileAsText(file)
          md = txt
          html = markdownToHtml(txt)
        }
        setSourceFile(file)
        setSourceHtml(sanitizeHtml(html))
        setSourceMd(md)
        notify('success', `Analyzed ${file.name}`, 'Pick any target format or open in an editor.')
      } catch (e) {
        notify('error', 'Failed to read file', String(e))
      } finally {
        setBusy(false)
      }
    },
    [notify],
  )

  useEffect(() => {
    if (!handoff?.file) return
    const file = handoff.file
    queueMicrotask(() => {
      void loadSource(file)
      onConsumeHandoff()
    })
  }, [handoff, loadSource, onConsumeHandoff])

  const convertTo = async (target: TargetFormat) => {
    if (!sourceFile) return
    const base = stripExtension(sourceFile.name)
    setBusy(true)
    try {
      if (target === 'pdf') {
        const bytes = await htmlToVectorPdfBytes(sourceHtml)
        downloadBlob(new Blob([bytes.slice()], { type: 'application/pdf' }), `${base}.pdf`)
      } else if (target === 'docx') {
        const blob = await htmlToDocxBlob(sourceHtml)
        downloadBlob(blob, `${base}.docx`)
      } else if (target === 'md') {
        downloadText(sourceMd, `${base}.md`, 'text/markdown;charset=utf-8')
      } else if (target === 'html') {
        const safeBase = escapeHtml(base)
        const full = `<!doctype html><html><head><meta charset="utf-8"><title>${safeBase}</title></head><body>${sanitizeHtml(sourceHtml)}</body></html>`
        downloadText(full, `${base}.html`, 'text/html;charset=utf-8')
      }
      notify('success', `Converted to .${target.toUpperCase()}`, `Downloaded ${base}.${target}`)
    } catch (e) {
      notify('error', 'Conversion failed', String(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="mx-auto max-w-5xl px-4 pb-16 pt-8 sm:px-6">
      <div className="mb-6 flex items-center gap-3">
        <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-amber-500/10 text-amber-600 dark:text-amber-400">
          <RefreshCw className="h-5 w-5" />
        </div>
        <div>
          <h1 className="font-display text-2xl font-extrabold text-slate-900 dark:text-white">
            Universal Document Converter
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Convert between Word, PDF, Markdown, and HTML, or open files directly in the built-in editors.
          </p>
        </div>
      </div>

      <DropZone
        accept=".pdf,.docx,.odt,.rtf,.md,.markdown,.html,.txt"
        accent="amber"
        compact={!!sourceFile}
        onFiles={(files) => void loadSource(files[0])}
        title={
          sourceFile
            ? `Loaded: ${sourceFile.name} (${formatBytes(sourceFile.size)})`
            : 'Drop a Word (.docx), ODT, RTF, PDF, Markdown (.md), or HTML file'
        }
        subtitle="100% browser-side conversion with zero uploads."
      />

      {busy && (
        <div className="mt-4 flex items-center justify-center gap-2 text-sm font-semibold text-indigo-600">
          <Loader2 className="h-4 w-4 animate-spin" /> Processing document...
        </div>
      )}

      {sourceFile && !busy && (
        <div className="mt-6 space-y-6">
          {/* Direct Download Targets */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-sm font-bold uppercase tracking-wider text-slate-400">
                Convert & Download As
              </h2>
              <button
                onClick={() => {
                  setSourceFile(null)
                  setSourceHtml('')
                  setSourceMd('')
                }}
                className="flex items-center gap-1 rounded-xl border border-slate-200 px-3 py-1 text-xs font-semibold text-slate-600 hover:bg-rose-50 hover:text-rose-600 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-rose-950/50 dark:hover:text-rose-400"
              >
                <X className="h-3.5 w-3.5" /> Clear File
              </button>
            </div>
            <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {(
                [
                  { id: 'pdf', label: 'PDF Document', ext: '.pdf', color: 'bg-rose-600 hover:bg-rose-500' },
                  { id: 'docx', label: 'Word Document', ext: '.docx', color: 'bg-blue-600 hover:bg-blue-500' },
                  { id: 'md', label: 'Markdown', ext: '.md', color: 'bg-violet-600 hover:bg-violet-500' },
                  { id: 'html', label: 'Clean HTML', ext: '.html', color: 'bg-slate-800 hover:bg-slate-700' },
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  onClick={() => void convertTo(item.id)}
                  className={`flex items-center justify-between rounded-xl px-4 py-3 text-left text-white shadow-xs transition ${item.color}`}
                >
                  <div>
                    <p className="text-sm font-bold">{item.label}</p>
                    <p className="text-[11px] opacity-80">Export {item.ext}</p>
                  </div>
                  <Download className="h-4 w-4" />
                </button>
              ))}
            </div>
          </div>

          {/* Open Directly in Built-in Editors */}
          <div className="rounded-2xl border border-indigo-200/80 bg-indigo-50/50 p-5 dark:border-indigo-900/60 dark:bg-indigo-950/30">
            <h2 className="font-display text-sm font-bold text-indigo-900 dark:text-indigo-200">
              Want to edit this document before exporting?
            </h2>
            <div className="mt-3 flex flex-wrap gap-3">
              <button
                onClick={() =>
                  onNavigate('word-studio', { html: sourceHtml, fileName: sourceFile.name })
                }
                className="flex items-center gap-2 rounded-xl bg-white px-4 py-2.5 text-xs font-bold text-blue-700 shadow-xs ring-1 ring-blue-200 hover:bg-blue-50 dark:bg-slate-900 dark:text-blue-300 dark:ring-blue-900 dark:hover:bg-blue-950/60"
              >
                <FileText className="h-4 w-4" />
                Open in Word Studio <ArrowRight className="h-3.5 w-3.5" />
              </button>
              <button
                onClick={() =>
                  onNavigate('markdown-studio', { markdown: sourceMd, fileName: sourceFile.name })
                }
                className="flex items-center gap-2 rounded-xl bg-white px-4 py-2.5 text-xs font-bold text-violet-700 shadow-xs ring-1 ring-violet-200 hover:bg-violet-50 dark:bg-slate-900 dark:text-violet-300 dark:ring-violet-900 dark:hover:bg-violet-950/60"
              >
                <FileCode2 className="h-4 w-4" />
                Open in Markdown Studio <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {/* Live Content Preview */}
          <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs dark:border-slate-800 dark:bg-slate-900">
            <h3 className="mb-3 text-xs font-bold uppercase tracking-wider text-slate-400">
              Extracted Content Preview
            </h3>
            <div
              className="vellum-prose max-h-96 overflow-auto rounded-xl border border-slate-100 bg-slate-50/60 p-5 dark:border-slate-800 dark:bg-slate-950/40 dark:text-slate-200"
              dangerouslySetInnerHTML={{ __html: sourceHtml }}
            />
          </div>
        </div>
      )}
    </div>
  )
}
