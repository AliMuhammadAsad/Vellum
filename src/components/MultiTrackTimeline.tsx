'use client'

import React, { useMemo, useRef, useState } from 'react'
import {
  AlignStartVertical,
  ArrowRightToLine,
  Pause,
  Play,
  Scissors,
  SlidersHorizontal,
  Square,
  Trash2,
  TrendingUp,
  Volume2,
  VolumeX,
  ZoomIn,
  ZoomOut,
} from 'lucide-react'
import { formatAudioTime, type VolumePoint } from '../utils/audioEngine'

export interface TimelineTrackItem {
  id: string
  file: File
  buffer: AudioBuffer
  peaks: number[]
  startOffsetSec: number
  trimStartSec: number
  trimEndSec: number
  volume: number
  muted: boolean
  volumePoints: VolumePoint[]
}

interface MultiTrackTimelineProps {
  tracks: TimelineTrackItem[]
  selectedTrackId: string | null
  onSelectTrack: (id: string) => void
  playheadSec: number
  isPlaying: boolean
  soloTrackId: string | null
  onPlayPause: () => void
  onStop: () => void
  onSeek: (sec: number, commit?: boolean) => void
  onSoloTrack: (track: TimelineTrackItem) => void
  onUpdateTrack: (id: string, patch: Partial<TimelineTrackItem>) => void
  onDeleteTrack: (id: string) => void
  onEditInTrimmer: (track: TimelineTrackItem) => void
  onSplitAtPlayhead: () => void
  onAlignAllZero: () => void
  onChainEndToEnd: () => void
}

const TRACK_COLORS = [
  {
    bg: 'bg-indigo-500/20 dark:bg-indigo-500/25',
    border: 'border-indigo-500/70',
    bar: 'bg-indigo-500/75 dark:bg-indigo-400/75',
    badge: 'bg-indigo-600 text-white',
  },
  {
    bg: 'bg-emerald-500/20 dark:bg-emerald-500/25',
    border: 'border-emerald-500/70',
    bar: 'bg-emerald-500/75 dark:bg-emerald-400/75',
    badge: 'bg-emerald-600 text-white',
  },
  {
    bg: 'bg-rose-500/20 dark:bg-rose-500/25',
    border: 'border-rose-500/70',
    bar: 'bg-rose-500/75 dark:bg-rose-400/75',
    badge: 'bg-rose-600 text-white',
  },
  {
    bg: 'bg-amber-500/20 dark:bg-amber-500/25',
    border: 'border-amber-500/70',
    bar: 'bg-amber-500/75 dark:bg-amber-400/75',
    badge: 'bg-amber-600 text-white',
  },
]

const MAX_CURVE_GAIN = 1.5
const LANE_H = 84

function gainToY(gain: number, height: number): number {
  const clamped = Math.max(0, Math.min(MAX_CURVE_GAIN, gain))
  return height - (clamped / MAX_CURVE_GAIN) * (height - 14) - 7
}

function yToGain(y: number, height: number): number {
  const ratio = (height - 7 - y) / Math.max(1, height - 14)
  return Math.max(0, Math.min(MAX_CURVE_GAIN, Math.round(ratio * MAX_CURVE_GAIN * 20) / 20))
}

