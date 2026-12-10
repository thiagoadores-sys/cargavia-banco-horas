'use server'
import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'

export type Retorno = { erro?: string; ok?: string } | null
const s = (f: FormData, k: string) => String(f.get(k) ?? '').trim()
const lista = (f: FormData, k: string) => f.getAll(k).map(String).filter(Boolean)
// Mensagens do banco (RAISE EXCEPTION) já vêm em português
const msg = (e: { message: string } | null) => (e ? e.message.replace(/^.*?: /, '') : undefined)

async function rpc(fn: string, args: Record<string, unknown>) {
  const sb = await createClient()
  const { data, error } = await sb.rpc(fn, args)
  return { data, erro: error ? msg(error) ?? 'Não foi possível concluir.' : undefined }
}

// ---------- Diretoria ----------
export async function criarDecisao(f: FormData) {
  const colabs = lista(f, 'colab').map(Number)
  const meta = Number(s(f, 'meta')) / 100
  const { data, erro } = await rpc('f_decisao_criar', {
    p_setor: Number(s(f, 'setor')), p_tipo: s(f, 'tipo'), p_titulo: s(f, 'titulo'), p_descricao: s(f, 'descricao'),
    p_colabs: colabs, p_meta: Number.isFinite(meta) ? meta : 0.1, p_prazo: s(f, 'prazo'),
  })
  if (erro) redirect(`/decisoes/nova?setor=${s(f, 'setor')}&erro=${encodeURIComponent(erro)}`)
  await (await createClient()).rpc('f_auditar', { p_acao: 'Decisão enviada', p_detalhe: s(f, 'titulo') + ` · ${colabs.length || 'todas as'} pessoa(s)`, p_pessoal: colabs.length > 0 })
  revalidatePath('/decisoes')
  redirect(`/decisoes/${data}?ok=criada`)
}

export async function avaliarDecisao(f: FormData) {
  const id = s(f, 'id')
  const { erro } = await rpc('f_decisao_avaliar', { p_id: id, p_acao: s(f, 'acao'), p_texto: s(f, 'texto') || null })
  revalidatePath('/decisoes')
  redirect(`/decisoes/${id}${erro ? `?erro=${encodeURIComponent(erro)}` : '?ok=1'}`)
}

export async function medir(f: FormData) {
  const id = s(f, 'id') || null
  const { data, erro } = await rpc('f_medir', { p_id: id, p_forcar: !!id })
  revalidatePath('/decisoes')
  const destino = id ? `/decisoes/${id}` : '/decisoes'
  redirect(`${destino}?${erro ? `erro=${encodeURIComponent(erro)}` : `medidas=${data ?? 0}`}`)
}

// ---------- Gestor ----------
export async function responderDecisao(_: Retorno, f: FormData): Promise<Retorno> {
  const acao = s(f, 'acao')
  const { erro } = await rpc('f_decisao_responder', {
    p_id: s(f, 'id'), p_acao: acao, p_texto: s(f, 'texto') || null, p_data: s(f, 'data') || null, p_motivo: s(f, 'motivo') || null,
  })
  if (erro) return { erro }
  revalidatePath('/gestor', 'layout')
  return { ok: acao === 'aceitar' ? 'Decisão aceita. A diretoria foi notificada.' : acao === 'propor' ? 'Nova data enviada à diretoria.' : 'Recusa enviada. A diretoria decide.' }
}

export async function justificarDecisao(_: Retorno, f: FormData): Promise<Retorno> {
  const { erro } = await rpc('f_decisao_justificar', {
    p_id: s(f, 'id'), p_motivos: lista(f, 'motivo'), p_texto: s(f, 'texto'), p_plano: lista(f, 'plano'), p_novo_prazo: s(f, 'prazo') || null,
  })
  if (erro) return { erro }
  revalidatePath('/gestor', 'layout')
  redirect('/gestor/decisoes?ok=justificativa')
}

export async function agendarFolgas(colabs: number[], dias: { dia: string; tipo: string; horas: number | null }[]): Promise<Retorno> {
  const { data, erro } = await rpc('f_folgas_agendar', { p_colabs: colabs, p_dias: dias, p_decisao: null })
  if (erro) return { erro }
  revalidatePath('/gestor', 'layout')
  const r = data as { dias: number; horas: number }
  return { ok: `${r.dias} dia(s) de folga agendados · ${String(r.horas).replace('.', ',')} h no total. Já valem; depois do dia, confirme se a folga aconteceu.` }
}

