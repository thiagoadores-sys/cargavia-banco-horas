import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { avaliarDecisao, medir } from '@/app/actions/fluxo'
import { Aviso, Selo, StatusTxt, btnPerigo, btnPrim, btnSec } from '@/components/fluxo/ui'
import { PlanoProcessosVisao } from '@/components/fluxo/PlanoProcessosVisao'
import { TIPOS, dataCurta, dataHora, horasTxt, pctTxt, type Evento } from '@/lib/fluxo'
import { carregarDecisoes } from '@/lib/decisoes'
import { exigir, podeDecidir } from '@/lib/perfil'
import { card } from '@/lib/ui'

export const metadata: Metadata = { title: 'Decisão' }

function Acao({ id, acao, rotulo, estilo }: { id: string; acao: string; rotulo: string; estilo: string }) {
  return (
    <form action={avaliarDecisao}>
      <input type="hidden" name="id" value={id} /><input type="hidden" name="acao" value={acao} />
      <button className={estilo}>{rotulo}</button>
    </form>
  )
}

export default async function DecisaoDetalhe({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { id } = await params
  const sp = await searchParams
  const { supabase, perfil } = await exigir(['mestre', 'diretor', 'consultor'])
  const [d] = await carregarDecisoes(supabase, { id })
  if (!d) notFound()
  const [{ data: ev }, { data: pessoas }] = await Promise.all([
    supabase.from('decisao_eventos').select('*').eq('decisao_id', id).order('quando'),
    d.colaborador_ids.length ? supabase.from('colaboradores').select('id, nome, funcao').in('id', d.colaborador_ids) : Promise.resolve({ data: [] }),
  ])
  const eventos = (ev ?? []) as Evento[]
  const pode = podeDecidir(perfil.papel)
  const v = d.medicao ? d.medicao.variacao : d.variacao_atual
  const alvo = d.banco_inicial * (1 - d.meta_reducao)

  return (
    <>
      <Link href="/decisoes" className="text-sm text-suave hover:text-texto">← Plano de ação</Link>
      <div className="mt-3 mb-4"><Aviso erro={sp.erro} ok={sp.ok === 'criada' ? 'Decisão criada e enviada ao gestor por notificação.' : sp.ok ? 'Feito.' : sp.medidas ? `Medida com a base mais recente.` : undefined} /></div>
      <div className="grid gap-5 lg:grid-cols-[1.4fr_1fr]">
        <section className={`${card} p-4 sm:p-6`}>
          <div className="flex flex-wrap items-center gap-3"><span className="text-xs font-bold uppercase tracking-widest text-laranja">{TIPOS[d.tipo]}</span><StatusTxt status={d.status} /><Selo resultado={d.medicao?.resultado} externo={d.medicao?.externo_aceito} /></div>
          <h1 className="mt-2 text-2xl font-bold">{d.titulo}</h1>
          <p className="mt-1 text-sm text-suave">{d.setor} · gestor: {d.gestor} · prazo {dataCurta(d.prazo)} · enviada por {d.criador}</p>
          {d.descricao && <p className="mt-3 text-sm">{d.descricao}</p>}
          <div className="mt-5 grid gap-3 sm:grid-cols-4">
            {[['Banco no início', horasTxt(d.banco_inicial)], ['Meta', `−${Math.round(d.meta_reducao * 100)}% (${horasTxt(alvo)})`],
              [d.medicao ? 'Banco na medição' : 'Banco agora', horasTxt(d.medicao ? d.medicao.banco_final : d.banco_atual)], ['Variação', v === 0 ? '—' : pctTxt(v)]].map(([r, val], i) => (
              <div key={r} className="rounded-xl bg-superficie-2 p-3"><p className="text-xs text-suave">{r}</p><p className={`text-lg font-bold ${i === 3 ? (v > 0 ? 'text-ruim' : v < 0 ? 'text-bom' : '') : ''}`}>{val}</p></div>
            ))}
          </div>
          {(d.motivo || d.resposta) && (
            <div className="mt-5 rounded-xl border border-laranja/40 bg-laranja/5 p-4 text-sm">
              <p className="text-xs font-bold uppercase tracking-wider text-laranja">Resposta do gestor</p>
              {d.motivo && <p className="mt-1"><strong>Motivo da recusa:</strong> {d.motivo}</p>}
              {d.resposta && <p className="mt-1">“{d.resposta}”</p>}
              {d.nova_data && <p className="mt-1"><strong>Data proposta:</strong> {dataCurta(d.nova_data)}</p>}
            </div>
          )}
          {d.tipo === 'processos' && d.plano_processos && <p className="mt-4"><Link href={`/plano-revisao/${d.id}`} className="inline-flex min-h-10 items-center rounded-lg border border-laranja px-4 text-sm font-semibold text-laranja">Abrir relatório do plano (imprimir / PDF)</Link></p>}
          {d.tipo === 'processos' && (d.plano_processos ? <PlanoProcessosVisao p={d.plano_processos} /> : (
            <p className="mt-5 rounded-xl border border-borda p-4 text-sm text-suave">O gestor ainda não enviou o plano de revisão. Ele recebe um roteiro de diagnóstico, monta as ações com responsável e prazo e o plano aparece aqui.</p>
          ))}
          {d.justificativa && (
            <div className="mt-4 rounded-xl border border-laranja/40 bg-laranja/5 p-4 text-sm">
              <p className="text-xs font-bold uppercase tracking-wider text-laranja">Justificativa do gestor</p>
              <p className="mt-1"><strong>Motivos:</strong> {d.justificativa.motivos.join(', ')}</p>
              {d.justificativa.texto && <p className="mt-1">“{d.justificativa.texto}”</p>}
              <p className="mt-1"><strong>Novo plano:</strong> {d.justificativa.plano.join(', ')}{d.justificativa.novo_prazo ? ` · novo prazo ${dataCurta(d.justificativa.novo_prazo)}` : ''}</p>
            </div>
          )}
          {pode && (
            <div className="mt-5 flex flex-wrap gap-2 border-t border-borda pt-5">
              {d.status === 'proposta' && <><Acao id={id} acao="aceitar_proposta" rotulo="Aceitar a nova data" estilo={btnPrim} /><Acao id={id} acao="manter" rotulo="Manter o prazo original" estilo={btnSec} /></>}
              {d.status === 'recusada' && <><Acao id={id} acao="aceitar_recusa" rotulo={d.nova_data ? 'Aceitar a recusa e começar na data proposta' : 'Aceitar a recusa (cancelar)'} estilo={btnPrim} /><Acao id={id} acao="manter" rotulo="Manter a decisão" estilo={btnSec} /><Acao id={id} acao="escalar" rotulo="Escalar ao diretor" estilo={btnPerigo} /></>}
              {d.status === 'avaliar' && <><Acao id={id} acao="aceitar_justificativa" rotulo="Aceitar e abrir novo prazo" estilo={btnPrim} /><Acao id={id} acao="escalar" rotulo="Recusar e escalar ao diretor" estilo={btnPerigo} /></>}
              {d.status === 'justificar' && <Acao id={id} acao="escalar" rotulo="Escalar ao diretor" estilo={btnPerigo} />}
              {d.status === 'execucao' && (
                <form action={medir}><input type="hidden" name="id" value={id} /><button className={btnSec} title="Mede agora com a base semanal mais recente, sem esperar o prazo">Medir agora (teste)</button></form>
              )}
              {!['concluida', 'cancelada'].includes(d.status) && <Acao id={id} acao="concluir" rotulo="Marcar como concluída" estilo={btnSec} />}
            </div>
          )}
        </section>
        <div className="grid content-start gap-5">
          <section className={`${card} p-4 sm:p-5`}>
            <h2 className="mb-3 font-semibold">Linha do tempo</h2>
            <ol className="grid gap-3">
              {eventos.map((e, i) => (
                <li key={e.id} className="flex gap-3">
                  <span aria-hidden="true" className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full ${i === eventos.length - 1 ? 'bg-laranja' : 'bg-neutro'}`} />
                  <div><p className="text-sm font-semibold first-letter:uppercase">{e.tipo.replace('_', ' ')}</p><p className="text-xs text-suave">{e.texto} · {dataHora(e.quando)}</p></div>
                </li>
              ))}
            </ol>
          </section>
          <section className={`${card} p-4 sm:p-5`}>
            <h2 className="mb-3 font-semibold">Pessoas da decisão</h2>
            {(pessoas ?? []).length === 0 ? <p className="text-sm text-suave">O setor inteiro.</p> : (
              <ul className="grid gap-1 text-sm">{(pessoas ?? []).map((p) => <li key={p.id}>{p.nome} <span className="text-xs text-suave">· {p.funcao}</span></li>)}</ul>
            )}
          </section>
        </div>
      </div>
    </>
  )
}
