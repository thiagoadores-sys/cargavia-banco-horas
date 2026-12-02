import type { createClient } from '@/lib/supabase/server'
type SB = Awaited<ReturnType<typeof createClient>>
export type FuncaoVaga = { funcao: string; vagas: number; pessoas: number }

// Vagas abertas por função, lidas do cadastro (tabela public.vagas), com o nº de pessoas da função no setor
export async function vagasPorFuncao(sb: SB, setores: { setor_id: number }[]) {
  const ids = setores.map((s) => s.setor_id)
  const res = new Map<number, FuncaoVaga[]>()
  if (!ids.length) return res
  const [{ data: vagas }, { data: quadro }] = await Promise.all([
    sb.from('vagas').select('setor_id, funcao, quantidade').in('setor_id', ids).in('status', ['aberta', 'em_andamento']),
    sb.from('colaboradores').select('setor_id, funcao').in('setor_id', ids).limit(5000),
  ])
  const pessoas = new Map<string, number>()
  for (const c of (quadro ?? []) as { setor_id: number; funcao: string }[]) pessoas.set(`${c.setor_id}|${c.funcao}`, (pessoas.get(`${c.setor_id}|${c.funcao}`) ?? 0) + 1)
  for (const v of (vagas ?? []) as { setor_id: number; funcao: string; quantidade: number }[]) {
    const l = res.get(v.setor_id) ?? []
    const f = l.find((x) => x.funcao === v.funcao)
    if (f) f.vagas += v.quantidade
    else l.push({ funcao: v.funcao, vagas: v.quantidade, pessoas: pessoas.get(`${v.setor_id}|${v.funcao}`) ?? 0 })
    res.set(v.setor_id, l)
  }
  for (const l of res.values()) l.sort((a, b) => b.vagas - a.vagas || b.pessoas - a.pessoas)
  return res
}
