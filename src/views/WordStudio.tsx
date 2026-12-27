'use client'

import React, { useCallback, useEffect, useRef, useState } from 'react'
import { useEditor, EditorContent } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import TextAlign from '@tiptap/extension-text-align'
import { TextStyle } from '@tiptap/extension-text-style'
import Color from '@tiptap/extension-color'
import Highlight from '@tiptap/extension-highlight'
import FontFamily from '@tiptap/extension-font-family'
import ImageExt from '@tiptap/extension-image'
import { Table } from '@tiptap/extension-table'
import TableRow from '@tiptap/extension-table-row'
import TableCell from '@tiptap/extension-table-cell'
import TableHeader from '@tiptap/extension-table-header'
import TaskList from '@tiptap/extension-task-list'
import TaskItem from '@tiptap/extension-task-item'
import Placeholder from '@tiptap/extension-placeholder'
import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  Bold,
  CheckSquare,
  Code,
  Download,
  Eye,
  FileCode2,
  FileText,
  FolderOpen,
  Highlighter,
  ImagePlus,
  Italic,
  Link as LinkIcon,
  List,
  ListOrdered,
  Minus,
  Quote,
  Redo2,
  Replace,
  SlidersHorizontal,
  Strikethrough,
  Table as TableIcon,
  Underline as UnderlineIcon,
  Undo2,
  X,
} from 'lucide-react'
import { SmoothColorPicker } from '../components/SmoothColorPicker'
import { PdfPageSetupBar } from '../components/PdfPageSetupBar'
import { PdfPreviewModal } from '../components/PdfPreviewModal'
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
  type PdfPageSetupOptions,
} from '../utils/docEngine'
import {
  downloadBlob,
  downloadText,
  readFileAsDataUrl,
  readFileAsText,
  stripExtension,
} from '../utils/formatters'

interface WordStudioProps {
  handoff?: HandoffPayload | null
  onConsumeHandoff: () => void
  onNavigate: (tool: StudioToolId, payload?: HandoffPayload) => void
  onDirtyChange?: (dirty: boolean) => void
  notify: (type: 'success' | 'error' | 'info', title: string, description?: string) => void
}

const WORD_TEMPLATES: { id: string; label: string; title: string; html: string }[] = [
  {
    id: 'resume',
    label: 'Modern Resume / CV',
    title: 'Resume',
    html: `<h1>[Your Name]</h1><p><strong>[Your Title]</strong> • [City, Country] • you@example.com • github.com/username</p><hr/><h2>Summary</h2><p>Short 2-3 sentence summary of your background, focus areas, and key strengths.</p><h2>Experience</h2><h3>[Role Title] | [Company Name] (2023 - Present)</h3><ul><li>Key project or measurable impact you delivered.</li><li>Second major accomplishment or technical improvement.</li></ul><h3>[Previous Role] | [Previous Company] (2020 - 2023)</h3><ul><li>Summary of core responsibilities and results.</li></ul><h2>Skills</h2><p>TypeScript, React, Next.js, Node.js, SQL, Design Systems</p>`,
  },
  {
    id: 'invoice',
    label: 'Client Invoice',
    title: 'Invoice_001',
    html: `<h1>INVOICE #001</h1><p><strong>Date:</strong> December 25, 2026 &nbsp;|&nbsp; <strong>Due:</strong> January 10, 2027</p><p><strong>From:</strong> Your Studio Name &nbsp;|&nbsp; <strong>Bill To:</strong> Client Company Inc.</p><table><thead><tr><th>Description</th><th>Qty</th><th>Rate</th><th>Total</th></tr></thead><tbody><tr><td>UI/UX Design &amp; Prototyping</td><td>1</td><td>$1,200</td><td>$1,200</td></tr><tr><td>Full-Stack Next.js Implementation</td><td>1</td><td>$2,400</td><td>$2,400</td></tr><tr><td><strong>Total Due</strong></td><td></td><td></td><td><strong>$3,600</strong></td></tr></tbody></table><p><em>Thank you for your business!</em></p>`,
  },
  {
    id: 'meeting',
    label: 'Meeting Notes',
    title: 'Meeting Notes',
    html: `<h1>Weekly Product Sync</h1><p><strong>Date:</strong> Today &nbsp;|&nbsp; <strong>Attendees:</strong> Engineering, Design, Product</p><h2>Agenda &amp; Decisions</h2><ul><li>Finalize Q1 roadmap priorities and milestones.</li><li>Review design polish and accessibility audit.</li></ul><h2>Action Items</h2><ul data-type="taskList"><li data-type="taskItem" data-checked="false"><p>Share updated Figma specs with engineering</p></li><li data-type="taskItem" data-checked="false"><p>Ship v1.0 release notes</p></li></ul>`,
  },
  {
    id: 'blank',
    label: 'Blank Document',
    title: 'Untitled Document',
    html: `<p></p>`,
  },
]

