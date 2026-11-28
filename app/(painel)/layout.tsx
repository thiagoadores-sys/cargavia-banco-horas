import { Suspense } from 'react'
import Link from 'next/link'
import { sair } from '@/app/actions/auth'
import { Logo } from '@/components/Logo'
import { NavTabs } from '@/components/painel/NavTabs'
import { perfilAtual } from '@/lib/perfil'

const PAPEIS: Record<string, string> = { mestre: 'Mestre', diretor: 'Diretor', consultor: 'Consultor', gestor: 'Gestor', rh: 'RH' }
const AREA: Record<string, string> = { gestor: 'Área do gestor', rh: 'Recursos Humanos' }

export default async function PainelLayout({ children }: { children: React.ReactNode }) {
  const { supabase, perfil } = await perfilAtual()
  const { count } = await supabase.from('notificacoes').select('id', { count: 'exact', head: true }).eq('lida', false)
  const naoLidas = count ?? 0

  return (
    <div className="min-h-screen">
      <header className="border-b border-borda bg-superficie">
        <div className="mx-auto flex max-w-[1400px] items-center justify-between gap-4 px-4 pt-4 sm:px-6">
          <div className="flex items-center gap-4">
            <Link href="/inicio" aria-label="Início"><Logo /></Link>
            <span className="hidden h-8 w-px bg-borda sm:block" aria-hidden="true" />
            <div className="hidden sm:block">
              <p className="text-sm font-semibold">Banco de Horas · {AREA[perfil?.papel] ?? 'Diretoria'}</p>
              <p className="text-xs text-suave">Dados fictícios para portfólio</p>
            </div>
          </div>
          <div className="flex items-center gap-3 text-sm">
            <Link href="/notificacoes" aria-label={`Notificações: ${naoLidas} não lidas`}
              className="relative flex h-10 w-10 items-center justify-center rounded-lg border border-borda hover:border-laranja">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M6 16V11a6 6 0 0112 0v5l2 2H4z" /><path d="M10 20a2 2 0 004 0" /></svg>
              {naoLidas > 0 && <span className="absolute -right-1.5 -top-1.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-laranja px-1 text-[11px] font-bold text-black">{naoLidas}</span>}
            </Link>
            <div className="text-right">
              <p className="font-medium">{perfil?.nome ?? perfil?.email}</p>
              <p className="text-xs text-laranja">{PAPEIS[perfil?.papel ?? ''] ?? '—'}{perfil?.is_admin ? ' · Admin' : ''}</p>
            </div>
            <form action={sair}>
              <button className="rounded-lg border border-borda px-3 py-1.5 text-suave hover:border-laranja hover:text-texto">Sair</button>
            </form>
          </div>
        </div>
        <div className="mx-auto max-w-[1400px] px-4 sm:px-6">
          <Suspense><NavTabs papel={perfil?.papel ?? 'gestor'} admin={!!perfil?.is_admin} /></Suspense>
        </div>
      </header>
      <main className="mx-auto max-w-[1400px] px-4 py-6 sm:px-6">{children}</main>
    </div>
  )
}
