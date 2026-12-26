'use client'

import React from 'react'
import { motion } from 'framer-motion'
import {
  ArrowLeft,
  Download,
  FileCode2,
  FileText,
  Home,
  Image as ImageIcon,
  Layers,
  Moon,
  RefreshCw,
  ScanText,
  Search,
  Sun,
} from 'lucide-react'
import type { StudioToolId } from '../types/studio'

interface NavbarProps {
  activeTool: StudioToolId
  onNavigate: (tool: StudioToolId) => void
  onOpenSearch: () => void
  darkMode: boolean
  onToggleDark: () => void
  canGoBack?: boolean
  onGoBack?: () => void
  canInstallPwa?: boolean
  onInstallPwa?: () => void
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
    id: 'converter-hub',
    label: 'Convert',
    match: ['converter-hub'],
    icon: RefreshCw,
    accent: 'text-amber-600 dark:text-amber-400',
  },
  {
    id: 'office-studio',
    label: 'Extras',
    match: ['office-studio', 'archive-studio', 'ebook-studio', 'font-studio', 'ocr-studio', 'qr-studio', 'diff-studio'],
    icon: ScanText,
    accent: 'text-indigo-600 dark:text-indigo-400',
  },
]

export const Navbar: React.FC<NavbarProps> = ({
  activeTool,
  onNavigate,
  onOpenSearch,
  darkMode,
  onToggleDark,
  canGoBack = false,
  onGoBack,
  canInstallPwa = false,
  onInstallPwa,
}) => {
  return (
    <header className="sticky top-0 z-40 border-b border-slate-200/70 bg-white/80 backdrop-blur-2xl dark:border-slate-800/70 dark:bg-slate-950/80">
      <div className="mx-auto grid h-16 max-w-7xl grid-cols-[auto_1fr_auto] items-center gap-4 px-4 sm:px-6">
        {/* Left: Minimal Brand + Session Back Pill */}
        <div className="flex shrink-0 items-center gap-2 whitespace-nowrap">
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
              className="ml-1 flex h-8 items-center gap-1 whitespace-nowrap rounded-full border border-slate-200/90 bg-slate-100/80 px-2.5 text-xs font-semibold text-slate-700 transition hover:border-indigo-300 hover:bg-white hover:text-indigo-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:border-indigo-700 dark:hover:text-indigo-400"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Back</span>
            </button>
          )}
        </div>

        {/* Center: Apple-Style Gliding Pill Navigation */}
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
                  className={`relative flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-4 text-[13px] font-semibold transition-colors duration-150 focus:outline-none ${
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
        <div className="flex shrink-0 items-center gap-2 whitespace-nowrap">
          {canInstallPwa && onInstallPwa && (
            <button
              onClick={onInstallPwa}
              title="Install Vellum as a standalone desktop/mobile app"
              className="flex h-9 items-center gap-1.5 whitespace-nowrap rounded-full bg-indigo-600 px-3.5 text-xs font-semibold text-white shadow-xs transition hover:bg-indigo-500"
            >
              <Download className="h-3.5 w-3.5 shrink-0" />
              <span className="hidden sm:inline">Install</span>
            </button>
          )}

          <button
            onClick={onOpenSearch}
            className="flex h-9 items-center gap-2 whitespace-nowrap rounded-full border border-slate-200/90 bg-slate-100/70 px-3.5 text-xs font-semibold text-slate-600 transition hover:border-indigo-300 hover:bg-white hover:text-slate-900 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:border-indigo-700 dark:hover:text-white"
          >
            <Search className="h-3.5 w-3.5 shrink-0" />
            <span className="hidden sm:inline">Tools</span>
            <kbd className="hidden rounded-full bg-white px-2 py-0.5 font-mono text-[10px] font-medium text-slate-500 shadow-2xs ring-1 ring-slate-200/80 dark:bg-slate-800 dark:text-slate-400 dark:ring-slate-700 sm:inline">
              ⌘K
            </kbd>
          </button>

          <button
            onClick={onToggleDark}
            aria-label="Toggle dark mode"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-slate-200/90 bg-white text-slate-600 shadow-2xs transition hover:border-slate-300 hover:text-slate-900 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:border-slate-700 dark:hover:text-white"
          >
            {darkMode ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>
        </div>
      </div>

      {/* Mobile Gliding Pill Strip */}
      <div className="flex items-center justify-center overflow-x-auto border-t border-slate-200/60 px-3 py-2 dark:border-slate-800/60 md:hidden">
        <div className="inline-flex items-center gap-0.5 rounded-full bg-slate-100 p-1 dark:bg-slate-900">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon
            const isActive = item.match.includes(activeTool)
            return (
              <button
                key={item.id}
                onClick={() => onNavigate(item.id)}
                className={`relative flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-3 py-1.5 text-xs font-semibold ${
                  isActive ? 'text-slate-900 dark:text-white' : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                {isActive && (
                  <motion.span
                    layoutId="vellum-apple-nav-pill-mobile"
                    transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                    className="absolute inset-0 rounded-full bg-white shadow-xs dark:bg-slate-800"
                  />
                )}
                <Icon className={`relative z-10 h-3.5 w-3.5 ${isActive ? item.accent : ''}`} />
                <span className="relative z-10">{item.label}</span>
              </button>
            )
          })}
        </div>
      </div>
    </header>
  )
}
