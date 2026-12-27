export type AudioOutputFormat = 'mp3' | 'wav'

export interface AudioEffectsState {
  volume: number // 0..3 (1 = 100%)
  fadeInSec: number // 0..15
  fadeOutSec: number // 0..15
  speed: number // 0.5..2.0
  pitchSemitones: number // -12..12
  eqGains: [number, number, number, number, number] // dB for 60, 250, 1000, 4000, 12000 Hz
}

export interface AudioId3Tags {
  title?: string
  artist?: string
  album?: string
  year?: string
  genre?: string
  coverBytes?: Uint8Array
  coverMime?: string
}

export const DEFAULT_AUDIO_EFFECTS: AudioEffectsState = {
  volume: 1,
  fadeInSec: 0,
  fadeOutSec: 0,
  speed: 1,
  pitchSemitones: 0,
  eqGains: [0, 0, 0, 0, 0],
}

export const EQ_BANDS = [
  { freq: 60, label: '60 Hz', name: 'Sub Bass', type: 'lowshelf' as BiquadFilterType },
  { freq: 250, label: '250 Hz', name: 'Warmth', type: 'peaking' as BiquadFilterType },
  { freq: 1000, label: '1 kHz', name: 'Vocals', type: 'peaking' as BiquadFilterType },
  { freq: 4000, label: '4 kHz', name: 'Clarity', type: 'peaking' as BiquadFilterType },
  { freq: 12000, label: '12 kHz', name: 'Air / Treble', type: 'highshelf' as BiquadFilterType },
]

export const EQ_PRESETS: {
  id: string
  label: string
  gains: [number, number, number, number, number]
}[] = [
  { id: 'flat', label: 'Flat (Original)', gains: [0, 0, 0, 0, 0] },
  { id: 'bass', label: 'Bass Boost', gains: [7, 4, 0, 1, 2] },
  { id: 'vocal', label: 'Vocal Clarity', gains: [-3, -1, 5, 4, 2] },
  { id: 'podcast', label: 'Podcast / Voice', gains: [-4, 2, 4, 5, 1] },
  { id: 'treble', label: 'Crisp Treble', gains: [0, 0, 1, 4, 7] },
]

export const ACCEPTED_AUDIO_EXTENSIONS =
  'audio/*,video/*,.mp3,.wav,.ogg,.flac,.m4a,.aac,.webm,.opus,.mp4,.mov,.mkv'

const MAX_AUDIO_FILE_BYTES = 200 * 1024 * 1024 // 200 MB safety cap
const MAX_RENDER_SAMPLES = 48_000 * 60 * 30 // 30 minutes at 48 kHz safety cap
const MAX_COVER_ART_BYTES = 5 * 1024 * 1024 // 5 MB cover art cap

export function formatAudioTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00.0'
  const mins = Math.floor(seconds / 60)
  const secs = Math.floor(seconds % 60)
  const tenths = Math.floor((seconds - Math.floor(seconds)) * 10)
  return `${mins}:${String(secs).padStart(2, '0')}.${tenths}`
}

export function isVideoMediaFile(file: File): boolean {
  const lower = file.name.toLowerCase()
  return (
    file.type.startsWith('video/') ||
    /\.(mp4|mov|mkv|avi|m4v|webm)$/i.test(lower)
  )
}

/**
 * Decodes any browser-supported audio OR video file into an AudioBuffer locally.
 */
export async function decodeAudioFile(file: File): Promise<AudioBuffer> {
  if (file.size > MAX_AUDIO_FILE_BYTES) {
    throw new Error('File exceeds the 200 MB safe browser audio processing limit.')
  }
  const arrayBuffer = await file.arrayBuffer()
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
  const ctx = new AudioCtx()
  try {
    return await ctx.decodeAudioData(arrayBuffer)
  } catch {
    throw new Error(
      'Could not decode audio from this file. Make sure it contains a valid audio track (MP3, WAV, OGG, FLAC, M4A, WebM, or MP4/MOV video).',
    )
  } finally {
    await ctx.close().catch(() => {})
  }
}

