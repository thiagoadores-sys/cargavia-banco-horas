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

export async function salvarMeta(f: FormData) {
  const sb = await createClient()
  const { error } = await sb.rpc('f_meta_salvar', {
    p_competencia: s(f, 'competencia'), p_unidade: Number(s(f, 'unidade')),
    p_meta_reducao: Number(s(f, 'reducao').replace(',', '.')) / 100, p_meta_ibh: Number(s(f, 'ibh').replace(',', '.')) / 100,
  })
  revalidatePath('/metas')
  redirect(`/metas?mes=${s(f, 'competencia')}&${error ? `erro=${encodeURIComponent(limpa(error.message))}` : 'ok=1'}`)
}

export async function salvarRegra(f: FormData) {
  const sb = await createClient()
  const n = (k: string) => Number(s(f, k).replace(',', '.')) / 100
  const { error } = await sb.rpc('f_regra_custo_salvar', {
    p_vigencia: s(f, 'vigencia'), p_adicional: n('adicional'), p_dsr: n('dsr'), p_ferias_13: n('ferias'), p_fgts: n('fgts'), p_obs: s(f, 'obs'),
  })
  revalidatePath('/custos')
  redirect(`/custos?${error ? `erro=${encodeURIComponent(limpa(error.message))}` : 'ok=1'}`)
}

export async function importarBanco(inicio: string, fim: string, arquivo: string, linhas: { matricula: string; horas: number }[]): Promise<Retorno & { detalhe?: { importadas: number; ignoradas: number; sem_cadastro: string[] } }> {
  const sb = await createClient()
  const { data, error } = await sb.rpc('f_importar_banco', { p_inicio: inicio, p_fim: fim, p_arquivo: arquivo, p_linhas: linhas })
  if (error) return { erro: limpa(error.message) }
  revalidatePath('/', 'layout')
  const d = data as { importadas: number; ignoradas: number; sem_cadastro: string[]; nova: boolean }
  return { ok: `${d.importadas.toLocaleString('pt-BR')} linhas publicadas${d.nova ? ' numa semana nova' : ''}. O painel já mostra os números novos.`, detalhe: d }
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
