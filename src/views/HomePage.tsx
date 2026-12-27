'use client'

import React, { useState } from 'react'
import { motion } from 'framer-motion'
import {
  Archive,
  ArrowRight,
  AudioLines,
  BookOpen,
  Code2,
  Combine,
  FileCode2,
  FileDiff,
  FileEdit,
  FileImage,
  FileSpreadsheet,
  FileText,
  Home,
  Images,
  Layers,
  Lock,
  QrCode,
  RefreshCw,
  ScanText,
  Scissors,
  ShieldCheck,
  Sliders,
  Type,
  UserSquare2,
  Zap,
} from 'lucide-react'
import { DropZone } from '../components/DropZone'
import {
  TOOL_CATALOG,
  type HandoffPayload,
  type StudioToolId,
  type ToolCategory,
} from '../types/studio'

interface HomePageProps {
  onNavigate: (tool: StudioToolId, handoff?: HandoffPayload) => void
  onOpenSearch?: () => void
}

const TOOL_ICON: Record<StudioToolId, React.ComponentType<{ className?: string }>> = {
  home: Home,
  'pdf-edit': FileEdit,
  'pdf-merge': Combine,
  'pdf-organize': Scissors,
  'pdf-from-images': FileImage,
  'pdf-to-images': Images,
  'pdf-tools': Sliders,
  'word-studio': FileText,
  'markdown-studio': FileCode2,
  'photo-studio': UserSquare2,
  'photo-convert': Images,
  'converter-hub': RefreshCw,
  'ocr-studio': ScanText,
  'qr-studio': QrCode,
  'diff-studio': FileDiff,
  'archive-studio': Archive,
  'ebook-studio': BookOpen,
  'font-studio': Type,
  'office-studio': FileSpreadsheet,
  'audio-studio': AudioLines,
}

const CATEGORY_STYLE: Record<
  ToolCategory,
  { iconBg: string; badge: string; label: string; hoverBorder: string }
> = {
  pdf: {
    iconBg: 'bg-rose-500/10 text-rose-600 dark:bg-rose-500/15 dark:text-rose-400',
    badge: 'bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300',
    label: 'PDF Suite',
    hoverBorder: 'hover:border-rose-300 dark:hover:border-rose-700/70',
  },
  word: {
    iconBg: 'bg-blue-500/10 text-blue-600 dark:bg-blue-500/15 dark:text-blue-400',
    badge: 'bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300',
    label: 'Word Studio',
    hoverBorder: 'hover:border-blue-300 dark:hover:border-blue-700/70',
  },
  markdown: {
    iconBg: 'bg-violet-500/10 text-violet-600 dark:bg-violet-500/15 dark:text-violet-400',
    badge: 'bg-violet-50 text-violet-700 dark:bg-violet-950/60 dark:text-violet-300',
    label: 'Markdown',
    hoverBorder: 'hover:border-violet-300 dark:hover:border-violet-700/70',
  },
  photo: {
    iconBg: 'bg-emerald-500/10 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-400',
    badge: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300',
    label: 'Photo & Passport',
    hoverBorder: 'hover:border-emerald-300 dark:hover:border-emerald-700/70',
  },
  audio: {
    iconBg: 'bg-sky-500/10 text-sky-600 dark:bg-sky-500/15 dark:text-sky-400',
    badge: 'bg-sky-50 text-sky-700 dark:bg-sky-950/60 dark:text-sky-300',
    label: 'Audio Studio',
    hoverBorder: 'hover:border-sky-300 dark:hover:border-sky-700/70',
  },
  convert: {
    iconBg: 'bg-amber-500/10 text-amber-600 dark:bg-amber-500/15 dark:text-amber-400',
    badge: 'bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300',
    label: 'Converters',
    hoverBorder: 'hover:border-amber-300 dark:hover:border-amber-700/70',
  },
  utilities: {
    iconBg: 'bg-indigo-500/10 text-indigo-600 dark:bg-indigo-500/15 dark:text-indigo-400',
    badge: 'bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300',
    label: 'Extras',
    hoverBorder: 'hover:border-indigo-300 dark:hover:border-indigo-700/70',
  },
}