/**
 * Computes normalized [0..1] amplitude peaks for visual waveform rendering.
 */
export function computeWaveformPeaks(buffer: AudioBuffer, barCount = 180): number[] {
  const channelData = buffer.getChannelData(0)
  const secondChannel = buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : null
  const totalSamples = channelData.length
  if (totalSamples === 0) return Array(barCount).fill(0)

  const blockSize = Math.max(1, Math.floor(totalSamples / barCount))
  const peaks: number[] = []
  let maxPeak = 0.001

  for (let i = 0; i < barCount; i++) {
    const start = i * blockSize
    const end = Math.min(totalSamples, start + blockSize)
    const step = Math.max(1, Math.floor((end - start) / 64))
    let peak = 0
    for (let j = start; j < end; j += step) {
      const a = Math.abs(channelData[j])
      const b = secondChannel ? Math.abs(secondChannel[j]) : a
      const v = a > b ? a : b
      if (v > peak) peak = v
    }
    peaks.push(peak)
    if (peak > maxPeak) maxPeak = peak
  }

  return peaks.map((p) => Math.min(1, p / maxPeak))
}

function createEmptyAudioBuffer(
  channels: number,
  length: number,
  sampleRate: number,
): AudioBuffer {
  return new AudioBuffer({
    numberOfChannels: Math.max(1, channels),
    length: Math.max(1, length),
    sampleRate,
  })
}

/**
 * Keeps only the selected range [startSec, endSec].
 */
export function trimAudioBuffer(
  buffer: AudioBuffer,
  startSec: number,
  endSec: number,
): AudioBuffer {
  const sr = buffer.sampleRate
  const s = Math.max(0, Math.min(buffer.length - 1, Math.floor(startSec * sr)))
  const e = Math.max(s + 1, Math.min(buffer.length, Math.floor(endSec * sr)))
  const out = createEmptyAudioBuffer(buffer.numberOfChannels, e - s, sr)
  for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
    out.getChannelData(ch).set(buffer.getChannelData(ch).subarray(s, e))
  }
  return out
}

/**
 * Deletes the selected range [startSec, endSec] and stitches the rest smoothly.
 */
export function cutAudioBuffer(
  buffer: AudioBuffer,
  startSec: number,
  endSec: number,
): AudioBuffer {
  const sr = buffer.sampleRate
  const s = Math.max(0, Math.min(buffer.length, Math.floor(startSec * sr)))
  const e = Math.max(s, Math.min(buffer.length, Math.floor(endSec * sr)))
  const beforeLen = s
  const afterLen = buffer.length - e
  if (beforeLen + afterLen <= 0) {
    throw new Error('Cannot delete the entire audio track. Leave at least part of the clip unselected.')
  }
  const out = createEmptyAudioBuffer(buffer.numberOfChannels, beforeLen + afterLen, sr)
  for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
    const src = buffer.getChannelData(ch)
    const dst = out.getChannelData(ch)
    if (beforeLen > 0) dst.set(src.subarray(0, s), 0)
    if (afterLen > 0) dst.set(src.subarray(e), beforeLen)
  }
  return out
}

/**
 * Reverses an AudioBuffer in place into a new copy.
 */
export function reverseAudioBuffer(buffer: AudioBuffer): AudioBuffer {
  const out = createEmptyAudioBuffer(buffer.numberOfChannels, buffer.length, buffer.sampleRate)
  for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
    const src = buffer.getChannelData(ch)
    const dst = out.getChannelData(ch)
    const len = src.length
    for (let i = 0; i < len; i++) {
      dst[i] = src[len - 1 - i]
    }
  }
  return out
}

/**
 * Peak-normalizes audio to -0.5 dB (~0.944) so quiet recordings sound loud and clear.
 */
