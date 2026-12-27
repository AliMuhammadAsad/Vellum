'use client'

import React from 'react'
import { motion } from 'framer-motion'
import {
  ArrowLeft,
  AudioLines,
  Download,
  FileCode2,
  FileText,
  Home,
  Image as ImageIcon,
  Keyboard,
  Layers,
  LayoutGrid,
  Moon,
  RefreshCw,
  ScanText,
  Search,
  Sun,
} from 'lucide-react'
import { TOOL_CATALOG, type StudioToolId } from '../types/studio'

interface NavbarProps {
  activeTool: StudioToolId
  onNavigate: (tool: StudioToolId) => void
  onOpenSearch: () => void
  onOpenShortcuts?: () => void
  darkMode: boolean
  onToggleDark: () => void
  canGoBack?: boolean
  onGoBack?: () => void
  canInstallPwa?: boolean
  onInstallPwa?: () => void
  githubUrl?: string
}

const NAV_ITEMS: {
  id: StudioToolId
  label: string
  match: StudioToolId[]
  icon: React.ComponentType<{ className?: string }>
  accent: string
}[] = [
  { id: 'home', label: 'Home', match: ['home'], icon: Home, accent: 'text-slate-900 dark:text-white' },
  {
    id: 'pdf-edit',
    label: 'PDF',
    match: ['pdf-edit', 'pdf-merge', 'pdf-organize', 'pdf-from-images', 'pdf-to-images', 'pdf-tools'],
    icon: Layers,
    accent: 'text-rose-600 dark:text-rose-400',
  },
  {
    id: 'word-studio',
    label: 'Word',
    match: ['word-studio'],
    icon: FileText,
    accent: 'text-blue-600 dark:text-blue-400',
  },
  {
    id: 'markdown-studio',
    label: 'Markdown',
    match: ['markdown-studio'],
    icon: FileCode2,
    accent: 'text-violet-600 dark:text-violet-400',
  },
  {
    id: 'photo-studio',
    label: 'Photo',
    match: ['photo-studio', 'photo-convert'],
    icon: ImageIcon,
    accent: 'text-emerald-600 dark:text-emerald-400',
  },
  {
    id: 'audio-studio',
    label: 'Audio',
    match: ['audio-studio'],
    icon: AudioLines,
    accent: 'text-sky-600 dark:text-sky-400',
  },
  {
    id: 'office-studio',
    label: 'Files',
    match: ['office-studio', 'archive-studio', 'ebook-studio', 'font-studio', 'converter-hub'],
    icon: RefreshCw,
    accent: 'text-amber-600 dark:text-amber-400',
  },
  {
    id: 'ocr-studio',
    label: 'Tools',
    match: ['ocr-studio', 'qr-studio', 'diff-studio'],
    icon: ScanText,
    accent: 'text-indigo-600 dark:text-indigo-400',
  },
]

const MOBILE_BOTTOM_TABS: {
  id: StudioToolId | 'more'
  label: string
  match: StudioToolId[]
  icon: React.ComponentType<{ className?: string }>
}[] = [
  { id: 'home', label: 'Home', match: ['home'], icon: Home },
  {
    id: 'pdf-edit',
    label: 'PDF',
    match: ['pdf-edit', 'pdf-merge', 'pdf-organize', 'pdf-from-images', 'pdf-to-images', 'pdf-tools'],
    icon: Layers,
  },
  {
    id: 'photo-studio',
    label: 'Photo',
    match: ['photo-studio', 'photo-convert'],
    icon: ImageIcon,
  },
  {
    id: 'audio-studio',
    label: 'Audio',
    match: ['audio-studio'],
    icon: AudioLines,
  },
  {
    id: 'more',
    label: 'All Tools',
    match: ['word-studio', 'markdown-studio', 'converter-hub', 'office-studio', 'archive-studio', 'ebook-studio', 'font-studio', 'ocr-studio', 'qr-studio', 'diff-studio'],
    icon: LayoutGrid,
  },
]