export const MultiTrackTimeline: React.FC<MultiTrackTimelineProps> = ({
  tracks,
  selectedTrackId,
  onSelectTrack,
  playheadSec,
  isPlaying,
  soloTrackId,
  onPlayPause,
  onStop,
  onSeek,
  onSoloTrack,
  onUpdateTrack,
  onDeleteTrack,
  onEditInTrimmer,
  onSplitAtPlayhead,
  onAlignAllZero,
  onChainEndToEnd,
}) => {
  const [pxPerSec, setPxPerSec] = useState(24)
  const [curveMode, setCurveMode] = useState(false)
  const [dragInfo, setDragInfo] = useState<
    | { type: 'playhead' }
    | { type: 'move'; trackId: string; startX: number; origOffset: number }
    | {
        type: 'trim-left'
        trackId: string
        startX: number
        origTrimStart: number
        origOffset: number
        trimEnd: number
      }
    | { type: 'trim-right'; trackId: string; startX: number; origTrimEnd: number; trimStart: number; maxDur: number }
    | { type: 'point'; trackId: string; pointIdx: number; clipLeftPx: number; clipDur: number; laneTopPx: number }
    | null
  >(null)

  const timelineScrollRef = useRef<HTMLDivElement>(null)
  const lanesAreaRef = useRef<HTMLDivElement>(null)
  const lastPlayheadRef = useRef(playheadSec)

  const totalTimelineSec = useMemo(() => {
    let maxEnd = 20
    for (const t of tracks) {
      const dur = Math.max(0.1, t.trimEndSec - t.trimStartSec)
      maxEnd = Math.max(maxEnd, t.startOffsetSec + dur + 6)
    }
    return Math.ceil(maxEnd)
  }, [tracks])

  const contentDurationSec = useMemo(() => {
    let maxEnd = 0
    for (const t of tracks) {
      if (t.muted) continue
      const dur = Math.max(0.1, t.trimEndSec - t.trimStartSec)
      maxEnd = Math.max(maxEnd, t.startOffsetSec + dur)
    }
    return maxEnd
  }, [tracks])

  const timelineWidthPx = Math.max(640, Math.round(totalTimelineSec * pxPerSec))

  const tickStepSec = pxPerSec >= 45 ? 2 : pxPerSec >= 22 ? 5 : 10
  const rulerTicks = useMemo(() => {
    const arr: number[] = []
    for (let s = 0; s <= totalTimelineSec; s += tickStepSec) arr.push(s)
    return arr
  }, [totalTimelineSec, tickStepSec])

  const clientXToTimelineSec = (clientX: number): number => {
    const el = lanesAreaRef.current
    if (!el) return 0
    const rect = el.getBoundingClientRect()
    const x = Math.max(0, clientX - rect.left)
    return Math.max(0, Math.min(totalTimelineSec, x / pxPerSec))
  }

  const handleTimelinePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragInfo) return
    if (dragInfo.type === 'playhead') {
      const sec = clientXToTimelineSec(e.clientX)
      lastPlayheadRef.current = sec
      onSeek(sec, false)
      return
    }
    if (dragInfo.type === 'move') {
      const dx = e.clientX - dragInfo.startX
      const nextOffset = Math.max(0, Math.round((dragInfo.origOffset + dx / pxPerSec) * 10) / 10)
      onUpdateTrack(dragInfo.trackId, { startOffsetSec: nextOffset })
      return
    }
    if (dragInfo.type === 'trim-left') {
      const dx = e.clientX - dragInfo.startX
      const deltaSec = dx / pxPerSec
      const minTrim = 0
      const maxTrim = dragInfo.trimEnd - 0.2
      const nextTrimStart = Math.max(minTrim, Math.min(maxTrim, Math.round((dragInfo.origTrimStart + deltaSec) * 10) / 10))
      const appliedDelta = nextTrimStart - dragInfo.origTrimStart
      const nextOffset = Math.max(0, Math.round((dragInfo.origOffset + appliedDelta) * 10) / 10)
      onUpdateTrack(dragInfo.trackId, { trimStartSec: nextTrimStart, startOffsetSec: nextOffset })
      return
    }
    if (dragInfo.type === 'trim-right') {
      const dx = e.clientX - dragInfo.startX
      const deltaSec = dx / pxPerSec
      const minEnd = Math.min(dragInfo.maxDur, dragInfo.trimStart + 0.2)
      const nextTrimEnd = Math.min(
        dragInfo.maxDur,
        Math.max(minEnd, Math.round((dragInfo.origTrimEnd + deltaSec) * 10) / 10),
      )
      onUpdateTrack(dragInfo.trackId, { trimEndSec: nextTrimEnd })
      return
    }
    if (dragInfo.type === 'point') {
      const trk = tracks.find((t) => t.id === dragInfo.trackId)
      if (!trk) return
      const localX = e.clientX - dragInfo.clipLeftPx
      const localY = e.clientY - dragInfo.laneTopPx
      const pts = trk.volumePoints
      const isFirst = dragInfo.pointIdx === 0
      const isLast = dragInfo.pointIdx === pts.length - 1
      const rawPrev = !isFirst && pts[dragInfo.pointIdx - 1] ? pts[dragInfo.pointIdx - 1].timeSec : 0
      const rawNext =
        !isLast && pts[dragInfo.pointIdx + 1] ? pts[dragInfo.pointIdx + 1].timeSec : dragInfo.clipDur
      const prevTime = rawPrev + 0.05
      const nextNeighborTime = rawNext - 0.05
      const minBound = prevTime <= nextNeighborTime ? prevTime : rawPrev
      const maxBound = prevTime <= nextNeighborTime ? nextNeighborTime : rawNext
      const nextTime = isFirst
        ? 0
        : isLast
          ? dragInfo.clipDur
          : Math.max(minBound, Math.min(maxBound, Math.round((localX / pxPerSec) * 10) / 10))
      const nextGain = yToGain(localY, LANE_H)
      const nextPts = pts.map((p, idx) =>
        idx === dragInfo.pointIdx ? { timeSec: nextTime, gain: nextGain } : p,
      )
      onUpdateTrack(trk.id, { volumePoints: nextPts })
    }
  }

  const handleTimelinePointerUp = () => {
    if (dragInfo?.type === 'playhead') {
      onSeek(lastPlayheadRef.current, true)
    }
    setDragInfo(null)
  }

  const applyCurvePreset = (trk: TimelineTrackItem, preset: 'flat' | 'fade-in' | 'fade-out' | 'duck') => {
    const dur = Math.max(0.2, trk.trimEndSec - trk.trimStartSec)
    if (preset === 'flat') {
      onUpdateTrack(trk.id, {
        volumePoints: [
          { timeSec: 0, gain: 1 },
          { timeSec: dur, gain: 1 },
        ],
      })
    } else if (preset === 'fade-in') {
      const fadeEnd = Math.min(dur * 0.4, 4)
      onUpdateTrack(trk.id, {
        volumePoints: [
          { timeSec: 0, gain: 0 },
          { timeSec: Number(fadeEnd.toFixed(1)), gain: 1 },
          { timeSec: dur, gain: 1 },
        ],
      })
    } else if (preset === 'fade-out') {
      const fadeStart = Math.max(dur * 0.6, dur - 4)
      onUpdateTrack(trk.id, {
        volumePoints: [
          { timeSec: 0, gain: 1 },
          { timeSec: Number(fadeStart.toFixed(1)), gain: 1 },
          { timeSec: dur, gain: 0 },
        ],
      })
    } else if (preset === 'duck') {
      onUpdateTrack(trk.id, {
        volumePoints: [
          { timeSec: 0, gain: 1 },
          { timeSec: Number((dur * 0.25).toFixed(1)), gain: 1 },
          { timeSec: Number((dur * 0.32).toFixed(1)), gain: 0.25 },
          { timeSec: Number((dur * 0.68).toFixed(1)), gain: 0.25 },
          { timeSec: Number((dur * 0.75).toFixed(1)), gain: 1 },
          { timeSec: dur, gain: 1 },
        ],
      })
    }
    setCurveMode(true)
  }

  return (
    <div className="space-y-3">
      {/* Top Timeline Transport & Tool Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-slate-200 bg-slate-50/80 p-3 dark:border-slate-800 dark:bg-slate-950/60">
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={onPlayPause}
            className={`flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold text-white shadow-xs transition ${
              isPlaying ? 'bg-amber-600 hover:bg-amber-500' : 'bg-emerald-600 hover:bg-emerald-500'
            }`}
          >
            {isPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
            {isPlaying ? 'Pause' : playheadSec > 0.05 ? 'Resume' : 'Play Mix'}
          </button>
          <button
            onClick={onStop}
            title="Stop and return to 0:00"
            className="rounded-xl border border-slate-200 bg-white p-2 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            <Square className="h-3.5 w-3.5" />
          </button>
          <span className="rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-xs font-bold text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200">
            <span className="text-sky-600 dark:text-sky-400">{formatAudioTime(playheadSec)}</span>
            <span className="mx-1 text-slate-400">/</span>
            <span>{formatAudioTime(contentDurationSec)}</span>
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            onClick={onSplitAtPlayhead}
            title="Split the clip under the playhead into two pieces"
            className="flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <Scissors className="h-3.5 w-3.5 text-rose-500" /> Split at Playhead
          </button>
          <button
            onClick={() => setCurveMode((v) => !v)}
            title="Click to add volume points along each track and drag them up or down"
            className={`flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold transition ${
              curveMode
                ? 'border-amber-500 bg-amber-500 text-white shadow-xs'
                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800'
            }`}
          >
            <TrendingUp className="h-3.5 w-3.5" />
            {curveMode ? 'Volume Curve: ON' : 'Volume Curve'}
          </button>
          <button
            onClick={onAlignAllZero}
            title="Start all tracks together at 0:00 (Remix)"
            className="flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            <AlignStartVertical className="h-3.5 w-3.5" /> Stack at 0:00
          </button>
          <button
            onClick={onChainEndToEnd}
            title="Place tracks back-to-back one after another"
            className="flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            <ArrowRightToLine className="h-3.5 w-3.5" /> Chain End-to-End
          </button>

          <div className="flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-2 py-1 dark:border-slate-700 dark:bg-slate-900">
            <button
              onClick={() => setPxPerSec((p) => Math.max(8, p - 6))}
              title="Zoom out"
              className="p-0.5 text-slate-500 hover:text-slate-900 dark:hover:text-white"
            >
              <ZoomOut className="h-3.5 w-3.5" />
            </button>
            <span className="w-9 text-center font-mono text-[10px] font-semibold text-slate-500">
              {Math.round((pxPerSec / 24) * 100)}%
            </span>
            <button
              onClick={() => setPxPerSec((p) => Math.min(80, p + 6))}
              title="Zoom in"
              className="p-0.5 text-slate-500 hover:text-slate-900 dark:hover:text-white"
            >
              <ZoomIn className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Helpful Contextual Tip Banner */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-sky-50/70 px-3.5 py-2 text-[11px] text-sky-900 dark:bg-sky-950/35 dark:text-sky-200">
        {curveMode ? (
          <span>
            <strong>Volume Curve Mode:</strong> Click anywhere on a track&apos;s amber line to add a point. Drag dots <strong>up/down</strong> to raise or lower volume at that moment. Double-click a dot to delete it.
          </span>
        ) : (
          <span>
            <strong>Arrange Mode:</strong> Drag any clip <strong>left/right</strong> to time when it enters, drag its <strong>left/right edges</strong> to trim, or click <strong>Split at Playhead</strong> to cut and remix parts of different songs.
          </span>
        )}
      </div>

      {/* Multi-Track Visual Timeline Grid */}
      <div
        onPointerMove={handleTimelinePointerMove}
        onPointerUp={handleTimelinePointerUp}
        onPointerCancel={handleTimelinePointerUp}
        className="flex overflow-hidden rounded-2xl border border-slate-200 bg-white select-none dark:border-slate-800 dark:bg-slate-950/80"
      >
        {/* Left Fixed Track Header Column */}
        <div className="w-56 shrink-0 border-r border-slate-200 bg-slate-50/80 dark:border-slate-800 dark:bg-slate-900/90 sm:w-64">
          {/* Ruler corner spacer */}
          <div className="flex h-8 items-center justify-between border-b border-slate-200 px-3 text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:border-slate-800">
            <span>Tracks ({tracks.length})</span>
            <span>Live Vol</span>
          </div>

          {tracks.map((trk, idx) => {
            const palette = TRACK_COLORS[idx % TRACK_COLORS.length]
            const isSelected = selectedTrackId === trk.id
            const isSolo = soloTrackId === trk.id
            return (
              <div
                key={trk.id}
                onClick={() => onSelectTrack(trk.id)}
                style={{ height: `${LANE_H + 16}px` }}
                className={`flex flex-col justify-between border-b border-slate-200/80 px-2.5 py-2 transition dark:border-slate-800/80 ${
                  isSelected
                    ? 'bg-sky-50/80 dark:bg-sky-950/35'
                    : 'hover:bg-slate-100/60 dark:hover:bg-slate-800/40'
                }`}
              >
                <div className="flex items-center justify-between gap-1.5">
                  <div className="flex min-w-0 items-center gap-1.5">
                    <span
                      className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md text-[10px] font-bold ${palette.badge}`}
                    >
                      {idx + 1}
                    </span>
                    <span className="truncate text-xs font-bold text-slate-800 dark:text-slate-100" title={trk.file.name}>
                      {trk.file.name}
                    </span>
                  </div>
                  <div className="flex shrink-0 items-center gap-0.5">
                    <button
                      onClick={(e) => {
                        e.stopPropagation()
                        onSoloTrack(trk)
                      }}
                      title={isSolo ? 'Stop solo' : 'Solo play this clip'}
                      className={`rounded-md p-1 text-[10px] font-bold ${
                        isSolo
                          ? 'bg-sky-600 text-white'
                          : 'text-slate-500 hover:bg-slate-200 dark:hover:bg-slate-700'
                      }`}
                    >
                      {isSolo ? <Square className="h-3 w-3" /> : <Play className="h-3 w-3" />}
                    </button>
                    <button
                      onClick={(e) => {
                        e.stopPropagation()
                        onUpdateTrack(trk.id, { muted: !trk.muted })
                      }}
                      title={trk.muted ? 'Unmute track' : 'Mute track'}
                      className={`rounded-md p-1 ${
                        trk.muted
                          ? 'bg-rose-100 text-rose-600 dark:bg-rose-950/70 dark:text-rose-400'
                          : 'text-slate-500 hover:bg-slate-200 dark:hover:bg-slate-700'
                      }`}
                    >
                      {trk.muted ? <VolumeX className="h-3 w-3" /> : <Volume2 className="h-3 w-3" />}
                    </button>
                    <button
                      onClick={(e) => {
                        e.stopPropagation()
                        onEditInTrimmer(trk)
                      }}
                      title="Open in full Waveform Editor (EQ, Speed, Pitch)"
                      className="rounded-md p-1 text-indigo-600 hover:bg-indigo-100 dark:text-indigo-400 dark:hover:bg-indigo-950/60"
                    >
                      <SlidersHorizontal className="h-3 w-3" />
                    </button>
                    <button
                      onClick={(e) => {
                        e.stopPropagation()
                        onDeleteTrack(trk.id)
                      }}
                      title="Remove track"
                      className="rounded-md p-1 text-rose-500 hover:bg-rose-100 dark:hover:bg-rose-950/60"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                </div>

                {/* Live Volume Slider (changes volume immediately during playback!) */}
                <div className="flex items-center gap-2">
                  <input
                    type="range"
                    min={0}
                    max={1.5}
                    step={0.05}
                    value={trk.muted ? 0 : trk.volume}
                    onClick={(e) => e.stopPropagation()}
                    onChange={(e) => {
                      const val = Number(e.target.value)
                      onUpdateTrack(trk.id, { volume: val, muted: val <= 0.001 })
                    }}
                    className="h-1.5 flex-1 accent-sky-600"
                  />
                  <span className="w-9 text-right font-mono text-[10px] font-bold text-slate-600 dark:text-slate-300">
                    {trk.muted ? '0%' : `${Math.round(trk.volume * 100)}%`}
                  </span>
                </div>

                {/* Quick 1-click volume automation presets */}
                <div className="flex items-center gap-1">
                  <button
                    onClick={(e) => {
                      e.stopPropagation()
                      applyCurvePreset(trk, 'fade-in')
                    }}
                    className="rounded bg-slate-200/80 px-1.5 py-0.5 text-[9px] font-semibold text-slate-700 hover:bg-amber-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-amber-900/60"
                  >
                    Fade In
                  </button>
                  <button
                    onClick={(e) => {
                      e.stopPropagation()
                      applyCurvePreset(trk, 'duck')
                    }}
                    className="rounded bg-slate-200/80 px-1.5 py-0.5 text-[9px] font-semibold text-slate-700 hover:bg-amber-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-amber-900/60"
                  >
                    Duck Mid
                  </button>
                  <button
                    onClick={(e) => {
                      e.stopPropagation()
                      applyCurvePreset(trk, 'fade-out')
                    }}
                    className="rounded bg-slate-200/80 px-1.5 py-0.5 text-[9px] font-semibold text-slate-700 hover:bg-amber-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-amber-900/60"
                  >
                    Fade Out
                  </button>
                  <button
                    onClick={(e) => {
                      e.stopPropagation()
                      applyCurvePreset(trk, 'flat')
                    }}
                    className="rounded bg-slate-200/80 px-1.5 py-0.5 text-[9px] font-semibold text-slate-700 hover:bg-slate-300 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
                  >
                    Flat
                  </button>
                </div>
              </div>
            )
          })}
        </div>

        {/* Right Scrollable Timeline Lanes & Ruler */}
        <div ref={timelineScrollRef} className="relative flex-1 overflow-x-auto">
          <div ref={lanesAreaRef} style={{ width: `${timelineWidthPx}px` }} className="relative">
            {/* Clickable / Draggable Time Ruler */}
            <div
              onPointerDown={(e) => {
                try {
                  e.currentTarget.setPointerCapture(e.pointerId)
                } catch {
                  // ignore
                }
                const sec = clientXToTimelineSec(e.clientX)
                lastPlayheadRef.current = sec
                setDragInfo({ type: 'playhead' })
                onSeek(sec, false)
              }}
              className="relative h-8 cursor-pointer border-b border-slate-200 bg-slate-100/80 touch-none dark:border-slate-800 dark:bg-slate-900/80"
            >
              {rulerTicks.map((s) => (
                <div
                  key={s}
                  style={{ left: `${s * pxPerSec}px` }}
                  className="pointer-events-none absolute inset-y-0 flex flex-col justify-end border-l border-slate-300/80 pl-1 pb-1 dark:border-slate-700"
                >
                  <span className="font-mono text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                    {formatAudioTime(s).replace(/\.0$/, '')}
                  </span>
                </div>
              ))}
            </div>

            {/* Track Lanes */}
            {tracks.map((trk, idx) => {
              const palette = TRACK_COLORS[idx % TRACK_COLORS.length]
              const clipDur = Math.max(0.2, trk.trimEndSec - trk.trimStartSec)
              const clipLeftPx = trk.startOffsetSec * pxPerSec
              const clipWidthPx = Math.max(24, clipDur * pxPerSec)
              const isSelected = selectedTrackId === trk.id

              // Slice peaks matching [trimStartSec, trimEndSec]
              const startIdx = Math.floor((trk.trimStartSec / Math.max(0.01, trk.buffer.duration)) * trk.peaks.length)
              const endIdx = Math.max(
                startIdx + 1,
                Math.ceil((trk.trimEndSec / Math.max(0.01, trk.buffer.duration)) * trk.peaks.length),
              )
              const visiblePeaks = trk.peaks.slice(startIdx, endIdx)

              // Build SVG polyline points for volume automation curve
              const pts =
                trk.volumePoints.length >= 2
                  ? trk.volumePoints
                  : [
                      { timeSec: 0, gain: 1 },
                      { timeSec: clipDur, gain: 1 },
                    ]
              const svgPoints = pts
                .map((p) => {
                  const x = Math.max(0, Math.min(clipWidthPx, (p.timeSec / Math.max(0.01, clipDur)) * clipWidthPx))
                  const y = gainToY(p.gain, LANE_H)
                  return `${x.toFixed(1)},${y.toFixed(1)}`
                })
                .join(' ')

              return (
                <div
                  key={trk.id}
                  style={{ height: `${LANE_H + 16}px` }}
                  className="relative border-b border-slate-200/80 bg-[linear-gradient(90deg,rgba(148,163,184,0.08)_1px,transparent_1px)] bg-[length:120px_100%] py-2 dark:border-slate-800/80"
                >
                  {/* Draggable & Trimmable Audio Clip Block */}
                  <div
                    onPointerDown={(e) => {
                      e.stopPropagation()
                      onSelectTrack(trk.id)
                      if (curveMode) {
                        const rect = e.currentTarget.getBoundingClientRect()
                        const localX = Math.max(0, Math.min(clipWidthPx, e.clientX - rect.left))
                        const localY = Math.max(0, Math.min(LANE_H, e.clientY - rect.top))
                        const timeSec = Math.max(0, Math.min(clipDur, Math.round((localX / pxPerSec) * 10) / 10))
                        const gain = yToGain(localY, LANE_H)
                        const nextPts = [...pts, { timeSec, gain }].sort((a, b) => a.timeSec - b.timeSec)
                        onUpdateTrack(trk.id, { volumePoints: nextPts })
                        return
                      }
                      try {
                        e.currentTarget.setPointerCapture(e.pointerId)
                      } catch {
                        // ignore
                      }
                      setDragInfo({
                        type: 'move',
                        trackId: trk.id,
                        startX: e.clientX,
                        origOffset: trk.startOffsetSec,
                      })
                    }}
                    style={{
                      left: `${clipLeftPx}px`,
                      width: `${clipWidthPx}px`,
                      height: `${LANE_H}px`,
                    }}
                    className={`absolute top-2 overflow-hidden rounded-xl border-2 transition-shadow touch-none ${
                      palette.bg
                    } ${palette.border} ${
                      trk.muted ? 'opacity-40 grayscale' : ''
                    } ${isSelected ? 'ring-2 ring-sky-400/80 shadow-md' : ''} ${
                      curveMode ? 'cursor-crosshair' : 'cursor-grab active:cursor-grabbing'
                    }`}
                  >
                    {/* Waveform Bars */}
                    <div className="pointer-events-none flex h-full w-full items-center gap-[1px] px-1">
                      {visiblePeaks.map((pk, pIdx) => (
                        <div
                          key={pIdx}
                          className={`flex-1 rounded-full ${palette.bar}`}
                          style={{ height: `${Math.max(10, Math.round(pk * 82))}%` }}
                        />
                      ))}
                    </div>

                    {/* Clip Timing Tag */}
                    <div className="pointer-events-none absolute top-1 left-2 rounded bg-slate-900/70 px-1.5 py-0.5 font-mono text-[9px] font-bold text-white">
                      {formatAudioTime(trk.startOffsetSec)} -&gt; {formatAudioTime(trk.startOffsetSec + clipDur)}
                    </div>

                    {/* Volume Automation Curve SVG Overlay */}
                    <svg
                      width={clipWidthPx}
                      height={LANE_H}
                      className="pointer-events-none absolute inset-0"
                    >
                      {/* 100% baseline guide */}
                      <line
                        x1={0}
                        y1={gainToY(1, LANE_H)}
                        x2={clipWidthPx}
                        y2={gainToY(1, LANE_H)}
                        stroke="rgba(255,255,255,0.28)"
                        strokeDasharray="4 4"
                        strokeWidth={1}
                      />
                      <polyline
                        fill="none"
                        stroke="#f59e0b"
                        strokeWidth={curveMode ? 2.5 : 1.75}
                        strokeLinejoin="round"
                        points={svgPoints}
                      />
                    </svg>

                    {/* Draggable Volume Keyframe Dots (active in Curve Mode) */}
                    {curveMode &&
                      pts.map((pt, pIdx) => {
                        const x = Math.max(4, Math.min(clipWidthPx - 4, (pt.timeSec / Math.max(0.01, clipDur)) * clipWidthPx))
                        const y = gainToY(pt.gain, LANE_H)
                        return (
                          <div
                            key={pIdx}
                            title={`${formatAudioTime(trk.startOffsetSec + pt.timeSec)} • ${Math.round(pt.gain * 100)}% (drag to move, double-click to remove)`}
                            onPointerDown={(e) => {
                              e.stopPropagation()
                              const clipRect = e.currentTarget.parentElement!.getBoundingClientRect()
                              try {
                                e.currentTarget.setPointerCapture(e.pointerId)
                              } catch {
                                // ignore
                              }
                              setDragInfo({
                                type: 'point',
                                trackId: trk.id,
                                pointIdx: pIdx,
                                clipLeftPx: clipRect.left,
                                clipDur,
                                laneTopPx: clipRect.top,
                              })
                            }}
                            onDoubleClick={(e) => {
                              e.stopPropagation()
                              if (pIdx === 0 || pIdx === pts.length - 1 || pts.length <= 2) return
                              onUpdateTrack(trk.id, {
                                volumePoints: pts.filter((_, i) => i !== pIdx),
                              })
                            }}
                            style={{ left: `${x}px`, top: `${y}px` }}
                            className="absolute z-20 -ml-2 -mt-2 h-4 w-4 cursor-ns-resize rounded-full border-2 border-white bg-amber-500 shadow-md transition-transform hover:scale-125"
                          />
                        )
                      })}

                    {/* Left & Right Visual Trim Handles (in Arrange Mode) */}
                    {!curveMode && (
                      <>
                        <div
                          onPointerDown={(e) => {
                            e.stopPropagation()
                            onSelectTrack(trk.id)
                            try {
                              e.currentTarget.setPointerCapture(e.pointerId)
                            } catch {
                              // ignore
                            }
                            setDragInfo({
                              type: 'trim-left',
                              trackId: trk.id,
                              startX: e.clientX,
                              origTrimStart: trk.trimStartSec,
                              origOffset: trk.startOffsetSec,
                              trimEnd: trk.trimEndSec,
                            })
                          }}
                          title="Drag to trim clip start (IN)"
                          className="absolute inset-y-0 left-0 z-10 w-2.5 cursor-ew-resize bg-slate-900/20 hover:bg-indigo-500/70"
                        />
                        <div
                          onPointerDown={(e) => {
                            e.stopPropagation()
                            onSelectTrack(trk.id)
                            try {
                              e.currentTarget.setPointerCapture(e.pointerId)
                            } catch {
                              // ignore
                            }
                            setDragInfo({
                              type: 'trim-right',
                              trackId: trk.id,
                              startX: e.clientX,
                              origTrimEnd: trk.trimEndSec,
                              trimStart: trk.trimStartSec,
                              maxDur: trk.buffer.duration,
                            })
                          }}
                          title="Drag to trim clip end (OUT)"
                          className="absolute inset-y-0 right-0 z-10 w-2.5 cursor-ew-resize bg-slate-900/20 hover:bg-rose-500/70"
                        />
                      </>
                    )}
                  </div>
                </div>
              )
            })}

            {/* Full-Height Shared Draggable Playhead Needle */}
            <div
              onPointerDown={(e) => {
                e.stopPropagation()
                try {
                  e.currentTarget.setPointerCapture(e.pointerId)
                } catch {
                  // ignore
                }
                lastPlayheadRef.current = playheadSec
                setDragInfo({ type: 'playhead' })
              }}
              style={{ left: `${playheadSec * pxPerSec}px` }}
              title="Drag playhead needle to scrub timeline"
              className="absolute inset-y-0 z-30 -ml-2.5 flex w-5 cursor-grab flex-col items-center touch-none active:cursor-grabbing"
            >
              <div className="h-3.5 w-3.5 rounded-b-md bg-sky-500 shadow-sm" />
              <div className="w-0.5 flex-1 bg-sky-500 shadow-[0_0_8px_rgba(14,165,233,0.9)]" />
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