export function normalizeAudioBuffer(buffer: AudioBuffer, targetPeak = 0.944): AudioBuffer {
  let maxVal = 0
  for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
    const data = buffer.getChannelData(ch)
    for (let i = 0; i < data.length; i++) {
      const a = Math.abs(data[i])
      if (a > maxVal) maxVal = a
    }
  }
  const gain = maxVal > 0.0001 ? targetPeak / maxVal : 1
  const out = createEmptyAudioBuffer(buffer.numberOfChannels, buffer.length, buffer.sampleRate)
  for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
    const src = buffer.getChannelData(ch)
    const dst = out.getChannelData(ch)
    for (let i = 0; i < src.length; i++) {
      dst[i] = Math.max(-1, Math.min(1, src[i] * gain))
    }
  }
  return out
}

/**
 * Detects and removes dead silence segments while keeping short natural pauses.
 */
export function removeSilenceFromBuffer(
  buffer: AudioBuffer,
  thresholdAmp = 0.015,
  minSilenceSec = 0.35,
): { buffer: AudioBuffer; removedSec: number } {
  const sr = buffer.sampleRate
  const winSize = Math.max(1, Math.floor(sr * 0.02)) // 20ms analysis window
  const minSilentWindows = Math.max(2, Math.floor(minSilenceSec / 0.02))
  const padWindows = 3 // 60ms natural breath padding

  const numWindows = Math.ceil(buffer.length / winSize)
  const isLoud = new Uint8Array(numWindows)
  const ch0 = buffer.getChannelData(0)
  const ch1 = buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : null

  for (let w = 0; w < numWindows; w++) {
    const start = w * winSize
    const end = Math.min(buffer.length, start + winSize)
    let sumSq = 0
    for (let i = start; i < end; i++) {
      const s = ch1 ? (Math.abs(ch0[i]) + Math.abs(ch1[i])) * 0.5 : Math.abs(ch0[i])
      sumSq += s * s
    }
    const rms = Math.sqrt(sumSq / Math.max(1, end - start))
    if (rms >= thresholdAmp) isLoud[w] = 1
  }

  // Keep windows that are loud OR part of a short pause (< minSilentWindows)
  const keep = new Uint8Array(numWindows)
  keep.fill(1)
  let runStart = -1
  for (let w = 0; w <= numWindows; w++) {
    if (w < numWindows && isLoud[w] === 0) {
      if (runStart === -1) runStart = w
    } else if (runStart !== -1) {
      const runLen = w - runStart
      if (runLen >= minSilentWindows) {
        const cutStart = runStart + padWindows
        const cutEnd = w - padWindows
        for (let k = cutStart; k < cutEnd; k++) {
          if (k >= 0 && k < numWindows) keep[k] = 0
        }
      }
      runStart = -1
    }
  }

  let keptSamples = 0
  for (let w = 0; w < numWindows; w++) {
    if (keep[w]) {
      keptSamples += Math.min(winSize, buffer.length - w * winSize)
    }
  }

  if (keptSamples < sr * 0.1 || keptSamples >= buffer.length) {
    return { buffer, removedSec: 0 }
  }

  const out = createEmptyAudioBuffer(buffer.numberOfChannels, keptSamples, sr)
  for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
    const src = buffer.getChannelData(ch)
    const dst = out.getChannelData(ch)
    let pos = 0
    for (let w = 0; w < numWindows; w++) {
      if (!keep[w]) continue
      const start = w * winSize
      const end = Math.min(buffer.length, start + winSize)
      dst.set(src.subarray(start, end), pos)
      pos += end - start
    }
  }

  return {
    buffer: out,
    removedSec: Math.max(0, (buffer.length - keptSamples) / sr),
  }
}

/**
 * Joins multiple AudioBuffers sequentially with optional smooth crossfade.
 */
