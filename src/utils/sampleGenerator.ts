import { PDFDocument, StandardFonts, rgb } from 'pdf-lib'
import { buildXlsxBlob } from './officeEngine'
import { createArchiveBlob } from './archiveEngine'

/**
 * Generates a lightweight 2-page sample PDF in memory for trying out PDF Suite.
 */
export async function generateSamplePdfFile(): Promise<File> {
  const pdf = await PDFDocument.create()
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold)
  const regular = await pdf.embedFont(StandardFonts.Helvetica)

  const p1 = pdf.addPage([595.28, 841.89])
  p1.drawText('Vellum Sample Document', { x: 54, y: 760, size: 22, font: bold, color: rgb(0.1, 0.14, 0.25) })
  p1.drawText('Page 1 of 2 - Try annotating, signing, highlighting, or redacting below.', {
    x: 54,
    y: 734,
    size: 11,
    font: regular,
    color: rgb(0.4, 0.45, 0.54),
  })
  p1.drawRectangle({ x: 54, y: 650, width: 487, height: 60, color: rgb(0.95, 0.96, 0.99) })
  p1.drawText('Confidential Reference ID: VLM-2026-88412', {
    x: 68,
    y: 682,
    size: 12,
    font: bold,
    color: rgb(0.15, 0.18, 0.28),
  })
  p1.drawText('Use the Redact tool to permanently flatten & erase this line on export.', {
    x: 68,
    y: 662,
    size: 10,
    font: regular,
    color: rgb(0.35, 0.4, 0.5),
  })
  p1.drawText('Signature Area:', { x: 54, y: 580, size: 12, font: bold, color: rgb(0.15, 0.18, 0.28) })
  p1.drawLine({ start: { x: 54, y: 530 }, end: { x: 260, y: 530 }, thickness: 1, color: rgb(0.6, 0.65, 0.72) })

  const p2 = pdf.addPage([595.28, 841.89])
  p2.drawText('Page 2 - Multi-Page Demo', { x: 54, y: 760, size: 18, font: bold, color: rgb(0.1, 0.14, 0.25) })
  p2.drawText('Try Split & Organize to reorder, rotate, or extract just this page.', {
    x: 54,
    y: 730,
    size: 11,
    font: regular,
    color: rgb(0.35, 0.4, 0.5),
  })

  const bytes = await pdf.save()
  return new File([bytes.slice()], 'vellum_sample.pdf', { type: 'application/pdf' })
}

/**
 * Generates a sample Excel (.xlsx) workbook with realistic quarterly data.
 */
export async function generateSampleXlsxFile(): Promise<File> {
  const blob = await buildXlsxBlob([
    {
      name: 'Quarterly Sales',
      rows: [
        ['Region', 'Product', 'Units', 'Unit Price', 'Revenue', 'Status'],
        ['North America', 'Vellum Pro Kit', '142', '$49.00', '$6,958.00', 'Shipped'],
        ['Europe', 'Studio Desk Mat', '98', '$35.00', '$3,430.00', 'Shipped'],
        ['Asia Pacific', 'USB-C Dock', '215', '$79.00', '$16,985.00', 'Processing'],
        ['South America', 'Vellum Pro Kit', '64', '$49.00', '$3,136.00', 'Delivered'],
        ['Middle East', 'Studio Desk Mat', '81', '$35.00', '$2,835.00', 'Shipped'],
      ],
    },
  ])
  return new File([blob], 'quarterly_sales_sample.xlsx', {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  })
}

/**
 * Generates a crisp sample portrait PNG for Photo & Passport Studio.
 */
export async function generateSamplePhotoFile(): Promise<File> {
  const canvas = document.createElement('canvas')
  canvas.width = 900
  canvas.height = 1100
  const ctx = canvas.getContext('2d')!

  // Soft studio backdrop
  const grad = ctx.createLinearGradient(0, 0, 0, 1100)
  grad.addColorStop(0, '#dbeafe')
  grad.addColorStop(1, '#bfdbfe')
  ctx.fillStyle = grad
  ctx.fillRect(0, 0, 900, 1100)

  // Stylized portrait silhouette (shoulders + head)
  ctx.fillStyle = '#1e293b'
  ctx.beginPath()
  ctx.ellipse(450, 1020, 320, 260, 0, Math.PI, 0)
  ctx.fill()

  ctx.fillStyle = '#f1c27d'
  ctx.fillRect(395, 620, 110, 140)
  ctx.beginPath()
  ctx.ellipse(450, 455, 165, 205, 0, 0, Math.PI * 2)
  ctx.fill()

  // Hair cap
  ctx.fillStyle = '#0f172a'
  ctx.beginPath()
  ctx.ellipse(450, 365, 172, 130, 0, Math.PI, 0)
  ctx.fill()

  // Subtle caption
  ctx.fillStyle = '#334155'
  ctx.font = 'bold 26px system-ui, sans-serif'
  ctx.textAlign = 'center'
  ctx.fillText('SAMPLE PORTRAIT (900 x 1100)', 450, 88)

  const blob = await new Promise<Blob>((resolve) =>
    canvas.toBlob((b) => resolve(b || new Blob()), 'image/png'),
  )
  return new File([blob], 'sample_portrait.png', { type: 'image/png' })
}

/**
 * Generates a sample .zip archive with JSON, Markdown, and SVG files.
 */
export async function generateSampleZipFile(): Promise<File> {
  const enc = new TextEncoder()
  const blob = await createArchiveBlob(
    [
      {
        name: 'README.md',
        bytes: enc.encode('# Sample Archive\n\nInspect, preview, extract, or convert this archive locally in Vellum.'),
      },
      {
        name: 'config/settings.json',
        bytes: enc.encode(JSON.stringify({ app: 'Vellum', version: '2.0', localOnly: true }, null, 2)),
      },
      {
        name: 'assets/badge.svg',
        bytes: enc.encode(
          '<svg xmlns="http://www.w3.org/2000/svg" width="240" height="80" viewBox="0 0 240 80"><rect width="240" height="80" rx="16" fill="#4f46e5"/><text x="120" y="48" text-anchor="middle" fill="#ffffff" font-family="system-ui" font-size="24" font-weight="bold">Vellum ZIP</text></svg>',
        ),
      },
    ],
    'zip',
  )
  return new File([blob], 'vellum_sample_bundle.zip', { type: 'application/zip' })
}
