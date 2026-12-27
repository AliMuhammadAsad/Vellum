'use client'

import React from 'react'
import type { PdfPageSetupOptions } from '../utils/docEngine'

interface PdfPageSetupBarProps {
  value: PdfPageSetupOptions
  onChange: (next: PdfPageSetupOptions) => void
}

export const PdfPageSetupBar: React.FC<PdfPageSetupBarProps> = ({ value, onChange }) => {
  return (
    <div className="mb-3 grid gap-3 rounded-2xl border border-indigo-200/80 bg-indigo-50/40 p-3.5 text-xs dark:border-indigo-900/50 dark:bg-indigo-950/25 sm:grid-cols-2 lg:grid-cols-5">
      <div>
        <span className="mb-1 block font-semibold text-slate-600 dark:text-slate-300">Page Size</span>
        <div className="grid grid-cols-3 gap-1">
          {(['A4', 'Letter', 'Legal'] as const).map((sz) => (
            <button
              key={sz}
              onClick={() => onChange({ ...value, pageSize: sz })}
              className={`rounded-lg py-1.5 font-semibold ${
                (value.pageSize || 'A4') === sz
                  ? 'bg-indigo-600 text-white'
                  : 'bg-white text-slate-700 dark:bg-slate-800 dark:text-slate-300'
              }`}
            >
              {sz}
            </button>
          ))}
        </div>
      </div>

      <div>
        <span className="mb-1 block font-semibold text-slate-600 dark:text-slate-300">Orientation</span>
        <div className="grid grid-cols-2 gap-1">
          {(['portrait', 'landscape'] as const).map((ori) => (
            <button
              key={ori}
              onClick={() => onChange({ ...value, orientation: ori })}
              className={`rounded-lg py-1.5 font-semibold capitalize ${
                (value.orientation || 'portrait') === ori
                  ? 'bg-indigo-600 text-white'
                  : 'bg-white text-slate-700 dark:bg-slate-800 dark:text-slate-300'
              }`}
            >
              {ori}
            </button>
          ))}
        </div>
      </div>

      <div>
        <span className="mb-1 block font-semibold text-slate-600 dark:text-slate-300">Margins</span>
        <div className="grid grid-cols-3 gap-1">
          {(
            [
              { label: 'Narrow', pt: 28 },
              { label: 'Normal', pt: 54 },
              { label: 'Wide', pt: 72 },
            ] as const
          ).map((m) => (
            <button
              key={m.label}
              onClick={() => onChange({ ...value, marginPt: m.pt })}
              className={`rounded-lg py-1.5 font-semibold ${
                (value.marginPt ?? 54) === m.pt
                  ? 'bg-indigo-600 text-white'
                  : 'bg-white text-slate-700 dark:bg-slate-800 dark:text-slate-300'
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>
      </div>

      <div>
        <span className="mb-1 block font-semibold text-slate-600 dark:text-slate-300">Header (optional)</span>
        <input
          dir="auto"
          value={value.headerText || ''}
          onChange={(e) => onChange({ ...value, headerText: e.target.value })}
          placeholder="e.g. Project Spec"
          className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-900"
        />
      </div>

      <div>
        <span className="mb-1 block font-semibold text-slate-600 dark:text-slate-300">Footer ({'{page}'} / {'{total}'})</span>
        <input
          dir="auto"
          value={value.footerText || ''}
          onChange={(e) => onChange({ ...value, footerText: e.target.value })}
          placeholder="Page {page} of {total}"
          className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-900"
        />
      </div>
    </div>
  )
}