export async function joinAudioBuffers(
  buffers: AudioBuffer[],
  crossfadeSec = 0,
): Promise<AudioBuffer> {
  if (!buffers.length) throw new Error('Add at least one audio track to join.')
  if (buffers.length === 1) return buffers[0]

  const targetSr = buffers[0].sampleRate
  const targetCh = Math.max(...buffers.map((b) => Math.min(2, b.numberOfChannels)))

  // Resample any mismatched buffers to targetSr via OfflineAudioContext
  const normalized: AudioBuffer[] = []
  for (const buf of buffers) {
    if (buf.sampleRate === targetSr && buf.numberOfChannels === targetCh) {
      normalized.push(buf)
    } else {
      const length = Math.max(1, Math.ceil(buf.duration * targetSr))
      if (length > MAX_RENDER_SAMPLES) {
        throw new Error('Audio track exceeds the 30-minute safe browser memory limit.')
      }
      const offline = new OfflineAudioContext(targetCh, length, targetSr)
      const src = offline.createBufferSource()
      src.buffer = buf
      src.connect(offline.destination)
      src.start(0)
      normalized.push(await offline.startRendering())
    }
  }

  const fadeSamples = Math.max(0, Math.floor(crossfadeSec * targetSr))
  let totalLen = normalized[0].length
  for (let i = 1; i < normalized.length; i++) {
    const overlap = Math.min(fadeSamples, Math.floor(normalized[i - 1].length / 2), Math.floor(normalized[i].length / 2))
    totalLen += normalized[i].length - overlap
  }
  if (totalLen > MAX_RENDER_SAMPLES) {
    throw new Error('Combined audio duration exceeds the 30-minute safe browser memory limit.')
  }

  const out = createEmptyAudioBuffer(targetCh, totalLen, targetSr)
  let writePos = 0

  for (let i = 0; i < normalized.length; i++) {
    const cur = normalized[i]
    const overlap =
      i === 0
        ? 0
        : Math.min(fadeSamples, Math.floor(normalized[i - 1].length / 2), Math.floor(cur.length / 2))
    const startPos = writePos - overlap

    for (let ch = 0; ch < targetCh; ch++) {
      const src = cur.getChannelData(Math.min(ch, cur.numberOfChannels - 1))
      const dst = out.getChannelData(ch)
      for (let s = 0; s < cur.length; s++) {
        const idx = startPos + s
        if (idx < 0 || idx >= totalLen) continue
        if (s < overlap && overlap > 0) {
          const t = s / overlap
          dst[idx] = dst[idx] * (1 - t) + src[s] * t
        } else {
          dst[idx] = src[s]
        }
      }
    }
    writePos = startPos + cur.length
  }

  return out
}

export interface VolumePoint {
  /** Time in seconds relative to the trimmed clip start (0..clipDur) */
  timeSec: number
  /** Linear gain multiplier (0..1.5, where 1 = 100%) */
  gain: number
}

export interface MixTrackConfig {
  buffer: AudioBuffer
  startOffsetSec: number
  trimStartSec: number
  trimEndSec: number
  volume: number // 0..2 (1 = 100%)
  muted?: boolean
  fadeInSec?: number
  fadeOutSec?: number
  volumePoints?: VolumePoint[]
}

/**
 * Schedules a track's volume automation curve (or flat gain + fades) on a GainNode.
 * Used identically for both live timeline playback AND offline MP3/WAV export.
 */
