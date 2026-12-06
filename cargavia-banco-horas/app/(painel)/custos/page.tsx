import { CoberturaDados } from '@/components/CoberturaDados'
import type { Metadata } from 'next'
import { salvarRegra } from '@/app/actions/extra'
import { Aviso, Cabecalho } from '@/components/fluxo/ui'
import { Kpi } from '@/components/painel/ui'
import { exigir } from '@/lib/perfil'
import { card } from '@/lib/ui'

export const metadata: Metadata = { title: 'Regras de custo' }
type Regra = { id: number; vigencia: string; adicional: number; dsr: number; ferias_13: number; fgts: number; observacao: string }
const pc = (v: number) => `${(Number(v) * 100).toLocaleString('pt-BR', { maximumFractionDigits: 2 })}%`
const brl = (v: number) => Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 2 })

export default async function Custos({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams
  const { supabase, perfil } = await exigir(['mestre', 'diretor', 'consultor', 'rh'])
  const [{ data: regras }, { data: sem }] = await Promise.all([
    supabase.from('regras_custo').select('*').order('vigencia', { ascending: false }),
    supabase.rpc('semana_atual'),
  ])
  const { data: custo } = await supabase.rpc('f_custo', { p_semana: sem, p_unidade: null, p_diretoria: null, p_setor: null })
  const c = (custo ?? { horas: 0, so_adicional: 0, completo: 0, valor_hora_medio: 0, regra: null }) as { horas: number; so_adicional: number; completo: number; valor_hora_medio: number; regra: Regra | null }
  const r = c.regra ?? ((regras ?? [])[0] as Regra)
  const vh = Number(c.valor_hora_medio)
  const passos = r ? [
    ['Valor-hora médio', vh], [`+ adicional ${pc(r.adicional)}`, vh * (1 + Number(r.adicional))],
    [`× (1 + DSR ${pc(r.dsr)})`, vh * (1 + Number(r.adicional)) * (1 + Number(r.dsr))],
    [`× (1 + férias e 13º ${pc(r.ferias_13)})`, vh * (1 + Number(r.adicional)) * (1 + Number(r.dsr)) * (1 + Number(r.ferias_13))],
    [`× (1 + FGTS ${pc(r.fgts)})`, vh * (1 + Number(r.adicional)) * (1 + Number(r.dsr)) * (1 + Number(r.ferias_13)) * (1 + Number(r.fgts))],
  ] as [string, number][] : []

  return (
    <>
      <Cabecalho kicker="Gestão · regras de custo" titulo={`Passivo real: ${brl(c.completo)} (+${pc(Number(c.so_adicional) ? Number(c.completo) / Number(c.so_adicional) - 1 : 0)} sobre a conta manual)`}
        sub="O custo deixou de ser calculado à mão: cada hora do banco é valorizada pela regra vigente, com reflexos. ⚠ Percentuais de exemplo: valide com a folha e o jurídico." />
      <CoberturaDados />
      <div className="mb-4"><Aviso erro={sp.erro} ok={sp.ok ? 'Nova versão da regra salva. Ela vale a partir da data de vigência.' : undefined} /></div>
      <div className="mb-6 grid gap-3 sm:grid-cols-3">
        <Kpi titulo="Só adicional (conta manual)" valor={brl(c.so_adicional)} />
        <Kpi titulo="Com reflexos (regra vigente)" valor={brl(c.completo)} destaque />
        <Kpi titulo="Horas no banco" valor={`${Math.round(Number(c.horas)).toLocaleString('pt-BR')} h`} />
      </div>
      <div className="grid gap-5 lg:grid-cols-2">
        <section className={`${card} p-5`}>
          <h2 className="mb-3 font-semibold">A conta de 1 hora, passo a passo</h2>
          <ol className="grid gap-2 text-sm">{passos.map(([t, v]) => <li key={t} className="flex justify-between rounded-lg bg-superficie-2 px-3 py-2"><span>{t}</span><strong>{brl(v)}</strong></li>)}</ol>
        </section>
        <section className={`${card} p-5`}>
          <h2 className="mb-3 font-semibold">Versões</h2>
          <ul className="grid gap-2 text-sm">{(regras as Regra[] ?? []).map((g) => (
            <li key={g.id} className={`rounded-lg border px-3 py-2 ${g.id === r?.id ? 'border-laranja' : 'border-borda'}`}>
              <strong>{g.vigencia.split('-').reverse().join('/')}</strong>{g.id === r?.id ? ' · vigente' : ''} — adicional {pc(g.adicional)} · DSR {pc(g.dsr)} · férias/13º {pc(g.ferias_13)} · FGTS {pc(g.fgts)}
              <span className="block text-xs text-suave">{g.observacao}</span>
            </li>))}</ul>
          {perfil.is_admin && (
            <form action={salvarRegra} className="mt-4 grid grid-cols-2 gap-2 border-t border-borda pt-4 text-sm">
              <p className="col-span-2 font-semibold">Nova versão</p>
              <label>Vigência<input type="date" name="vigencia" required className="mt-1 w-full rounded-lg border border-borda bg-fundo px-3 py-2" /></label>
              {[['adicional', 'Adicional %', '50'], ['dsr', 'DSR %', '16,67'], ['ferias', 'Férias + 13º %', '19,44'], ['fgts', 'FGTS %', '8']].map(([n, t, d]) => (
                <label key={n}>{t}<input name={n} defaultValue={d} inputMode="decimal" className="mt-1 w-full rounded-lg border border-borda bg-fundo px-3 py-2" /></label>
              ))}
              <label className="col-span-2">Observação<input name="obs" className="mt-1 w-full rounded-lg border border-borda bg-fundo px-3 py-2" /></label>
              <button className="col-span-2 min-h-10 rounded-lg bg-laranja font-bold text-black">Salvar versão</button>
            </form>
          )}
        </section>
      </div>
    </>
  )
}
