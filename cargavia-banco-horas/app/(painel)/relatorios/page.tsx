import type { Metadata } from 'next'
import { Suspense } from 'react'
import { contexto, evolucao, matriz, ranking, resumo, topMov } from '@/lib/dados'
import { carregarDecisoes } from '@/lib/decisoes'
import { FORMATOS, FORMATOS_PERMITIDOS, FORMATO_PADRAO, SECOES, analisar, progressoTxt, type Extra, type Formato } from '@/lib/relatorio'
import { STATUS, dataCurta } from '@/lib/fluxo'
import Link from 'next/link'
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
const brl = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 })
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
  const papel = ctx.perfil?.papel ?? 'gestor'
  const permitidos = FORMATOS_PERMITIDOS[papel] ?? ['gestor']
  const pedido = typeof sp.formato === 'string' ? (sp.formato as Formato) : undefined
  const formato: Formato = pedido && permitidos.includes(pedido) ? pedido : (FORMATO_PADRAO[papel] ?? 'gestor')
  const fm = FORMATOS[formato]
  const p = { p_unidade: f.unidade, p_diretoria: f.diretoria, p_setor: f.setor }

  const [r, evo, unid, setores, mat, top, decisoes, venc, custoR, absR, cobR, vagasR, impR, admR] = await Promise.all([
    resumo(ctx.supabase, f), evolucao(ctx.supabase, f), ranking(ctx.supabase, f, 'unidade'), ranking(ctx.supabase, f, 'setor'),
    matriz(ctx.supabase, f), topMov(ctx.supabase, f, 'horas'), carregarDecisoes(ctx.supabase),
    ctx.supabase.rpc('f_vencimentos', p),
    ctx.supabase.rpc('f_custo', { p_semana: f.semana, ...p }),
    ctx.supabase.rpc('f_absenteismo', { p_semana: f.semana, ...p }),
    ctx.supabase.rpc('f_cobertura_dados'),
    ctx.supabase.from('vagas').select('setor_id, funcao, quantidade, status, prioridade, prazo').in('status', ['aberta', 'em_andamento']).limit(1000),
    ctx.supabase.from('importacoes').select('criado_em').order('criado_em', { ascending: false }).limit(1),
    ctx.supabase.from('setores').select('id').eq('natureza', 'administrativo'),
  ])
  if (!r) return <>{barra}<Vazio texto="Sem dados para esta seleção." /></>
  const semana = ctx.semanas.find((s) => s.id === f.semana)!
  const vl = ((venc.data ?? []) as { ate30: number | null; ate60: number | null; ate90: number | null; ate180: number | null }[])
  const venc30 = vl.reduce((a, v) => a + Number(v.ate30 ?? 0), 0)
  const a = analisar({
    semana: semana.rotulo, escopo: ctx.unidades.find((u) => u.id === f.unidade)?.nome ?? 'Empresa toda', mes: MES[Number(r.competencia.slice(5, 7)) - 1],
    r, evo, semanaId: f.semana, unid, setores, mat, top, decisoes, venc30, adm: ((admR.data ?? []) as { id: number }[]).map((x) => x.id),
  })

  // Dados complementares dos formatos
  const cu = (custoR.data ?? {}) as { completo?: number; so_adicional?: number; horas?: number; convencoes?: { nome: string; completo: number; pessoas: number }[] }
  const ab = (absR.data ?? {}) as { pct?: number; horas?: number; atestado?: number; falta?: number; competencia?: string | null }
  const cob = (cobR.data ?? {}) as { colaboradores?: number; com_remuneracao?: number; com_escala?: number; regra_confirmada?: boolean }
  const nomeSetor = new Map(mat.map((m) => [m.setor_id, `${m.setor} · ${m.unidade}`]))
  const valorHora = r.horas ? r.valor / r.horas : 0
  const porGestor = new Map<string, Extra['gestores'][number]>()
  for (const d of decisoes) {
    const g = porGestor.get(d.gestor) ?? { gestor: d.gestor, decisoes: 0, medidas: 0, eficazes: 0, abertas: 0, pct: null }
    g.decisoes++
    if (d.medicao) { g.medidas++; if (d.medicao.resultado === 'eficaz') g.eficazes++ }
    if (!['concluida', 'cancelada'].includes(d.status)) g.abertas++
    porGestor.set(d.gestor, g)
  }
  const ex: Extra = {
    custo: { completo: Number(cu.completo ?? 0), so: Number(cu.so_adicional ?? 0), convencoes: (cu.convencoes ?? []).map((c) => ({ nome: c.nome, completo: Number(c.completo), pessoas: Number(c.pessoas) })) },
    vencimentos: { a30: venc30, a60: vl.reduce((a, v) => a + Number(v.ate60 ?? 0), 0), a90: vl.reduce((a, v) => a + Number(v.ate90 ?? 0), 0), a180: vl.reduce((a, v) => a + Number(v.ate180 ?? 0), 0),
      valorHora, pessoas30: vl.filter((v) => Number(v.ate30 ?? 0) > 0).length },
    pessoal: { comp: r.competencia_ant, heFolhaH: r.he_folha_horas, heFolhaV: r.he_folha_valor, heResH: r.he_rescisao_horas, heResV: r.he_rescisao_valor,
      turnover: r.tn_hc ? (r.tn_adm + r.tn_desl - (r.tn_aum + r.tn_red)) / 2 / r.tn_hc : 0, adm: r.tn_adm, desl: r.tn_desl, hc: r.tn_hc,
      absPct: Number(ab.pct ?? 0), absH: Number(ab.horas ?? 0), atestado: Number(ab.atestado ?? 0), falta: Number(ab.falta ?? 0), absComp: ab.competencia ?? null, ferias: r.ferias },
    vagas: ((vagasR.data ?? []) as { setor_id: number; funcao: string; quantidade: number; status: string; prioridade: boolean; prazo: string | null }[])
      .filter((v) => nomeSetor.has(v.setor_id))
      .map((v) => ({ setor: nomeSetor.get(v.setor_id)!, funcao: v.funcao, qtd: v.quantidade, status: v.status, prioridade: v.prioridade, prazo: v.prazo }))
      .sort((x, y) => Number(y.prioridade) - Number(x.prioridade) || y.qtd - x.qtd).slice(0, 15),
    gestores: [...porGestor.values()].map((g) => ({ ...g, pct: g.medidas ? g.eficazes / g.medidas : null })).sort((x, y) => (y.pct ?? -1) - (x.pct ?? -1) || y.decisoes - x.decisoes).slice(0, 12),
    abertas: decisoes.filter((d) => !['concluida', 'cancelada'].includes(d.status)).sort((x, y) => x.prazo.localeCompare(y.prazo)).slice(0, 12)
      .map((d) => ({ titulo: d.titulo, setor: d.setor, gestor: d.gestor, status: STATUS[d.status]?.rotulo ?? d.status, prazo: d.prazo, plano: d.tipo === 'processos' ? progressoTxt(d.plano_processos) : null })),
    cobertura: { colaboradores: Number(cob.colaboradores ?? 0), remuneracao: Number(cob.com_remuneracao ?? 0), escala: Number(cob.com_escala ?? 0), regra: !!cob.regra_confirmada,
      ultimaImportacao: (impR.data?.[0]?.criado_em as string | undefined) ?? null },
  }
  const pcCob = (v: number) => pc(ex.cobertura.colaboradores ? v / ex.cobertura.colaboradores : 0)

  const conteudo: Record<string, () => React.ReactNode> = {
    resumo: () => <ul className="list-disc space-y-1 pl-5 text-sm">{a.resumo.map((t) => <li key={t}>{t}</li>)}</ul>,
    evolucao: () => (
      <div className="grid gap-1 text-xs">
        <p className="text-sm">Hoje {n0(a.kpis.horas)} h · em 5 semanas ≈ <strong>{n0(a.previsao.at(-1)?.horas ?? a.kpis.horas)} h</strong> (tendência linear).</p>
        <div className="flex h-24 items-end gap-1" aria-hidden="true">{[...a.evolucao, ...a.previsao].map((e, i) => {
          const max = Math.max(...a.evolucao.map((x) => x.horas), ...a.previsao.map((x) => x.horas), 1)
          return <span key={i} title={`${e.rotulo}: ${n0(e.horas)} h`} className={`flex-1 rounded-t ${i >= a.evolucao.length ? 'bg-laranja/40' : 'bg-laranja'}`} style={{ height: `${(e.horas / max) * 100}%` }} />
        })}</div>
      </div>
    ),
    custo: () => (
      <div className="grid gap-3">
        <div className="grid gap-3 sm:grid-cols-3">
          {[['Só a hora extra (conta manual)', brl(ex.custo.so)], ['Com reflexos e encargos', brl(ex.custo.completo)], ['Diferença', `+${pc(ex.custo.so ? ex.custo.completo / ex.custo.so - 1 : 0)}`]].map(([t, v], i) => (
            <div key={t} className={`rounded-xl border p-3 ${i === 1 ? 'border-laranja' : 'border-borda'}`}><p className="text-xs text-suave">{t}</p><p className="text-xl font-bold">{v}</p></div>))}
        </div>
        {ex.custo.convencoes.length > 1 && <Tabela cab={['Convenção', 'Pessoas', 'Passivo real']} linhas={ex.custo.convencoes.map((c) => [c.nome, n0(c.pessoas), brl(c.completo)])} />}
      </div>
    ),
    vencimentos: () => (
      <div className="grid gap-3 sm:grid-cols-4">
        {[['Até 30 dias', ex.vencimentos.a30, true], ['31 a 60 dias', ex.vencimentos.a60, false], ['61 a 90 dias', ex.vencimentos.a90, false], ['91 a 180 dias', ex.vencimentos.a180, false]].map(([t, h, d]) => (
          <div key={t as string} className={`rounded-xl border p-3 ${d ? 'border-laranja' : 'border-borda'}`}><p className="text-xs text-suave">{t as string}</p><p className="text-xl font-bold">{n0(h as number)} h</p>
            <p className="text-xs text-suave">≈ {brl((h as number) * ex.vencimentos.valorHora)} se pagas{d ? ` · ${n0(ex.vencimentos.pessoas30)} pessoas` : ''}</p></div>))}
      </div>
    ),
    gargalos: () => <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">{a.gargalos.map((g, i) => <div key={g.titulo} className={`rounded-xl border p-3 ${i === 0 ? 'border-laranja' : 'border-borda'}`}><p className="font-semibold">{g.titulo}</p><p className="text-sm text-suave">{g.texto}</p></div>)}</div>,
    faixas: () => (
      <div className="grid gap-2"><p className="text-sm">{pc((a.faixas[0].n + a.faixas[1].n) / Math.max(1, a.kpis.pessoas))} das pessoas com mais de 100 h.</p>{a.faixas.map((x) => (
        <div key={x.faixa} className="grid grid-cols-[120px_1fr_120px] items-center gap-3 text-sm"><span>{x.faixa}</span>
          <span className="h-3 overflow-hidden rounded bg-superficie-2"><span className="block h-full bg-laranja" style={{ width: `${x.pct * 100}%` }} /></span>
          <span className="text-right tabular-nums">{n0(x.n)} · {pc(x.pct)}</span></div>))}</div>
    ),
    unidades: () => <Tabela cab={['Unidade', 'Banco', 'Semana', 'Pessoas', 'h/pessoa', '>100 h']} linhas={a.unidades.map((u) => [u.nome, `${n0(u.horas)} h`, <Var key="v" v={u.var} />, n0(u.pessoas), n1(u.porPessoa), n0(u.acima100)])} />,
    setores: () => (
      <div className="grid gap-4 md:grid-cols-2">
        <Tabela cab={['Mais subiram', 'Semana', 'Banco']} linhas={a.setoresAlta.map((x) => [x.nome, <Var key="v" v={x.var} />, `${n0(x.horas)} h`])} />
        <Tabela cab={['Mais caíram', 'Semana', 'Banco']} linhas={a.setoresQueda.map((x) => [x.nome, <Var key="v" v={x.var} />, `${n0(x.horas)} h`])} />
      </div>
    ),
    capacidade: () => <p className="text-sm">Capacidade efetiva de <strong>{pc(a.capacidade.efetiva)}</strong>: limite {n0(a.capacidade.limite)} · ocupado {n0(a.capacidade.ocupado)} · {n0(a.capacidade.ferias)} de férias · {n0(a.capacidade.vagas)} vagas abertas.</p>,
    quadrantes: () => (
      <div className="grid gap-4">
        <p className="text-sm">{a.quadrantes[0].total} setores precisam de gente · {a.quadrantes[1].total} de folgas · {a.quadrantes[4].total} administrativos de rever processos.</p>
        <div className="grid gap-4 md:grid-cols-2">
          <Tabela cab={['Contratar', 'Vagas', 'h/pessoa', 'Banco']} linhas={a.quadrantes[0].setores.map((x) => [x.nome, `${x.vagas} (${pc(x.defasagem)})`, n1(x.hp), `${n0(x.horas)} h`])} />
          <Tabela cab={['Compensar folgas', 'h/pessoa', 'Banco', 'Dias de folga']} linhas={a.quadrantes[1].setores.map((x) => [x.nome, n1(x.hp), `${n0(x.horas)} h`, n0(x.horas / 8.8)])} />
        </div>
        {a.quadrantes[4].total > 0 && <Tabela cab={['Rever processos', 'h/pessoa', 'Banco']} linhas={a.quadrantes[4].setores.map((x) => [x.nome, n1(x.hp), `${n0(x.horas)} h`])} />}
      </div>
    ),
    causas: () => <Tabela cab={['Onde', 'Causa provável', 'Evidência']} linhas={a.causas.map((c) => [c.alvo, <strong key="c" className="text-laranja">{c.causa}</strong>, c.evidencia])} />,
    planos: () => <Tabela cab={['Ação', 'Para quem', 'Impacto esperado', 'Dono']} linhas={a.planos.map((x) => [<strong key="a">{x.acao}</strong>, x.alvo, x.impacto, x.dono])} />,
    abertas: () => ex.abertas.length === 0 ? <p className="text-sm text-suave">Nenhuma decisão em aberto.</p>
      : <Tabela cab={['Decisão', 'Setor', 'Gestor', 'Situação', 'Prazo']} linhas={ex.abertas.map((d) => [<span key="t">{d.titulo}{d.plano && <span className="block text-xs text-suave">Plano: {d.plano}</span>}</span>, d.setor, d.gestor, d.status, dataCurta(d.prazo)])} />,
    eficacia: () => (
      <div className="grid gap-3">
        <p className="text-sm">{a.decisoes.eficacia === null ? 'Nenhuma decisão medida ainda.' : `${pc(a.decisoes.eficacia)} das decisões medidas foram eficazes.`} {a.decisoes.aguardando} aguardando o gestor · {a.decisoes.execucao} em execução · {a.decisoes.justificar} pedem justificativa · {a.decisoes.concluidas} concluídas</p>
        <div className="grid gap-4 md:grid-cols-2">
          <Tabela cab={['Foram bem', 'Gestor', 'Resultado']} linhas={a.eficazes.map((d) => [`${d.titulo} · ${d.setor}`, d.gestor, <span key="r" className="font-bold text-bom">{pc(d.var)}</span>])} />
          <Tabela cab={['Sem eficácia', 'Resultado', 'Motivo']} linhas={a.naoEficazes.map((d) => [`${d.titulo} · ${d.setor}`, <span key="r" className="font-bold text-ruim">{pc(d.var)}</span>, d.motivo])} />
        </div>
      </div>
    ),
    gestores: () => <Tabela cab={['Gestor', 'Decisões', 'Medidas', 'Eficazes', 'Eficácia', 'Em aberto']} linhas={ex.gestores.map((g) => [g.gestor, n0(g.decisoes), n0(g.medidas), n0(g.eficazes),
      g.pct === null ? '—' : <strong key="p" className={g.pct >= 0.6 ? 'text-bom' : g.pct >= 0.3 ? 'text-alerta' : 'text-ruim'}>{pc(g.pct)}</strong>, n0(g.abertas)])} />,
    pessoal: () => (
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {[[`Turnover${ex.pessoal.comp ? ` · ${ex.pessoal.comp.slice(5, 7)}/${ex.pessoal.comp.slice(0, 4)}` : ''}`, pc(ex.pessoal.turnover), `${n0(ex.pessoal.adm)} admissões · ${n0(ex.pessoal.desl)} desligamentos · HC ${n0(ex.pessoal.hc)}`],
          [`Absenteísmo${ex.pessoal.absComp ? ` · ${ex.pessoal.absComp.slice(5, 7)}/${ex.pessoal.absComp.slice(0, 4)}` : ''}`, pc(ex.pessoal.absPct), `${n0(ex.pessoal.absH)} h · atestado ${n0(ex.pessoal.atestado)} h · faltas ${n0(ex.pessoal.falta)} h`],
          ['Horas extras pagas', brl(ex.pessoal.heFolhaV + ex.pessoal.heResV), `Folha ${brl(ex.pessoal.heFolhaV)} (${n0(ex.pessoal.heFolhaH)} h) · rescisão ${brl(ex.pessoal.heResV)} (${n0(ex.pessoal.heResH)} h)`],
          ['Férias no período', `${n0(ex.pessoal.ferias)} pessoas`, `${pc(a.kpis.pessoas ? ex.pessoal.ferias / a.kpis.pessoas : 0)} do quadro fora`]].map(([t, v, d]) => (
          <div key={t} className="rounded-xl border border-borda p-3"><p className="text-xs text-suave">{t}</p><p className="text-xl font-bold">{v}</p><p className="text-xs text-suave">{d}</p></div>))}
      </div>
    ),
    vagas: () => ex.vagas.length === 0 ? <p className="text-sm text-suave">Nenhuma vaga aberta no escopo.</p>
      : <Tabela cab={['Setor', 'Função', 'Vagas', 'Situação', 'Prazo']} linhas={ex.vagas.map((v) => [v.setor, v.funcao, n0(v.qtd), <span key="s">{v.status === 'em_andamento' ? 'Em andamento' : 'Aberta'}{v.prioridade && <strong className="ml-1 text-laranja">· prioridade</strong>}</span>, v.prazo ? dataCurta(v.prazo) : '—'])} />,
    top: () => <Tabela cab={['Pessoa', 'Setor', 'Banco', 'Semana', 'Dias de folga']} linhas={a.top.map((t) => [t.nome, t.setor, `${n0(t.horas)} h`, <Var key="v" v={t.var} />, n1(t.dias)])} />,
    cobertura: () => (
      <ul className="grid gap-1 text-sm">
        <li>Salário real: <strong>{pcCob(ex.cobertura.remuneracao)}</strong> dos colaboradores · escala real: <strong>{pcCob(ex.cobertura.escala)}</strong></li>
        <li>Regra da hora extra: {ex.cobertura.regra ? <strong className="text-bom">conferida</strong> : <strong className="text-alerta">a confirmar com o cliente</strong>}</li>
        <li>Última importação: {ex.cobertura.ultimaImportacao ? new Date(ex.cobertura.ultimaImportacao).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' }) : 'nenhuma'}</li>
      </ul>
    ),
  }
  const secoes = fm.secoes.filter((id) => conteudo[id])

  return (
    <div className="space-y-6">
      <div className="nao-imprimir flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-laranja">Ação · relatórios</p>
          <h1 className="mt-1 text-2xl font-bold sm:text-3xl tracking-tight">Relatório {fm.titulo.toLowerCase()} · {fm.para}</h1>
          <p className="mt-1 text-sm text-suave">{fm.desc} Cada download fica registrado na auditoria.</p>
        </div>
        {barra}
      </div>
      {permitidos.length > 1 && (
        <nav aria-label="Formato do relatório" className="nao-imprimir flex flex-wrap gap-2">
          {permitidos.map((id) => {
            const q = new URLSearchParams(Object.entries(sp).filter(([, v]) => typeof v === 'string') as [string, string][]); q.set('formato', id)
            return (
              <Link key={id} href={`/relatorios?${q.toString()}`} aria-current={id === formato ? 'page' : undefined}
                className={`rounded-xl border px-4 py-2 text-sm ${id === formato ? 'border-laranja bg-laranja/10 font-semibold' : 'border-borda hover:border-laranja'}`}>
                {FORMATOS[id].titulo} <span className="text-xs text-suave">· {FORMATOS[id].para}</span>
              </Link>
            )
          })}
        </nav>
      )}
      <RelatorioBotoes dados={a} extra={ex} formato={formato} />
      <article className={`${card} folha space-y-8 p-4 sm:p-8`}>
        <header className="border-b border-borda pb-4">
          <p className="text-sm font-bold text-laranja">Cargavia · Relatório {fm.titulo.toLowerCase()} ({fm.para})</p>
          <h2 className="mt-1 text-2xl font-bold">{a.escopo} · semana {a.semana}</h2>
          <p className={`text-sm font-semibold ${a.kpis.noRitmo ? 'text-bom' : 'text-ruim'}`}>{a.kpis.status}</p>
        </header>
        {secoes.map((id, i) => <Secao key={id} n={i + 1} titulo={SECOES[id]}>{conteudo[id]()}</Secao>)}
      </article>
    </div>
  )
}
