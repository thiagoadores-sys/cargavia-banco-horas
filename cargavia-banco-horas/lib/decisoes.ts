import type { createClient } from '@/lib/supabase/server'
import type { Decisao, Medicao } from '@/lib/fluxo'

type SB = Awaited<ReturnType<typeof createClient>>

// Decisões do escopo + última medição + banco atual + nomes de setor e gestor
export async function carregarDecisoes(sb: SB, filtro?: { id?: string; status?: string[] }) {
  let q = sb.from('decisoes').select('*').order('criado_em', { ascending: false })
  if (filtro?.id) q = q.eq('id', filtro.id)
  if (filtro?.status) q = q.in('status', filtro.status)
  const { data } = await q
  const decisoes = (data ?? []) as Decisao[]
  const ids = decisoes.map((d) => d.id)
  const setorIds = [...new Set(decisoes.map((d) => d.setor_id))]
  const pessoas = [...new Set(decisoes.flatMap((d) => [d.gestor_id, d.criado_por]).filter(Boolean))] as string[]
  const colabs = [...new Set(decisoes.flatMap((d) => d.colaborador_ids))]

  const [med, setores, nomes, semana] = await Promise.all([
    ids.length ? sb.from('decisao_medicoes').select('*').in('decisao_id', ids).order('medido_em') : Promise.resolve({ data: [] }),
    setorIds.length ? sb.from('setores').select('id, nome, unidades(nome)').in('id', setorIds) : Promise.resolve({ data: [] }),
    pessoas.length ? sb.rpc('f_nomes', { p_ids: pessoas }) : Promise.resolve({ data: [] }),
    sb.rpc('semana_atual'),
  ])
  const [bq, cq] = colabs.length
    ? await Promise.all([
        sb.from('banco_horas').select('colaborador_id, setor_id, horas').eq('semana_id', semana.data).in('colaborador_id', colabs),
        sb.from('colaboradores').select('id, nome, funcao').in('id', colabs),
      ])
    : [{ data: [] }, { data: [] }]
  const banco = bq.data ?? []
  const colabNome = new Map(((cq.data ?? []) as { id: number; nome: string; funcao: string | null }[]).map((c) => [c.id, c]))
  const setorBanco = new Map<number, number>()
  for (const sid of setorIds) {
    if (decisoes.some((d) => d.setor_id === sid && d.colaborador_ids.length === 0)) {
      const { data: b } = await sb.from('banco_horas').select('horas').eq('semana_id', semana.data).eq('setor_id', sid)
      setorBanco.set(sid, (b ?? []).reduce((a, x) => a + Number(x.horas), 0))
    }
  }
  const horasDe = new Map<number, number>(banco.map((b: { colaborador_id: number; horas: number }) => [b.colaborador_id, Number(b.horas)]))
  const ultima = new Map<string, Medicao>()
  for (const m of (med.data ?? []) as Medicao[]) ultima.set(m.decisao_id, { ...m, variacao: Number(m.variacao), banco_inicial: Number(m.banco_inicial), banco_final: Number(m.banco_final) })
  const setorNome = new Map(((setores.data ?? []) as unknown as { id: number; nome: string; unidades: { nome: string } | null }[]).map((s) => [s.id, `${s.nome} · ${s.unidades?.nome ?? ''}`]))
  const nome = new Map(((nomes.data ?? []) as { id: string; nome: string }[]).map((n) => [n.id, n.nome]))

  return decisoes.map((d) => {
    const atual = d.colaborador_ids.length ? d.colaborador_ids.reduce((a, c) => a + (horasDe.get(c) ?? 0), 0) : setorBanco.get(d.setor_id) ?? 0
    const ini = Number(d.banco_inicial)
    return {
      ...d, meta_reducao: Number(d.meta_reducao), banco_inicial: ini, banco_atual: atual,
      variacao_atual: ini ? (atual - ini) / ini : 0,
      medicao: ultima.get(d.id) ?? null, setor: setorNome.get(d.setor_id) ?? `Setor ${d.setor_id}`,
      // Todas as pessoas que a decisão envolve, com o saldo atual (maior primeiro)
      envolvidos: d.colaborador_ids.map((c) => ({ id: c, nome: colabNome.get(c)?.nome ?? `#${c}`, funcao: colabNome.get(c)?.funcao ?? '', horas: horasDe.get(c) ?? 0 })).sort((a, b) => b.horas - a.horas),
      gestor: d.gestor_id ? nome.get(d.gestor_id) ?? '—' : 'sem gestor', criador: d.criado_por ? nome.get(d.criado_por) ?? '—' : '—',
    }
  })
}
export type DecisaoTela = Awaited<ReturnType<typeof carregarDecisoes>>[number]
