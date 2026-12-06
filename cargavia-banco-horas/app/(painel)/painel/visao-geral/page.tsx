import type { Metadata } from 'next'
import { Suspense } from 'react'
import { contexto, evolucao, matriz, ranking, resumo, texto } from '@/lib/dados'
import { fmtCompetencia, fmtDec, fmtHoras, fmtHorasSinal, fmtInt, fmtMoeda, fmtMoedaCurta, fmtPct, variacao } from '@/lib/format'
import { FAIXAS, JORNADA_HORAS, LIMITE_DEFASAGEM, ritmoMeta, turnover } from '@/lib/regras'
import { FilterBar } from '@/components/painel/FilterBar'
import { BarList, LineChart, MatrizChart } from '@/components/painel/charts'
import { Delta, Kpi, Painel, Segmentos, Vazio } from '@/components/painel/ui'

export const metadata: Metadata = { title: 'Indicadores e matriz' }

type SP = Promise<Record<string, string | string[] | undefined>>

export default async function VisaoGeral({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams
  const ctx = await contexto(sp)
  const dim = texto(sp.dim, ['unidade', 'diretoria', 'setor'], 'diretoria')

  const barra = (
    <Suspense>
      <FilterBar semanas={ctx.semanas} unidades={ctx.unidades} diretorias={ctx.diretorias} setores={ctx.setores} valores={ctx.filtros} />
    </Suspense>
  )
  if (ctx.semAcesso) return <>{barra}<SemEscopo /></>

  const [r, evo, rank, mat, absR] = await Promise.all([
    resumo(ctx.supabase, ctx.filtros),
    evolucao(ctx.supabase, ctx.filtros),
    ranking(ctx.supabase, ctx.filtros, dim),
    matriz(ctx.supabase, ctx.filtros),
    ctx.supabase.rpc('f_absenteismo', { p_semana: ctx.filtros.semana, p_unidade: ctx.filtros.unidade, p_diretoria: ctx.filtros.diretoria, p_setor: ctx.filtros.setor }),
  ])
  const abs = (absR.data ?? { pct: 0, horas: 0, atestado: 0, falta: 0, outros: 0, competencia: null }) as { pct: number; horas: number; atestado: number; falta: number; outros: number; competencia: string | null }
  if (!r) return <>{barra}<Vazio texto="Sem dados para esta seleção." /></>

  const semana = ctx.semanas.find((s) => s.id === ctx.filtros.semana)!
  const ritmo = ritmoMeta(r)
  const ibh = r.horas_possiveis ? r.horas / r.horas_possiveis : 0
  const tn = turnover(r.tn_hc, r.tn_adm, r.tn_desl, r.tn_aum, r.tn_red)
  const vagas = Math.max(r.quadro_limite - r.quadro_ocupado, 0)
  const pareto = r.horas ? r.top100_horas / r.horas : 0
  const custoHe = r.he_folha_valor + r.he_rescisao_valor
  const mediaPorPessoa = mat.reduce((s, m) => s + m.horas, 0) / Math.max(mat.reduce((s, m) => s + m.colaboradores, 0), 1)
  const contratar = mat.filter((m) => m.defasagem_pct > LIMITE_DEFASAGEM && m.horas_por_colab > mediaPorPessoa).sort((a, b) => b.horas - a.horas)
  const compensar = mat.filter((m) => m.defasagem_pct <= LIMITE_DEFASAGEM && m.horas_por_colab > mediaPorPessoa).sort((a, b) => b.horas - a.horas)
  const evoAte = evo.filter((e) => e.semana_id <= ctx.filtros.semana)
  const riscos = [r.risco_compulsorio, r.risco_critico, r.risco_alto, r.risco_medio, r.colaboradores - r.risco_compulsorio - r.risco_critico - r.risco_alto - r.risco_medio]

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold">Indicadores e matriz contratar × compensar</h1>
          <p className="text-sm text-suave">
            Semana <strong className="text-texto">{semana.rotulo}</strong> · competência {fmtCompetencia(r.competencia)} · {fmtInt(r.colaboradores)} colaboradores no escopo
          </p>
        </div>
        {barra}
      </div>

      {/* 1. Indicadores principais */}
      <section aria-label="Indicadores principais" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi titulo="Saldo do banco" valor={fmtHoras(r.horas)} destaque
          detalhe={<>
            <Delta valor={variacao(r.horas, r.horas_ant)} texto={`${fmtPct(Math.abs(variacao(r.horas, r.horas_ant)))} vs semana anterior`} />
            <p className="mt-1">{fmtHorasSinal(r.horas - r.horas_ant)} h na semana · ≈ {fmtInt(r.horas / JORNADA_HORAS)} dias de folga</p>
          </>} />
        <Kpi titulo="Passivo do banco" valor={fmtMoeda(r.valor)}
          detalhe={<>
            <Delta valor={variacao(r.valor, r.valor_ant)} texto={`${fmtMoeda(Math.abs(r.valor - r.valor_ant))} na semana`} />
            <p className="mt-1">Custo se todo o saldo fosse pago hoje (+50%)</p>
          </>} />
        <Kpi titulo={`Meta de ${fmtCompetencia(r.competencia)}`} valor={`${ritmo.realizada >= 0 ? '−' : '+'}${fmtPct(Math.abs(ritmo.realizada))}`}
          detalhe={<>
            <p>Meta: reduzir {fmtPct(r.meta_reducao)} sobre o fechamento anterior ({fmtHoras(r.horas_base)} h)</p>
            <p className={`mt-1 font-semibold ${ritmo.noRitmo ? 'text-bom' : 'text-ruim'}`}>
              <span aria-hidden="true">{ritmo.noRitmo ? '✔ ' : '✖ '}</span>
              {ritmo.mesFechado
                ? ritmo.noRitmo ? 'Meta do mês atingida' : `Mês fechado ${fmtHoras(ritmo.falta)} h acima do alvo`
                : ritmo.noRitmo ? 'No ritmo para bater a meta' : `Precisa reduzir ${fmtHoras(ritmo.necessario)} h/semana (${r.semanas_restantes} restantes)`}
            </p>
          </>} />
        <Kpi titulo="Índice de banco (IBH)" valor={fmtPct(ibh, 2)}
          detalhe={<>
            <Delta valor={ibh - r.meta_ibh} texto={`${fmtPct(Math.abs(ibh - r.meta_ibh), 2)} ${ibh > r.meta_ibh ? 'acima' : 'abaixo'} do teto`} />
            <p className="mt-1">Banco ÷ horas possíveis · teto {fmtPct(r.meta_ibh, 2)}</p>
          </>} />
      </section>

      <section aria-label="Indicadores de apoio" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
        <Kpi titulo={`Horas extras pagas · ${fmtCompetencia(r.competencia_ant)}`} valor={fmtMoeda(custoHe)}
          detalhe={<p>Folha {fmtMoedaCurta(r.he_folha_valor)} ({fmtHoras(r.he_folha_horas)} h) · Rescisão {fmtMoedaCurta(r.he_rescisao_valor)}</p>} />
        <Kpi titulo={`Turnover · ${fmtCompetencia(r.competencia_ant)}`} valor={fmtPct(tn, 2)}
          detalhe={<p>{fmtInt(r.tn_adm)} admissões · {fmtInt(r.tn_desl)} desligamentos · HC {fmtInt(r.tn_hc)}</p>} />
        <Kpi titulo={`Absenteísmo${abs.competencia ? ` · ${fmtCompetencia(abs.competencia)}` : ''}`} valor={fmtPct(Number(abs.pct), 2)}
          detalhe={<p>{fmtHoras(Number(abs.horas))} h ausentes · atestado {fmtHoras(Number(abs.atestado))} h · faltas {fmtHoras(Number(abs.falta))} h</p>} />
        <Kpi titulo="Defasagem do quadro" valor={`${fmtInt(vagas)} vagas`}
          detalhe={<p>{fmtPct(r.quadro_limite ? vagas / r.quadro_limite : 0)} do limite · {fmtInt(r.quadro_ocupado)} de {fmtInt(r.quadro_limite)}</p>} />
        <Kpi titulo="Férias na semana" valor={`${fmtInt(r.ferias)} pessoas`}
          detalhe={<p>{fmtPct(r.colaboradores ? r.ferias / r.colaboradores : 0)} do time fora</p>} />
      </section>

      {/* 2. Tendência */}
      <div className="grid gap-6 xl:grid-cols-3">
        <Painel titulo="Evolução do saldo" subtitulo="Horas de banco ao fim de cada semana · linhas pontilhadas separam os meses" className="xl:col-span-2">
          <LineChart titulo="Saldo de banco de horas"
            dados={evoAte.map((e) => ({ rotulo: e.rotulo.slice(0, 5), valor: e.horas, grupo: fmtCompetencia(e.competencia) }))}
            formatar={(v) => `${fmtHoras(v)} h`} formatarEixo={(v) => `${fmtInt(v / 1000)} mil`} />
        </Painel>
        <Painel titulo="Faixas de risco" subtitulo={`Pessoas por saldo · Top 100 concentram ${fmtPct(pareto)} do banco`}>
          <BarList
            dados={FAIXAS.map((f, i) => ({ rotulo: `${f.risco} (${f.regra})`, valor: riscos[i] }))}
            formatar={(v) => `${fmtInt(v)} pessoas`} />
          <p className="mt-4 rounded-lg bg-superficie-2 p-3 text-xs text-suave">
            <strong className="text-texto">Pareto:</strong> {fmtPct(100 / Math.max(r.colaboradores, 1))} das pessoas (Top 100) somam {fmtHoras(r.top100_horas)} h — {fmtPct(pareto)} do saldo. Começar por elas dá o maior retorno.
          </p>
        </Painel>
      </div>

      {/* 3. Onde agir */}
      <div className="grid gap-6 xl:grid-cols-3">
        <Painel titulo="Ranking do banco" subtitulo="Saldo atual e variação vs semana anterior"
          acoes={<Segmentos param="dim" atual={dim} sp={sp} path="/painel"
            opcoes={[{ valor: 'unidade', rotulo: 'Unidade' }, { valor: 'diretoria', rotulo: 'Diretoria' }, { valor: 'setor', rotulo: 'Setor' }]} />}>
          <div className="max-h-[420px] overflow-y-auto pr-1">
            <BarList detalhe
              dados={rank.slice(0, 15).map((x) => ({
                rotulo: x.chave, valor: x.horas,
                detalhe: <Delta valor={variacao(x.horas, x.horas_ant)} texto={fmtPct(Math.abs(variacao(x.horas, x.horas_ant)))} />,
              }))}
              formatar={(v) => `${fmtHoras(v)} h`} />
          </div>
        </Painel>
        <Painel titulo="Contratar ou compensar?" subtitulo="Cada ponto é um setor: falta de pessoal × banco por pessoa" className="xl:col-span-2">
          {mat.length ? (
            <MatrizChart limiteX={LIMITE_DEFASAGEM} limiteY={mediaPorPessoa}
              pontos={mat.map((m) => ({ rotulo: `${m.setor} · ${m.unidade}`, x: m.defasagem_pct, y: m.horas_por_colab, tamanho: m.horas }))} />
          ) : <Vazio texto="Sem setores no filtro." />}
          <div className="mt-4 grid gap-4 md:grid-cols-2">
            <ListaAcao titulo="Contratar" texto="Vagas abertas e banco alto: o banco nasce da falta de gente." itens={contratar.slice(0, 5)} />
            <ListaAcao titulo="Compensar folgas" texto="Quadro completo e banco alto: dá para programar folgas já." itens={compensar.slice(0, 5)} />
          </div>
        </Painel>
      </div>
    </div>
  )
}

