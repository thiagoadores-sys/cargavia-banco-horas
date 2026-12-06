'use client'
import { useActionState, useState } from 'react'
import { salvarPlanoProcessos, type Retorno } from '@/app/actions/fluxo'
import { APOIOS, ROTEIRO, STATUS_ACAO, TIPOS_ACAO, progresso, type AcaoPlano, type PlanoProcessos } from '@/lib/processos'
import { campo } from '@/lib/ui'

const b = 'inline-flex min-h-10 items-center justify-center rounded-lg px-4 text-sm font-semibold disabled:opacity-50'
const acaoVazia = (prazo: string): AcaoPlano => ({ o_que: '', tipo: TIPOS_ACAO[0], responsavel: '', prazo, horas_mes: 0, status: 'a_fazer' })

// Plano de revisão de processos: roteiro de diagnóstico → ações → redistribuição → apoio → meta
export function PlanoProcessosForm({ id, inicial, pedidos, pessoas, metaSugerida, prazo, hoje, enviado }: {
  id: string; inicial: PlanoProcessos | null; pedidos: string[]; pessoas: { nome: string; funcao: string; horas: number }[]
  metaSugerida: number; prazo: string; hoje: string; enviado: boolean
}) {
  const [p, setP] = useState<PlanoProcessos>(() => inicial ?? {
    diagnostico: ROTEIRO.map((r) => ({ id: r.id, verificado: false, problema: false, obs: '' })),
    acoes: [acaoVazia(prazo)], redistribuicao: '', apoio: [], apoio_obs: '', meta_pct: Math.round(metaSugerida * 100), reavaliacao: prazo,
  })
  const [estado, acao, pend] = useActionState<Retorno, FormData>(salvarPlanoProcessos, null)
  const diag = (i: number, v: Partial<PlanoProcessos['diagnostico'][number]>) => setP({ ...p, diagnostico: p.diagnostico.map((d, j) => (j === i ? { ...d, ...v } : d)) })
  const ac = (i: number, v: Partial<AcaoPlano>) => setP({ ...p, acoes: p.acoes.map((a, j) => (j === i ? { ...a, ...v } : a)) })
  const verificados = p.diagnostico.filter((d) => d.verificado).length
  const prog = progresso(p)
  const passo = 'grid gap-3 rounded-2xl border border-borda bg-superficie p-4'
  const tit = 'text-sm font-bold'

  return (
    <form action={acao} className="grid gap-4">
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="plano" value={JSON.stringify(p)} />

      <section className={passo}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className={tit}>1. Diagnóstico do processo</h2>
          <span className={`text-xs font-semibold ${verificados === 6 ? 'text-bom' : 'text-suave'}`}>{verificados} de 6 verificados</span>
        </div>
        <p className="text-xs text-suave">Converse com a equipe e passe pelos 6 pontos. Para cada um, diga se encontrou problema e o que viu.</p>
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
          <h2 className={tit}>2. Plano de ações</h2>
          {enviado && <span className="text-xs font-semibold text-suave">{prog.feitas} de {prog.total} feitas</span>}
        </div>
        <p className="text-xs text-suave">Uma linha por ação. Cada ação precisa de responsável e prazo. Estime as horas por mês que ela evita.</p>
        <div className="grid gap-3">
          {p.acoes.map((a, i) => (
            <fieldset key={i} className="grid gap-2 rounded-xl border border-borda bg-superficie-2 p-3 sm:grid-cols-6">
              <legend className="sr-only">Ação {i + 1}</legend>
              <label className="grid gap-1 text-xs text-suave sm:col-span-3">O que fazer<input value={a.o_que} onChange={(e) => ac(i, { o_que: e.target.value })} placeholder="Ex.: treinar um backup na conciliação bancária" className={campo} /></label>
              <label className="grid gap-1 text-xs text-suave sm:col-span-3">Tipo
                <select value={a.tipo} onChange={(e) => ac(i, { tipo: e.target.value })} className={campo}>{TIPOS_ACAO.map((t) => <option key={t}>{t}</option>)}</select>
              </label>
              <label className="grid gap-1 text-xs text-suave sm:col-span-2">Responsável<input value={a.responsavel} onChange={(e) => ac(i, { responsavel: e.target.value })} className={campo} /></label>
              <label className="grid gap-1 text-xs text-suave">Prazo<input type="date" value={a.prazo} min={hoje} onChange={(e) => ac(i, { prazo: e.target.value })} className={campo} /></label>
              <label className="grid gap-1 text-xs text-suave">Horas/mês evitadas<input type="number" min={0} step={1} value={a.horas_mes || ''} onChange={(e) => ac(i, { horas_mes: Number(e.target.value) })} className={campo} /></label>
              <label className="grid gap-1 text-xs text-suave">Andamento
                <select value={a.status} onChange={(e) => ac(i, { status: e.target.value as AcaoPlano['status'] })} className={campo}>
                  {Object.entries(STATUS_ACAO).map(([k, t]) => <option key={k} value={k}>{t}</option>)}
                </select>
              </label>
              <div className="flex items-end">
                {p.acoes.length > 1 && <button type="button" onClick={() => setP({ ...p, acoes: p.acoes.filter((_, j) => j !== i) })} className="text-xs text-ruim underline">remover</button>}
              </div>
            </fieldset>
          ))}
        </div>
        <button type="button" onClick={() => setP({ ...p, acoes: [...p.acoes, acaoVazia(prazo)] })} className={`${b} w-fit border border-borda hover:border-laranja`}>+ Adicionar ação</button>
        <p className="text-xs text-suave">Total estimado: <strong className="text-texto">{prog.horas.toLocaleString('pt-BR')} h/mês</strong> a menos de banco.</p>
      </section>

      <section className={passo}>
        <h2 className={tit}>3. Redistribuição de tarefas</h2>
        {pessoas.length > 0 && (
          <div className="grid gap-1 text-xs">
            <p className="text-suave">Maiores bancos do setor (ponto de partida):</p>
            <ul className="flex flex-wrap gap-2">{pessoas.map((x) => <li key={x.nome} className="rounded-full bg-superficie-2 px-3 py-1">{x.nome} · {x.funcao} · <strong>{Math.round(x.horas)} h</strong></li>)}</ul>
          </div>
        )}
        <textarea value={p.redistribuicao} onChange={(e) => setP({ ...p, redistribuicao: e.target.value })} rows={3} aria-label="Redistribuição de tarefas"
          placeholder="De quem → para quem, quais tarefas e a partir de quando. Ex.: conciliação de fornecedores passa da Ana para o Bruno a partir de 15/12, com 2 semanas de acompanhamento." className={campo} />
      </section>

      <section className={passo}>
        <h2 className={tit}>4. Apoio necessário</h2>
        <div className="flex flex-wrap gap-2">
          {APOIOS.map((a) => (
            <label key={a} className="flex items-center gap-2 rounded-full border border-borda px-3 py-1.5 text-sm has-[:checked]:border-laranja has-[:checked]:text-laranja">
              <input type="checkbox" checked={p.apoio.includes(a)} onChange={() => setP({ ...p, apoio: p.apoio.includes(a) ? p.apoio.filter((x) => x !== a) : [...p.apoio, a] })} className="accent-[var(--cor-laranja)]" />{a}
            </label>
          ))}
        </div>
        <input value={p.apoio_obs} onChange={(e) => setP({ ...p, apoio_obs: e.target.value })} aria-label="Detalhe do apoio" placeholder="Detalhe: o que precisa e de quem" className={campo} />
      </section>

      <section className={passo}>
        <h2 className={tit}>5. Meta e reavaliação</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="grid gap-1 text-xs text-suave">Reduzir o banco do setor em (%)<input type="number" min={1} max={100} value={p.meta_pct || ''} onChange={(e) => setP({ ...p, meta_pct: Number(e.target.value) })} className={campo} /></label>
          <label className="grid gap-1 text-xs text-suave">Reavaliar em<input type="date" value={p.reavaliacao} min={hoje} onChange={(e) => setP({ ...p, reavaliacao: e.target.value })} className={campo} /></label>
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
