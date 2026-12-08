'use client'
import { mudarCenarios, useCenarios } from '@/lib/cenarios'
import { useState } from 'react'

const fh = (h: number) => `${Math.round(h).toLocaleString('pt-BR')} h`

// Simulador "E se…": compensar parte do Top 100 e/ou suspender horas extras até o fechamento do mês
export function Simulador({ horas, alvo, top100, crescimento, semanasRestantes, valorHora, mes }: {
  horas: number; alvo: number; top100: number; crescimento: number; semanasRestantes: number; valorHora: number; mes: string
}) {
  const [aberto, setAberto] = useState(false)
  const { pct } = useCenarios()
  const setPct = (v: number) => mudarCenarios({ pct: v })
  const [semanas, setSemanas] = useState(Math.max(1, semanasRestantes || 4))
  const [he, setHe] = useState(false)
  const compensar = top100 * (pct / 100)
  const altaEvitada = he ? Math.max(0, crescimento) * semanas : 0
  const fechamento = horas + Math.max(0, crescimento) * semanas - compensar - altaEvitada
  const bate = fechamento <= alvo
  const evitado = (compensar + altaEvitada) * valorHora

  if (!aberto) return (
    <button onClick={() => setAberto(true)} className="min-h-11 rounded-xl border border-laranja px-4 text-sm font-bold text-laranja hover:bg-laranja/10">
      ✦ Simular “e se…?”
    </button>
  )
  return (
    <section aria-labelledby="t-sim" className="rounded-2xl border border-laranja bg-superficie p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="t-sim" className="text-lg font-bold">E se…? Simulação de {mes}</h2>
          <p className="text-xs text-suave">Mexa nas alavancas e veja o fechamento antes de decidir. Nada é gravado.</p>
        </div>
        <button onClick={() => setAberto(false)} className="rounded-lg border border-borda px-3 py-1.5 text-sm">Fechar</button>
      </div>
      <div className="mt-5 grid gap-6 lg:grid-cols-[1fr_1fr]">
        <div className="grid content-start gap-5">
          <label className="text-sm font-medium">Compensar <strong className="text-laranja">{pct}%</strong> do banco do Top 100 ({fh(top100)})
            <input type="range" min={0} max={50} step={5} value={pct} onChange={(e) => setPct(Number(e.target.value))} className="mt-2 w-full accent-[var(--cor-laranja)]" />
          </label>
          <label className="text-sm font-medium">Em <strong className="text-laranja">{semanas}</strong> semana(s)
            <input type="range" min={1} max={6} value={semanas} onChange={(e) => setSemanas(Number(e.target.value))} className="mt-2 w-full accent-[var(--cor-laranja)]" />
          </label>
          <label className="flex items-center gap-3 text-sm font-medium">
            <input type="checkbox" checked={he} onChange={() => setHe(!he)} className="h-5 w-5 accent-[var(--cor-laranja)]" />
            Suspender novas horas extras (evita a alta média de {fh(Math.max(0, crescimento))}/semana)
          </label>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div className={`col-span-2 rounded-xl p-4 ${bate ? 'bg-bom/10 text-bom' : 'bg-ruim/10 text-ruim'}`}>
            <p className="text-xs font-semibold uppercase tracking-wider">Fechamento previsto</p>
            <p className="text-3xl font-extrabold tabular-nums">{fh(fechamento)}</p>
            <p className="text-sm font-semibold">{bate ? '✔ Bate a meta' : `✖ Fica ${fh(fechamento - alvo)} acima do alvo (${fh(alvo)})`}</p>
          </div>
          <div className="rounded-xl bg-superficie-2 p-3"><p className="text-xs text-suave">Passivo evitado</p><p className="text-lg font-bold">{evitado.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 })}</p></div>
          <div className="rounded-xl bg-superficie-2 p-3"><p className="text-xs text-suave">Folgas necessárias</p><p className="text-lg font-bold">{Math.round(compensar / 8.8).toLocaleString('pt-BR')} dias</p><p className="text-xs text-suave">≈ {Math.round(compensar / 8.8 / semanas).toLocaleString('pt-BR')} por semana</p></div>
        </div>
      </div>
    </section>
  )
}