export async function alterarEscala(f: FormData) {
  const { erro } = await rpc('f_escala_alterar', { p_colab: Number(s(f, 'colab')), p_escala: s(f, 'escala'), p_inicio: s(f, 'inicio') || null })
  const volta = s(f, 'volta') || '/gestor'
  revalidatePath('/gestor', 'layout')
  redirect(`${volta}${volta.includes('?') ? '&' : '?'}${erro ? `erro=${encodeURIComponent(erro)}` : 'ok=escala'}`)
}

export async function confirmarFolga(f: FormData) {
  const { erro } = await rpc('f_folga_confirmar', { p_id: s(f, 'id'), p_resp: s(f, 'resp'), p_motivo: s(f, 'motivo') || null })
  revalidatePath('/gestor', 'layout')
  redirect(`/gestor/folgas${erro ? `?erro=${encodeURIComponent(erro)}` : ''}`)
}

export async function cancelarFolga(f: FormData) {
  const { erro } = await rpc('f_folga_cancelar', { p_id: s(f, 'id') })
  revalidatePath('/gestor', 'layout')
  redirect(`/gestor/folgas${erro ? `?erro=${encodeURIComponent(erro)}` : ''}`)
}

// ---------- RH ----------
export async function avaliarFolga(f: FormData) {
  const { erro } = await rpc('f_folga_rh', { p_id: s(f, 'id'), p_aprovar: s(f, 'aprovar') === '1' })
  revalidatePath('/rh/folgas')
  redirect(`/rh/folgas${erro ? `?erro=${encodeURIComponent(erro)}` : ''}`)
}

// ---------- Todos ----------
export async function marcarLidas() {
  await rpc('f_notificacoes_lidas', {})
  revalidatePath('/', 'layout')
  redirect('/notificacoes')
}

// Gestor: plano de revisão de processos (rascunho ou envio; depois do envio, atualiza o andamento)
export async function salvarPlanoProcessos(_: Retorno, f: FormData): Promise<Retorno> {
  const enviar = s(f, 'enviar') === '1'
  let plano: unknown
  try { plano = JSON.parse(s(f, 'plano')) } catch { return { erro: 'Plano inválido.' } }
  const { erro } = await rpc('f_decisao_plano', { p_id: s(f, 'id'), p_plano: plano, p_enviar: enviar })
  if (erro) return { erro }
  revalidatePath('/gestor', 'layout'); revalidatePath('/decisoes', 'layout')
  return { ok: enviar ? 'Plano enviado à Presidência. O relatório do plano já está disponível (botão no topo). Atualize o andamento das ações por aqui.' : 'Salvo.' }
}

// Gestor: reavaliação semanal do plano de revisão (novas notas GUT, comentário, resolvido)
export async function reavaliarPlano(id: string, ishikawa: unknown, comentario: string, resolvido: boolean): Promise<Retorno> {
  const { erro, data: dados } = await rpc('f_decisao_reavaliar', { p_id: id, p_ishikawa: ishikawa, p_comentario: comentario, p_resolvido: resolvido })
  if (erro) return { erro }
  revalidatePath('/gestor', 'layout'); revalidatePath('/decisoes', 'layout')
  const d = dados as { score: number; anterior: number | null; resolvido: boolean; proxima: string | null }
  return { ok: d.resolvido ? `Problema marcado como resolvido (score ${d.anterior ?? '–'} → ${d.score}). A Presidência foi avisada.`
    : `Reavaliação registrada: score ${d.anterior ?? '–'} → ${d.score}. Próxima em ${d.proxima?.split('-').reverse().join('/')}.` }
}

// Gestor: responde uma ação do plano de revisão na tela "Ações dos planos"
export async function responderAcao(id: string, indice: number, campos: Record<string, string>): Promise<Retorno> {
  const { erro, data } = await rpc('f_acao_atualizar', { p_id: id, p_indice: indice, p_campos: campos })
  if (erro) return { erro }
  revalidatePath('/acoes'); revalidatePath('/gestor', 'layout'); revalidatePath('/decisoes', 'layout')
  const d = data as { completa: boolean; feitas: number; total: number; pendentes: number }
  return { ok: `${d.completa ? 'Ação salva' : 'Salvo, mas a ação continua pendente de detalhamento'} · plano: ${d.feitas} de ${d.total} feitas${d.pendentes ? ` · ${d.pendentes} pendentes` : ''}.` }
}
