'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import dynamic from 'next/dynamic'
import { UploadCloud } from 'lucide-react'
import { CommandPalette } from './CommandPalette'
import { Navbar } from './Navbar'
import { ScrollToTop } from './ScrollToTop'
import { ShortcutsModal } from './ShortcutsModal'
import { StudioErrorBoundary } from './StudioErrorBoundary'
import { ToastContainer } from './ToastContainer'
import { HomePage } from '../views/HomePage'
import type { HandoffPayload, StudioToolId, ToastMessage } from '../types/studio'
import { uid } from '../utils/formatters'

const StudioLoadingFallback = () => (
  <div className="mx-auto flex max-w-7xl items-center justify-center px-4 py-24">
    <div className="h-7 w-7 animate-spin rounded-full border-2 border-indigo-600 border-t-transparent" />
  </div>
)

const PdfSuite = dynamic(() => import('../views/PdfSuite').then((m) => m.PdfSuite), {
  ssr: false,
  loading: StudioLoadingFallback,
})
const WordStudio = dynamic(() => import('../views/WordStudio').then((m) => m.WordStudio), {
  ssr: false,
  loading: StudioLoadingFallback,
})
const MarkdownStudio = dynamic(
  () => import('../views/MarkdownStudio').then((m) => m.MarkdownStudio),
  { ssr: false, loading: StudioLoadingFallback },
)
const PhotoStudio = dynamic(() => import('../views/PhotoStudio').then((m) => m.PhotoStudio), {
  ssr: false,
  loading: StudioLoadingFallback,
})
const ConverterHub = dynamic(() => import('../views/ConverterHub').then((m) => m.ConverterHub), {
  ssr: false,
  loading: StudioLoadingFallback,
})
const UtilitiesStudio = dynamic(
  () => import('../views/UtilitiesStudio').then((m) => m.UtilitiesStudio),
  { ssr: false, loading: StudioLoadingFallback },
)
const AudioStudio = dynamic(
  () => import('../views/AudioStudio').then((m) => m.AudioStudio),
  { ssr: false, loading: StudioLoadingFallback },
)

const PDF_TOOLS: StudioToolId[] = [
  'pdf-edit',
  'pdf-merge',
  'pdf-organize',
  'pdf-from-images',
  'pdf-to-images',
  'pdf-tools',
]

const PHOTO_TOOLS: StudioToolId[] = ['photo-studio', 'photo-convert']
const UTILITY_TOOLS: StudioToolId[] = [
  'office-studio',
  'archive-studio',
  'ebook-studio',
  'font-studio',
  'ocr-studio',
  'qr-studio',
  'diff-studio',
]

const ALL_TOOL_IDS = new Set<StudioToolId>([
  'home',
  ...PDF_TOOLS,
  'word-studio',
  'markdown-studio',
  ...PHOTO_TOOLS,
  'audio-studio',
  'converter-hub',
  ...UTILITY_TOOLS,
])

const TOOL_TITLES: Record<StudioToolId, string> = {
  home: 'Vellum | Free Local PDF, Word, Markdown, Office, Audio & Photo Studio',
  'pdf-edit': 'PDF Editor & Redactor | Vellum',
  'pdf-merge': 'Merge PDFs | Vellum',
  'pdf-organize': 'Split & Organize PDF | Vellum',
  'pdf-from-images': 'Images to PDF | Vellum',
  'pdf-to-images': 'PDF to Images & Photos | Vellum',
  'pdf-tools': 'Compress, Watermark & Protect PDF | Vellum',
  'word-studio': 'Word Studio (.docx) | Vellum',
  'markdown-studio': 'Markdown Studio | Vellum',
  'photo-studio': 'Photo & Passport Studio | Vellum',
  'photo-convert': 'Batch Image Converter | Vellum',
  'audio-studio': 'Audio Studio, Trimmer & Converter | Vellum',
  'converter-hub': 'Universal Document Converter | Vellum',
  'office-studio': 'Excel, CSV & PowerPoint Studio | Vellum',
  'archive-studio': 'Archive Extractor & Creator | Vellum',
  'ebook-studio': 'Ebook Reader & Converter | Vellum',
  'font-studio': 'Font Converter & Previewer | Vellum',
  'ocr-studio': 'OCR Text Scanner | Vellum',
  'qr-studio': 'QR & Barcode Studio | Vellum',
  'diff-studio': 'Text Diff & Compare | Vellum',
}

