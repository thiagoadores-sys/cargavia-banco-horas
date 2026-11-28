import type { Metadata } from 'next'
import { Suspense } from 'react'
import { contexto, evolucao, ranking, resumo, topMov } from '@/lib/dados'
import { fmtHoras, fmtMoeda, fmtPct } from '@/lib/format'
import { ritmoMeta } from '@/lib/regras'
import { FilterBar } from '@/components/painel/FilterBar'
import { RelatorioBotoes, type DadosRelatorio } from '@/components/RelatorioBotoes'
import { Vazio } from '@/components/painel/ui'
import { card } from '@/lib/ui'

export const metadata: Metadata = { title: 'Relatórios' }
type SP = Promise<Record<string, string | string[] | undefined>>
const MES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro']

export default async function Relatorios({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams
  const ctx = await contexto(sp)
  const barra = <Suspense><FilterBar semanas={ctx.semanas} unidades={ctx.unidades} diretorias={ctx.diretorias} setores={ctx.setores} valores={ctx.filtros} /></Suspense>
  if (ctx.semAcesso) return <>{barra}<Vazio texto="Seu usuário ainda não tem escopo de acesso." /></>
  const f = ctx.filtros
  const [r, evo, rank, top, dec] = await Promise.all([
    resumo(ctx.supabase, f), evolucao(ctx.supabase, f), ranking(ctx.supabase, f, f.unidade ? 'setor' : 'unidade'), topMov(ctx.supabase, f, 'horas'),
    ctx.supabase.from('decisoes').select('status'),
  ])
  if (!r) return <>{barra}<Vazio texto="Sem dados para esta seleção." /></>
  const { data: med } = await ctx.supabase.from('decisao_medicoes').select('resultado')
  const st = (dec.data ?? []).map((d) => d.status as string)
  const semana = ctx.semanas.find((s) => s.id === f.semana)!
  const escopo = ctx.unidades.find((u) => u.id === f.unidade)?.nome ?? 'Empresa toda'
  const ritmo = ritmoMeta(r)
  const dados: DadosRelatorio = {
    semana: semana.rotulo, escopo, mes: MES[Number(r.competencia.slice(5, 7)) - 1],
    horas: r.horas, horasAnt: r.horas_ant, horasBase: r.horas_base, meta: r.meta_reducao, alvo: ritmo.alvo, valor: r.valor, colaboradores: r.colaboradores,
    top100: r.top100_horas,
    riscos: [['Acima de 180 h', r.risco_compulsorio], ['100 a 180 h', r.risco_critico], ['60 a 100 h', r.risco_alto], ['30 a 60 h', r.risco_medio]].map(([faixa, n]) => ({ faixa: String(faixa), n: Number(n) })),
    evolucao: evo.filter((e) => e.semana_id <= f.semana).slice(-12).map((e) => ({ rotulo: e.rotulo, horas: e.horas })),
    ranking: rank.slice(0, 10).map((x) => ({ nome: x.chave, horas: x.horas, var: x.horas - x.horas_ant })),
    top: top.filter((m) => m.pos !== null).slice(0, 10).map((m) => ({ nome: m.nome, setor: `${m.setor} · ${m.unidade}`, horas: m.horas, var: m.horas - m.horas_ant })),
    decisoes: { aguardando: st.filter((s) => ['aguardando', 'proposta', 'recusada'].includes(s)).length, execucao: st.filter((s) => s === 'execucao').length,
      justificar: st.filter((s) => ['justificar', 'avaliar', 'escalada'].includes(s)).length, eficazes: (med ?? []).filter((m) => m.resultado === 'eficaz').length, medidas: (med ?? []).length },
  }
  const varSem = r.horas - r.horas_ant

  return (
    <div className="space-y-6">
      <div className="nao-imprimir flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-laranja">Ação · relatórios</p>
          <h1 className="mt-1 text-3xl font-bold tracking-tight">Resumo semanal pronto para a reunião</h1>
          <p className="mt-1 text-sm text-suave">Escolha a semana e a unidade. O PowerPoint e o PDF saem com os números do sistema; cada download fica registrado na auditoria.</p>
        </div>
        {barra}
      </div>
      <RelatorioBotoes dados={dados} />
      <article className={`${card} folha space-y-6 p-8`}>
        <header className="border-b border-borda pb-4">
          <p className="text-sm font-bold text-laranja">Cargavia · Resumo semanal do banco de horas</p>
          <h2 className="mt-1 text-2xl font-bold">{escopo} · semana {semana.rotulo}</h2>
          <p className="text-sm text-suave">Empresa e dados fictícios (portfólio)</p>
        </header>
        <section>
          <h3 className="mb-2 font-bold">1. Banco em {fmtHoras(r.horas)} h: {varSem > 0 ? '+' : '−'}{fmtHoras(Math.abs(varSem))} h na semana</h3>
          <ul className="list-disc space-y-1 pl-5 text-sm">
            <li>Início do mês: {fmtHoras(r.horas_base)} h · alvo de {dados.mes}: {fmtHoras(ritmo.alvo)} h (meta −{fmtPct(r.meta_reducao)})</li>
            <li>{ritmo.mesFechado ? (ritmo.falta <= 0 ? 'Meta do mês batida.' : `Mês fechou ${fmtHoras(ritmo.falta)} h acima do alvo.`) : ritmo.noRitmo ? 'No ritmo para bater a meta.' : `Precisa reduzir ${fmtHoras(ritmo.necessario)} h por semana nas ${r.semanas_restantes} semanas restantes.`}</li>
            <li>Passivo se pago hoje: {fmtMoeda(r.valor)} · {r.colaboradores.toLocaleString('pt-BR')} pessoas</li>
          </ul>
        </section>
        <section>
          <h3 className="mb-2 font-bold">2. Onde está o banco</h3>
          <table className="w-full text-sm"><tbody>
            {dados.ranking.map((x) => <tr key={x.nome} className="border-b border-borda"><td className="py-1.5">{x.nome}</td><td className="py-1.5 text-right font-semibold">{fmtHoras(x.horas)} h</td><td className={`py-1.5 text-right ${x.var > 0 ? 'text-ruim' : 'text-bom'}`}>{x.var > 0 ? '▲ +' : '▼ '}{fmtHoras(x.var)}</td></tr>)}
          </tbody></table>
        </section>
        <section>
          <h3 className="mb-2 font-bold">3. Top 10 maiores bancos · o Top 100 concentra {fmtPct(r.horas ? r.top100_horas / r.horas : 0, 0)}</h3>
          <table className="w-full text-sm"><tbody>
            {dados.top.map((x) => <tr key={x.nome} className="border-b border-borda"><td className="py-1.5">{x.nome}</td><td className="py-1.5 text-suave">{x.setor}</td><td className="py-1.5 text-right font-semibold">{fmtHoras(x.horas)} h</td></tr>)}
          </tbody></table>
        </section>
        <section>
          <h3 className="mb-2 font-bold">4. Plano de ação: {dados.decisoes.eficazes} de {dados.decisoes.medidas} decisões medidas foram eficazes</h3>
          <p className="text-sm">{dados.decisoes.aguardando} aguardando o gestor · {dados.decisoes.execucao} em execução · {dados.decisoes.justificar} precisam de justificativa</p>
        </section>
      </article>
    </div>
  )
}
