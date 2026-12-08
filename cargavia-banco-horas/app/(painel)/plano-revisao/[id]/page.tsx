import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { BotaoImprimirPlano } from '@/components/fluxo/BotaoImprimirPlano'
import { PlanoProcessosVisao } from '@/components/fluxo/PlanoProcessosVisao'
import { carregarDecisoes } from '@/lib/decisoes'
import { STATUS, dataCurta, hoje, horasTxt } from '@/lib/fluxo'
import { exigir } from '@/lib/perfil'
import { STATUS_ACAO, acaoCompleta, diagnosticar, faltaNaAcao, faixaScore, progresso, scoreProblema } from '@/lib/processos'
import { card } from '@/lib/ui'

export const metadata: Metadata = { title: 'Relatório do plano de revisão' }
const brl = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 })

// Relatório do plano de revisão de processos: o gestor e a Presidência leem o mesmo documento
export default async function RelatorioPlano({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const { supabase, perfil } = await exigir(['gestor', 'mestre', 'diretor', 'consultor', 'rh'])
  const [d] = await carregarDecisoes(supabase, { id })
  if (!d || d.tipo !== 'processos' || !d.plano_processos) notFound()
  const p = d.plano_processos
  const dx = diagnosticar(p.ishikawa)
  const sc = scoreProblema(p.ishikawa)
  const ini = p.avaliacoes?.[0]?.score ?? null
  const prog = progresso(p)
  const prioridade1 = dx.ranking.find((r) => r.principal) ?? dx.ranking[0]
  const pendentes = p.acoes.filter((a) => a.o_que.trim() && a.status !== 'feito').sort((a, b) => Number(acaoCompleta(a)) - Number(acaoCompleta(b))).sort((a, b) => (a.prazo || '9').localeCompare(b.prazo || '9'))
  const hj = hoje()
  const voltar = perfil.papel === 'gestor' ? `/gestor/decisoes/${d.id}/plano` : `/decisoes/${d.id}`

  return (
    <div className="space-y-4">
      <div className="nao-imprimir flex flex-wrap items-center justify-between gap-3">
        <Link href={voltar} className="text-sm text-suave hover:text-texto">← {perfil.papel === 'gestor' ? 'Voltar ao plano' : 'Voltar à decisão'}</Link>
        <BotaoImprimirPlano titulo={`${d.titulo} · ${d.setor}`} />
      </div>
      <article className={`${card} folha space-y-6 p-4 sm:p-8`}>
        <header className="border-b border-borda pb-4">
          <p className="text-sm font-bold text-laranja">Cargavia · Relatório do plano de revisão de processos</p>
          <h1 className="mt-1 text-2xl font-bold">{d.setor}</h1>
          <p className="text-sm text-suave">Respondido por: <strong className="text-texto">{(p.enviado_por ?? p.preenchido_por)?.nome ?? d.gestor}</strong>{p.preenchido_por && p.enviado_por && p.preenchido_por.id !== p.enviado_por.id ? ` (começado por ${p.preenchido_por.nome})` : ''}{p.atualizado_por && p.atualizado_por.id !== (p.enviado_por ?? p.preenchido_por)?.id ? ` · última atualização por ${p.atualizado_por.nome}` : ''} · pedido em {dataCurta(d.criado_em.slice(0, 10))} · {p.enviado_em ? `enviado em ${dataCurta(p.enviado_em.slice(0, 10))}` : 'rascunho'} · situação: {STATUS[d.status]?.rotulo ?? d.status}</p>
        </header>

        <section aria-labelledby="t-res" className="grid gap-3">
          <h2 id="t-res" className="text-lg font-bold">Resumo</h2>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {[
              ['Score do problema', `${sc} · ${faixaScore(sc).rotulo}`, ini !== null && ini !== sc ? `começou em ${ini}` : 'média das notas GUT ÷ 125'],
              ['Ações', `${prog.feitas} de ${prog.total} feitas${prog.pendentes ? ` · ${prog.pendentes} pendentes` : ''}`, `${prog.horas.toLocaleString('pt-BR')} h/mês evitadas · ${brl(prog.custo)}`],
              ['Meta', `−${p.meta_pct}% do banco`, `banco no pedido ${horasTxt(d.banco_inicial)} · reavaliar até ${p.reavaliacao ? dataCurta(p.reavaliacao) : '—'}`],
              ['Acompanhamento', p.resolvido_em ? `Resolvido em ${dataCurta(p.resolvido_em)}` : p.proxima_avaliacao ? `Reavaliar em ${dataCurta(p.proxima_avaliacao)}` : '—',
                p.resolvido_em ? 'ciclo encerrado' : p.proxima_avaliacao && p.proxima_avaliacao < hj ? 'reavaliação atrasada' : 'a cada 7 dias até resolver'],
            ].map(([t, v, s]) => (
              <div key={t} className="rounded-xl border border-borda p-3"><p className="text-xs text-suave">{t}</p><p className="text-lg font-bold">{v}</p><p className="text-xs text-suave">{s}</p></div>
            ))}
          </div>
          {prioridade1 && <p className="text-sm"><strong>Causa prioritária:</strong> {prioridade1.texto} ({prioridade1.cat}, nota {prioridade1.nota}).</p>}
          {p.causa_raiz && <p className="text-sm"><strong>Causa raiz:</strong> {p.causa_raiz}</p>}
        </section>

        <section aria-labelledby="t-prox" className="grid gap-2">
          <h2 id="t-prox" className="text-lg font-bold">Próximos passos do gestor</h2>
          {pendentes.length === 0 ? <p className="text-sm text-suave">Todas as ações estão feitas.{p.resolvido_em ? '' : ' Na próxima reavaliação, confira se o problema pode ser dado como resolvido.'}</p> : (
            <ol className="grid gap-1 text-sm">
              {pendentes.map((a, i) => (
                <li key={i} className="flex flex-wrap gap-x-2">
                  <span className="font-semibold">{i + 1}. {a.o_que}</span>
                  <span className="text-suave">· {a.responsavel || 'sem responsável'} · até {a.prazo ? dataCurta(a.prazo) : '—'} · {acaoCompleta(a) ? STATUS_ACAO[a.status] : <strong className="text-alerta">pendente: falta {faltaNaAcao(a).join(', ') || 'detalhar'}</strong>}</span>
                  {a.prazo && a.prazo < hj && <span className="font-semibold text-ruim">· prazo vencido</span>}
                </li>
              ))}
            </ol>
          )}
          {!p.resolvido_em && p.proxima_avaliacao && <p className="text-sm">Reavaliação com a equipe em <strong>{dataCurta(p.proxima_avaliacao)}</strong>: rever as notas GUT das causas e registrar o que mudou.</p>}
        </section>

        <section aria-labelledby="t-det">
          <h2 id="t-det" className="text-lg font-bold">Plano completo</h2>
          <PlanoProcessosVisao p={p} />
        </section>
        <footer className="border-t border-borda pt-3 text-xs text-suave">Gerado em {dataCurta(hj)} · {d.titulo}</footer>
      </article>
    </div>
  )
}
