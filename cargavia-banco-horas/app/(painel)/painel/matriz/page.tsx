import type { Metadata } from 'next'
import Link from 'next/link'
import { Suspense } from 'react'
import { contexto, matriz } from '@/lib/dados'
import { FilterBar } from '@/components/painel/FilterBar'
import { MatrizChart } from '@/components/painel/charts'
import { SetorCard, type SetorInfo } from '@/components/painel/SetorCard'
import { Vazio } from '@/components/painel/ui'
import { hoje } from '@/lib/fluxo'
import { podeDecidir } from '@/lib/perfil'
import { LIMITE_DEFASAGEM } from '@/lib/regras'
import { card } from '@/lib/ui'

export const metadata: Metadata = { title: 'Contratar × compensar' }
type SP = Promise<Record<string, string | string[] | undefined>>
const QUADS = ['Contratar', 'Compensar folgas', 'Repor vagas', 'Sob controle']

export default async function Matriz({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams
  const ctx = await contexto(sp)
  const barra = <Suspense><FilterBar semanas={ctx.semanas} unidades={ctx.unidades} diretorias={ctx.diretorias} setores={ctx.setores} valores={ctx.filtros} /></Suspense>
  if (ctx.semAcesso) return <>{barra}<Vazio texto="Seu usuário ainda não tem escopo de acesso." /></>
  const mat = (await matriz(ctx.supabase, ctx.filtros)).filter((m) => m.colaboradores > 0)
  const media = mat.reduce((a, m) => a + m.horas, 0) / Math.max(1, mat.reduce((a, m) => a + m.colaboradores, 0))
  const quad = (d: number, hp: number) => (hp > media ? (d > LIMITE_DEFASAGEM ? 'Contratar' : 'Compensar folgas') : d > LIMITE_DEFASAGEM ? 'Repor vagas' : 'Sob controle')
  const q = typeof sp.q === 'string' && QUADS.includes(sp.q) ? sp.q : 'Contratar'
  const lista = mat.filter((m) => quad(m.defasagem_pct, m.horas_por_colab) === q).sort((a, b) => b.horas - a.horas)
  // Maiores bancos de cada setor listado (para comunicar o gestor)
  const { data: semanaAtual } = await ctx.supabase.rpc('semana_atual')
  const ids = lista.map((m) => m.setor_id)
  const { data: pessoas } = ids.length
    ? await ctx.supabase.from('banco_horas').select('setor_id, horas, colaboradores(id, nome, funcao)').eq('semana_id', ctx.filtros.semana ?? semanaAtual).in('setor_id', ids).order('horas', { ascending: false }).limit(2000)
    : { data: [] }
  const topo = new Map<number, SetorInfo['topo']>()
  for (const p of (pessoas ?? []) as unknown as { setor_id: number; horas: number; colaboradores: { id: number; nome: string; funcao: string } }[]) {
    const l = topo.get(p.setor_id) ?? []
    if (l.length < 10) l.push({ id: p.colaboradores.id, nome: p.colaboradores.nome, funcao: p.colaboradores.funcao, horas: Number(p.horas) })
    topo.set(p.setor_id, l)
  }
  const base = new URLSearchParams(Object.entries(sp).filter(([, v]) => typeof v === 'string') as [string, string][])
  const cont = Object.fromEntries(QUADS.map((k) => [k, mat.filter((m) => quad(m.defasagem_pct, m.horas_por_colab) === k).length]))

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-laranja">Diagnóstico · por setor</p>
          <h1 className="mt-1 text-3xl font-bold tracking-tight">{cont['Contratar']} setores precisam de gente, {cont['Compensar folgas']} só de folgas</h1>
          <p className="mt-1 text-sm text-suave">Falta de pessoal (vagas ÷ limite) × banco por pessoa. Linha vertical: {Math.round(LIMITE_DEFASAGEM * 100)}% de defasagem · horizontal: média de {media.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} h por pessoa.</p>
        </div>
        {barra}
      </div>
      <section className={`${card} p-5`} aria-label="Gráfico contratar × compensar">
        <MatrizChart pontos={mat.map((m) => ({ rotulo: `${m.setor} · ${m.unidade}`, x: m.defasagem_pct, y: m.horas_por_colab, tamanho: m.horas }))} limiteX={LIMITE_DEFASAGEM} limiteY={media} />
      </section>
      <section className={`${card} p-5`} aria-labelledby="t-lista">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h2 id="t-lista" className="text-lg font-bold">Setores para {q.toLowerCase()} · {lista.length}</h2>
          <div role="group" aria-label="Quadrante" className="flex flex-wrap gap-1">
            {QUADS.map((k) => { const b2 = new URLSearchParams(base); b2.set('q', k); return (
              <Link key={k} href={`/painel/matriz?${b2}`} aria-current={k === q ? 'true' : undefined} scroll={false}
                className={`min-h-9 rounded-lg border px-3 py-2 text-xs font-semibold ${k === q ? 'border-laranja bg-laranja text-black' : 'border-borda text-suave hover:border-laranja'}`}>{k} ({cont[k]})</Link>
            ) })}
          </div>
        </div>
        <div className="grid items-start gap-3 md:grid-cols-2 xl:grid-cols-3">
          {lista.map((m) => (
            <SetorCard key={m.setor_id} media={media} podeDecidir={podeDecidir((ctx.perfil?.papel ?? 'gestor') as 'gestor')} hoje={hoje()}
              s={{ id: m.setor_id, nome: `${m.setor} · ${m.unidade}`, quadrante: q, defasagem: m.defasagem_pct, vagas: m.vagas, limite: m.limite, ocupado: m.ocupado,
                pessoas: m.colaboradores, horas: m.horas, hp: m.horas_por_colab, ferias: m.ferias, topo: topo.get(m.setor_id) ?? [] }} />
          ))}
          {lista.length === 0 && <p className="text-sm text-suave">Nenhum setor neste quadrante.</p>}
        </div>
      </section>
    </div>
  )
}
