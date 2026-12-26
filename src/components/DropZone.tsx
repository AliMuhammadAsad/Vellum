'use client'

import React, { useRef, useState } from 'react'
import { UploadCloud } from 'lucide-react'

interface DropZoneProps {
  accept?: string
  multiple?: boolean
  onFiles: (files: File[]) => void
  title?: string
  subtitle?: string
  compact?: boolean
  accent?: 'indigo' | 'rose' | 'blue' | 'violet' | 'emerald' | 'amber'
  children?: React.ReactNode
}

const ACCENT_MAP = {
  indigo: 'border-indigo-400 bg-indigo-50/70 dark:bg-indigo-950/30',
  rose: 'border-rose-400 bg-rose-50/70 dark:bg-rose-950/30',
  blue: 'border-blue-400 bg-blue-50/70 dark:bg-blue-950/30',
  violet: 'border-violet-400 bg-violet-50/70 dark:bg-violet-950/30',
  emerald: 'border-emerald-400 bg-emerald-50/70 dark:bg-emerald-950/30',
  amber: 'border-amber-400 bg-amber-50/70 dark:bg-amber-950/30',
}

export const DropZone: React.FC<DropZoneProps> = ({
  accept,
  multiple = false,
  onFiles,
  title = 'Drop your files here, or click to browse',
  subtitle = 'Processed locally in your browser. Nothing is ever uploaded.',
  compact = false,
  accent = 'indigo',
  children,
}) => {
  const inputRef = useRef<HTMLInputElement>(null)
  const [dragging, setDragging] = useState(false)

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault()
    e.stopPropagation()
    setDragging(false)
    const dropped = Array.from(e.dataTransfer.files || [])
    if (dropped.length) {
      onFiles(multiple ? dropped : [dropped[0]])
    }
  }

  return (
    <div
      data-vellum-dropzone="true"
      onClick={() => inputRef.current?.click()}
      onDragOver={(e) => {
        e.preventDefault()
        setDragging(true)
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={handleDrop}
      className={`group relative cursor-pointer rounded-2xl border-2 border-dashed transition-all duration-200 ${
        compact ? 'px-5 py-6' : 'px-6 py-12'
      } ${
        dragging
          ? `${ACCENT_MAP[accent]} scale-[1.01]`
          : 'border-slate-300/90 bg-white/80 hover:border-indigo-400 hover:bg-slate-50/90 dark:border-slate-700/80 dark:bg-slate-900/60 dark:hover:border-indigo-500 dark:hover:bg-slate-900'
      }`}
    >
      <input
        ref={inputRef}
        type="file"
        accept={accept}
        multiple={multiple}
        className="hidden"
        onChange={(e) => {
          const picked = Array.from(e.target.files || [])
          if (picked.length) onFiles(picked)
          e.target.value = ''
        }}
      />
      <div className="flex flex-col items-center justify-center text-center">
        <div
          className={`mb-3 flex items-center justify-center rounded-2xl bg-slate-100 text-indigo-600 transition-transform duration-200 group-hover:-translate-y-0.5 group-hover:scale-105 dark:bg-slate-800 dark:text-indigo-400 ${
            compact ? 'h-11 w-11' : 'h-14 w-14'
          }`}
        >
          <UploadCloud className={compact ? 'h-5 w-5' : 'h-7 w-7'} />
        </div>
        <p className={`font-semibold text-slate-800 dark:text-slate-100 ${compact ? 'text-sm' : 'text-base'}`}>
          {title}
        </p>
        <p className="mt-1 max-w-md text-xs text-slate-500 dark:text-slate-400">{subtitle}</p>
        {children && <div className="mt-4">{children}</div>}
      </div>
    </div>
  )
}
