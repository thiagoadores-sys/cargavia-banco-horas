import type { Metadata } from 'next'import type { Metadata } from 'next'
import { Suspense } from 'react'
import { contexto, matriz, resumo } from '@/lib/dados'
import { FilterBar } from '@/components/painel/FilterBar'
import { MatrizInterativa } from '@/components/painel/MatrizInterativa'
import type { SetorInfo } from '@/components/painel/SetorCard'
import { Vazio } from '@/components/painel/ui'
import { hoje } from '@/lib/fluxo'
import { podeDecidir } from '@/lib/perfil'
import { LIMITE_DEFASAGEM } from '@/lib/regras'
import { vagasPorFuncao } from '@/lib/vagas'

export const metadata: Metadata = { title: 'Contratar × compensar' }
type SP = Promise<Record<string, string | string[] | undefined>>
const QUADS = ['Contratar', 'Compensar folgas', 'Repor vagas', 'Sob controle'] as const

export default async function Matriz({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams
  const ctx = await contexto(sp)
  const barra = <Suspense><FilterBar semanas={ctx.semanas} unidades={ctx.unidades} diretorias={ctx.diretorias} setores={ctx.setores} valores={ctx.filtros} /></Suspense>
  if (ctx.semAcesso) return <>{barra}<Vazio texto="Seu usuário ainda não tem escopo de acesso." /></>
  const [matTodos, r] = await Promise.all([matriz(ctx.supabase, ctx.filtros), resumo(ctx.supabase, ctx.filtros)])
  const mat = matTodos.filter((m) => m.colaboradores > 0)
  const media = mat.reduce((a, m) => a + m.horas, 0) / Math.max(1, mat.reduce((a, m) => a + m.colaboradores, 0))
  const quad = (d: number, hp: number) => (hp > media ? (d > LIMITE_DEFASAGEM ? 'Contratar' : 'Compensar folgas') : d > LIMITE_DEFASAGEM ? 'Repor vagas' : 'Sob controle')

  // Maiores bancos de cada setor (para abrir o card de qualquer ponto do gráfico)
  const ids = mat.map((m) => m.setor_id)
  const { data: pessoas } = ids.length
    ? await ctx.supabase.from('banco_horas').select('setor_id, horas, colaboradores(id, nome, funcao)')
        .eq('semana_id', ctx.filtros.semana).in('setor_id', ids).gt('horas', 0).order('horas', { ascending: false }).limit(2500)
    : { data: [] }
  const topo = new Map<number, SetorInfo['topo']>()
  for (const p of (pessoas ?? []) as unknown as { setor_id: number; horas: number; colaboradores: { id: number; nome: string; funcao: string } }[]) {
    const l = topo.get(p.setor_id) ?? []
    if (l.length < 10) l.push({ id: p.colaboradores.id, nome: p.colaboradores.nome, funcao: p.colaboradores.funcao, horas: Number(p.horas) })
    topo.set(p.setor_id, l)
  }
  const funcoes = await vagasPorFuncao(ctx.supabase, mat)
  const setores: SetorInfo[] = mat.map((m) => ({
    id: m.setor_id, nome: `${m.setor} · ${m.unidade}`, quadrante: quad(m.defasagem_pct, m.horas_por_colab), defasagem: m.defasagem_pct,
    vagas: m.vagas, limite: m.limite, ocupado: m.ocupado, pessoas: m.colaboradores, horas: m.horas, hp: m.horas_por_colab, ferias: m.ferias,
    topo: topo.get(m.setor_id) ?? [], funcoes: funcoes.get(m.setor_id) ?? [],
  }))
  const cont = (q: string) => setores.filter((s) => s.quadrante === q).length
  const pedido = typeof sp.q === 'string' ? sp.q : ''
  const quadInicial = (QUADS as readonly string[]).includes(pedido) ? (pedido as (typeof QUADS)[number]) : 'Contratar'

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-laranja">Diagnóstico · por setor</p>
          <h1 className="mt-1 text-3xl font-bold tracking-tight">{cont('Contratar')} setores precisam de gente, {cont('Compensar folgas')} só de folgas</h1>
          <p className="mt-1 text-sm text-suave">Falta de pessoal (vagas ÷ limite) × banco por pessoa. Clique num setor para simular e comunicar o gestor.</p>
        </div>
        {barra}
      </div>
      <MatrizInterativa setores={setores} media={media} limite={LIMITE_DEFASAGEM} valorHora={r && r.horas ? r.valor / r.horas : 0}
        podeDecidir={podeDecidir((ctx.perfil?.papel ?? 'gestor') as 'gestor')} hoje={hoje()} quadInicial={quadInicial} />
    </div>
  )
}
