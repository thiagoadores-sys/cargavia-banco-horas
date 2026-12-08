import type { Metadata } from 'next'
import { Suspense } from 'react'
import { contexto, evolucao, resumo } from '@/lib/dados'
import { fmtHoras } from '@/lib/format'
import { ritmoMeta } from '@/lib/regras'
import { FilterBar } from '@/components/painel/FilterBar'
import { Kpi, Vazio } from '@/components/painel/ui'
import { card } from '@/lib/ui'

export const metadata: Metadata = { title: 'Previsão e vencimentos' }
type SP = Promise<Record<string, string | string[] | undefined>>
type Venc = { colaborador_id: number; nome: string; setor: string; unidade: string; horas: number; ate30: number | null; ate60: number | null; ate90: number | null; ate180: number | null; primeiro_vencimento: string }

export default async function Previsao({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams
  const ctx = await contexto(sp)
  const barra = <Suspense><FilterBar semanas={ctx.semanas} unidades={ctx.unidades} diretorias={ctx.diretorias} setores={ctx.setores} valores={ctx.filtros} /></Suspense>
  if (ctx.semAcesso) return <>{barra}<Vazio texto="Seu usuário ainda não tem escopo de acesso." /></>
  const f = ctx.filtros
  const [r, evo, venc] = await Promise.all([
    resumo(ctx.supabase, f), evolucao(ctx.supabase, f),
    ctx.supabase.rpc('f_vencimentos', { p_unidade: f.unidade, p_diretoria: f.diretoria, p_setor: f.setor }),
  ])
  if (!r) return <>{barra}<Vazio texto="Sem dados." /></>
  const hist = evo.filter((e) => e.semana_id <= f.semana).slice(-10)
  // Tendência linear das últimas 8 semanas + faixa de incerteza (90%)
  const base = hist.slice(-8), n = base.length
  const xm = (n - 1) / 2, ym = base.reduce((a, e) => a + e.horas, 0) / n
  const b = base.reduce((a, e, i) => a + (i - xm) * (e.horas - ym), 0) / Math.max(1e-9, base.reduce((a, _, i) => a + (i - xm) ** 2, 0))
  const sd = Math.sqrt(base.reduce((a, e, i) => a + (e.horas - (ym + b * (i - xm))) ** 2, 0) / Math.max(1, n - 2))
  const prev = Array.from({ length: 5 }, (_, k) => { const v = ym + b * (n - 1 + k + 1 - xm); const m = 1.64 * sd * Math.sqrt(k + 1); return { v, lo: v - m, hi: v + m } })
  const alvo = ritmoMeta(r).alvo
  const todos = [...hist.map((e) => e.horas), ...prev.flatMap((p) => [p.lo, p.hi]), alvo]
  const min = Math.min(...todos) * 0.98, max = Math.max(...todos) * 1.02
  const W = 900, H = 260, X = (i: number) => 50 + i * ((W - 70) / (hist.length + 4)), Y = (v: number) => 20 + (H - 50) * (1 - (v - min) / (max - min))
  const ultimo = hist.length - 1
  const lista = ((venc.data ?? []) as Venc[]).map((v) => ({ ...v, horas: Number(v.horas), ate30: Number(v.ate30 ?? 0), ate60: Number(v.ate60 ?? 0), ate90: Number(v.ate90 ?? 0), ate180: Number(v.ate180 ?? 0) }))
  const tot = lista.reduce((a, v) => ({ a30: a.a30 + v.ate30, a60: a.a60 + v.ate60, a90: a.a90 + v.ate90, a180: a.a180 + v.ate180 }), { a30: 0, a60: 0, a90: 0, a180: 0 })
  const valorHora = r.horas ? r.valor / r.horas : 0
  const fim = prev.at(-1)!

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-laranja">Painel · previsão</p>
          <h1 className="mt-1 text-2xl font-bold sm:text-3xl tracking-tight">Em 5 semanas o banco deve estar entre {fmtHoras(fim.lo)} h e {fmtHoras(fim.hi)} h</h1>
          <p className="mt-1 text-sm text-suave">Tendência das últimas 8 semanas, com faixa de incerteza de 90%. {fmtHoras(tot.a30)} h vencem nos próximos 30 dias e viram pagamento se não forem compensadas.</p>
        </div>
        {barra}
      </div>
      <section className={`${card} p-4 sm:p-5`} aria-labelledby="t-prev">
        <h2 id="t-prev" className="mb-2 font-semibold">Histórico e previsão · linha verde = alvo do mês ({fmtHoras(alvo)} h)</h2>
        <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label={`Previsão: em 5 semanas entre ${fmtHoras(fim.lo)} e ${fmtHoras(fim.hi)} horas; ponto central ${fmtHoras(fim.v)}`}>
          <path d={`M${X(ultimo)} ${Y(hist[ultimo].horas)} ${prev.map((p, k) => `L${X(ultimo + k + 1)} ${Y(p.hi)}`).join(' ')} ${[...prev].reverse().map((p, k) => `L${X(ultimo + 5 - k)} ${Y(p.lo)}`).join(' ')} Z`} fill="var(--cor-laranja)" opacity="0.15" />
          <line x1="40" x2={W - 10} y1={Y(alvo)} y2={Y(alvo)} stroke="var(--cor-bom)" strokeDasharray="5 5" />
          <polyline points={hist.map((e, i) => `${X(i)},${Y(e.horas)}`).join(' ')} fill="none" stroke="var(--cor-laranja)" strokeWidth="2.5" />
          <polyline points={[`${X(ultimo)},${Y(hist[ultimo].horas)}`, ...prev.map((p, k) => `${X(ultimo + k + 1)},${Y(p.v)}`)].join(' ')} fill="none" stroke="var(--cor-laranja)" strokeWidth="2.5" strokeDasharray="6 5" />
          {hist.map((e, i) => <text key={e.semana_id} x={X(i)} y={H - 10} textAnchor="middle" fontSize="10" fill="#8A8A93">{e.rotulo.slice(0, 5)}</text>)}
          {prev.map((_, k) => <text key={k} x={X(ultimo + k + 1)} y={H - 10} textAnchor="middle" fontSize="10" fill="#8A8A93">+{k + 1}</text>)}
        </svg>
      </section>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Kpi titulo="Vencem em até 30 dias" valor={`${fmtHoras(tot.a30)} h`} detalhe={`≈ ${(tot.a30 * valorHora).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 })} se pagas`} destaque />
        <Kpi titulo="31 a 60 dias" valor={`${fmtHoras(tot.a60)} h`} />
        <Kpi titulo="61 a 90 dias" valor={`${fmtHoras(tot.a90)} h`} />
        <Kpi titulo="91 a 180 dias" valor={`${fmtHoras(tot.a180)} h`} />
      </div>
      <section className={`${card} overflow-x-auto p-5`} aria-labelledby="t-venc">
        <h2 id="t-venc" className="mb-1 font-semibold">Quem tem horas vencendo primeiro</h2>
        <p className="mb-3 text-xs text-suave">As horas mais antigas vencem primeiro (180 dias, acordo individual · confirmar o prazo com o jurídico).</p>
        <table className="w-full min-w-[760px] text-sm">
          <thead className="text-left text-xs uppercase text-suave"><tr className="border-b border-borda">{['Pessoa', 'Setor', 'Banco', 'Até 30 dias', '31–60', 'Primeiro vencimento'].map((h) => <th key={h} scope="col" className="px-2 py-2">{h}</th>)}</tr></thead>
          <tbody>{lista.slice(0, 30).map((v) => (
            <tr key={v.colaborador_id} className="border-b border-borda">
              <th scope="row" className="px-2 py-2 text-left font-semibold">{v.nome}</th><td className="px-2 py-2 text-suave">{v.setor} · {v.unidade}</td>
              <td className="px-2 py-2">{fmtHoras(v.horas)} h</td><td className="px-2 py-2 font-bold text-laranja">{v.ate30 ? `${fmtHoras(v.ate30)} h` : '—'}</td>
              <td className="px-2 py-2">{v.ate60 ? `${fmtHoras(v.ate60)} h` : '—'}</td><td className="px-2 py-2">{v.primeiro_vencimento?.split('-').reverse().join('/')}</td>
            </tr>))}</tbody>
        </table>
      </section>
    </div>
  )
}
