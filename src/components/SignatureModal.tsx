'use client'

import React, { useRef, useState } from 'react'
import { Check, Eraser, PenTool, Type, Upload, X } from 'lucide-react'
import { readFileAsDataUrl } from '../utils/formatters'

interface SignatureModalProps {
  open: boolean
  onClose: () => void
  onSave: (dataUrl: string) => void
}

const INK_COLORS = ['#0f172a', '#1d4ed8', '#be123c']
const SCRIPT_FONTS = [
  { label: 'Classic Script', css: 'italic 44px "Brush Script MT", "Segoe Script", Georgia, cursive' },
  { label: 'Elegant Serif', css: 'italic 38px Georgia, "Times New Roman", serif' },
  { label: 'Clean Modern', css: '600 34px "Plus Jakarta Sans", Inter, sans-serif' },
]

export const SignatureModal: React.FC<SignatureModalProps> = ({ open, onClose, onSave }) => {
  if (!open) return null
  return <SignatureModalInner onClose={onClose} onSave={onSave} />
}

const SignatureModalInner: React.FC<Omit<SignatureModalProps, 'open'>> = ({ onClose, onSave }) => {
  const [tab, setTab] = useState<'draw' | 'type' | 'upload'>('draw')
  const [inkColor, setInkColor] = useState('#0f172a')
  const [typedName, setTypedName] = useState('')
  const [fontIdx, setFontIdx] = useState(0)
  const [uploadedUrl, setUploadedUrl] = useState<string | null>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const drawingRef = useRef(false)
  const [hasStrokes, setHasStrokes] = useState(false)

  const getPos = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = canvasRef.current!.getBoundingClientRect()
    return {
      x: ((e.clientX - rect.left) / rect.width) * canvasRef.current!.width,
      y: ((e.clientY - rect.top) / rect.height) * canvasRef.current!.height,
    }
  }

  const startDraw = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const c = canvasRef.current
    if (!c) return
    c.setPointerCapture(e.pointerId)
    const ctx = c.getContext('2d')!
    const { x, y } = getPos(e)
    drawingRef.current = true
    setHasStrokes(true)
    ctx.strokeStyle = inkColor
    ctx.lineWidth = 3.2
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    ctx.beginPath()
    ctx.moveTo(x, y)
  }

  const moveDraw = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current || !canvasRef.current) return
    const ctx = canvasRef.current.getContext('2d')!
    const { x, y } = getPos(e)
    ctx.lineTo(x, y)
    ctx.stroke()
  }

  const endDraw = () => {
    drawingRef.current = false
  }

  const clearCanvas = () => {
    const c = canvasRef.current
    if (!c) return
    c.getContext('2d')?.clearRect(0, 0, c.width, c.height)
    setHasStrokes(false)
  }

  const handleConfirm = () => {
    if (tab === 'draw') {
      if (!canvasRef.current || !hasStrokes) return
      onSave(canvasRef.current.toDataURL('image/png'))
      onClose()
    } else if (tab === 'type') {
      if (!typedName.trim()) return
      const c = document.createElement('canvas')
      c.width = 560
      c.height = 160
      const ctx = c.getContext('2d')!
      ctx.fillStyle = inkColor
      ctx.font = SCRIPT_FONTS[fontIdx].css
      ctx.textBaseline = 'middle'
      ctx.textAlign = 'center'
      ctx.fillText(typedName.trim(), c.width / 2, c.height / 2)
      onSave(c.toDataURL('image/png'))
      onClose()
    } else if (tab === 'upload' && uploadedUrl) {
      onSave(uploadedUrl)
      onClose()
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 px-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
            Create Signature
          </h3>
          <button
            onClick={onClose}
            className="rounded-full p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Mode Switcher */}
        <div className="px-5 pt-4">
          <div className="grid grid-cols-3 gap-1 rounded-full bg-slate-100 p-1 text-xs font-semibold dark:bg-slate-800">
            {(
              [
                { id: 'draw', label: 'Draw', icon: PenTool },
                { id: 'type', label: 'Type', icon: Type },
                { id: 'upload', label: 'Upload', icon: Upload },
              ] as const
            ).map((item) => {
              const Icon = item.icon
              return (
                <button
                  key={item.id}
                  onClick={() => setTab(item.id)}
                  className={`flex items-center justify-center gap-1.5 rounded-full py-2 transition ${
                    tab === item.id
                      ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-700 dark:text-white'
                      : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-white'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {item.label}
                </button>
              )
            })}
          </div>
        </div>

        <div className="p-5">
          {/* Ink Color Picker */}
          {tab !== 'upload' && (
            <div className="mb-3 flex items-center justify-between text-xs">
              <div className="flex items-center gap-2">
                <span className="font-semibold text-slate-500">Ink:</span>
                {INK_COLORS.map((c) => (
                  <button
                    key={c}
                    onClick={() => setInkColor(c)}
                    className={`h-6 w-6 rounded-full border-2 transition ${
                      inkColor === c ? 'scale-110 border-indigo-500' : 'border-white shadow-xs'
                    }`}
                    style={{ backgroundColor: c }}
                  />
                ))}
              </div>
              {tab === 'draw' && (
                <button
                  onClick={clearCanvas}
                  className="flex items-center gap-1 rounded-lg px-2 py-1 font-semibold text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <Eraser className="h-3.5 w-3.5" /> Clear
                </button>
              )}
            </div>
          )}

          {tab === 'draw' && (
            <div className="overflow-hidden rounded-2xl border-2 border-dashed border-slate-200 bg-slate-50 dark:border-slate-700 dark:bg-white">
              <canvas
                ref={canvasRef}
                width={540}
                height={190}
                onPointerDown={startDraw}
                onPointerMove={moveDraw}
                onPointerUp={endDraw}
                onPointerLeave={endDraw}
                className="h-44 w-full touch-none cursor-crosshair"
              />
            </div>
          )}

          {tab === 'type' && (
            <div className="space-y-3">
              <input
                value={typedName}
                onChange={(e) => setTypedName(e.target.value)}
                placeholder="Type your full name..."
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm focus:border-indigo-400 focus:outline-none dark:border-slate-700 dark:bg-slate-800"
              />
              <div className="grid grid-cols-3 gap-2">
                {SCRIPT_FONTS.map((f, idx) => (
                  <button
                    key={f.label}
                    onClick={() => setFontIdx(idx)}
                    className={`rounded-xl border px-3 py-2 text-xs font-semibold ${
                      fontIdx === idx
                        ? 'border-indigo-500 bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300'
                        : 'border-slate-200 text-slate-600 dark:border-slate-700 dark:text-slate-300'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
              <div
                className="flex h-28 items-center justify-center rounded-2xl border border-slate-200 bg-white px-4 text-center"
                style={{
                  color: inkColor,
                  font: SCRIPT_FONTS[fontIdx].css,
                }}
              >
                {typedName.trim() || 'Your Signature'}
              </div>
            </div>
          )}

          {tab === 'upload' && (
            <label className="flex h-40 cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed border-slate-300 bg-slate-50 text-xs text-slate-500 hover:border-indigo-400 dark:border-slate-700 dark:bg-slate-800/40">
              {uploadedUrl ? (
                <img src={uploadedUrl} alt="Signature preview" className="max-h-32 object-contain" />
              ) : (
                <>
                  <Upload className="mb-2 h-6 w-6 text-indigo-500" />
                  <span className="font-semibold text-slate-700 dark:text-slate-200">
                    Click to upload PNG/JPG signature
                  </span>
                </>
              )}
              <input
                type="file"
                accept="image/*"
                className="hidden"
                onChange={async (e) => {
                  const f = e.target.files?.[0]
                  if (f) setUploadedUrl(await readFileAsDataUrl(f))
                }}
              />
            </label>
          )}
        </div>

        <div className="flex justify-end gap-2 border-t border-slate-200 px-5 py-3.5 dark:border-slate-800">
          <button
            onClick={onClose}
            className="rounded-full border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            Cancel
          </button>
          <button
            onClick={handleConfirm}
            className="flex items-center gap-1.5 rounded-full bg-rose-600 px-5 py-2 text-xs font-semibold text-white shadow-xs hover:bg-rose-500"
          >
            <Check className="h-3.5 w-3.5" />
            Insert Signature
          </button>
        </div>
      </div>
    </div>
  )
}
