'use client'

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { motion } from 'framer-motion'
import katex from 'katex'
import 'katex/dist/katex.min.css'
import DOMPurify from 'dompurify'
import {
  Bold,
  CheckSquare,
  Code,
  Columns2,
  Copy,
  Download,
  Eye,
  FileCode2,
  FileText,
  FolderOpen,
  Heading1,
  Heading2,
  Italic,
  Link as LinkIcon,
  List,
  ListTree,
  Quote,
  SlidersHorizontal,
  Table as TableIcon,
  X,
} from 'lucide-react'
import type { HandoffPayload, StudioToolId } from '../types/studio'
import { PdfPageSetupBar } from '../components/PdfPageSetupBar'
import { PdfPreviewModal } from '../components/PdfPreviewModal'
import {
  docxToHtml,
  escapeHtml,
  htmlToMarkdown,
  htmlToVectorPdfBytes,
  markdownToDocxBlob,
  markdownToHtml,
  pdfToMarkdown,
  type PdfPageSetupOptions,
} from '../utils/docEngine'
import { downloadBlob, downloadText, readFileAsText, stripExtension } from '../utils/formatters'

interface MarkdownStudioProps {
  handoff?: HandoffPayload | null
  onConsumeHandoff: () => void
  onNavigate: (tool: StudioToolId, payload?: HandoffPayload) => void
  onDirtyChange?: (dirty: boolean) => void
  notify: (type: 'success' | 'error' | 'info', title: string, description?: string) => void
}

const MD_TOOLBAR_ITEMS = [
  { icon: Heading1, title: 'H1', before: '# ', after: '', placeholder: 'Heading' },
  { icon: Heading2, title: 'H2', before: '## ', after: '', placeholder: 'Section' },
  { icon: Bold, title: 'Bold', before: '**', after: '**', placeholder: 'bold text' },
  { icon: Italic, title: 'Italic', before: '*', after: '*', placeholder: 'italic' },
  { icon: Quote, title: 'Quote', before: '> ', after: '', placeholder: 'quote' },
  { icon: Code, title: 'Code Block', before: '```\n', after: '\n```', placeholder: 'code' },
  { icon: List, title: 'Bullet List', before: '- ', after: '', placeholder: 'list item' },
  { icon: CheckSquare, title: 'Checklist', before: '- [ ] ', after: '', placeholder: 'task' },
  { icon: LinkIcon, title: 'Link', before: '[', after: '](https://)', placeholder: 'link text' },
  {
    icon: TableIcon,
    title: 'Table',
    before: '\n| Column 1 | Column 2 |\n| --- | --- |\n| Value 1 | Value 2 |\n',
    after: '',
    placeholder: '',
  },
] as const

const MD_TEMPLATES: { id: string; label: string; title: string; content: string }[] = [
  {
    id: 'readme',
    label: 'Open Source README',
    title: 'README',
    content: `# Project Name\n\n> Short, crisp tagline explaining what this project solves.\n\n## Features\n- Fast, zero-config setup\n- 100% TypeScript\n- Open source (MIT)\n\n## Quick Start\n\`\`\`bash\nnpm install\nnpm run dev\n\`\`\`\n\n## License\nMIT`,
  },
  {
    id: 'changelog',
    label: 'Release Changelog',
    title: 'CHANGELOG',
    content: `# Changelog\n\n## [1.1.0] - 2026-12-25\n### Added\n- New PDF Signature Pad & Margin Cropper\n- Apple-style gliding pill navigation\n\n### Fixed\n- Improved dark mode contrast across preview themes`,
  },
  {
    id: 'api',
    label: 'API Documentation',
    title: 'API_DOCS',
    content: `# API Reference\n\n## \`POST /v1/convert\`\nConverts a document payload into the requested target format.\n\n| Parameter | Type | Required | Description |\n| --- | --- | --- | --- |\n| \`file\` | \`File\` | Yes | Source document |\n| \`format\` | \`string\` | Yes | \`pdf\`, \`docx\`, or \`md\` |\n\n\`\`\`json\n{\n  "status": "ok",\n  "bytes": 48210\n}\n\`\`\``,
  },
]

