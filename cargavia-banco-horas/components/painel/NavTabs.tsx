'use client'
import Link from 'next/link'
import { usePathname, useSearchParams } from 'next/navigation'

type Aba = { href: string; rotulo: string; filtros?: boolean }
const DIRETORIA: Aba[] = [
  { href: '/painel', rotulo: 'Visão geral', filtros: true },
  { href: '/painel/indice', rotulo: 'Índice de banco', filtros: true },
  { href: '/painel/movimentacao', rotulo: 'Movimentação', filtros: true },
  { href: '/painel/colaboradores', rotulo: 'Top 100', filtros: true },
  { href: '/decisoes', rotulo: 'Plano de ação' },
  { href: '/eficacia', rotulo: 'Eficácia dos gestores' },
]
const GESTOR: Aba[] = [
  { href: '/gestor', rotulo: 'Minha equipe' },
  { href: '/gestor/decisoes', rotulo: 'Decisões' },
  { href: '/gestor/folgas', rotulo: 'Folgas' },
  { href: '/painel', rotulo: 'Indicadores', filtros: true },
]
const RH: Aba[] = [
  { href: '/rh/folgas', rotulo: 'Folgas para aprovar' },
  { href: '/gestor', rotulo: 'Equipes e escalas' },
  { href: '/painel', rotulo: 'Indicadores', filtros: true },
  { href: '/painel/colaboradores', rotulo: 'Top 100', filtros: true },
]

export function NavTabs({ papel, admin }: { papel: string; admin: boolean }) {
  const path = usePathname()
  const sp = useSearchParams()
  const manter = new URLSearchParams()
  for (const k of ['semana', 'unidade', 'diretoria', 'setor']) {
    const v = sp.get(k)
    if (v) manter.set(k, v)
  }
  const qs = manter.toString() ? `?${manter}` : ''
  let abas = papel === 'gestor' ? GESTOR : papel === 'rh' ? RH : DIRETORIA
  if (admin) abas = [...abas, { href: '/admin/usuarios', rotulo: 'Usuários' }]

  return (
    <nav aria-label="Seções do painel" className="-mb-px flex gap-1 overflow-x-auto">
      {abas.map((a) => {
        const ativo = path === a.href || (a.href !== '/painel' && a.href !== '/gestor' && path.startsWith(a.href + '/'))
        return (
          <Link key={a.href} href={a.filtros ? a.href + qs : a.href} aria-current={ativo ? 'page' : undefined}
            className={`whitespace-nowrap border-b-2 px-3 py-3 text-sm font-medium ${ativo ? 'border-laranja text-texto' : 'border-transparent text-suave hover:text-texto'}`}>
            {a.rotulo}
          </Link>
        )
      })}
    </nav>
  )
}
