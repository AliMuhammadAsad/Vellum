'use client'

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { motion } from 'framer-motion'
import {
  AudioLines,
  Download,
  FileAudio,
  Film,
  Layers,
  Loader2,
  Mic,
  Pause,
  Play,
  Redo2,
  Repeat,
  RotateCcw,
  Scissors,
  Sliders,
  Square,
  Tag,
  Trash2,
  Undo2,
  Volume2,
  X,
} from 'lucide-react'
import { AudioWaveformCanvas } from '../components/AudioWaveformCanvas'
import { DropZone } from '../components/DropZone'
import { MultiTrackTimeline, type TimelineTrackItem } from '../components/MultiTrackTimeline'
import type { HandoffPayload } from '../types/studio'
import {
  ACCEPTED_AUDIO_EXTENSIONS,
  computeWaveformPeaks,
  cutAudioBuffer,
  decodeAudioFile,
  DEFAULT_AUDIO_EFFECTS,
  encodeAudioBufferToMp3,
  encodeAudioBufferToWav,
  EQ_BANDS,
  EQ_PRESETS,
  formatAudioTime,
  isVideoMediaFile,
  mixAudioTracks,
  normalizeAudioBuffer,
  removeSilenceFromBuffer,
  renderProcessedAudioBuffer,
  reverseAudioBuffer,
  scheduleTrackVolumeCurve,
  trimAudioBuffer,
  type AudioEffectsState,
  type AudioId3Tags,
  type AudioOutputFormat,
} from '../utils/audioEngine'
import { downloadBlob, formatBytes, stripExtension, uid } from '../utils/formatters'
import { generateSampleAudioFile } from '../utils/sampleGenerator'

interface AudioStudioProps {
  handoff?: HandoffPayload | null
  onConsumeHandoff: () => void
  onDirtyChange?: (dirty: boolean) => void
  notify: (type: 'success' | 'error' | 'info', title: string, description?: string) => void
}

type AudioTab = 'edit' | 'convert' | 'join' | 'record'