const SAMPLE_MD = `# Markdown Studio

Write, preview, and convert **GitHub-Flavored Markdown** in real time, or drop any \`.md\`, \`.docx\`, or \`.pdf\` file to view and edit it.

## What You Can Do
- **Live Split View:** Switch between Write, Split, or Reader mode
- **Direct Exports:** Export to **PDF**, **Word (.docx)**, **HTML**, or **Markdown**
- **Local Processing:** Runs completely in your browser with nothing saved after closing

### Example Code Block
\`\`\`typescript
export function formatTitle(name: string): string {
  return name.trim().replace(/\\s+/g, '-')
}
\`\`\`

### Task Checklist
- [x] GFM tables & syntax highlighting
- [x] Convert Markdown to PDF & Word (.docx)
- [x] Convert Word & PDF to Markdown

| Format | Import | Export |
| --- | --- | --- |
| Markdown (.md) | Yes | Yes |
| Word (.docx) | Yes | Yes |
| PDF (.pdf) | Yes | Yes |
`

export const MarkdownStudio: React.FC<MarkdownStudioProps> = ({
  handoff,
  onConsumeHandoff,
  onNavigate,
  onDirtyChange,
  notify,
}) => {
  const [title, setTitle] = useState('README')
  const [markdown, setMarkdown] = useState(SAMPLE_MD)

  useEffect(() => {
    onDirtyChange?.(markdown !== SAMPLE_MD && markdown.trim().length > 0)
  }, [markdown, onDirtyChange])
  const [viewMode, setViewMode] = useState<'split' | 'edit' | 'preview'>('split')
  const [previewTheme, setPreviewTheme] = useState<'clean' | 'serif' | 'dark'>('clean')
  const [showToc, setShowToc] = useState(false)
  const [showPageSetup, setShowPageSetup] = useState(false)
  const [pdfPageSetup, setPdfPageSetup] = useState<PdfPageSetupOptions>({
    pageSize: 'A4',
    orientation: 'portrait',
    marginPt: 54,
    showPageNumbers: true,
  })
  const [busy, setBusy] = useState(false)
  const [previewPdfBytes, setPreviewPdfBytes] = useState<Uint8Array | null>(null)
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const previewContainerRef = useRef<HTMLDivElement>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)

  const renderedHtml = useMemo(() => {
    // Pure collision-proof sentinel guaranteed not to appear anywhere in user markdown
    let sentinel = 'VLMTOK'
    while (markdown.includes(sentinel)) {
      sentinel += 'X'
    }
    const codePlaceholders: string[] = []
    const mathPlaceholders: string[] = []

    let work = markdown.replace(/```[\s\S]*?```|`[^`\n]+`/g, (m) => {
      const idx = codePlaceholders.push(m) - 1
      return `${sentinel}CODE_${idx}_END`
    })

    work = work.replace(/\$\$([\s\S]+?)\$\$/g, (_, expr: string) => {
      try {
        const html = katex.renderToString(expr.trim(), {
          displayMode: true,
          throwOnError: false,
          maxSize: 20,
          maxExpand: 500,
        })
        const idx = mathPlaceholders.push(`<div class="my-3 overflow-x-auto">${html}</div>`) - 1
        return `${sentinel}MATH_${idx}_END`
      } catch {
        return `$$${expr}$$`
      }
    })

    work = work.replace(/(?<!\$)\$(?!\$)([^$\n]+?)\$(?!\$)/g, (_, expr: string) => {
      try {
        const html = katex.renderToString(expr.trim(), {
          displayMode: false,
          throwOnError: false,
          maxSize: 20,
          maxExpand: 500,
        })
        const idx = mathPlaceholders.push(html) - 1
        return `${sentinel}MATH_${idx}_END`
      } catch {
        return `$${expr}$`
      }
    })

    const codeRe = new RegExp(`${sentinel}CODE_(\\d+)_END`, 'g')
    const mathRe = new RegExp(`${sentinel}MATH_(\\d+)_END`, 'g')
    work = work.replace(codeRe, (_, i) => codePlaceholders[Number(i)] || '')

    let html = markdownToHtml(work)
    if (mathPlaceholders.length > 0) {
      html = html.replace(mathRe, (_, i) => mathPlaceholders[Number(i)] || '')
      html = DOMPurify.sanitize(html, {
        USE_PROFILES: { html: true, mathMl: true, svg: true },
        FORBID_TAGS: ['script', 'iframe', 'object', 'embed', 'form', 'foreignObject'],
        FORBID_ATTR: ['onerror', 'onload', 'onclick', 'onmouseover', 'onfocus'],
      })
    }
    return html
  }, [markdown])

  useEffect(() => {
    const container = previewContainerRef.current
    if (!container || viewMode === 'edit') return
    const blocks = Array.from(container.querySelectorAll('pre > code.language-mermaid'))
    if (!blocks.length) return

    let cancelled = false
    const renderDiagrams = async () => {
      try {
        const mermaid = (await import('mermaid')).default
        mermaid.initialize({
          startOnLoad: false,
          securityLevel: 'strict',
          suppressErrorRendering: true,
          theme: previewTheme === 'dark' ? 'dark' : 'default',
        })
        for (let i = 0; i < blocks.length; i++) {
          if (cancelled) return
          const codeEl = blocks[i]
          const preEl = codeEl.parentElement
          if (!preEl) continue
          const def = codeEl.textContent || ''
          try {
            const { svg } = await mermaid.render(`vellum_mmd_${Date.now()}_${i}`, def)
            if (cancelled) return
            const wrapper = document.createElement('div')
            wrapper.className = 'my-4 flex justify-center overflow-x-auto rounded-xl border border-slate-200/70 bg-white/80 p-3 dark:border-slate-800 dark:bg-slate-950/60'
            wrapper.innerHTML = DOMPurify.sanitize(svg, {
              USE_PROFILES: { svg: true, svgFilters: true },
              FORBID_TAGS: ['script', 'foreignObject'],
            })
            preEl.replaceWith(wrapper)
          } catch {
            // Keep raw code block while user is still typing Mermaid syntax
          }
        }
      } catch {
        // Ignore mermaid load errors
      }
    }
    void renderDiagrams()
    return () => {
      cancelled = true
    }
  }, [renderedHtml, previewTheme, viewMode])

  const toc = useMemo(() => {
    const lines = markdown.split('\n')
    const items: { level: number; text: string }[] = []
    for (const line of lines) {
      const m = line.match(/^(#{1,3})\s+(.+)$/)
      if (m) items.push({ level: m[1].length, text: m[2].trim() })
    }
    return items
  }, [markdown])

  const importFile = useCallback(
    async (file: File) => {
      setBusy(true)
      try {
        const lower = file.name.toLowerCase()
        let md = ''
        if (lower.endsWith('.docx')) {
          const html = await docxToHtml(file)
          md = htmlToMarkdown(html)
        } else if (lower.endsWith('.pdf')) {
          md = await pdfToMarkdown(file)
        } else {
          md = await readFileAsText(file)
        }
        setMarkdown(md)
        setTitle(stripExtension(file.name))
        notify('success', `Loaded ${file.name}`, 'Ready to view or edit in Markdown Studio.')
      } catch (e) {
        notify('error', 'Failed to open file', String(e))
      } finally {
        setBusy(false)
      }
    },
    [notify],
  )

  useEffect(() => {
    if (!handoff) return
    queueMicrotask(() => {
      if (handoff.file) {
        void importFile(handoff.file)
      } else if (handoff.markdown) {
        setMarkdown(handoff.markdown)
        if (handoff.fileName) setTitle(stripExtension(handoff.fileName))
      } else if (handoff.html) {
        setMarkdown(htmlToMarkdown(handoff.html))
        if (handoff.fileName) setTitle(stripExtension(handoff.fileName))
      }
      onConsumeHandoff()
    })
  }, [handoff, importFile, onConsumeHandoff])

  const insertSnippet = (before: string, after = '', placeholder = '') => {
    const el = textareaRef.current
    if (!el) return
    const start = el.selectionStart
    const end = el.selectionEnd
    const selected = markdown.slice(start, end) || placeholder
    const next = markdown.slice(0, start) + before + selected + after + markdown.slice(end)
    setMarkdown(next)
    setTimeout(() => {
      el.focus()
      el.setSelectionRange(start + before.length, start + before.length + selected.length)
    }, 10)
  }

  const exportPdf = async () => {
    setBusy(true)
    try {
      const bytes = await htmlToVectorPdfBytes(renderedHtml, pdfPageSetup)
      downloadBlob(
        new Blob([bytes.slice()], { type: 'application/pdf' }),
        `${title || 'markdown'}.pdf`,
      )
      notify('success', 'Markdown exported to PDF')
    } catch (e) {
      notify('error', 'PDF export failed', String(e))
    } finally {
      setBusy(false)
    }
  }

  const previewPdf = async () => {
    setBusy(true)
    try {
      const bytes = await htmlToVectorPdfBytes(renderedHtml, pdfPageSetup)
      setPreviewPdfBytes(bytes)
    } catch (e) {
      notify('error', 'PDF preview failed', String(e))
    } finally {
      setBusy(false)
    }
  }

  const exportDocx = async () => {
    setBusy(true)
    try {
      const blob = await markdownToDocxBlob(markdown)
      downloadBlob(blob, `${title || 'markdown'}.docx`)
      notify('success', 'Markdown exported to Word (.docx)')
    } catch (e) {
      notify('error', 'Word export failed', String(e))
    } finally {
      setBusy(false)
    }
  }

  const exportHtml = () => {
    const safeTitle = escapeHtml(title || 'markdown')
    const full = `<!doctype html><html><head><meta charset="utf-8"><title>${safeTitle}</title><style>body{font-family:system-ui,sans-serif;max-width:760px;margin:40px auto;padding:0 20px;line-height:1.7;color:#1e293b}pre{background:#0f172a;color:#e2e8f0;padding:16px;border-radius:8px;overflow:auto}table{border-collapse:collapse;width:100%}th,td{border:1px solid #cbd5e1;padding:8px}</style></head><body>${renderedHtml}</body></html>`
    downloadText(full, `${title || 'markdown'}.html`, 'text/html;charset=utf-8')
    notify('success', 'HTML exported')
  }

  const wordCount = markdown.trim() ? markdown.trim().split(/\s+/).length : 0

  return (
    <div className="mx-auto max-w-7xl px-4 pb-16 pt-5 sm:px-6">
      {/* Header Bar */}
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3 shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-violet-500/10 text-violet-600 dark:text-violet-400">
            <FileCode2 className="h-5 w-5" />
          </div>
          <div>
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="font-display bg-transparent text-sm font-bold text-slate-900 focus:outline-none dark:text-white sm:text-base"
            />
            <p className="text-[11px] text-slate-500">
              {wordCount} words • {markdown.split('\n').length} lines {busy ? '• Working...' : ''}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            defaultValue=""
            onChange={(e) => {
              const tpl = MD_TEMPLATES.find((t) => t.id === e.target.value)
              if (tpl) {
                setMarkdown(tpl.content)
                setTitle(tpl.title)
                notify('info', `Loaded "${tpl.label}" template`)
              }
              e.target.value = ''
            }}
            className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
          >
            <option value="" disabled>
              Templates...
            </option>
            {MD_TEMPLATES.map((t) => (
              <option key={t.id} value={t.id}>
                {t.label}
              </option>
            ))}
          </select>

          <button
            onClick={() => fileInputRef.current?.click()}
            className="flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
          >
            <FolderOpen className="h-3.5 w-3.5" />
            Open (.md / .docx / .pdf)
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".md,.markdown,.txt,.docx,.pdf"
            className="hidden"
            onChange={(e) => {
              if (e.target.files?.[0]) void importFile(e.target.files[0])
              e.target.value = ''
            }}
          />

          <button
            onClick={() => {
              setMarkdown('')
              setTitle('Untitled')
              notify('info', 'Markdown cleared')
            }}
            title="Clear markdown"
            className="flex items-center gap-1 rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-rose-50 hover:text-rose-600 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-rose-950/50 dark:hover:text-rose-400"
          >
            <X className="h-3.5 w-3.5" /> Clear
          </button>

          <button
            onClick={() => onNavigate('word-studio', { html: renderedHtml, fileName: `${title}.docx` })}
            className="flex items-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50 px-3 py-2 text-xs font-semibold text-blue-700 hover:bg-blue-100 dark:border-blue-900 dark:bg-blue-950/50 dark:text-blue-300 dark:hover:bg-blue-900/60"
          >
            <FileText className="h-3.5 w-3.5" />
            Edit in Word Studio
          </button>

          <button
            onClick={() => {
              downloadText(markdown, `${title || 'document'}.md`, 'text/markdown;charset=utf-8')
              notify('success', 'Markdown (.md) downloaded')
            }}
            className="rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
          >
            .MD
          </button>
          <button
            onClick={exportHtml}
            className="rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
          >
            .HTML
          </button>
          <button
            onClick={exportDocx}
            className="flex items-center gap-1.5 rounded-xl bg-blue-600 px-3 py-2 text-xs font-semibold text-white hover:bg-blue-500"
          >
            <Download className="h-3.5 w-3.5" /> Word
          </button>
          <button
            onClick={() => setShowPageSetup((s) => !s)}
            className={`flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold ${
              showPageSetup
                ? 'border-indigo-400 bg-indigo-50 text-indigo-700 dark:border-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300'
                : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700'
            }`}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" /> PDF Setup
          </button>
          <button
            onClick={previewPdf}
            className="flex items-center gap-1.5 rounded-xl border border-violet-200 bg-violet-50 px-3 py-2 text-xs font-semibold text-violet-700 hover:bg-violet-100 dark:border-violet-900 dark:bg-violet-950/50 dark:text-violet-300 dark:hover:bg-violet-900/60"
          >
            <Eye className="h-3.5 w-3.5" /> Preview PDF
          </button>
          <button
            onClick={exportPdf}
            className="flex items-center gap-1.5 rounded-xl bg-violet-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-violet-500"
          >
            <Download className="h-3.5 w-3.5" /> PDF
          </button>
        </div>
      </div>

      {/* Optional PDF Page Setup Bar */}
      {showPageSetup && <PdfPageSetupBar value={pdfPageSetup} onChange={setPdfPageSetup} />}

      {/* Formatting & View Controls */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-white p-2 shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center gap-1">
          {MD_TOOLBAR_ITEMS.map((item) => {
            const Icon = item.icon
            return (
              <button
                key={item.title}
                onClick={() => insertSnippet(item.before, item.after, item.placeholder)}
                title={item.title}
                className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white"
              >
                <Icon className="h-4 w-4" />
              </button>
            )
          })}
          <button
            onClick={() => {
              void navigator.clipboard.writeText(markdown)
              notify('info', 'Copied Markdown to clipboard')
            }}
            className="ml-1 flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            <Copy className="h-3.5 w-3.5" /> Copy
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => setShowToc((s) => !s)}
            className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold ${
              showToc ? 'bg-violet-600 text-white' : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
            }`}
          >
            <ListTree className="h-3.5 w-3.5" /> Outline
          </button>

          <select
            value={previewTheme}
            onChange={(e) => setPreviewTheme(e.target.value as typeof previewTheme)}
            className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1.5 text-xs font-semibold dark:border-slate-700 dark:bg-slate-800"
          >
            <option value="clean">Theme: GitHub Clean</option>
            <option value="serif">Theme: Editorial Serif</option>
            <option value="dark">Theme: Midnight Dark</option>
          </select>

          <div className="inline-flex rounded-full bg-slate-100 p-1 dark:bg-slate-800">
            {(
              [
                { id: 'edit', label: 'Write', icon: FileCode2 },
                { id: 'split', label: 'Split', icon: Columns2 },
                { id: 'preview', label: 'Reader', icon: Eye },
              ] as const
            ).map((m) => {
              const Icon = m.icon
              return (
                <button
                  key={m.id}
                  onClick={() => setViewMode(m.id)}
                  className={`relative flex items-center gap-1 whitespace-nowrap rounded-full px-3 py-1 text-xs font-semibold transition-colors ${
                    viewMode === m.id
                      ? 'text-slate-900 dark:text-white'
                      : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-white'
                  }`}
                >
                  {viewMode === m.id && (
                    <motion.span
                      layoutId="md-view-pill"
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
        </div>
      </div>

      {/* Main Split Workspace */}
      <div className="grid gap-4 lg:grid-cols-12">
        {showToc && (
          <aside className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 lg:col-span-3">
            <h4 className="mb-3 text-xs font-bold uppercase tracking-wider text-slate-400">
              Document Outline
            </h4>
            {toc.length === 0 ? (
              <p className="text-xs text-slate-500">Add # Headings to build an outline.</p>
            ) : (
              <ul className="space-y-1.5 text-xs">
                {toc.map((item, idx) => (
                  <li
                    key={idx}
                    style={{ paddingLeft: `${(item.level - 1) * 12}px` }}
                    className="truncate font-medium text-slate-700 dark:text-slate-300"
                  >
                    {item.text}
                  </li>
                ))}
              </ul>
            )}
          </aside>
        )}

        <div
          className={`grid gap-4 ${
            showToc ? 'lg:col-span-9' : 'lg:col-span-12'
          } ${viewMode === 'split' ? 'md:grid-cols-2' : 'grid-cols-1'}`}
        >
          {(viewMode === 'edit' || viewMode === 'split') && (
            <div className="flex flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs dark:border-slate-800 dark:bg-slate-900">
              <div className="border-b border-slate-100 bg-slate-50/70 px-4 py-2 text-[11px] font-bold uppercase tracking-wider text-slate-400 dark:border-slate-800 dark:bg-slate-950/40">
                Markdown Source
              </div>
              <textarea
                ref={textareaRef}
                dir="auto"
                value={markdown}
                onChange={(e) => setMarkdown(e.target.value)}
                spellCheck={false}
                className="min-h-[640px] w-full flex-1 resize-none bg-transparent p-5 font-mono text-sm leading-relaxed text-slate-800 focus:outline-none dark:text-slate-100"
              />
            </div>
          )}

          {(viewMode === 'preview' || viewMode === 'split') && (
            <div
              className={`flex flex-col overflow-hidden rounded-2xl border shadow-xs ${
                previewTheme === 'dark'
                  ? 'border-slate-800 bg-slate-950'
                  : 'border-slate-200 bg-white dark:border-slate-800'
              }`}
            >
              <div
                className={`border-b px-4 py-2 text-[11px] font-bold uppercase tracking-wider ${
                  previewTheme === 'dark'
                    ? 'border-slate-800 bg-slate-900 text-slate-400'
                    : 'border-slate-100 bg-slate-50/70 text-slate-400'
                }`}
              >
                Live Preview
              </div>
              <div
                ref={previewContainerRef}
                dir="auto"
                style={{
                  fontFamily: previewTheme === 'serif' ? 'Georgia, Cambria, serif' : undefined,
                }}
                className={`min-h-[640px] flex-1 overflow-auto p-6 sm:p-8 vellum-prose ${
                  previewTheme === 'dark' ? 'vellum-prose-dark' : ''
                }`}
                dangerouslySetInnerHTML={{ __html: renderedHtml }}
              />
            </div>
          )}
        </div>
      </div>
      <PdfPreviewModal
        pdfBytes={previewPdfBytes}
        fileName={`${title || 'markdown'}.pdf`}
        onClose={() => setPreviewPdfBytes(null)}
      />
    </div>
  )
}
