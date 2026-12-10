'use client'
import Link from 'next/link'
import { usePathname, useSearchParams } from 'next/navigation'

export type Item = { href: string; rotulo: string; icone: string; filtros?: boolean; badge?: number }
export type Grupo = { titulo: string; itens: Item[] }

// Ícones em traço (mesmo desenho do protótipo)
export const I: Record<string, string> = {
  relogio: 'M12 3a9 9 0 100 18 9 9 0 000-18zM12 7v5l3 2',
  indice: 'M4 19V9M10 19V5M16 19v-7M22 19H2',
  mov: 'M7 4v16M7 4L3 8M7 4l4 4M17 20V4M17 20l-4-4M17 20l4-4',
  top: 'M9 4.5a3.5 3.5 0 110 7 3.5 3.5 0 010-7zM2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6M16 4.5a3.5 3.5 0 010 7M18 14c2 .6 3.5 2.6 3.5 6',
  matriz: 'M3 3h8v8H3zM13 3h8v8h-8zM3 13h8v8H3zM13 13h8v8h-8z',
  plano: 'M9 6h11M9 12h11M9 18h11M4 6l1 1 2-2M4 12l1 1 2-2M4 18l1 1 2-2',
  efic: 'M4 20V10M10 20V4M16 20v-8M22 20H2M14 6l2 2 4-4',
  equipe: 'M9 4.5a3.5 3.5 0 110 7 3.5 3.5 0 010-7zM2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6',
  folga: 'M4 5h16v15H4zM4 10h16M9 3v4M15 3v4',
  prev: 'M3 17l5-5 4 3 8-8M15 7h5v5',
  alerta: 'M12 3l10 18H2zM12 10v4M12 17h.01',
  rel: 'M6 3h9l4 4v14H6zM14 3v5h5M9 13h7M9 17h5',
  imp: 'M12 16V4M7 9l5-5 5 5M4 16v4h16v-4',
  meta: 'M12 3a9 9 0 100 18 9 9 0 000-18zM12 7a5 5 0 100 10 5 5 0 000-10zM12 11a1 1 0 100 2 1 1 0 000-2z',
  custo: 'M12 3v18M16.5 7.5c0-1.7-2-3-4.5-3S7.5 5.8 7.5 7.5 9.5 10 12 10.5s4.5 1.3 4.5 3.2-2 3-4.5 3-4.5-1.3-4.5-3',
  aud: 'M11 4a7 7 0 100 14 7 7 0 000-14zM20 20l-4-4M8 11h6M11 8v6',
  sino: 'M6 16V11a6 6 0 0112 0v5l2 2H4zM10 20a2 2 0 004 0',
  usu: 'M12 3l8 3v6c0 4.5-3.4 8-8 9-4.6-1-8-4.5-8-9V6zM9 12l2 2 4-4',
  acoes: 'M4 6h2M4 12h2M4 18h2M9 6h11M9 12h11M9 18h7M18 16l1.5 1.5L22 15',
  mais: 'M4 6h16M4 12h16M4 18h16',
}

export function grupos(papel: string, admin: boolean, notif: number): Grupo[] {
  const painel: Item[] = [
    { href: '/painel', rotulo: 'Relógio da meta', icone: 'relogio', filtros: true },
    { href: '/previsao', rotulo: 'Previsão e vencimentos', icone: 'prev', filtros: true },
    { href: '/painel/indice', rotulo: 'Índice de banco', icone: 'indice', filtros: true },
    { href: '/painel/movimentacao', rotulo: 'Movimentação', icone: 'mov', filtros: true },
    { href: '/painel/colaboradores', rotulo: 'Top 100', icone: 'top', filtros: true },
    { href: '/painel/matriz', rotulo: 'Contratar × compensar', icone: 'matriz', filtros: true },
    { href: '/painel/visao-geral', rotulo: 'Indicadores gerais', icone: 'indice', filtros: true },
  ]
  const fim: Item[] = [{ href: '/notificacoes', rotulo: 'Notificações', icone: 'sino', badge: notif }]
  const gestao: Item[] = []
  // RH e consultor só visualizam: sem importação, metas, parametrização ou custos
  const soVe = papel === 'rh' || papel === 'consultor' || papel === 'gestor'
  if (papel === 'mestre' || admin) gestao.push({ href: '/importacao', rotulo: 'Importar dados', icone: 'imp' })
  if (!soVe) gestao.push({ href: '/metas', rotulo: 'Metas', icone: 'meta' }, { href: '/regras', rotulo: 'Parametrização', icone: 'custo' }, { href: '/custos', rotulo: 'Custo do banco', icone: 'custo' })
  if (admin) gestao.push({ href: '/admin/usuarios', rotulo: 'Usuários e acessos', icone: 'usu' }, { href: '/auditoria', rotulo: 'Auditoria e LGPD', icone: 'aud' })
  fim.unshift(...gestao)
  if (papel === 'gestor') return [
    { titulo: 'Minha área', itens: [
      { href: '/gestor', rotulo: 'Minha equipe', icone: 'equipe' },
      { href: '/gestor/decisoes', rotulo: 'Decisões', icone: 'plano' },
      { href: '/acoes', rotulo: 'Ações dos planos', icone: 'acoes' },
      { href: '/gestor/folgas', rotulo: 'Folgas', icone: 'folga' },
    ] },
    { titulo: 'Indicadores', itens: [painel[0], painel[4], { href: '/relatorios', rotulo: 'Relatórios', icone: 'rel', filtros: true }] },
    { titulo: 'Conta', itens: fim },
  ]
  // RH: banco de horas da rede toda e vagas (responde cada vaga)
  if (papel === 'rh') return [
    { titulo: 'RH', itens: [{ href: '/rh/vagas', rotulo: 'Vagas abertas', icone: 'top' }] },
    { titulo: 'Painel', itens: painel },
    { titulo: 'Conta', itens: fim },
  ]
  // Consultor: só as unidades dele; acompanha e cobra os gestores
  if (papel === 'consultor') return [
    { titulo: 'Painel', itens: painel },
    { titulo: 'Acompanhamento', itens: [
      { href: '/acoes', rotulo: 'Pendências dos gestores', icone: 'acoes' },
      { href: '/eficacia', rotulo: 'Eficácia dos gestores', icone: 'efic' },
      { href: '/alertas', rotulo: 'Alertas', icone: 'alerta', filtros: true },
      { href: '/relatorios', rotulo: 'Relatórios', icone: 'rel', filtros: true },
    ] },
    { titulo: 'Conta', itens: fim },
  ]
  return [
    { titulo: 'Painel', itens: painel },
    { titulo: 'Ação', itens: [
      { href: '/decisoes', rotulo: 'Plano de ação', icone: 'plano' },
      { href: '/acoes', rotulo: 'Ações dos planos', icone: 'acoes' },
      { href: '/eficacia', rotulo: 'Eficácia dos gestores', icone: 'efic' },
      { href: '/rh/vagas', rotulo: 'Vagas abertas', icone: 'top' },
      { href: '/alertas', rotulo: 'Alertas', icone: 'alerta', filtros: true },
      { href: '/relatorios', rotulo: 'Relatórios', icone: 'rel', filtros: true },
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
    </>
  )
}
