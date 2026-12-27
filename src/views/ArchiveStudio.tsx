'use client'

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { motion } from 'framer-motion'
import DOMPurify from 'dompurify'
import {
  Archive,
  Copy,
  Download,
  ExternalLink,
  Eye,
  File as FileIcon,
  Folder,
  FolderArchive,
  Loader2,
  Lock,
  PackagePlus,
  Search,
  Trash2,
  WrapText,
  X,
} from 'lucide-react'
import { DropZone } from '../components/DropZone'
import type { HandoffPayload, StudioToolId } from '../types/studio'
import {
  ArchivePasswordError,
  createArchiveBlob,
  inspectArchiveFile,
  type ArchiveEntry,
} from '../utils/archiveEngine'
import { downloadBlob, formatBytes, stripExtension, uid } from '../utils/formatters'
import { generateSampleZipFile } from '../utils/sampleGenerator'

interface ArchiveStudioProps {
  handoff?: HandoffPayload | null
  onConsumeHandoff: () => void
  onNavigate?: (tool: StudioToolId, payload?: HandoffPayload) => void
  notify: (type: 'success' | 'error' | 'info', title: string, description?: string) => void
}

function getTargetStudioForEntry(name: string): { tool: StudioToolId; label: string } | null {
  const lower = name.toLowerCase()
  if (lower.endsWith('.pdf')) return { tool: 'pdf-edit', label: 'PDF Editor' }
  if (/\.(docx|odt|rtf)$/i.test(lower)) return { tool: 'word-studio', label: 'Word Studio' }
  if (/\.(md|markdown)$/i.test(lower)) return { tool: 'markdown-studio', label: 'Markdown' }
  if (/\.(xlsx|csv|tsv|pptx)$/i.test(lower)) return { tool: 'office-studio', label: 'Office' }
  if (/\.(epub|fb2|mobi|azw3)$/i.test(lower)) return { tool: 'ebook-studio', label: 'Ebook' }
  if (/\.(ttf|otf|woff)$/i.test(lower)) return { tool: 'font-studio', label: 'Font' }
  if (/\.(mp3|wav|ogg|flac|m4a|aac|opus|mp4|mov)$/i.test(lower)) return { tool: 'audio-studio', label: 'Audio' }
  if (/\.(png|jpe?g|webp|heic|heif|tiff?|svg|bmp|avif|gif)$/i.test(lower)) {
    return { tool: 'photo-studio', label: 'Photo' }
  }
  return null
}

function isPreviewableText(name: string): boolean {
  return /\.(txt|md|json|xml|csv|html?|css|js|ts|tsx|jsx|yml|yaml|ini|log|toml)$/i.test(name)
}

function isPreviewableImage(name: string): boolean {
  return /\.(png|jpe?g|webp|gif|bmp|avif|svg)$/i.test(name)
}

