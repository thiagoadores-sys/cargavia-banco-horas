'use client'
import { useMemo, useState } from 'react'

type Dados = { setores: string[]; pessoas: [number, number, number][]; total_pessoas: number }
const LIMITES = [4, 8, 16, 24, 40, 60, 80, 100, 150, 200]
const JORNADA = 8
const n0 = (v: number) => Math.round(v).toLocaleString('pt-BR')
const pc = (v: number) => `${(v * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`
const brl = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 })

// Simulador: compensar (zerar) o banco de todos que têm até X horas
export function SimuladorCompensacao({ dados, horas, alvo, mes }: { dados: Dados; horas: number; alvo: number; mes: string }) {
  const max = Math.ceil(Math.max(8, ...dados.pessoas.map((p) => p[0])))
  const [x, setX] = useState(24)
  const precisa = Math.max(0, horas - alvo)
  const cenario = (lim: number) => {
    let n = 0, h = 0, v = 0
    for (const p of dados.pessoas) { if (p[0] > lim) break; n++; h += p[0]; v += p[1] }
    const novo = horas - h
    return { lim, n, h, v, novo, dias: h / JORNADA, bate: novo <= alvo, pctQuadro: dados.total_pessoas ? n / dados.total_pessoas : 0, pctBanco: horas ? h / horas : 0 }
  }
  const atual = useMemo(() => cenario(x), [x, dados]) // eslint-disable-line react-hooks/exhaustive-deps
  const tabela = useMemo(() => LIMITES.filter((l) => l <= Math.max(max, 4)).map(cenario), [dados]) // eslint-disable-line react-hooks/exhaustive-deps
  // Menor limite que bate a meta
  const minimo = useMemo(() => {
    if (precisa <= 0) return 0
    let h = 0
    for (const p of dados.pessoas) { h += p[0]; if (h >= precisa) return Math.ceil(p[0]) }
    return null
  }, [dados, precisa])
  const porSetor = useMemo(() => {
    const m = new Map<number, { n: number; h: number }>()
    for (const p of dados.pessoas) { if (p[0] > x) break; const s = m.get(p[2]) ?? { n: 0, h: 0 }; s.n++; s.h += p[0]; m.set(p[2], s) }
    return [...m.entries()].map(([i, s]) => ({ nome: dados.setores[i], ...s })).sort((a, b) => b.h - a.h).slice(0, 8)
  }, [x, dados])
  const maxSetor = Math.max(1, ...porSetor.map((s) => s.h))

  return (
    <div className="grid gap-5">
      <div className="flex flex-wrap items-end gap-4">
        <label className="grid gap-1 text-sm font-medium">Compensar todos com até
          <span className="flex items-center gap-2">
            <input type="number" min={1} max={max} value={x} onChange={(e) => setX(Math.max(1, Math.min(max, Number(e.target.value) || 1)))} className="w-24 rounded-lg border border-borda bg-fundo px-3 py-2 text-lg font-bold" aria-describedby="sim-c-ajuda" />
            <span className="text-lg font-bold">horas</span>
          </span>
        </label>
        <input type="range" min={1} max={Math.min(max, 250)} value={Math.min(x, 250)} onChange={(e) => setX(Number(e.target.value))} aria-label="Limite de horas" className="min-w-48 flex-1 accent-[var(--cor-laranja)]" />
      </div>
      <p id="sim-c-ajuda" className="text-xs text-suave">Cada pessoa com saldo até o limite folga o suficiente para zerar o banco. Quem tem mais que o limite não entra no cenário.</p>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-xl border border-borda p-4"><p className="text-xs text-suave">Pessoas compensadas</p><p className="text-2xl font-bold">{n0(atual.n)}</p><p className="text-xs text-suave">{pc(atual.pctQuadro)} do quadro</p></div>
        <div className="rounded-xl border border-borda p-4"><p className="text-xs text-suave">Horas compensadas</p><p className="text-2xl font-bold">{n0(atual.h)} h</p><p className="text-xs text-suave">{pc(atual.pctBanco)} do banco · ≈ {n0(atual.dias)} dias de folga</p></div>
        <div className={`rounded-xl border p-4 ${atual.bate ? 'border-bom/60' : 'border-ruim/60'}`}><p className="text-xs text-suave">Novo saldo × alvo de {mes}</p><p className="text-2xl font-bold">{n0(atual.novo)} h</p>
          <p className={`text-xs font-semibold ${atual.bate ? 'text-bom' : 'text-ruim'}`}>{atual.bate ? `✔ bate a meta (alvo ${n0(alvo)} h)` : `✖ faltam ${n0(atual.novo - alvo)} h para o alvo`}</p></div>
        <div className="rounded-xl border border-laranja p-4"><p className="text-xs text-suave">Passivo evitado</p><p className="text-2xl font-bold">{brl(atual.v)}</p><p className="text-xs text-suave">valor que deixa de ser pago</p></div>
      </div>

      <p className={`rounded-lg px-3 py-2 text-sm ${minimo === null ? 'bg-ruim/10 text-ruim' : 'bg-superficie-2'}`}>
        {precisa <= 0 ? '✔ O banco já está abaixo do alvo do mês.'
          : minimo === null ? `Mesmo compensando todos, a redução não chega às ${n0(precisa)} h necessárias: é preciso também reduzir quem tem os maiores bancos.`
          : <>Para bater a meta é preciso reduzir {n0(precisa)} h: <strong>compense quem tem até {n0(minimo)} h</strong>. <button type="button" onClick={() => setX(minimo)} className="ml-1 font-semibold text-laranja underline">Ver esse cenário</button></>}
      </p>

      <div className="grid gap-5 xl:grid-cols-[1.4fr_1fr]">
        <div className="overflow-x-auto">
          <p className="mb-2 text-sm font-semibold">Todos os cenários</p>
          <table className="w-full text-sm">
            <thead className="text-left text-xs uppercase text-suave"><tr className="border-b border-borda"><th className="py-1.5 pr-3">Até</th><th className="pr-3">Pessoas</th><th className="pr-3">Horas</th><th className="pr-3">Dias de folga</th><th className="pr-3">Novo saldo</th><th className="pr-3">Passivo evitado</th><th>Meta</th></tr></thead>
            <tbody>
              {tabela.map((c) => (
                <tr key={c.lim} onClick={() => setX(c.lim)} className={`cursor-pointer border-b border-borda/60 hover:bg-superficie-2 ${c.lim === x ? 'bg-laranja/10 font-semibold' : ''}`}>
                  <td className="py-1.5 pr-3"><button type="button" onClick={() => setX(c.lim)} className="underline-offset-2 hover:underline">{c.lim} h</button></td>
                  <td className="pr-3 tabular-nums">{n0(c.n)} <span className="text-xs text-suave">({pc(c.pctQuadro)})</span></td>
                  <td className="pr-3 tabular-nums">{n0(c.h)} h</td><td className="pr-3 tabular-nums">{n0(c.dias)}</td>
                  <td className="pr-3 tabular-nums">{n0(c.novo)} h</td><td className="pr-3 tabular-nums">{brl(c.v)}</td>
                  <td className={c.bate ? 'text-bom' : 'text-ruim'}>{c.bate ? '✔ bate' : `faltam ${n0(c.novo - alvo)} h`}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div>
          <p className="mb-2 text-sm font-semibold">Setores que mais compensam com até {n0(x)} h</p>
          {porSetor.length === 0 ? <p className="text-sm text-suave">Ninguém com saldo até esse limite.</p> : (
            <ul className="grid gap-2">{porSetor.map((s) => (
              <li key={s.nome} className="grid gap-1 text-xs">
                <span className="flex justify-between gap-2"><span>{s.nome}</span><span className="tabular-nums text-suave">{n0(s.n)} pessoas · <strong className="text-texto">{n0(s.h)} h</strong></span></span>
                <span className="h-2 overflow-hidden rounded bg-superficie-2"><span className="block h-full bg-laranja" style={{ width: `${(s.h / maxSetor) * 100}%` }} /></span>
              </li>))}</ul>
          )}
        </div>
      </div>
      <p className="text-xs text-neutro">Simulação sobre o saldo da semana selecionada, sem considerar novas horas que entrarem até o fim do mês. O passivo usa o valor real de cada pessoa pela sua convenção.</p>
    </div>
  )
}