export function scheduleTrackVolumeCurve(
  gainParam: AudioParam,
  clipStartTimelineTime: number,
  clipDur: number,
  playOffsetInClip: number,
  masterVol: number,
  volumePoints?: VolumePoint[],
  fadeInSec = 0,
  fadeOutSec = 0,
) {
  const safeStart = Number.isFinite(clipStartTimelineTime) ? Math.max(0, clipStartTimelineTime) : 0
  const safeDur = Number.isFinite(clipDur) ? Math.max(0.01, clipDur) : 0.01
  const safeOffset = Number.isFinite(playOffsetInClip) ? Math.max(0, Math.min(safeDur, playOffsetInClip)) : 0
  const safeVol = Number.isFinite(masterVol) ? Math.max(0, Math.min(2, masterVol)) : 1
  const sorted = (volumePoints || [])
    .filter((p) => Number.isFinite(p.timeSec) && Number.isFinite(p.gain))
    .map((p) => ({
      timeSec: Math.max(0, Math.min(safeDur, p.timeSec)),
      gain: Math.max(0, Math.min(1.5, p.gain)),
    }))
    .sort((a, b) => a.timeSec - b.timeSec)

  if (sorted.length >= 2) {
    const evalGainAt = (t: number): number => {
      if (t <= sorted[0].timeSec) return sorted[0].gain
      if (t >= sorted[sorted.length - 1].timeSec) return sorted[sorted.length - 1].gain
      for (let i = 0; i < sorted.length - 1; i++) {
        const a = sorted[i]
        const b = sorted[i + 1]
        if (t >= a.timeSec && t <= b.timeSec) {
          const span = Math.max(0.0001, b.timeSec - a.timeSec)
          const ratio = (t - a.timeSec) / span
          return a.gain + (b.gain - a.gain) * ratio
        }
      }
      return 1
    }

    const startVal = Math.max(0.0001, evalGainAt(safeOffset) * safeVol)
    gainParam.setValueAtTime(startVal, safeStart)

    for (const pt of sorted) {
      if (pt.timeSec <= safeOffset + 0.001) continue
      const when = safeStart + (pt.timeSec - safeOffset)
      gainParam.linearRampToValueAtTime(Math.max(0.0001, pt.gain * safeVol), when)
    }
    return
  }

  const safeFadeIn = Number.isFinite(fadeInSec) ? Math.max(0, Math.min(safeDur * 0.45, fadeInSec)) : 0
  const safeFadeOut = Number.isFinite(fadeOutSec) ? Math.max(0, Math.min(safeDur * 0.45, fadeOutSec)) : 0
  if (safeFadeIn > 0.01 && safeOffset < safeFadeIn) {
    const startRatio = safeOffset / safeFadeIn
    gainParam.setValueAtTime(Math.max(0.0001, safeVol * startRatio), safeStart)
    gainParam.linearRampToValueAtTime(Math.max(0.0001, safeVol), safeStart + (safeFadeIn - safeOffset))
  } else {
    gainParam.setValueAtTime(Math.max(0.0001, safeVol), safeStart)
  }

  if (safeFadeOut > 0.01) {
    const fadeOutStart = Math.max(safeFadeIn, safeDur - safeFadeOut)
    if (safeOffset < safeDur) {
      if (safeOffset < fadeOutStart) {
        gainParam.setValueAtTime(
          Math.max(0.0001, safeVol),
          safeStart + (fadeOutStart - safeOffset),
        )
      }
      gainParam.linearRampToValueAtTime(0.0001, safeStart + (safeDur - safeOffset))
    }
  }
}

/**
 * Layers multiple AudioBuffers together (remix / overlay) with per-track start offset,
 * trim range, volume, volume automation curve, fade-in/out, and automatic anti-clipping leveling.
 */
