# Vellum: Open-Source PDF, Word, Markdown, Office, Photo, Audio & File Studio

**Vellum** is a free, open-source, 100% browser-based studio for documents, spreadsheets, presentations, photos, audio, and file conversions built with Next.js 16 (App Router) and TypeScript. Everything runs locally in browser memory with **no login, no sign-up, no server uploads, and zero file storage**. Close the browser tab and your files clear automatically.

Installable as a **PWA (Progressive Web App)** for offline desktop & mobile use.

## Features

### PDF Suite
- **PDF Editor & Annotator**: Click or double-click to add inline text (with floating Bold, Italic, Underline, font size, and color toolbar), insert images & signatures with 8-handle corner/edge drag-resize, draw freehand (mouse & touch), highlight, draw boxes, true page-flattening **Redaction**, rotated-page coordinate support (0/90/180/270 deg), and Undo/Redo (`Ctrl+Z`/`Ctrl+Y`).
- **Full Unicode & RTL Font Support**: Embedded Noto Sans & Noto Naskh Arabic fonts so Urdu, Arabic, Euro, and non-Latin text render properly in PDF annotations, watermarks, headers, and exports.
- **Sign PDF & Fillable Forms**: Draw, type, or upload signatures; fill interactive AcroForm fields directly in the browser and export editable or flattened PDFs.
- **Merge, Split, Rotate & Organize**: Combine PDFs (with encrypted-PDF detection), jump straight into visual page-by-page reordering or the PDF Editor, rotate/delete pages, extract ranges (`1-3, 5, 7-9`), or split every page to ZIP.
- **Visual PDF Compare**: Side-by-side magenta pixel-diff comparison of two PDFs to spot visual or text changes instantly.
- **Images to PDF & PDF to Images**: Convert JPG/PNG/WebP images to PDF with A4/Letter/Fit sizing, 1-up/2-up/4-up grids, custom margins, and live preview; render PDFs at up to 3x resolution or extract raw embedded images.
- **Security, Batch & Utilities**: Password-protect (128-bit RC4), unlock with known password, batch watermark/compress multiple PDFs to ZIP, crop margins, grayscale, headers/footers (`{page}` / `{total}`), edit metadata, and compress with before/after size comparison.

### Word & Markdown Studios
- **Word Studio**: Built-in rich text editor (TipTap/ProseMirror) on an A4 paper canvas with headings, fonts, colors, highlights, tables, checklists, inline images, **KaTeX math**, **Mermaid diagrams**, templates (Resume, Invoice, Meeting Notes), Find & Replace, custom PDF page setup, and live PDF preview before export.
- **Markdown Studio**: Live `Write` / `Split` / `Reader` modes with GitHub-Flavored Markdown, syntax-highlighted code blocks, **KaTeX math (`$...$` / `$$...$$`)**, **Mermaid diagrams**, TOC outline, preview themes (GitHub Clean, Editorial Serif, Midnight Dark), and 1-click Word/PDF/HTML export.
- Open `.docx`, `.md`, `.pdf`, `.rtf`, `.odt`, `.html`, or `.txt` files directly.

### Office Studio (Excel, CSV & PowerPoint)
- **Spreadsheets (`.xlsx`, `.csv`, `.tsv`)**: Interactive inline cell editing, add/delete rows & columns, numeric-aware column sorting, live search/filter, multi-sheet export, and customizable **Vector PDF Table Export** (page size, orientation, column selection/weights, zebra striping, gridlines, live PDF preview). Also extracts tables from PDFs into `.xlsx`/`.csv`.
- **Visual PowerPoint (`.pptx`) Studio**: Renders actual 16:9 / 4:3 slides on HD canvases with theme colors, duotone image fills, custom bezier shapes, grouped logos, placeholder inheritance, and autofit text layout. Export exact-aspect-ratio 1-slide-per-page **PDF**, compact **Word (`.docx`)**, **Markdown**, **Slide PNGs ZIP**, or **Raw Media ZIP**, or hand off directly to Word/Markdown Studio.

