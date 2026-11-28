'use client'
import { useMemo, useState } from 'react'
import type { TopMov } from '@/lib/dados'
import { fmtDec, fmtHoras, fmtHorasSinal, fmtMoeda } from '@/lib/format'
import { FAIXAS, JORNADA_HORAS, riscoPorHoras } from '@/lib/regras'
import { select } from '@/lib/ui'
import { SeloRisco } from './ui'

export function TopTable({ linhas }: { linhas: TopMov[] }) {
  const [busca, setBusca] = useState('')
  const [risco, setRisco] = useState('')

  const filtradas = useMemo(() => {
    const t = busca.trim().toLowerCase()
    return linhas.filter((m) => {
      const texto = `${m.nome} ${m.matricula} ${m.funcao} ${m.setor} ${m.unidade} ${m.diretoria}`.toLowerCase()
      return (!t || texto.includes(t)) && (!risco || riscoPorHoras(m.horas) === risco)
    })
  }, [linhas, busca, risco])

  return (
    <div>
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
      </div>
      <div className="max-h-[600px] overflow-auto rounded-lg border border-borda">
        <table className="w-full min-w-[1000px] text-sm tabular-nums">
          <thead className="sticky top-0 z-10 bg-superficie-2 text-left text-xs uppercase text-suave">
            <tr>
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
                <tr key={m.colaborador_id} className="border-t border-borda hover:bg-superficie-2">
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
