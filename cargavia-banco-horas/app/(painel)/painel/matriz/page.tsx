import type { Metadata } from 'next'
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
const QUADS = ['Contratar', 'Compensar folgas', 'Rever processos', 'Repor vagas', 'Sob controle'] as const

export default async function Matriz({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams
  const ctx = await contexto(sp)
  const barra = <Suspense><FilterBar semanas={ctx.semanas} unidades={ctx.unidades} diretorias={ctx.diretorias} setores={ctx.setores} valores={ctx.filtros} /></Suspense>
  if (ctx.semAcesso) return <>{barra}<Vazio texto="Seu usuário ainda não tem escopo de acesso." /></>
  const [matTodos, r] = await Promise.all([matriz(ctx.supabase, ctx.filtros), resumo(ctx.supabase, ctx.filtros)])
  const mat = matTodos.filter((m) => m.colaboradores > 0)
  const media = mat.reduce((a, m) => a + m.horas, 0) / Math.max(1, mat.reduce((a, m) => a + m.colaboradores, 0))
  const quad = (d: number, hp: number) => (hp > media ? (d > LIMITE_DEFASAGEM ? 'Contratar' : 'Compensar folgas') : d > LIMITE_DEFASAGEM ? 'Repor vagas' : 'Sob controle')

  // Maiores bancos de cada setor (10 por setor, sem o limite de linhas da API) e natureza do setor
  const ids = mat.map((m) => m.setor_id)
  const [{ data: pessoas }, { data: nat }] = ids.length
    ? await Promise.all([
        ctx.supabase.rpc('f_topo_setores', { p_semana: ctx.filtros.semana, p_setores: ids }),
        ctx.supabase.from('setores').select('id, natureza').in('id', ids),
      ])
    : [{ data: [] }, { data: [] }]
  const adm = new Set(((nat ?? []) as { id: number; natureza: string }[]).filter((n) => n.natureza === 'administrativo').map((n) => n.id))
  const topo = new Map<number, SetorInfo['topo']>()
  for (const p of (pessoas ?? []) as { setor_id: number; colaborador_id: number; nome: string; funcao: string; horas: number }[]) {
    const l = topo.get(p.setor_id) ?? []
    l.push({ id: p.colaborador_id, nome: p.nome, funcao: p.funcao, horas: Number(p.horas) })
    topo.set(p.setor_id, l)
  }
  const funcoes = await vagasPorFuncao(ctx.supabase, mat, ctx.filtros.semana)
  const setores: SetorInfo[] = mat.map((m) => ({
    id: m.setor_id, nome: `${m.setor} · ${m.unidade}`, quadrante: adm.has(m.setor_id) && quad(m.defasagem_pct, m.horas_por_colab) === 'Compensar folgas' ? 'Rever processos' : quad(m.defasagem_pct, m.horas_por_colab), defasagem: m.defasagem_pct,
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
          <h1 className="mt-1 text-2xl font-bold sm:text-3xl tracking-tight">{cont('Contratar')} setores precisam de gente, {cont('Compensar folgas')} de folgas e {cont('Rever processos')} de revisão de processos</h1>
          <p className="mt-1 text-sm text-suave">Falta de pessoal (vagas ÷ limite) × banco por pessoa. Clique num setor para simular e comunicar o gestor.</p>
        </div>
        {barra}
      </div>
      <MatrizInterativa setores={setores} media={media} limite={LIMITE_DEFASAGEM} valorHora={r && r.horas ? r.valor / r.horas : 0}
        podeDecidir={podeDecidir((ctx.perfil?.papel ?? 'gestor') as 'gestor')} hoje={hoje()} quadInicial={quadInicial} />
    </div>
  )
}
