// Análise do resumo semanal: transforma os dados em conclusões para o PowerPoint e o PDF.
// Tudo é calculado a partir da base importada; nada é escrito à mão.
import type { Evolucao, Matriz, Ranking, Resumo, TopMov } from '@/lib/dados'
import type { DecisaoTela } from '@/lib/decisoes'
import { LIMITE_DEFASAGEM, ritmoMeta } from '@/lib/regras'

const JORNADA = 8.8
const n0 = (v: number) => Math.round(v).toLocaleString('pt-BR')
const pc = (v: number, c = 1) => `${(v * 100).toLocaleString('pt-BR', { maximumFractionDigits: c })}%`
const sinal = (v: number) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${n0(Math.abs(v))}`

export type Quadrante = { nome: string; setores: { nome: string; vagas: number; defasagem: number; hp: number; horas: number; ferias: number; pessoas: number }[]; total: number }
export type Analise = {
  semana: string; escopo: string; mes: string; geradoEm: string
  kpis: { horas: number; horasAnt: number; horasBase: number; alvo: number; meta: number; valor: number; pessoas: number; porPessoa: number; top100: number; reduzidoMes: number; status: string; noRitmo: boolean }
  resumo: string[]
  gargalos: { titulo: string; texto: string }[]
  faixas: { faixa: string; n: number; pct: number; horas: number }[]
  unidades: { nome: string; horas: number; var: number; pessoas: number; porPessoa: number; acima100: number }[]
  setoresAlta: { nome: string; var: number; horas: number }[]
  setoresQueda: { nome: string; var: number; horas: number }[]
  evolucao: { rotulo: string; horas: number }[]
  previsao: { rotulo: string; horas: number }[]
  capacidade: { limite: number; ocupado: number; ferias: number; vagas: number; efetiva: number }
  quadrantes: Quadrante[]
  causas: { alvo: string; causa: string; evidencia: string }[]
  planos: { acao: string; alvo: string; impacto: string; dono: string }[]
  eficazes: { titulo: string; setor: string; gestor: string; var: number; meta: number }[]
  naoEficazes: { titulo: string; setor: string; gestor: string; var: number; meta: number; motivo: string }[]
  decisoes: { aguardando: number; execucao: number; justificar: number; concluidas: number; eficacia: number | null }
  vencer30: { horas: number; valor: number }
  top: { nome: string; setor: string; horas: number; var: number; dias: number }[]
}

export function analisar(p: {
  semana: string; escopo: string; mes: string
  r: Resumo; evo: Evolucao[]; semanaId: number; unid: Ranking[]; setores: Ranking[]; mat: Matriz[]; top: TopMov[]
  decisoes: DecisaoTela[]; venc30: number; adm?: number[]
}): Analise {
  const { r } = p
  const ritmo = ritmoMeta(r)
  const valorHora = r.horas ? r.valor / r.horas : 0
  const varSem = r.horas - r.horas_ant
  const reduzidoMes = r.horas_base - r.horas

  // Proporção de pessoas por faixa de banco
  const faixasN = [['Acima de 180 h', r.risco_compulsorio], ['100 a 180 h', r.risco_critico], ['60 a 100 h', r.risco_alto], ['30 a 60 h', r.risco_medio],
    ['Até 30 h', r.colaboradores - r.risco_compulsorio - r.risco_critico - r.risco_alto - r.risco_medio]] as [string, number][]
  const faixas = faixasN.map(([faixa, n]) => ({ faixa, n, pct: r.colaboradores ? n / r.colaboradores : 0, horas: 0 }))

  const unidades = p.unid.map((u) => ({ nome: u.chave, horas: u.horas, var: u.horas - u.horas_ant, pessoas: u.colaboradores, porPessoa: u.colaboradores ? u.horas / u.colaboradores : 0, acima100: u.criticos }))
  const setoresV = p.setores.filter((s) => s.colaboradores >= 3).map((s) => ({ nome: s.chave, var: s.horas - s.horas_ant, horas: s.horas, hp: s.colaboradores ? s.horas / s.colaboradores : 0, n: s.colaboradores }))
  const setoresAlta = [...setoresV].sort((a, b) => b.var - a.var).filter((s) => s.var > 0).slice(0, 6)
  const setoresQueda = [...setoresV].sort((a, b) => a.var - b.var).filter((s) => s.var < 0).slice(0, 6)

  // Contratar × compensar
  const comGente = p.mat.filter((m) => m.colaboradores > 0)
  const media = comGente.reduce((a, m) => a + m.horas, 0) / Math.max(1, comGente.reduce((a, m) => a + m.colaboradores, 0))
  const adm = new Set(p.adm ?? [])
  const quad0 = (m: Matriz) => (m.horas_por_colab > media ? (m.defasagem_pct > LIMITE_DEFASAGEM ? 'Contratar' : 'Compensar folgas') : m.defasagem_pct > LIMITE_DEFASAGEM ? 'Repor vagas' : 'Sob controle')
  const quad = (m: Matriz) => (adm.has(m.setor_id) && quad0(m) === 'Compensar folgas' ? 'Rever processos' : quad0(m))
  // Ordem fixa: [0] Contratar, [1] Compensar, [2] Repor, [3] Sob controle, [4] Rever processos (administrativos)
  const quadrantes: Quadrante[] = ['Contratar', 'Compensar folgas', 'Repor vagas', 'Sob controle', 'Rever processos'].map((nome) => {
    const l = comGente.filter((m) => quad(m) === nome).sort((a, b) => b.horas - a.horas)
    return { nome, total: l.length, setores: l.slice(0, 6).map((m) => ({ nome: `${m.setor} · ${m.unidade}`, vagas: m.vagas, defasagem: m.defasagem_pct, hp: m.horas_por_colab, horas: m.horas, ferias: m.ferias, pessoas: m.colaboradores })) }
  })

  // Capacidade
  const vagas = Math.max(0, r.quadro_limite - r.quadro_ocupado)
  const capacidade = { limite: r.quadro_limite, ocupado: r.quadro_ocupado, ferias: r.ferias, vagas, efetiva: r.quadro_limite ? (r.quadro_ocupado - r.ferias) / r.quadro_limite : 0 }

  // Gargalos: onde a pressão está concentrada
  const uAlta = [...unidades].sort((a, b) => b.var - a.var)[0]
  const uPp = [...unidades].sort((a, b) => b.porPessoa - a.porPessoa)[0]
  const sPp = [...setoresV].sort((a, b) => b.hp - a.hp)[0]
  const qC = quadrantes[0]
  const gargalos = [
    uAlta && uAlta.var > 0 && { titulo: `Maior alta: ${uAlta.nome}`, texto: `${sinal(uAlta.var)} h na semana (${pc(uAlta.var / Math.max(1, uAlta.horas - uAlta.var))}) · ${uAlta.acima100} pessoas acima de 100 h` },
    uPp && { titulo: `Maior banco por pessoa: ${uPp.nome}`, texto: `${uPp.porPessoa.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} h por pessoa · ${uPp.acima100} pessoas acima de 100 h` },
    sPp && { titulo: `Setor mais pressionado: ${sPp.nome}`, texto: `${sPp.hp.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} h por pessoa (média ${media.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} h) · ${sPp.n} pessoas` },
    qC.total > 0 && { titulo: `${qC.total} setores com falta de gente e banco alto`, texto: `${qC.setores.reduce((a, s) => a + s.vagas, 0)} vagas abertas nos ${Math.min(6, qC.total)} maiores: o banco nasce da falta de pessoal` },
    { titulo: `Top 100 concentra ${pc(r.horas ? r.top100_horas / r.horas : 0, 0)} do banco`, texto: `${n0(r.top100_horas)} h em 100 pessoas (${pc(100 / Math.max(1, r.colaboradores))} do quadro)` },
  ].filter(Boolean) as { titulo: string; texto: string }[]

  // Possíveis causas (regras simples, explicadas pela evidência)
  const causas: Analise['causas'] = []
  for (const s of quadrantes[0].setores.slice(0, 3)) causas.push({ alvo: s.nome, causa: 'Falta de pessoal', evidencia: `${s.vagas} vaga(s) aberta(s) (${pc(s.defasagem)} do quadro) e ${s.hp.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} h por pessoa: quem fica cobre quem falta` })
  for (const s of quadrantes[4].setores.slice(0, 2)) causas.push({ alvo: s.nome, causa: 'Processo sobrecarregado / tarefas concentradas', evidencia: `Setor administrativo com quadro completo e ${s.hp.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} h por pessoa: o volume ou a distribuição do trabalho gera o excesso` })
  for (const s of quadrantes[1].setores.slice(0, 3)) causas.push({ alvo: s.nome, causa: 'Folgas não programadas / horas extras recorrentes', evidencia: `Quadro completo, mas ${s.hp.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} h por pessoa (média ${media.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} h): o banco cresce mesmo sem desfalque` })
  const comFerias = [...comGente].sort((a, b) => b.ferias - a.ferias)[0]
  if (comFerias?.ferias > 0) causas.push({ alvo: `${comFerias.setor} · ${comFerias.unidade}`, causa: 'Cobertura de férias', evidencia: `${comFerias.ferias} pessoa(s) de férias na semana: a cobertura gera horas extras` })
  if (varSem > 0 && setoresAlta[0]) causas.push({ alvo: setoresAlta[0].nome, causa: 'Pico da semana', evidencia: `Puxou ${sinal(setoresAlta[0].var)} h da alta de ${sinal(varSem)} h: verificar demanda ou evento pontual` })

  // Planos de ação sugeridos
  const dias180 = Math.round(r.risco_compulsorio * 3)
  const planos: Analise['planos'] = [
    r.risco_compulsorio > 0 && { acao: 'Folgas imediatas para quem passa de 180 h', alvo: `${r.risco_compulsorio} pessoas`, impacto: `≈ ${n0(dias180)} dias de folga (3 por pessoa) · reduz o risco trabalhista`, dono: 'Gestores · RH aprova' },
    quadrantes[0].total > 0 && { acao: 'Repor vagas antes de cobrar compensação', alvo: `${quadrantes[0].total} setores no quadrante "Contratar"`, impacto: `${quadrantes[0].setores.reduce((a, s) => a + s.vagas, 0)} vagas nos maiores · o banco para de crescer na origem`, dono: 'RH · recrutamento' },
    quadrantes[1].total > 0 && { acao: 'Programar folgas em escala (sem contratar)', alvo: `${quadrantes[1].total} setores no quadrante "Compensar"`, impacto: `${n0(quadrantes[1].setores.reduce((a, s) => a + Math.max(0, s.horas - media * s.pessoas), 0) / JORNADA)} dias de folga para voltar à média`, dono: 'Gestores' },
    quadrantes[4].total > 0 && { acao: 'Rever processos e redistribuir tarefas', alvo: `${quadrantes[4].total} setores administrativos`, impacto: 'menos retrabalho e picos de fechamento · tempo devolvido às equipes, além de compensar o que já acumulou', dono: 'Gestores · Presidência' },
    p.venc30 > 0 && { acao: 'Compensar as horas que vencem em 30 dias', alvo: `${n0(p.venc30)} h`, impacto: `evita ≈ ${(p.venc30 * valorHora).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 })} em pagamento`, dono: 'Gestores · RH' },
    !ritmo.noRitmo && !ritmo.mesFechado && { acao: 'Suspender horas extras não essenciais', alvo: 'Unidades acima do ritmo', impacto: `meta pede −${n0(ritmo.necessario)} h por semana`, dono: 'Diretoria' },
    { acao: 'Acompanhar as decisões abertas e cobrar justificativas', alvo: 'Plano de ação', impacto: 'medição no prazo pela base semanal', dono: 'Diretoria' },
  ].filter(Boolean) as Analise['planos']

  // Eficácia das decisões medidas
  const med = p.decisoes.filter((d) => d.medicao)
  const eficazes = med.filter((d) => d.medicao!.resultado === 'eficaz').sort((a, b) => a.medicao!.variacao - b.medicao!.variacao).slice(0, 6)
    .map((d) => ({ titulo: d.titulo, setor: d.setor, gestor: d.gestor, var: d.medicao!.variacao, meta: d.meta_reducao }))
  const naoEficazes = med.filter((d) => d.medicao!.resultado === 'nao_eficaz').sort((a, b) => b.medicao!.variacao - a.medicao!.variacao).slice(0, 6)
    .map((d) => ({ titulo: d.titulo, setor: d.setor, gestor: d.gestor, var: d.medicao!.variacao, meta: d.meta_reducao,
      motivo: d.justificativa?.motivos?.join(', ') ?? (d.medicao!.externo_aceito ? 'Causa externa aceita' : d.status === 'escalada' ? 'Sem justificativa · escalada' : d.status === 'justificar' ? 'Aguardando justificativa' : '—') }))
  const st = p.decisoes.map((d) => d.status)

  // Previsão simples (tendência das últimas 8 semanas)
  const hist = p.evo.filter((e) => e.semana_id <= p.semanaId)
  const base = hist.slice(-8), n = base.length, xm = (n - 1) / 2, ym = base.reduce((a, e) => a + e.horas, 0) / Math.max(1, n)
  const b = base.reduce((a, e, i) => a + (i - xm) * (e.horas - ym), 0) / Math.max(1e-9, base.reduce((a, _, i) => a + (i - xm) ** 2, 0))
  const previsao = Array.from({ length: 5 }, (_, k) => ({ rotulo: `+${k + 1}`, horas: ym + b * (n + k - xm) }))

  const status = ritmo.mesFechado ? (ritmo.falta <= 0 ? 'Meta do mês batida' : `Mês fechou ${n0(ritmo.falta)} h acima do alvo`)
    : ritmo.noRitmo ? 'No ritmo para bater a meta' : `Precisa reduzir ${n0(ritmo.necessario)} h por semana`
  const resumo = [
    `Banco em ${n0(r.horas)} h (${sinal(varSem)} h na semana, ${pc(r.horas_ant ? varSem / r.horas_ant : 0)}).`,
    `${p.mes[0].toUpperCase() + p.mes.slice(1)}: ${reduzidoMes >= 0 ? `reduziu ${n0(reduzidoMes)} h` : `subiu ${n0(-reduzidoMes)} h`} sobre o início do mês; meta é −${pc(r.meta_reducao)} (alvo ${n0(ritmo.alvo)} h). ${status}.`,
    `${r.risco_compulsorio} pessoas acima de 180 h e ${r.risco_critico} entre 100 e 180 h (${pc((r.risco_compulsorio + r.risco_critico) / Math.max(1, r.colaboradores))} do quadro).`,
    gargalos[0] ? `Maior gargalo: ${gargalos[0].titulo.replace(/^Maior alta: /, '')} (${gargalos[0].texto}).` : '',
    `Capacidade efetiva de ${pc(capacidade.efetiva)}: ${n0(r.ferias)} de férias e ${n0(vagas)} vagas abertas.`,
    `Contratar × compensar: ${quadrantes[0].total} setores precisam de gente, ${quadrantes[1].total} de folgas e ${quadrantes[4].total} administrativos de revisão de processos.`,
    med.length ? `Plano de ação: ${med.filter((d) => d.medicao!.resultado === 'eficaz').length} de ${med.length} decisões medidas foram eficazes.` : '',
    p.venc30 > 0 ? `${n0(p.venc30)} h vencem em 30 dias (≈ ${(p.venc30 * valorHora).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 })} se pagas).` : '',
  ].filter(Boolean)

  return {
    semana: p.semana, escopo: p.escopo, mes: p.mes, geradoEm: new Date().toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' }),
    kpis: { horas: r.horas, horasAnt: r.horas_ant, horasBase: r.horas_base, alvo: ritmo.alvo, meta: r.meta_reducao, valor: r.valor, pessoas: r.colaboradores,
      porPessoa: r.colaboradores ? r.horas / r.colaboradores : 0, top100: r.top100_horas, reduzidoMes, status, noRitmo: ritmo.noRitmo },
    resumo, gargalos, faixas, unidades, setoresAlta, setoresQueda,
    evolucao: hist.slice(-12).map((e) => ({ rotulo: e.rotulo, horas: e.horas })), previsao, capacidade, quadrantes, causas, planos, eficazes, naoEficazes,
    decisoes: { aguardando: st.filter((s) => ['aguardando', 'proposta', 'recusada'].includes(s)).length, execucao: st.filter((s) => s === 'execucao').length,
      justificar: st.filter((s) => ['justificar', 'avaliar', 'escalada'].includes(s)).length, concluidas: st.filter((s) => s === 'concluida').length,
      eficacia: med.length ? med.filter((d) => d.medicao!.resultado === 'eficaz').length / med.length : null },
    vencer30: { horas: p.venc30, valor: p.venc30 * valorHora },
    top: p.top.filter((m) => m.pos !== null).slice(0, 10).map((m) => ({ nome: m.nome, setor: `${m.setor} · ${m.unidade}`, horas: m.horas, var: m.horas - m.horas_ant, dias: m.horas / JORNADA })),
  }
}

// ---------- Formatos de relatório por perfil ----------
export const SECOES: Record<string, string> = {
  resumo: 'Resumo da semana', evolucao: 'Evolução e previsão', custo: 'Custo real do banco', vencimentos: 'Horas a vencer',
  gargalos: 'Onde está o maior gargalo', faixas: 'Proporção de pessoas por faixa de banco', unidades: 'Banco por unidade',
  setores: 'Setores que mais subiram e mais caíram', capacidade: 'Capacidade efetiva', quadrantes: 'Contratar × compensar × rever processos',
  causas: 'Possíveis causas', planos: 'Planos de ação sugeridos', abertas: 'Decisões em aberto', eficacia: 'Eficácia das ações',
  gestores: 'Eficácia por gestor', pessoal: 'Indicadores de pessoal', vagas: 'Vagas abertas por função', top: 'Maiores bancos',
  cobertura: 'Qualidade dos dados', proximos: 'Próximos passos',
}
export const FORMATOS = {
  presidencia: { titulo: 'Executivo', para: 'Presidência', desc: 'Visão do todo para decidir: meta, custo real, riscos, pessoal e eficácia.',
    secoes: ['resumo', 'evolucao', 'custo', 'vencimentos', 'gargalos', 'quadrantes', 'pessoal', 'planos', 'eficacia', 'gestores', 'proximos'] },
  diretoria: { titulo: 'Gestão', para: 'Diretoria', desc: 'Comparativo de unidades e setores, causas, planos e cobrança dos gestores.',
    secoes: ['resumo', 'evolucao', 'unidades', 'setores', 'quadrantes', 'causas', 'planos', 'abertas', 'eficacia', 'gestores', 'proximos'] },
  consultor: { titulo: 'Unidade', para: 'Consultor', desc: 'Operação da unidade: onde está o banco, o que vence e o que está em andamento.',
    secoes: ['resumo', 'faixas', 'setores', 'capacidade', 'vencimentos', 'abertas', 'top'] },
  gestor: { titulo: 'Minha equipe', para: 'Gestor', desc: 'Saldo da equipe, quem precisa folgar primeiro e as decisões do setor.',
    secoes: ['resumo', 'faixas', 'vencimentos', 'top', 'abertas'] },
  rh: { titulo: 'Pessoal', para: 'RH', desc: 'Turnover, absenteísmo, horas extras pagas, férias, vagas e qualidade dos dados.',
    secoes: ['pessoal', 'capacidade', 'vagas', 'vencimentos', 'faixas', 'top', 'cobertura'] },
} as const
export type Formato = keyof typeof FORMATOS
export const FORMATO_PADRAO: Record<string, Formato> = { mestre: 'presidencia', diretor: 'diretoria', consultor: 'consultor', gestor: 'gestor', rh: 'rh' }
export const FORMATOS_PERMITIDOS: Record<string, Formato[]> = {
  mestre: ['presidencia', 'diretoria', 'consultor', 'gestor', 'rh'], diretor: ['diretoria', 'consultor', 'gestor'],
  consultor: ['consultor', 'gestor'], gestor: ['gestor'], rh: ['rh', 'consultor'],
}

// Dados complementares de cada formato (montados na página)
export type Extra = {
  custo: { completo: number; so: number; convencoes: { nome: string; completo: number; pessoas: number }[] }
  vencimentos: { a30: number; a60: number; a90: number; a180: number; valorHora: number; pessoas30: number }
  pessoal: { comp: string | null; heFolhaH: number; heFolhaV: number; heResH: number; heResV: number; turnover: number; adm: number; desl: number; hc: number
    absPct: number; absH: number; atestado: number; falta: number; absComp: string | null; ferias: number }
  vagas: { setor: string; funcao: string; qtd: number; status: string; prioridade: boolean; prazo: string | null }[]
  gestores: { gestor: string; decisoes: number; medidas: number; eficazes: number; abertas: number; pct: number | null }[]
  abertas: { titulo: string; setor: string; gestor: string; status: string; prazo: string; plano: string | null }[]
  cobertura: { colaboradores: number; remuneracao: number; escala: number; regra: boolean; ultimaImportacao: string | null }
}

export function progressoTxt(p: { acoes: { status: string }[] } | null | undefined) {
  if (!p) return 'aguardando o plano do gestor'
  const t = p.acoes.length, f = p.acoes.filter((x) => x.status === 'feito').length
  return `${f} de ${t} ações feitas`
}
