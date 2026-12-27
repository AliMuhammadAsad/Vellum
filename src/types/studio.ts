export type StudioToolId =
  | 'home'
  | 'pdf-edit'
  | 'pdf-merge'
  | 'pdf-organize'
  | 'pdf-from-images'
  | 'pdf-to-images'
  | 'pdf-tools'
  | 'word-studio'
  | 'markdown-studio'
  | 'photo-studio'
  | 'photo-convert'
  | 'converter-hub'
  | 'ocr-studio'
  | 'qr-studio'
  | 'diff-studio'
  | 'archive-studio'
  | 'ebook-studio'
  | 'font-studio'
  | 'office-studio'
  | 'audio-studio'

export type ToolCategory = 'pdf' | 'word' | 'markdown' | 'photo' | 'audio' | 'convert' | 'utilities'

export interface ToolDefinition {
  id: StudioToolId
  title: string
  shortTitle: string
  description: string
  category: ToolCategory
  keywords: string[]
  badge?: string
  accepts?: string[]
}

export interface HandoffPayload {
  file?: File
  files?: File[]
  html?: string
  markdown?: string
  fileName?: string
  photoMode?: 'editor' | 'passport' | 'convert'
}

export interface ToastMessage {
  id: string
  type: 'success' | 'error' | 'info'
  title: string
  description?: string
}