const FILTER_TABS: { id: 'all' | ToolCategory; label: string }[] = [
  { id: 'all', label: 'All Tools' },
  { id: 'pdf', label: 'PDF Suite' },
  { id: 'word', label: 'Word Studio' },
  { id: 'markdown', label: 'Markdown' },
  { id: 'photo', label: 'Photo & Passport' },
  { id: 'audio', label: 'Audio Studio' },
  { id: 'convert', label: 'Converters' },
  { id: 'utilities', label: 'Archives, Ebook, Font & Extras' },
]

export const HomePage: React.FC<HomePageProps> = ({ onNavigate, onOpenSearch }) => {
  const [filter, setFilter] = useState<'all' | ToolCategory>('all')
  const [detectedFiles, setDetectedFiles] = useState<File[] | null>(null)

  const handleUniversalDrop = (files: File[]) => {
    setDetectedFiles(files)
  }

  const getSuggestedActions = (files: File[]) => {
    const first = files[0]
    const name = first.name.toLowerCase()
    const isPdf = name.endsWith('.pdf') || first.type === 'application/pdf'
    const isDocx = /\.(docx|odt|rtf)$/i.test(name)
    const isMd = name.endsWith('.md') || name.endsWith('.markdown') || name.endsWith('.txt')
    const isOffice = /\.(xlsx|csv|tsv|pptx)$/i.test(name)
    const isArchive = /\.(zip|tar|gz|tgz)$/i.test(name)
    const isEpub = /\.(epub|fb2|mobi|azw3)$/i.test(name)
    const isFont = /\.(ttf|otf|woff)$/i.test(name)
    const isAudioOrVideo =
      first.type.startsWith('audio/') ||
      first.type.startsWith('video/') ||
      /\.(mp3|wav|ogg|flac|m4a|aac|opus|mp4|mov|mkv)$/i.test(name)

    if (isAudioOrVideo) {
      return [{ label: 'Open in Audio Studio (Edit, Trim & Convert)', tool: 'audio-studio' as StudioToolId, payload: { file: first } }]
    }
    const isImg =
      first.type.startsWith('image/') ||
      /\.(heic|heif|tiff?|svg|bmp|avif|gif|png|jpe?g|webp)$/i.test(name)

    if (isOffice) {
      return [{ label: 'Open in Excel, CSV & PowerPoint Studio', tool: 'office-studio' as StudioToolId, payload: { file: first } }]
    }
    if (isArchive) {
      return [{ label: 'Browse, Extract & Convert Archive', tool: 'archive-studio' as StudioToolId, payload: { file: first } }]
    }
    if (isEpub) {
      return [{ label: 'Open in Ebook Reader & Converter', tool: 'ebook-studio' as StudioToolId, payload: { file: first } }]
    }
    if (isFont) {
      return [{ label: 'Preview & Convert Font', tool: 'font-studio' as StudioToolId, payload: { file: first } }]
    }

    if (isPdf) {
      if (files.length > 1) {
        return [
          { label: `Merge ${files.length} PDFs`, tool: 'pdf-merge' as StudioToolId, payload: { files } },
          { label: 'Edit First PDF', tool: 'pdf-edit' as StudioToolId, payload: { file: first } },
        ]
      }
      return [
        { label: 'Edit & Annotate PDF', tool: 'pdf-edit' as StudioToolId, payload: { file: first } },
        { label: 'Split / Rotate / Organize', tool: 'pdf-organize' as StudioToolId, payload: { file: first } },
        { label: 'Convert PDF to Word / MD', tool: 'converter-hub' as StudioToolId, payload: { file: first } },
        { label: 'Export PDF to Images', tool: 'pdf-to-images' as StudioToolId, payload: { file: first } },
        { label: 'Extract Tables to Excel / CSV', tool: 'office-studio' as StudioToolId, payload: { file: first } },
        { label: 'Run OCR on Scanned PDF', tool: 'ocr-studio' as StudioToolId, payload: { file: first } },
      ]
    }
    if (isDocx) {
      return [
        { label: 'Open & Edit in Word Studio', tool: 'word-studio' as StudioToolId, payload: { file: first } },
        { label: 'Convert Word to PDF / MD', tool: 'converter-hub' as StudioToolId, payload: { file: first } },
        { label: 'Convert & View as Markdown', tool: 'markdown-studio' as StudioToolId, payload: { file: first } },
      ]
    }
    if (isMd) {
      return [
        { label: 'Open in Markdown Studio', tool: 'markdown-studio' as StudioToolId, payload: { file: first } },
        { label: 'Edit in Word Studio', tool: 'word-studio' as StudioToolId, payload: { file: first } },
        { label: 'Convert Markdown to PDF / Word', tool: 'converter-hub' as StudioToolId, payload: { file: first } },
      ]
    }
    if (isImg) {
      return [
        {
          label: 'Edit Photo / Passport Background',
          tool: 'photo-studio' as StudioToolId,
          payload: { file: first, photoMode: 'passport' as const },
        },
        {
          label: files.length > 1 ? `Turn ${files.length} Images into PDF` : 'Convert Image to PDF',
          tool: 'pdf-from-images' as StudioToolId,
          payload: { files },
        },
        {
          label: 'Batch Convert / Resize Format',
          tool: 'photo-convert' as StudioToolId,
          payload: { files },
        },
        {
          label: 'Extract Text with OCR',
          tool: 'ocr-studio' as StudioToolId,
          payload: { file: first },
        },
      ]
    }
    return [
      { label: 'Open Universal Converter', tool: 'converter-hub' as StudioToolId, payload: { file: first } },
    ]
  }

  const visibleTools =
    filter === 'all' ? TOOL_CATALOG : TOOL_CATALOG.filter((t) => t.category === filter)

  return (
    <div className="mx-auto max-w-7xl px-4 pb-20 pt-10 sm:px-6">
      {/* Hero Section */}
      <motion.section
        initial={{ opacity: 0, y: 14 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.32, ease: [0.22, 1, 0.36, 1] }}
        className="relative overflow-hidden rounded-3xl border border-slate-200/80 bg-gradient-to-br from-white via-indigo-50/40 to-violet-50/50 p-7 shadow-sm dark:border-slate-800/80 dark:from-slate-900 dark:via-slate-900 dark:to-indigo-950/30 sm:p-10"
      >
        <div className="grid items-center gap-8 lg:grid-cols-12">
          <div className="lg:col-span-7">
            <div className="mb-4 inline-flex items-center gap-2 rounded-full border border-emerald-200/80 bg-white/80 px-3 py-1 text-xs font-semibold text-emerald-700 shadow-xs dark:border-emerald-800/60 dark:bg-slate-900/80 dark:text-emerald-300">
              <ShieldCheck className="h-3.5 w-3.5" />
              Open Source • No Sign-up • Runs Locally in Browser
            </div>

            <h1 className="font-display text-3xl font-extrabold tracking-tight text-slate-900 dark:text-white sm:text-5xl sm:leading-[1.1]">
              Document & photo tools,{' '}
              <span className="bg-gradient-to-r from-indigo-600 via-violet-600 to-fuchsia-600 bg-clip-text text-transparent dark:from-indigo-400 dark:via-violet-400 dark:to-fuchsia-400">
                with full editors built in.
              </span>
            </h1>

            <p className="mt-4 max-w-2xl text-sm leading-relaxed text-slate-600 dark:text-slate-300 sm:text-base">
              Edit, sign, and merge PDFs, open and edit Word files, preview Markdown, and prep
              passport photos with custom backgrounds in one tab. Close the tab and your files are
              gone.
            </p>

            <div className="mt-6 flex flex-wrap items-center gap-2.5">
              <button
                onClick={() => onNavigate('pdf-edit')}
                className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-600 dark:bg-indigo-600 dark:hover:bg-indigo-500"
              >
                <Layers className="h-4 w-4" />
                Open PDF Editor
              </button>
              <button
                onClick={() => onNavigate('word-studio')}
                className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-800 transition hover:border-blue-300 hover:text-blue-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:border-blue-500"
              >
                <FileText className="h-4 w-4 text-blue-500" />
                Word Studio
              </button>
              <button
                onClick={() => onNavigate('photo-studio', { photoMode: 'passport' })}
                className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-800 transition hover:border-emerald-300 hover:text-emerald-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:border-emerald-500"
              >
                <UserSquare2 className="h-4 w-4 text-emerald-500" />
                Passport & Photo Studio
              </button>
            </div>
          </div>

          {/* Universal Smart Dropzone */}
          <div className="lg:col-span-5">
            {!detectedFiles ? (
              <DropZone
                multiple
                onFiles={handleUniversalDrop}
                title="Drop any file to start instantly"
                subtitle="PDF, Word, Markdown, Photos (HEIC/SVG/TIFF/PNG/JPG), Archives (ZIP/TAR), EPUB, or Fonts"
                compact
              >
                <div className="flex flex-wrap justify-center gap-1.5 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  <span className="rounded-md bg-slate-100 px-2 py-0.5 dark:bg-slate-800">.pdf</span>
                  <span className="rounded-md bg-slate-100 px-2 py-0.5 dark:bg-slate-800">.docx / .md</span>
                  <span className="rounded-md bg-slate-100 px-2 py-0.5 dark:bg-slate-800">.heic / .svg / .png</span>
                  <span className="rounded-md bg-slate-100 px-2 py-0.5 dark:bg-slate-800">.zip / .tar.gz</span>
                  <span className="rounded-md bg-slate-100 px-2 py-0.5 dark:bg-slate-800">.epub / .ttf</span>
                </div>
              </DropZone>
            ) : (
              <div className="rounded-2xl border border-indigo-200 bg-white p-5 shadow-md dark:border-indigo-800/70 dark:bg-slate-900">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
                      Detected {detectedFiles.length} file{detectedFiles.length > 1 ? 's' : ''}
                    </p>
                    <p className="mt-0.5 truncate text-sm font-bold text-slate-900 dark:text-white">
                      {detectedFiles[0].name}
                      {detectedFiles.length > 1 ? ` + ${detectedFiles.length - 1} more` : ''}
                    </p>
                  </div>
                  <button
                    onClick={() => setDetectedFiles(null)}
                    className="text-xs font-medium text-slate-500 hover:text-slate-900 dark:hover:text-white"
                  >
                    Clear
                  </button>
                </div>

                <div className="mt-4 flex flex-col gap-2">
                  {getSuggestedActions(detectedFiles).map((action) => (
                    <button
                      key={action.label}
                      onClick={() => onNavigate(action.tool, action.payload)}
                      className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-left text-sm font-semibold text-slate-800 transition hover:border-indigo-400 hover:bg-indigo-50 hover:text-indigo-700 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-100 dark:hover:border-indigo-500 dark:hover:bg-indigo-950/60"
                    >
                      <span>{action.label}</span>
                      <ArrowRight className="h-4 w-4" />
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </motion.section>

      {/* Filter Pills */}
      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.28, delay: 0.1, ease: [0.22, 1, 0.36, 1] }}
        className="mt-10 flex flex-wrap items-center justify-between gap-4"
      >
        <div>
          <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white">
            All Studios & Tools
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Pick a tool or{' '}
            <button
              onClick={onOpenSearch}
              className="inline-flex items-center gap-1 rounded-md bg-slate-200/80 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-700 transition hover:bg-indigo-100 hover:text-indigo-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-indigo-950 dark:hover:text-indigo-300"
            >
              press Ctrl+K
            </button>{' '}
            anytime to jump anywhere, or drop any file anywhere on the page.
          </p>
        </div>

        <div className="inline-flex flex-wrap items-center gap-0.5 rounded-full border border-slate-200/90 bg-slate-100/85 p-1 shadow-inner dark:border-slate-800 dark:bg-slate-900/90">
          {FILTER_TABS.map((tab) => {
            const active = filter === tab.id
            return (
              <button
                key={tab.id}
                onClick={() => setFilter(tab.id)}
                className={`relative whitespace-nowrap rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                  active
                    ? 'text-white dark:text-white'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="home-filter-pill"
                    transition={{ type: 'spring', stiffness: 420, damping: 32, mass: 0.8 }}
                    className="absolute inset-0 rounded-full bg-slate-900 shadow-xs dark:bg-indigo-600"
                  />
                )}
                <span className="relative z-10">{tab.label}</span>
              </button>
            )
          })}
        </div>
      </motion.div>

      {/* Tool Grid */}
      <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {visibleTools.map((tool, index) => {
          const Icon = TOOL_ICON[tool.id]
          const style = CATEGORY_STYLE[tool.category]
          return (
            <motion.button
              key={tool.id}
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{
                duration: 0.26,
                delay: 0.16 + Math.min(index, 11) * 0.028,
                ease: [0.22, 1, 0.36, 1],
              }}
              onClick={() => onNavigate(tool.id)}
              className={`group flex flex-col justify-between rounded-2xl border border-slate-200/80 bg-white p-5 text-left shadow-xs transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md dark:border-slate-800/80 dark:bg-slate-900/90 ${style.hoverBorder}`}
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div className={`flex h-11 w-11 items-center justify-center rounded-xl ${style.iconBg}`}>
                    <Icon className="h-5 w-5" />
                  </div>
                  <div className="flex items-center gap-1.5">
                    {tool.badge && (
                      <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-bold text-indigo-700 dark:bg-indigo-950/70 dark:text-indigo-300">
                        {tool.badge}
                      </span>
                    )}
                    <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${style.badge}`}>
                      {style.label}
                    </span>
                  </div>
                </div>

                <h3 className="mt-4 font-display text-base font-bold text-slate-900 group-hover:text-indigo-600 dark:text-white dark:group-hover:text-indigo-400">
                  {tool.title}
                </h3>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                  {tool.description}
                </p>
              </div>

              <div className="mt-4 flex items-center gap-1 text-xs font-semibold text-indigo-600 opacity-80 transition group-hover:translate-x-0.5 group-hover:opacity-100 dark:text-indigo-400">
                Open tool <ArrowRight className="h-3.5 w-3.5" />
              </div>
            </motion.button>
          )
        })}
      </div>

      {/* Privacy & Architecture Strip */}
      <motion.section
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.3, delay: 0.42, ease: [0.22, 1, 0.36, 1] }}
        className="mt-14 grid gap-4 rounded-3xl border border-slate-200/80 bg-white p-6 dark:border-slate-800 dark:bg-slate-900/70 md:grid-cols-3"
      >
        <div className="flex items-start gap-3.5">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
            <Lock className="h-5 w-5" />
          </div>
          <div>
            <h4 className="text-sm font-bold text-slate-900 dark:text-white">Zero Server Storage</h4>
            <p className="mt-1 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
              Every PDF, Word doc, Markdown note, and photo is processed in browser RAM. Close the
              tab and everything disappears.
            </p>
          </div>
        </div>
        <div className="flex items-start gap-3.5">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-500/10 text-indigo-600 dark:text-indigo-400">
            <Zap className="h-5 w-5" />
          </div>
          <div>
            <h4 className="text-sm font-bold text-slate-900 dark:text-white">Edit + Convert Together</h4>
            <p className="mt-1 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
              Don't just convert blindly. Open any converted file straight into the Word, Markdown,
              PDF, or Photo editor in one click.
            </p>
          </div>
        </div>
        <div className="flex items-start gap-3.5">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-rose-500/10 text-rose-600 dark:text-rose-400">
            <Code2 className="h-5 w-5" />
          </div>
          <div>
            <h4 className="text-sm font-bold text-slate-900 dark:text-white">Free & Open Source</h4>
            <p className="mt-1 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
              No login walls, no daily task caps, no watermarks, and no paywalls. Self-host it
              anywhere or run it locally.
            </p>
          </div>
        </div>
      </motion.section>
    </div>
  )
}
