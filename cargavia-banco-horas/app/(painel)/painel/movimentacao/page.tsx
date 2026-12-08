import type { Metadata } from 'next'
import { Suspense } from 'react'
import { contexto, ranking, texto, topMov, variacoes, type TopMov } from '@/lib/dados'
import { fmtHoras, fmtHorasSinal, fmtMoeda } from '@/lib/format'
import { riscoPorHoras } from '@/lib/regras'
import { FilterBar } from '@/components/painel/FilterBar'
import { Painel, Segmentos, SeloRisco, Vazio } from '@/components/painel/ui'

export const metadata: Metadata = { title: 'Movimentação semanal' }

type SP = Promise<Record<string, string | string[] | undefined>>

export default async function MovimentacaoPage({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams
  const ctx = await contexto(sp)
  const dim = texto(sp.dim, ['unidade', 'diretoria', 'setor'], 'setor')
  const barra = (
    <Suspense>
      <FilterBar semanas={ctx.semanas} unidades={ctx.unidades} diretorias={ctx.diretorias} setores={ctx.setores} valores={ctx.filtros} />
    </Suspense>
  )
  if (ctx.semAcesso) return <>{barra}<Vazio texto="Seu usuário ainda não tem escopo de acesso." /></>

  const [rank, mov, vari] = await Promise.all([
    ranking(ctx.supabase, ctx.filtros, dim),
    topMov(ctx.supabase, ctx.filtros, 'horas'),
    variacoes(ctx.supabase, ctx.filtros, 10),
  ])
  const semana = ctx.semanas.find((s) => s.id === ctx.filtros.semana)!
  const anterior = ctx.semanas.find((s) => s.id === ctx.filtros.semana - 1)

  const diffs = rank.map((x) => ({ ...x, diff: x.horas - x.horas_ant, diffValor: x.valor - x.valor_ant }))
  const reducoes = diffs.filter((x) => x.diff < 0).sort((a, b) => a.diff - b.diff).slice(0, 10)
  const aumentos = diffs.filter((x) => x.diff > 0).sort((a, b) => b.diff - a.diff).slice(0, 10)
  const saidas = mov.filter((m) => m.pos === null && m.pos_ant !== null)
  const entradas = mov.filter((m) => m.pos !== null && m.pos_ant === null)

  if (!anterior) {
    return <>{barra}<Vazio texto="Esta é a primeira semana do histórico: não há semana anterior para comparar." /></>
  }

  const segDim = (
    <Segmentos param="dim" atual={dim} sp={sp} path="/painel/movimentacao"
      opcoes={[{ valor: 'unidade', rotulo: 'Unidade' }, { valor: 'diretoria', rotulo: 'Diretoria' }, { valor: 'setor', rotulo: 'Setor' }]} />
  )

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold">Movimentação semanal</h1>
          <p className="text-sm text-suave">
            <strong className="text-texto">{semana.rotulo}</strong> comparada com {anterior.rotulo}
          </p>
        </div>
        {barra}
      </div>

      <div className="grid gap-6 xl:grid-cols-2">
        <Painel titulo="Maiores reduções" subtitulo="Impacto positivo na semana" acoes={segDim}>
          <TabelaGrupo itens={reducoes} total={reducoes.reduce((s, x) => s + x.diff, 0)} totalValor={reducoes.reduce((s, x) => s + x.diffValor, 0)} />
        </Painel>
        <Painel titulo="Maiores aumentos" subtitulo="Pontos de atenção na semana" acoes={segDim}>
          <TabelaGrupo itens={aumentos} total={aumentos.reduce((s, x) => s + x.diff, 0)} totalValor={aumentos.reduce((s, x) => s + x.diffValor, 0)} />
        </Painel>
      </div>

      <div className="grid gap-6 xl:grid-cols-2">
        <Painel titulo={`Saíram do Top 100 · ${saidas.length}`} subtitulo="Estavam entre os 100 maiores bancos na semana anterior">
          <TabelaPessoas itens={saidas} posicao="pos_ant" />
        </Painel>
        <Painel titulo={`Entraram no Top 100 · ${entradas.length}`} subtitulo="Não estavam no Top 100 na semana anterior">
          <TabelaPessoas itens={entradas} posicao="pos" />
        </Painel>
      </div>

      <div className="grid gap-6 xl:grid-cols-2">
        <Painel titulo="Maiores reduções individuais" subtitulo="Horas compensadas na semana">
          <TabelaVar itens={vari.filter((v) => v.tipo === 'reducao')} />
        </Painel>
        <Painel titulo="Maiores aumentos individuais" subtitulo="Horas acumuladas na semana">
          <TabelaVar itens={vari.filter((v) => v.tipo === 'aumento')} />
        </Painel>
      </div>
    </div>
  )
}

