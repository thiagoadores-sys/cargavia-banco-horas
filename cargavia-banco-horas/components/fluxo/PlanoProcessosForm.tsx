'use client'
import { memo, useActionState, useCallback, useDeferredValue, useMemo, useState, useTransition } from 'react'
import { reavaliarPlano, salvarPlanoProcessos, type Retorno } from '@/app/actions/fluxo'
import { APOIOS, CATEGORIAS_6M, CONCENTRACAO, GUIAS, GUT, ROTEIRO, acaoCompleta, diagnosticar, faixaGut, faixaScore, faltaNaAcao, notaGut, opcoesAcao, permiteRedistribuir, scoreProblema, STATUS_ACAO, TIPOS_ACAO, ishikawaVazio, progresso, type AcaoPlano, type Causa, type Pessoa, type PlanoProcessos } from '@/lib/processos'
import { campo } from '@/lib/ui'

const b = 'inline-flex min-h-10 items-center justify-center rounded-lg px-4 text-sm font-semibold disabled:opacity-50'
const acaoVazia = (prazo: string): AcaoPlano => ({ o_que: '', tipo: TIPOS_ACAO[0], responsavel: '', prazo, horas_mes: 0, status: 'a_fazer', por_que: '', onde: '', como: '', custo: 0, de: null, para: null })
// Quadro de perguntas que guiam o gestor em cada etapa
function Guia({ itens }: { itens: readonly string[] }) {
  return (
    <details open className="rounded-xl border border-[#60A5FA]/30 bg-[#60A5FA]/5 px-3 py-2 text-xs">
      <summary className="cursor-pointer font-semibold text-[#93C5FD]">Perguntas para guiar</summary>
      <ul className="mt-1 grid gap-0.5 text-texto/85">{itens.map((q) => <li key={q}>• {q}</li>)}</ul>
    </details>
  )
}
// Um grupo dos 6M. Memorizado: marcar uma causa redesenha só o grupo clicado, e não o formulário inteiro
type Cat = (typeof CATEGORIAS_6M)[number]
const Categoria = memo(function Categoria({ c, l, alternar, mudar, addCausa }: {
  c: Cat; l: Causa[]; alternar: (cat: string, texto: string) => void; mudar: (cat: string, texto: string, v: Partial<Causa>) => void; addCausa: (cat: string, texto: string) => void
}) {
  const [nova, setNova] = useState('')
  const somar = () => { if (nova.trim()) { addCausa(c.id, nova.trim()); setNova('') } }
  const outras = l.filter((x) => !c.perguntas.some((g) => g.causa === x.texto))
            const linha = (texto: string, pergunta: string | null) => {
              const sel = l.find((x) => x.texto === texto)
              return (
                <li key={texto} className={`grid gap-1 rounded-lg px-2 py-1.5 ${sel ? (sel.principal ? 'bg-laranja/15' : 'bg-superficie') : ''}`}>
                  <label className="flex items-start gap-2 text-xs">
                    <input type="checkbox" checked={!!sel} onChange={() => alternar(c.id, texto)} className="mt-0.5 accent-[var(--cor-laranja)]" />
                    <span><span className={sel ? 'font-semibold' : ''}>{texto}</span>{pergunta && <span className="block text-[11px] text-suave">{pergunta}</span>}</span>
                  </label>
                  {sel && (
                    <div className="flex flex-wrap items-center gap-2 pl-6 text-[11px]">
                      {(Object.keys(GUT) as (keyof typeof GUT)[]).map((k) => (
                        <label key={k} title={GUT[k].ajuda} className="flex items-center gap-1 text-suave">{GUT[k].rotulo}
                          <select value={sel[k] ?? (k === 'g' ? { alto: 5, medio: 3, baixo: 1 }[sel.impacto ?? 'medio'] : 3)} onChange={(e) => mudar(c.id, texto, { [k]: Number(e.target.value) })}
                            aria-label={`${GUT[k].rotulo} de ${texto}: ${GUT[k].ajuda}`} className="rounded border border-borda bg-fundo px-1 py-0.5 text-texto">
                            {[1, 2, 3, 4, 5].map((n) => <option key={n}>{n}</option>)}
                          </select>
                        </label>
                      ))}
                      <span className={`font-bold ${faixaGut(notaGut(sel)).cor}`}>nota {notaGut(sel)} · {faixaGut(notaGut(sel)).rotulo}</span>
                      <button type="button" aria-pressed={sel.principal} onClick={() => mudar(c.id, texto, { principal: !sel.principal })}
                        className={`rounded-full border px-2 py-0.5 ${sel.principal ? 'border-laranja text-laranja' : 'border-borda text-suave'}`}>★ principal</button>
                    </div>
                  )}
                </li>
              )
            }
            return (
              <fieldset key={c.id} className="grid content-start gap-2 rounded-xl border border-borda bg-superficie-2 p-3">
                <legend className="px-1 text-sm font-semibold">{c.titulo} <span className="font-normal text-suave">· {c.guia}{l.length ? ` · ${l.length} marcada(s)` : ''}</span></legend>
                <ul className="grid gap-0.5">
                  {c.perguntas.map((g) => linha(g.causa, g.q))}
                  {outras.map((x) => linha(x.texto, null))}
                </ul>
                <div className="flex gap-2">
                  <input value={nova} onChange={(e) => setNova(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); somar() } }}
                    aria-label={`Outra causa em ${c.titulo}`} placeholder="Outra causa, com as palavras da equipe" className={`${campo} flex-1 py-1.5 text-xs`} />
                  <button type="button" onClick={somar} className="rounded-lg border border-borda px-3 text-xs hover:border-laranja">+</button>
                </div>
              </fieldset>
            )
})
const VAZIO: Causa[] = []
const brl = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 })