### Photo & Passport Studio
- **Background Removal & Replacement**: Instant 100% local edge-aware background removal, Click-to-Sample eyedropper, Erase/Restore refine brush, and optional deep cutout. Swap to Pure White, Passport Blue, Sky Blue, Light Blue, Red, Transparent, or any custom color.
- **Passport & ID Presets (300 DPI)**: US 2x2 in, UK/EU/Schengen 35x45 mm, India 35x45 mm, Pakistan 35x45 mm, Canada 50x70 mm, China 33x48 mm, social presets, custom pixels, and head/eye alignment guides.
- **Printable Passport Sheet**: Live sheet preview, `4x6 in` / `5x7 in` / `A4` paper sizes, configurable copy count, `300 / 450 / 600 DPI`, dashed cut lines, and **JPG or exact-scale PDF** download.
- **Pro Photo Tools & Batch Converter**: `Ctrl+Z`/`Ctrl+Y` Undo/Redo, pure-TS **JPEG EXIF Inspector & Privacy Stripper** (wipe GPS/camera metadata), **Dominant Color Palette Extractor**, bulk rename & bulk watermark, plus iPhone **HEIC/HEIF**, **SVG** (1x/2x/4x), **TIFF**, **BMP**, **AVIF**, **GIF**, multi-size **Favicon `.ico`**, and full **App Icon Pack ZIP** (`16` to `512` px).

### Audio Studio & Multi-Track Timeline Mixer
- **Visual Waveform Editor & Trimmer**: Draggable **IN / OUT** trim handles with on-handle timestamps, draggable playhead needle with smooth scrubbing, Trim (Keep), Cut (Remove Middle), Reverse, Auto-Level Normalize, Remove Dead Silence, 1-click Ringtone Presets, live Volume/Speed/Pitch/5-Band EQ preview, Undo/Redo, and MP3 ID3v2.4 tag & album cover editor.
- **Multi-Track Timeline Mixer (Remix & Join)**: Visual multi-track timeline where you can drag clips left/right, trim clip edges visually, **Split at Playhead** to remix parts of different songs, stack tracks at `0:00` or chain end-to-end, draw **Volume Automation Curves** (fade in/out, duck middle, raise/lower volume over time per track), adjust track volume & mute **live while playing**, Pause/Resume/Scrub, Solo Play, edit individual tracks in the full Waveform Editor, and export to MP3 or WAV.
- **Audio Converter & Video-to-Audio**: Convert MP3, WAV, OGG, FLAC, M4A, or rip audio tracks directly out of MP4/MOV/WebM videos locally with configurable bitrate, sample rate, and Mono/Stereo channels.
- **Voice / Mic Recorder**: Record from your microphone with a live waveform meter and open directly in the Waveform Editor.

### Files & Tools (Archives, Ebooks, Fonts, OCR, QR/Barcode & Diff)
- **Archive Extractor & Converter**: Browse, search, preview text/JSON/SVG/images, create/extract **password-protected AES-256 ZIPs**, convert `.zip`, `.tar`, `.tar.gz`, `.tgz`, and `.gz`, and open extracted files directly in Vellum studios.
- **Ebook Reader & Converter**: Read `.epub`, `.fb2`, and DRM-free `.mobi`/`.azw3` books with Light/Sepia/Dark themes and chapter TOC; convert to PDF/Word/Markdown/HTML/TXT or compile into EPUB 3.0.
- **Font Converter & Previewer**: Convert between `TTF`, `OTF`, `WOFF`, and `SVG Font` locally with live specimen testing, waterfall view, glyph inspector, and `@font-face` CSS export.
- **OCR Text Scanner**: Local WebAssembly OCR (`tesseract.js`) for scanned PDFs and photos in 9 languages, with direct Word/Markdown handoff.
- **QR Code & Barcode Studio**: Generate QR codes (URL/Text, Wi-Fi, Email, Phone) and barcodes (`CODE128`, `CODE39`, `EAN-13`, `UPC`, `ITF-14`, `MSI`) as PNG or SVG, plus scan QR codes from images or webcam.
- **Document & Text Diff Compare**: Compare two `.pdf`, `.docx`, `.md`, or text/code files with highlighted line or word differences.

### Workspace & UX Polish
- **Global Drag-and-Drop Overlay** (drop any file anywhere to auto-route to the right studio) & **Clipboard Paste (`Ctrl+V`)**.
- **Command Palette (`Ctrl+K` / `Cmd+K`)**, **Keyboard Shortcuts Modal (`?`)**, **Bookmarkable Tool URLs (`?tool=...`)**, **Unsaved Work Guard**, **"Try with Sample"** starters, and **Dark Mode**.
- Anonymous page-view & performance metrics via Vercel Analytics & Speed Insights; your files never leave your device.

## Run Locally

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

## Build & Deploy to Vercel

```bash
npm run lint
npm run build
npm run start
```

Push this repository to GitHub and import it in [Vercel](https://vercel.com) with default Next.js settings. No environment variables, database, or backend services are required.