type ViewGroup = 'home' | 'pdf' | 'word' | 'markdown' | 'photo' | 'audio' | 'convert' | 'utilities'

function getViewGroup(tool: StudioToolId): ViewGroup {
  if (PDF_TOOLS.includes(tool)) return 'pdf'
  if (PHOTO_TOOLS.includes(tool)) return 'photo'
  if (UTILITY_TOOLS.includes(tool)) return 'utilities'
  if (tool === 'word-studio') return 'word'
  if (tool === 'markdown-studio') return 'markdown'
  if (tool === 'audio-studio') return 'audio'
  if (tool === 'converter-hub') return 'convert'
  return 'home'
}

function detectToolForFile(file: File, currentTool: StudioToolId): StudioToolId {
  const lower = file.name.toLowerCase()
  const mime = file.type.toLowerCase()
  if (lower.endsWith('.pdf') || mime === 'application/pdf') {
    return PDF_TOOLS.includes(currentTool) ? currentTool : 'pdf-edit'
  }
  if (/\.(docx|odt|rtf)$/i.test(lower)) return 'word-studio'
  if (/\.(md|markdown)$/i.test(lower)) return 'markdown-studio'
  if (/\.(xlsx|csv|tsv|pptx)$/i.test(lower)) return 'office-studio'
  if (/\.(zip|tar|tgz|gz)$/i.test(lower)) return 'archive-studio'
  if (/\.(epub|fb2|mobi|azw3)$/i.test(lower)) return 'ebook-studio'
  if (/\.(ttf|otf|woff)$/i.test(lower)) return 'font-studio'
  if (
    mime.startsWith('audio/') ||
    mime.startsWith('video/') ||
    /\.(mp3|wav|ogg|flac|m4a|aac|opus|mp4|mov|mkv)$/i.test(lower)
  ) {
    return 'audio-studio'
  }
  if (
    mime.startsWith('image/') ||
    /\.(png|jpe?g|webp|heic|heif|tiff?|svg|bmp|avif|gif|ico)$/i.test(lower)
  ) {
    if (currentTool === 'ocr-studio' || currentTool === 'qr-studio' || currentTool === 'pdf-from-images') {
      return currentTool
    }
    return 'photo-studio'
  }
  return 'converter-hub'
}

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

const GITHUB_REPO_URL = 'https://github.com/AliMuhammadAsad/Vellum'

