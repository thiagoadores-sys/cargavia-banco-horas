import { CoberturaDados } from '@/components/CoberturaDados'
import type { Metadata } from 'next'
import { Suspense } from 'react'
import Link from 'next/link'
import { pendenciasGestores } from '@/lib/pendencias'
import { contexto, evolucao, resumo } from '@/lib/dados'
import { fmtCompetencia, fmtHoras, fmtInt, fmtMoeda, fmtPct } from '@/lib/format'
import { ritmoMeta } from '@/lib/regras'
import { FilterBar } from '@/components/painel/FilterBar'
import { Dial } from '@/components/relogio/Dial'
import { Heatmap } from '@/components/relogio/Heatmap'
import { Simulador } from '@/components/relogio/Simulador'
import { SimuladorCompensacao } from '@/components/relogio/SimuladorCompensacao'
import { Vazio } from '@/components/painel/ui'
import { card } from '@/lib/ui'

export const metadata: Metadata = { title: 'Relógio da meta' }
type SP = Promise<Record<string, string | string[] | undefined>>
const MES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez']
const MES_LONGO = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro']

export default async function RelogioDaMeta({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams
  const ctx = await contexto(sp)
  const barra = <Suspense><FilterBar semanas={ctx.semanas} unidades={ctx.unidades} diretorias={ctx.diretorias} setores={ctx.setores} valores={ctx.filtros} /></Suspense>
  if (ctx.semAcesso) return <>{barra}<Vazio texto="Seu usuário ainda não tem escopo de acesso." /></>

  const f = ctx.filtros
  // Tudo em paralelo; a evolução das unidades vem numa consulta só
  const [r, evo, { data: eu }, { data: dist }] = await Promise.all([
    resumo(ctx.supabase, f),
    evolucao(ctx.supabase, f),
    ctx.supabase.rpc('f_evolucao_unidades', { p_diretoria: f.diretoria }),
    ctx.supabase.rpc('f_distribuicao_banco', { p_semana: f.semana, p_unidade: f.unidade, p_diretoria: f.diretoria, p_setor: f.setor }),
  ])
  if (!r) return <>{barra}<Vazio texto="Sem dados para esta seleção." /></>
  const linhasU = ((eu ?? []) as { unidade_id: number; semana_id: number; horas: number }[])
  const porUnidade = ctx.unidades.map((u) => linhasU.filter((x) => x.unidade_id === u.id).map((x) => ({ semana_id: x.semana_id, horas: Number(x.horas) })))
  const somaSemana = new Map<number, number>()
  for (const x of linhasU) somaSemana.set(x.semana_id, (somaSemana.get(x.semana_id) ?? 0) + Number(x.horas))
  const total = [...somaSemana.entries()].sort((a, b) => a[0] - b[0]).map(([semana_id, horas]) => ({ semana_id, horas }))

  const extra = r as unknown as { semana_inicio_mes: number; semana_fim_mes: number }
  const H = new Map(evo.map((e) => [e.semana_id, e.horas]))
  const ritmo = ritmoMeta(r)
  const reduzido = r.horas_base - r.horas
  const progresso = r.meta_reducao ? ritmo.realizada / r.meta_reducao : 0
  const corCentro = progresso >= 1 ? 'var(--cor-bom)' : reduzido >= 0 ? '#FFFFFF' : 'var(--cor-ruim)'
  const [ano, mes] = r.competencia.split('-').map(Number)
  const nomeMes = MES_LONGO[mes - 1]
  const semanasMes = ctx.semanas.filter((s) => s.competencia === r.competencia)
  const dial = semanasMes.map((s, i) => {
    const ant = H.get(s.id - 1) ?? r.horas_base
    return { rotulo: `S${i + 1}`, reduziu: (H.get(s.id) ?? 0) <= ant, futura: s.id > f.semana, atual: s.id === f.semana }
  })
  // Alta média das últimas 4 semanas (para o simulador)
  const ult = evo.filter((e) => e.semana_id <= f.semana).slice(-5)
  const crescimento = ult.length > 1 ? (ult.at(-1)!.horas - ult[0].horas) / (ult.length - 1) : 0
  const vagas = Math.max(0, r.quadro_limite - r.quadro_ocupado)
  const efetiva = r.quadro_limite ? (r.quadro_ocupado - r.ferias) / r.quadro_limite : 0
  const semAtual = ctx.semanas.find((s) => s.id === f.semana)!
  // Consultor: contador de gestores cobrados que ainda não resolveram
  const cob = ctx.perfil?.papel === 'consultor' ? await pendenciasGestores(ctx.supabase) : null
  const unidadeNome = ctx.unidades.find((u) => u.id === f.unidade)?.nome ?? 'Empresa toda'
  const base = new URLSearchParams()
  for (const k of ['diretoria']) { const v = sp[k]; if (typeof v === 'string') base.set(k, v) }
  const linhas = [
    { id: null, nome: 'Empresa toda', horas: total.map((e) => e.horas) },
    ...ctx.unidades.map((u, i) => ({ id: u.id, nome: u.nome, horas: porUnidade[i].map((e) => e.horas) })),
  ]
  const semanasHm = ctx.semanas.map((s) => ({ id: s.id, rotulo: s.rotulo, mes: MES[Number(s.competencia.slice(5, 7)) - 1] }))
  const titulo = ritmo.mesFechado
    ? (ritmo.falta <= 0 ? `Meta de ${nomeMes} batida` : `${nomeMes[0].toUpperCase() + nomeMes.slice(1)} fechou ${fmtHoras(ritmo.falta)} h acima da meta`)
    : ritmo.noRitmo ? `No ritmo para bater a meta de ${nomeMes}` : `Distância da meta: ${fmtHoras(Math.max(0, ritmo.falta))} h`

  return (
    <div className="space-y-6">
      <CoberturaDados />
      {cob && cob.comPend.length > 0 && (
        <Link href="/acoes" className={`flex flex-wrap items-center gap-x-4 gap-y-1 rounded-xl border px-4 py-3 text-sm ${cob.escalar.length ? 'border-ruim/60 bg-ruim/10' : 'border-alerta/60 bg-alerta/10'}`}>
          <strong>Pendências dos gestores</strong>
          <span>{cob.comPend.length} gestor(es) com pendência</span>
          <span className="text-alerta">{cob.semResp.length} cobrado(s) e ainda sem resolver</span>
          {cob.escalar.length > 0 && <span className="font-semibold text-ruim">{cob.escalar.length} há mais de 24 h · escalar à diretoria</span>}
          <span className="ml-auto text-xs underline">Ver e cobrar →</span>
        </Link>
      )}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-laranja">Relógio da meta · {unidadeNome} · semana {semAtual.rotulo}</p>
          <h1 className="mt-1 text-2xl font-bold sm:text-3xl tracking-tight">{titulo}</h1>
          <p className="mt-1 text-sm text-suave">Meta de {fmtCompetencia(r.competencia)}: reduzir {fmtPct(r.meta_reducao)} sobre o fechamento do mês anterior · {fmtInt(r.colaboradores)} pessoas</p>
        </div>
        {barra}
      </div>

      <div className="grid gap-6 xl:grid-cols-[1.35fr_1fr]">
        <section aria-labelledby="t-relogio" className={`${card} grid items-center gap-6 p-6 md:grid-cols-[minmax(260px,380px)_1fr]`}>
          <h2 id="t-relogio" className="sr-only">Relógio da meta</h2>
          <Dial semanas={dial} progresso={progresso} cor={corCentro}
            centro={`${reduzido >= 0 ? '−' : '+'}${fmtHoras(Math.abs(reduzido))} h`}
            centroPct={`${reduzido >= 0 ? '−' : '+'}${fmtPct(Math.abs(ritmo.realizada))}`}
            rotulo={reduzido >= 0 ? 'Reduzido no mês' : 'Aumento no mês'} />
          <div className="grid gap-4 text-sm">
            <div><p className="text-xs text-suave">Meta do mês</p><p className="text-xl font-bold">−{fmtHoras(r.horas_base * r.meta_reducao)} h <span className="text-sm text-suave">(−{fmtPct(r.meta_reducao)})</span></p></div>
            <div><p className="text-xs text-suave">Alvo de fechamento</p><p className="text-xl font-bold">{fmtHoras(ritmo.alvo)} h</p></div>
            <div><p className="text-xs text-suave">{ritmo.mesFechado ? 'Resultado' : 'Ritmo necessário'}</p>
              <p className={`text-xl font-bold ${ritmo.noRitmo ? 'text-bom' : 'text-ruim'}`}>
                {ritmo.mesFechado ? (ritmo.falta <= 0 ? '✔ Meta batida' : `✖ ${fmtHoras(ritmo.falta)} h acima`) : ritmo.noRitmo ? '✔ No ritmo' : `−${fmtHoras(ritmo.necessario)} h/semana`}
              </p>
              {!ritmo.mesFechado && <p className="text-xs text-suave">{r.semanas_restantes} semana(s) restante(s)</p>}
            </div>
            <div className="flex flex-wrap gap-3 text-xs text-suave">
              <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-laranja" aria-hidden="true" />semana reduziu</span>
              <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-ruim" aria-hidden="true" />semana aumentou</span>
              <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-[#232327]" aria-hidden="true" />a vir</span>
            </div>
          </div>
        </section>

        <div className="grid content-start gap-4">
          <section aria-label="Banco no início do período" className={`${card} p-4 sm:p-5`}>
            <p className="text-xs font-semibold uppercase tracking-wider text-suave">Banco no início do período</p>
            <p className="mt-1 text-2xl font-bold sm:text-3xl tabular-nums">{fmtHoras(r.horas_base)} h</p>
            <p className="text-xs text-suave">fechamento do mês anterior · {fmtMoeda(r.valor_base)}</p>
          </section>
          <section aria-label="Banco atual" className="rounded-2xl border border-laranja bg-superficie p-5">
            <p className="text-xs font-semibold uppercase tracking-wider text-suave">Banco atual · semana {semAtual.rotulo}</p>
            <p className="mt-1 text-2xl font-bold sm:text-3xl tabular-nums">{fmtHoras(r.horas)} h</p>
            <p className={`text-sm font-bold ${r.horas > r.horas_ant ? 'text-ruim' : 'text-bom'}`}>
              {r.horas > r.horas_ant ? '▲ +' : '▼ −'}{fmtHoras(Math.abs(r.horas - r.horas_ant))} h na semana
            </p>
          </section>
          <section aria-label="Passivo" className={`${card} grid grid-cols-2 gap-4 p-5`}>
            <div><p className="text-xs text-suave">Passivo se pago hoje</p><p className="text-xl font-bold">{fmtMoeda(r.valor)}</p></div>
            <div><p className="text-xs text-suave">Top 100 concentra</p><p className="text-xl font-bold">{fmtPct(r.horas ? r.top100_horas / r.horas : 0, 0)}</p></div>
          </section>
        </div>
      </div>

      <Simulador horas={r.horas} alvo={ritmo.alvo} top100={r.top100_horas} crescimento={crescimento}
        semanasRestantes={r.semanas_restantes} valorHora={r.horas ? r.valor / r.horas : 0} mes={nomeMes} />

      <section aria-labelledby="t-sim-comp" className={`${card} p-4 sm:p-6`}>
        <h2 id="t-sim-comp" className="text-lg font-bold">Simulador de compensação</h2>
        <p className="mb-4 text-sm text-suave">E se todos com saldo até um limite de horas folgassem até zerar o banco? Veja o impacto na meta, no passivo e na equipe, cenário a cenário.</p>
        <SimuladorCompensacao dados={(dist ?? { setores: [], pessoas: [], total_pessoas: 0 }) as { setores: string[]; setor_ids?: number[]; pessoas: [number, number, number, number?][]; total_pessoas: number }}
          horas={r.horas} alvo={ritmo.alvo} mes={nomeMes} podeDecidir={['mestre', 'diretor'].includes(ctx.perfil?.papel ?? '')}
          prazoPadrao={new Date(Date.now() + 14 * 864e5).toISOString().slice(0, 10)} />
      </section>

      <section aria-labelledby="t-cap" className={`${card} p-4 sm:p-6`}>
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-laranja">Capacidade da semana · {unidadeNome}</p>
        <h2 id="t-cap" className="mt-1 text-xl font-bold">Capacidade efetiva de {fmtPct(efetiva)}: {fmtInt(r.ferias + vagas)} posições sem gente trabalhando</h2>
        <p className="mt-1 text-sm text-suave">Férias e vagas abertas explicam parte da alta do banco: quem fica cobre quem falta.</p>
        <div className="mt-4 grid gap-px overflow-hidden rounded-xl border border-borda bg-borda sm:grid-cols-2 lg:grid-cols-4">
          {[['Quadro ativo', fmtInt(r.quadro_ocupado), `limite de ${fmtInt(r.quadro_limite)} posições`],
            ['De férias', fmtInt(r.ferias), `${fmtPct(r.quadro_ocupado ? r.ferias / r.quadro_ocupado : 0)} do time`],
            ['Vagas em aberto', fmtInt(vagas), `${fmtPct(r.quadro_limite ? vagas / r.quadro_limite : 0)} do limite`],
            ['Capacidade efetiva', fmtPct(efetiva), 'trabalhando ÷ limite do quadro']].map(([t, v, d]) => (
            <div key={t} className="bg-superficie p-4"><p className="text-xs text-suave">{t}</p><p className="text-2xl font-bold">{v}</p><p className="text-xs text-neutro">{d}</p></div>
          ))}
        </div>
        <div className="mt-4 flex h-3.5 gap-0.5 overflow-hidden rounded-full" role="img" aria-label={`Do limite de ${fmtInt(r.quadro_limite)}: ${fmtInt(r.quadro_ocupado - r.ferias)} trabalhando, ${fmtInt(r.ferias)} de férias, ${fmtInt(vagas)} vagas`}>
          <span className="bg-neutro" style={{ flex: Math.max(0, r.quadro_ocupado - r.ferias) }} />
          <span className="bg-[#FFB066]" style={{ flex: r.ferias }} />
          <span className="bg-laranja" style={{ flex: vagas }} />
        </div>
        <div className="mt-2 flex flex-wrap gap-4 text-xs text-suave">
          <span>■ <span className="text-neutro">trabalhando</span></span><span className="text-[#FFB066]">■ férias</span><span className="text-laranja">■ vagas abertas</span>
          <span>Afastamentos entram quando a base for importada.</span>
        </div>
      </section>

      <section aria-labelledby="t-calor" className={`${card} p-4 sm:p-6`}>
        <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
          <div><h2 id="t-calor" className="text-lg font-bold">Mapa de calor · variação semanal por unidade</h2>
            <p className="text-xs text-suave">Clique num quadrado: o painel inteiro muda para aquela unidade e semana. Verde caiu, vermelho subiu.</p></div>
          <p className="text-xs text-suave">{ano}</p>
        </div>
        <Heatmap linhas={linhas} semanas={semanasHm} unidadeAtual={f.unidade} semanaAtual={f.semana} base={base.toString()} />
      </section>
    </div>
  )
}
