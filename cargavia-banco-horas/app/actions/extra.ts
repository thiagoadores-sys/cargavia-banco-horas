'use server'
import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'

export type Retorno = { erro?: string; ok?: string } | null
const s = (f: FormData, k: string) => String(f.get(k) ?? '').trim()
const limpa = (m: string) => m.replace(/^.*?: /, '')

// Registro de auditoria (exportações e ações sensíveis)
export async function auditar(acao: string, detalhe: string, pessoal = false) {
  const sb = await createClient()
  await sb.rpc('f_auditar', { p_acao: acao, p_detalhe: detalhe, p_pessoal: pessoal })
}

// Top 100 / Contratar × compensar: uma decisão por setor com as pessoas escolhidas
export async function enviarDecisoes(grupos: { setor: number; colabs: number[] }[], d: { tipo: string; titulo: string; descricao: string; meta: number; prazo: string }): Promise<Retorno> {
  const sb = await createClient()
  let n = 0
  for (const g of grupos) {
    const { error } = await sb.rpc('f_decisao_criar', {
      p_setor: g.setor, p_tipo: d.tipo, p_titulo: d.titulo, p_descricao: d.descricao, p_colabs: g.colabs, p_meta: d.meta / 100, p_prazo: d.prazo,
    })
    if (error) return { erro: limpa(error.message) + (n ? ` (${n} decisão(ões) já enviadas)` : '') }
    n++
  }
  await auditar('Decisão enviada', `${n} setor(es) · ${grupos.reduce((a, g) => a + g.colabs.length, 0)} pessoa(s) · ${d.titulo}`, true)
  revalidatePath('/decisoes')
  return { ok: `${n} decisão(ões) enviada(s) — uma por setor. Os gestores já receberam a notificação.` }
}

// Cenário aceito no painel ("compensar até X h" e/ou "Top 100"): uma decisão de folgas por setor,
// com todas as pessoas do cenário; cada gestor é notificado e vê a lista na tela de decisões
export async function aceitarCenarios(grupos: { setor: number; colabs: number[]; meta: number }[], d: { titulo: string; descricao: string; prazo: string }): Promise<Retorno> {
  if (!grupos.length) return { erro: 'Nenhuma pessoa no cenário escolhido.' }
  const sb = await createClient()
  let n = 0
  for (const g of grupos) {
    const { error } = await sb.rpc('f_decisao_criar', {
      p_setor: g.setor, p_tipo: 'folgas', p_titulo: d.titulo, p_descricao: d.descricao, p_colabs: g.colabs, p_meta: Math.min(1, Math.max(0.01, g.meta)), p_prazo: d.prazo,
    })
    if (error) return { erro: limpa(error.message) + (n ? ` (${n} setor(es) já notificados)` : '') }
    n++
  }
  const pessoas = grupos.reduce((a, g) => a + g.colabs.length, 0)
  await auditar('Cenário de compensação aceito', `${n} setor(es) · ${pessoas} pessoa(s) · ${d.titulo}`, true)
  revalidatePath('/decisoes'); revalidatePath('/gestor/decisoes')
  return { ok: `Cenário aceito: ${n} decisão(ões) de folga criada(s), uma por setor, com ${pessoas.toLocaleString('pt-BR')} pessoa(s). Os gestores já foram notificados.` }
}

// Consultor/diretoria cobra o gestor do setor (notificação); limite de 1 cobrança a cada 12 h por setor
export async function cobrarGestor(_: Retorno, f: FormData): Promise<Retorno> {
  const sb = await createClient()
  const { data, error } = await sb.rpc('f_cobrar_gestor', { p_setor: Number(s(f, 'setor')), p_texto: s(f, 'texto') })
  if (error) return { erro: limpa(error.message) }
  return { ok: `Cobrança enviada a ${data} gestor(es) do setor.` }
}

export async function salvarMeta(f: FormData) {
  const sb = await createClient()
  const { error } = await sb.rpc('f_meta_salvar', {
    p_competencia: s(f, 'competencia'), p_unidade: Number(s(f, 'unidade')),
    p_meta_reducao: Number(s(f, 'reducao').replace(',', '.')) / 100, p_meta_ibh: Number(s(f, 'ibh').replace(',', '.')) / 100,
  })
  revalidatePath('/metas')
  redirect(`/metas?mes=${s(f, 'competencia')}&${error ? `erro=${encodeURIComponent(limpa(error.message))}` : 'ok=1'}`)
}

