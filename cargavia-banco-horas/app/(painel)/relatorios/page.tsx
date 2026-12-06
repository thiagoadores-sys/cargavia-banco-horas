import type { Metadata } from 'next'
import { Suspense } from 'react'
import { contexto, evolucao, matriz, ranking, resumo, topMov } from '@/lib/dados'
import { carregarDecisoes } from '@/lib/decisoes'
import { analisar } from '@/lib/relatorio'
import { FilterBar } from '@/components/painel/FilterBar'
import { RelatorioBotoes } from '@/components/RelatorioBotoes'
import { Vazio } from '@/components/painel/ui'
import { card } from '@/lib/ui'

export const metadata: Metadata = { title: 'Relatórios' }
type SP = Promise<Record<string, string | string[] | undefined>>
const MES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro']
const n0 = (v: number) => Math.round(v).toLocaleString('pt-BR')
const n1 = (v: number) => v.toLocaleString('pt-BR', { maximumFractionDigits: 1 })
const pc = (v: number) => `${(v * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`
const sn = (v: number) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${n0(Math.abs(v))}`

function Secao({ n, titulo, children }: { n: number; titulo: string; children: React.ReactNode }) {
  return <section className="break-inside-avoid"><h3 className="mb-3 text-lg font-bold"><span className="text-laranja">{n}.</span> {titulo}</h3>{children}</section>
}
function Tabela({ cab, linhas }: { cab: string[]; linhas: React.ReactNode[][] }) {
  return (
    <div className="overflow-x-auto"><table className="w-full text-sm">
      <thead className="text-left text-xs uppercase text-suave"><tr className="border-b border-borda">{cab.map((c) => <th key={c} scope="col" className="py-1.5 pr-3">{c}</th>)}</tr></thead>
      <tbody>{linhas.map((l, i) => <tr key={i} className="border-b border-borda/60">{l.map((c, j) => <td key={j} className="py-1.5 pr-3 align-top">{c}</td>)}</tr>)}</tbody>
    </table></div>
  )
}
const Var = ({ v }: { v: number }) => <span className={v > 0 ? 'text-ruim' : v < 0 ? 'text-bom' : 'text-suave'}>{v > 0 ? '▲ ' : v < 0 ? '▼ ' : ''}{sn(v)} h</span>

export default async function Relatorios({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams
  const ctx = await contexto(sp)
  const barra = <Suspense><FilterBar semanas={ctx.semanas} unidades={ctx.unidades} diretorias={ctx.diretorias} setores={ctx.setores} valores={ctx.filtros} /></Suspense>
  if (ctx.semAcesso) return <>{barra}<Vazio texto="Seu usuário ainda não tem escopo de acesso." /></>
  const f = ctx.filtros
  const [r, evo, unid, setores, mat, top, decisoes, venc] = await Promise.all([
    resumo(ctx.supabase, f), evolucao(ctx.supabase, f), ranking(ctx.supabase, f, 'unidade'), ranking(ctx.supabase, f, 'setor'),
    matriz(ctx.supabase, f), topMov(ctx.supabase, f, 'horas'), carregarDecisoes(ctx.supabase),
    ctx.supabase.rpc('f_vencimentos', { p_unidade: f.unidade, p_diretoria: f.diretoria, p_setor: f.setor }),
  ])
  if (!r) return <>{barra}<Vazio texto="Sem dados para esta seleção." /></>
  const semana = ctx.semanas.find((s) => s.id === f.semana)!
  const venc30 = ((venc.data ?? []) as { ate30: number | null }[]).reduce((a, v) => a + Number(v.ate30 ?? 0), 0)
  const a = analisar({
    semana: semana.rotulo, escopo: ctx.unidades.find((u) => u.id === f.unidade)?.nome ?? 'Empresa toda', mes: MES[Number(r.competencia.slice(5, 7)) - 1],
    r, evo, semanaId: f.semana, unid, setores, mat, top, decisoes, venc30,
    adm: ((await ctx.supabase.from('setores').select('id').eq('natureza', 'administrativo')).data ?? []).map((x: { id: number }) => x.id),
  })

  return (
    <div className="space-y-6">
      <div className="nao-imprimir flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-laranja">Ação · relatórios</p>
          <h1 className="mt-1 text-3xl font-bold tracking-tight">Resumo semanal completo para a reunião</h1>
          <p className="mt-1 text-sm text-suave">Gargalos, proporção do quadro, contratar × compensar, causas prováveis, planos de ação e eficácia. Tudo calculado com a base do sistema; cada download fica registrado na auditoria.</p>
        </div>
        {barra}
      </div>
      <RelatorioBotoes dados={a} />
      <article className={`${card} folha space-y-8 p-8`}>
        <header className="border-b border-borda pb-4">
          <p className="text-sm font-bold text-laranja">Cargavia · Resumo semanal do banco de horas</p>
          <h2 className="mt-1 text-2xl font-bold">{a.escopo} · semana {a.semana}</h2>
          <p className={`text-sm font-semibold ${a.kpis.noRitmo ? 'text-bom' : 'text-ruim'}`}>{a.kpis.status}</p>
        </header>
        <Secao n={1} titulo="Resumo da semana"><ul className="list-disc space-y-1 pl-5 text-sm">{a.resumo.map((t) => <li key={t}>{t}</li>)}</ul></Secao>
        <Secao n={2} titulo="Onde está o maior gargalo">
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">{a.gargalos.map((g, i) => <div key={g.titulo} className={`rounded-xl border p-3 ${i === 0 ? 'border-laranja' : 'border-borda'}`}><p className="font-semibold">{g.titulo}</p><p className="text-sm text-suave">{g.texto}</p></div>)}</div>
        </Secao>
        <Secao n={3} titulo={`Proporção de funcionários: ${pc((a.faixas[0].n + a.faixas[1].n) / Math.max(1, a.kpis.pessoas))} com mais de 100 h`}>
          <div className="grid gap-2">{a.faixas.map((x) => (
            <div key={x.faixa} className="grid grid-cols-[120px_1fr_120px] items-center gap-3 text-sm"><span>{x.faixa}</span>
              <span className="h-3 overflow-hidden rounded bg-superficie-2"><span className="block h-full bg-laranja" style={{ width: `${x.pct * 100}%` }} /></span>
              <span className="text-right tabular-nums">{n0(x.n)} · {pc(x.pct)}</span></div>))}</div>
        </Secao>
        <Secao n={4} titulo="Banco por unidade">
          <Tabela cab={['Unidade', 'Banco', 'Semana', 'Pessoas', 'h/pessoa', '>100 h']} linhas={a.unidades.map((u) => [u.nome, `${n0(u.horas)} h`, <Var key="v" v={u.var} />, n0(u.pessoas), n1(u.porPessoa), n0(u.acima100)])} />
        </Secao>
        <Secao n={5} titulo="Setores que mais subiram e mais caíram">
          <div className="grid gap-4 md:grid-cols-2">
            <Tabela cab={['Mais subiram', 'Semana', 'Banco']} linhas={a.setoresAlta.map((x) => [x.nome, <Var key="v" v={x.var} />, `${n0(x.horas)} h`])} />
            <Tabela cab={['Mais caíram', 'Semana', 'Banco']} linhas={a.setoresQueda.map((x) => [x.nome, <Var key="v" v={x.var} />, `${n0(x.horas)} h`])} />
          </div>
        </Secao>
        <Secao n={6} titulo={`Capacidade efetiva de ${pc(a.capacidade.efetiva)}`}>
          <p className="text-sm">Limite {n0(a.capacidade.limite)} · ocupado {n0(a.capacidade.ocupado)} · {n0(a.capacidade.ferias)} de férias · {n0(a.capacidade.vagas)} vagas abertas.</p>
        </Secao>
        <Secao n={7} titulo={`Contratar × compensar: ${a.quadrantes[0].total} setores precisam de gente, ${a.quadrantes[1].total} só de folgas`}>
          <div className="grid gap-4 md:grid-cols-2">
            <Tabela cab={['Contratar', 'Vagas', 'h/pessoa', 'Banco']} linhas={a.quadrantes[0].setores.map((x) => [x.nome, `${x.vagas} (${pc(x.defasagem)})`, n1(x.hp), `${n0(x.horas)} h`])} />
            <Tabela cab={['Compensar folgas', 'h/pessoa', 'Banco', 'Dias de folga']} linhas={a.quadrantes[1].setores.map((x) => [x.nome, n1(x.hp), `${n0(x.horas)} h`, n0(x.horas / 8.8)])} />
          </div>
        </Secao>
        <Secao n={8} titulo="Possíveis causas">
          <Tabela cab={['Onde', 'Causa provável', 'Evidência']} linhas={a.causas.map((c) => [c.alvo, <strong key="c" className="text-laranja">{c.causa}</strong>, c.evidencia])} />
        </Secao>
        <Secao n={9} titulo="Planos de ação sugeridos">
          <Tabela cab={['Ação', 'Para quem', 'Impacto esperado', 'Dono']} linhas={a.planos.map((x) => [<strong key="a">{x.acao}</strong>, x.alvo, x.impacto, x.dono])} />
        </Secao>
        <Secao n={10} titulo={`Eficácia das ações${a.decisoes.eficacia === null ? '' : `: ${pc(a.decisoes.eficacia)} das decisões medidas foram eficazes`}`}>
          <p className="mb-3 text-sm">{a.decisoes.aguardando} aguardando o gestor · {a.decisoes.execucao} em execução · {a.decisoes.justificar} pedem justificativa · {a.decisoes.concluidas} concluídas</p>
          <div className="grid gap-4 md:grid-cols-2">
            <Tabela cab={['Foram bem', 'Gestor', 'Resultado']} linhas={a.eficazes.map((d) => [`${d.titulo} · ${d.setor}`, d.gestor, <span key="r" className="font-bold text-bom">{pc(d.var)}</span>])} />
            <Tabela cab={['Sem eficácia', 'Resultado', 'Motivo']} linhas={a.naoEficazes.map((d) => [`${d.titulo} · ${d.setor}`, <span key="r" className="font-bold text-ruim">{pc(d.var)}</span>, d.motivo])} />
          </div>
        </Secao>
        <Secao n={11} titulo={`Top 10 maiores bancos · ${n0(a.vencer30.horas)} h vencem em 30 dias`}>
          <Tabela cab={['Pessoa', 'Setor', 'Banco', 'Semana', 'Dias de folga']} linhas={a.top.map((t) => [t.nome, t.setor, `${n0(t.horas)} h`, <Var key="v" v={t.var} />, n1(t.dias)])} />
        </Secao>
      </article>
    </div>
  )
}
