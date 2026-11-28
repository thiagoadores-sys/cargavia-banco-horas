import type { Metadata } from 'next'
import { Suspense } from 'react'
import { contexto, ibhMensal, ibhRanking, texto } from '@/lib/dados'
import { fmtCompetencia, fmtHoras, fmtPct } from '@/lib/format'
import { FilterBar } from '@/components/painel/FilterBar'
import { LineChart } from '@/components/painel/charts'
import { Delta, Kpi, Painel, Segmentos, Vazio } from '@/components/painel/ui'

export const metadata: Metadata = { title: 'Índice de banco' }

type SP = Promise<Record<string, string | string[] | undefined>>

export default async function IndicePage({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams
  const ctx = await contexto(sp)
  const dim = texto(sp.dim, ['unidade', 'diretoria', 'setor'], 'setor')
  const barra = (
    <Suspense>
      <FilterBar semanas={ctx.semanas} unidades={ctx.unidades} diretorias={ctx.diretorias} setores={ctx.setores} valores={ctx.filtros} ocultarSemana />
    </Suspense>
  )
  if (ctx.semAcesso) return <>{barra}<Vazio texto="Seu usuário ainda não tem escopo de acesso." /></>

  const mensal = await ibhMensal(ctx.supabase, ctx.filtros)
  const competencias = mensal.map((m) => m.competencia)
  const comp = texto(sp.mes, competencias, competencias.at(-1) ?? '')
  const idx = competencias.indexOf(comp)
  const atual = mensal[idx]
  const anterior = mensal[idx - 1]
  const rank = comp ? await ibhRanking(ctx.supabase, ctx.filtros, comp, dim) : []
  const acima = rank.filter((x) => x.desvio > 0)

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold">Índice de Banco de Horas (IBH)</h1>
          <p className="text-sm text-suave">Saldo no fechamento do mês ÷ horas possíveis de trabalho. Quanto menor, melhor; cada unidade tem um teto.</p>
        </div>
        {barra}
      </div>

      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="text-suave">Mês:</span>
        <Segmentos param="mes" atual={comp} sp={sp} path="/painel/indice"
          opcoes={competencias.map((c) => ({ valor: c, rotulo: fmtCompetencia(c) }))} />
      </div>

      {atual && (
        <section aria-label="Indicadores do mês" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <Kpi titulo={`IBH realizado · ${fmtCompetencia(comp)}`} valor={fmtPct(atual.ibh, 2)} destaque
            detalhe={<Delta valor={atual.ibh - atual.meta_ibh} texto={`${fmtPct(Math.abs(atual.ibh - atual.meta_ibh), 2)} ${atual.ibh > atual.meta_ibh ? 'acima' : 'abaixo'} do teto`} />} />
          <Kpi titulo="Teto (meta)" valor={fmtPct(atual.meta_ibh, 2)} detalhe="Média das unidades ponderada pelas horas possíveis" />
          <Kpi titulo="Mês anterior" valor={anterior ? fmtPct(anterior.ibh, 2) : '—'}
            detalhe={anterior ? <Delta valor={atual.ibh - anterior.ibh} texto={`${fmtPct(Math.abs(atual.ibh - anterior.ibh), 2)} vs ${fmtCompetencia(anterior.competencia)}`} /> : 'Primeiro mês do histórico'} />
          <Kpi titulo="Base do cálculo" valor={`${fmtHoras(atual.horas_banco)} h`} detalhe={`de ${fmtHoras(atual.horas_possiveis)} h possíveis`} />
        </section>
      )}

      <Painel titulo="Evolução mensal do IBH" subtitulo="Linha laranja = realizado · tracejada = teto">
        <LineChart titulo="IBH realizado" rotuloReferencia="Teto"
          dados={mensal.map((m) => ({ rotulo: fmtCompetencia(m.competencia), valor: m.ibh }))}
          referencia={mensal.map((m) => m.meta_ibh)}
          formatar={(v) => fmtPct(v, 2)} formatarEixo={(v) => fmtPct(v, 0)} />
      </Painel>

      <Painel titulo={`Acima do teto · ${fmtCompetencia(comp)}`}
        subtitulo={`${acima.length} de ${rank.length} itens ultrapassaram o teto da sua unidade`}
        acoes={<Segmentos param="dim" atual={dim} sp={sp} path="/painel/indice"
          opcoes={[{ valor: 'unidade', rotulo: 'Unidade' }, { valor: 'diretoria', rotulo: 'Diretoria' }, { valor: 'setor', rotulo: 'Setor' }]} />}>
        {acima.length === 0 ? (
          <p className="rounded-lg bg-bom/10 p-4 text-center text-sm font-semibold text-bom">✔ Nenhum item acima do teto neste recorte.</p>
        ) : (
          <div className="max-h-[520px] overflow-auto">
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-superficie text-left text-xs uppercase text-suave">
                <tr>
                  <th className="py-2 pr-3">#</th>
                  <th className="py-2 pr-3">{dim === 'setor' ? 'Setor · Unidade' : dim === 'unidade' ? 'Unidade' : 'Diretoria'}</th>
                  <th className="py-2 pr-3 text-right">Horas possíveis</th>
                  <th className="py-2 pr-3 text-right">Banco</th>
                  <th className="py-2 pr-3 text-right">IBH</th>
                  <th className="py-2 pr-3 text-right">Teto</th>
                  <th className="py-2 text-right">Desvio</th>
                </tr>
              </thead>
              <tbody className="tabular-nums">
                {acima.map((x, i) => (
                  <tr key={x.chave} className="border-t border-borda">
                    <td className="py-2 pr-3 text-neutro">{i + 1}</td>
                    <th scope="row" className="py-2 pr-3 text-left font-medium">{x.chave}</th>
                    <td className="py-2 pr-3 text-right text-suave">{fmtHoras(x.horas_possiveis)}</td>
                    <td className="py-2 pr-3 text-right">{fmtHoras(x.horas_banco)}</td>
                    <td className="py-2 pr-3 text-right font-semibold">{fmtPct(x.ibh, 2)}</td>
                    <td className="py-2 pr-3 text-right text-suave">{fmtPct(x.meta, 2)}</td>
                    <td className="py-2 text-right"><Delta valor={x.desvio} texto={`+${fmtPct(x.desvio, 2)}`} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Painel>
    </div>
  )
}
