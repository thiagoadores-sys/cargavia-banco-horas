import type { Metadata } from 'next'
import Link from 'next/link'
import { Aviso, Cabecalho, Selo, StatusTxt } from '@/components/fluxo/ui'
import { RespostaDecisao } from '@/components/fluxo/RespostaDecisao'
import { TIPOS, dataCurta, hoje, pctTxt } from '@/lib/fluxo'
import { carregarDecisoes } from '@/lib/decisoes'
import { progresso } from '@/lib/processos'
import { exigir } from '@/lib/perfil'

export const metadata: Metadata = { title: 'Decisões' }

export default async function DecisoesGestor({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams
  const { supabase } = await exigir(['gestor', 'mestre', 'rh'])
  const lista = await carregarDecisoes(supabase)
  const ordem = ['justificar', 'aguardando', 'proposta', 'recusada', 'avaliar', 'execucao', 'escalada', 'concluida', 'cancelada']
  lista.sort((a, b) => ordem.indexOf(a.status) - ordem.indexOf(b.status))
  const pend = lista.filter((d) => d.status === 'aguardando' || d.status === 'justificar').length

  return (
    <>
      <Cabecalho kicker="Decisões da diretoria" titulo={pend ? `${pend} esperam a sua resposta` : 'Nada pendente'} sub="Chegam por notificação. Aceite, proponha outra data ou recuse com justificativa." />
      <div className="mb-4"><Aviso ok={sp.ok === 'justificativa' ? 'Justificativa enviada. A diretoria avalia e você recebe a resposta por notificação.' : undefined} /></div>
      <div className="grid gap-3 lg:grid-cols-2">
        {lista.map((d) => (
          <article key={d.id} className={`rounded-2xl border p-5 ${d.status === 'justificar' ? 'border-ruim/50 bg-ruim/5' : d.status === 'aguardando' ? 'border-laranja/60 bg-laranja/5' : 'border-borda bg-superficie'}`}>
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs"><span className="font-bold text-laranja">{TIPOS[d.tipo]} · {d.setor}</span><span className="flex items-center gap-2"><Selo resultado={d.medicao?.resultado} externo={d.medicao?.externo_aceito} /><StatusTxt status={d.status} /></span></div>
            <h2 className="mt-2 text-lg font-bold">{d.titulo}</h2>
            {d.descricao && <p className="mt-1 text-sm text-suave">{d.descricao}</p>}
            {d.envolvidos.length > 0 && (
              <details className="mt-2 rounded-lg border border-borda bg-superficie-2 px-3 py-2 text-sm" open={d.status === 'aguardando'}>
                <summary className="cursor-pointer font-semibold">{d.envolvidos.length} colaborador(es) nesta decisão · {Math.round(d.envolvidos.reduce((a, x) => a + x.horas, 0)).toLocaleString('pt-BR')} h hoje</summary>
                <ul className="mt-2 grid max-h-64 gap-0.5 overflow-y-auto text-xs sm:grid-cols-2">
                  {d.envolvidos.map((x) => <li key={x.id} className="flex justify-between gap-2"><span>{x.nome}{x.funcao ? <span className="text-suave"> · {x.funcao}</span> : null}</span><span className="tabular-nums text-suave">{Math.round(x.horas).toLocaleString('pt-BR')} h</span></li>)}
                </ul>
              </details>
            )}
            <p className="mt-2 text-xs text-suave">Prazo {dataCurta(d.prazo)} · meta −{Math.round(d.meta_reducao * 100)}%{d.medicao ? ` · medido: ${pctTxt(d.medicao.variacao)}` : ''}</p>
            {d.tipo === 'processos' && ['aguardando', 'execucao'].includes(d.status) && (
              <Link href={`/gestor/decisoes/${d.id}/plano`} className="mt-3 inline-flex min-h-10 items-center rounded-lg bg-[#60A5FA] px-4 text-sm font-bold text-black">
                {d.status === 'aguardando' ? (d.plano_processos ? 'Continuar o plano de revisão →' : 'Montar o plano de revisão →') : `Atualizar andamento do plano (${progresso(d.plano_processos).feitas} de ${progresso(d.plano_processos).total}) →`}
              </Link>
            )}
            {d.tipo === 'processos' && d.plano_processos && (
              <Link href={`/plano-revisao/${d.id}`} className="ml-2 mt-3 inline-flex min-h-10 items-center rounded-lg border border-[#60A5FA] px-4 text-sm font-semibold text-[#93C5FD]">Relatório do plano</Link>
            )}
            {d.tipo === 'processos' && d.status === 'execucao' && d.plano_processos && (
              <p className="mt-2 text-xs">
                Score {d.plano_processos.score ?? '—'} ·{' '}
                {d.plano_processos.resolvido_em ? <strong className="text-bom">resolvido</strong>
                  : d.plano_processos.proxima_avaliacao && d.plano_processos.proxima_avaliacao < hoje() ? <strong className="text-ruim">reavaliação atrasada desde {dataCurta(d.plano_processos.proxima_avaliacao)}</strong>
                  : d.plano_processos.proxima_avaliacao ? <span className="text-suave">próxima reavaliação {dataCurta(d.plano_processos.proxima_avaliacao)}</span> : null}
              </p>
            )}
            {d.status === 'aguardando' && <RespostaDecisao id={d.id} hoje={hoje()} semAceitar={d.tipo === 'processos'} />}
            {d.status === 'justificar' && (
              <Link href={`/gestor/decisoes/${d.id}/justificar`} className="mt-3 inline-flex min-h-10 items-center rounded-lg bg-ruim px-4 text-sm font-bold text-black">
                Justificar até {d.prazo_justificativa ? dataCurta(d.prazo_justificativa) : 'o prazo'} →
              </Link>
            )}
            {d.motivo && <p className="mt-3 text-sm"><strong>Sua recusa:</strong> {d.motivo}{d.resposta ? ` · “${d.resposta}”` : ''}</p>}
            {!d.motivo && d.resposta && d.status !== 'aguardando' && d.tipo !== 'processos' && <p className="mt-3 text-sm text-suave">Sua resposta: “{d.resposta}”</p>}
          </article>
        ))}
      </div>
    </>
  )
}
