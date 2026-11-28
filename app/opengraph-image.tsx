import { ImageResponse } from 'next/og'

// Prévia ao compartilhar o link (WhatsApp, LinkedIn): nome + logo do projeto
export const alt = 'Cargavia · Banco de Horas — projeto de portfólio'
export const size = { width: 1200, height: 630 }
export const contentType = 'image/png'

export default function OG() {
  return new ImageResponse(
    (
      <div style={{ width: '100%', height: '100%', display: 'flex', flexDirection: 'column', justifyContent: 'center', padding: 80, background: '#0B0B0C', color: '#F4F4F5', fontFamily: 'sans-serif' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 24 }}>
          <svg width="120" height="120" viewBox="0 0 32 32"><rect width="32" height="32" rx="8" fill="#FF7A1A" /><path d="M8 22c4 0 4-12 8-12s4 12 8 12" fill="none" stroke="#0B0B0C" strokeWidth="3" strokeLinecap="round" /><circle cx="8" cy="22" r="2.4" fill="#0B0B0C" /><circle cx="24" cy="22" r="2.4" fill="#0B0B0C" /></svg>
          <div style={{ display: 'flex', flexDirection: 'column' }}>
            <div style={{ fontSize: 72, fontWeight: 800 }}>Cargavia</div>
            <div style={{ fontSize: 28, color: '#A1A1AA', letterSpacing: 6 }}>BANCO DE HORAS</div>
          </div>
        </div>
        <div style={{ marginTop: 48, fontSize: 44, fontWeight: 700, maxWidth: 1000 }}>Banco de horas que vira decisão, não só relatório.</div>
        <div style={{ marginTop: 24, fontSize: 26, color: '#FF7A1A' }}>Projeto de portfólio · empresa e dados fictícios</div>
      </div>
    ),
    size
  )
}