function ListaAcao({ titulo, texto: t, itens }: { titulo: string; texto: string; itens: { setor_id: number; setor: string; unidade: string; vagas: number; horas: number; horas_por_colab: number }[] }) {
  return (
    <div className="rounded-xl border border-borda bg-fundo p-4">
      <p className="text-sm font-semibold text-laranja">{titulo} · {itens.length ? `${itens.length} prioritários` : 'nenhum'}</p>
      <p className="mb-2 text-xs text-suave">{t}</p>
      <ul className="space-y-1.5 text-sm">
        {itens.map((m) => (
          <li key={m.setor_id} className="flex justify-between gap-2">
            <span className="truncate">{m.setor} · <span className="text-suave">{m.unidade}</span></span>
            <span className="shrink-0 tabular-nums text-suave">{fmtDec(m.horas_por_colab)} h/p · {m.vagas} vagas</span>
          </li>
        ))}
      </ul>
    </div>
  )
}

function SemEscopo() {
  return (
    <div className="mt-6 rounded-2xl border border-borda bg-superficie p-8 text-center">
      <h1 className="text-xl font-semibold">Seu usuário ainda não tem escopo de acesso</h1>
      <p className="mt-2 text-sm text-suave">Peça ao administrador para liberar suas diretorias, unidades ou setores.</p>
    </div>
  )
}
