'use client'

import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { motion } from 'framer-motion'
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  BookPlus,
  Download,
  FileCode2,
  FileText,
  Loader2,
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
  sanitizeHtml,
} from '../utils/docEngine'
import {
  buildEpubBlob,
  parseAnyEbookFile,
  splitHtmlIntoChapters,
  type ParsedEpub,
} from '../utils/ebookEngine'
import { downloadBlob, downloadText, readFileAsText, stripExtension } from '../utils/formatters'

interface EbookStudioProps {
  handoff?: HandoffPayload | null
  onConsumeHandoff: () => void
  onNavigate: (tool: StudioToolId, payload?: HandoffPayload) => void
  notify: (type: 'success' | 'error' | 'info', title: string, description?: string) => void
}

export const EbookStudio: React.FC<EbookStudioProps> = ({
  handoff,
  onConsumeHandoff,
  onNavigate,
  notify,
}) => {
  const [mode, setMode] = useState<'read' | 'create'>('read')
  const [busy, setBusy] = useState(false)

  // Reader state
  const [epub, setEpub] = useState<ParsedEpub | null>(null)
  const [chapterIdx, setChapterIdx] = useState(0)
  const [readerTheme, setReaderTheme] = useState<'light' | 'sepia' | 'dark'>('light')
  const [fontSize, setFontSize] = useState(16)

  // Creator state
  const [bookTitle, setBookTitle] = useState('My Ebook')
  const [bookAuthor, setBookAuthor] = useState('Author Name')
  const [bookLang, setBookLang] = useState('en')
  const [sourceMarkdown, setSourceMarkdown] = useState(
    '# Chapter 1: Getting Started\n\nWrite or drop a Markdown, Word (.docx), HTML, or text file to compile a clean EPUB 3.0 ebook.\n\n# Chapter 2: Next Steps\n\nEvery top-level heading automatically creates a new chapter and table of contents entry.',
  )

  const openEpub = useCallback(
    async (file: File) => {
      setBusy(true)
      try {
        const parsed = await parseAnyEbookFile(file)
        setEpub(parsed)
        setChapterIdx(0)
        setMode('read')
        notify('success', `Opened "${parsed.title}"`, `${parsed.chapters.length} chapter(s) loaded.`)
      } catch (e) {
        notify('error', 'Failed to read ebook', String(e))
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
      if (/\.(epub|fb2|mobi|azw3)$/i.test(f.name)) {
        void openEpub(f)
      }
      onConsumeHandoff()
    })
  }, [handoff, openEpub, onConsumeHandoff])

  const combinedHtml = useMemo(() => {
    if (!epub) return ''
    return epub.chapters.map((c) => c.html).join('\n<hr/>\n')
  }, [epub])

  const exportEpubAs = async (target: 'pdf' | 'docx' | 'md' | 'html' | 'txt') => {
    if (!epub) return
    setBusy(true)
    const base = epub.title.replace(/[\\/:*?"<>|]+/g, '_').trim() || 'ebook'
    try {
      if (target === 'pdf') {
        const bytes = await htmlToVectorPdfBytes(combinedHtml)
        downloadBlob(new Blob([bytes.slice()], { type: 'application/pdf' }), `${base}.pdf`)
      } else if (target === 'docx') {
        const blob = await htmlToDocxBlob(combinedHtml)
        downloadBlob(blob, `${base}.docx`)
      } else if (target === 'md') {
        downloadText(htmlToMarkdown(combinedHtml), `${base}.md`, 'text/markdown;charset=utf-8')
      } else if (target === 'html') {
        const full = `<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(epub.title)}</title></head><body>${sanitizeHtml(combinedHtml)}</body></html>`
        downloadText(full, `${base}.html`, 'text/html;charset=utf-8')
      } else {
        const tmp = new DOMParser().parseFromString(combinedHtml, 'text/html')
        downloadText(tmp.body.textContent || '', `${base}.txt`)
      }
      notify('success', `Exported EPUB as .${target.toUpperCase()}`)
    } catch (e) {
      notify('error', 'Export failed', String(e))
    } finally {
      setBusy(false)
    }
  }

  const importSourceForEpub = async (file: File) => {
    setBusy(true)
    try {
      const lower = file.name.toLowerCase()
      let md = ''
      if (lower.endsWith('.docx')) {
        md = htmlToMarkdown(await docxToHtml(file))
      } else if (lower.endsWith('.html') || lower.endsWith('.htm')) {
        md = htmlToMarkdown(sanitizeHtml(await readFileAsText(file)))
      } else {
        md = await readFileAsText(file)
      }
      setSourceMarkdown(md)
      setBookTitle(stripExtension(file.name))
      notify('success', `Loaded ${file.name}`, 'Ready to compile into EPUB.')
    } catch (e) {
      notify('error', 'Failed to import source file', String(e))
    } finally {
      setBusy(false)
    }
  }

  const compileAndDownloadEpub = async () => {
    setBusy(true)
    try {
      const html = markdownToHtml(sourceMarkdown)
      const chapters = splitHtmlIntoChapters(html, bookTitle)
      const blob = await buildEpubBlob({
        title: bookTitle,
        author: bookAuthor,
        language: bookLang,
        chapters,
      })
      downloadBlob(blob, `${bookTitle.replace(/[\\/:*?"<>|]+/g, '_') || 'ebook'}.epub`)
      notify('success', 'EPUB 3.0 ebook created!', `${chapters.length} chapter(s) packaged.`)
    } catch (e) {
      notify('error', 'EPUB build failed', String(e))
    } finally {
      setBusy(false)
    }
  }

  const activeChapter = epub?.chapters[chapterIdx]

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-full bg-slate-100 p-1 text-xs font-semibold dark:bg-slate-800">
          {(
            [
              { id: 'read', label: 'EPUB Reader & Converter', icon: BookOpen },
              { id: 'create', label: 'Create EPUB Ebook', icon: BookPlus },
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
                    layoutId="ebook-mode-pill"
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
            <Loader2 className="h-3.5 w-3.5 animate-spin" /> Processing ebook...
          </span>
        )}
      </div>

      {/* READ & CONVERT EPUB */}
      {mode === 'read' && (
        <div className="space-y-5">
          {!epub ? (
            <DropZone
              accept=".epub,.fb2,.mobi,.azw3,application/epub+zip"
              accent="indigo"
              onFiles={(files) => void openEpub(files[0])}
              title="Drop an EPUB, FB2, or DRM-free MOBI / AZW3 ebook to read or convert"
              subtitle="Read with Light, Sepia, or Dark themes, or convert to PDF, Word (.docx), Markdown, HTML, or TXT."
            />
          ) : (
            <>
              {/* Top book bar & exports */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
                <div className="flex items-center gap-3">
                  {epub.coverDataUrl && (
                    <img
                      src={epub.coverDataUrl}
                      alt={epub.title}
                      className="h-12 w-9 rounded object-cover shadow-xs"
                    />
                  )}
                  <div>
                    <h2 className="font-display text-base font-bold">{epub.title}</h2>
                    <p className="text-xs text-slate-500">
                      {epub.author} • {epub.chapters.length} chapter(s)
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                  <button
                    onClick={() => setEpub(null)}
                    className="rounded-xl border border-slate-200 px-3 py-1.5 font-semibold hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
                  >
                    Open Another
                  </button>
                  <button
                    onClick={() =>
                      onNavigate('word-studio', { html: combinedHtml, fileName: `${epub.title}.docx` })
                    }
                    className="flex items-center gap-1 rounded-xl bg-blue-50 px-3 py-1.5 font-semibold text-blue-700 hover:bg-blue-100 dark:bg-blue-950/60 dark:text-blue-300 dark:hover:bg-blue-900/60"
                  >
                    <FileText className="h-3.5 w-3.5" /> Word Studio
                  </button>
                  <button
                    onClick={() =>
                      onNavigate('markdown-studio', {
                        markdown: htmlToMarkdown(combinedHtml),
                        fileName: `${epub.title}.md`,
                      })
                    }
                    className="flex items-center gap-1 rounded-xl bg-violet-50 px-3 py-1.5 font-semibold text-violet-700 hover:bg-violet-100 dark:bg-violet-950/60 dark:text-violet-300 dark:hover:bg-violet-900/60"
                  >
                    <FileCode2 className="h-3.5 w-3.5" /> Markdown
                  </button>
                  {(['pdf', 'docx', 'md', 'txt'] as const).map((fmt) => (
                    <button
                      key={fmt}
                      onClick={() => void exportEpubAs(fmt)}
                      className="flex items-center gap-1 rounded-xl bg-slate-900 px-3 py-1.5 font-semibold text-white hover:bg-indigo-600 dark:bg-indigo-600 dark:hover:bg-indigo-500"
                    >
                      <Download className="h-3 w-3" /> .{fmt.toUpperCase()}
                    </button>
                  ))}
                </div>
              </div>

              {/* Reader Layout */}
              <div className="grid gap-5 lg:grid-cols-12">
                {/* Chapter Sidebar */}
                <aside className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 lg:col-span-3">
                  <h3 className="mb-3 text-xs font-bold uppercase tracking-wider text-slate-400">
                    Chapters
                  </h3>
                  <div className="max-h-[540px] space-y-1 overflow-y-auto pr-1">
                    {epub.chapters.map((ch, idx) => (
                      <button
                        key={ch.id}
                        onClick={() => setChapterIdx(idx)}
                        className={`w-full truncate rounded-xl px-3 py-2 text-left text-xs font-semibold transition ${
                          idx === chapterIdx
                            ? 'bg-indigo-600 text-white'
                            : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
                        }`}
                      >
                        {idx + 1}. {ch.title}
                      </button>
                    ))}
                  </div>
                </aside>

                {/* Reader Stage */}
                <div className="space-y-3 lg:col-span-9">
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-white px-4 py-2.5 text-xs dark:border-slate-800 dark:bg-slate-900">
                    <div className="flex items-center gap-2">
                      {(['light', 'sepia', 'dark'] as const).map((th) => (
                        <button
                          key={th}
                          onClick={() => setReaderTheme(th)}
                          className={`rounded-full px-3 py-1 font-semibold capitalize ${
                            readerTheme === th
                              ? 'bg-indigo-600 text-white'
                              : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                          }`}
                        >
                          {th}
                        </button>
                      ))}
                      <div className="ml-2 flex items-center gap-1.5">
                        <span className="font-semibold text-slate-500">Text:</span>
                        <input
                          type="range"
                          min={13}
                          max={24}
                          value={fontSize}
                          onChange={(e) => setFontSize(Number(e.target.value))}
                          className="w-24"
                        />
                        <span className="font-mono">{fontSize}px</span>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        disabled={chapterIdx <= 0}
                        onClick={() => setChapterIdx((i) => Math.max(0, i - 1))}
                        className="rounded-lg border border-slate-200 p-1.5 hover:bg-slate-100 disabled:opacity-35 dark:border-slate-700 dark:hover:bg-slate-800"
                      >
                        <ArrowLeft className="h-3.5 w-3.5" />
                      </button>
                      <span className="font-mono font-semibold">
                        {chapterIdx + 1} / {epub.chapters.length}
                      </span>
                      <button
                        disabled={chapterIdx >= epub.chapters.length - 1}
                        onClick={() => setChapterIdx((i) => Math.min(epub.chapters.length - 1, i + 1))}
                        className="rounded-lg border border-slate-200 p-1.5 hover:bg-slate-100 disabled:opacity-35 dark:border-slate-700 dark:hover:bg-slate-800"
                      >
                        <ArrowRight className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  <article
                    style={{ fontSize: `${fontSize}px`, fontFamily: 'Georgia, Cambria, serif' }}
                    className={`min-h-[520px] rounded-2xl border p-8 shadow-xs sm:p-12 vellum-prose ${
                      readerTheme === 'sepia'
                        ? 'border-amber-200 bg-[#fbf4e4] text-[#3b2f21]'
                        : readerTheme === 'dark'
                          ? 'border-slate-800 bg-slate-950 vellum-prose-dark'
                          : 'border-slate-200 bg-white'
                    }`}
                    dangerouslySetInnerHTML={{ __html: activeChapter?.html || '' }}
                  />
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {/* CREATE EPUB */}
      {mode === 'create' && (
        <div className="space-y-4">
          <DropZone
            accept=".md,.markdown,.docx,.html,.txt"
            compact
            accent="indigo"
            onFiles={(files) => void importSourceForEpub(files[0])}
            title="Drop a Markdown, Word (.docx), HTML, or Text file to turn into an EPUB"
            subtitle="Or write/paste directly in the editor below. # Headings automatically split chapters."
          />

          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
            <div className="mb-4 grid gap-3 text-xs sm:grid-cols-4">
              <label className="sm:col-span-2">
                <span className="mb-1 block font-semibold">Book Title</span>
                <input
                  value={bookTitle}
                  onChange={(e) => setBookTitle(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 dark:border-slate-700 dark:bg-slate-800"
                />
              </label>
              <label>
                <span className="mb-1 block font-semibold">Author</span>
                <input
                  value={bookAuthor}
                  onChange={(e) => setBookAuthor(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 dark:border-slate-700 dark:bg-slate-800"
                />
              </label>
              <label>
                <span className="mb-1 block font-semibold">Language Code</span>
                <input
                  value={bookLang}
                  onChange={(e) => setBookLang(e.target.value)}
                  placeholder="en"
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-mono dark:border-slate-700 dark:bg-slate-800"
                />
              </label>
            </div>

            <textarea
              value={sourceMarkdown}
              onChange={(e) => setSourceMarkdown(e.target.value)}
              rows={12}
              className="w-full rounded-xl border border-slate-200 bg-slate-50/70 p-4 font-mono text-xs leading-relaxed dark:border-slate-700 dark:bg-slate-950/50"
            />

            <div className="mt-4 flex justify-end">
              <button
                onClick={() => void compileAndDownloadEpub()}
                className="flex items-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 text-xs font-semibold text-white hover:bg-indigo-500"
              >
                <Download className="h-4 w-4" />
                Compile & Download .EPUB
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
