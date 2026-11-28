'use client'
import Link from 'next/link'
import { usePathname, useSearchParams } from 'next/navigation'

type Item = { href: string; rotulo: string; icone: string; filtros?: boolean; badge?: number }
type Grupo = { titulo: string; itens: Item[] }

// Ícones em traço (mesmo desenho do protótipo)
const I: Record<string, string> = {
  relogio: 'M12 3a9 9 0 100 18 9 9 0 000-18zM12 7v5l3 2',
  indice: 'M4 19V9M10 19V5M16 19v-7M22 19H2',
  mov: 'M7 4v16M7 4L3 8M7 4l4 4M17 20V4M17 20l-4-4M17 20l4-4',
  top: 'M9 4.5a3.5 3.5 0 110 7 3.5 3.5 0 010-7zM2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6M16 4.5a3.5 3.5 0 010 7M18 14c2 .6 3.5 2.6 3.5 6',
  matriz: 'M3 3h8v8H3zM13 3h8v8h-8zM3 13h8v8H3zM13 13h8v8h-8z',
  plano: 'M9 6h11M9 12h11M9 18h11M4 6l1 1 2-2M4 12l1 1 2-2M4 18l1 1 2-2',
  efic: 'M4 20V10M10 20V4M16 20v-8M22 20H2M14 6l2 2 4-4',
  equipe: 'M9 4.5a3.5 3.5 0 110 7 3.5 3.5 0 010-7zM2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6',
  folga: 'M4 5h16v15H4zM4 10h16M9 3v4M15 3v4',
  sino: 'M6 16V11a6 6 0 0112 0v5l2 2H4zM10 20a2 2 0 004 0',
  usu: 'M12 3l8 3v6c0 4.5-3.4 8-8 9-4.6-1-8-4.5-8-9V6zM9 12l2 2 4-4',
}

function grupos(papel: string, admin: boolean, notif: number): Grupo[] {
  const painel: Item[] = [
    { href: '/painel', rotulo: 'Relógio da meta', icone: 'relogio', filtros: true },
    { href: '/painel/indice', rotulo: 'Índice de banco', icone: 'indice', filtros: true },
    { href: '/painel/movimentacao', rotulo: 'Movimentação', icone: 'mov', filtros: true },
    { href: '/painel/colaboradores', rotulo: 'Top 100', icone: 'top', filtros: true },
    { href: '/painel/visao-geral', rotulo: 'Contratar × compensar', icone: 'matriz', filtros: true },
  ]
  const fim: Item[] = [{ href: '/notificacoes', rotulo: 'Notificações', icone: 'sino', badge: notif }]
  if (admin) fim.push({ href: '/admin/usuarios', rotulo: 'Usuários e acessos', icone: 'usu' })
  if (papel === 'gestor') return [
    { titulo: 'Minha área', itens: [
      { href: '/gestor', rotulo: 'Minha equipe', icone: 'equipe' },
      { href: '/gestor/decisoes', rotulo: 'Decisões', icone: 'plano' },
      { href: '/gestor/folgas', rotulo: 'Folgas', icone: 'folga' },
    ] },
    { titulo: 'Indicadores', itens: [painel[0], painel[3]] },
    { titulo: 'Conta', itens: fim },
  ]
  if (papel === 'rh') return [
    { titulo: 'RH', itens: [
      { href: '/rh/folgas', rotulo: 'Folgas para aprovar', icone: 'folga' },
      { href: '/gestor', rotulo: 'Equipes e escalas', icone: 'equipe' },
    ] },
    { titulo: 'Painel', itens: painel },
    { titulo: 'Conta', itens: fim },
  ]
  return [
    { titulo: 'Painel', itens: painel },
    { titulo: 'Ação', itens: [
      { href: '/decisoes', rotulo: 'Plano de ação', icone: 'plano' },
      { href: '/eficacia', rotulo: 'Eficácia dos gestores', icone: 'efic' },
    ] },
    { titulo: 'Gestão', itens: fim },
  ]
}

export function Sidebar({ papel, admin, notif }: { papel: string; admin: boolean; notif: number }) {
  const path = usePathname()
  const sp = useSearchParams()
  const manter = new URLSearchParams()
  for (const k of ['semana', 'unidade', 'diretoria', 'setor']) { const v = sp.get(k); if (v) manter.set(k, v) }
  const qs = manter.toString() ? `?${manter}` : ''
  const gs = grupos(papel, admin, notif)
  const ativo = (h: string) => path === h || (!['/painel', '/gestor'].includes(h) && path.startsWith(h + '/'))
  const link = (it: Item, compacto = false) => {
    const on = ativo(it.href)
    return (
      <Link key={it.href + it.rotulo} href={it.filtros ? it.href + qs : it.href} aria-current={on ? 'page' : undefined}
        className={`flex min-h-10 items-center gap-3 rounded-lg px-3 text-sm ${compacto ? 'whitespace-nowrap' : ''} ${on ? 'bg-[#1E1A17] font-semibold text-white' : 'text-[#C4C4CC] hover:bg-superficie-2 hover:text-texto'}`}>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke={on ? 'var(--cor-laranja)' : 'currentColor'} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={I[it.icone]} /></svg>
        {it.rotulo}
        {!!it.badge && <span className="ml-auto flex h-5 min-w-5 items-center justify-center rounded-full bg-laranja px-1 text-[11px] font-bold text-black">{it.badge}</span>}
      </Link>
    )
  }
  return (
    <>
      <nav aria-label="Menu principal" className="hidden flex-col gap-0.5 lg:flex">
        {gs.map((g) => (
          <div key={g.titulo} className="mb-4">
            <p className="px-3 pb-1.5 text-[10px] font-semibold uppercase tracking-[0.16em] text-neutro">{g.titulo}</p>
            {g.itens.map((it) => link(it))}
          </div>
        ))}
      </nav>
      <nav aria-label="Menu principal" className="-mx-1 flex gap-1 overflow-x-auto pb-2 lg:hidden">
        {gs.flatMap((g) => g.itens).map((it) => link(it, true))}
      </nav>
    </>
  )
}
