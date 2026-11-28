import type { Metadata } from 'next'
import Link from 'next/link'
import { medir } from '@/app/actions/fluxo'
import { Aviso, Cabecalho, Selo, StatusTxt, btnPrim, btnSec } from '@/components/fluxo/ui'
import { Kpi } from '@/components/painel/ui'
import { TIPOS, dataCurta, horasTxt, pctTxt } from '@/lib/fluxo'
import { carregarDecisoes, type DecisaoTela } from '@/lib/decisoes'
import { exigir, podeDecidir } from '@/lib/perfil'

export const metadata: Metadata = { title: 'Plano de ação' }

const COLUNAS = [
  { titulo: 'Aguardando resposta', status: ['aguardando', 'proposta', 'recusada'], cor: 'text-alerta' },
  { titulo: 'Em execução', status: ['execucao'], cor: 'text-laranja' },
  { titulo: 'Precisa de justificativa', status: ['justificar', 'avaliar', 'escalada'], cor: 'text-ruim' },
  { titulo: 'Concluídas', status: ['concluida', 'cancelada'], cor: 'text-bom' },
]

function Cartao({ d }: { d: DecisaoTela }) {
  const v = d.medicao ? d.medicao.variacao : d.variacao_atual
  const progresso = d.meta_reducao ? Math.max(0, Math.min(1, -v / d.meta_reducao)) : 0
  return (
    <Link href={`/decisoes/${d.id}`} className="block rounded-xl border border-borda bg-superficie p-3 hover:border-laranja">
      <span className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-bold text-laranja">{TIPOS[d.tipo]}</span>
        <Selo resultado={d.medicao?.resultado} externo={d.medicao?.externo_aceito} />
      </span>
      <span className="mt-1 block text-sm font-semibold">{d.titulo}</span>
      <span className="mt-1 block text-xs text-suave">{d.setor} · {d.gestor} · prazo {dataCurta(d.prazo)}</span>
      <span className="mt-2 flex items-center gap-2">
        <span className="h-1.5 flex-1 overflow-hidden rounded bg-superficie-2">
          <span className={`block h-full rounded ${v > 0 ? 'bg-ruim' : progresso >= 1 ? 'bg-bom' : 'bg-laranja'}`} style={{ width: `${v > 0 ? Math.min(100, v * 400) : progresso * 100}%` }} />
        </span>
        <span className={`text-xs font-bold ${v > 0 ? 'text-ruim' : v < 0 ? 'text-bom' : 'text-suave'}`}>{v === 0 ? '—' : pctTxt(v)}</span>
      </span>
      <span className="mt-1 block"><StatusTxt status={d.status} /></span>
    </Link>
  )
}

export default async function Decisoes({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams
  const { supabase, perfil } = await exigir(['mestre', 'diretor', 'consultor'])
  const lista = await carregarDecisoes(supabase)
  const medidas = lista.filter((d) => d.medicao)
  const eficazes = medidas.filter((d) => d.medicao!.resultado === 'eficaz').length
  const reduzidas = medidas.reduce((a, d) => a + Math.min(0, d.medicao!.banco_final - d.medicao!.banco_inicial), 0)
  const abertas = lista.filter((d) => ['aguardando', 'proposta', 'recusada', 'execucao'].includes(d.status)).length
  const atencao = lista.filter((d) => ['proposta', 'recusada', 'avaliar', 'justificar', 'escalada'].includes(d.status)).length

  return (
    <>
      <Cabecalho kicker="Ação · decisões da diretoria" titulo={`${eficazes} de ${medidas.length} decisões medidas foram eficazes`}
        sub="Cada decisão vai ao gestor por notificação, é medida no prazo e, se não funcionar, o gestor justifica."
        acoes={podeDecidir(perfil.papel) && (
          <div className="flex flex-wrap gap-2">
            <form action={medir}><button className={btnSec}>Medir decisões vencidas</button></form>
            <Link href="/decisoes/nova" className={btnPrim}>+ Nova decisão</Link>
          </div>
        )} />
      <div className="mb-4"><Aviso erro={sp.erro} ok={sp.medidas !== undefined ? `${sp.medidas} decisão(ões) medida(s) com a base semanal mais recente.` : undefined} /></div>
      <div className="mb-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Kpi titulo="Abertas" valor={String(abertas)} detalhe="aguardando ou em execução" />
        <Kpi titulo="Pedem sua atenção" valor={String(atencao)} detalhe="recusas, propostas e justificativas" destaque={atencao > 0} />
        <Kpi titulo="Eficazes" valor={`${eficazes} de ${medidas.length}`} detalhe="medidas no prazo" />
        <Kpi titulo="Horas reduzidas" valor={horasTxt(reduzidas)} detalhe="nas pessoas das decisões medidas" />
      </div>
      <div className="grid gap-3 lg:grid-cols-4">
        {COLUNAS.map((c) => {
          const itens = lista.filter((d) => c.status.includes(d.status))
          return (
            <section key={c.titulo} aria-label={c.titulo} className="flex flex-col gap-2 rounded-2xl border border-borda bg-fundo p-3">
              <h2 className={`flex justify-between px-1 text-xs font-bold uppercase tracking-wider ${c.cor}`}>{c.titulo}<span className="text-neutro">{itens.length}</span></h2>
              {itens.length === 0 && <p className="px-1 text-xs text-neutro">Nada aqui.</p>}
              {itens.map((d) => <Cartao key={d.id} d={d} />)}
            </section>
          )
        })}
      </div>
    </>
  )
}
