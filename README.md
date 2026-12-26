# Vellum: Open-Source PDF, Word, Markdown, Photo & Utility Studio

**Vellum** is a free, open-source, 100% browser-based document and photo studio built with Next.js 16 (App Router) and TypeScript. Everything runs locally in browser memory with **no login, no sign-up, no server uploads, and zero file storage**. Close the browser tab and your files clear automatically.

Installable as a **PWA (Progressive Web App)** for offline desktop & mobile use.

## Features

### PDF Suite
- **PDF Editor & Annotator**: Click to add inline text (with floating Bold, Italic, Underline, font size, and color toolbar), insert images & signatures with direct 8-handle corner/edge drag-resize, draw freehand, highlight, draw boxes, whiteout/redact, and export real PDFs.
- **Sign PDF**: Built-in signature modal supporting freehand drawing, typed script styles, or uploaded signature images.
- **Merge PDFs**: Combine multiple PDFs, then either quick-download or jump straight into visual page-by-page preview/reordering or the PDF Editor before exporting.
- **Split, Rotate & Organize**: Visual thumbnail grid with drag-and-drop page reordering, 90° rotation, deletion, page-range extraction (`1-3, 5, 7-9`), and split-every-page to ZIP.
- **Images to PDF**: Convert JPG/PNG/WebP images to PDF with A4/Letter/Fit sizing, orientation, 1-up/2-up/4-up grid layouts, margin presets + custom margins, drag-and-drop sorting, and a live page preview.
- **PDF to Images**: Render pages at up to 3x resolution as PNG, JPEG, or WebP (individual or ZIP).
- **PDF Security & Utilities**: Password-protect (128-bit RC4 with print/copy/edit permissions), unlock with known password, flatten interactive AcroForm fields, crop page margins, convert to grayscale, add watermarks, headers/footers (`{page}` / `{total}`), edit metadata, or compress file size.

### Word Document Studio
- Built-in rich text document editor (TipTap/ProseMirror) on an A4 paper canvas with headings, fonts, colors, highlights, alignments, lists, checklists, tables, inline images, links, templates (Resume, Invoice, Meeting Notes), Find & Replace, and zoom.
- Open and edit `.docx`, `.md`, `.pdf`, `.html`, or `.txt` files directly.
- Export to **Word (`.docx`)**, **PDF (`.pdf`)**, or **Markdown (`.md`)**, or switch to Markdown Studio in one click.

### Markdown Studio & Viewer
- Live `Write` / `Split` / `Reader` modes with GitHub-Flavored Markdown, syntax-highlighted code blocks, tables, checklists, document outline (TOC), templates, and preview themes (GitHub Clean, Editorial Serif, Midnight Dark).
- Open `.md`, `.docx`, or `.pdf` files and export to `.md`, `.pdf`, `.docx`, or `.html`.

### Photo & Passport Studio
- **Background Removal & Replacement**: Instant 100% local edge-aware background removal, Click-to-Sample eyedropper, Erase/Restore refine brush, and optional deep cutout. Swap to Pure White, Passport Blue, Sky Blue, Light Blue, Red, Transparent, or any custom color.
- **Passport & ID Presets (300 DPI)**: US 2x2 in, UK/EU/Schengen 35x45 mm, India 35x45 mm, Pakistan 35x45 mm, Canada 50x70 mm, China 33x48 mm, social presets, custom pixels with aspect lock, and head/eye alignment guides.
- **Printable Passport Sheet**: Live sheet preview, `4x6 in` / `5x7 in` / `A4` paper sizes, configurable copy count, `300 / 450 / 600 DPI`, dashed cut lines, and **JPG or exact-scale PDF** download.
- **Adjustments, Watermark & Expanded Batch Converter**: Brightness, contrast, saturation, blur, grayscale, sepia, corner radius / circle avatar, Hold-to-Compare original, live estimated output size (`~KB`), text/logo watermarks, iPhone **HEIC/HEIF**, **SVG** (1x/2x/4x), **TIFF**, **BMP**, **AVIF**, **GIF**, multi-size **Favicon `.ico`**, and full **App Icon Pack ZIP** (`16` to `512` px).

### Extras (Archives, Ebooks, Fonts, OCR, QR/Barcode & Diff)
- **Archive Extractor & Converter**: Browse, search, preview text/images inside, extract, create, and convert `.zip`, `.tar`, `.tar.gz`, `.tgz`, and `.gz` archives locally.
- **Ebook Reader & EPUB Converter**: Read `.epub` books with Light/Sepia/Dark themes and chapter TOC, convert EPUB to PDF/Word/Markdown/HTML/TXT, or compile Markdown/Word/HTML into valid EPUB 3.0 ebooks.
- **Font Converter & Previewer**: Convert between `TTF`, `OTF`, `WOFF`, and `SVG Font` locally with live typography specimen testing, waterfall view, glyph inspector, and `@font-face` CSS export.
- **OCR Text Scanner**: Local WebAssembly OCR (`tesseract.js`) for scanned PDFs and photos in 9 languages, with direct Word/Markdown handoff.
- **QR Code & Barcode Studio**: Generate QR codes (URL/Text, Wi-Fi, Email, Phone) and barcodes (`CODE128`, `CODE39`, `EAN-13`, `UPC`, `ITF-14`, `MSI`) as PNG or SVG, plus scan QR codes from images or live webcam.
- **Document & Text Diff Compare**: Compare two `.pdf`, `.docx`, `.md`, or text/code files with highlighted line or word differences.

### Universal Smart Dropzone & Session Navigation
- Drop any file on the home screen for automatic tool suggestions, press `Ctrl+K` / `⌘K` to jump anywhere, and use the **Back** button in the header to return to previous tools with your open work preserved in session RAM.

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
