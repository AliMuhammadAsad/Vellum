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

export type ToolCategory = 'pdf' | 'word' | 'markdown' | 'photo' | 'convert' | 'utilities'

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
    title: 'PDF Editor & Annotator',
    shortTitle: 'Edit PDF',
    description: 'Add text, insert images & signatures, draw, highlight, whiteout, and export real PDFs.',
    category: 'pdf',
    keywords: ['edit pdf', 'annotate', 'sign', 'insert image', 'add text', 'draw', 'redact', 'whiteout'],
    badge: 'Popular',
    accepts: ['.pdf'],
  },
  {
    id: 'pdf-merge',
    title: 'Merge PDFs',
    shortTitle: 'Merge PDF',
    description: 'Combine multiple PDFs in any order with live page previews and drag-and-drop sorting.',
    category: 'pdf',
    keywords: ['merge', 'combine', 'join', 'concat', 'pdf'],
    accepts: ['.pdf'],
  },
  {
    id: 'pdf-organize',
    title: 'Split, Rotate & Organize PDF',
    shortTitle: 'Organize PDF',
    description: 'Visual page grid to reorder, rotate, delete, or extract selected pages into new PDFs.',
    category: 'pdf',
    keywords: ['split', 'extract', 'rotate', 'delete pages', 'reorder', 'organize'],
    accepts: ['.pdf'],
  },
  {
    id: 'pdf-from-images',
    title: 'Images to PDF',
    shortTitle: 'Images to PDF',
    description: 'Turn JPG, PNG, or WebP photos into a custom PDF with page sizes, margins, and 1/2/4-up layouts.',
    category: 'pdf',
    keywords: ['jpg to pdf', 'png to pdf', 'image to pdf', 'photo to pdf', 'layout', 'grid'],
    accepts: ['image/*'],
  },
  {
    id: 'pdf-to-images',
    title: 'PDF to Images',
    shortTitle: 'PDF to Images',
    description: 'Export every PDF page as crisp PNG, JPEG, or WebP images individually or in a single ZIP.',
    category: 'pdf',
    keywords: ['pdf to jpg', 'pdf to png', 'render', 'rasterize', 'extract images'],
    accepts: ['.pdf'],
  },
  {
    id: 'pdf-tools',
    title: 'Watermark, Protect, Unlock, Crop & Compress',
    shortTitle: 'PDF Utilities',
    description: 'Watermark, password-protect, unlock, flatten forms, crop margins, grayscale, headers/footers, and compress PDFs.',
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
    description: 'Convert Excel (.xlsx) & CSV to PDF/JSON/Markdown, extract PDF tables to Excel, and convert PowerPoint (.pptx) to PDF/Markdown/Images.',
    category: 'convert',
    keywords: ['excel', 'xlsx', 'csv', 'pdf to excel', 'excel to pdf', 'powerpoint', 'pptx', 'pptx to pdf', 'spreadsheet'],
    badge: 'New',
    accepts: ['.xlsx', '.csv', '.tsv', '.pptx', '.pdf'],
  },
]
