import type { Membro } from '@/lib/fluxo'
import type { Perfil } from '@/lib/perfil'
import type { createClient } from '@/lib/supabase/server'

type SB = Awaited<ReturnType<typeof createClient>>

// Setor em foco: o do gestor; RH e diretoria escolhem pela URL (?setor=)
export async function setorEmFoco(sb: SB, perfil: Perfil, pedido?: string) {
  const { data } = await sb.from('setores').select('id, nome, unidades(nome)').order('nome')
  const opcoes = ((data ?? []) as unknown as { id: number; nome: string; unidades: { nome: string } | null }[])
    .map((s) => ({ id: s.id, nome: `${s.nome} · ${s.unidades?.nome ?? ''}` }))
    .filter((s) => perfil.papel !== 'gestor' || perfil.setor_ids.includes(s.id))
    .sort((a, b) => a.nome.localeCompare(b.nome))
  const n = Number(pedido)
  const atual = opcoes.find((o) => o.id === n) ?? opcoes.find((o) => o.nome.startsWith('Expedição · CD Guarulhos')) ?? opcoes[0] ?? null
  return { opcoes, atual }
}

export async function equipe(sb: SB, setor: number) {
  const { data } = await sb.rpc('f_equipe', { p_setor: setor })
  return ((data ?? []) as Membro[]).map((m) => ({ ...m, horas: Number(m.horas), variacao: Number(m.variacao), jornada: Number(m.jornada), folgas_horas: Number(m.folgas_horas) }))
}
