'use client'
import { useActionState, useState } from 'react'
import { salvarPlanoProcessos, type Retorno } from '@/app/actions/fluxo'
import { APOIOS, CATEGORIAS_6M, GUIAS, GUT, ROTEIRO, diagnosticar, faixaGut, notaGut, STATUS_ACAO, TIPOS_ACAO, ishikawaVazio, progresso, type AcaoPlano, type Causa, type PlanoProcessos, type Redistribuicao } from '@/lib/processos'
import { campo } from '@/lib/ui'

const b = 'inline-flex min-h-10 items-center justify-center rounded-lg px-4 text-sm font-semibold disabled:opacity-50'
const acaoVazia = (prazo: string): AcaoPlano => ({ o_que: '', tipo: TIPOS_ACAO[0], responsavel: '', prazo, horas_mes: 0, status: 'a_fazer', por_que: '', onde: '', como: '', custo: 0 })
// Quadro de perguntas que guiam o gestor em cada etapa
function Guia({ itens }: { itens: readonly string[] }) {
  return (
    <details open className="rounded-xl border border-[#60A5FA]/30 bg-[#60A5FA]/5 px-3 py-2 text-xs">
      <summary className="cursor-pointer font-semibold text-[#93C5FD]">Perguntas para guiar</summary>
      <ul className="mt-1 grid gap-0.5 text-texto/85">{itens.map((q) => <li key={q}>• {q}</li>)}</ul>
    </details>
  )
}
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
  const [nova, setNova] = useState<Record<string, string>>({})
  const [estado, acao, pend] = useActionState<Retorno, FormData>(salvarPlanoProcessos, null)
  const set = (v: Partial<PlanoProcessos>) => setP({ ...p, ...v })
  const diag = (i: number, v: Partial<PlanoProcessos['diagnostico'][number]>) => set({ diagnostico: p.diagnostico.map((d, j) => (j === i ? { ...d, ...v } : d)) })
  const ac = (i: number, v: Partial<AcaoPlano>) => set({ acoes: p.acoes.map((a, j) => (j === i ? { ...a, ...v } : a)) })
  const ish = p.ishikawa ?? ishikawaVazio()
  const addCausa = (cat: string) => {
    const t = (nova[cat] ?? '').trim()
    if (!t) return
    set({ ishikawa: { ...ish, [cat]: [...(ish[cat] ?? []), { texto: t, principal: false, outra: true, g: 3, u: 3, t: 3 }] } }); setNova({ ...nova, [cat]: '' })
  }
  const alternar = (cat: string, texto: string) => {
    const l = ish[cat] ?? []
    set({ ishikawa: { ...ish, [cat]: l.some((x) => x.texto === texto) ? l.filter((x) => x.texto !== texto) : [...l, { texto, principal: false, g: 3, u: 3, t: 3 }] } })
  }
  const mudar = (cat: string, texto: string, v: Partial<Causa>) => set({ ishikawa: { ...ish, [cat]: (ish[cat] ?? []).map((x) => (x.texto === texto ? { ...x, ...v } : x)) } })
  const dx = diagnosticar(ish)
  const causas = dx.ranking.map((r) => ({ ...r })).sort((a, b) => Number(b.principal) - Number(a.principal) || b.nota - a.nota)
  const altos = causas.filter((c) => c.nota >= 27).length
  const principais = causas.filter((c) => c.principal)
  const verificados = p.diagnostico.filter((d) => d.verificado).length
  const prog = progresso(p)
  const passo = 'grid gap-3 rounded-2xl border border-borda bg-superficie p-4'
  const tit = 'text-sm font-bold'
  const pr = p.problema ?? { descricao: '', onde: '', quando: '', impacto: '' }
  const reds = p.redistribuicoes ?? []
  const rd = (i: number, v: Partial<Redistribuicao>) => set({ redistribuicoes: reds.map((r, j) => (j === i ? { ...r, ...v } : r)) })
  const novaRed = (): Redistribuicao => ({ de: null, de_nome: '', de_horas: 0, para: null, para_nome: '', para_horas: 0, tarefa: '', inicio: hoje, treino: false })
  const membro = (v: string) => equipe.find((m) => m.id === Number(v))
  const rot = (m: Membro) => `${m.nome} · ${m.funcao} · ${Math.round(m.horas)} h`
  const nCheck = [pr.descricao.trim() && pr.impacto.trim(), verificados === 6, causas.length >= 3 && principais.length > 0, (p.causa_raiz ?? '').trim(),
    p.acoes.every((a) => a.o_que.trim() && a.responsavel.trim() && a.prazo), p.meta_pct > 0 && p.reavaliacao].filter(Boolean).length

  return (
    <form action={acao} className="grid gap-4">
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="plano" value={JSON.stringify(p)} />
      {!enviado && <p className="text-xs text-suave">Pronto para enviar: <strong className={nCheck === 6 ? 'text-bom' : 'text-texto'}>{nCheck} de 6 etapas obrigatórias</strong> (problema, checklist, espinha de peixe, causa raiz, ações e meta).</p>}

      <section className={passo}>
        <h2 className={tit}>1. Definição do problema</h2>
        <Guia itens={GUIAS.problema} />
        <label className="grid gap-1 text-xs text-suave">O que está acontecendo<textarea value={pr.descricao} onChange={(e) => set({ problema: { ...pr, descricao: e.target.value } })} rows={2} className={campo} /></label>
        <div className="grid gap-3 sm:grid-cols-3">
          <label className="grid gap-1 text-xs text-suave">Onde (atividade, equipe, turno)<input placeholder="Em qual atividade as horas aparecem?" value={pr.onde} onChange={(e) => set({ problema: { ...pr, onde: e.target.value } })} className={campo} /></label>
          <label className="grid gap-1 text-xs text-suave">Quando (dias, período do mês)<input placeholder="Em que dias ou semanas se concentram?" value={pr.quando} onChange={(e) => set({ problema: { ...pr, quando: e.target.value } })} className={campo} /></label>
          <label className="grid gap-1 text-xs text-suave">Impacto (horas, pessoas, prazos)<input value={pr.impacto} onChange={(e) => set({ problema: { ...pr, impacto: e.target.value } })} placeholder="Ex.: 320 h de banco em 5 pessoas" className={campo} /></label>
        </div>
      </section>

      <section className={passo}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className={tit}>2. Checklist de diagnóstico</h2>
          <span className={`text-xs font-semibold ${verificados === 6 ? 'text-bom' : 'text-suave'}`}>{verificados} de 6 verificados</span>
        </div>
        <Guia itens={GUIAS.checklist} />
        <ol className="grid gap-3">
          {ROTEIRO.map((r, i) => {
            const d = p.diagnostico[i]
            return (
              <li key={r.id} className={`grid gap-2 rounded-xl border p-3 ${d.verificado ? 'border-bom/40' : 'border-borda'} bg-superficie-2`}>
                <label className="flex items-start gap-2 text-sm font-semibold">
                  <input type="checkbox" checked={d.verificado} onChange={(e) => diag(i, { verificado: e.target.checked })} className="mt-1 accent-[var(--cor-laranja)]" />
                  <span>{r.titulo}{pedidos.includes(r.id) && <span className="ml-2 rounded bg-laranja/15 px-1.5 text-[11px] text-laranja">pedido pela Presidência</span>}</span>
                </label>
                <p className="pl-6 text-xs text-suave">{r.guia}</p>
                <div className="flex flex-wrap gap-4 pl-6 text-xs" role="radiogroup" aria-label={`Resultado: ${r.titulo}`}>
                  <label className="flex items-center gap-1.5"><input type="radio" checked={d.verificado && !d.problema} onChange={() => diag(i, { verificado: true, problema: false })} className="accent-[var(--cor-laranja)]" />Sem problema</label>
                  <label className="flex items-center gap-1.5"><input type="radio" checked={d.problema} onChange={() => diag(i, { verificado: true, problema: true })} className="accent-[var(--cor-laranja)]" />Encontrei problema</label>
                </div>
                <textarea value={d.obs} onChange={(e) => diag(i, { obs: e.target.value })} rows={2} aria-label={`O que você viu: ${r.titulo}`}
                  placeholder={d.problema ? 'Descreva o problema: onde, quando, quantas horas por semana…' : 'Observação (opcional)'} className={`${campo} ml-6`} />
              </li>
            )
          })}
        </ol>
      </section>

      <section className={passo}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className={tit}>3. Espinha de peixe (Ishikawa · 6M)</h2>
          <span className="text-xs text-suave">{causas.length} causas · {altos} com prioridade alta ou crítica · {principais.length} principais</span>
        </div>
        <Guia itens={GUIAS.ishikawa} />
        <div className="grid gap-3 lg:grid-cols-2">
          {CATEGORIAS_6M.map((c) => {
            const l = ish[c.id] ?? []
            const outras = l.filter((x) => !c.perguntas.some((g) => g.causa === x.texto))
            const linha = (texto: string, pergunta: string | null) => {
              const sel = l.find((x) => x.texto === texto)
              return (
                <li key={texto} className={`grid gap-1 rounded-lg px-2 py-1.5 ${sel ? (sel.principal ? 'bg-laranja/15' : 'bg-superficie') : ''}`}>
                  <label className="flex items-start gap-2 text-xs">
                    <input type="checkbox" checked={!!sel} onChange={() => (pergunta === null ? set({ ishikawa: { ...ish, [c.id]: l.filter((x) => x.texto !== texto) } }) : alternar(c.id, texto))} className="mt-0.5 accent-[var(--cor-laranja)]" />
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
                  <input value={nova[c.id] ?? ''} onChange={(e) => setNova({ ...nova, [c.id]: e.target.value })} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addCausa(c.id) } }}
                    aria-label={`Outra causa em ${c.titulo}`} placeholder="Outra causa, com as palavras da equipe" className={`${campo} flex-1 py-1.5 text-xs`} />
                  <button type="button" onClick={() => addCausa(c.id)} className="rounded-lg border border-borda px-3 text-xs hover:border-laranja">+</button>
                </div>
              </fieldset>
            )
          })}
        </div>
        <p className="text-[11px] text-suave">Nota GUT = gravidade × urgência × tendência (1 a 125). {(Object.values(GUT)).map((x) => `${x.rotulo}: ${x.ajuda}`).join(' · ')}</p>
        {dx.ranking.length > 0 && (
          <div className="grid gap-3 rounded-xl border border-[#60A5FA]/40 bg-[#60A5FA]/5 p-3" aria-live="polite">
            <p className="text-sm font-bold text-[#93C5FD]">Diagnóstico automático</p>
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
                <thead className="text-left text-suave"><tr><th className="py-1 pr-2">#</th><th className="pr-2">Causa</th><th className="pr-2">Nota</th><th className="pr-2">Prioridade</th><th className="pr-2">Ação sugerida</th><th /></tr></thead>
                <tbody>{dx.ranking.map((r, i) => {
                  const noPlano = p.acoes.some((a) => a.por_que === `${r.cat}: ${r.texto}`)
                  return (
                    <tr key={r.cat + r.texto} className={`border-t border-borda align-top ${dx.pareto.includes(r) ? '' : 'opacity-70'}`}>
                      <td className="py-1 pr-2">{i + 1}</td>
                      <td className="pr-2">{r.principal ? '★ ' : ''}{r.texto}<span className="block text-suave">{r.cat}{dx.pareto.includes(r) ? ' · Pareto 80%' : ''}</span></td>
                      <td className="pr-2 font-bold tabular-nums">{r.nota}</td>
                      <td className={`pr-2 font-semibold ${faixaGut(r.nota).cor}`}>{faixaGut(r.nota).rotulo}</td>
                      <td className="pr-2">{r.acao ?? '—'}</td>
                      <td className="whitespace-nowrap">
                        {r.acao && <button type="button" disabled={noPlano} onClick={() => set({ acoes: [...p.acoes.filter((a) => a.o_que.trim()), { ...acaoVazia(prazo), o_que: r.acao!, tipo: r.tipo ?? TIPOS_ACAO[0], por_que: `${r.cat}: ${r.texto}` }] })}
                          className={`rounded border px-2 py-0.5 ${noPlano ? 'border-bom/40 text-bom' : 'border-borda text-laranja hover:border-laranja'}`}>{noPlano ? '✓ no plano' : '+ ao plano'}</button>}
                      </td>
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
        <h2 className={tit}>4. Cinco porquês e causa raiz</h2>
        <Guia itens={GUIAS.porques} />
        {principais.length > 0 ? <p className="text-xs">Causa principal: <strong>{principais.map((c) => c.texto).join('; ')}</strong></p>
          : <p className="text-xs text-alerta">Marque uma causa principal (★) na espinha de peixe para começar.</p>}
        <ol className="grid gap-2">
          {(p.porques ?? []).map((q, i) => {
            const anterior = i === 0 ? (principais[0]?.texto ?? 'o problema') : (p.porques ?? [])[i - 1]
            return (
              <li key={i}><label className="grid gap-1 text-xs text-suave">{i + 1}º · Por que {i === 0 ? `“${anterior.toLowerCase()}” acontece` : anterior.trim() ? `“${anterior.trim().replace(/[.?!]$/, '').toLowerCase()}”` : 'isso acontece'}?
                <input value={q} disabled={i > 0 && !(p.porques ?? [])[i - 1]?.trim()} onChange={(e) => set({ porques: (p.porques ?? []).map((x, j) => (j === i ? e.target.value : x)) })} placeholder={i === 0 ? 'Porque…' : 'Porque… (deixe em branco se já chegou na causa raiz)'} className={campo} /></label></li>
            )
          })}
        </ol>
        <label className="grid gap-1 text-xs font-semibold text-texto">Causa raiz definida * <span className="font-normal text-suave">· se resolvermos isso, o problema volta?</span><textarea value={p.causa_raiz ?? ''} onChange={(e) => set({ causa_raiz: e.target.value })} rows={2} className={campo} placeholder="Ex.: a conciliação depende de uma única pessoa e só começa depois que o financeiro fecha, no último dia útil." /></label>
      </section>

      <section className={passo}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className={tit}>5. Plano de ação (5W2H)</h2>
          {enviado && <span className="text-xs font-semibold text-suave">{prog.feitas} de {prog.total} feitas</span>}
        </div>
        <Guia itens={GUIAS.acoes} />
        <div className="grid gap-3">
          {p.acoes.map((a, i) => (
            <fieldset key={i} className="grid gap-2 rounded-xl border border-borda bg-superficie-2 p-3 sm:grid-cols-6">
              <legend className="px-1 text-xs font-semibold text-suave">Ação {i + 1}</legend>
              <label className="grid gap-1 text-xs text-suave sm:col-span-4">O quê *<input value={a.o_que} onChange={(e) => ac(i, { o_que: e.target.value })} placeholder="Qual ação concreta elimina a causa? Ex.: treinar um backup na conciliação" className={campo} /></label>
              <label className="grid gap-1 text-xs text-suave sm:col-span-2">Tipo
                <select value={a.tipo} onChange={(e) => ac(i, { tipo: e.target.value })} className={campo}>{TIPOS_ACAO.map((t) => <option key={t}>{t}</option>)}</select>
              </label>
              <label className="grid gap-1 text-xs text-suave sm:col-span-3">Por quê (causa que ataca)
                <select value={a.por_que ?? ''} onChange={(e) => ac(i, { por_que: e.target.value })} className={campo}>
                  <option value="">—</option>
                  {p.causa_raiz?.trim() && <option value={`Causa raiz: ${p.causa_raiz.trim()}`}>Causa raiz</option>}
                  {causas.map((c) => <option key={c.cat + c.texto} value={`${c.cat}: ${c.texto}`}>{c.principal ? '★ ' : ''}{c.cat}: {c.texto} (nota {c.nota})</option>)}
                </select>
              </label>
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
        <h2 className={tit}>6. Redistribuição de tarefas</h2>
        <Guia itens={GUIAS.redistribuicao} />
        <div className="grid gap-2">
          {reds.length === 0 && <p className="text-xs text-suave">Nenhuma redistribuição ainda.</p>}
          {reds.map((r, i) => {
            const de = r.de ? equipe.find((m) => m.id === r.de) : undefined
            const para = r.para ? equipe.find((m) => m.id === r.para) : undefined
            const destinos = [...equipe].filter((m) => m.id !== r.de).sort((a, b) => a.horas - b.horas)
            return (
              <fieldset key={i} className="grid gap-2 rounded-xl border border-borda bg-superficie-2 p-3 sm:grid-cols-6">
                <legend className="px-1 text-xs font-semibold text-suave">Redistribuição {i + 1}</legend>
                <label className="grid gap-1 text-xs text-suave sm:col-span-3">De quem (maiores bancos primeiro)
                  <select value={r.de ?? ''} onChange={(e) => { const m = membro(e.target.value); rd(i, { de: m?.id ?? null, de_nome: m?.nome ?? '', de_horas: m?.horas ?? 0, ...(m && r.para === m.id ? { para: null, para_nome: '', para_horas: 0 } : {}) }) }} className={campo}>
                    <option value="">Escolha a pessoa</option>
                    {equipe.map((m) => <option key={m.id} value={m.id}>{rot(m)}</option>)}
                  </select>
                </label>
                <label className="grid gap-1 text-xs text-suave sm:col-span-3">Para quem (menores bancos primeiro)
                  <select value={r.para ?? ''} disabled={!r.de} onChange={(e) => { const m = membro(e.target.value); rd(i, { para: m?.id ?? null, para_nome: m?.nome ?? '', para_horas: m?.horas ?? 0 }) }} className={campo}>
                    <option value="">{r.de ? 'Escolha quem assume' : 'Escolha primeiro de quem sai'}</option>
                    {destinos.map((m) => <option key={m.id} value={m.id}>{rot(m)}{de && m.funcao === de.funcao ? ' · mesma função' : ''}</option>)}
                  </select>
                </label>
                <label className="grid gap-1 text-xs text-suave sm:col-span-3">Qual tarefa passa?<input value={r.tarefa} onChange={(e) => rd(i, { tarefa: e.target.value })} placeholder="Ex.: conciliação de fornecedores" className={campo} /></label>
                <label className="grid gap-1 text-xs text-suave">A partir de<input type="date" value={r.inicio} min={hoje} onChange={(e) => rd(i, { inicio: e.target.value })} className={campo} /></label>
                <label className="flex items-end gap-2 pb-2 text-xs sm:col-span-2"><input type="checkbox" checked={r.treino} onChange={(e) => rd(i, { treino: e.target.checked })} className="accent-[var(--cor-laranja)]" />Precisa de treinamento / acompanhamento</label>
                {de && para && (
                  <p className="text-xs sm:col-span-6"><strong>{de.nome}</strong> <span className="text-ruim">{Math.round(de.horas)} h</span> → <strong>{para.nome}</strong> <span className="text-bom">{Math.round(para.horas)} h</span>
                    {de.funcao !== para.funcao && <span className="ml-2 text-alerta">funções diferentes: confira se precisa treinar</span>}</p>
                )}
                <div className="sm:col-span-6"><button type="button" onClick={() => set({ redistribuicoes: reds.filter((_, j) => j !== i) })} className="text-xs text-ruim underline">remover</button></div>
              </fieldset>
            )
          })}
        </div>
        <button type="button" disabled={equipe.length < 2} onClick={() => set({ redistribuicoes: [...reds, novaRed()] })} className={`${b} w-fit border border-borda hover:border-laranja`}>+ Adicionar redistribuição</button>
        <textarea value={p.redistribuicao} onChange={(e) => set({ redistribuicao: e.target.value })} rows={2} aria-label="Observações da redistribuição"
          placeholder="Observações (opcional): como será o acompanhamento, prazos de transição…" className={campo} />
      </section>

      <section className={passo}>
        <h2 className={tit}>7. Apoio necessário</h2>
        <Guia itens={GUIAS.apoio} />
        <div className="flex flex-wrap gap-2">
          {APOIOS.map((a) => (
            <label key={a} className="flex items-center gap-2 rounded-full border border-borda px-3 py-1.5 text-sm has-[:checked]:border-laranja has-[:checked]:text-laranja">
              <input type="checkbox" checked={p.apoio.includes(a)} onChange={() => set({ apoio: p.apoio.includes(a) ? p.apoio.filter((x) => x !== a) : [...p.apoio, a] })} className="accent-[var(--cor-laranja)]" />{a}
            </label>
          ))}
        </div>
        <input value={p.apoio_obs} onChange={(e) => set({ apoio_obs: e.target.value })} aria-label="Detalhe do apoio" placeholder="Detalhe: o que precisa e de quem" className={campo} />
      </section>

      <section className={passo}>
        <h2 className={tit}>8. Acompanhamento, riscos e meta</h2>
        <Guia itens={GUIAS.acompanhamento} />
        <label className="grid gap-1 text-xs text-suave">Como vamos medir (indicadores)<textarea value={p.indicadores ?? ''} onChange={(e) => set({ indicadores: e.target.value })} rows={2} placeholder="Ex.: banco do setor por semana, horas extras no fechamento, nº de tarefas com backup treinado" className={campo} /></label>
        <label className="grid gap-1 text-xs text-suave">Riscos e como evitá-los<textarea value={p.riscos ?? ''} onChange={(e) => set({ riscos: e.target.value })} rows={2} placeholder="Ex.: férias do backup em janeiro → treinar uma segunda pessoa" className={campo} /></label>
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
            <button name="enviar" value="1" disabled={pend} className={`${b} bg-laranja text-black`}>{pend ? 'Enviando…' : 'Enviar plano à Presidência'}</button>
            <button name="enviar" value="0" disabled={pend} className={`${b} border border-borda hover:border-laranja`}>Salvar rascunho</button>
          </>
        )}
        {estado?.ok && <p role="status" className="text-sm font-semibold text-bom">✔ {estado.ok}</p>}
        {estado?.erro && <p role="alert" className="text-sm text-ruim">⚠ {estado.erro}</p>}
      </div>
    </form>
  )
}
