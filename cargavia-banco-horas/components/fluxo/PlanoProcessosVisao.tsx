import { CATEGORIAS_6M, ROTEIRO, acaoCompleta, diagnosticar, faixaGut, faixaScore, notaGut, scoreProblema, STATUS_ACAO, progresso, type PlanoProcessos } from '@/lib/processos'
import { dataCurta } from '@/lib/fluxo'

const brl = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 })

// Espinha de peixe: 3 categorias em cima, 3 embaixo, espinha central apontando para o problema
function Espinha({ p }: { p: PlanoProcessos }) {
  const ish = p.ishikawa ?? {}
  const cat = (c: (typeof CATEGORIAS_6M)[number]) => (
    <div key={c.id} className="rounded-lg border border-borda bg-superficie-2 p-2">
      <p className="text-xs font-bold">{c.titulo}</p>
      <ul className="mt-1 grid gap-0.5 text-[11px]">
        {(ish[c.id] ?? []).length === 0 && <li className="text-neutro">—</li>}
        {(ish[c.id] ?? []).map((x, i) => <li key={i} className={x.principal ? 'font-semibold text-laranja' : 'text-suave'}>{x.principal ? '★ ' : '• '}{x.texto}<span className={`ml-1 ${faixaGut(notaGut(x)).cor}`}>({notaGut(x)})</span></li>)}
      </ul>
    </div>
  )
  return (
    <div className="grid gap-2 md:grid-cols-[1fr_auto]" role="figure" aria-label="Diagrama de espinha de peixe">
      <div className="grid gap-2">
        <div className="grid gap-2 sm:grid-cols-3">{CATEGORIAS_6M.slice(0, 3).map(cat)}</div>
        <div aria-hidden="true" className="relative h-3"><div className="absolute inset-x-0 top-1/2 h-0.5 -translate-y-1/2 bg-[#60A5FA]" /><div className="absolute right-0 top-1/2 h-0 w-0 -translate-y-1/2 border-y-[6px] border-l-[10px] border-y-transparent border-l-[#60A5FA]" /></div>
        <div className="grid gap-2 sm:grid-cols-3">{CATEGORIAS_6M.slice(3).map(cat)}</div>
      </div>
      <div className="flex items-center"><div className="rounded-lg border border-[#60A5FA] bg-[#60A5FA]/10 p-3 text-xs md:w-48"><p className="font-bold text-[#93C5FD]">Problema</p><p className="mt-1">{p.problema?.descricao || '—'}</p></div></div>
    </div>
  )
}