export type ResultadoBanco = Retorno & { detalhe?: {
  importadas: number; ignoradas: number; nova: boolean; novos: number; cadastro_alterado: number; salarios: number; escalas: number
  sem_cadastro: string[]; n_sem_cadastro: number; avisos: { matricula: string; texto: string }[]; n_avisos: number
} }
// Banco de horas do período de apuração escolhido pelo cliente; o mesmo arquivo atualiza o cadastro
export async function importarBanco(inicio: string, fim: string, arquivo: string, linhas: Record<string, string | number>[]): Promise<ResultadoBanco> {
  const sb = await createClient()
  const { data, error } = await sb.rpc('f_importar_banco', { p_inicio: inicio, p_fim: fim, p_arquivo: arquivo, p_linhas: linhas })
  if (error) return { erro: limpa(error.message) }
  revalidatePath('/', 'layout')
  const d = data as NonNullable<ResultadoBanco['detalhe']>
  return { ok: `${d.importadas.toLocaleString('pt-BR')} saldos publicados${d.nova ? ' num período novo' : ', substituindo o período anterior'}. O painel já mostra os números novos.`, detalhe: d }
}

// Contratar × compensar: prioriza vagas (por função) e avisa o RH
export async function priorizarVagas(setor: number, itens: { funcao: string; quantidade: number }[], prazo: string, mensagem: string): Promise<Retorno> {
  const sb = await createClient()
  const { data, error } = await sb.rpc('f_vagas_priorizar', { p_setor: setor, p_itens: itens, p_prazo: prazo, p_mensagem: mensagem })
  if (error) return { erro: limpa(error.message) }
  revalidatePath('/rh/vagas')
  const total = itens.reduce((a, i) => a + i.quantidade, 0)
  return { ok: `${total} vaga(s) em ${data} função(ões) enviadas ao RH como prioridade. O RH recebeu a notificação.` }
}

// RH: atualiza o andamento de uma vaga priorizada
export async function atualizarVaga(f: FormData) {
  const sb = await createClient()
  const { error } = await sb.rpc('f_vaga_status', { p_id: s(f, 'id'), p_status: s(f, 'status'), p_obs: s(f, 'obs') || null })
  revalidatePath('/rh/vagas')
  redirect(`/rh/vagas${error ? `?erro=${encodeURIComponent(limpa(error.message))}` : ''}`)
}

// Dados reais: importação com conferência. gravar=false só valida e devolve o relatório.
export type Relatorio = {
  total: number; ok: number; novos?: number; atualizados?: number; colaboradores?: number; gravado: boolean
  erros: { linha: number | null; matricula: string; texto: string }[]; avisos: { linha: number | null; matricula: string; texto: string }[]
  n_erros: number; n_avisos: number
}
export async function importarDados(tipo: 'cadastro' | 'extrato', linhas: Record<string, string>[], gravar: boolean, arquivo: string): Promise<{ erro?: string; relatorio?: Relatorio }> {
  const sb = await createClient()
  const { data, error } = await sb.rpc(tipo === 'cadastro' ? 'f_importar_cadastro' : 'f_importar_extrato', { p_linhas: linhas, p_gravar: gravar, p_arquivo: arquivo })
  if (error) return { erro: limpa(error.message) }
  if (gravar) revalidatePath('/', 'layout')
  return { relatorio: data as Relatorio }
}

