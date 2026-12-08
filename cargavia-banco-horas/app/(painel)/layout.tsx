import { Suspense } from 'react'
import Link from 'next/link'
import { sair } from '@/app/actions/auth'
import { Logo } from '@/components/Logo'
import { Sidebar } from '@/components/Sidebar'
import { MenuMobile } from '@/components/MenuMobile'
import { perfilAtual } from '@/lib/perfil'

const PAPEIS: Record<string, string> = { mestre: 'Mestre', diretor: 'Diretor', consultor: 'Consultor', gestor: 'Gestor', rh: 'RH' }

// Estrutura do protótipo: menu lateral à esquerda, conteúdo à direita
export default async function PainelLayout({ children }: { children: React.ReactNode }) {
  const { supabase, perfil } = await perfilAtual()
  const { count } = await supabase.from('notificacoes').select('id', { count: 'exact', head: true }).eq('lida', false)
  const naoLidas = count ?? 0
  const iniciais = (perfil?.nome ?? perfil?.email ?? '?').split(' ').map((p) => p[0]).slice(0, 2).join('').toUpperCase()

  return (
    <div className="min-h-screen lg:flex">
      {/* Celular: barra superior compacta (o menu fica na barra inferior) */}
      <header className="nao-imprimir sticky top-0 z-30 flex items-center gap-2 border-b border-borda bg-[#111113]/95 px-4 py-2.5 backdrop-blur lg:hidden">
        <Link href="/inicio" aria-label="Início" className="mr-auto"><Logo /></Link>
        <Link href="/notificacoes" aria-label={`Notificações: ${naoLidas} não lidas`} className="relative flex h-10 w-10 items-center justify-center rounded-lg border border-borda">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M6 16V11a6 6 0 0112 0v5l2 2H4zM10 20a2 2 0 004 0" /></svg>
          {naoLidas > 0 && <span className="absolute -right-1.5 -top-1.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-laranja px-1 text-[11px] font-bold text-black">{naoLidas}</span>}
        </Link>
      </header>
      <Suspense>
        <MenuMobile papel={perfil?.papel ?? 'gestor'} admin={!!perfil?.is_admin} notif={naoLidas} nome={perfil?.nome ?? perfil?.email ?? ''}
          perfilTxt={`${PAPEIS[perfil?.papel ?? ''] ?? '—'}${perfil?.is_admin ? ' · Admin' : ''}`}
          sair={<form action={sair}><button className="min-h-12 w-full rounded-xl border border-borda text-sm font-semibold text-suave">Sair da conta</button></form>} />
      </Suspense>
      <aside className="hidden border-r border-borda bg-[#111113] px-4 lg:sticky lg:top-0 lg:flex lg:h-screen lg:w-64 lg:shrink-0 lg:flex-col lg:gap-6 lg:overflow-y-auto lg:py-6">
        <div className="px-2">
          <Link href="/inicio" aria-label="Início"><Logo /></Link>
        </div>
        <Suspense><Sidebar papel={perfil?.papel ?? 'gestor'} admin={!!perfil?.is_admin} notif={naoLidas} /></Suspense>
        <div className="mt-auto hidden items-center gap-3 rounded-2xl border border-borda p-3 lg:flex">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-superficie-2 text-sm font-bold text-laranja" aria-hidden="true">{iniciais}</span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-semibold">{perfil?.nome ?? perfil?.email}</span>
            <span className="block text-xs text-suave">{PAPEIS[perfil?.papel ?? ''] ?? '—'}{perfil?.is_admin ? ' · Admin' : ''}</span>
          </span>
          <form action={sair}>
            <button aria-label="Sair" className="flex h-9 w-9 items-center justify-center rounded-lg border border-borda text-suave hover:border-laranja hover:text-texto">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M15 4h4v16h-4M10 8l-4 4 4 4M6 12h10" /></svg>
            </button>
          </form>
        </div>
      </aside>
      <main className="min-w-0 flex-1 px-3 pb-28 pt-4 sm:px-6 lg:px-8 lg:py-8">
        <div className="mx-auto max-w-[1400px]">{children}</div>
        <p className="mx-auto mt-10 max-w-[1400px] text-xs text-neutro">Cargavia Logística é uma empresa fictícia · dados de demonstração para portfólio</p>
      </main>
    </div>
  )
}