export const TOOL_CATALOG: ToolDefinition[] = [
  {
    id: 'pdf-edit',
    title: 'PDF Editor, Signer & Redactor',
    shortTitle: 'Edit PDF',
    description: 'Type directly on pages, place signatures/logos, draw freehand with mouse or touch, and permanently redact sensitive text.',
    category: 'pdf',
    keywords: ['edit pdf', 'annotate', 'sign', 'insert image', 'add text', 'draw', 'redact', 'whiteout'],
    badge: 'Popular',
    accepts: ['.pdf'],
  },
  {
    id: 'pdf-merge',
    title: 'Merge PDFs',
    shortTitle: 'Merge PDF',
    description: 'Stitch multiple PDF documents together, preview every page, and drag-sort them before downloading.',
    category: 'pdf',
    keywords: ['merge', 'combine', 'join', 'concat', 'pdf'],
    accepts: ['.pdf'],
  },
  {
    id: 'pdf-organize',
    title: 'Split, Rotate & Organize PDF',
    shortTitle: 'Organize PDF',
    description: 'Extract custom page ranges (e.g. 1-3, 5), rotate sideways scans, delete pages, or split every page into a ZIP.',
    category: 'pdf',
    keywords: ['split', 'extract', 'rotate', 'delete pages', 'reorder', 'organize'],
    accepts: ['.pdf'],
  },
  {
    id: 'pdf-from-images',
    title: 'Images to PDF',
    shortTitle: 'Images to PDF',
    description: 'Pack JPG, PNG, or WebP images into a print-ready PDF with live margin presets and 1-up, 2-up, or 4-up grids.',
    category: 'pdf',
    keywords: ['jpg to pdf', 'png to pdf', 'image to pdf', 'photo to pdf', 'layout', 'grid'],
    accepts: ['image/*'],
  },
  {
    id: 'pdf-to-images',
    title: 'PDF to Images & Embedded Photos',
    shortTitle: 'PDF to Images',
    description: 'Render full PDF pages to PNG/JPEG/WebP, or pull out raw embedded JPEG photographs without rasterizing.',
    category: 'pdf',
    keywords: ['pdf to jpg', 'pdf to png', 'render', 'rasterize', 'extract images'],
    accepts: ['.pdf'],
  },
  {
    id: 'pdf-tools',
    title: 'Compress, Watermark, Protect & Unlock',
    shortTitle: 'PDF Utilities',
    description: 'Shrink scanned PDFs with size-savings preview, add watermarks/headers, crop margins, grayscale, password-protect, or unlock.',
    category: 'pdf',
    keywords: ['watermark', 'page numbers', 'compress', 'protect', 'password', 'encrypt', 'unlock', 'flatten', 'forms', 'crop', 'grayscale'],
    accepts: ['.pdf'],
  },
  {
    id: 'word-studio',
    title: 'Word Document Studio',
    shortTitle: 'Word Studio',
    description: 'Built-in Word-like editor. Open, edit, and style .docx files with tables, images & fonts, then export to Word, PDF, or Markdown.',
    category: 'word',
    keywords: ['word', 'docx', 'editor', 'rich text', 'document', 'word to pdf', 'edit docx', 'writer'],
    badge: 'Editor',
    accepts: ['.docx', '.md', '.txt', '.html', '.pdf'],
  },
  {
    id: 'markdown-studio',
    title: 'Markdown Studio & Viewer',
    shortTitle: 'Markdown Studio',
    description: 'Live split-pane Markdown editor & viewer with GitHub styling, syntax highlighting, TOC, and instant PDF / Word export.',
    category: 'markdown',
    keywords: ['markdown', 'md', 'viewer', 'preview', 'md to pdf', 'md to word', 'docx to md', 'pdf to md'],
    badge: 'Editor',
    accepts: ['.md', '.markdown', '.txt', '.docx', '.pdf'],
  },
  {
    id: 'photo-studio',
    title: 'Photo & Passport Studio',
    shortTitle: 'Photo & Passport',
    description: 'Resize by pixels/mm, crop passport sizes, remove & swap backgrounds (white, blue, custom), refine edges, and print passport sheets.',
    category: 'photo',
    keywords: ['photo', 'image', 'passport', 'background', 'remove bg', 'white background', 'blue background', 'resize', 'crop', 'filter'],
    badge: 'Passport Ready',
    accepts: ['image/*'],
  },
  {
    id: 'photo-convert',
    title: 'Batch Image Converter (HEIC, SVG, TIFF, ICO)',
    shortTitle: 'Convert Photos',
    description: 'Convert iPhone HEIC, SVG, TIFF, PNG, JPEG, WebP, AVIF, BMP, and multi-size Favicon .ico / App Icon Packs.',
    category: 'photo',
    keywords: ['convert image', 'heic to jpg', 'svg to png', 'tiff', 'bmp', 'avif', 'ico', 'favicon', 'png to jpg', 'webp', 'batch', 'resize'],
    badge: 'HEIC + ICO',
    accepts: ['image/*', '.heic', '.heif', '.tif', '.tiff', '.svg'],
  },
  {
    id: 'converter-hub',
    title: 'Universal Document Converter',
    shortTitle: 'All Converters',
    description: 'Convert Word ↔ PDF, Markdown ↔ PDF, Word ↔ Markdown, and PDF → Word/Markdown with one-click editor handoff.',
    category: 'convert',
    keywords: ['convert', 'word to pdf', 'pdf to word', 'markdown to pdf', 'markdown to word', 'pdf to markdown', 'docx'],
    badge: 'All-in-One',
    accepts: ['.pdf', '.docx', '.md', '.txt', '.html'],
  },
  {
    id: 'ocr-studio',
    title: 'OCR Text Scanner (PDF & Images)',
    shortTitle: 'OCR Scanner',
    description: 'Extract editable text from scanned PDFs and photos in 9 languages locally, then open in Word or Markdown.',
    category: 'utilities',
    keywords: ['ocr', 'scan', 'scanned pdf', 'image to text', 'extract text', 'tesseract'],
    badge: 'Local OCR',
    accepts: ['.pdf', 'image/*'],
  },
  {
    id: 'qr-studio',
    title: 'QR Code & Barcode Studio',
    shortTitle: 'QR & Barcode',
    description: 'Generate custom QR codes (URL, Wi-Fi, vCard) and barcodes (EAN, UPC, Code128), or scan QR codes via image or webcam.',
    category: 'utilities',
    keywords: ['qr', 'qr code', 'barcode', 'ean13', 'code128', 'upc', 'scanner', 'webcam', 'wifi'],
  },
  {
    id: 'diff-studio',
    title: 'Document & Text Diff Compare',
    shortTitle: 'Diff Compare',
    description: 'Compare two versions of a PDF, Word (.docx), Markdown, or text file side-by-side with highlighted additions and deletions.',
    category: 'utilities',
    keywords: ['diff', 'compare', 'changes', 'side by side', 'pdf compare', 'word compare'],
    accepts: ['.pdf', '.docx', '.md', '.txt'],
  },
  {
    id: 'archive-studio',
    title: 'Archive Extractor & Converter',
    shortTitle: 'Archives',
    description: 'Browse, preview, extract, create, and convert ZIP, TAR, TAR.GZ, TGZ, and GZ archives locally in your browser.',
    category: 'utilities',
    keywords: ['zip', 'unzip', 'tar', 'tar.gz', 'gzip', 'extract', 'archive', 'compress'],
    badge: 'New',
    accepts: ['.zip', '.tar', '.gz', '.tgz'],
  },
  {
    id: 'ebook-studio',
    title: 'Ebook Reader & EPUB Converter',
    shortTitle: 'Ebook / EPUB',
    description: 'Read EPUB ebooks with Light/Sepia/Dark themes, convert EPUB to PDF/Word/Markdown, or compile Markdown/Word into EPUB 3.0.',
    category: 'utilities',
    keywords: ['epub', 'ebook', 'epub to pdf', 'epub to word', 'markdown to epub', 'book reader'],
    badge: 'New',
    accepts: ['.epub', '.md', '.docx'],
  },
  {
    id: 'font-studio',
    title: 'Font Converter & Previewer',
    shortTitle: 'Fonts',
    description: 'Convert TTF, OTF, WOFF, and SVG fonts locally with live typography testing, glyph inspector, and @font-face CSS.',
    category: 'utilities',
    keywords: ['font', 'ttf', 'otf', 'woff', 'font converter', 'glyph', 'typography', 'font-face'],
    accepts: ['.ttf', '.otf', '.woff'],
  },
  {
    id: 'office-studio',
    title: 'Excel, CSV & PowerPoint Studio',
    shortTitle: 'Excel & PPTX',
    description: 'Edit cells, sort/filter tables, convert Excel & CSV to multi-sheet PDF/JSON/Markdown, and convert PowerPoint (.pptx).',
    category: 'convert',
    keywords: ['excel', 'xlsx', 'csv', 'pdf to excel', 'excel to pdf', 'powerpoint', 'pptx', 'pptx to pdf', 'spreadsheet'],
    accepts: ['.xlsx', '.csv', '.tsv', '.pptx', '.pdf'],
  },
  {
    id: 'audio-studio',
    title: 'Audio Studio, Trimmer & Converter',
    shortTitle: 'Audio Studio',
    description: 'Visual waveform trimmer, volume/normalize, speed & pitch, 1-click EQ, silence remover, track joiner, voice recorder, and MP3/WAV/Video-to-Audio converter.',
    category: 'audio',
    keywords: ['audio', 'mp3', 'wav', 'trim', 'cut', 'waveform', 'join', 'merge audio', 'voice recorder', 'ringtone', 'video to mp3', 'extract audio', 'equalizer', 'pitch', 'speed', 'id3'],
    badge: 'New',
    accepts: ['audio/*', 'video/*', '.mp3', '.wav', '.ogg', '.flac', '.m4a', '.mp4', '.mov'],
  },
]
