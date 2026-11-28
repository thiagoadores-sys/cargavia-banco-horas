import type { Metadata } from 'next'
import { Cabecalho } from '@/components/fluxo/ui'
import { Kpi } from '@/components/painel/ui'
import { exigir } from '@/lib/perfil'
import { card } from '@/lib/ui'

export const metadata: Metadata = { title: 'Eficácia dos gestores' }
type Linha = { gestor_id: string; nome: string; setores: string | null; medidas: number; eficaz: number; parcial: number; externo: number; nao_eficaz: number; ajustada: number | null; resposta_dias: number | null; folgas_confirmadas: number | null; vencidas: number }
const pct = (v: number | null) => (v === null ? '—' : `${Math.round(Number(v) * 100)}%`)
const cor = (v: number | null) => (v === null ? 'text-suave' : v >= 0.7 ? 'text-bom' : v >= 0.45 ? 'text-alerta' : 'text-ruim')

export default async function Eficacia() {
  const { supabase } = await exigir(['mestre', 'diretor', 'consultor'])
  const linhas = ((await supabase.rpc('f_eficacia_gestores')).data ?? []) as Linha[]
  const t = linhas.reduce((a, l) => ({ m: a.m + l.medidas, e: a.e + l.eficaz, x: a.x + l.externo, v: a.v + l.vencidas }), { m: 0, e: 0, x: 0, v: 0 })
  const aj = t.m - t.x ? t.e / (t.m - t.x) : null
  return (
    <>
      <Cabecalho kicker="Ação · histórico por gestor" titulo={`Eficácia ajustada: ${pct(aj)}`}
        sub="Últimos 6 meses. A eficácia ajustada tira da conta as decisões em que a diretoria aceitou uma causa externa (demanda, férias, vagas)." />
      <div className="mb-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Kpi titulo="Decisões medidas" valor={String(t.m)} detalhe={`${linhas.length} gestores`} />
        <Kpi titulo="Eficácia bruta" valor={pct(t.m ? t.e / t.m : null)} detalhe="eficazes ÷ medidas" />
        <Kpi titulo="Eficácia ajustada" valor={pct(aj)} detalhe="sem causas externas aceitas" destaque />
        <Kpi titulo="Escaladas" valor={String(t.v)} detalhe="justificativa vencida ou recusada" />
      </div>
      <div className={`${card} overflow-x-auto`}>
        <table className="w-full min-w-[900px] text-sm">
          <caption className="sr-only">Eficácia por gestor</caption>
          <thead className="text-left text-xs uppercase tracking-wider text-suave">
            <tr className="border-b border-borda">{['Gestor', 'Decisões medidas', 'Ajustada', 'Resposta média', 'Folgas confirmadas', 'Escaladas'].map((h) => <th key={h} scope="col" className="px-4 py-3 font-semibold">{h}</th>)}</tr>
          </thead>
          <tbody>
            {linhas.map((l) => {
              const tot = Math.max(1, l.medidas)
              return (
                <tr key={l.gestor_id} className="border-b border-borda last:border-0">
                  <th scope="row" className="px-4 py-3 text-left font-semibold">{l.nome}<span className="block text-xs font-normal text-suave">{l.setores}</span></th>
                  <td className="px-4 py-3">
                    <span className="flex h-2.5 w-48 gap-0.5 overflow-hidden rounded" aria-hidden="true">
                      <span className="bg-bom" style={{ flex: l.eficaz / tot }} /><span className="bg-alerta" style={{ flex: l.parcial / tot }} />
                      <span className="bg-neutro" style={{ flex: l.externo / tot }} /><span className="bg-ruim" style={{ flex: l.nao_eficaz / tot }} />
                    </span>
                    <span className="text-xs text-suave">{l.medidas} medidas · {l.eficaz} eficazes · {l.parcial} parciais · {l.externo} externas · {l.nao_eficaz} não eficazes</span>
                  </td>
                  <td className={`px-4 py-3 text-lg font-extrabold ${cor(l.ajustada)}`}>{pct(l.ajustada)}</td>
                  <td className={`px-4 py-3 ${Number(l.resposta_dias) > 2 ? 'text-alerta' : ''}`}>{l.resposta_dias === null ? '—' : `${String(l.resposta_dias).replace('.', ',')} dia(s)`}</td>
                  <td className="px-4 py-3">{pct(l.folgas_confirmadas)}</td>
                  <td className={`px-4 py-3 font-bold ${l.vencidas ? 'text-ruim' : 'text-neutro'}`}>{l.vencidas}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <p className="mt-3 text-xs text-suave">Legenda da barra: verde eficaz · amarelo parcial · cinza não eficaz com causa externa aceita · vermelho não eficaz.</p>
    </>
  )
}