export const AudioStudio: React.FC<AudioStudioProps> = ({
  handoff,
  onConsumeHandoff,
  onDirtyChange,
  notify,
}) => {
  const [tab, setTab] = useState<AudioTab>('edit')
  const [busy, setBusy] = useState(false)

  // ---------- 1. WAVEFORM EDITOR STATE ----------
  const [sourceFile, setSourceFile] = useState<File | null>(null)
  const [audioBuffer, setAudioBuffer] = useState<AudioBuffer | null>(null)
  const [undoStack, setUndoStack] = useState<AudioBuffer[]>([])
  const [redoStack, setRedoStack] = useState<AudioBuffer[]>([])
  const [startSec, setStartSec] = useState(0)
  const [endSec, setEndSec] = useState(0)
  const [currentTime, setCurrentTime] = useState(0)
  const [isPlaying, setIsPlaying] = useState(false)
  const [loopSelection, setLoopSelection] = useState(false)
  const [effects, setEffects] = useState<AudioEffectsState>(DEFAULT_AUDIO_EFFECTS)
  const [activeEqPreset, setActiveEqPreset] = useState('flat')
  const [showFineEq, setShowFineEq] = useState(false)
  const [showId3, setShowId3] = useState(false)
  const [id3Tags, setId3Tags] = useState<AudioId3Tags>({})
  const [coverPreviewUrl, setCoverPreviewUrl] = useState<string>('')

  // Export settings
  const [outputName, setOutputName] = useState('')
  const [outputFormat, setOutputFormat] = useState<AudioOutputFormat>('mp3')
  const [bitrateKbps, setBitrateKbps] = useState(192)
  const [sampleRate, setSampleRate] = useState<number>(44100)
  const [channels, setChannels] = useState<1 | 2>(2)
  const [lastExportBytes, setLastExportBytes] = useState<number | null>(null)

  // Live playback refs (real-time preview of Volume, Speed, Pitch, and EQ!)
  const playCtxRef = useRef<AudioContext | null>(null)
  const playSourceRef = useRef<AudioBufferSourceNode | null>(null)
  const playGainRef = useRef<GainNode | null>(null)
  const playFiltersRef = useRef<BiquadFilterNode[]>([])
  const playOffsetRef = useRef(0)
  const playStartedAtRef = useRef(0)
  const playRafRef = useRef<number>(0)

  // ---------- 2. CONVERT / EXTRACT STATE ----------
  const [convFile, setConvFile] = useState<File | null>(null)
  const [convBuffer, setConvBuffer] = useState<AudioBuffer | null>(null)
  const [convFormat, setConvFormat] = useState<AudioOutputFormat>('mp3')
  const [convBitrate, setConvBitrate] = useState(192)
  const [convSampleRate, setConvSampleRate] = useState(44100)
  const [convChannels, setConvChannels] = useState<1 | 2>(2)
  const [convName, setConvName] = useState('')
  const [convResultBytes, setConvResultBytes] = useState<number | null>(null)

  // ---------- 3. MULTI-TRACK TIMELINE MIXER STATE ----------
  const [joinTracks, setJoinTracks] = useState<TimelineTrackItem[]>([])
  const [selectedMixerTrackId, setSelectedMixerTrackId] = useState<string | null>(null)
  const [joinFormat, setJoinFormat] = useState<AudioOutputFormat>('mp3')
  const [joinName, setJoinName] = useState('vellum_mixed_audio')
  const [editingMixerTrackId, setEditingMixerTrackId] = useState<string | null>(null)
  const [mixerPlayingId, setMixerPlayingId] = useState<string | null>(null) // 'all' or solo track id
  const [mixerPlaySec, setMixerPlaySec] = useState(0)
  const mixerCtxRef = useRef<AudioContext | null>(null)
  const mixerSourcesRef = useRef<AudioBufferSourceNode[]>([])
  const mixerMasterGainsRef = useRef<Map<string, GainNode>>(new Map())
  const mixerRafRef = useRef<number>(0)

  // ---------- 4. MIC RECORDER STATE ----------
  const [recording, setRecording] = useState(false)
  const [recSeconds, setRecSeconds] = useState(0)
  const [recBlob, setRecBlob] = useState<Blob | null>(null)
  const [recUrl, setRecUrl] = useState<string>('')
  const mediaRecRef = useRef<MediaRecorder | null>(null)
  const recStreamRef = useRef<MediaStream | null>(null)
  const recChunksRef = useRef<Blob[]>([])
  const recTimerRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const recMeterCanvasRef = useRef<HTMLCanvasElement>(null)
  const recAnalyserCtxRef = useRef<AudioContext | null>(null)
  const recMeterRafRef = useRef<number>(0)
  const recStartingRef = useRef(false)
  const isMountedRef = useRef(true)

  useEffect(() => {
    onDirtyChange?.(!!audioBuffer || joinTracks.length > 0 || !!recBlob)
  }, [audioBuffer, joinTracks.length, recBlob, onDirtyChange])

  const peaks = useMemo(
    () => (audioBuffer ? computeWaveformPeaks(audioBuffer, 180) : []),
    [audioBuffer],
  )

  const stopPlayback = useCallback(() => {
    cancelAnimationFrame(playRafRef.current)
    if (playSourceRef.current) {
      try {
        playSourceRef.current.onended = null
        playSourceRef.current.stop()
        playSourceRef.current.disconnect()
      } catch {
        // ignore already stopped
      }
      playSourceRef.current = null
    }
    if (playCtxRef.current) {
      void playCtxRef.current.close().catch(() => {})
      playCtxRef.current = null
    }
    playGainRef.current = null
    playFiltersRef.current = []
    setIsPlaying(false)
  }, [])

  const pauseMixerPlayback = useCallback(() => {
    cancelAnimationFrame(mixerRafRef.current)
    for (const s of mixerSourcesRef.current) {
      try {
        s.onended = null
        s.stop()
        s.disconnect()
      } catch {
        // ignore
      }
    }
    mixerSourcesRef.current = []
    mixerMasterGainsRef.current.clear()
    if (mixerCtxRef.current) {
      void mixerCtxRef.current.close().catch(() => {})
      mixerCtxRef.current = null
    }
    setMixerPlayingId(null)
  }, [])

  const stopMixerPlayback = useCallback(() => {
    pauseMixerPlayback()
    setMixerPlaySec(0)
  }, [pauseMixerPlayback])

  // Real-time live Volume & Mute updates while the multi-track timeline or solo track is playing!
  useEffect(() => {
    const ctx = mixerCtxRef.current
    if (!ctx || !mixerPlayingId) return
    const activeCount = joinTracks.filter((t) => !t.muted && t.volume > 0.001).length
    const liveScale = mixerPlayingId === 'all' && activeCount > 1 ? Math.min(1, 1.35 / activeCount) : 1
    for (const trk of joinTracks) {
      const masterGain = mixerMasterGainsRef.current.get(trk.id)
      if (masterGain) {
        const target = trk.muted ? 0 : Math.max(0, trk.volume) * liveScale
        masterGain.gain.setTargetAtTime(target, ctx.currentTime, 0.02)
      }
    }
  }, [joinTracks, mixerPlayingId])

  // Cleanup on unmount
  useEffect(() => {
    isMountedRef.current = true
    return () => {
      isMountedRef.current = false
      stopPlayback()
      stopMixerPlayback()
      cancelAnimationFrame(recMeterRafRef.current)
      if (recTimerRef.current) clearInterval(recTimerRef.current)
      if (mediaRecRef.current) {
        mediaRecRef.current.onstop = null
        mediaRecRef.current.ondataavailable = null
        if (mediaRecRef.current.state !== 'inactive') {
          try {
            mediaRecRef.current.stop()
          } catch {
            // ignore
          }
        }
        mediaRecRef.current = null
      }
      if (recStreamRef.current) {
        recStreamRef.current.getTracks().forEach((t) => t.stop())
        recStreamRef.current = null
      }
      if (recAnalyserCtxRef.current) {
        void recAnalyserCtxRef.current.close().catch(() => {})
        recAnalyserCtxRef.current = null
      }
    }
  }, [stopPlayback, stopMixerPlayback])

  useEffect(() => {
    return () => {
      if (recUrl) URL.revokeObjectURL(recUrl)
    }
  }, [recUrl])

  useEffect(() => {
    return () => {
      if (coverPreviewUrl) URL.revokeObjectURL(coverPreviewUrl)
    }
  }, [coverPreviewUrl])

  // Real-time update of Volume, Speed/Pitch, and EQ while playing!
  useEffect(() => {
    if (!isPlaying) return
    if (playGainRef.current) {
      playGainRef.current.gain.value = effects.volume
    }
    if (playSourceRef.current) {
      const rate = Math.max(0.25, Math.min(4, effects.speed * Math.pow(2, effects.pitchSemitones / 12)))
      playSourceRef.current.playbackRate.value = rate
    }
    playFiltersRef.current.forEach((f, idx) => {
      f.gain.value = effects.eqGains[idx] ?? 0
    })
  }, [isPlaying, effects])

  const startPlayback = useCallback(
    (fromSec?: number) => {
      if (!audioBuffer) return
      stopPlayback()

      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
      const ctx = new AudioCtx()
      playCtxRef.current = ctx

      const src = ctx.createBufferSource()
      src.buffer = audioBuffer
      const rate = Math.max(0.25, Math.min(4, effects.speed * Math.pow(2, effects.pitchSemitones / 12)))
      src.playbackRate.value = rate

      const filters: BiquadFilterNode[] = []
      let node: AudioNode = src
      EQ_BANDS.forEach((band, idx) => {
        const f = ctx.createBiquadFilter()
        f.type = band.type
        f.frequency.value = band.freq
        f.Q.value = 1.1
        f.gain.value = effects.eqGains[idx] ?? 0
        node.connect(f)
        node = f
        filters.push(f)
      })
      playFiltersRef.current = filters

      const gain = ctx.createGain()
      gain.gain.value = effects.volume
      node.connect(gain)
      gain.connect(ctx.destination)
      playGainRef.current = gain
      playSourceRef.current = src

      const startAt =
        fromSec !== undefined
          ? Math.max(0, Math.min(audioBuffer.duration - 0.05, fromSec))
          : currentTime >= endSec - 0.05 || currentTime < startSec
            ? startSec
            : currentTime

      const playDur = Math.max(0.05, endSec - startAt)
      if (loopSelection) {
        src.loop = true
        src.loopStart = startSec
        src.loopEnd = Math.max(startSec + 0.1, endSec)
        src.start(0, startAt)
      } else {
        src.start(0, startAt, playDur)
      }

      playOffsetRef.current = startAt
      playStartedAtRef.current = ctx.currentTime
      setIsPlaying(true)

      src.onended = () => {
        if (playSourceRef.current === src) {
          stopPlayback()
          setCurrentTime(startSec)
        }
      }

      const tick = () => {
        if (!playCtxRef.current || !playSourceRef.current) return
        const curRate = playSourceRef.current.playbackRate.value
        const elapsed = (playCtxRef.current.currentTime - playStartedAtRef.current) * curRate
        let pos = playOffsetRef.current + elapsed
        if (loopSelection && endSec > startSec) {
          pos = startSec + ((pos - startSec) % (endSec - startSec))
        } else if (pos >= endSec) {
          setCurrentTime(endSec)
          return
        }
        setCurrentTime(pos)
        playRafRef.current = requestAnimationFrame(tick)
      }
      playRafRef.current = requestAnimationFrame(tick)
    },
    [audioBuffer, currentTime, startSec, endSec, loopSelection, effects, stopPlayback],
  )

  const loadIntoEditor = useCallback(
    async (file: File) => {
      stopPlayback()
      setBusy(true)
      try {
        const decoded = await decodeAudioFile(file)
        setSourceFile(file)
        setAudioBuffer(decoded)
        setUndoStack([])
        setRedoStack([])
        setStartSec(0)
        setEndSec(decoded.duration)
        setCurrentTime(0)
        setEffects(DEFAULT_AUDIO_EFFECTS)
        setActiveEqPreset('flat')
        setOutputName(`${stripExtension(file.name)}_edited`)
        setSampleRate(decoded.sampleRate === 48000 ? 48000 : 44100)
        setChannels(decoded.numberOfChannels >= 2 ? 2 : 1)
        setLastExportBytes(null)
        setId3Tags((prev) => ({ ...prev, title: stripExtension(file.name) }))
        setTab('edit')
        notify(
          'success',
          isVideoMediaFile(file) ? `Extracted audio from ${file.name}` : `Loaded ${file.name}`,
          `${formatAudioTime(decoded.duration)} • ${decoded.sampleRate} Hz • ${decoded.numberOfChannels === 2 ? 'Stereo' : 'Mono'}`,
        )
      } catch (e) {
        notify('error', 'Could not open audio file', String(e))
      } finally {
        setBusy(false)
      }
    },
    [notify, stopPlayback],
  )

  const openBufferInEditor = useCallback(
    (buf: AudioBuffer, name: string) => {
      stopPlayback()
      const pseudoFile = new File([], `${name}.wav`, { type: 'audio/wav' })
      setSourceFile(pseudoFile)
      setAudioBuffer(buf)
      setUndoStack([])
      setRedoStack([])
      setStartSec(0)
      setEndSec(buf.duration)
      setCurrentTime(0)
      setEffects(DEFAULT_AUDIO_EFFECTS)
      setActiveEqPreset('flat')
      setOutputName(name)
      setLastExportBytes(null)
      setTab('edit')
    },
    [stopPlayback],
  )

  useEffect(() => {
    if (!handoff?.file) return
    const f = handoff.file
    queueMicrotask(() => {
      void loadIntoEditor(f)
      onConsumeHandoff()
    })
  }, [handoff, loadIntoEditor, onConsumeHandoff])

  const trimStackByMemory = (stack: AudioBuffer[]): AudioBuffer[] => {
    const MAX_UNDO_BYTES = 150 * 1024 * 1024 // 150 MB undo budget
    let total = 0
    const kept: AudioBuffer[] = []
    for (let i = stack.length - 1; i >= 0; i--) {
      const b = stack[i]
      const bytes = b.length * b.numberOfChannels * 4
      if (kept.length > 0 && total + bytes > MAX_UNDO_BYTES) break
      kept.unshift(b)
      total += bytes
    }
    return kept
  }

  const commitBufferEdit = (nextBuf: AudioBuffer, successMsg: string) => {
    if (!audioBuffer) return
    stopPlayback()
    setUndoStack((prev) => trimStackByMemory([...prev, audioBuffer]))
    setRedoStack([])
    setAudioBuffer(nextBuf)
    setStartSec(0)
    setEndSec(nextBuf.duration)
    setCurrentTime(0)
    notify('success', successMsg)
  }

  const undoEdit = useCallback(() => {
    if (!audioBuffer || !undoStack.length) return
    stopPlayback()
    const prev = undoStack[undoStack.length - 1]
    setUndoStack((s) => s.slice(0, -1))
    setRedoStack((r) => trimStackByMemory([...r, audioBuffer]))
    setAudioBuffer(prev)
    setStartSec(0)
    setEndSec(prev.duration)
    setCurrentTime(0)
  }, [audioBuffer, undoStack, stopPlayback])

  const redoEdit = useCallback(() => {
    if (!audioBuffer || !redoStack.length) return
    stopPlayback()
    const next = redoStack[redoStack.length - 1]
    setRedoStack((r) => r.slice(0, -1))
    setUndoStack((u) => trimStackByMemory([...u, audioBuffer]))
    setAudioBuffer(next)
    setStartSec(0)
    setEndSec(next.duration)
    setCurrentTime(0)
  }, [audioBuffer, redoStack, stopPlayback])

  // Keyboard shortcuts (Space = Play/Pause, Ctrl+Z / Ctrl+Y = Undo/Redo)
  useEffect(() => {
    if (tab !== 'edit' || !audioBuffer) return
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return
      if (e.code === 'Space') {
        e.preventDefault()
        if (isPlaying) stopPlayback()
        else startPlayback()
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        e.preventDefault()
        undoEdit()
      } else if (
        (e.ctrlKey || e.metaKey) &&
        (e.key.toLowerCase() === 'y' || (e.key.toLowerCase() === 'z' && e.shiftKey))
      ) {
        e.preventDefault()
        redoEdit()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [tab, audioBuffer, isPlaying, startPlayback, stopPlayback, undoEdit, redoEdit])

  const handleTrimKeep = () => {
    if (!audioBuffer) return
    const trimmed = trimAudioBuffer(audioBuffer, startSec, endSec)
    commitBufferEdit(trimmed, `Trimmed to ${formatAudioTime(trimmed.duration)}`)
  }

  const handleCutRemove = () => {
    if (!audioBuffer) return
    try {
      const cut = cutAudioBuffer(audioBuffer, startSec, endSec)
      commitBufferEdit(cut, `Removed selection (now ${formatAudioTime(cut.duration)})`)
    } catch (e) {
      notify('error', 'Cannot cut selection', String(e))
    }
  }

  const handleNormalize = () => {
    if (!audioBuffer) return
    const norm = normalizeAudioBuffer(audioBuffer)
    commitBufferEdit(norm, 'Audio volume leveled & normalized')
  }

  const handleReverse = () => {
    if (!audioBuffer) return
    const rev = reverseAudioBuffer(audioBuffer)
    commitBufferEdit(rev, 'Audio reversed!')
  }

  const handleRemoveSilence = () => {
    if (!audioBuffer) return
    const { buffer: cleaned, removedSec } = removeSilenceFromBuffer(audioBuffer)
    if (removedSec < 0.05) {
      notify('info', 'No long silent pauses found', 'Your track already has minimal dead silence.')
      return
    }
    commitBufferEdit(cleaned, `Removed ${removedSec.toFixed(1)}s of dead silence`)
  }

  const applyRingtoneSelection = (maxSec: number) => {
    if (!audioBuffer) return
    const end = Math.min(audioBuffer.duration, startSec + maxSec)
    setEndSec(end)
    setEffects((e) => ({ ...e, fadeInSec: 0.5, fadeOutSec: 1.5 }))
    notify('info', `Selected ${Math.round(end - startSec)}s ringtone window`, 'Added smooth fade-in & fade-out.')
  }

  const exportEditedAudio = async () => {
    if (!audioBuffer) return
    setBusy(true)
    try {
      const processed = await renderProcessedAudioBuffer(audioBuffer, effects, {
        sampleRate,
        channels,
      })
      const blob =
        outputFormat === 'mp3'
          ? await encodeAudioBufferToMp3(processed, bitrateKbps, id3Tags)
          : encodeAudioBufferToWav(processed)
      setLastExportBytes(blob.size)
      const base = (outputName.trim() || 'vellum_audio').replace(/\.(mp3|wav)$/i, '')
      downloadBlob(blob, `${base}.${outputFormat}`)
      notify(
        'success',
        `Downloaded ${base}.${outputFormat}`,
        `${formatBytes(blob.size)} • ${formatAudioTime(processed.duration)}`,
      )
    } catch (e) {
      notify('error', 'Audio export failed', String(e))
    } finally {
      setBusy(false)
    }
  }

  // ---------- 2. CONVERT / VIDEO-TO-AUDIO HANDLERS ----------
  const loadConvertFile = async (file: File) => {
    setBusy(true)
    try {
      const decoded = await decodeAudioFile(file)
      setConvFile(file)
      setConvBuffer(decoded)
      setConvName(stripExtension(file.name))
      setConvResultBytes(null)
      notify(
        'success',
        isVideoMediaFile(file) ? 'Video audio track ready!' : `Loaded ${file.name}`,
        `${formatAudioTime(decoded.duration)} • ${decoded.sampleRate} Hz`,
      )
    } catch (e) {
      notify('error', 'Could not read audio track', String(e))
    } finally {
      setBusy(false)
    }
  }

  const runConvertExport = async () => {
    if (!convBuffer || !convFile) return
    setBusy(true)
    try {
      const rendered = await renderProcessedAudioBuffer(convBuffer, DEFAULT_AUDIO_EFFECTS, {
        sampleRate: convSampleRate,
        channels: convChannels,
      })
      const blob =
        convFormat === 'mp3'
          ? await encodeAudioBufferToMp3(rendered, convBitrate)
          : encodeAudioBufferToWav(rendered)
      setConvResultBytes(blob.size)
      const base = (convName.trim() || stripExtension(convFile.name)).replace(/\.(mp3|wav)$/i, '')
      downloadBlob(blob, `${base}.${convFormat}`)
      notify('success', `Converted to .${convFormat.toUpperCase()}`, formatBytes(blob.size))
    } catch (e) {
      notify('error', 'Conversion failed', String(e))
    } finally {
      setBusy(false)
    }
  }

  // ---------- 3. MULTI-TRACK TIMELINE MIXER HANDLERS ----------
  const addJoinFiles = async (files: File[]) => {
    setBusy(true)
    try {
      const MAX_MIXER_PCM_BYTES = 400 * 1024 * 1024 // 400 MB decoded PCM safety budget
      let usedPcmBytes = joinTracks.reduce(
        (sum, t) => sum + t.buffer.length * t.buffer.numberOfChannels * 4,
        0,
      )
      const added: TimelineTrackItem[] = []
      for (const f of files) {
        const buf = await decodeAudioFile(f)
        const trackBytes = buf.length * buf.numberOfChannels * 4
        if (usedPcmBytes + trackBytes > MAX_MIXER_PCM_BYTES) {
          throw new Error('Total decoded audio in the mixer exceeds the 400 MB safe browser memory limit.')
        }
        usedPcmBytes += trackBytes
        const dur = Number(buf.duration.toFixed(1))
        added.push({
          id: uid('trk'),
          file: f,
          buffer: buf,
          peaks: computeWaveformPeaks(buf, 120),
          startOffsetSec: 0,
          trimStartSec: 0,
          trimEndSec: dur,
          volume: 1,
          muted: false,
          volumePoints: [
            { timeSec: 0, gain: 1 },
            { timeSec: dur, gain: 1 },
          ],
        })
      }
      setJoinTracks((prev) => [...prev, ...added])
      if (added.length) setSelectedMixerTrackId(added[0].id)
      notify('success', `Added ${added.length} track(s) to Timeline Mixer`)
    } catch (e) {
      notify('error', 'Could not load audio track', String(e))
    } finally {
      setBusy(false)
    }
  }

  const updateMixerTrack = (id: string, patch: Partial<TimelineTrackItem>) => {
    setJoinTracks((prev) =>
      prev.map((t) => {
        if (t.id !== id) return t
        const next = { ...t, ...patch }
        // Keep volumePoints endpoint clamped to new clip duration when trimming
        if (patch.trimStartSec !== undefined || patch.trimEndSec !== undefined) {
          const newDur = Math.max(0.2, next.trimEndSec - next.trimStartSec)
          const clamped = next.volumePoints
            .filter((p) => p.timeSec <= newDur)
            .map((p, idx, arr) =>
              idx === arr.length - 1 ? { ...p, timeSec: newDur } : p,
            )
          next.volumePoints =
            clamped.length >= 2
              ? clamped
              : [
                  { timeSec: 0, gain: 1 },
                  { timeSec: newDur, gain: 1 },
                ]
        }
        return next
      }),
    )
  }

  const openMixerTrackInEditor = (trk: TimelineTrackItem) => {
    pauseMixerPlayback()
    setEditingMixerTrackId(trk.id)
    openBufferInEditor(trk.buffer, stripExtension(trk.file.name))
    setStartSec(Math.max(0, Math.min(trk.buffer.duration - 0.1, trk.trimStartSec)))
    setEndSec(Math.max(0.1, Math.min(trk.buffer.duration, trk.trimEndSec)))
    notify('info', `Editing "${trk.file.name}"`, 'Click "Save Back to Mixer" when done.')
  }

  const saveEditedTrackBackToMixer = async () => {
    if (!editingMixerTrackId || !audioBuffer) return
    setBusy(true)
    try {
      const rendered = await renderProcessedAudioBuffer(audioBuffer, effects)
      const trimmed =
        startSec > 0.05 || endSec < audioBuffer.duration - 0.05
          ? trimAudioBuffer(
              rendered,
              (startSec / Math.max(0.01, audioBuffer.duration)) * rendered.duration,
              (endSec / Math.max(0.01, audioBuffer.duration)) * rendered.duration,
            )
          : rendered
      const nextPeaks = computeWaveformPeaks(trimmed, 120)
      const nextDur = Number(trimmed.duration.toFixed(1))
      setJoinTracks((prev) =>
        prev.map((t) =>
          t.id === editingMixerTrackId
            ? {
                ...t,
                buffer: trimmed,
                peaks: nextPeaks,
                trimStartSec: 0,
                trimEndSec: nextDur,
                volumePoints: [
                  { timeSec: 0, gain: 1 },
                  { timeSec: nextDur, gain: 1 },
                ],
              }
            : t,
        ),
      )
      setEditingMixerTrackId(null)
      stopPlayback()
      setTab('join')
      notify('success', 'Updated track in Timeline Mixer!')
    } catch (e) {
      notify('error', 'Could not apply track edits', String(e))
    } finally {
      setBusy(false)
    }
  }

  const startTimelinePlayback = useCallback(
    (fromSec: number) => {
      if (!joinTracks.length) return
      stopPlayback()
      pauseMixerPlayback()

      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
      const ctx = new AudioCtx()
      mixerCtxRef.current = ctx

      const now = ctx.currentTime + 0.02
      const sources: AudioBufferSourceNode[] = []
      const activeCount = joinTracks.filter((t) => !t.muted && t.volume > 0.001).length
      const liveScale = activeCount > 1 ? Math.min(1, 1.35 / activeCount) : 1
      let totalDur = 0

      for (const trk of joinTracks) {
        const tStart = Math.max(0, Math.min(trk.buffer.duration - 0.05, trk.trimStartSec))
        const tEnd = Math.max(tStart + 0.05, Math.min(trk.buffer.duration, trk.trimEndSec))
        const clipDur = tEnd - tStart
        const clipStart = Math.max(0, trk.startOffsetSec)
        const clipEnd = clipStart + clipDur
        totalDur = Math.max(totalDur, clipEnd)

        if (clipEnd <= fromSec + 0.01) continue

        const delaySec = Math.max(0, clipStart - fromSec)
        const offsetInClip = Math.max(0, fromSec - clipStart)
        const remainingDur = Math.max(0.02, clipDur - offsetInClip)

        const src = ctx.createBufferSource()
        src.buffer = trk.buffer

        // Chain: source -> envelopeGain (volume curve over time) -> masterGain (real-time volume/mute slider)
        const envGain = ctx.createGain()
        scheduleTrackVolumeCurve(
          envGain.gain,
          now + delaySec,
          clipDur,
          offsetInClip,
          1,
          trk.volumePoints,
        )

        const masterGain = ctx.createGain()
        masterGain.gain.setValueAtTime(trk.muted ? 0 : Math.max(0, trk.volume) * liveScale, now)
        mixerMasterGainsRef.current.set(trk.id, masterGain)

        src.connect(envGain)
        envGain.connect(masterGain)
        masterGain.connect(ctx.destination)
        src.start(now + delaySec, tStart + offsetInClip, remainingDur)
        sources.push(src)
      }

      if (!sources.length) {
        void ctx.close().catch(() => {})
        mixerCtxRef.current = null
        setMixerPlaySec(0)
        return
      }

      mixerSourcesRef.current = sources
      setMixerPlayingId('all')

      const tick = () => {
        if (mixerCtxRef.current !== ctx) return
        const pos = fromSec + Math.max(0, ctx.currentTime - now)
        if (pos >= totalDur) {
          stopMixerPlayback()
          return
        }
        setMixerPlaySec(pos)
        mixerRafRef.current = requestAnimationFrame(tick)
      }
      mixerRafRef.current = requestAnimationFrame(tick)
    },
    [joinTracks, pauseMixerPlayback, stopMixerPlayback, stopPlayback],
  )

  const toggleTimelinePlayPause = () => {
    if (mixerPlayingId === 'all') {
      pauseMixerPlayback()
      return
    }
    const maxEnd = joinTracks.reduce(
      (acc, t) => Math.max(acc, t.startOffsetSec + Math.max(0.1, t.trimEndSec - t.trimStartSec)),
      0,
    )
    const startAt = mixerPlaySec >= maxEnd - 0.05 ? 0 : mixerPlaySec
    startTimelinePlayback(startAt)
  }

  const playSoloMixerTrack = (trk: TimelineTrackItem) => {
    if (mixerPlayingId === trk.id) {
      pauseMixerPlayback()
      return
    }
    stopPlayback()
    pauseMixerPlayback()

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
    const ctx = new AudioCtx()
    mixerCtxRef.current = ctx

    const tStart = Math.max(0, Math.min(trk.buffer.duration - 0.05, trk.trimStartSec))
    const tEnd = Math.max(tStart + 0.05, Math.min(trk.buffer.duration, trk.trimEndSec))
    const clipDur = tEnd - tStart
    const now = ctx.currentTime + 0.02

    const src = ctx.createBufferSource()
    src.buffer = trk.buffer
    const envGain = ctx.createGain()
    scheduleTrackVolumeCurve(envGain.gain, now, clipDur, 0, 1, trk.volumePoints)
    const masterGain = ctx.createGain()
    masterGain.gain.setValueAtTime(trk.muted ? 0 : trk.volume, now)
    mixerMasterGainsRef.current.set(trk.id, masterGain)

    src.connect(envGain)
    envGain.connect(masterGain)
    masterGain.connect(ctx.destination)
    src.start(now, tStart, clipDur)

    mixerSourcesRef.current = [src]
    setMixerPlayingId(trk.id)
    setMixerPlaySec(trk.startOffsetSec)

    src.onended = () => {
      if (mixerCtxRef.current === ctx) pauseMixerPlayback()
    }
    const tick = () => {
      if (mixerCtxRef.current !== ctx) return
      const elapsed = Math.max(0, ctx.currentTime - now)
      setMixerPlaySec(trk.startOffsetSec + Math.min(clipDur, elapsed))
      if (elapsed < clipDur) mixerRafRef.current = requestAnimationFrame(tick)
    }
    mixerRafRef.current = requestAnimationFrame(tick)
  }

  const handleSplitAtPlayhead = () => {
    const candidate =
      joinTracks.find((t) => {
        if (selectedMixerTrackId && t.id !== selectedMixerTrackId) return false
        const dur = t.trimEndSec - t.trimStartSec
        return mixerPlaySec > t.startOffsetSec + 0.25 && mixerPlaySec < t.startOffsetSec + dur - 0.25
      }) ||
      joinTracks.find((t) => {
        const dur = t.trimEndSec - t.trimStartSec
        return mixerPlaySec > t.startOffsetSec + 0.25 && mixerPlaySec < t.startOffsetSec + dur - 0.25
      })

    if (!candidate) {
      notify('info', 'Move the blue playhead inside a clip first', 'Then click Split at Playhead to cut it into two pieces.')
      return
    }

    const splitLocalSec = Number((mixerPlaySec - candidate.startOffsetSec).toFixed(1))
    const leftDur = splitLocalSec
    const rightDur = Number((candidate.trimEndSec - candidate.trimStartSec - splitLocalSec).toFixed(1))
    const splitSourceSec = Number((candidate.trimStartSec + splitLocalSec).toFixed(1))

    const leftTrack: TimelineTrackItem = {
      ...candidate,
      trimEndSec: splitSourceSec,
      volumePoints: [
        { timeSec: 0, gain: 1 },
        { timeSec: leftDur, gain: 1 },
      ],
    }
    const rightTrack: TimelineTrackItem = {
      ...candidate,
      id: uid('trk'),
      startOffsetSec: Number((candidate.startOffsetSec + splitLocalSec).toFixed(1)),
      trimStartSec: splitSourceSec,
      volumePoints: [
        { timeSec: 0, gain: 1 },
        { timeSec: rightDur, gain: 1 },
      ],
    }

    pauseMixerPlayback()
    setJoinTracks((prev) => {
      const idx = prev.findIndex((t) => t.id === candidate.id)
      if (idx === -1) return prev
      const next = [...prev]
      next.splice(idx, 1, leftTrack, rightTrack)
      return next
    })
    setSelectedMixerTrackId(rightTrack.id)
    notify('success', `Split "${candidate.file.name}" at ${formatAudioTime(mixerPlaySec)}`, 'Drag either piece left/right or delete one.')
  }

  const alignAllTracksZero = () => {
    pauseMixerPlayback()
    setJoinTracks((prev) => prev.map((t) => ({ ...t, startOffsetSec: 0 })))
    notify('info', 'Stacked all tracks at 0:00 for simultaneous remixing')
  }

  const chainTracksEndToEnd = () => {
    pauseMixerPlayback()
    setJoinTracks((prev) => {
      let cursor = 0
      return prev.map((t) => {
        const dur = Math.max(0.2, t.trimEndSec - t.trimStartSec)
        const next = { ...t, startOffsetSec: Number(cursor.toFixed(1)) }
        cursor += dur
        return next
      })
    })
    notify('info', 'Chained all tracks back-to-back end-to-end')
  }

  const runJoinTracks = async (openInEditorAfter = false) => {
    if (!joinTracks.length) {
      notify('info', 'Add at least 1 track to export')
      return
    }
    pauseMixerPlayback()
    setBusy(true)
    try {
      const combined = await mixAudioTracks(
        joinTracks.map((t) => ({
          buffer: t.buffer,
          startOffsetSec: t.startOffsetSec,
          trimStartSec: t.trimStartSec,
          trimEndSec: t.trimEndSec,
          volume: t.volume,
          muted: t.muted,
          volumePoints: t.volumePoints,
        })),
      )

      if (openInEditorAfter) {
        setEditingMixerTrackId(null)
        openBufferInEditor(combined, joinName.trim() || 'remixed_audio')
        notify('success', 'Opened mixed audio in Waveform Editor!')
        return
      }
      const blob =
        joinFormat === 'mp3'
          ? await encodeAudioBufferToMp3(combined, 192)
          : encodeAudioBufferToWav(combined)
      const base = (joinName.trim() || 'vellum_remix').replace(/\.(mp3|wav)$/i, '')
      downloadBlob(blob, `${base}.${joinFormat}`)
      notify(
        'success',
        `Exported ${base}.${joinFormat}!`,
        `${formatAudioTime(combined.duration)} • ${formatBytes(blob.size)}`,
      )
    } catch (e) {
      notify('error', 'Could not mix tracks', String(e))
    } finally {
      setBusy(false)
    }
  }

  // ---------- 4. MIC RECORDER HANDLERS ----------
  const startRecording = async () => {
    if (recording || recStreamRef.current || recStartingRef.current) return
    recStartingRef.current = true
    let stream: MediaStream | null = null
    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        notify('error', 'Microphone unavailable', 'Your browser does not allow microphone recording here.')
        return
      }
      stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      if (!isMountedRef.current) {
        stream.getTracks().forEach((t) => t.stop())
        return
      }
      recStreamRef.current = stream
      recChunksRef.current = []

      const recorder = new MediaRecorder(stream)
      mediaRecRef.current = recorder
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) recChunksRef.current.push(e.data)
      }
      recorder.onstop = () => {
        const blob = new Blob(recChunksRef.current, { type: recorder.mimeType || 'audio/webm' })
        setRecBlob(blob)
        setRecUrl((old) => {
          if (old) URL.revokeObjectURL(old)
          return URL.createObjectURL(blob)
        })
      }

      // Live mic level meter
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
      const aCtx = new AudioCtx()
      recAnalyserCtxRef.current = aCtx
      const src = aCtx.createMediaStreamSource(stream)
      const analyser = aCtx.createAnalyser()
      analyser.fftSize = 256
      src.connect(analyser)
      const dataArr = new Uint8Array(analyser.frequencyBinCount)

      const drawMeter = () => {
        const canvas = recMeterCanvasRef.current
        if (!canvas || !recStreamRef.current) return
        const ctx = canvas.getContext('2d')!
        analyser.getByteTimeDomainData(dataArr)
        ctx.clearRect(0, 0, canvas.width, canvas.height)
        ctx.strokeStyle = '#ec4899'
        ctx.lineWidth = 2.5
        ctx.beginPath()
        const slice = canvas.width / dataArr.length
        let x = 0
        for (let i = 0; i < dataArr.length; i++) {
          const v = dataArr[i] / 128.0
          const y = (v * canvas.height) / 2
          if (i === 0) ctx.moveTo(x, y)
          else ctx.lineTo(x, y)
          x += slice
        }
        ctx.stroke()
        recMeterRafRef.current = requestAnimationFrame(drawMeter)
      }

      recorder.start()
      setRecording(true)
      setRecSeconds(0)
      recTimerRef.current = setInterval(() => setRecSeconds((s) => s + 1), 1000)
      recMeterRafRef.current = requestAnimationFrame(drawMeter)
    } catch (e) {
      if (stream) stream.getTracks().forEach((t) => t.stop())
      recStreamRef.current = null
      if (recAnalyserCtxRef.current) {
        void recAnalyserCtxRef.current.close().catch(() => {})
        recAnalyserCtxRef.current = null
      }
      mediaRecRef.current = null
      setRecording(false)
      notify('error', 'Microphone recording failed', String(e))
    } finally {
      recStartingRef.current = false
    }
  }

  const stopRecording = () => {
    cancelAnimationFrame(recMeterRafRef.current)
    if (recTimerRef.current) {
      clearInterval(recTimerRef.current)
      recTimerRef.current = null
    }
    if (mediaRecRef.current && mediaRecRef.current.state !== 'inactive') {
      mediaRecRef.current.stop()
    }
    if (recStreamRef.current) {
      recStreamRef.current.getTracks().forEach((t) => t.stop())
      recStreamRef.current = null
    }
    if (recAnalyserCtxRef.current) {
      void recAnalyserCtxRef.current.close().catch(() => {})
      recAnalyserCtxRef.current = null
    }
    setRecording(false)
  }

  return (
    <div className="mx-auto max-w-7xl px-4 pb-20 pt-6 sm:px-6">
      {/* Top Apple-style Gliding Sub-Tabs */}
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex flex-wrap items-center gap-0.5 rounded-full border border-slate-200/90 bg-slate-100/85 p-1 shadow-inner dark:border-slate-800 dark:bg-slate-900/90">
          {(
            [
              { id: 'edit', label: 'Edit & Trim', icon: AudioLines },
              { id: 'convert', label: 'Convert & Video to Audio', icon: Film },
              { id: 'join', label: 'Mix & Join Tracks', icon: Layers },
              { id: 'record', label: 'Record Voice', icon: Mic },
            ] as const
          ).map((item) => {
            const Icon = item.icon
            const active = tab === item.id
            return (
              <button
                key={item.id}
                onClick={() => {
                  stopPlayback()
                  stopMixerPlayback()
                  setTab(item.id)
                }}
                className={`relative flex items-center gap-1.5 whitespace-nowrap rounded-full px-4 py-2 text-xs font-semibold transition-colors ${
                  active
                    ? 'text-white'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="audio-studio-tab-pill"
                    transition={{ type: 'spring', stiffness: 420, damping: 32, mass: 0.8 }}
                    className="absolute inset-0 rounded-full bg-sky-600 shadow-xs"
                  />
                )}
                <Icon className="relative z-10 h-3.5 w-3.5" />
                <span className="relative z-10">{item.label}</span>
              </button>
            )
          })}
        </div>

        {busy && (
          <span className="flex items-center gap-1.5 rounded-full bg-sky-50 px-3 py-1.5 text-xs font-semibold text-sky-700 dark:bg-sky-950/60 dark:text-sky-300">
            <Loader2 className="h-3.5 w-3.5 animate-spin" /> Processing audio locally...
          </span>
        )}
      </div>

      {/* ==================== 1. EDIT & TRIM (WAVEFORM STUDIO) ==================== */}
      {tab === 'edit' && (
        <div className="space-y-5">
          {!audioBuffer ? (
            <div className="space-y-3">
              <DropZone
                accept={ACCEPTED_AUDIO_EXTENSIONS}
                accent="indigo"
                onFiles={(files) => void loadIntoEditor(files[0])}
                title="Drop any audio (MP3, WAV, OGG, FLAC, M4A) or video (MP4, MOV) to edit"
                subtitle="Trim visually, boost volume, fade in/out, change speed or pitch, apply 1-click EQ presets, or remove silence."
              />
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-white px-4 py-3 text-xs dark:border-slate-800 dark:bg-slate-900">
                <div className="flex flex-wrap items-center gap-3 text-slate-600 dark:text-slate-300">
                  <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                    ✓ Beginner-friendly visual handles
                  </span>
                  <span>• Live sound preview</span>
                  <span>• 100% offline &amp; private</span>
                </div>
                <button
                  onClick={async () => {
                    const sample = await generateSampleAudioFile()
                    void loadIntoEditor(sample)
                  }}
                  className="rounded-xl bg-sky-50 px-3 py-1.5 font-semibold text-sky-700 hover:bg-sky-100 dark:bg-sky-950/60 dark:text-sky-300 dark:hover:bg-sky-900/60"
                >
                  Try with Sample Audio
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-5">
              {editingMixerTrackId && (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-indigo-300/80 bg-indigo-50/90 px-4 py-3 text-xs dark:border-indigo-800 dark:bg-indigo-950/50">
                  <div className="font-semibold text-indigo-900 dark:text-indigo-200">
                    Editing Mixer Track: <span className="underline">{sourceFile?.name}</span> (trim, adjust volume/EQ, then send it right back to your mix)
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => {
                        setEditingMixerTrackId(null)
                        stopPlayback()
                        setTab('join')
                      }}
                      className="rounded-xl border border-indigo-200 bg-white px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-100 dark:border-indigo-800 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                    >
                      Cancel
                    </button>
                    <button
                      disabled={busy}
                      onClick={() => void saveEditedTrackBackToMixer()}
                      className="rounded-xl bg-indigo-600 px-3.5 py-1.5 font-bold text-white shadow-xs hover:bg-indigo-500 disabled:opacity-50"
                    >
                      Save Back to Mixer
                    </button>
                  </div>
                </div>
              )}

              {/* Waveform Player Card */}
              <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
                <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0">
                    <h2 className="font-display truncate text-base font-bold">
                      {sourceFile?.name || 'Loaded Audio'}
                    </h2>
                    <p className="text-xs text-slate-500">
                      Drag the blue <strong>IN</strong> / red <strong>OUT</strong> handles to trim, or grab &amp; drag the sky-blue <strong>playhead needle</strong> to scrub. Press <kbd className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] dark:bg-slate-800">Space</kbd> to play/pause.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      onClick={undoEdit}
                      disabled={!undoStack.length}
                      title="Undo (Ctrl+Z)"
                      className="rounded-xl border border-slate-200 p-2 text-slate-600 hover:bg-slate-100 disabled:opacity-35 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                    >
                      <Undo2 className="h-4 w-4" />
                    </button>
                    <button
                      onClick={redoEdit}
                      disabled={!redoStack.length}
                      title="Redo (Ctrl+Y)"
                      className="rounded-xl border border-slate-200 p-2 text-slate-600 hover:bg-slate-100 disabled:opacity-35 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                    >
                      <Redo2 className="h-4 w-4" />
                    </button>
                    <button
                      onClick={() => {
                        stopPlayback()
                        setSourceFile(null)
                        setAudioBuffer(null)
                        setUndoStack([])
                        setRedoStack([])
                        setLastExportBytes(null)
                      }}
                      className="flex items-center gap-1 rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-rose-50 hover:text-rose-600 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-rose-950/50 dark:hover:text-rose-400"
                    >
                      <X className="h-3.5 w-3.5" /> Clear
                    </button>
                  </div>
                </div>

                <AudioWaveformCanvas
                  peaks={peaks}
                  duration={audioBuffer.duration}
                  currentTime={currentTime}
                  startSec={startSec}
                  endSec={endSec}
                  onChangeRange={(s, e) => {
                    setStartSec(s)
                    setEndSec(e)
                  }}
                  onSeek={(sec) => {
                    setCurrentTime(sec)
                  }}
                  onSeekCommit={(sec) => {
                    setCurrentTime(sec)
                    if (isPlaying) startPlayback(sec)
                  }}
                />

                {/* Primary Playback & Trim Action Bar */}
                <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4 dark:border-slate-800">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      onClick={() => (isPlaying ? stopPlayback() : startPlayback())}
                      className="flex items-center gap-2 rounded-xl bg-sky-600 px-5 py-2.5 text-xs font-bold text-white shadow-xs hover:bg-sky-500"
                    >
                      {isPlaying ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
                      {isPlaying ? 'Pause' : 'Play Selection'}
                    </button>
                    <button
                      onClick={() => {
                        stopPlayback()
                        setCurrentTime(startSec)
                      }}
                      className="rounded-xl border border-slate-200 p-2.5 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                      title="Stop & return to start"
                    >
                      <Square className="h-3.5 w-3.5" />
                    </button>
                    <button
                      onClick={() => setLoopSelection((l) => !l)}
                      className={`flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold ${
                        loopSelection
                          ? 'border-sky-400 bg-sky-50 text-sky-700 dark:border-sky-800 dark:bg-sky-950/60 dark:text-sky-300'
                          : 'border-slate-200 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800'
                      }`}
                    >
                      <Repeat className="h-3.5 w-3.5" /> Loop
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <button
                      onClick={handleTrimKeep}
                      className="flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 font-semibold text-white hover:bg-indigo-500"
                    >
                      <Scissors className="h-3.5 w-3.5" /> Keep Selected Part
                    </button>
                    <button
                      onClick={handleCutRemove}
                      className="flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 font-semibold text-rose-700 hover:bg-rose-100 dark:border-rose-900 dark:bg-rose-950/60 dark:text-rose-300 dark:hover:bg-rose-900/60"
                    >
                      <Trash2 className="h-3.5 w-3.5" /> Delete Selected Part
                    </button>
                    <button
                      onClick={() => applyRingtoneSelection(30)}
                      className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                    >
                      30s Ringtone
                    </button>
                  </div>
                </div>
              </div>

              {/* Beginner-Friendly Sound Controls Grid */}
              <div className="grid gap-4 lg:grid-cols-3">
                {/* Card 1: Volume & Smooth Fades */}
                <div className="space-y-3.5 rounded-2xl border border-slate-200 bg-white p-4 text-xs shadow-xs dark:border-slate-800 dark:bg-slate-900">
                  <div className="flex items-center justify-between">
                    <h3 className="flex items-center gap-1.5 font-display text-sm font-bold">
                      <Volume2 className="h-4 w-4 text-sky-500" /> Volume &amp; Fades
                    </h3>
                    <button
                      onClick={handleNormalize}
                      className="rounded-lg bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-100 dark:bg-emerald-950/60 dark:text-emerald-300 dark:hover:bg-emerald-900/60"
                    >
                      Auto-Level (Normalize)
                    </button>
                  </div>

                  <label className="block">
                    <span className="mb-1 flex justify-between font-semibold">
                      <span>Volume Boost</span>
                      <span>{Math.round(effects.volume * 100)}%</span>
                    </span>
                    <input
                      type="range"
                      min={0}
                      max={2.5}
                      step={0.05}
                      value={effects.volume}
                      onChange={(e) => setEffects((p) => ({ ...p, volume: Number(e.target.value) }))}
                      className="w-full accent-sky-600"
                    />
                  </label>

                  <div className="grid grid-cols-2 gap-3">
                    <label className="block">
                      <span className="mb-1 flex justify-between font-semibold">
                        <span>Fade In</span>
                        <span>{effects.fadeInSec.toFixed(1)}s</span>
                      </span>
                      <input
                        type="range"
                        min={0}
                        max={10}
                        step={0.5}
                        value={effects.fadeInSec}
                        onChange={(e) => setEffects((p) => ({ ...p, fadeInSec: Number(e.target.value) }))}
                        className="w-full accent-sky-600"
                      />
                    </label>
                    <label className="block">
                      <span className="mb-1 flex justify-between font-semibold">
                        <span>Fade Out</span>
                        <span>{effects.fadeOutSec.toFixed(1)}s</span>
                      </span>
                      <input
                        type="range"
                        min={0}
                        max={10}
                        step={0.5}
                        value={effects.fadeOutSec}
                        onChange={(e) => setEffects((p) => ({ ...p, fadeOutSec: Number(e.target.value) }))}
                        className="w-full accent-sky-600"
                      />
                    </label>
                  </div>
                </div>

                {/* Card 2: Speed, Pitch & Quick Magic */}
                <div className="space-y-3.5 rounded-2xl border border-slate-200 bg-white p-4 text-xs shadow-xs dark:border-slate-800 dark:bg-slate-900">
                  <div className="flex items-center justify-between">
                    <h3 className="flex items-center gap-1.5 font-display text-sm font-bold">
                      <Sliders className="h-4 w-4 text-indigo-500" /> Speed, Pitch &amp; Cleanup
                    </h3>
                    <button
                      onClick={() => setEffects(DEFAULT_AUDIO_EFFECTS)}
                      className="flex items-center gap-1 text-[11px] font-semibold text-slate-500 hover:text-slate-900 dark:hover:text-white"
                    >
                      <RotateCcw className="h-3 w-3" /> Reset
                    </button>
                  </div>

                  <label className="block">
                    <span className="mb-1 flex justify-between font-semibold">
                      <span>Playback Speed</span>
                      <span>{effects.speed.toFixed(2)}×</span>
                    </span>
                    <input
                      type="range"
                      min={0.5}
                      max={2}
                      step={0.05}
                      value={effects.speed}
                      onChange={(e) => setEffects((p) => ({ ...p, speed: Number(e.target.value) }))}
                      className="w-full accent-indigo-600"
                    />
                  </label>

                  <label className="block">
                    <span className="mb-1 flex justify-between font-semibold">
                      <span>Pitch Shift</span>
                      <span>{effects.pitchSemitones > 0 ? `+${effects.pitchSemitones}` : effects.pitchSemitones} st</span>
                    </span>
                    <input
                      type="range"
                      min={-12}
                      max={12}
                      step={1}
                      value={effects.pitchSemitones}
                      onChange={(e) => setEffects((p) => ({ ...p, pitchSemitones: Number(e.target.value) }))}
                      className="w-full accent-indigo-600"
                    />
                  </label>

                  <div className="grid grid-cols-2 gap-2 pt-0.5">
                    <button
                      onClick={handleRemoveSilence}
                      className="rounded-xl border border-slate-200 bg-slate-50 py-2 font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                    >
                      Remove Dead Silence
                    </button>
                    <button
                      onClick={handleReverse}
                      className="rounded-xl border border-slate-200 bg-slate-50 py-2 font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                    >
                      Reverse Audio
                    </button>
                  </div>
                </div>

                {/* Card 3: 1-Click Sound Equalizer */}
                <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 text-xs shadow-xs dark:border-slate-800 dark:bg-slate-900">
                  <div className="flex items-center justify-between">
                    <h3 className="flex items-center gap-1.5 font-display text-sm font-bold">
                      <AudioLines className="h-4 w-4 text-violet-500" /> Sound Equalizer (EQ)
                    </h3>
                    <button
                      onClick={() => setShowFineEq((s) => !s)}
                      className="text-[11px] font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
                    >
                      {showFineEq ? 'Hide Sliders' : 'Fine-Tune Sliders'}
                    </button>
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    {EQ_PRESETS.map((preset) => (
                      <button
                        key={preset.id}
                        onClick={() => {
                          setActiveEqPreset(preset.id)
                          setEffects((p) => ({ ...p, eqGains: [...preset.gains] }))
                        }}
                        className={`rounded-xl px-2.5 py-1.5 font-semibold transition ${
                          activeEqPreset === preset.id
                            ? 'bg-violet-600 text-white'
                            : 'bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700'
                        }`}
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>

                  {showFineEq && (
                    <div className="space-y-2 border-t border-slate-100 pt-2.5 dark:border-slate-800">
                      {EQ_BANDS.map((band, idx) => (
                        <label key={band.freq} className="block">
                          <span className="flex justify-between text-[11px]">
                            <span className="font-semibold">
                              {band.name} ({band.label})
                            </span>
                            <span className="font-mono">
                              {effects.eqGains[idx] > 0 ? `+${effects.eqGains[idx]}` : effects.eqGains[idx]} dB
                            </span>
                          </span>
                          <input
                            type="range"
                            min={-12}
                            max={12}
                            step={1}
                            value={effects.eqGains[idx]}
                            onChange={(e) => {
                              const val = Number(e.target.value)
                              setActiveEqPreset('custom')
                              setEffects((p) => {
                                const next: [number, number, number, number, number] = [...p.eqGains]
                                next[idx] = val
                                return { ...p, eqGains: next }
                              })
                            }}
                            className="w-full accent-violet-600"
                          />
                        </label>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {/* Export + Optional MP3 ID3 Tags Card */}
              <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
                <div className="flex flex-wrap items-end justify-between gap-3 text-xs">
                  <div className="flex flex-wrap items-end gap-3">
                    <label>
                      <span className="mb-1 block font-semibold">Output Filename</span>
                      <input
                        value={outputName}
                        onChange={(e) => setOutputName(e.target.value)}
                        className="w-44 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-semibold dark:border-slate-700 dark:bg-slate-800"
                      />
                    </label>
                    <label>
                      <span className="mb-1 block font-semibold">Format</span>
                      <select
                        value={outputFormat}
                        onChange={(e) => setOutputFormat(e.target.value as AudioOutputFormat)}
                        className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-semibold dark:border-slate-700 dark:bg-slate-800"
                      >
                        <option value="mp3">MP3 (Universal / Compact)</option>
                        <option value="wav">WAV (Lossless Studio)</option>
                      </select>
                    </label>
                    {outputFormat === 'mp3' && (
                      <label>
                        <span className="mb-1 block font-semibold">Quality</span>
                        <select
                          value={bitrateKbps}
                          onChange={(e) => setBitrateKbps(Number(e.target.value))}
                          className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-semibold dark:border-slate-700 dark:bg-slate-800"
                        >
                          <option value={128}>128 kbps (Small)</option>
                          <option value={192}>192 kbps (Balanced)</option>
                          <option value={256}>256 kbps (High)</option>
                          <option value={320}>320 kbps (Max)</option>
                        </select>
                      </label>
                    )}
                    <label>
                      <span className="mb-1 block font-semibold">Channels</span>
                      <select
                        value={channels}
                        onChange={(e) => setChannels(Number(e.target.value) as 1 | 2)}
                        className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-semibold dark:border-slate-700 dark:bg-slate-800"
                      >
                        <option value={2}>Stereo</option>
                        <option value={1}>Mono (Voice)</option>
                      </select>
                    </label>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {outputFormat === 'mp3' && (
                      <button
                        onClick={() => setShowId3((s) => !s)}
                        className={`flex items-center gap-1.5 rounded-xl border px-3 py-2 font-semibold ${
                          showId3
                            ? 'border-indigo-400 bg-indigo-50 text-indigo-700 dark:border-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300'
                            : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700'
                        }`}
                      >
                        <Tag className="h-3.5 w-3.5" /> Song Info &amp; Cover Art
                      </button>
                    )}
                    <button
                      disabled={busy}
                      onClick={() => void exportEditedAudio()}
                      className="flex items-center gap-2 rounded-xl bg-sky-600 px-5 py-2.5 text-sm font-bold text-white shadow-sm hover:bg-sky-500 disabled:opacity-50"
                    >
                      <Download className="h-4 w-4" /> Export .{outputFormat.toUpperCase()}
                    </button>
                  </div>
                </div>

                {lastExportBytes !== null && sourceFile && sourceFile.size > 0 && (
                  <div className="mt-3 flex items-center justify-between rounded-xl bg-slate-100/80 px-3 py-2 text-xs font-semibold dark:bg-slate-800/80">
                    <span>
                      Size: {formatBytes(sourceFile.size)} -&gt; {formatBytes(lastExportBytes)}
                    </span>
                    <span
                      className={
                        lastExportBytes <= sourceFile.size
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-amber-600 dark:text-amber-400'
                      }
                    >
                      {lastExportBytes <= sourceFile.size
                        ? `-${Math.round((1 - lastExportBytes / Math.max(1, sourceFile.size)) * 100)}% smaller`
                        : `+${Math.round((lastExportBytes / Math.max(1, sourceFile.size) - 1) * 100)}% larger`}
                    </span>
                  </div>
                )}

                {/* Collapsible MP3 ID3 Tag & Cover Art Editor */}
                {showId3 && outputFormat === 'mp3' && (
                  <div className="mt-4 grid gap-3 rounded-2xl border border-indigo-200/70 bg-indigo-50/40 p-4 text-xs dark:border-indigo-900/50 dark:bg-indigo-950/20 sm:grid-cols-2 lg:grid-cols-6">
                    <input
                      placeholder="Track Title"
                      value={id3Tags.title || ''}
                      onChange={(e) => setId3Tags((p) => ({ ...p, title: e.target.value }))}
                      className="rounded-xl border border-slate-200 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-900"
                    />
                    <input
                      placeholder="Artist"
                      value={id3Tags.artist || ''}
                      onChange={(e) => setId3Tags((p) => ({ ...p, artist: e.target.value }))}
                      className="rounded-xl border border-slate-200 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-900"
                    />
                    <input
                      placeholder="Album"
                      value={id3Tags.album || ''}
                      onChange={(e) => setId3Tags((p) => ({ ...p, album: e.target.value }))}
                      className="rounded-xl border border-slate-200 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-900"
                    />
                    <input
                      placeholder="Year (e.g. 2026)"
                      value={id3Tags.year || ''}
                      onChange={(e) => setId3Tags((p) => ({ ...p, year: e.target.value }))}
                      className="rounded-xl border border-slate-200 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-900"
                    />
                    <input
                      placeholder="Genre"
                      value={id3Tags.genre || ''}
                      onChange={(e) => setId3Tags((p) => ({ ...p, genre: e.target.value }))}
                      className="rounded-xl border border-slate-200 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-900"
                    />
                    <label className="flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-indigo-300 bg-white px-3 py-2 font-semibold text-indigo-700 hover:bg-indigo-50 dark:border-indigo-800 dark:bg-slate-900 dark:text-indigo-300 dark:hover:bg-indigo-950/60">
                      {coverPreviewUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={coverPreviewUrl} alt="Cover" className="h-6 w-6 rounded object-cover" />
                      ) : (
                        <FileAudio className="h-4 w-4" />
                      )}
                      <span>{coverPreviewUrl ? 'Change Cover' : 'Album Cover'}</span>
                      <input
                        type="file"
                        accept="image/jpeg,image/png"
                        className="hidden"
                        onChange={async (e) => {
                          const img = e.target.files?.[0]
                          e.target.value = ''
                          if (!img) return
                          if (img.size > 5 * 1024 * 1024) {
                            notify('error', 'Cover image too large', 'Please choose an image under 5 MB.')
                            return
                          }
                          const bytes = new Uint8Array(await img.arrayBuffer())
                          setId3Tags((p) => ({
                            ...p,
                            coverBytes: bytes,
                            coverMime: img.type || 'image/jpeg',
                          }))
                          setCoverPreviewUrl((old) => {
                            if (old) URL.revokeObjectURL(old)
                            return URL.createObjectURL(img)
                          })
                        }}
                      />
                    </label>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* ==================== 2. CONVERT & EXTRACT FROM VIDEO ==================== */}
      {tab === 'convert' && (
        <div className="space-y-4">
          <DropZone
            accept={ACCEPTED_AUDIO_EXTENSIONS}
            compact={!!convFile}
            accent="indigo"
            onFiles={(files) => void loadConvertFile(files[0])}
            title={
              convFile
                ? `Loaded: ${convFile.name} (${formatBytes(convFile.size)})`
                : 'Drop an Audio file OR Video (MP4, MOV, WebM) to convert / extract audio'
            }
            subtitle="Convert MP3, WAV, OGG, FLAC, M4A, or rip the audio track straight out of a video 100% locally."
          />

          {convBuffer && convFile && (
            <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 text-xs shadow-xs dark:border-slate-800 dark:bg-slate-900">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="font-display text-sm font-bold">
                    {isVideoMediaFile(convFile) ? 'Video Audio Track Extracted' : convFile.name}
                  </h3>
                  <p className="text-slate-500">
                    Duration: {formatAudioTime(convBuffer.duration)} • {convBuffer.sampleRate} Hz •{' '}
                    {convBuffer.numberOfChannels === 2 ? 'Stereo' : 'Mono'}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    onClick={() => openBufferInEditor(convBuffer, stripExtension(convFile.name))}
                    className="rounded-xl bg-sky-50 px-3 py-2 font-semibold text-sky-700 hover:bg-sky-100 dark:bg-sky-950/60 dark:text-sky-300 dark:hover:bg-sky-900/60"
                  >
                    Open in Waveform Editor
                  </button>
                  <button
                    onClick={() => {
                      setConvFile(null)
                      setConvBuffer(null)
                      setConvResultBytes(null)
                    }}
                    className="flex items-center gap-1 rounded-xl border border-slate-200 px-3 py-2 font-semibold text-slate-600 hover:bg-rose-50 hover:text-rose-600 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-rose-950/50 dark:hover:text-rose-400"
                  >
                    <X className="h-3.5 w-3.5" /> Clear
                  </button>
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
                <label>
                  <span className="mb-1 block font-semibold">Output Filename</span>
                  <input
                    value={convName}
                    onChange={(e) => setConvName(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-semibold dark:border-slate-700 dark:bg-slate-800"
                  />
                </label>
                <label>
                  <span className="mb-1 block font-semibold">Target Format</span>
                  <select
                    value={convFormat}
                    onChange={(e) => setConvFormat(e.target.value as AudioOutputFormat)}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-semibold dark:border-slate-700 dark:bg-slate-800"
                  >
                    <option value="mp3">MP3</option>
                    <option value="wav">WAV (Lossless)</option>
                  </select>
                </label>
                {convFormat === 'mp3' && (
                  <label>
                    <span className="mb-1 block font-semibold">MP3 Bitrate</span>
                    <select
                      value={convBitrate}
                      onChange={(e) => setConvBitrate(Number(e.target.value))}
                      className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-semibold dark:border-slate-700 dark:bg-slate-800"
                    >
                      <option value={64}>64 kbps (Voice)</option>
                      <option value={128}>128 kbps</option>
                      <option value={192}>192 kbps (Recommended)</option>
                      <option value={256}>256 kbps</option>
                      <option value={320}>320 kbps (Max)</option>
                    </select>
                  </label>
                )}
                <label>
                  <span className="mb-1 block font-semibold">Sample Rate</span>
                  <select
                    value={convSampleRate}
                    onChange={(e) => setConvSampleRate(Number(e.target.value))}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-semibold dark:border-slate-700 dark:bg-slate-800"
                  >
                    <option value={22050}>22.05 kHz</option>
                    <option value={44100}>44.1 kHz (CD)</option>
                    <option value={48000}>48 kHz (Video)</option>
                  </select>
                </label>
                <label>
                  <span className="mb-1 block font-semibold">Channels</span>
                  <select
                    value={convChannels}
                    onChange={(e) => setConvChannels(Number(e.target.value) as 1 | 2)}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-semibold dark:border-slate-700 dark:bg-slate-800"
                  >
                    <option value={2}>Stereo</option>
                    <option value={1}>Mono</option>
                  </select>
                </label>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                {convResultBytes !== null ? (
                  <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                    {formatBytes(convFile.size)} -&gt; {formatBytes(convResultBytes)}
                  </span>
                ) : (
                  <span className="text-slate-500">Ready to convert locally.</span>
                )}
                <button
                  disabled={busy}
                  onClick={() => void runConvertExport()}
                  className="flex items-center gap-2 rounded-xl bg-sky-600 px-5 py-2.5 text-sm font-bold text-white hover:bg-sky-500 disabled:opacity-50"
                >
                  <Download className="h-4 w-4" /> Convert &amp; Download .{convFormat.toUpperCase()}
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ==================== 3. MULTI-TRACK TIMELINE MIXER & JOINER ==================== */}
      {tab === 'join' && (
        <div className="space-y-4">
          <DropZone
            accept={ACCEPTED_AUDIO_EXTENSIONS}
            multiple
            compact={joinTracks.length > 0}
            accent="indigo"
            onFiles={(files) => void addJoinFiles(files)}
            title="Drop 2 or more audio files into the Multi-Track Timeline Mixer"
            subtitle="Slide tracks in time, split & remix parts of different songs, draw volume curves over time, adjust volume live, and export to MP3 or WAV."
          />

          {joinTracks.length > 0 && (
            <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 text-xs shadow-xs dark:border-slate-800 dark:bg-slate-900">
              <MultiTrackTimeline
                tracks={joinTracks}
                selectedTrackId={selectedMixerTrackId}
                onSelectTrack={setSelectedMixerTrackId}
                playheadSec={mixerPlaySec}
                isPlaying={mixerPlayingId === 'all'}
                soloTrackId={mixerPlayingId && mixerPlayingId !== 'all' ? mixerPlayingId : null}
                onPlayPause={toggleTimelinePlayPause}
                onStop={stopMixerPlayback}
                onSeek={(sec, commit) => {
                  setMixerPlaySec(sec)
                  if (commit && mixerPlayingId === 'all') {
                    startTimelinePlayback(sec)
                  }
                }}
                onSoloTrack={playSoloMixerTrack}
                onUpdateTrack={updateMixerTrack}
                onDeleteTrack={(id) => {
                  const ctx = mixerCtxRef.current
                  const gain = mixerMasterGainsRef.current.get(id)
                  if (gain && ctx) {
                    try {
                      gain.gain.setValueAtTime(0, ctx.currentTime)
                      gain.disconnect()
                    } catch {
                      // ignore
                    }
                    mixerMasterGainsRef.current.delete(id)
                  }
                  if (mixerPlayingId === id || (mixerPlayingId === 'all' && joinTracks.length <= 1)) {
                    pauseMixerPlayback()
                  }
                  setJoinTracks((prev) => prev.filter((t) => t.id !== id))
                }}
                onEditInTrimmer={openMixerTrackInEditor}
                onSplitAtPlayhead={handleSplitAtPlayhead}
                onAlignAllZero={alignAllTracksZero}
                onChainEndToEnd={chainTracksEndToEnd}
              />

              <div className="flex flex-wrap items-end justify-between gap-3 border-t border-slate-100 pt-4 dark:border-slate-800">
                <div className="flex flex-wrap items-end gap-3">
                  <label>
                    <span className="mb-1 block font-semibold">Output Name</span>
                    <input
                      value={joinName}
                      onChange={(e) => setJoinName(e.target.value)}
                      className="w-48 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-semibold dark:border-slate-700 dark:bg-slate-800"
                    />
                  </label>
                  <label>
                    <span className="mb-1 block font-semibold">Format</span>
                    <select
                      value={joinFormat}
                      onChange={(e) => setJoinFormat(e.target.value as AudioOutputFormat)}
                      className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-semibold dark:border-slate-700 dark:bg-slate-800"
                    >
                      <option value="mp3">MP3 (192 kbps)</option>
                      <option value="wav">WAV (Lossless)</option>
                    </select>
                  </label>
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    onClick={() => {
                      stopMixerPlayback()
                      setJoinTracks([])
                      setSelectedMixerTrackId(null)
                    }}
                    className="rounded-xl border border-slate-200 px-3 py-2 font-semibold text-slate-600 hover:bg-rose-50 hover:text-rose-600 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-rose-950/50 dark:hover:text-rose-400"
                  >
                    Clear All
                  </button>
                  <button
                    disabled={busy || joinTracks.length < 1}
                    onClick={() => void runJoinTracks(true)}
                    className="rounded-xl bg-indigo-50 px-3.5 py-2 font-semibold text-indigo-700 hover:bg-indigo-100 disabled:opacity-40 dark:bg-indigo-950/60 dark:text-indigo-300 dark:hover:bg-indigo-900/60"
                  >
                    Render &amp; Open in Waveform Editor
                  </button>
                  <button
                    disabled={busy || joinTracks.length < 1}
                    onClick={() => void runJoinTracks(false)}
                    className="flex items-center gap-1.5 rounded-xl bg-sky-600 px-4 py-2 font-bold text-white hover:bg-sky-500 disabled:opacity-40"
                  >
                    <Download className="h-3.5 w-3.5" /> Export Mix (.{joinFormat.toUpperCase()})
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ==================== 4. VOICE / MIC RECORDER ==================== */}
      {tab === 'record' && (
        <div className="rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <div className="mx-auto max-w-lg space-y-5">
            <div>
              <h2 className="font-display text-lg font-bold">Browser Voice Recorder</h2>
              <p className="mt-1 text-xs text-slate-500">
                Record directly from your microphone 100% locally. When done, jump straight into the Waveform Editor to trim, normalize, or remove dead silence.
              </p>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-950">
              <canvas
                ref={recMeterCanvasRef}
                width={460}
                height={96}
                className="mx-auto h-24 w-full"
              />
              <p className="mt-2 font-mono text-2xl font-bold text-slate-800 dark:text-white">
                {String(Math.floor(recSeconds / 60)).padStart(2, '0')}:
                {String(recSeconds % 60).padStart(2, '0')}
              </p>
            </div>

            <div className="flex justify-center gap-3">
              {!recording ? (
                <button
                  onClick={() => void startRecording()}
                  className="flex items-center gap-2 rounded-full bg-rose-600 px-7 py-3 text-sm font-bold text-white shadow-md hover:bg-rose-500"
                >
                  <Mic className="h-4 w-4" /> Start Recording
                </button>
              ) : (
                <button
                  onClick={stopRecording}
                  className="flex items-center gap-2 rounded-full bg-slate-900 px-7 py-3 text-sm font-bold text-white shadow-md hover:bg-slate-800 dark:bg-white dark:text-slate-900"
                >
                  <Square className="h-4 w-4" /> Stop Recording
                </button>
              )}
            </div>

            {recBlob && recUrl && !recording && (
              <div className="space-y-3 rounded-2xl border border-emerald-200 bg-emerald-50/50 p-4 dark:border-emerald-900/60 dark:bg-emerald-950/20">
                <audio controls src={recUrl} className="w-full" />
                <div className="flex flex-wrap justify-center gap-2 text-xs">
                  <button
                    onClick={() => {
                      const f = new File([recBlob], `voice_recording_${Date.now()}.webm`, {
                        type: recBlob.type || 'audio/webm',
                      })
                      void loadIntoEditor(f)
                    }}
                    className="flex items-center gap-1.5 rounded-xl bg-sky-600 px-4 py-2 font-bold text-white hover:bg-sky-500"
                  >
                    <AudioLines className="h-3.5 w-3.5" /> Edit in Waveform Studio
                  </button>
                  <button
                    onClick={() => downloadBlob(recBlob, `vellum_voice_recording.webm`)}
                    className="flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2 font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                  >
                    <Download className="h-3.5 w-3.5" /> Download Raw Recording
                  </button>
                  <button
                    onClick={() => {
                      setRecBlob(null)
                      setRecUrl('')
                      setRecSeconds(0)
                    }}
                    className="flex items-center gap-1 rounded-xl border border-slate-200 px-3 py-2 font-semibold text-slate-600 hover:bg-rose-50 hover:text-rose-600 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-rose-950/50 dark:hover:text-rose-400"
                  >
                    <X className="h-3.5 w-3.5" /> Clear
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