// Plano de revisão de processos:
// problema → checklist (6 pontos) → espinha de peixe (6M) → 5 porquês e causa raiz → ações 5W2H → redistribuição → apoio → indicadores, riscos e meta
type Membro = { id: number; nome: string; funcao: string; horas: number }
export function PlanoProcessosForm({ id, inicial, pedidos, pessoas, equipe, metaSugerida, prazo, hoje, enviado, contexto }: {
  id: string; inicial: PlanoProcessos | null; pedidos: string[]; pessoas: { nome: string; funcao: string; horas: number }[]; equipe: Membro[]
  metaSugerida: number; prazo: string; hoje: string; enviado: boolean; contexto: string
}) {
  const [p, setP] = useState<PlanoProcessos>(() => {
    const base: PlanoProcessos = {
      problema: { descricao: contexto, onde: '', quando: '', impacto: '' },
      diagnostico: ROTEIRO.map((r) => ({ id: r.id, verificado: false, problema: false, obs: '' })),
      ishikawa: ishikawaVazio(), porques: ['', '', '', '', ''], causa_raiz: '',
      acoes: [acaoVazia(prazo)], redistribuicao: '', apoio: [], apoio_obs: '', indicadores: '', riscos: '',
      meta_pct: Math.round(metaSugerida * 100), reavaliacao: prazo,
    }
    return inicial ? { ...base, ...inicial, ishikawa: { ...ishikawaVazio(), ...(inicial.ishikawa ?? {}) }, porques: inicial.porques ?? base.porques,
      problema: inicial.problema ?? base.problema, acoes: inicial.acoes.map((a) => ({ ...acaoVazia(prazo), ...a })) } : base
  })
  const [estado, acao, pend] = useActionState<Retorno, FormData>(salvarPlanoProcessos, null)
  const [coment, setComent] = useState('')
  const [resolvido, setResolvido] = useState(false)
  const [resReav, setResReav] = useState<Retorno>(null)
  const [pendReav, iniciarReav] = useTransition()
  const set = (v: Partial<PlanoProcessos>) => setP((x) => ({ ...x, ...v }))
  const diag = (i: number, v: Partial<PlanoProcessos['diagnostico'][number]>) => set({ diagnostico: p.diagnostico.map((d, j) => (j === i ? { ...d, ...v } : d)) })
  const ac = (i: number, v: Partial<AcaoPlano>) => set({ acoes: p.acoes.map((a, j) => (j === i ? { ...a, ...v } : a)) })
  const ish = p.ishikawa ?? ishikawaVazio()
  // Funções estáveis (não mudam a cada clique), para os grupos memorizados não redesenharem à toa
  const mexer = useCallback((cat: string, f: (l: Causa[]) => Causa[]) =>
    setP((x) => { const i = x.ishikawa ?? ishikawaVazio(); return { ...x, ishikawa: { ...i, [cat]: f(i[cat] ?? []) } } }), [])
  const addCausa = useCallback((cat: string, t: string) => mexer(cat, (l) => l.some((x) => x.texto === t) ? l : [...l, { texto: t, principal: false, outra: true, g: 3, u: 3, t: 3 }]), [mexer])
  const alternar = useCallback((cat: string, texto: string) =>
    mexer(cat, (l) => l.some((x) => x.texto === texto) ? l.filter((x) => x.texto !== texto) : [...l, { texto, principal: false, g: 3, u: 3, t: 3 }]), [mexer])
  const mudar = useCallback((cat: string, texto: string, v: Partial<Causa>) => mexer(cat, (l) => l.map((x) => (x.texto === texto ? { ...x, ...v } : x))), [mexer])
  // Diagnóstico, ranking e ações sugeridas recalculam logo depois do clique, sem segurar a marcação
  const ishD = useDeferredValue(ish)
  const dx = useMemo(() => diagnosticar(ishD), [ishD])
  const causas = dx.ranking.map((r) => ({ ...r })).sort((a, b) => Number(b.principal) - Number(a.principal) || b.nota - a.nota)
  const altos = causas.filter((c) => c.nota >= 27).length
  const prioritaria = dx.ranking.find((r) => r.principal) ?? dx.ranking[0]
  const principais = causas.filter((c) => c.principal)
  const verificados = p.diagnostico.filter((d) => d.verificado).length
  const prog = progresso(p)
  const passo = 'grid gap-3 rounded-2xl border border-borda bg-superficie p-4'
  const tit = 'text-sm font-bold'
  const pr = p.problema ?? { descricao: '', onde: '', quando: '', impacto: '' }
  const rot = (m: Membro) => `${m.nome} · ${m.funcao} · ${Math.round(m.horas)} h`
  const score = useMemo(() => scoreProblema(ishD), [ishD])
  const temAcao = (cat: string, texto: string, acao: string) => p.acoes.some((a) => a.o_que === acao && a.por_que === `${cat}: ${texto}`)
  const marcarAcao = (cat: string, texto: string, o: { acao: string; tipo: string }) => {
    const por = `${cat}: ${texto}`
    if (temAcao(cat, texto, o.acao)) set({ acoes: p.acoes.filter((a) => !(a.o_que === o.acao && a.por_que === por)) })
    else set({ acoes: [...p.acoes.filter((a) => a.o_que.trim()), { ...acaoVazia(prazo), o_que: o.acao, tipo: o.tipo, por_que: por, demandas: o.tipo === 'Redistribuir tarefa' ? [{ texto: '', para: null }] : [] }] })
  }
  const porquesResp = (p.porques ?? []).filter((x) => x.trim()).length
  const causasSemAcao = dx.ranking.filter((r) => !p.acoes.some((a) => a.o_que.trim() && a.por_que === `${r.cat}: ${r.texto}`))
  const completas = p.acoes.filter((a) => a.o_que.trim() && acaoCompleta(a)).length
  const regras = [
    { ok: causas.length >= 1, txt: 'ao menos 1 causa na espinha de peixe' },
    { ok: porquesResp >= 3, txt: `ao menos 3 dos 5 porquês (${porquesResp} respondidos)` },
    { ok: causas.length > 0 && causasSemAcao.length === 0, txt: `1 ação marcada para cada causa${causasSemAcao.length ? ` (faltam ${causasSemAcao.length})` : ''}` },
    { ok: completas >= 1, txt: 'ao menos 1 ação preenchida (quem e quando)' },
    { ok: p.meta_pct > 0 && !!p.reavaliacao, txt: 'meta e data de reavaliação' },
  ]
  const nCheck = regras.filter((r) => r.ok).length

  return (
    <form action={acao} className="grid gap-4">
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="plano" value={JSON.stringify(p)} />
      {enviado && (() => {
        const av = p.avaliacoes ?? []
        const prox = p.proxima_avaliacao ?? null
        const atraso = prox ? Math.round((new Date(hoje + 'T12:00:00').getTime() - new Date(prox + 'T12:00:00').getTime()) / 864e5) : 0
        const scoreAnt = av.at(-1)?.score ?? null
        return (
          <section className="grid gap-3 rounded-2xl border border-[#60A5FA]/50 bg-[#60A5FA]/5 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-[#93C5FD]">Reavaliação semanal</h2>
              {p.resolvido_em ? <span className="rounded-full bg-bom/15 px-3 py-1 text-xs font-bold text-bom">✔ Resolvido em {p.resolvido_em.split('-').reverse().join('/')}</span>
                : prox && <span className={`rounded-full px-3 py-1 text-xs font-bold ${atraso > 0 ? 'bg-ruim/15 text-ruim' : atraso === 0 ? 'bg-alerta/15 text-alerta' : 'bg-superficie-2 text-suave'}`}>
                  {atraso > 0 ? `Atrasada há ${atraso} dia(s)` : atraso === 0 ? 'Reavaliar hoje' : `Próxima em ${prox.split('-').reverse().join('/')}`}</span>}
            </div>
            <p className="text-xs text-suave">A cada 7 dias, reveja com a equipe as notas GUT das causas (no passo 1) e registre aqui. O ciclo segue até o problema ser resolvido: score abaixo de 25 ou todas as ações feitas.</p>
            {av.length > 0 && (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="text-left text-suave"><tr><th className="py-1 pr-2">Data</th><th className="pr-2">Score</th><th className="pr-2">Banco do setor</th><th>O que mudou</th></tr></thead>
                  <tbody>{av.map((x, k) => (
                    <tr key={k} className="border-t border-borda"><td className="py-1 pr-2">{x.data.split('-').reverse().join('/')}</td>
                      <td className={`pr-2 font-bold ${faixaScore(x.score).cor}`}>{x.score}{k > 0 ? <span className="ml-1 font-normal text-suave">({x.score - av[k - 1].score >= 0 ? '+' : ''}{x.score - av[k - 1].score})</span> : null}</td>
                      <td className="pr-2 tabular-nums">{x.banco === null ? '—' : `${Math.round(x.banco).toLocaleString('pt-BR')} h`}</td><td>{x.comentario}{x.por ? <span className="text-suave"> · {x.por}</span> : null}{x.resolvido ? ' · ✔ resolvido' : ''}</td></tr>
                  ))}</tbody>
                </table>
              </div>
            )}
            {!p.resolvido_em && (
              <div className="grid gap-2">
                <p className="text-xs">Score com as notas atuais: <strong className={`text-base ${faixaScore(score).cor}`}>{score}</strong> <span className={faixaScore(score).cor}>· {faixaScore(score).rotulo}</span>
                  {scoreAnt !== null && <span className="text-suave"> · última avaliação {scoreAnt}</span>}</p>
                <textarea value={coment} onChange={(e) => setComent(e.target.value)} rows={2} aria-label="O que mudou desde a última avaliação"
                  placeholder="O que mudou desde a última avaliação? Ex.: backup treinado, fechamento antecipado em 2 dias" className={campo} />
                <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={resolvido} onChange={(e) => setResolvido(e.target.checked)} className="accent-[var(--cor-laranja)]" />
                  O problema está resolvido (score abaixo de 25 ou todas as ações feitas)</label>
                <div className="flex flex-wrap items-center gap-2">
                  <button type="button" disabled={pendReav || !coment.trim()} onClick={() => iniciarReav(async () => { const r = await reavaliarPlano(id, p.ishikawa ?? {}, coment, resolvido); setResReav(r); if (r?.ok) { setComent(''); setResolvido(false) } })}
                    className={`${b} bg-[#60A5FA] text-black`}>{pendReav ? 'Registrando…' : resolvido ? 'Registrar e encerrar' : 'Registrar reavaliação'}</button>
                  {resReav?.ok && <p role="status" className="text-xs font-semibold text-bom">✔ {resReav.ok}</p>}
                  {resReav?.erro && <p role="alert" className="text-xs text-ruim">⚠ {resReav.erro}</p>}
                </div>
              </div>
            )}
          </section>
        )
      })()}
      {!enviado && (
        <div className="grid gap-1 rounded-xl border border-borda bg-superficie p-3 text-xs">
          <p>Para enviar: <strong className={nCheck === regras.length ? 'text-bom' : 'text-texto'}>{nCheck} de {regras.length} requisitos</strong> · Score do problema: <strong className={faixaScore(score).cor}>{score} · {faixaScore(score).rotulo}</strong></p>
          <ul className="flex flex-wrap gap-x-4 gap-y-1">{regras.map((r) => <li key={r.txt} className={r.ok ? 'text-bom' : 'text-suave'}>{r.ok ? '✔' : '○'} {r.txt}</li>)}</ul>
          {prog.pendentes > 0 && <p className="text-alerta">{prog.pendentes} ação(ões) ficarão pendentes de detalhamento: dá para enviar e completar depois.</p>}
        </div>
      )}

      <section className={passo}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className={tit}>1. Espinha de peixe (Ishikawa · 6M)</h2>
          <span className="text-xs text-suave">{causas.length} causas · {altos} com prioridade alta ou crítica · {principais.length} principais</span>
        </div>
        <Guia itens={GUIAS.ishikawa} />
        <div className="grid gap-3 lg:grid-cols-2">
          {CATEGORIAS_6M.map((c) => <Categoria key={c.id} c={c} l={ish[c.id] ?? VAZIO} alternar={alternar} mudar={mudar} addCausa={addCausa} />)}
        </div>
        <p className="text-[11px] text-suave">Nota GUT = gravidade × urgência × tendência (1 a 125). {(Object.values(GUT)).map((x) => `${x.rotulo}: ${x.ajuda}`).join(' · ')}</p>
        {dx.ranking.length > 0 && (
          <div className="grid gap-3 rounded-xl border border-[#60A5FA]/40 bg-[#60A5FA]/5 p-3" aria-live="polite">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-bold text-[#93C5FD]">Diagnóstico automático</p>
              <p className="text-xs">Score do problema: <strong className={`text-lg ${faixaScore(score).cor}`}>{score}</strong> <span className={faixaScore(score).cor}>· {faixaScore(score).rotulo}</span>
                <span className="block text-[11px] text-suave">média das notas GUT ÷ 125 · abaixo de 25 = controlado</span></p>
            </div>
            <p className="text-xs">{dx.texto}</p>
            <div className="grid gap-1">
              <p className="text-[11px] font-semibold text-suave">Onde o problema se concentra</p>
              {dx.porCategoria.filter((c) => c.causas > 0).map((c) => (
                <div key={c.id} className="grid grid-cols-[150px_1fr_60px] items-center gap-2 text-xs">
                  <span>{c.titulo}</span>
                  <span className="h-2 overflow-hidden rounded bg-superficie-2"><span className="block h-full bg-[#60A5FA]" style={{ width: `${c.pct * 100}%` }} /></span>
                  <span className="text-right tabular-nums">{Math.round(c.pct * 100)}%</span>
                </div>
              ))}
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="text-left text-suave"><tr><th className="py-1 pr-2">#</th><th className="pr-2">Causa</th><th className="pr-2">Nota</th><th>Prioridade</th></tr></thead>
                <tbody>{dx.ranking.map((r, i) => {
                  return (
                    <tr key={r.cat + r.texto} className={`border-t border-borda align-top ${dx.pareto.includes(r) ? '' : 'opacity-70'}`}>
                      <td className="py-1 pr-2">{i + 1}</td>
                      <td className="pr-2">{r.principal ? '★ ' : ''}{r.texto}<span className="block text-suave">{r.cat}{dx.pareto.includes(r) ? ' · Pareto 80%' : ''}</span></td>
                      <td className="pr-2 font-bold tabular-nums">{r.nota}</td>
                      <td className={`font-semibold ${faixaGut(r.nota).cor}`}>{faixaGut(r.nota).rotulo}</td>
                    </tr>
                  )
                })}</tbody>
              </table>
            </div>
            {dx.sugeridas.length > 0 && dx.sugeridas.some((r) => !r.principal) && (
              <button type="button" onClick={() => set({ ishikawa: Object.fromEntries(Object.entries(ish).map(([k, l]) => [k, l.map((x) => ({ ...x, principal: dx.sugeridas.some((r) => r.catId === k && r.texto === x.texto) }))])) })}
                className={`${b} w-fit border border-laranja text-laranja`}>Usar como principais as de maior nota ({dx.sugeridas.map((r) => r.texto).join('; ')})</button>
            )}
          </div>
        )}
      </section>

      <section className={passo}>
        <h2 className={tit}>2. Cinco porquês e causa raiz</h2>
        <Guia itens={GUIAS.porques} />
        {prioritaria ? <p className="text-xs">Partindo da causa prioritária: <strong>{prioritaria.texto}</strong> <span className="text-suave">({prioritaria.cat} · nota {prioritaria.nota})</span></p>
          : <p className="text-xs text-alerta">Marque as causas na espinha de peixe para começar.</p>}
        <p className={`text-xs ${porquesResp >= 3 ? 'text-bom' : 'text-suave'}`}>{porquesResp} de 5 respondidos · mínimo 3</p>
        <ol className="grid gap-2">
          {(p.porques ?? []).map((q, i) => {
            const anterior = i === 0 ? (prioritaria?.texto ?? 'o problema') : (p.porques ?? [])[i - 1]
            return (
              <li key={i}><label className="grid gap-1 text-xs text-suave">{i + 1}º · Por que {i === 0 ? `“${anterior.toLowerCase()}” acontece` : anterior.trim() ? `“${anterior.trim().replace(/[.?!]$/, '').toLowerCase()}”` : 'isso acontece'}?
                <input value={q} disabled={i > 0 && !(p.porques ?? [])[i - 1]?.trim()} onChange={(e) => set({ porques: (p.porques ?? []).map((x, j) => (j === i ? e.target.value : x)) })} placeholder={i === 0 ? 'Porque…' : 'Porque… (deixe em branco se já chegou na causa raiz)'} className={campo} /></label></li>
            )
          })}
        </ol>
        <label className="grid gap-1 text-xs font-semibold text-texto">Causa raiz <span className="font-normal text-suave">· se resolvermos isso, o problema volta? Em branco, vale o último porquê respondido.</span><textarea value={p.causa_raiz ?? ''} onChange={(e) => set({ causa_raiz: e.target.value })} rows={2} className={campo} placeholder="Ex.: a conciliação depende de uma única pessoa e só começa depois que o financeiro fecha, no último dia útil." /></label>
      </section>

      <section className={passo}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className={tit}>3. Plano de ação (5W2H)</h2>
          {enviado && <span className="text-xs font-semibold text-suave">{prog.feitas} de {prog.total} feitas</span>}
        </div>
        <Guia itens={GUIAS.acoes} />
        {dx.ranking.length === 0 ? <p className="text-xs text-alerta">Marque as causas na espinha de peixe para ver as ações sugeridas.</p> : (
          <div className="grid gap-3 lg:grid-cols-2">
            {dx.ranking.map((r) => (
              <fieldset key={r.cat + r.texto} className={`grid content-start gap-1 rounded-xl border p-3 ${r.principal || r === dx.ranking[0] ? 'border-laranja/50' : 'border-borda'} bg-superficie-2`}>
                <legend className="px-1 text-xs font-semibold">{r.texto} <span className={`font-normal ${faixaGut(r.nota).cor}`}>· nota {r.nota}</span> <span className="font-normal text-suave">· {r.cat}</span></legend>
                {causasSemAcao.includes(r) && <p className="text-[11px] font-semibold text-alerta">Marque ao menos 1 ação para esta causa.</p>}
                {opcoesAcao(r.catId, r.texto).map((o) => (
                  <label key={o.acao} className="flex items-start gap-2 rounded px-1 py-1 text-xs hover:bg-superficie">
                    <input type="checkbox" checked={temAcao(r.cat, r.texto, o.acao)} onChange={() => marcarAcao(r.cat, r.texto, o)} className="mt-0.5 accent-[var(--cor-laranja)]" />
                    <span>{o.acao} <span className="text-suave">· {o.tipo}</span></span>
                  </label>
                ))}
              </fieldset>
            ))}
          </div>
        )}
        <p className="text-xs font-semibold text-suave">Ações escolhidas: complete quem, quando e como ({p.acoes.filter((a) => a.o_que.trim()).length})</p>
        <div className="grid gap-3">
          {p.acoes.map((a, i) => (
            <fieldset key={i} className="grid gap-2 rounded-xl border border-borda bg-superficie-2 p-3 sm:grid-cols-6">
              <legend className="px-1 text-xs font-semibold text-suave">Ação {i + 1}{a.o_que.trim() && !acaoCompleta(a) ? <span className="ml-2 rounded bg-alerta/15 px-1.5 text-alerta">pendente: falta {faltaNaAcao(a).join(', ') || 'detalhar'}</span> : a.o_que.trim() ? <span className="ml-2 rounded bg-bom/15 px-1.5 text-bom">preenchida</span> : null}</legend>
              <label className="grid gap-1 text-xs text-suave sm:col-span-4">O quê *<input value={a.o_que} onChange={(e) => ac(i, { o_que: e.target.value })} placeholder="Qual ação concreta elimina a causa? Ex.: treinar um backup na conciliação" className={campo} /></label>
              <label className="grid gap-1 text-xs text-suave sm:col-span-2">Tipo
                <select value={a.tipo} onChange={(e) => ac(i, { tipo: e.target.value })} className={campo}>{TIPOS_ACAO.filter((t) => t !== 'Redistribuir tarefa' || permiteRedistribuir(a.por_que) || a.tipo === t).map((t) => <option key={t}>{t}</option>)}</select>
              </label>
              <label className="grid gap-1 text-xs text-suave sm:col-span-3">Por quê (causa que ataca)
                <select value={a.por_que ?? ''} onChange={(e) => ac(i, { por_que: e.target.value })} className={campo}>
                  <option value="">—</option>
                  {p.causa_raiz?.trim() && <option value={`Causa raiz: ${p.causa_raiz.trim()}`}>Causa raiz</option>}
                  {causas.map((c) => <option key={c.cat + c.texto} value={`${c.cat}: ${c.texto}`}>{c.principal ? '★ ' : ''}{c.cat}: {c.texto} (nota {c.nota})</option>)}
                </select>
              </label>
              {a.tipo === 'Redistribuir tarefa' && !permiteRedistribuir(a.por_que) && (
                <p className="text-xs text-alerta sm:col-span-6">A redistribuição de demandas vale só para causas de concentração ou distribuição de tarefas. Ligue esta ação a uma dessas causas no “Por quê” ou escolha outro tipo.</p>
              )}
              {a.tipo === 'Redistribuir tarefa' && permiteRedistribuir(a.por_que) && (() => {
                const deM = a.de ? equipe.find((m) => m.id === a.de!.id) : undefined
                const mesmo = (m: Membro) => !!deM && m.funcao.trim().toLowerCase() === deM.funcao.trim().toLowerCase()
                const destinos = deM ? equipe.filter((m) => m.id !== deM.id && true).sort((x, y) => Number(mesmo(y)) - Number(mesmo(x)) || x.horas - y.horas) : []
                const pick = (m?: Membro): Pessoa | null => (m ? { id: m.id, nome: m.nome, funcao: m.funcao, horas: m.horas } : null)
                const dem = a.demandas ?? [{ texto: '', para: a.para ?? null }]
                const setDem = (l: typeof dem) => ac(i, { demandas: l })
                return (
                  <div className="grid gap-2 rounded-lg border border-laranja/40 bg-laranja/5 p-2 sm:col-span-6">
                    <label className="grid gap-1 text-xs text-suave">De quem saem as demandas * (maiores bancos primeiro)
                      <select value={a.de?.id ?? ''} onChange={(e) => ac(i, { de: pick(equipe.find((m) => m.id === Number(e.target.value))), demandas: dem.map((d) => ({ ...d, para: null })) })} className={campo}>
                        <option value="">Escolha a pessoa</option>
                        {equipe.map((m) => <option key={m.id} value={m.id}>{rot(m)}</option>)}
                      </select>
                    </label>
                    {deM && (
                      <>
                        <p className="text-xs text-suave">Quais demandas passam e para quem? Primeiro os colegas do mesmo cargo com menos banco; depois os de outros cargos, que assumem com treinamento.</p>
                        <ul className="grid gap-2">
                          {dem.map((d, k) => (
                            <li key={k} className="grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
                              <input value={d.texto} onChange={(e) => setDem(dem.map((x, j) => (j === k ? { ...x, texto: e.target.value } : x)))} aria-label={`Demanda ${k + 1}`} placeholder="Qual demanda? Ex.: conciliação de fornecedores" className={campo} />
                              <select value={d.para?.id ?? ''} onChange={(e) => setDem(dem.map((x, j) => (j === k ? { ...x, para: pick(destinos.find((m) => m.id === Number(e.target.value))) } : x)))} aria-label={`Quem assume a demanda ${k + 1}`} className={campo}>
                                <option value="">{destinos.length ? 'Quem assume?' : 'Ninguém disponível'}</option>
                                {destinos.map((m) => <option key={m.id} value={m.id}>{rot(m)}{mesmo(m) ? ' · mesmo cargo' : ' · outro cargo, com treinamento'}</option>)}
                              </select>
                              {dem.length > 1 ? <button type="button" onClick={() => setDem(dem.filter((_, j) => j !== k))} aria-label="Remover demanda" className="px-2 text-xs text-ruim">✕</button> : <span />}
                            </li>
                          ))}
                        </ul>
                        <button type="button" onClick={() => setDem([...dem, { texto: '', para: null }])} className="w-fit rounded border border-borda px-2 py-1 text-xs hover:border-laranja">+ Outra demanda</button>
                        {dem.some((d) => d.para) && (
                          <p className="text-xs">{dem.filter((d) => d.para).map((d, k) => <span key={k} className="mr-3 inline-block"><strong>{deM.nome}</strong> → <strong>{d.para!.nome}</strong> <span className="text-bom">{Math.round(d.para!.horas)} h</span>{d.texto ? ` · ${d.texto}` : ''}{d.para!.funcao !== deM.funcao ? <span className="text-alerta"> · com treinamento</span> : null}</span>)}</p>
                        )}
                        {destinos.length === 0 && <p className="text-xs text-alerta">Não há outra pessoa no setor para assumir. Use a ação “Treinar backup”.</p>}
                      </>
                    )}
                  </div>
                )
              })()}
              <label className="grid gap-1 text-xs text-suave sm:col-span-3">Onde<input value={a.onde ?? ''} onChange={(e) => ac(i, { onde: e.target.value })} placeholder="Em qual atividade ou etapa?" className={campo} /></label>
              <label className="grid gap-1 text-xs text-suave sm:col-span-6">Como<textarea value={a.como ?? ''} onChange={(e) => ac(i, { como: e.target.value })} rows={2} placeholder="Quais passos? Quem precisa ser envolvido? Como saber que terminou?" className={campo} /></label>
              <label className="grid gap-1 text-xs text-suave sm:col-span-2">Quem *<input placeholder="Quem tem autonomia?" value={a.responsavel} onChange={(e) => ac(i, { responsavel: e.target.value })} className={campo} /></label>
              <label className="grid gap-1 text-xs text-suave">Quando *<input type="date" value={a.prazo} min={hoje} onChange={(e) => ac(i, { prazo: e.target.value })} className={campo} /></label>
              <label className="grid gap-1 text-xs text-suave">Quanto (R$)<input type="number" min={0} step={1} value={a.custo || ''} onChange={(e) => ac(i, { custo: Number(e.target.value) })} className={campo} /></label>
              <label className="grid gap-1 text-xs text-suave">Horas/mês evitadas<input type="number" min={0} step={1} value={a.horas_mes || ''} onChange={(e) => ac(i, { horas_mes: Number(e.target.value) })} className={campo} /></label>
              <label className="grid gap-1 text-xs text-suave">Andamento
                <select value={a.status} onChange={(e) => ac(i, { status: e.target.value as AcaoPlano['status'] })} className={campo}>
                  {Object.entries(STATUS_ACAO).map(([k, t]) => <option key={k} value={k}>{t}</option>)}
                </select>
              </label>
              {p.acoes.length > 1 && <div className="sm:col-span-6"><button type="button" onClick={() => set({ acoes: p.acoes.filter((_, j) => j !== i) })} className="text-xs text-ruim underline">remover ação</button></div>}
            </fieldset>
          ))}
        </div>
        <button type="button" onClick={() => set({ acoes: [...p.acoes, acaoVazia(prazo)] })} className={`${b} w-fit border border-borda hover:border-laranja`}>+ Adicionar ação</button>
        <p className="text-xs text-suave">Total estimado: <strong className="text-texto">{prog.horas.toLocaleString('pt-BR')} h/mês</strong> a menos de banco · investimento <strong className="text-texto">{brl(prog.custo)}</strong>.</p>
      </section>

      <section className={passo}>
        <h2 className={tit}>4. Meta e reavaliação</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="grid gap-1 text-xs text-suave">Reduzir o banco do setor em (%) *<input type="number" min={1} max={100} value={p.meta_pct || ''} onChange={(e) => set({ meta_pct: Number(e.target.value) })} className={campo} /></label>
          <label className="grid gap-1 text-xs text-suave">Reavaliar em *<input type="date" value={p.reavaliacao} min={hoje} onChange={(e) => set({ reavaliacao: e.target.value })} className={campo} /></label>
        </div>
      </section>

      <div className="flex flex-wrap items-center gap-2">
        {enviado ? (
          <button name="enviar" value="0" disabled={pend} className={`${b} bg-laranja text-black`}>{pend ? 'Salvando…' : 'Atualizar andamento'}</button>
        ) : (
          <>
            <button name="enviar" value="1" disabled={pend || nCheck < regras.length} aria-describedby="faltam-envio" className={`${b} bg-laranja text-black`}>{pend ? 'Enviando…' : 'Enviar plano à Presidência'}</button>
            <button name="enviar" value="0" disabled={pend} className={`${b} border border-borda hover:border-laranja`}>Salvar rascunho</button>
          </>
        )}
        {estado?.ok && <p role="status" className="text-sm font-semibold text-bom">✔ {estado.ok}</p>}
        {estado?.erro && <p role="alert" className="text-sm text-ruim">⚠ {estado.erro}</p>}
        {!enviado && nCheck < regras.length && (
          <p id="faltam-envio" className="w-full text-xs text-alerta">Para enviar, falta: {regras.filter((r) => !r.ok).map((r) => r.txt).join(' · ')}.</p>
        )}
      </div>
    </form>
  )
}
