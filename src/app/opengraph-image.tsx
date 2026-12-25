import { ImageResponse } from 'next/og'

export const alt = 'Vellum | Free Online PDF, Word, Markdown & Passport Photo Studio'
export const size = {
  width: 1200,
  height: 630,
}
export const contentType = 'image/png'

export default function OpenGraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          height: '100%',
          width: '100%',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          padding: '64px 72px',
          background: 'linear-gradient(135deg, #090d16 0%, #111827 55%, #1e1b4b 100%)',
          color: '#ffffff',
          fontFamily: 'system-ui, sans-serif',
        }}
      >
        {/* Top brand row */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '20px' }}>
          <div
            style={{
              width: '68px',
              height: '68px',
              borderRadius: '18px',
              background: 'linear-gradient(135deg, #4f46e5 0%, #7c3aed 55%, #c026d3 100%)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: '38px',
              fontWeight: 800,
              color: '#ffffff',
            }}
          >
            V
          </div>
          <div style={{ display: 'flex', flexDirection: 'column' }}>
            <span style={{ fontSize: '34px', fontWeight: 800, letterSpacing: '-0.02em' }}>
              Vellum
            </span>
            <span style={{ fontSize: '18px', color: '#a5b4fc' }}>
              Open-Source Browser Studio
            </span>
          </div>
        </div>

        {/* Center headline */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
          <div
            style={{
              fontSize: '58px',
              fontWeight: 800,
              lineHeight: 1.1,
              letterSpacing: '-0.03em',
              maxWidth: '960px',
            }}
          >
            PDF, Word, Markdown & Passport Photo tools in one tab.
          </div>
          <div style={{ fontSize: '24px', color: '#cbd5e1', maxWidth: '880px' }}>
            100% local in your browser. No login, no uploads, no limits.
          </div>
        </div>

        {/* Bottom feature pills */}
        <div style={{ display: 'flex', gap: '14px', flexWrap: 'wrap' }}>
          {['PDF Editor & Sign', 'Word (.docx)', 'Markdown', 'Passport & BG', 'OCR & QR', 'Diff'].map(
            (pill) => (
              <div
                key={pill}
                style={{
                  padding: '10px 20px',
                  borderRadius: '999px',
                  background: 'rgba(255,255,255,0.09)',
                  border: '1px solid rgba(255,255,255,0.16)',
                  fontSize: '18px',
                  fontWeight: 600,
                  color: '#f8fafc',
                }}
              >
                {pill}
              </div>
            ),
          )}
        </div>
      </div>
    ),
    { ...size },
  )
}
