'use client'

import { useCallback, useEffect, useState } from 'react'
import dynamic from 'next/dynamic'
import { CommandPalette } from './CommandPalette'
import { Navbar } from './Navbar'
import { ScrollToTop } from './ScrollToTop'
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

type ViewGroup = 'home' | 'pdf' | 'word' | 'markdown' | 'photo' | 'convert' | 'utilities'

function getViewGroup(tool: StudioToolId): ViewGroup {
  if (PDF_TOOLS.includes(tool)) return 'pdf'
  if (PHOTO_TOOLS.includes(tool)) return 'photo'
  if (UTILITY_TOOLS.includes(tool)) return 'utilities'
  if (tool === 'word-studio') return 'word'
  if (tool === 'markdown-studio') return 'markdown'
  if (tool === 'converter-hub') return 'convert'
  return 'home'
}

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

export default function VellumStudio() {
  const [activeTool, setActiveTool] = useState<StudioToolId>('home')
  const [lastPdfTool, setLastPdfTool] = useState<StudioToolId>('pdf-edit')
  const [lastPhotoTool, setLastPhotoTool] = useState<StudioToolId>('photo-studio')
  const [lastUtilTool, setLastUtilTool] = useState<StudioToolId>('ocr-studio')
  const [visitedGroups, setVisitedGroups] = useState<Set<ViewGroup>>(() => new Set(['home']))
  const [history, setHistory] = useState<StudioToolId[]>([])
  const [handoff, setHandoff] = useState<HandoffPayload | null>(null)
  const [searchOpen, setSearchOpen] = useState(false)
  const [darkMode, setDarkMode] = useState(false)
  const [toasts, setToasts] = useState<ToastMessage[]>([])
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null)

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

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode)
  }, [darkMode])

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setSearchOpen((prev) => !prev)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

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

  const handleNavigate = useCallback(
    (tool: StudioToolId, payload?: HandoffPayload) => {
      if (payload) setHandoff(payload)
      setActiveTool((current) => {
        if (current !== tool) {
          setHistory((prev) => [...prev.slice(-19), current])
        }
        return tool
      })
      trackGroup(tool)
      window.scrollTo({ top: 0, behavior: 'smooth' })
    },
    [trackGroup],
  )

  const handleGoBack = useCallback(() => {
    setHistory((prev) => {
      if (!prev.length) return prev
      const target = prev[prev.length - 1]
      setActiveTool(target)
      trackGroup(target)
      window.scrollTo({ top: 0, behavior: 'smooth' })
      return prev.slice(0, -1)
    })
  }, [trackGroup])

  const consumeHandoff = useCallback(() => setHandoff(null), [])

  const activeGroup = getViewGroup(activeTool)

  return (
    <div className="flex min-h-screen flex-col bg-slate-50 text-slate-900 transition-colors duration-200 dark:bg-[#090d16] dark:text-slate-100">
      <Navbar
        activeTool={activeTool}
        onNavigate={(tool) => handleNavigate(tool)}
        onOpenSearch={() => setSearchOpen(true)}
        darkMode={darkMode}
        onToggleDark={() => setDarkMode((d) => !d)}
        canGoBack={history.length > 0}
        onGoBack={handleGoBack}
        canInstallPwa={!!installPrompt}
        onInstallPwa={() => void handleInstallPwa()}
      />

      {/* Keep visited studios mounted in RAM during the session so Back never loses open work */}
      <main className="flex-1">
        <div className={activeGroup === 'home' ? 'block' : 'hidden'}>
          <HomePage onNavigate={handleNavigate} />
        </div>

        {visitedGroups.has('pdf') && (
          <div className={activeGroup === 'pdf' ? 'block' : 'hidden'}>
            <StudioErrorBoundary studioName="PDF Suite">
              <PdfSuite
                activeTool={activeGroup === 'pdf' ? activeTool : lastPdfTool}
                onChangeTool={(tool) => handleNavigate(tool)}
                handoff={activeGroup === 'pdf' ? handoff : null}
                onConsumeHandoff={consumeHandoff}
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

      <footer className="border-t border-slate-200/70 bg-white/70 py-5 text-center text-xs text-slate-500 dark:border-slate-800/70 dark:bg-slate-950/60 dark:text-slate-400">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2 px-4 sm:px-6">
          <span className="font-semibold text-slate-700 dark:text-slate-300">
            Vellum Open Studio
          </span>
          <span>
            100% Free & Open Source • Zero Login • Zero Uploads • Everything clears when you close this tab.
          </span>
        </div>
      </footer>

      <CommandPalette
        open={searchOpen}
        onClose={() => setSearchOpen(false)}
        onSelect={(tool) => handleNavigate(tool)}
      />

      <ScrollToTop />

      <ToastContainer
        toasts={toasts}
        onDismiss={(id) => setToasts((prev) => prev.filter((t) => t.id !== id))}
      />
    </div>
  )
}