export async function mixAudioTracks(tracks: MixTrackConfig[]): Promise<AudioBuffer> {
  const active = tracks.filter((t) => !t.muted && t.volume > 0.001)
  if (!active.length) {
    throw new Error('Enable at least one unmuted track to mix.')
  }

  const targetSr = active[0].buffer.sampleRate
  const targetCh = Math.max(...active.map((t) => Math.min(2, t.buffer.numberOfChannels)))

  let maxEndSec = 0
  const prepared = active.map((t) => {
    const startOffset = Math.max(0, t.startOffsetSec || 0)
    const trimStart = Math.max(0, Math.min(t.buffer.duration - 0.05, t.trimStartSec || 0))
    const trimEnd = Math.max(trimStart + 0.05, Math.min(t.buffer.duration, t.trimEndSec || t.buffer.duration))
    const clipDur = trimEnd - trimStart
    maxEndSec = Math.max(maxEndSec, startOffset + clipDur)
    return { ...t, startOffset, trimStart, clipDur }
  })

  const totalLen = Math.max(1, Math.ceil(maxEndSec * targetSr))
  if (totalLen > MAX_RENDER_SAMPLES) {
    throw new Error('Mixed audio duration exceeds the 30-minute safe browser memory limit.')
  }

  const offline = new OfflineAudioContext(targetCh, totalLen, targetSr)

  for (const trk of prepared) {
    const src = offline.createBufferSource()
    src.buffer = trk.buffer

    const envGain = offline.createGain()
    scheduleTrackVolumeCurve(
      envGain.gain,
      trk.startOffset,
      trk.clipDur,
      0,
      trk.volume ?? 1,
      trk.volumePoints,
      trk.fadeInSec,
      trk.fadeOutSec,
    )

    src.connect(envGain)
    envGain.connect(offline.destination)
    src.start(trk.startOffset, trk.trimStart, trk.clipDur)
  }

  const rendered = await offline.startRendering()

  // Gentle anti-clipping limiter if layered tracks exceed 0 dBFS
  let peak = 0
  for (let ch = 0; ch < rendered.numberOfChannels; ch++) {
    const data = rendered.getChannelData(ch)
    for (let i = 0; i < data.length; i++) {
      const a = Math.abs(data[i])
      if (a > peak) peak = a
    }
  }
  if (peak > 0.99) {
    const scale = 0.96 / peak
    for (let ch = 0; ch < rendered.numberOfChannels; ch++) {
      const data = rendered.getChannelData(ch)
      for (let i = 0; i < data.length; i++) {
        data[i] *= scale
      }
    }
  }

  return rendered
}

/**
 * Renders Volume, Fade In/Out, Speed, Pitch, 5-Band EQ, Sample Rate, and Mono/Stereo
 * into a crisp AudioBuffer using OfflineAudioContext.
 */
export async function renderProcessedAudioBuffer(
  buffer: AudioBuffer,
  effects: AudioEffectsState,
  options?: { sampleRate?: number; channels?: 1 | 2 },
): Promise<AudioBuffer> {
  const targetSr = options?.sampleRate || buffer.sampleRate
  const targetCh = options?.channels || (buffer.numberOfChannels >= 2 ? 2 : 1)
  const pitchFactor = Math.pow(2, (effects.pitchSemitones || 0) / 12)
  const playbackRate = Math.max(0.25, Math.min(4, (effects.speed || 1) * pitchFactor))
  const outDuration = Math.max(0.05, buffer.duration / playbackRate)
  const outLength = Math.max(1, Math.ceil(outDuration * targetSr))
  if (outLength > MAX_RENDER_SAMPLES) {
    throw new Error(
      'Rendered audio exceeds the 30-minute safe browser memory limit. Trim the clip or increase playback speed.',
    )
  }

  const offline = new OfflineAudioContext(targetCh, outLength, targetSr)
  const src = offline.createBufferSource()
  src.buffer = buffer
  src.playbackRate.value = playbackRate

  // 5-band Equalizer chain
  let node: AudioNode = src
  EQ_BANDS.forEach((band, idx) => {
    const gainDb = effects.eqGains[idx] ?? 0
    if (Math.abs(gainDb) > 0.05) {
      const filter = offline.createBiquadFilter()
      filter.type = band.type
      filter.frequency.value = band.freq
      filter.Q.value = 1.1
      filter.gain.value = gainDb
      node.connect(filter)
      node = filter
    }
  })

  // Master Volume + Fade In / Fade Out envelope
  const gainNode = offline.createGain()
  const baseVol = Math.max(0, Math.min(3, effects.volume ?? 1))
  const fadeIn = Math.max(0, Math.min(outDuration * 0.48, effects.fadeInSec || 0))
  const fadeOut = Math.max(0, Math.min(outDuration * 0.48, effects.fadeOutSec || 0))

  if (fadeIn > 0.01) {
    gainNode.gain.setValueAtTime(0.0001, 0)
    gainNode.gain.linearRampToValueAtTime(baseVol, fadeIn)
  } else {
    gainNode.gain.setValueAtTime(baseVol, 0)
  }

  if (fadeOut > 0.01) {
    gainNode.gain.setValueAtTime(baseVol, Math.max(fadeIn, outDuration - fadeOut))
    gainNode.gain.linearRampToValueAtTime(0.0001, outDuration)
  }

  node.connect(gainNode)
  gainNode.connect(offline.destination)
  src.start(0)

  return offline.startRendering()
}