const DEFAULT_HTML = `
<h1>Untitled Document</h1>
<p>Open any <code>.docx</code>, <code>.md</code>, or <code>.pdf</code> file to edit it directly in your browser, pick a template above, or start writing below.</p>
<h2>Supported Features</h2>
<ul>
  <li>Edit <strong>Word (.docx)</strong> documents with headings, tables, images, checklists, and formatting</li>
  <li>Export to <strong>Word (.docx)</strong>, <strong>PDF (.pdf)</strong>, or <strong>Markdown (.md)</strong></li>
  <li>Switch directly to <strong>Markdown Studio</strong> in one click</li>
</ul>
<table>
  <thead>
    <tr><th>Feature</th><th>Availability</th><th>Storage</th></tr>
  </thead>
  <tbody>
    <tr><td>Formatting, Tables &amp; Images</td><td>Built-in</td><td>Browser Memory Only</td></tr>
    <tr><td>DOCX / PDF / MD Export</td><td>Direct Download</td><td>No Uploads</td></tr>
  </tbody>
</table>
`

export const WordStudio: React.FC<WordStudioProps> = ({
  handoff,
  onConsumeHandoff,
  onNavigate,
  onDirtyChange,
  notify,
}) => {
  const [docTitle, setDocTitle] = useState('Untitled Document')
  const [zoom, setZoom] = useState(100)
  const [busy, setBusy] = useState(false)
  const [showFind, setShowFind] = useState(false)
  const [showPageSetup, setShowPageSetup] = useState(false)
  const [pdfPageSetup, setPdfPageSetup] = useState<PdfPageSetupOptions>({
    pageSize: 'A4',
    orientation: 'portrait',
    marginPt: 54,
    showPageNumbers: true,
  })
  const [findText, setFindText] = useState('')
  const [replaceText, setReplaceText] = useState('')
  const [previewPdfBytes, setPreviewPdfBytes] = useState<Uint8Array | null>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const imgInputRef = useRef<HTMLInputElement>(null)

  const editor = useEditor({
    immediatelyRender: false,
    extensions: [
      StarterKit.configure({
        link: {
          openOnClick: false,
          protocols: ['http', 'https', 'mailto', 'tel'],
        },
      }),
      TextStyle,
      Color,
      FontFamily,
      Highlight.configure({ multicolor: true }),
      TextAlign.configure({ types: ['heading', 'paragraph'] }),
      ImageExt.configure({ allowBase64: true }),
      Table.configure({ resizable: true }),
      TableRow,
      TableHeader,
      TableCell,
      TaskList,
      TaskItem.configure({ nested: true }),
      Placeholder.configure({ placeholder: 'Start typing your document...' }),
    ],
    content: DEFAULT_HTML,
    onUpdate: ({ editor: ed }) => {
      onDirtyChange?.(ed.getText().trim().length > 0)
    },
    editorProps: {
      attributes: {
        class: 'vellum-prose min-h-[780px] focus:outline-none',
      },
    },
  })

  const importFile = useCallback(
    async (file: File) => {
      if (!editor) return
      setBusy(true)
      try {
        const lower = file.name.toLowerCase()
        let html = ''
        if (lower.endsWith('.docx')) {
          html = await docxToHtml(file)
        } else if (lower.endsWith('.odt')) {
          html = await odtToHtml(file)
        } else if (lower.endsWith('.rtf')) {
          html = rtfToHtml(await readFileAsText(file))
        } else if (lower.endsWith('.md') || lower.endsWith('.markdown')) {
          const md = await readFileAsText(file)
          html = markdownToHtml(md)
        } else if (lower.endsWith('.pdf')) {
          html = await pdfToHtml(file)
        } else if (lower.endsWith('.html') || lower.endsWith('.htm')) {
          html = sanitizeHtml(await readFileAsText(file))
        } else {
          const txt = await readFileAsText(file)
          html = txt
            .split(/\n{2,}/)
            .map((p) => `<p>${escapeHtml(p).replace(/\n/g, '<br/>')}</p>`)
            .join('')
        }
        editor.commands.setContent(sanitizeHtml(html) || '<p></p>')
        setDocTitle(stripExtension(file.name))
        notify('success', `Opened ${file.name}`, 'Ready to edit in Word Studio.')
      } catch (e) {
        notify('error', 'Failed to open document', String(e))
      } finally {
        setBusy(false)
      }
    },
    [editor, notify],
  )

  useEffect(() => {
    if (!handoff || !editor) return
    queueMicrotask(() => {
      if (handoff.file) {
        void importFile(handoff.file)
      } else if (handoff.html) {
        editor.commands.setContent(sanitizeHtml(handoff.html))
        if (handoff.fileName) setDocTitle(stripExtension(handoff.fileName))
      } else if (handoff.markdown) {
        editor.commands.setContent(markdownToHtml(handoff.markdown))
        if (handoff.fileName) setDocTitle(stripExtension(handoff.fileName))
      }
      onConsumeHandoff()
    })
  }, [handoff, editor, importFile, onConsumeHandoff])

  const exportDocx = async () => {
    if (!editor) return
    setBusy(true)
    try {
      const blob = await htmlToDocxBlob(editor.getHTML())
      downloadBlob(blob, `${docTitle || 'document'}.docx`)
      notify('success', 'Word (.docx) exported')
    } catch (e) {
      notify('error', 'DOCX export failed', String(e))
    } finally {
      setBusy(false)
    }
  }

  const exportPdf = async () => {
    if (!editor) return
    setBusy(true)
    try {
      const bytes = await htmlToVectorPdfBytes(editor.getHTML(), pdfPageSetup)
      downloadBlob(
        new Blob([bytes.slice()], { type: 'application/pdf' }),
        `${docTitle || 'document'}.pdf`,
      )
      notify('success', 'PDF exported', 'Selectable vector PDF downloaded.')
    } catch (e) {
      notify('error', 'PDF export failed', String(e))
    } finally {
      setBusy(false)
    }
  }

  const previewPdf = async () => {
    if (!editor) return
    setBusy(true)
    try {
      const bytes = await htmlToVectorPdfBytes(editor.getHTML(), pdfPageSetup)
      setPreviewPdfBytes(bytes)
    } catch (e) {
      notify('error', 'PDF preview failed', String(e))
    } finally {
      setBusy(false)
    }
  }

  const exportMarkdown = () => {
    if (!editor) return
    const md = htmlToMarkdown(editor.getHTML())
    downloadText(md, `${docTitle || 'document'}.md`, 'text/markdown;charset=utf-8')
    notify('success', 'Markdown (.md) exported')
  }

  const sendToMarkdownStudio = () => {
    if (!editor) return
    const md = htmlToMarkdown(editor.getHTML())
    onNavigate('markdown-studio', { markdown: md, fileName: `${docTitle}.md` })
  }

  const runFindReplaceAll = () => {
    if (!editor || !findText) return
    const escaped = findText.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const re = new RegExp(escaped, 'gi')
    const ranges: { from: number; to: number }[] = []

    // Walk ProseMirror text nodes so HTML tags & attributes are never corrupted
    editor.state.doc.descendants((node, pos) => {
      if (!node.isText || !node.text) return
      re.lastIndex = 0
      let match: RegExpExecArray | null
      while ((match = re.exec(node.text)) !== null) {
        if (match[0].length === 0) break
        ranges.push({ from: pos + match.index, to: pos + match.index + match[0].length })
      }
    })

    if (!ranges.length) {
      notify('info', `No matches found for "${findText}"`)
      return
    }

    const tr = editor.state.tr
    // Apply in reverse document order so earlier offsets stay valid
    for (let i = ranges.length - 1; i >= 0; i--) {
      tr.insertText(replaceText, ranges[i].from, ranges[i].to)
    }
    editor.view.dispatch(tr)
    notify('success', `Replaced ${ranges.length} occurrence(s)`)
  }

  const handleInsertImage = async (file: File) => {
    if (!editor) return
    try {
      const dataUrl = await readFileAsDataUrl(file)
      editor.chain().focus().setImage({ src: dataUrl }).run()
    } catch (e) {
      notify('error', 'Failed to insert image', String(e))
    }
  }

  const handleSetLink = () => {
    if (!editor) return
    const prev = editor.getAttributes('link').href || ''
    const url = window.prompt('Enter URL (https://, mailto:, or tel:):', prev)
    if (url === null) return
    const trimmed = url.trim()
    if (trimmed === '') {
      editor.chain().focus().unsetLink().run()
      return
    }
    if (!/^(https?:\/\/|mailto:|tel:)/i.test(trimmed)) {
      notify('error', 'Invalid link URL', 'Links must start with https://, http://, mailto:, or tel:')
      return
    }
    editor.chain().focus().setLink({ href: trimmed }).run()
  }

  const plainText = editor?.getText() || ''
  const wordCount = plainText.trim() ? plainText.trim().split(/\s+/).length : 0

  const btn = (active: boolean) =>
    `flex h-8 w-8 items-center justify-center rounded-lg transition ${
      active
        ? 'bg-blue-600 text-white shadow-xs'
        : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white'
    }`

  return (
    <div className="mx-auto max-w-7xl px-4 pb-16 pt-5 sm:px-6">
      {/* Top File & Export Bar */}
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3 shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-500/10 text-blue-600 dark:text-blue-400">
            <FileText className="h-5 w-5" />
          </div>
          <div>
            <input
              value={docTitle}
              onChange={(e) => setDocTitle(e.target.value)}
              className="font-display bg-transparent text-sm font-bold text-slate-900 focus:outline-none dark:text-white sm:text-base"
            />
            <p className="text-[11px] text-slate-500">
              {wordCount} words • {plainText.length} chars {busy ? '• Working...' : ''}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            defaultValue=""
            onChange={(e) => {
              const tpl = WORD_TEMPLATES.find((t) => t.id === e.target.value)
              if (tpl && editor) {
                editor.commands.setContent(tpl.html)
                setDocTitle(tpl.title)
                notify('info', `Loaded "${tpl.label}" template`)
              }
              e.target.value = ''
            }}
            className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
          >
            <option value="" disabled>
              Templates...
            </option>
            {WORD_TEMPLATES.map((t) => (
              <option key={t.id} value={t.id}>
                {t.label}
              </option>
            ))}
          </select>

          <button
            onClick={() => setShowFind((s) => !s)}
            className={`flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold ${
              showFind
                ? 'border-blue-400 bg-blue-50 text-blue-700 dark:border-blue-800 dark:bg-blue-950/60 dark:text-blue-300'
                : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700'
            }`}
          >
            <Replace className="h-3.5 w-3.5" />
            Find & Replace
          </button>

          <button
            onClick={() => fileInputRef.current?.click()}
            className="flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
          >
            <FolderOpen className="h-3.5 w-3.5" />
            Open (.docx / .odt / .rtf / .md / .pdf)
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".docx,.odt,.rtf,.md,.markdown,.pdf,.txt,.html"
            className="hidden"
            onChange={(e) => {
              if (e.target.files?.[0]) void importFile(e.target.files[0])
              e.target.value = ''
            }}
          />

          <button
            onClick={() => {
              editor?.commands.setContent('<p></p>')
              setDocTitle('Untitled Document')
              onDirtyChange?.(false)
              notify('info', 'Document cleared')
            }}
            title="Clear document"
            className="flex items-center gap-1 rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-rose-50 hover:text-rose-600 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-rose-950/50 dark:hover:text-rose-400"
          >
            <X className="h-3.5 w-3.5" /> Clear
          </button>

          <button
            onClick={sendToMarkdownStudio}
            className="flex items-center gap-1.5 rounded-xl border border-violet-200 bg-violet-50 px-3 py-2 text-xs font-semibold text-violet-700 hover:bg-violet-100 dark:border-violet-900 dark:bg-violet-950/50 dark:text-violet-300 dark:hover:bg-violet-900/60"
          >
            <FileCode2 className="h-3.5 w-3.5" />
            Edit as Markdown
          </button>

          <button
            onClick={exportMarkdown}
            className="rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            .MD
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
            className="flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-100 dark:border-rose-900 dark:bg-rose-950/50 dark:text-rose-300 dark:hover:bg-rose-900/60"
          >
            <Eye className="h-3.5 w-3.5" /> Preview PDF
          </button>
          <button
            onClick={exportPdf}
            className="flex items-center gap-1.5 rounded-xl bg-rose-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-rose-500"
          >
            <Download className="h-3.5 w-3.5" /> PDF
          </button>
          <button
            onClick={exportDocx}
            className="flex items-center gap-1.5 rounded-xl bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-500"
          >
            <Download className="h-3.5 w-3.5" /> Word (.docx)
          </button>
        </div>
      </div>

      {/* Optional PDF Page Setup Bar */}
      {showPageSetup && <PdfPageSetupBar value={pdfPageSetup} onChange={setPdfPageSetup} />}

      {/* Optional Find & Replace Bar */}
      {showFind && (
        <div className="mb-3 flex flex-wrap items-center gap-2 rounded-2xl border border-blue-200 bg-blue-50/70 px-4 py-2.5 text-xs dark:border-blue-900/60 dark:bg-blue-950/40">
          <input
            value={findText}
            onChange={(e) => setFindText(e.target.value)}
            placeholder="Find text..."
            className="rounded-xl border border-blue-200 bg-white px-3 py-1.5 dark:border-blue-800 dark:bg-slate-900"
          />
          <input
            value={replaceText}
            onChange={(e) => setReplaceText(e.target.value)}
            placeholder="Replace with..."
            className="rounded-xl border border-blue-200 bg-white px-3 py-1.5 dark:border-blue-800 dark:bg-slate-900"
          />
          <button
            onClick={runFindReplaceAll}
            className="rounded-xl bg-blue-600 px-3.5 py-1.5 font-semibold text-white hover:bg-blue-500"
          >
            Replace All
          </button>
        </div>
      )}

      {/* Ribbon Formatting Toolbar */}
      {editor && (
        <div className="sticky top-[68px] z-30 mb-5 flex flex-wrap items-center gap-1 rounded-2xl border border-slate-200 bg-white/95 p-2 shadow-sm backdrop-blur-md dark:border-slate-800 dark:bg-slate-900/95">
          <button onClick={() => editor.chain().focus().undo().run()} className={btn(false)} title="Undo">
            <Undo2 className="h-4 w-4" />
          </button>
          <button onClick={() => editor.chain().focus().redo().run()} className={btn(false)} title="Redo">
            <Redo2 className="h-4 w-4" />
          </button>

          <div className="mx-1 h-5 w-px bg-slate-200 dark:bg-slate-700" />

          {/* Heading / Style Selector */}
          <select
            value={
              editor.isActive('heading', { level: 1 })
                ? 'h1'
                : editor.isActive('heading', { level: 2 })
                  ? 'h2'
                  : editor.isActive('heading', { level: 3 })
                    ? 'h3'
                    : 'p'
            }
            onChange={(e) => {
              const v = e.target.value
              if (v === 'p') editor.chain().focus().setParagraph().run()
              else editor.chain().focus().toggleHeading({ level: Number(v[1]) as 1 | 2 | 3 }).run()
            }}
            className="h-8 rounded-lg border border-slate-200 bg-slate-50 px-2 text-xs font-semibold dark:border-slate-700 dark:bg-slate-800"
          >
            <option value="p">Normal Text</option>
            <option value="h1">Heading 1</option>
            <option value="h2">Heading 2</option>
            <option value="h3">Heading 3</option>
          </select>

          {/* Font Family */}
          <select
            onChange={(e) => {
              if (e.target.value === '') editor.chain().focus().unsetFontFamily().run()
              else editor.chain().focus().setFontFamily(e.target.value).run()
            }}
            className="h-8 rounded-lg border border-slate-200 bg-slate-50 px-2 text-xs font-medium dark:border-slate-700 dark:bg-slate-800"
          >
            <option value="">Default Font</option>
            <option value="Inter, sans-serif">Inter</option>
            <option value="Georgia, serif">Georgia Serif</option>
            <option value="'Times New Roman', serif">Times New Roman</option>
            <option value="'JetBrains Mono', monospace">Monospace</option>
          </select>

          <div className="mx-1 h-5 w-px bg-slate-200 dark:bg-slate-700" />

          <button onClick={() => editor.chain().focus().toggleBold().run()} className={btn(editor.isActive('bold'))} title="Bold">
            <Bold className="h-4 w-4" />
          </button>
          <button onClick={() => editor.chain().focus().toggleItalic().run()} className={btn(editor.isActive('italic'))} title="Italic">
            <Italic className="h-4 w-4" />
          </button>
          <button onClick={() => editor.chain().focus().toggleUnderline().run()} className={btn(editor.isActive('underline'))} title="Underline">
            <UnderlineIcon className="h-4 w-4" />
          </button>
          <button onClick={() => editor.chain().focus().toggleStrike().run()} className={btn(editor.isActive('strike'))} title="Strikethrough">
            <Strikethrough className="h-4 w-4" />
          </button>

          <SmoothColorPicker
            value="#0f172a"
            title="Text Color"
            onChange={(hex) => editor.chain().focus().setColor(hex).run()}
            className="h-7 w-7 cursor-pointer rounded border border-slate-200 bg-transparent p-0.5 dark:border-slate-700"
          />
          <button
            onClick={() => editor.chain().focus().toggleHighlight({ color: '#fef08a' }).run()}
            className={btn(editor.isActive('highlight'))}
            title="Highlight"
          >
            <Highlighter className="h-4 w-4" />
          </button>

          <div className="mx-1 h-5 w-px bg-slate-200 dark:bg-slate-700" />

          <button onClick={() => editor.chain().focus().setTextAlign('left').run()} className={btn(editor.isActive({ textAlign: 'left' }))} title="Align Left">
            <AlignLeft className="h-4 w-4" />
          </button>
          <button onClick={() => editor.chain().focus().setTextAlign('center').run()} className={btn(editor.isActive({ textAlign: 'center' }))} title="Align Center">
            <AlignCenter className="h-4 w-4" />
          </button>
          <button onClick={() => editor.chain().focus().setTextAlign('right').run()} className={btn(editor.isActive({ textAlign: 'right' }))} title="Align Right">
            <AlignRight className="h-4 w-4" />
          </button>
          <button onClick={() => editor.chain().focus().setTextAlign('justify').run()} className={btn(editor.isActive({ textAlign: 'justify' }))} title="Justify">
            <AlignJustify className="h-4 w-4" />
          </button>

          <div className="mx-1 h-5 w-px bg-slate-200 dark:bg-slate-700" />

          <button onClick={() => editor.chain().focus().toggleBulletList().run()} className={btn(editor.isActive('bulletList'))} title="Bullet List">
            <List className="h-4 w-4" />
          </button>
          <button onClick={() => editor.chain().focus().toggleOrderedList().run()} className={btn(editor.isActive('orderedList'))} title="Numbered List">
            <ListOrdered className="h-4 w-4" />
          </button>
          <button onClick={() => editor.chain().focus().toggleTaskList().run()} className={btn(editor.isActive('taskList'))} title="Checklist">
            <CheckSquare className="h-4 w-4" />
          </button>
          <button onClick={() => editor.chain().focus().toggleBlockquote().run()} className={btn(editor.isActive('blockquote'))} title="Quote">
            <Quote className="h-4 w-4" />
          </button>
          <button onClick={() => editor.chain().focus().toggleCodeBlock().run()} className={btn(editor.isActive('codeBlock'))} title="Code Block">
            <Code className="h-4 w-4" />
          </button>
          <button onClick={() => editor.chain().focus().setHorizontalRule().run()} className={btn(false)} title="Horizontal Divider">
            <Minus className="h-4 w-4" />
          </button>

          <div className="mx-1 h-5 w-px bg-slate-200 dark:bg-slate-700" />

          <button onClick={handleSetLink} className={btn(editor.isActive('link'))} title="Insert Link">
            <LinkIcon className="h-4 w-4" />
          </button>
          <button onClick={() => imgInputRef.current?.click()} className={btn(false)} title="Insert Image">
            <ImagePlus className="h-4 w-4" />
          </button>
          <input
            ref={imgInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => {
              if (e.target.files?.[0]) void handleInsertImage(e.target.files[0])
              e.target.value = ''
            }}
          />
          <button
            onClick={() => editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()}
            className={btn(editor.isActive('table'))}
            title="Insert 3×3 Table"
          >
            <TableIcon className="h-4 w-4" />
          </button>

          {editor.isActive('table') && (
            <div className="ml-1 flex items-center gap-1 rounded-lg bg-blue-50 px-2 py-0.5 text-[11px] font-semibold text-blue-700 dark:bg-blue-950/60 dark:text-blue-300">
              <button onClick={() => editor.chain().focus().addRowAfter().run()} className="hover:underline">+Row</button>
              <span>•</span>
              <button onClick={() => editor.chain().focus().addColumnAfter().run()} className="hover:underline">+Col</button>
              <span>•</span>
              <button onClick={() => editor.chain().focus().deleteTable().run()} className="text-rose-600 hover:underline">Del Table</button>
            </div>
          )}

          <div className="ml-auto flex items-center gap-1 text-xs">
            <select
              value={zoom}
              onChange={(e) => setZoom(Number(e.target.value))}
              className="h-8 rounded-lg border border-slate-200 bg-slate-50 px-2 text-xs font-semibold dark:border-slate-700 dark:bg-slate-800"
            >
              <option value={80}>80%</option>
              <option value={100}>100%</option>
              <option value={115}>115%</option>
              <option value={130}>130%</option>
            </select>
          </div>
        </div>
      )}

      {/* A4 Paper Canvas */}
      <div className="flex justify-center overflow-x-auto rounded-3xl border border-slate-200/80 bg-slate-200/60 p-4 dark:border-slate-800 dark:bg-slate-950/70 sm:p-10">
        <div
          dir="auto"
          style={{ transform: `scale(${zoom / 100})`, transformOrigin: 'top center' }}
          className="w-full max-w-[816px] rounded-lg border border-slate-200 bg-white px-8 py-12 shadow-xl sm:px-16 sm:py-16"
        >
          <EditorContent editor={editor} />
        </div>
      </div>
      <PdfPreviewModal
        pdfBytes={previewPdfBytes}
        fileName={`${docTitle || 'document'}.pdf`}
        onClose={() => setPreviewPdfBytes(null)}
      />
    </div>
  )
}
