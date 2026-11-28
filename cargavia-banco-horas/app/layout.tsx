import type { Metadata } from 'next'
import { Inter } from 'next/font/google'
import './globals.css'

const inter = Inter({ subsets: ['latin'], variable: '--font-inter', display: 'swap' })

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL ?? 'http://localhost:3000'),
  title: { default: 'Cargavia · Banco de Horas', template: '%s · Cargavia' },
  description: 'Painel de banco de horas que vira decisão: mede, comunica aos gestores e cobra a eficácia. Empresa e dados fictícios (portfólio).',
  openGraph: { title: 'Cargavia · Banco de Horas', description: 'Case de portfólio · empresa e dados fictícios', type: 'website', locale: 'pt_BR' },
  robots: { index: false, follow: false },
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="pt-BR" className={inter.variable}>
      <body className="min-h-screen antialiased">{children}</body>
    </html>
  )
}
