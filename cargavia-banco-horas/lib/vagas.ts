import type { createClient } from '@/lib/supabase/server'
type SB = Awaited<ReturnType<typeof createClient>>
export type FuncaoVaga = { funcao: string; vagas: number; pessoas: number }

// Vagas por função: distribui as vagas de cada setor pela composição do quadro (maiores restos).
// É uma estimativa até a base de vagas do recrutamento ser importada.
export async function vagasPorFuncao(sb: SB, setores: { setor_id: number; vagas: number }[]) {
  const ids = setores.map((s) => s.setor_id)
  const { data } = ids.length ? await sb.from('colaboradores').select('setor_id, funcao').in('setor_id', ids).limit(5000) : { data: [] }
  const porSetor = new Map<number, Map<string, number>>()
  for (const c of (data ?? []) as { setor_id: number; funcao: string }[]) {
    const m = porSetor.get(c.setor_id) ?? new Map<string, number>()
    m.set(c.funcao, (m.get(c.funcao) ?? 0) + 1)
    porSetor.set(c.setor_id, m)
  }
  const res = new Map<number, FuncaoVaga[]>()
  for (const s of setores) {
    const comp = [...(porSetor.get(s.setor_id) ?? new Map<string, number>()).entries()].map(([funcao, pessoas]) => ({ funcao, pessoas }))
    const tot = comp.reduce((a, f) => a + f.pessoas, 0)
    if (!tot) { res.set(s.setor_id, []); continue }
    const base = comp.map((f) => { const exato = (s.vagas * f.pessoas) / tot; return { ...f, vagas: Math.floor(exato), resto: exato - Math.floor(exato) } })
    let falta = s.vagas - base.reduce((a, f) => a + f.vagas, 0)
    for (const f of [...base].sort((a, b) => b.resto - a.resto)) { if (falta <= 0) break; f.vagas++; falta-- }
    res.set(s.setor_id, base.map(({ funcao, pessoas, vagas }) => ({ funcao, pessoas, vagas })).sort((a, b) => b.vagas - a.vagas || b.pessoas - a.pessoas))
  }
  return res
}