function Sinal({ h }: { h: number }) {
  return (
    <span className={`font-semibold ${h < 0 ? 'text-bom' : h > 0 ? 'text-ruim' : 'text-suave'}`}>
      <span aria-hidden="true">{h < 0 ? '▼ ' : h > 0 ? '▲ ' : ''}</span>{fmtHorasSinal(h)}
    </span>
  )
}

function TabelaGrupo({ itens, total, totalValor }: { itens: { chave: string; diff: number; diffValor: number }[]; total: number; totalValor: number }) {
  if (!itens.length) return <Vazio texto="Nenhum item neste recorte." />
  return (
    <div className="overflow-x-auto"><table className="w-full text-sm tabular-nums">
      <thead className="text-left text-xs uppercase text-suave">
        <tr><th className="py-2 pr-2">#</th><th className="py-2 pr-2">Item</th><th className="py-2 pr-2 text-right">Horas</th><th className="py-2 text-right">R$</th></tr>
      </thead>
      <tbody>
        {itens.map((x, i) => (
          <tr key={x.chave} className="border-t border-borda">
            <td className="py-1.5 pr-2 text-neutro">{i + 1}</td>
            <th scope="row" className="max-w-0 truncate py-1.5 pr-2 text-left font-medium" title={x.chave}>{x.chave}</th>
            <td className="py-1.5 pr-2 text-right"><Sinal h={x.diff} /></td>
            <td className="py-1.5 text-right text-suave">{fmtMoeda(Math.abs(x.diffValor))}</td>
          </tr>
        ))}
      </tbody>
      <tfoot>
        <tr className="border-t-2 border-borda font-semibold">
          <td /><td className="py-2">Total</td><td className="py-2 text-right"><Sinal h={total} /></td><td className="py-2 text-right">{fmtMoeda(Math.abs(totalValor))}</td>
        </tr>
      </tfoot>
    </table></div>
  )
}

function TabelaPessoas({ itens, posicao }: { itens: TopMov[]; posicao: 'pos' | 'pos_ant' }) {
  if (!itens.length) return <Vazio texto="Ninguém nesta lista." />
  return (
    <div className="max-h-[380px] overflow-auto">
      <table className="w-full text-sm tabular-nums">
        <thead className="sticky top-0 bg-superficie text-left text-xs uppercase text-suave">
          <tr>
            <th className="py-2 pr-2">Pos.</th><th className="py-2 pr-2">Colaborador</th>
            <th className="py-2 pr-2 text-right">Antes</th><th className="py-2 pr-2 text-right">Agora</th>
            <th className="py-2 pr-2 text-right">Variação</th><th className="py-2 text-center">Risco</th>
          </tr>
        </thead>
        <tbody>
          {itens.map((m) => (
            <tr key={m.colaborador_id} className="border-t border-borda">
              <td className="py-1.5 pr-2 text-neutro">#{m[posicao]}</td>
              <th scope="row" className="py-1.5 pr-2 text-left font-medium">
                {m.nome}<span className="block text-xs font-normal text-suave">{m.setor} · {m.unidade}</span>
              </th>
              <td className="py-1.5 pr-2 text-right text-suave">{fmtHoras(m.horas_ant)}</td>
              <td className="py-1.5 pr-2 text-right">{fmtHoras(m.horas)}</td>
              <td className="py-1.5 pr-2 text-right"><Sinal h={m.horas - m.horas_ant} /></td>
              <td className="py-1.5 text-center"><SeloRisco risco={riscoPorHoras(posicao === 'pos' ? m.horas : m.horas_ant)} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function TabelaVar({ itens }: { itens: { colaborador_id: number; nome: string; unidade: string; setor: string; diff_horas: number; diff_valor: number }[] }) {
  if (!itens.length) return <Vazio texto="Sem variações neste recorte." />
  return (
    <div className="overflow-x-auto"><table className="w-full text-sm tabular-nums">
      <thead className="text-left text-xs uppercase text-suave">
        <tr><th className="py-2 pr-2">#</th><th className="py-2 pr-2">Colaborador</th><th className="py-2 pr-2 text-right">Horas</th><th className="py-2 text-right">R$</th></tr>
      </thead>
      <tbody>
        {itens.map((v, i) => (
          <tr key={v.colaborador_id} className="border-t border-borda">
            <td className="py-1.5 pr-2 text-neutro">{i + 1}</td>
            <th scope="row" className="py-1.5 pr-2 text-left font-medium">{v.nome}<span className="block text-xs font-normal text-suave">{v.setor} · {v.unidade}</span></th>
            <td className="py-1.5 pr-2 text-right"><Sinal h={v.diff_horas} /></td>
            <td className="py-1.5 text-right text-suave">{fmtMoeda(Math.abs(v.diff_valor))}</td>
          </tr>
        ))}
      </tbody>
    </table></div>
  )
}