/**
 * Encodes an AudioBuffer into a lossless 16-bit PCM WAV Blob (0 dependencies).
 */
export function encodeAudioBufferToWav(buffer: AudioBuffer): Blob {
  if (buffer.length > MAX_RENDER_SAMPLES) {
    throw new Error('Audio exceeds the 30-minute safe WAV export limit. Export as MP3 or trim the clip.')
  }
  const numChannels = Math.min(2, buffer.numberOfChannels)
  const sampleRate = buffer.sampleRate
  const numFrames = buffer.length
  const bytesPerSample = 2
  const blockAlign = numChannels * bytesPerSample
  const dataSize = numFrames * blockAlign
  const out = new ArrayBuffer(44 + dataSize)
  const view = new DataView(out)

  const writeStr = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(offset + i, s.charCodeAt(i))
  }

  writeStr(0, 'RIFF')
  view.setUint32(4, 36 + dataSize, true)
  writeStr(8, 'WAVE')
  writeStr(12, 'fmt ')
  view.setUint32(16, 16, true) // PCM chunk size
  view.setUint16(20, 1, true) // PCM format
  view.setUint16(22, numChannels, true)
  view.setUint32(24, sampleRate, true)
  view.setUint32(28, sampleRate * blockAlign, true)
  view.setUint16(32, blockAlign, true)
  view.setUint16(34, 16, true) // bits per sample
  writeStr(36, 'data')
  view.setUint32(40, dataSize, true)

  const channels: Float32Array[] = []
  for (let ch = 0; ch < numChannels; ch++) channels.push(buffer.getChannelData(ch))

  let offset = 44
  for (let i = 0; i < numFrames; i++) {
    for (let ch = 0; ch < numChannels; ch++) {
      const sample = Math.max(-1, Math.min(1, channels[ch][i]))
      view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true)
      offset += 2
    }
  }

  return new Blob([out], { type: 'audio/wav' })
}