export const ArchiveStudio: React.FC<ArchiveStudioProps> = ({
  handoff,
  onConsumeHandoff,
  onNavigate,
  notify,
}) => {
  const [mode, setMode] = useState<'extract' | 'create'>('extract')
  const [busy, setBusy] = useState(false)

  // Extract state
  const [archiveFile, setArchiveFile] = useState<File | null>(null)
  const [entries, setEntries] = useState<ArchiveEntry[]>([])
  const [needsPassword, setNeedsPassword] = useState(false)
  const [extractPassword, setExtractPassword] = useState('')
  const [search, setSearch] = useState('')
  const [wrapLines, setWrapLines] = useState(true)
  const [previewEntry, setPreviewEntry] = useState<{
    entry: ArchiveEntry
    kind: 'text' | 'image'
    content: string
    truncated?: boolean
  } | null>(null)
  const previewReqIdRef = useRef(0)

  // Create state
  const [packFiles, setPackFiles] = useState<{ id: string; file: File }[]>([])
  const [archiveName, setArchiveName] = useState('vellum_archive')
  const [targetFormat, setTargetFormat] = useState<'zip' | 'tar' | 'tar.gz'>('zip')
  const [createPassword, setCreatePassword] = useState('')

  const openArchive = useCallback(
    async (file: File, password?: string) => {
      setBusy(true)
      setPreviewEntry(null)
      try {
        const list = await inspectArchiveFile(file, password)
        setArchiveFile(file)
        setEntries(list)
        setNeedsPassword(false)
        setMode('extract')
        notify('success', `Opened ${file.name}`, `${list.filter((e) => !e.isDir).length} file(s) ready to browse or extract.`)
      } catch (e) {
        if (e instanceof ArchivePasswordError) {
          setArchiveFile(file)
          setEntries([])
          setNeedsPassword(true)
          notify('info', 'Password required', e.message)
        } else {
          notify('error', 'Could not open archive', String(e))
        }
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
      void openArchive(f)
      onConsumeHandoff()
    })
  }, [handoff, openArchive, onConsumeHandoff])

  const filteredEntries = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (!q) return entries
    return entries.filter((e) => e.path.toLowerCase().includes(q))
  }, [entries, search])

  const handlePreviewEntry = (entry: ArchiveEntry) => {
    if (entry.isDir) return
    const reqId = ++previewReqIdRef.current
    if (isPreviewableText(entry.name)) {
      const limit = 200_000
      const truncated = entry.bytes.byteLength > limit
      const raw = new TextDecoder('utf-8').decode(entry.bytes.subarray(0, limit))
      let formatted = raw
      if (entry.name.toLowerCase().endsWith('.json') && !truncated) {
        try {
          formatted = JSON.stringify(JSON.parse(raw), null, 2)
        } catch {
          formatted = raw
        }
      }
      setPreviewEntry({ entry, kind: 'text', content: formatted, truncated })
    } else if (isPreviewableImage(entry.name)) {
      const lower = entry.name.toLowerCase()
      const mime = lower.endsWith('.svg')
        ? 'image/svg+xml'
        : lower.endsWith('.png')
          ? 'image/png'
          : lower.endsWith('.webp')
            ? 'image/webp'
            : lower.endsWith('.gif')
              ? 'image/gif'
              : 'image/jpeg'
      let payloadBytes = entry.bytes
      if (lower.endsWith('.svg')) {
        const cleanSvg = DOMPurify.sanitize(new TextDecoder('utf-8').decode(entry.bytes), {
          USE_PROFILES: { svg: true, svgFilters: true },
          FORBID_TAGS: ['foreignObject', 'script'],
        })
        payloadBytes = new TextEncoder().encode(cleanSvg)
      }
      const blob = new Blob([payloadBytes.slice()], { type: mime })
      const reader = new FileReader()
      reader.onload = () => {
        if (reqId !== previewReqIdRef.current) return
        setPreviewEntry({ entry, kind: 'image', content: reader.result as string })
      }
      reader.onerror = () => {
        if (reqId !== previewReqIdRef.current) return
        notify('error', 'Failed to preview image')
      }
      reader.readAsDataURL(blob)
    } else {
      notify('info', 'Binary file', 'Click Extract to download this file directly.')
    }
  }

  const convertLoadedArchive = async (fmt: 'zip' | 'tar' | 'tar.gz') => {
    if (!archiveFile) return
    const filesOnly = entries.filter((e) => !e.isDir)
    if (!filesOnly.length) return
    setBusy(true)
    try {
      const blob = await createArchiveBlob(
        filesOnly.map((e) => ({ name: e.path, bytes: e.bytes })),
        fmt,
      )
      const base = stripExtension(archiveFile.name).replace(/\.tar$/i, '')
      downloadBlob(blob, `${base}.${fmt}`)
      notify('success', `Converted to .${fmt.toUpperCase()}`, `${filesOnly.length} file(s) repacked locally.`)
    } catch (e) {
      notify('error', 'Archive conversion failed', String(e))
    } finally {
      setBusy(false)
    }
  }

  const buildNewArchive = async () => {
    if (!packFiles.length) return
    setBusy(true)
    try {
      const items = await Promise.all(
        packFiles.map(async (p) => ({
          name: p.file.name,
          bytes: new Uint8Array(await p.file.arrayBuffer()),
        })),
      )
      const blob = await createArchiveBlob(
        items,
        targetFormat,
        targetFormat === 'zip' ? createPassword : undefined,
      )
      downloadBlob(blob, `${archiveName || 'archive'}.${targetFormat}`)
      notify(
        'success',
        `Created ${archiveName}.${targetFormat}`,
        `${items.length} file(s) packed${targetFormat === 'zip' && createPassword.trim() ? ' (password-protected)' : ''}.`,
      )
    } catch (e) {
      notify('error', 'Failed to create archive', String(e))
    } finally {
      setBusy(false)
    }
  }

  const fileCount = entries.filter((e) => !e.isDir).length
  const totalUncompressed = entries.reduce((sum, e) => sum + e.size, 0)

  return (
    <div className="space-y-5">
      {/* Mode switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-full bg-slate-100 p-1 text-xs font-semibold dark:bg-slate-800">
          {(
            [
              { id: 'extract', label: 'Extract & Convert Archive', icon: FolderArchive },
              { id: 'create', label: 'Create Archive', icon: PackagePlus },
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
                    layoutId="archive-mode-pill"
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
            <Loader2 className="h-3.5 w-3.5 animate-spin" /> Processing archive...
          </span>
        )}
      </div>

      {/* EXTRACT & CONVERT */}
      {mode === 'extract' && (
        <div className="space-y-5">
          <DropZone
            accept=".zip,.tar,.gz,.tgz,.tar.gz,application/zip,application/gzip,application/x-tar"
            compact={!!archiveFile}
            accent="indigo"
            onFiles={(files) => void openArchive(files[0])}
            title={
              archiveFile
                ? `Opened: ${archiveFile.name} (${fileCount} files, ${formatBytes(totalUncompressed)} uncompressed)`
                : 'Drop a ZIP, TAR, TAR.GZ, TGZ, or GZ archive to browse & extract'
            }
            subtitle="Inspect contents, preview text/images, extract single files, or convert between ZIP, TAR, and TAR.GZ."
          />

          {!archiveFile && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-white px-4 py-3 text-xs dark:border-slate-800 dark:bg-slate-900">
              <div className="flex flex-wrap items-center gap-3 text-slate-600 dark:text-slate-300">
                <span className="font-semibold text-emerald-600 dark:text-emerald-400">✓ Password-protected ZIPs</span>
                <span>• Instant file preview</span>
                <span>• 1-click Open in Studio</span>
              </div>
              <button
                onClick={async () => {
                  const sample = await generateSampleZipFile()
                  void openArchive(sample)
                }}
                className="rounded-xl bg-indigo-50 px-3 py-1.5 font-semibold text-indigo-700 hover:bg-indigo-100 dark:bg-indigo-950/60 dark:text-indigo-300 dark:hover:bg-indigo-900/60"
              >
                Try with Sample ZIP
              </button>
            </div>
          )}

          {needsPassword && archiveFile && (
            <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-amber-200 bg-amber-50/70 p-4 text-xs dark:border-amber-900/60 dark:bg-amber-950/40">
              <Lock className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
              <span className="font-semibold text-amber-900 dark:text-amber-200">
                {archiveFile.name} is encrypted. Enter password:
              </span>
              <input
                type="password"
                value={extractPassword}
                onChange={(e) => setExtractPassword(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void openArchive(archiveFile, extractPassword)
                }}
                placeholder="Archive password..."
                className="rounded-xl border border-amber-200 bg-white px-3 py-1.5 dark:border-amber-800 dark:bg-slate-900"
              />
              <button
                onClick={() => void openArchive(archiveFile, extractPassword)}
                className="rounded-xl bg-amber-600 px-4 py-1.5 font-semibold text-white hover:bg-amber-500"
              >
                Unlock Archive
              </button>
            </div>
          )}

          {entries.length > 0 && (
            <div className="grid gap-5 lg:grid-cols-12">
              <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900 lg:col-span-7">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-1 items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 dark:border-slate-700 dark:bg-slate-800">
                    <Search className="h-3.5 w-3.5 text-slate-400" />
                    <input
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      placeholder="Filter files inside archive..."
                      className="w-full bg-transparent text-xs focus:outline-none"
                    />
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 text-xs">
                    {(['zip', 'tar', 'tar.gz'] as const).map((fmt) => (
                      <button
                        key={fmt}
                        onClick={() => void convertLoadedArchive(fmt)}
                        className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-semibold hover:bg-indigo-50 hover:text-indigo-700 dark:border-slate-700 dark:bg-slate-800 dark:hover:bg-indigo-950/60 dark:hover:text-indigo-300"
                      >
                        Save .{fmt.toUpperCase()}
                      </button>
                    ))}
                    <button
                      onClick={() => {
                        setArchiveFile(null)
                        setEntries([])
                        setPreviewEntry(null)
                        setNeedsPassword(false)
                        setExtractPassword('')
                        setSearch('')
                      }}
                      title="Clear loaded archive"
                      className="flex items-center gap-1 rounded-xl border border-slate-200 px-2.5 py-1.5 font-semibold text-slate-600 hover:bg-rose-50 hover:text-rose-600 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-rose-950/50 dark:hover:text-rose-400"
                    >
                      <X className="h-3.5 w-3.5" /> Clear
                    </button>
                  </div>
                </div>

                <div className="max-h-[480px] divide-y divide-slate-100 overflow-y-auto dark:divide-slate-800">
                  {filteredEntries.map((entry) => {
                    const isSelected = previewEntry?.entry.id === entry.id
                    return (
                    <div
                      key={entry.id}
                      className={`flex items-center justify-between gap-2 rounded-xl px-2 py-2.5 text-xs transition ${
                        isSelected ? 'bg-indigo-50/80 dark:bg-indigo-950/40' : ''
                      }`}
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        {entry.isDir ? (
                          <Folder className="h-4 w-4 shrink-0 text-amber-500" />
                        ) : (
                          <FileIcon className="h-4 w-4 shrink-0 text-indigo-500" />
                        )}
                        <div className="min-w-0">
                          <p className="truncate font-semibold text-slate-800 dark:text-slate-100">
                            {entry.path}
                          </p>
                          {!entry.isDir && (
                            <p className="text-[11px] text-slate-500">{formatBytes(entry.size)}</p>
                          )}
                        </div>
                      </div>
                      {!entry.isDir && (
                        <div className="flex shrink-0 items-center gap-1">
                          {onNavigate &&
                            (() => {
                              const target = getTargetStudioForEntry(entry.name)
                              if (!target) return null
                              return (
                                <button
                                  onClick={() => {
                                    const extracted = new File(
                                      [entry.bytes.slice()],
                                      entry.name,
                                    )
                                    onNavigate(target.tool, { file: extracted })
                                  }}
                                  title={`Open in ${target.label}`}
                                  className="flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2 py-1 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-100 dark:border-indigo-900 dark:bg-indigo-950/60 dark:text-indigo-300 dark:hover:bg-indigo-900/60"
                                >
                                  <ExternalLink className="h-3 w-3" /> {target.label}
                                </button>
                              )
                            })()}
                          {(isPreviewableText(entry.name) || isPreviewableImage(entry.name)) && (
                            <button
                              onClick={() => handlePreviewEntry(entry)}
                              title="Preview file"
                              className={`rounded-lg border px-2 py-1 text-[11px] font-semibold transition ${
                                isSelected
                                  ? 'border-indigo-400 bg-indigo-600 text-white'
                                  : 'border-slate-200 hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800'
                              }`}
                            >
                              <Eye className="h-3.5 w-3.5" />
                            </button>
                          )}
                          <button
                            onClick={() =>
                              downloadBlob(new Blob([entry.bytes.slice()]), entry.name)
                            }
                            className="flex items-center gap-1 rounded-lg bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-indigo-600 dark:bg-slate-800"
                          >
                            <Download className="h-3 w-3" /> Extract
                          </button>
                        </div>
                      )}
                    </div>
                  )})}
                </div>
              </div>

              {/* Clean Adaptive File Preview */}
              <div className="flex flex-col rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900 lg:col-span-5">
                <div className="mb-3 flex items-center justify-between gap-2 border-b border-slate-100 pb-2.5 dark:border-slate-800">
                  <div className="min-w-0">
                    <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                      File Preview
                    </h3>
                    {previewEntry && (
                      <p className="mt-0.5 truncate text-xs font-bold text-slate-800 dark:text-slate-100">
                        {previewEntry.entry.name}{' '}
                        <span className="font-normal text-slate-500">
                          ({formatBytes(previewEntry.entry.size)})
                        </span>
                      </p>
                    )}
                  </div>
                  {previewEntry && (
                    <div className="flex shrink-0 items-center gap-1">
                      {previewEntry.kind === 'text' && (
                        <>
                          <button
                            onClick={() => setWrapLines((w) => !w)}
                            title="Toggle line wrap"
                            className={`rounded-lg border px-2 py-1 text-[11px] font-semibold transition ${
                              wrapLines
                                ? 'border-indigo-300 bg-indigo-50 text-indigo-700 dark:border-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300'
                                : 'border-slate-200 text-slate-500 hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800'
                            }`}
                          >
                            <WrapText className="h-3.5 w-3.5" />
                          </button>
                          <button
                            onClick={() => {
                              void navigator.clipboard.writeText(previewEntry.content)
                              notify('info', 'Copied file contents')
                            }}
                            title="Copy contents"
                            className="rounded-lg border border-slate-200 p-1 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                          >
                            <Copy className="h-3.5 w-3.5" />
                          </button>
                        </>
                      )}
                      <button
                        onClick={() =>
                          downloadBlob(
                            new Blob([previewEntry.entry.bytes.slice()]),
                            previewEntry.entry.name,
                          )
                        }
                        title="Download this file"
                        className="rounded-lg bg-indigo-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-indigo-500"
                      >
                        <Download className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )}
                </div>

                {!previewEntry ? (
                  <div className="flex flex-1 flex-col items-center justify-center py-16 text-center">
                    <Eye className="mb-2 h-6 w-6 text-slate-300 dark:text-slate-700" />
                    <p className="text-xs font-medium text-slate-500">
                      Click the eye icon on any text, code, SVG, or image file to preview it here.
                    </p>
                  </div>
                ) : previewEntry.kind === 'image' ? (
                  <div className="flex flex-1 items-center justify-center overflow-hidden rounded-xl border border-slate-200 bg-checkerboard p-4 dark:border-slate-800">
                    <img
                      src={previewEntry.content}
                      alt={previewEntry.entry.name}
                      className="max-h-[420px] max-w-full rounded object-contain"
                    />
                  </div>
                ) : (
                  <div className="flex flex-1 flex-col">
                    <pre
                      className={`max-h-[430px] flex-1 overflow-auto rounded-xl border border-slate-200 bg-slate-50 p-4 font-mono text-[12px] leading-relaxed text-slate-800 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-100 ${
                        wrapLines ? 'whitespace-pre-wrap break-words' : 'whitespace-pre'
                      }`}
                    >
                      {previewEntry.content}
                    </pre>
                    {previewEntry.truncated && (
                      <p className="mt-2 text-[11px] text-slate-500">
                        Showing first 200 KB. Click Download to view the full file.
                      </p>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* CREATE ARCHIVE */}
      {mode === 'create' && (
        <div className="space-y-4">
          <DropZone
            multiple
            compact={packFiles.length > 0}
            accent="indigo"
            onFiles={(files) =>
              setPackFiles((prev) => [...prev, ...files.map((file) => ({ id: uid('pf'), file }))])
            }
            title="Drop any files to bundle into a ZIP, TAR, or TAR.GZ archive"
            subtitle="All compression happens locally in your browser."
          />

          {packFiles.length > 0 && (
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
              <div className="mb-4 flex flex-wrap items-end justify-between gap-3 text-xs">
                <div className="flex flex-wrap items-end gap-3">
                  <label>
                    <span className="mb-1 block font-semibold">Archive Name</span>
                    <input
                      value={archiveName}
                      onChange={(e) => setArchiveName(e.target.value)}
                      className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-mono dark:border-slate-700 dark:bg-slate-800"
                    />
                  </label>
                  <label>
                    <span className="mb-1 block font-semibold">Format</span>
                    <select
                      value={targetFormat}
                      onChange={(e) => setTargetFormat(e.target.value as typeof targetFormat)}
                      className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-semibold dark:border-slate-700 dark:bg-slate-800"
                    >
                      <option value="zip">.ZIP (Universal)</option>
                      <option value="tar.gz">.TAR.GZ (Compressed Unix)</option>
                      <option value="tar">.TAR (Uncompressed)</option>
                    </select>
                  </label>
                  {targetFormat === 'zip' && (
                    <label>
                      <span className="mb-1 block font-semibold">Password (Optional)</span>
                      <input
                        type="password"
                        value={createPassword}
                        onChange={(e) => setCreatePassword(e.target.value)}
                        placeholder="Leave blank for none"
                        className="w-40 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 dark:border-slate-700 dark:bg-slate-800"
                      />
                    </label>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <button
                    onClick={() => setPackFiles([])}
                    className="rounded-xl border border-slate-200 px-3 py-2 font-semibold hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
                  >
                    Clear
                  </button>
                  <button
                    onClick={() => void buildNewArchive()}
                    className="flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 font-semibold text-white hover:bg-indigo-500"
                  >
                    <Archive className="h-3.5 w-3.5" />
                    Build & Download (.{targetFormat})
                  </button>
                </div>
              </div>

              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {packFiles.map((item) => (
                  <div key={item.id} className="flex items-center justify-between py-2 text-xs">
                    <span className="truncate font-semibold">
                      {item.file.name}{' '}
                      <span className="font-normal text-slate-500">({formatBytes(item.file.size)})</span>
                    </span>
                    <button
                      onClick={() => setPackFiles((prev) => prev.filter((x) => x.id !== item.id))}
                      className="rounded p-1 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/60"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
