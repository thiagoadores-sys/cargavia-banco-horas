import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'

// ---------- Tipos dos retornos das funções do banco ----------
export type Semana = { id: number; rotulo: string; competencia: string; inicio: string; fim: string }
export type SetorOpcao = { id: number; nome: string; unidade_id: number; diretoria_id: number }
export type Opcao = { id: number; nome: string }

export type Resumo = {
  competencia: string
  competencia_ant: string
  semana_base: number
  semanas_restantes: number
  semanas_decorridas: number
  horas: number
  valor: number
  colaboradores: number
  horas_ant: number
  valor_ant: number
  horas_base: number
  valor_base: number
  meta_reducao: number
  top100_horas: number
  risco_compulsorio: number
  risco_critico: number
  risco_alto: number
  risco_medio: number
  he_folha_horas: number
  he_folha_valor: number
  he_rescisao_horas: number
  he_rescisao_valor: number
  tn_hc: number
  tn_adm: number
  tn_desl: number
  tn_aum: number
  tn_red: number
  quadro_limite: number
  quadro_ocupado: number
  ferias: number
  horas_possiveis: number
  meta_ibh: number
}

export type Evolucao = { semana_id: number; rotulo: string; competencia: string; horas: number; valor: number; colaboradores: number }
export type Ranking = { chave: string; horas: number; valor: number; colaboradores: number; criticos: number; horas_ant: number; valor_ant: number }
export type TopMov = {
  colaborador_id: number; matricula: string; nome: string; funcao: string; setor: string; unidade: string; diretoria: string
  horas: number; valor: number; horas_ant: number; valor_ant: number; pos: number | null; pos_ant: number | null
}
export type Variacao = { tipo: 'reducao' | 'aumento'; colaborador_id: number; nome: string; unidade: string; setor: string; horas: number; horas_ant: number; diff_horas: number; diff_valor: number }
export type Matriz = {
  setor_id: number; setor: string; unidade: string; diretoria: string; limite: number; ocupado: number; vagas: number
  defasagem_pct: number; colaboradores: number; horas: number; horas_por_colab: number; ferias: number
}
export type IbhMensal = { competencia: string; horas_banco: number; horas_possiveis: number; ibh: number; meta_ibh: number }
export type IbhRanking = { chave: string; horas_possiveis: number; horas_banco: number; ibh: number; meta: number; desvio: number }

// PostgREST devolve numeric como número; garante o tipo mesmo se vier string
function num<T extends Record<string, unknown>>(rows: T[] | null): T[] {
  return (rows ?? []).map((r) => {
    const o: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(r)) o[k] = typeof v === 'string' && /^-?\d+(\.\d+)?$/.test(v) && k !== 'matricula' ? Number(v) : v
    return o as T
  })
}

// ---------- Filtros vindos da URL ----------
export type Filtros = { semana: number; unidade: number | null; diretoria: number | null; setor: number | null }
type SP = Record<string, string | string[] | undefined>

const int = (v: string | string[] | undefined) => {
  const n = Number(Array.isArray(v) ? v[0] : v)
  return Number.isInteger(n) && n > 0 ? n : null
}
export const texto = (v: string | string[] | undefined, permitidos: string[], padrao: string) => {
  const s = Array.isArray(v) ? v[0] : v
  return s && permitidos.includes(s) ? s : padrao
}

// Carrega usuário, opções de filtro (já limitadas pelo escopo) e filtros da URL
export async function contexto(sp: SP) {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) redirect('/login')

  const [perfil, semanas, setores, unidades, diretorias] = await Promise.all([
    supabase.from('perfis').select('nome, email, papel, is_admin').eq('id', user.id).single(),
    supabase.from('semanas').select('id, rotulo, competencia, inicio, fim').order('id'),
    supabase.from('setores').select('id, nome, unidade_id, diretoria_id').order('nome'),
    supabase.from('unidades').select('id, nome').order('id'),
    supabase.from('diretorias').select('id, nome').order('nome'),
  ])

  const listaSemanas = (semanas.data ?? []) as Semana[]
  const listaSetores = (setores.data ?? []) as SetorOpcao[]
  const unidVisiveis = new Set(listaSetores.map((s) => s.unidade_id))
  const dirVisiveis = new Set(listaSetores.map((s) => s.diretoria_id))
  const ultima = listaSemanas.at(-1)?.id ?? 1

  const pedida = int(sp.semana)
  const filtros: Filtros = {
    semana: pedida && pedida <= ultima ? pedida : ultima,
    unidade: int(sp.unidade),
    diretoria: int(sp.diretoria),
    setor: int(sp.setor),
  }

  return {
    supabase,
    perfil: perfil.data as { nome: string; email: string; papel: string; is_admin: boolean } | null,
    semanas: listaSemanas,
    setores: listaSetores,
    unidades: ((unidades.data ?? []) as Opcao[]).filter((u) => unidVisiveis.has(u.id)),
    diretorias: ((diretorias.data ?? []) as Opcao[]).filter((d) => dirVisiveis.has(d.id)),
    filtros,
    semAcesso: listaSetores.length === 0,
  }
}

const p = (f: Filtros) => ({ p_unidade: f.unidade, p_diretoria: f.diretoria, p_setor: f.setor })

type SB = Awaited<ReturnType<typeof createClient>>

export async function resumo(sb: SB, f: Filtros) {
  const { data } = await sb.rpc('f_resumo', { p_semana: f.semana, ...p(f) })
  if (!data) return null
  const o: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(data as Record<string, unknown>)) o[k] = typeof v === 'string' && !k.startsWith('competencia') ? Number(v) : v
  return o as Resumo
}
export async function evolucao(sb: SB, f: Filtros) {
  return num<Evolucao>((await sb.rpc('f_evolucao', p(f))).data)
}
export async function ranking(sb: SB, f: Filtros, dim: string) {
  return num<Ranking>((await sb.rpc('f_ranking', { p_semana: f.semana, p_dim: dim, ...p(f) })).data)
}
export async function topMov(sb: SB, f: Filtros, ordem: string) {
  return num<TopMov>((await sb.rpc('f_top_mov', { p_semana: f.semana, p_ordem: ordem, ...p(f) })).data)
}
export async function variacoes(sb: SB, f: Filtros, limite = 10) {
  return num<Variacao>((await sb.rpc('f_variacoes', { p_semana: f.semana, p_limite: limite, ...p(f) })).data)
}
export async function matriz(sb: SB, f: Filtros) {
  return num<Matriz>((await sb.rpc('f_matriz', { p_semana: f.semana, ...p(f) })).data)
}
export async function ibhMensal(sb: SB, f: Filtros) {
  return num<IbhMensal>((await sb.rpc('f_ibh_mensal', p(f))).data)
}
export async function ibhRanking(sb: SB, f: Filtros, competencia: string, dim: string) {
  return num<IbhRanking>((await sb.rpc('f_ibh_ranking', { p_competencia: competencia, p_dim: dim, ...p(f) })).data)
}
