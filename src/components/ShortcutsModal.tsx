'use client'

import React, { useEffect } from 'react'
import { Keyboard, X } from 'lucide-react'

interface ShortcutsModalProps {
  open: boolean
  onClose: () => void
}

const SHORTCUT_GROUPS: { title: string; items: { keys: string[]; desc: string }[] }[] = [
  {
    title: 'Global Navigation',
    items: [
      { keys: ['Ctrl', 'K'], desc: 'Open Quick Tools Command Palette' },
      { keys: ['?'], desc: 'Toggle this Keyboard Shortcuts guide' },
      { keys: ['Ctrl', 'V'], desc: 'Paste image or file directly into the matching studio' },
      { keys: ['Drop'], desc: 'Drag any file anywhere on the window to auto-open it' },
    ],
  },
  {
    title: 'PDF Editor & Preview',
    items: [
      { keys: ['Ctrl', 'Z'], desc: 'Undo last annotation' },
      { keys: ['Ctrl', 'Y'], desc: 'Redo annotation (or Ctrl+Shift+Z)' },
      { keys: ['Del'], desc: 'Delete selected text, box, or image annotation' },
      { keys: ['Esc'], desc: 'Deselect annotation or close preview modal' },
      { keys: ['←', '→'], desc: 'Flip pages inside PDF Preview modal' },
    ],
  },
  {
    title: 'Word, Markdown & Office',
    items: [
      { keys: ['Double-Click'], desc: 'Edit any Excel/CSV cell inline in Office Studio' },
      { keys: ['Enter'], desc: 'Save edited spreadsheet cell' },
      { keys: ['Ctrl', 'B'], desc: 'Bold text in Word Studio' },
      { keys: ['Ctrl', 'I'], desc: 'Italicize text in Word Studio' },
    ],
  },
]

export const ShortcutsModal: React.FC<ShortcutsModalProps> = ({ open, onClose }) => {
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])

  if (!open) return null

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-indigo-500/10 text-indigo-600 dark:text-indigo-400">
              <Keyboard className="h-4 w-4" />
            </div>
            <div>
              <h3 className="font-display text-sm font-bold text-slate-900 dark:text-white">
                Keyboard Shortcuts
              </h3>
              <p className="text-[11px] text-slate-500">Power-user tips for faster workflows</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="rounded-xl border border-slate-200 p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:border-slate-700 dark:hover:bg-slate-800 dark:hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="max-h-[70vh] space-y-5 overflow-y-auto p-5">
          {SHORTCUT_GROUPS.map((group) => (
            <div key={group.title}>
              <h4 className="mb-2 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                {group.title}
              </h4>
              <div className="divide-y divide-slate-100 rounded-2xl border border-slate-200/80 dark:divide-slate-800 dark:border-slate-800">
                {group.items.map((item) => (
                  <div
                    key={item.desc}
                    className="flex items-center justify-between gap-4 px-3.5 py-2.5 text-xs"
                  >
                    <span className="text-slate-700 dark:text-slate-300">{item.desc}</span>
                    <div className="flex shrink-0 items-center gap-1">
                      {item.keys.map((k) => (
                        <kbd
                          key={k}
                          className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono text-[11px] font-semibold text-slate-700 shadow-2xs dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                        >
                          {k}
                        </kbd>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
