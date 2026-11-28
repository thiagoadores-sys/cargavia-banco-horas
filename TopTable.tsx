'use client'
import { useMemo, useState, useTransition } from 'react'
import { enviarDecisoes, type Retorno } from '@/app/actions/extra'
import type { TopMov } from '@/lib/dados'
import { fmtDec, fmtHoras, fmtHorasSinal, fmtMoeda } from '@/lib/format'
import { FAIXAS, JORNADA_HORAS, riscoPorHoras } from '@/lib/regras'
import { select } from '@/lib/ui'
import { SeloRisco } from './ui'

// setorDe: colaborador_id → id do setor (para agrupar uma decisão por setor)
export function TopTable({ linhas, setorDe = {}, podeDecidir = false, hoje = '' }: { linhas: TopMov[]; setorDe?: Record<number, number>; podeDecidir?: boolean; hoje?: string }) {
  const [busca, setBusca] = useState('')
  const [risco, setRisco] = useState('')
  const [sel, setSel] = useState<number[]>([])
  const [res, setRes] = useState<Retorno>(null)
  const [pend, iniciar] = useTransition()
  const [form, setForm] = useState({ tipo: 'folgas', titulo: 'Programar folgas para as pessoas selecionadas', descricao: 'Começar por quem passa de 150 h.', meta: 10, prazo: '' })

  const filtradas = useMemo(() => {
    const t = busca.trim().toLowerCase()
    return linhas.filter((m) => {
      const texto = `${m.nome} ${m.matricula} ${m.funcao} ${m.setor} ${m.unidade} ${m.diretoria}`.toLowerCase()
      return (!t || texto.includes(t)) && (!risco || riscoPorHoras(m.horas) === risco)
    })
  }, [linhas, busca, risco])

  const escolhidas = linhas.filter((m) => sel.includes(m.colaborador_id))
  const grupos = Object.values(escolhidas.reduce<Record<string, { setor: number; nome: string; colabs: number[] }>>((a, m) => {
    const id = setorDe[m.colaborador_id]; if (!id) return a
    a[id] = a[id] ?? { setor: id, nome: `${m.setor} · ${m.unidade}`, colabs: [] }; a[id].colabs.push(m.colaborador_id); return a
  }, {}))
  const prazoPadrao = hoje ? new Date(new Date(hoje + 'T12:00:00').getTime() + 14 * 864e5).toISOString().slice(0, 10) : ''
  const enviar = () => iniciar(async () => {
    const r = await enviarDecisoes(grupos.map(({ setor, colabs }) => ({ setor, colabs })), { ...form, prazo: form.prazo || prazoPadrao })
    setRes(r); if (r?.ok) setSel([])
  })
  const campoTxt = 'rounded-lg border border-borda bg-fundo px-3 py-2 text-sm'

  return (
    <div>
      {podeDecidir && sel.length > 0 && (
        <section aria-label="Comunicar decisão" className="mb-4 grid gap-3 rounded-2xl border border-laranja bg-[#1E1A17] p-4">
          <p className="font-bold">{sel.length} pessoa(s) em {grupos.length} setor(es) → {grupos.length} decisão(ões), uma por setor. Cada gestor recebe uma notificação.</p>
          <p className="text-xs text-suave">{grupos.map((g) => `${g.nome} (${g.colabs.length})`).join(' · ')}</p>
          <div className="grid gap-2 md:grid-cols-[180px_1fr_110px_160px]">
            <select aria-label="Tipo" value={form.tipo} onChange={(e) => setForm({ ...form, tipo: e.target.value })} className={campoTxt}>
              <option value="folgas">Programar folgas</option><option value="suspender_he">Suspender horas extras</option><option value="contratar">Contratar</option><option value="justificar">Pedir justificativa</option>
            </select>
            <input aria-label="Título" value={form.titulo} onChange={(e) => setForm({ ...form, titulo: e.target.value })} className={campoTxt} />
            <label className="flex items-center gap-1 text-xs text-suave">Meta −<input type="number" min={0} max={100} value={form.meta} onChange={(e) => setForm({ ...form, meta: Number(e.target.value) })} className={`${campoTxt} w-16`} />%</label>
            <input type="date" aria-label="Prazo" min={hoje} value={form.prazo || prazoPadrao} onChange={(e) => setForm({ ...form, prazo: e.target.value })} className={campoTxt} />
          </div>
          <textarea aria-label="Mensagem ao gestor" rows={2} value={form.descricao} onChange={(e) => setForm({ ...form, descricao: e.target.value })} className={campoTxt} />
          <div className="flex flex-wrap gap-2">
            <button onClick={enviar} disabled={pend} className="min-h-10 rounded-lg bg-laranja px-4 text-sm font-bold text-black disabled:opacity-60">{pend ? 'Enviando…' : 'Enviar aos gestores'}</button>
            <button onClick={() => setSel([])} className="min-h-10 rounded-lg border border-borda px-4 text-sm">Limpar seleção</button>
          </div>
        </section>
      )}
      {res?.ok && <p role="status" className="mb-3 rounded-xl border border-bom/40 bg-bom/10 px-4 py-3 text-sm text-bom">✔ {res.ok}</p>}
      {res?.erro && <p role="alert" className="mb-3 text-sm text-ruim">⚠ {res.erro}</p>}
      <div className="mb-3 flex flex-wrap gap-3">
        <label className="grid gap-1 text-xs text-suave">
          Buscar
          <input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Nome, matrícula, função…"
            className={`${select} w-64`} type="search" />
        </label>
        <label className="grid gap-1 text-xs text-suave">
          Faixa de risco
          <select value={risco} onChange={(e) => setRisco(e.target.value)} className={select}>
            <option value="">Todas</option>
            {FAIXAS.map((f) => <option key={f.risco} value={f.risco}>{f.risco} ({f.regra})</option>)}
          </select>
        </label>
        <p className="self-end pb-2 text-xs text-suave" aria-live="polite">{filtradas.length} de {linhas.length}</p>
        {podeDecidir && <button onClick={() => setSel(sel.length ? [] : filtradas.map((m) => m.colaborador_id))} className="self-end rounded-lg border border-borda px-3 py-2 text-xs hover:border-laranja">{sel.length ? 'Limpar seleção' : `Selecionar as ${filtradas.length} visíveis`}</button>}
      </div>
      <div className="max-h-[600px] overflow-auto rounded-lg border border-borda">
        <table className="w-full min-w-[1000px] text-sm tabular-nums">
          <thead className="sticky top-0 z-10 bg-superficie-2 text-left text-xs uppercase text-suave">
            <tr>
              {podeDecidir && <th className="w-10 px-3 py-2"><span className="sr-only">Selecionar</span></th>}
              <th className="px-3 py-2">#</th>
              <th className="px-3 py-2">Evolução</th>
              <th className="px-3 py-2">Colaborador</th>
              <th className="px-3 py-2">Setor · Unidade</th>
              <th className="px-3 py-2">Diretoria</th>
              <th className="px-3 py-2 text-right">Banco</th>
              <th className="px-3 py-2 text-right">Var. semana</th>
              <th className="px-3 py-2 text-right">Dias de folga</th>
              <th className="px-3 py-2 text-right">Custo</th>
              <th className="px-3 py-2 text-center">Risco</th>
            </tr>
          </thead>
          <tbody>
            {filtradas.map((m) => {
              const diff = m.horas - m.horas_ant
              const subiu = m.pos_ant !== null && m.pos !== null ? m.pos_ant - m.pos : 0
              return (
                <tr key={m.colaborador_id} className={`border-t border-borda hover:bg-superficie-2 ${sel.includes(m.colaborador_id) ? 'bg-[#1E1A17]' : ''}`}>
                  {podeDecidir && <td className="px-3 py-2"><input type="checkbox" aria-label={`Selecionar ${m.nome}`} checked={sel.includes(m.colaborador_id)}
                    onChange={() => setSel(sel.includes(m.colaborador_id) ? sel.filter((x) => x !== m.colaborador_id) : [...sel, m.colaborador_id])} className="h-4 w-4 accent-[var(--cor-laranja)]" /></td>}
                  <td className="px-3 py-2 text-neutro">#{m.pos}</td>
                  <td className="px-3 py-2 text-xs font-semibold">
                    {m.pos_ant === null ? <span className="rounded bg-laranja/15 px-1.5 py-0.5 text-laranja">NOVO</span>
                      : subiu > 0 ? <span className="text-ruim">▲ {subiu}<span className="sr-only"> posições acima</span></span>
                      : subiu < 0 ? <span className="text-bom">▼ {Math.abs(subiu)}<span className="sr-only"> posições abaixo</span></span>
                      : <span className="text-suave">=</span>}
                  </td>
                  <th scope="row" className="px-3 py-2 text-left font-medium">
                    {m.nome}<span className="block text-xs font-normal text-suave">{m.matricula} · {m.funcao}</span>
                  </th>
                  <td className="px-3 py-2 text-suave">{m.setor} · {m.unidade}</td>
                  <td className="px-3 py-2 text-suave">{m.diretoria}</td>
                  <td className="px-3 py-2 text-right font-semibold">{fmtHoras(m.horas)}</td>
                  <td className={`px-3 py-2 text-right ${diff > 0 ? 'text-ruim' : diff < 0 ? 'text-bom' : 'text-suave'}`}>{fmtHorasSinal(diff)}</td>
                  <td className="px-3 py-2 text-right">{fmtDec(m.horas / JORNADA_HORAS)}</td>
                  <td className="px-3 py-2 text-right text-suave">{fmtMoeda(m.valor)}</td>
                  <td className="px-3 py-2 text-center"><SeloRisco risco={riscoPorHoras(m.horas)} /></td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </div>
  )
}