export default function VellumStudio() {
  const [activeTool, setActiveTool] = useState<StudioToolId>('home')
  const [lastPdfTool, setLastPdfTool] = useState<StudioToolId>('pdf-edit')
  const [lastPhotoTool, setLastPhotoTool] = useState<StudioToolId>('photo-studio')
  const [lastUtilTool, setLastUtilTool] = useState<StudioToolId>('office-studio')
  const [visitedGroups, setVisitedGroups] = useState<Set<ViewGroup>>(() => new Set(['home']))
  const [history, setHistory] = useState<StudioToolId[]>([])
  const [handoff, setHandoff] = useState<HandoffPayload | null>(null)
  const [searchOpen, setSearchOpen] = useState(false)
  const [shortcutsOpen, setShortcutsOpen] = useState(false)
  const [darkMode, setDarkMode] = useState(false)
  const [toasts, setToasts] = useState<ToastMessage[]>([])
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null)
  const [dismissedInstallHint, setDismissedInstallHint] = useState(false)
  const [globalDragging, setGlobalDragging] = useState(false)
  const [dirtyMap, setDirtyMap] = useState<Record<string, boolean>>({})

  const dragDepthRef = useRef(0)
  const activeToolRef = useRef<StudioToolId>('home')
  useEffect(() => {
    activeToolRef.current = activeTool
  }, [activeTool])

  const notify = useCallback(
    (type: 'success' | 'error' | 'info', title: string, description?: string) => {
      const id = uid('toast')
      setToasts((prev) => [...prev, { id, type, title, description }])
      setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id))
      }, 4200)
    },
    [],
  )

  const trackGroup = useCallback((tool: StudioToolId) => {
    const grp = getViewGroup(tool)
    setVisitedGroups((prev) => {
      if (prev.has(grp)) return prev
      const next = new Set(prev)
      next.add(grp)
      return next
    })
    if (PDF_TOOLS.includes(tool)) setLastPdfTool(tool)
    if (PHOTO_TOOLS.includes(tool)) setLastPhotoTool(tool)
    if (UTILITY_TOOLS.includes(tool)) setLastUtilTool(tool)
  }, [])

  const syncUrlForTool = useCallback((tool: StudioToolId, replace = false) => {
    if (typeof window === 'undefined') return
    const url = new URL(window.location.href)
    if (tool === 'home') {
      url.searchParams.delete('tool')
    } else {
      url.searchParams.set('tool', tool)
    }
    const nextUrl = url.pathname + (url.search ? url.search : '')
    if (replace) {
      window.history.replaceState({ tool }, '', nextUrl)
    } else {
      window.history.pushState({ tool }, '', nextUrl)
    }
  }, [])

  // Read initial ?tool=... URL param and listen for browser Back/Forward (popstate)
  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const raw = params.get('tool') as StudioToolId | null
    if (raw && ALL_TOOL_IDS.has(raw) && raw !== 'home') {
      queueMicrotask(() => {
        setActiveTool(raw)
        trackGroup(raw)
      })
    }

    const onPopState = () => {
      const p = new URLSearchParams(window.location.search)
      const target = (p.get('tool') as StudioToolId | null) || 'home'
      const validTarget = ALL_TOOL_IDS.has(target) ? target : 'home'
      setActiveTool(validTarget)
      trackGroup(validTarget)
    }
    window.addEventListener('popstate', onPopState)
    return () => window.removeEventListener('popstate', onPopState)
  }, [trackGroup])

  // Update document title per active tool
  useEffect(() => {
    document.title = TOOL_TITLES[activeTool] || TOOL_TITLES.home
  }, [activeTool])

  // Sync dark mode class and browser theme-color meta tag
  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode)
    const color = darkMode ? '#090d16' : '#f8fafc'
    let meta = document.querySelector('meta[name="theme-color"]')
    if (!meta) {
      meta = document.createElement('meta')
      meta.setAttribute('name', 'theme-color')
      document.head.appendChild(meta)
    }
    meta.setAttribute('content', color)
  }, [darkMode])

  // PWA install prompt
  useEffect(() => {
    const onBeforeInstall = (e: Event) => {
      e.preventDefault()
      setInstallPrompt(e as BeforeInstallPromptEvent)
    }
    const onInstalled = () => setInstallPrompt(null)
    window.addEventListener('beforeinstallprompt', onBeforeInstall)
    window.addEventListener('appinstalled', onInstalled)
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall)
      window.removeEventListener('appinstalled', onInstalled)
    }
  }, [])

  const handleInstallPwa = useCallback(async () => {
    if (!installPrompt) return
    await installPrompt.prompt()
    const choice = await installPrompt.userChoice
    if (choice.outcome === 'accepted') {
      setInstallPrompt(null)
    }
  }, [installPrompt])

  const handleNavigate = useCallback(
    (tool: StudioToolId, payload?: HandoffPayload) => {
      if (payload) setHandoff(payload)
      const prevTool = activeToolRef.current
      if (prevTool !== tool) {
        setHistory((prev) => [...prev.slice(-19), prevTool])
        setActiveTool(tool)
        syncUrlForTool(tool)
      }
      trackGroup(tool)
      window.scrollTo({ top: 0, behavior: 'smooth' })
    },
    [trackGroup, syncUrlForTool],
  )

  const handleGoBack = useCallback(() => {
    const target = history.length ? history[history.length - 1] : 'home'
    if (history.length) {
      setHistory((prev) => prev.slice(0, -1))
    }
    setActiveTool(target)
    trackGroup(target)
    syncUrlForTool(target)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }, [history, trackGroup, syncUrlForTool])

  // Global keyboard shortcuts (Ctrl+K, ?)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setSearchOpen((prev) => !prev)
        return
      }
      const target = e.target as HTMLElement | null
      const inInput =
        target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
      const isQuestionMark = e.key === '?' || (e.code === 'Slash' && e.shiftKey)
      if (!inInput && isQuestionMark && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault()
        setShortcutsOpen((prev) => !prev)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  // Global Drag-and-Drop Overlay (drop any file anywhere on the window)
  useEffect(() => {
    const hasFiles = (e: DragEvent) =>
      Array.from(e.dataTransfer?.types || []).includes('Files')

    const resetOverlay = () => {
      dragDepthRef.current = 0
      setGlobalDragging(false)
    }

    const isInsideLocalDropzone = (target: EventTarget | null) =>
      target instanceof Element ? !!target.closest('[data-vellum-dropzone="true"]') : false

    const onDragEnter = (e: DragEvent) => {
      if (!hasFiles(e)) return
      if (isInsideLocalDropzone(e.target)) {
        setGlobalDragging(false)
        return
      }
      dragDepthRef.current += 1
      setGlobalDragging(true)
    }
    const onDragOver = (e: DragEvent) => {
      if (!hasFiles(e)) return
      if (isInsideLocalDropzone(e.target)) {
        setGlobalDragging(false)
        return
      }
      e.preventDefault()
    }
    const onDragLeave = (e: DragEvent) => {
      if (!hasFiles(e)) return
      dragDepthRef.current = Math.max(0, dragDepthRef.current - 1)
      if (dragDepthRef.current === 0) setGlobalDragging(false)
    }
    // Use capture phase so dropping onto a local DropZone (which calls stopPropagation)
    // still ALWAYS clears the global overlay!
    const onDropCapture = (e: DragEvent) => {
      resetOverlay()
      if (isInsideLocalDropzone(e.target)) return
      const file = e.dataTransfer?.files?.[0]
      if (!file) return
      e.preventDefault()
      const dest = detectToolForFile(file, activeToolRef.current)
      handleNavigate(dest, { file })
      notify('info', `Opened ${file.name}`, 'Auto-routed to the matching studio.')
    }
    const onKeyEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') resetOverlay()
    }

    window.addEventListener('dragenter', onDragEnter)
    window.addEventListener('dragover', onDragOver)
    window.addEventListener('dragleave', onDragLeave)
    window.addEventListener('drop', onDropCapture, true)
    window.addEventListener('dragend', resetOverlay, true)
    window.addEventListener('blur', resetOverlay)
    window.addEventListener('keydown', onKeyEsc)
    return () => {
      window.removeEventListener('dragenter', onDragEnter)
      window.removeEventListener('dragover', onDragOver)
      window.removeEventListener('dragleave', onDragLeave)
      window.removeEventListener('drop', onDropCapture, true)
      window.removeEventListener('dragend', resetOverlay, true)
      window.removeEventListener('blur', resetOverlay)
      window.removeEventListener('keydown', onKeyEsc)
    }
  }, [handleNavigate, notify])

  // Global Clipboard Paste (Ctrl+V images or files when not inside an input)
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const target = e.target as HTMLElement | null
      const inInput =
        target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
      if (inInput) return

      const files = Array.from(e.clipboardData?.files || [])
      if (!files.length) return
      const file = files[0]
      e.preventDefault()
      const dest = detectToolForFile(file, activeToolRef.current)
      handleNavigate(dest, { file })
      notify('info', 'Pasted from clipboard', `Opened ${file.name || 'clipboard image'} locally.`)
    }
    window.addEventListener('paste', onPaste)
    return () => window.removeEventListener('paste', onPaste)
  }, [handleNavigate, notify])

  // Unsaved work guard on tab close / refresh
  const hasUnsavedWork = Object.values(dirtyMap).some(Boolean)
  useEffect(() => {
    if (!hasUnsavedWork) return
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault()
      e.returnValue = ''
    }
    window.addEventListener('beforeunload', onBeforeUnload)
    return () => window.removeEventListener('beforeunload', onBeforeUnload)
  }, [hasUnsavedWork])

  const markDirty = useCallback((studioKey: string, dirty: boolean) => {
    setDirtyMap((prev) => (prev[studioKey] === dirty ? prev : { ...prev, [studioKey]: dirty }))
  }, [])

  const consumeHandoff = useCallback(() => setHandoff(null), [])

  const activeGroup = getViewGroup(activeTool)

  return (
    <div className="flex min-h-screen flex-col bg-slate-50 pb-16 text-slate-900 transition-colors duration-200 dark:bg-[#090d16] dark:text-slate-100 md:pb-0">
      <Navbar
        activeTool={activeTool}
        onNavigate={(tool) => handleNavigate(tool)}
        onOpenSearch={() => setSearchOpen(true)}
        onOpenShortcuts={() => setShortcutsOpen(true)}
        darkMode={darkMode}
        onToggleDark={() => setDarkMode((d) => !d)}
        canGoBack={history.length > 0 || activeTool !== 'home'}
        onGoBack={handleGoBack}
        canInstallPwa={!!installPrompt}
        onInstallPwa={() => void handleInstallPwa()}
        githubUrl={GITHUB_REPO_URL}
      />

      {/* First-visit PWA install explainer strip (only shown when browser offers install) */}
      {installPrompt && !dismissedInstallHint && (
        <div className="border-b border-indigo-200/70 bg-indigo-50/80 px-4 py-2 text-center text-xs text-indigo-800 dark:border-indigo-900/50 dark:bg-indigo-950/40 dark:text-indigo-200">
          <span>
            Install Vellum as a standalone desktop or mobile app for offline access and instant launch.
          </span>
          <button
            onClick={() => void handleInstallPwa()}
            className="ml-2 rounded-full bg-indigo-600 px-2.5 py-0.5 font-semibold text-white hover:bg-indigo-500"
          >
            Install Now
          </button>
          <button
            onClick={() => setDismissedInstallHint(true)}
            className="ml-2 text-indigo-500 hover:underline dark:text-indigo-400"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Keep visited studios mounted in RAM during the session so Back never loses open work */}
      <main className="flex-1">
        <div className={activeGroup === 'home' ? 'block' : 'hidden'}>
          <HomePage onNavigate={handleNavigate} onOpenSearch={() => setSearchOpen(true)} />
        </div>

        {visitedGroups.has('pdf') && (
          <div className={activeGroup === 'pdf' ? 'block' : 'hidden'}>
            <StudioErrorBoundary studioName="PDF Suite">
              <PdfSuite
                activeTool={activeGroup === 'pdf' ? activeTool : lastPdfTool}
                onChangeTool={(tool) => handleNavigate(tool)}
                handoff={activeGroup === 'pdf' ? handoff : null}
                onConsumeHandoff={consumeHandoff}
                onDirtyChange={(d) => markDirty('pdf', d)}
                notify={notify}
              />
            </StudioErrorBoundary>
          </div>
        )}

        {visitedGroups.has('word') && (
          <div className={activeGroup === 'word' ? 'block' : 'hidden'}>
            <StudioErrorBoundary studioName="Word Studio">
              <WordStudio
                handoff={activeGroup === 'word' ? handoff : null}
                onConsumeHandoff={consumeHandoff}
                onNavigate={handleNavigate}
                onDirtyChange={(d) => markDirty('word', d)}
                notify={notify}
              />
            </StudioErrorBoundary>
          </div>
        )}

        {visitedGroups.has('markdown') && (
          <div className={activeGroup === 'markdown' ? 'block' : 'hidden'}>
            <StudioErrorBoundary studioName="Markdown Studio">
              <MarkdownStudio
                handoff={activeGroup === 'markdown' ? handoff : null}
                onConsumeHandoff={consumeHandoff}
                onNavigate={handleNavigate}
                onDirtyChange={(d) => markDirty('markdown', d)}
                notify={notify}
              />
            </StudioErrorBoundary>
          </div>
        )}

        {visitedGroups.has('photo') && (
          <div className={activeGroup === 'photo' ? 'block' : 'hidden'}>
            <StudioErrorBoundary studioName="Photo Studio">
              <PhotoStudio
                activeTool={activeGroup === 'photo' ? activeTool : lastPhotoTool}
                onChangeTool={(tool) => handleNavigate(tool)}
                handoff={activeGroup === 'photo' ? handoff : null}
                onConsumeHandoff={consumeHandoff}
                onDirtyChange={(d) => markDirty('photo', d)}
                notify={notify}
              />
            </StudioErrorBoundary>
          </div>
        )}

        {visitedGroups.has('audio') && (
          <div className={activeGroup === 'audio' ? 'block' : 'hidden'}>
            <StudioErrorBoundary studioName="Audio Studio">
              <AudioStudio
                handoff={activeGroup === 'audio' ? handoff : null}
                onConsumeHandoff={consumeHandoff}
                onDirtyChange={(d) => markDirty('audio', d)}
                notify={notify}
              />
            </StudioErrorBoundary>
          </div>
        )}

        {visitedGroups.has('convert') && (
          <div className={activeGroup === 'convert' ? 'block' : 'hidden'}>
            <StudioErrorBoundary studioName="Converter Hub">
              <ConverterHub
                handoff={activeGroup === 'convert' ? handoff : null}
                onConsumeHandoff={consumeHandoff}
                onNavigate={handleNavigate}
                notify={notify}
              />
            </StudioErrorBoundary>
          </div>
        )}

        {visitedGroups.has('utilities') && (
          <div className={activeGroup === 'utilities' ? 'block' : 'hidden'}>
            <StudioErrorBoundary studioName="Utilities Studio">
              <UtilitiesStudio
                activeTool={activeGroup === 'utilities' ? activeTool : lastUtilTool}
                isActive={activeGroup === 'utilities'}
                onChangeTool={(tool) => handleNavigate(tool)}
                handoff={activeGroup === 'utilities' ? handoff : null}
                onConsumeHandoff={consumeHandoff}
                onNavigate={handleNavigate}
                notify={notify}
              />
            </StudioErrorBoundary>
          </div>
        )}
      </main>

      <footer className="border-t border-slate-200/70 bg-white/70 py-5 text-xs text-slate-500 dark:border-slate-800/70 dark:bg-slate-950/60 dark:text-slate-400">
        <div className="mx-auto flex max-w-7xl flex-col items-center justify-between gap-2 px-4 text-center sm:flex-row sm:px-6 sm:text-left">
          <div className="flex flex-wrap items-center justify-center gap-2.5">
            <span className="font-semibold text-slate-700 dark:text-slate-200">
              Vellum Open Studio
            </span>
            <span className="rounded-full border border-slate-200 bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
              MIT License
            </span>
            <a
              href={GITHUB_REPO_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
            >
              GitHub Source
            </a>
            <button
              onClick={() => setShortcutsOpen(true)}
              className="text-slate-500 hover:text-slate-900 hover:underline dark:text-slate-400 dark:hover:text-white"
            >
              Shortcuts (?)
            </button>
          </div>
          <span className="text-[11px]">
            Your files never leave your device. Anonymous page-view &amp; performance metrics via Vercel Analytics &amp; Speed Insights.
          </span>
        </div>
      </footer>

      {/* Global Drag-and-Drop Overlay */}
      {globalDragging && (
        <div className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-indigo-950/55 p-6 backdrop-blur-xs">
          <div className="flex flex-col items-center rounded-3xl border-2 border-dashed border-indigo-400 bg-white/95 px-10 py-10 text-center shadow-2xl dark:bg-slate-900/95">
            <div className="mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-indigo-500/15 text-indigo-600 dark:text-indigo-400">
              <UploadCloud className="h-7 w-7" />
            </div>
            <p className="font-display text-lg font-extrabold text-slate-900 dark:text-white">
              Drop file anywhere to open in Vellum
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Auto-detects PDF, Word, Markdown, Audio, Excel, PowerPoint, Archives, Ebooks, Fonts, and Photos
            </p>
          </div>
        </div>
      )}

      <CommandPalette
        open={searchOpen}
        onClose={() => setSearchOpen(false)}
        onSelect={(tool) => handleNavigate(tool)}
      />

      <ShortcutsModal open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />

      <ScrollToTop />

      <ToastContainer
        toasts={toasts}
        onDismiss={(id) => setToasts((prev) => prev.filter((t) => t.id !== id))}
      />
    </div>
  )
}
