import type { Metadata, Viewport } from 'next'
import { Inter, JetBrains_Mono, Plus_Jakarta_Sans } from 'next/font/google'
import { Analytics } from '@vercel/analytics/next'
import { SpeedInsights } from '@vercel/speed-insights/next'
import { PwaRegister } from '../components/PwaRegister'
import { getSiteUrl } from '../utils/siteUrl'
import '../index.css'

const inter = Inter({
  subsets: ['latin'],
  variable: '--font-inter',
  display: 'swap',
})

const plusJakarta = Plus_Jakarta_Sans({
  subsets: ['latin'],
  variable: '--font-display',
  weight: ['600', '700', '800'],
  display: 'swap',
})

const jetbrainsMono = JetBrains_Mono({
  subsets: ['latin'],
  variable: '--font-mono',
  weight: ['400', '500'],
  display: 'swap',
})

const siteUrl = getSiteUrl()

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: {
    default: 'Vellum | Free Online PDF, Word, Markdown & Passport Photo Studio',
    template: '%s | Vellum',
  },
  description:
    'Free open-source browser studio to edit, merge, split, sign, protect, and convert PDFs, edit Word (.docx) & Markdown files, make passport photos with custom backgrounds, run OCR, generate QR codes, and compare documents locally with zero uploads.',
  applicationName: 'Vellum',
  keywords: [
    'free pdf editor',
    'merge pdf online',
    'split pdf',
    'sign pdf free',
    'word to pdf',
    'pdf to word',
    'online word editor',
    'edit docx in browser',
    'markdown to pdf',
    'markdown to word',
    'markdown viewer',
    'passport photo maker',
    'change photo background to white',
    'change photo background to blue',
    'remove background free',
    'ocr pdf to text',
    'qr code generator',
    'barcode generator',
    'document diff compare',
    'no login pdf tools',
    'privacy first document editor',
  ],
  alternates: {
    canonical: '/',
  },
  openGraph: {
    type: 'website',
    url: '/',
    siteName: 'Vellum',
    title: 'Vellum | Free Online PDF, Word, Markdown & Passport Photo Studio',
    description:
      'Edit PDFs, Word docs, Markdown, and passport photos 100% locally in your browser. No login, no uploads, no limits.',
    locale: 'en_US',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Vellum | Free Online PDF, Word, Markdown & Passport Photo Studio',
    description:
      'Edit PDFs, Word docs, Markdown, and passport photos 100% locally in your browser. No login, no uploads, no limits.',
  },
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      'max-image-preview': 'large',
      'max-snippet': -1,
      'max-video-preview': -1,
    },
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: 'default',
    title: 'Vellum',
  },
  category: 'productivity',
}

export const viewport: Viewport = {
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#ffffff' },
    { media: '(prefers-color-scheme: dark)', color: '#090d16' },
  ],
}

const jsonLd = {
  '@context': 'https://schema.org',
  '@type': 'SoftwareApplication',
  name: 'Vellum',
  applicationCategory: 'UtilitiesApplication',
  operatingSystem: 'Any (Web Browser / PWA)',
  url: siteUrl,
  description:
    'Free, open-source, 100% client-side studio for editing and converting PDFs, Word documents, Markdown files, passport photos, OCR text extraction, QR/Barcodes, and document diffs.',
  offers: {
    '@type': 'Offer',
    price: '0',
    priceCurrency: 'USD',
  },
  featureList: [
    'PDF Editor, Annotator, Sign, Merge, Split, Organize, Crop, Protect & Compress',
    'Built-in Word (.docx) Rich Document Editor & Converter',
    'Live Split-Pane Markdown Editor, Viewer & PDF/Word Exporter',
    'Passport & Photo Studio with Background Replacement & Printable Sheets',
    'Local OCR Text Scanner for Scanned PDFs & Images',
    'QR Code & Barcode Generator and Scanner',
    'Side-by-Side Document & Text Diff Compare',
  ],
}

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={`${inter.variable} ${plusJakarta.variable} ${jetbrainsMono.variable}`}
    >
      <body className="antialiased selection:bg-indigo-500/20 selection:text-indigo-700 dark:selection:text-indigo-300">
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: JSON.stringify(jsonLd).replace(/</g, '\\u003c'),
          }}
        />
        {children}
        <PwaRegister />
        <SpeedInsights />
        <Analytics />
      </body>
    </html>
  )
}
