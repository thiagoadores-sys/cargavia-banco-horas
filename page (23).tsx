import type { Metadata } from 'next'
import { salvarMeta } from '@/app/actions/extra'
import { Aviso, Cabecalho } from '@/components/fluxo/ui'
import { exigir } from '@/lib/perfil'
import { card } from '@/lib/ui'

export const metadata: Metadata = { title: 'Metas' }
const MES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez']
const rot = (c: string) => `${MES[Number(c.slice(5, 7)) - 1]}/${c.slice(2, 4)}`

export default async function Metas({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams
  const { supabase, perfil } = await exigir(['mestre', 'diretor', 'consultor'])
  const [{ data: metas }, { data: unidades }, { data: sem }] = await Promise.all([
    supabase.from('metas').select('competencia, unidade_id, meta_reducao, meta_ibh').order('competencia'),
    supabase.from('unidades').select('id, nome').order('id'),
    supabase.from('semanas').select('competencia').order('id', { ascending: false }).limit(1),
  ])
  const meses: string[] = [...new Set<string>((metas ?? []).map((m: { competencia: string }) => m.competencia))]
  const aberto: string = (sem?.[0]?.competencia as string) ?? meses.at(-1) ?? ''
  const mes = sp.mes && meses.includes(sp.mes) ? sp.mes : meses.find((m) => m >= aberto) ?? meses.at(-1)!
  const edita = (perfil.papel === 'mestre' || perfil.is_admin) && mes >= aberto
  const linhas = (unidades ?? []).map((u) => ({ u, m: (metas ?? []).find((x) => x.competencia === mes && x.unidade_id === u.id) }))
  const pct = (v: number | undefined) => (v === undefined ? '' : (Number(v) * 100).toLocaleString('pt-BR', { maximumFractionDigits: 2 }))

  return (
    <>
      <Cabecalho kicker="Gestão · metas" titulo={`Metas de ${rot(mes)}${edita ? '' : ' · travadas'}`}
        sub="Meta de redução do banco no mês (sobre o fechamento do mês anterior) e teto do índice de banco (IBH) por unidade. Meses fechados ficam travados." />
      <div className="mb-4"><Aviso erro={sp.erro} ok={sp.ok ? 'Meta salva e registrada na auditoria.' : undefined} /></div>
      <nav aria-label="Mês" className="mb-4 flex flex-wrap gap-1">
        {meses.map((m) => <a key={m} href={`/metas?mes=${m}`} aria-current={m === mes ? 'true' : undefined} className={`min-h-9 rounded-lg border px-3 py-2 text-xs font-semibold ${m === mes ? 'border-laranja bg-laranja text-black' : 'border-borda text-suave'}`}>{rot(m)}{m < aberto ? ' 🔒' : ''}</a>)}
      </nav>
      <div className={`${card} overflow-x-auto`}>
        <table className="w-full min-w-[640px] text-sm">
          <thead className="text-left text-xs uppercase text-suave"><tr className="border-b border-borda">{['Unidade', 'Redução no mês (%)', 'Teto do IBH (%)', ''].map((h) => <th key={h} scope="col" className="px-4 py-3">{h}</th>)}</tr></thead>
          <tbody>
            {linhas.map(({ u, m }) => (
              <tr key={u.id} className="border-b border-borda last:border-0">
                <th scope="row" className="px-4 py-3 text-left font-semibold">{u.nome}</th>
                {edita ? (
                  <td colSpan={3} className="px-4 py-2">
                    <form action={salvarMeta} className="grid grid-cols-[1fr_1fr_auto] items-center gap-3">
                      <input type="hidden" name="competencia" value={mes} /><input type="hidden" name="unidade" value={u.id} />
                      <input name="reducao" aria-label={`Redução ${u.nome}`} defaultValue={pct(m?.meta_reducao)} inputMode="decimal" className="w-28 rounded-lg border border-borda bg-fundo px-3 py-2" />
                      <input name="ibh" aria-label={`Teto IBH ${u.nome}`} defaultValue={pct(m?.meta_ibh)} inputMode="decimal" className="w-28 rounded-lg border border-borda bg-fundo px-3 py-2" />
                      <button className="rounded-lg border border-borda px-3 py-2 text-xs font-semibold hover:border-laranja">Salvar</button>
                    </form>
                  </td>
                ) : (<><td className="px-4 py-3">{pct(m?.meta_reducao)}%</td><td className="px-4 py-3">{pct(m?.meta_ibh)}%</td><td /></>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!edita && mes >= aberto && <p className="mt-3 text-xs text-suave">Só o perfil Mestre ou administradores alteram metas.</p>}
    </>
  )
}
