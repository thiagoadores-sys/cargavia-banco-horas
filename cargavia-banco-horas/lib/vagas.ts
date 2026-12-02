import type { createClient } from '@/lib/supabase/server'
type SB = Awaited<ReturnType<typeof createClient>>
export type FuncaoVaga = { funcao: string; vagas: number; pessoas: number }

// Vagas abertas por função (cadastro public.vagas) e pessoas no quadro da semana (ocupado por função)
export async function vagasPorFuncao(sb: SB, setores: { setor_id: number }[], semana: number) {
  const ids = setores.map((s) => s.setor_id)
  const res = new Map<number, FuncaoVaga[]>()
  if (!ids.length) return res
  const [{ data: vagas }, { data: quadro }] = await Promise.all([
    sb.from('vagas').select('setor_id, funcao, quantidade').in('setor_id', ids).in('status', ['aberta', 'em_andamento']).limit(1000),
    sb.from('quadro').select('setor_id, funcao, ocupado').eq('semana_id', semana).in('setor_id', ids).limit(1000),
  ])
  const pessoas = new Map<string, number>()
  for (const q of (quadro ?? []) as { setor_id: number; funcao: string; ocupado: number }[]) pessoas.set(`${q.setor_id}|${q.funcao}`, q.ocupado)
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