function buildId3v2TagBytes(tags?: AudioId3Tags): Uint8Array | null {
  if (!tags) return null
  const enc = new TextEncoder()
  const frames: Uint8Array[] = []

  const writeSyncsafe = (arr: Uint8Array, offset: number, val: number) => {
    arr[offset] = (val >>> 21) & 0x7f
    arr[offset + 1] = (val >>> 14) & 0x7f
    arr[offset + 2] = (val >>> 7) & 0x7f
    arr[offset + 3] = val & 0x7f
  }

  const addTextFrame = (id: string, value?: string) => {
    const clean = value?.trim()
    if (!clean) return
    const textBytes = enc.encode(clean)
    const body = new Uint8Array(1 + textBytes.length)
    body[0] = 3 // UTF-8 encoding (spec-compliant in ID3v2.4)
    body.set(textBytes, 1)
    const frame = new Uint8Array(10 + body.length)
    frame.set(enc.encode(id), 0)
    writeSyncsafe(frame, 4, body.length)
    frame.set(body, 10)
    frames.push(frame)
  }

  addTextFrame('TIT2', tags.title)
  addTextFrame('TPE1', tags.artist)
  addTextFrame('TALB', tags.album)
  addTextFrame('TDRC', tags.year)
  addTextFrame('TCON', tags.genre)

  if (
    tags.coverBytes &&
    tags.coverBytes.byteLength > 0 &&
    tags.coverBytes.byteLength <= MAX_COVER_ART_BYTES
  ) {
    const safeMime =
      tags.coverMime === 'image/png' || tags.coverMime === 'image/jpeg'
        ? tags.coverMime
        : 'image/jpeg'
    const mime = enc.encode(safeMime)
    const body = new Uint8Array(1 + mime.length + 1 + 1 + 1 + tags.coverBytes.byteLength)
    let p = 0
    body[p++] = 0 // ISO-8859-1 MIME string
    body.set(mime, p)
    p += mime.length
    body[p++] = 0 // null terminator
    body[p++] = 3 // Front cover
    body[p++] = 0 // empty description null terminator
    body.set(tags.coverBytes, p)

    const frame = new Uint8Array(10 + body.length)
    frame.set(enc.encode('APIC'), 0)
    writeSyncsafe(frame, 4, body.length)
    frame.set(body, 10)
    frames.push(frame)
  }

  if (!frames.length) return null
  const bodySize = frames.reduce((s, f) => s + f.byteLength, 0)
  const out = new Uint8Array(10 + bodySize)
  out[0] = 0x49 // 'I'
  out[1] = 0x44 // 'D'
  out[2] = 0x33 // '3'
  out[3] = 4 // ID3v2.4 (supports UTF-8 text frames natively)
  out[4] = 0
  out[5] = 0
  writeSyncsafe(out, 6, bodySize)
  let pos = 10
  for (const f of frames) {
    out.set(f, pos)
    pos += f.byteLength
  }
  return out
}

/**
 * Encodes an AudioBuffer to MP3 locally using @breezystack/lamejs with optional ID3v2.4 tags & cover art.
 */
export async function encodeAudioBufferToMp3(
  buffer: AudioBuffer,
  bitrateKbps = 192,
  id3?: AudioId3Tags,
): Promise<Blob> {
  if (buffer.length > MAX_RENDER_SAMPLES) {
    throw new Error('Audio exceeds the 30-minute safe MP3 export limit. Trim the clip and try again.')
  }
  const lameMod = await import('@breezystack/lamejs')
  const Mp3Encoder = lameMod.Mp3Encoder || lameMod.default?.Mp3Encoder
  if (!Mp3Encoder) {
    throw new Error('MP3 encoder module failed to initialize.')
  }
  const numChannels = Math.min(2, buffer.numberOfChannels)
  const sampleRate = buffer.sampleRate
  const encoder = new Mp3Encoder(numChannels, sampleRate, bitrateKbps)

  const floatToInt16 = (f32: Float32Array): Int16Array => {
    const out = new Int16Array(f32.length)
    for (let i = 0; i < f32.length; i++) {
      const s = Math.max(-1, Math.min(1, f32[i]))
      out[i] = s < 0 ? s * 0x8000 : s * 0x7fff
    }
    return out
  }

  const left = floatToInt16(buffer.getChannelData(0))
  const right = numChannels === 2 ? floatToInt16(buffer.getChannelData(1)) : left
  const chunkSize = 1152
  const mp3Chunks: BlobPart[] = []

  const id3Header = buildId3v2TagBytes(id3)
  if (id3Header) mp3Chunks.push(id3Header.slice())

  for (let i = 0; i < left.length; i += chunkSize) {
    const leftChunk = left.subarray(i, i + chunkSize)
    const encoded =
      numChannels === 2
        ? encoder.encodeBuffer(leftChunk, right.subarray(i, i + chunkSize))
        : encoder.encodeBuffer(leftChunk)
    if (encoded.length > 0) mp3Chunks.push(new Uint8Array(encoded))
  }

  const flushed = encoder.flush()
  if (flushed.length > 0) mp3Chunks.push(new Uint8Array(flushed))

  return new Blob(mp3Chunks, { type: 'audio/mpeg' })
}