export const Navbar: React.FC<NavbarProps> = ({
  activeTool,
  onNavigate,
  onOpenSearch,
  onOpenShortcuts,
  darkMode,
  onToggleDark,
  canGoBack = false,
  onGoBack,
  canInstallPwa = false,
  onInstallPwa,
  githubUrl,
}) => {
  const activeToolDef = TOOL_CATALOG.find((t) => t.id === activeTool)

  return (
    <>
      <header className="sticky top-0 z-40 border-b border-slate-200/70 bg-white/85 backdrop-blur-2xl dark:border-slate-800/70 dark:bg-slate-950/85">
        <div className="mx-auto grid h-16 max-w-7xl grid-cols-[auto_1fr_auto] items-center gap-3 px-4 sm:px-6">
          {/* Left: Brand + Session Back + Active Tool Indicator */}
          <div className="flex min-w-0 shrink-0 items-center gap-2 whitespace-nowrap">
            <button
              onClick={() => onNavigate('home')}
              className="group flex shrink-0 items-center gap-2.5 whitespace-nowrap focus:outline-none"
            >
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-600 via-violet-600 to-fuchsia-600 text-white shadow-sm shadow-indigo-500/25 transition-transform duration-200 group-hover:scale-105">
                <span className="font-display text-base font-extrabold tracking-tight">V</span>
              </div>
              <span className="font-display text-lg font-extrabold tracking-tight text-slate-900 dark:text-white">
                Vellum
              </span>
            </button>

            {canGoBack && onGoBack && (
              <button
                onClick={onGoBack}
                title="Go back to previous tool (your work is preserved)"
                className="ml-1 flex h-8 items-center gap-1 whitespace-nowrap rounded-full border border-slate-200/90 bg-slate-100/80 px-2.5 text-xs font-semibold text-slate-700 transition hover:border-indigo-300 hover:bg-white hover:text-indigo-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:border-indigo-700 dark:hover:bg-slate-800 dark:hover:text-indigo-400"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Back</span>
              </button>
            )}

            {activeToolDef && activeTool !== 'home' && (
              <span className="max-w-[130px] truncate rounded-full bg-indigo-50 px-2.5 py-1 text-[11px] font-bold text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300 sm:max-w-[180px] md:hidden">
                {activeToolDef.shortTitle}
              </span>
            )}
          </div>

          {/* Center: Apple-Style Gliding Pill Navigation (Desktop) */}
          <div className="hidden justify-center md:flex">
            <nav
              aria-label="Primary navigation"
              className="relative inline-flex items-center gap-0.5 rounded-full border border-slate-200/90 bg-slate-100/85 p-1 shadow-inner shadow-slate-900/[0.03] dark:border-slate-800 dark:bg-slate-900/90"
            >
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon
                const isActive = item.match.includes(activeTool)
                return (
                  <button
                    key={item.id}
                    onClick={() => onNavigate(item.id)}
                    className={`relative flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-3 text-[13px] font-semibold transition-colors duration-150 focus:outline-none ${
                      isActive
                        ? 'text-slate-950 dark:text-white'
                        : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                    }`}
                  >
                    {isActive && (
                      <motion.span
                        layoutId="vellum-apple-nav-pill"
                        transition={{ type: 'spring', stiffness: 420, damping: 32, mass: 0.8 }}
                        className="absolute inset-0 rounded-full bg-white shadow-sm ring-1 ring-slate-900/[0.06] dark:bg-slate-800 dark:ring-white/10"
                      />
                    )}
                    <Icon
                      className={`relative z-10 h-3.5 w-3.5 shrink-0 transition-colors ${
                        isActive ? item.accent : 'opacity-75'
                      }`}
                    />
                    <span className="relative z-10">{item.label}</span>
                  </button>
                )
              })}
            </nav>
          </div>

          {/* Mobile spacer */}
          <div className="md:hidden" />

          {/* Right: Clean Single-Line Action Pills */}
          <div className="flex shrink-0 items-center gap-1.5 whitespace-nowrap sm:gap-2">
            {canInstallPwa && onInstallPwa && (
              <button
                onClick={onInstallPwa}
                title="Install Vellum as a standalone desktop/mobile app"
                className="flex h-9 items-center gap-1.5 whitespace-nowrap rounded-full bg-indigo-600 px-3 text-xs font-semibold text-white shadow-xs transition hover:bg-indigo-500"
              >
                <Download className="h-3.5 w-3.5 shrink-0" />
                <span className="hidden sm:inline">Install</span>
              </button>
            )}

            <button
              onClick={onOpenSearch}
              className="flex h-9 items-center gap-2 whitespace-nowrap rounded-full border border-slate-200/90 bg-slate-100/70 px-3 text-xs font-semibold text-slate-600 transition hover:border-indigo-300 hover:bg-white hover:text-slate-900 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:border-indigo-700 dark:hover:bg-slate-800 dark:hover:text-white"
            >
              <Search className="h-3.5 w-3.5 shrink-0" />
              <span className="hidden sm:inline">Tools</span>
              <kbd className="hidden rounded-full bg-white px-2 py-0.5 font-mono text-[10px] font-medium text-slate-500 shadow-2xs ring-1 ring-slate-200/80 dark:bg-slate-800 dark:text-slate-400 dark:ring-slate-700 sm:inline">
                ⌘K
              </kbd>
            </button>

            {onOpenShortcuts && (
              <button
                onClick={onOpenShortcuts}
                title="Keyboard shortcuts (?)"
                aria-label="Keyboard shortcuts"
                className="hidden h-9 w-9 shrink-0 items-center justify-center rounded-full border border-slate-200/90 bg-white text-slate-600 shadow-2xs transition hover:border-slate-300 hover:text-slate-900 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:border-slate-700 dark:hover:text-white lg:flex"
              >
                <Keyboard className="h-4 w-4" />
              </button>
            )}

            {githubUrl && (
              <a
                href={githubUrl}
                target="_blank"
                rel="noopener noreferrer"
                title="View Open Source Code on GitHub"
                aria-label="GitHub repository"
                className="hidden h-9 w-9 shrink-0 items-center justify-center rounded-full border border-slate-200/90 bg-white text-slate-600 shadow-2xs transition hover:border-slate-300 hover:text-slate-900 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:border-slate-700 dark:hover:text-white xl:flex"
              >
                <svg viewBox="0 0 24 24" className="h-4 w-4 fill-current" aria-hidden="true">
                  <path d="M12 .5C5.65.5.5 5.65.5 12c0 5.08 3.29 9.39 7.86 10.91.57.1.78-.25.78-.55v-1.95c-3.2.7-3.87-1.54-3.87-1.54-.52-1.33-1.28-1.69-1.28-1.69-1.05-.72.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.77 2.7 1.26 3.36.96.1-.75.4-1.26.73-1.55-2.55-.29-5.24-1.28-5.24-5.68 0-1.26.45-2.29 1.19-3.1-.12-.29-.52-1.47.11-3.06 0 0 .97-.31 3.18 1.18a11.06 11.06 0 0 1 5.79 0c2.21-1.49 3.18-1.18 3.18-1.18.63 1.59.23 2.77.11 3.06.74.81 1.19 1.84 1.19 3.1 0 4.41-2.69 5.39-5.26 5.67.41.36.78 1.07.78 2.15v3.19c0 .31.21.66.79.55A11.51 11.51 0 0 0 23.5 12C23.5 5.65 18.35.5 12 .5Z" />
                </svg>
              </a>
            )}

            <button
              onClick={onToggleDark}
              aria-label="Toggle dark mode"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-slate-200/90 bg-white text-slate-600 shadow-2xs transition hover:border-slate-300 hover:text-slate-900 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:border-slate-700 dark:hover:text-white"
            >
              {darkMode ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
          </div>
        </div>
      </header>

      {/* Mobile Fixed Bottom Tab Bar */}
      <nav
        aria-label="Mobile navigation"
        className="fixed inset-x-0 bottom-0 z-40 border-t border-slate-200/80 bg-white/95 px-2 pb-[max(0.4rem,env(safe-area-inset-bottom))] pt-1.5 backdrop-blur-xl dark:border-slate-800/80 dark:bg-slate-950/95 md:hidden"
      >
        <div className="mx-auto grid max-w-md grid-cols-5 gap-1">
          {MOBILE_BOTTOM_TABS.map((tab) => {
            const Icon = tab.icon
            const isActive = tab.match.includes(activeTool)
            return (
              <button
                key={tab.id}
                onClick={() => {
                  if (tab.id === 'more') onOpenSearch()
                  else onNavigate(tab.id)
                }}
                className={`flex flex-col items-center justify-center gap-0.5 rounded-xl py-1 text-[10px] font-semibold transition ${
                  isActive
                    ? 'bg-indigo-50 text-indigo-700 dark:bg-indigo-950/70 dark:text-indigo-300'
                    : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                }`}
              >
                <Icon className="h-4 w-4" />
                <span>{tab.label}</span>
              </button>
            )
          })}
        </div>
      </nav>
    </>
  )
}