// Regras trabalhistas: convenção e feriados
export async function salvarConvencao(_: Retorno, f: FormData): Promise<Retorno> {
  const sb = await createClient()
  const pct = (k: string) => Number(s(f, k).replace(',', '.')) / 100
  const { error } = await sb.rpc('f_convencao_salvar', { p: {
    id: s(f, 'id'), nome: s(f, 'nome'), sindicato: s(f, 'sindicato'),
    adicional_util: pct('adicional_util'), adicional_domingo: pct('adicional_domingo'), adicional_feriado: pct('adicional_feriado'),
    prazo_individual_meses: Number(s(f, 'prazo_individual_meses')), prazo_coletivo_meses: Number(s(f, 'prazo_coletivo_meses')),
    divisor_padrao: Number(s(f, 'divisor_padrao')), regra_descricao: s(f, 'regra_descricao'), regra_confirmada: f.get('regra_confirmada') === 'on',
    vencimento: s(f, 'vencimento') || 'mes_fechado', modo_he: s(f, 'modo_he') || 'percentual',
    valor_he_util: s(f, 'valor_he_util'), valor_he_domingo: s(f, 'valor_he_domingo'), valor_he_feriado: s(f, 'valor_he_feriado'),
    reflexo_dsr: pct('reflexo_dsr'), reflexo_ferias_13: pct('reflexo_ferias_13'), encargo_fgts: pct('encargo_fgts'),
  } })
  if (error) return { erro: limpa(error.message) }
  revalidatePath('/', 'layout')
  return { ok: 'Convenção salva. O passivo foi recalculado com as novas regras.' }
}
export async function salvarFeriado(f: FormData) {
  const sb = await createClient()
  const { error } = await sb.rpc('f_feriado_salvar', { p_data: s(f, 'data'), p_unidade: s(f, 'unidade') ? Number(s(f, 'unidade')) : null, p_nome: s(f, 'nome') })
  revalidatePath('/regras')
  redirect(`/regras${error ? `?erro=${encodeURIComponent(limpa(error.message))}` : ''}`)
}
export async function excluirFeriado(f: FormData) {
  const sb = await createClient()
  await sb.rpc('f_feriado_excluir', { p_id: Number(s(f, 'id')) })
  revalidatePath('/regras')
  redirect('/regras')
}

// Parametrização: onde cada convenção vale (unidade e/ou função)
export async function salvarVinculo(f: FormData) {
  const sb = await createClient()
  const { error } = await sb.rpc('f_vinculo_salvar', { p_convencao: Number(s(f, 'convencao')), p_unidade: s(f, 'unidade') ? Number(s(f, 'unidade')) : null, p_funcao: s(f, 'funcao') || null })
  revalidatePath('/', 'layout')
  redirect(`/regras${error ? `?erro=${encodeURIComponent(limpa(error.message))}` : '?ok=vinculo'}`)
}
export async function excluirVinculo(f: FormData) {
  const sb = await createClient()
  await sb.rpc('f_vinculo_excluir', { p_id: Number(s(f, 'id')) })
  revalidatePath('/', 'layout')
  redirect('/regras')
}

// Parametrização: natureza do setor (administrativo entra em "Rever processos" quando o quadro está completo)
export async function salvarNatureza(f: FormData) {
  const sb = await createClient()
  const { error } = await sb.rpc('f_setor_natureza', { p_nome: s(f, 'nome'), p_natureza: s(f, 'natureza') })
  revalidatePath('/', 'layout')
  redirect(`/regras${error ? `?erro=${encodeURIComponent(limpa(error.message))}` : '?ok=natureza'}#natureza`)
}

// Bases de pessoal: quadro, turnover, horas extras (folha e rescisão) e absenteísmo
export type ResultadoPessoal = Retorno & { detalhe?: {
  total: number; ok: number; gravado: boolean; competencia: string; resumo: Record<string, number>
  erros: { linha: number; texto: string }[]; avisos: { linha: number; texto: string }[]; n_erros: number; n_avisos: number
} }
export async function importarPessoal(base: string, inicio: string, fim: string, arquivo: string, linhas: Record<string, string>[], gravar: boolean): Promise<ResultadoPessoal> {
  const sb = await createClient()
  const { data, error } = base === 'ferias'
    ? await sb.rpc('f_importar_ferias', { p_inicio: inicio, p_fim: fim, p_arquivo: arquivo, p_linhas: linhas, p_gravar: gravar })
    : await sb.rpc('f_importar_pessoal', { p_base: base, p_inicio: inicio, p_fim: fim, p_arquivo: arquivo, p_linhas: linhas, p_gravar: gravar })
  if (error) return { erro: limpa(error.message) }
  const d = data as NonNullable<ResultadoPessoal['detalhe']>
  if (gravar) revalidatePath('/', 'layout')
  return { ok: gravar ? (base === 'ferias' ? `${d.ok.toLocaleString('pt-BR')} períodos publicados. Férias, situação no cadastro e horas previstas já foram atualizadas.` : `${d.ok.toLocaleString('pt-BR')} linhas publicadas na competência ${d.competencia.slice(5, 7)}/${d.competencia.slice(0, 4)}. Os indicadores já usam os dados novos.`) : undefined, detalhe: d }
}