// Leitura do plano de revisão (Presidência)
export function PlanoProcessosVisao({ p }: { p: PlanoProcessos }) {
  const prog = progresso(p)
  const problemas = ROTEIRO.map((r, i) => ({ r, d: p.diagnostico[i] })).filter((x) => x.d?.problema)
  const porques = (p.porques ?? []).filter((x) => x.trim())
  const dx = diagnosticar(p.ishikawa)
  const sec = 'grid gap-2'
  const h = 'font-semibold'
  return (
    <div className="mt-5 grid gap-5 rounded-xl border border-[#60A5FA]/40 bg-[#60A5FA]/5 p-4 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs font-bold uppercase tracking-wider text-[#93C5FD]">Plano de revisão do gestor</p>
        <p className="text-xs text-suave">{p.enviado_em ? `Enviado em ${dataCurta(p.enviado_em.slice(0, 10))}` : 'Rascunho'}{p.enviado_por ? ` por ${p.enviado_por.nome}` : ''}{p.atualizado_em ? ` · atualizado em ${dataCurta(p.atualizado_em.slice(0, 10))}` : ''}{p.atualizado_por ? ` por ${p.atualizado_por.nome}` : ''}</p>
        {(p.preenchido_por || p.enviado_por) && <p className="text-sm">Respondido por: <strong>{(p.enviado_por ?? p.preenchido_por)!.nome}</strong>{p.preenchido_por && p.enviado_por && p.preenchido_por.id !== p.enviado_por.id ? ` · começado por ${p.preenchido_por.nome}` : ''}</p>}
      </div>
      {(() => {
        const sc = scoreProblema(p.ishikawa), av = p.avaliacoes ?? []
        return (
          <div className="grid gap-2 rounded-lg border border-borda bg-superficie-2 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm">Score do problema: <strong className={`text-xl ${faixaScore(sc).cor}`}>{sc}</strong> <span className={faixaScore(sc).cor}>· {faixaScore(sc).rotulo}</span>
                {av.length > 1 && <span className="text-xs text-suave"> · começou em {av[0].score}</span>}</p>
              <p className="text-xs">{p.resolvido_em ? <strong className="text-bom">✔ Resolvido em {dataCurta(p.resolvido_em)}</strong> : p.proxima_avaliacao ? `Próxima reavaliação: ${dataCurta(p.proxima_avaliacao)}` : 'Reavaliação começa após o envio'}</p>
            </div>
            {av.length > 0 && (
              <div className="flex items-end gap-1" role="img" aria-label={`Score nas avaliações: ${av.map((x) => x.score).join(', ')}`}>
                {av.map((x, k) => (
                  <div key={k} className="flex flex-1 flex-col items-center gap-0.5">
                    <span className="text-[10px] tabular-nums">{x.score}</span>
                    <span className={`w-full max-w-10 rounded-t ${x.score >= 50 ? 'bg-ruim' : x.score >= 25 ? 'bg-alerta' : 'bg-bom'}`} style={{ height: `${Math.max(4, x.score * 0.6)}px` }} />
                    <span className="text-[10px] text-suave">{x.data.slice(8, 10)}/{x.data.slice(5, 7)}</span>
                  </div>
                ))}
              </div>
            )}
            {av.length > 0 && <p className="text-xs text-suave">Última avaliação: {av.at(-1)!.comentario}{av.at(-1)!.por ? ` · por ${av.at(-1)!.por}` : ''}</p>}
          </div>
        )
      })()}
      <div className="grid gap-2 sm:grid-cols-4">
        {[['Andamento', `${prog.feitas} de ${prog.total} ações${prog.pendentes ? ` · ${prog.pendentes} pendentes` : ''}`], ['Horas/mês evitadas', `${prog.horas.toLocaleString('pt-BR')} h`], ['Investimento', brl(prog.custo)], ['Meta', `−${p.meta_pct}% até ${p.reavaliacao ? dataCurta(p.reavaliacao) : '—'}`]].map(([t, v]) => (
          <div key={t} className="rounded-lg bg-superficie-2 p-2"><p className="text-[11px] text-suave">{t}</p><p className="font-bold">{v}</p></div>
        ))}
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-superficie-2" role="progressbar" aria-valuenow={Math.round(prog.pct * 100)} aria-valuemin={0} aria-valuemax={100} aria-label="Ações concluídas">
        <div className="h-full bg-bom" style={{ width: `${prog.pct * 100}%` }} />
      </div>
      {p.problema && (
        <div className={sec}><p className={h}>Problema</p>
          <p>{p.problema.descricao}</p>
          <p className="text-xs text-suave">{[p.problema.onde && `Onde: ${p.problema.onde}`, p.problema.quando && `Quando: ${p.problema.quando}`, p.problema.impacto && `Impacto: ${p.problema.impacto}`].filter(Boolean).join(' · ')}</p>
        </div>
      )}
      <div className={sec}><p className={h}>Checklist: {problemas.length} de 6 pontos com problema</p>
        {problemas.length === 0 ? <p className="text-suave">Nenhum ponto com problema.</p> : (
          <ul className="grid gap-1">{problemas.map(({ r, d }) => <li key={r.id}><strong>{r.titulo}:</strong> <span className="text-suave">{d.obs || 'sem descrição'}</span></li>)}</ul>
        )}
      </div>
      {p.ishikawa && <div className={sec}><p className={h}>Espinha de peixe (6M) · nota GUT entre parênteses</p><Espinha p={p} /></div>}
      {dx.ranking.length > 0 && (
        <div className={sec}><p className={h}>Diagnóstico</p>
          <p className="text-xs">{dx.texto}</p>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="text-left text-suave"><tr><th className="py-1 pr-2">#</th><th className="pr-2">Causa</th><th className="pr-2">Categoria</th><th className="pr-2">G × U × T</th><th className="pr-2">Nota</th><th>Prioridade</th></tr></thead>
              <tbody>{dx.ranking.slice(0, 10).map((r, i) => (
                <tr key={r.cat + r.texto} className="border-t border-borda">
                  <td className="py-1 pr-2">{i + 1}</td><td className="pr-2">{r.principal ? '★ ' : ''}{r.texto}{dx.pareto.includes(r) ? <span className="ml-1 text-[#93C5FD]">· Pareto</span> : null}</td>
                  <td className="pr-2">{r.cat}</td><td className="pr-2 tabular-nums">{r.g ?? '–'} × {r.u ?? 3} × {r.t ?? 3}</td>
                  <td className="pr-2 font-bold tabular-nums">{r.nota}</td><td className={`font-semibold ${faixaGut(r.nota).cor}`}>{faixaGut(r.nota).rotulo}</td>
                </tr>))}</tbody>
            </table>
          </div>
        </div>
      )}
      {(porques.length > 0 || p.causa_raiz) && (
        <div className={sec}><p className={h}>Cinco porquês</p>
          <ol className="grid gap-1 text-xs">{porques.map((q, i) => <li key={i}><span className="text-suave">{i + 1}º por quê:</span> {q}</li>)}</ol>
          {p.causa_raiz && <p className="rounded-lg border border-laranja/40 bg-laranja/10 p-2"><strong>Causa raiz:</strong> {p.causa_raiz}</p>}
        </div>
      )}
      <div className={sec}><p className={h}>Plano de ação (5W2H)</p>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="text-left text-suave"><tr><th className="py-1 pr-2">O quê</th><th className="pr-2">Por quê</th><th className="pr-2">Onde</th><th className="pr-2">Quem</th><th className="pr-2">Quando</th><th className="pr-2">Como</th><th className="pr-2">Quanto</th><th className="pr-2">h/mês</th><th>Andamento</th></tr></thead>
            <tbody>{p.acoes.map((a, i) => (
              <tr key={i} className="border-t border-borda align-top">
                <td className="py-1 pr-2 font-semibold">{a.o_que}<span className="block font-normal text-suave">{a.tipo}</span>{a.de && (a.demandas ?? []).length > 0 ? (a.demandas ?? []).map((d, k) => <span key={k} className="block font-normal">{a.de!.nome} → {d.para?.nome ?? '—'} <span className="text-bom">{d.para ? `${Math.round(d.para.horas)} h` : ''}</span>{d.texto ? ` · ${d.texto}` : ''}{d.para && d.para.funcao !== a.de!.funcao ? <span className="text-alerta"> · com treinamento</span> : null}</span>)
                  : a.de && a.para && <span className="block font-normal">{a.de.nome} <span className="text-ruim">{Math.round(a.de.horas)} h</span> → {a.para.nome} <span className="text-bom">{Math.round(a.para.horas)} h</span></span>}</td><td className="pr-2">{a.por_que || '—'}</td><td className="pr-2">{a.onde || '—'}</td>
                <td className="pr-2">{a.responsavel}</td><td className="pr-2">{a.prazo ? dataCurta(a.prazo) : '—'}</td><td className="pr-2">{a.como || '—'}</td>
                <td className="pr-2">{a.custo ? brl(a.custo) : '—'}</td><td className="pr-2">{a.horas_mes || '—'}</td>
                <td className={!acaoCompleta(a) ? 'font-semibold text-alerta' : a.status === 'feito' ? 'text-bom' : a.status === 'andamento' ? 'text-alerta' : 'text-suave'}>{acaoCompleta(a) ? STATUS_ACAO[a.status] : 'Pendente de detalhamento'}{a.atualizado_por && <span className="block text-[10px] font-normal text-suave">por {a.atualizado_por}</span>}</td>
              </tr>))}</tbody>
          </table>
        </div>
      </div>
      {(p.redistribuicoes ?? []).length > 0 && (
        <div className={sec}><p className={h}>Redistribuição de tarefas</p>
          <ul className="grid gap-1 text-xs">
            {(p.redistribuicoes ?? []).map((r, i) => (
              <li key={i}><strong>{r.de_nome || '—'}</strong> <span className="text-ruim">{Math.round(r.de_horas)} h</span> → <strong>{r.para_nome || '—'}</strong> <span className="text-bom">{Math.round(r.para_horas)} h</span>
                {r.tarefa ? ` · ${r.tarefa}` : ''}{r.inicio ? ` · a partir de ${dataCurta(r.inicio)}` : ''}{r.treino ? ' · com treinamento' : ''}</li>
            ))}
          </ul>
        </div>
      )}
      {p.redistribuicao && <p><strong>{(p.redistribuicoes ?? []).length ? 'Observações da redistribuição' : 'Redistribuição'}:</strong> {p.redistribuicao}</p>}
      {(p.apoio.length > 0 || p.apoio_obs) && <p><strong>Apoio necessário:</strong> {p.apoio.join(', ')}{p.apoio_obs ? ` · ${p.apoio_obs}` : ''}</p>}
      {p.indicadores && <p><strong>Como vamos medir:</strong> {p.indicadores}</p>}
      {p.riscos && <p><strong>Riscos:</strong> {p.riscos}</p>}
    </div>
  )
}
