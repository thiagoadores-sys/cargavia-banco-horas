'use client'
import { useMemo, useState, useTransition } from 'react'
import { aceitarCenarios, type Retorno } from '@/app/actions/extra'
import { mudarCenarios, useCenarios } from '@/lib/cenarios'

// pessoas: [horas, valor, índice do setor, id do colaborador], em ordem crescente de horas
type Dados = { setores: string[]; setor_ids?: number[]; pessoas: [number, number, number, number?][]; total_pessoas: number }
const LIMITES = [4, 8, 16, 24, 40, 60, 80, 100, 150, 200]
const JORNADA = 8
const n0 = (v: number) => Math.round(v).toLocaleString('pt-BR')
const pc = (v: number) => `${(v * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`
const brl = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 })

// Simulador: compensar (zerar) o banco de todos que têm até X horas
export function SimuladorCompensacao({ dados, horas, alvo, mes, podeDecidir = false, prazoPadrao }: { dados: Dados; horas: number; alvo: number; mes: string; podeDecidir?: boolean; prazoPadrao: string }) {
  const max = Math.ceil(Math.max(8, ...dados.pessoas.map((p) => p[0])))
  const { limite: x, pct } = useCenarios()
  const setX = (v: number) => mudarCenarios({ limite: v })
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
      <Combinar dados={dados} horas={horas} alvo={alvo} x={x} pct={pct} podeDecidir={podeDecidir} prazoPadrao={prazoPadrao} />
      <p className="text-xs text-neutro">Simulação sobre o saldo da semana selecionada, sem considerar novas horas que entrarem até o fim do mês. O passivo usa o valor real de cada pessoa pela sua convenção.</p>
    </div>
  )
}

// Os dois cenários juntos: quem tem até X h zera o banco; quem está no Top 100 (e não foi zerado) compensa P% do saldo.
// Cada pessoa conta uma vez só, mesmo estando nos dois cenários.
function Combinar({ dados, horas, alvo, x, pct, podeDecidir, prazoPadrao }: { dados: Dados; horas: number; alvo: number; x: number; pct: number; podeDecidir: boolean; prazoPadrao: string }) {
  const [usarA, setA] = useState(true)
  const [usarB, setB] = useState(true)
  const [prazo, setPrazo] = useState(prazoPadrao)
  const [res, setRes] = useState<Retorno>(null)
  const [pend, iniciar] = useTransition()
  const N = dados.pessoas.length
  const inicioTop = Math.max(0, N - 100)
  const calc = (a: boolean, b: boolean) => {
    let n = 0, h = 0, v = 0, ambos = 0
    const porSetor = new Map<number, { colabs: number[]; base: number; comp: number }>()
    dados.pessoas.forEach((p, i) => {
      const zera = a && p[0] <= x, topo = b && i >= inicioTop
      if (!zera && !topo) return
      if (zera && topo) ambos++
      const c = zera ? p[0] : p[0] * (pct / 100)
      n++; h += c; v += p[0] ? p[1] * (c / p[0]) : 0
      const sid = dados.setor_ids?.[p[2]]
      if (sid !== undefined && p[3] !== undefined) {
        const g = porSetor.get(sid) ?? { colabs: [], base: 0, comp: 0 }
        g.colabs.push(p[3]); g.base += p[0]; g.comp += c; porSetor.set(sid, g)
      }
    })
    return { n, h, v, ambos, novo: horas - h, porSetor }
  }
  const linhas = useMemo(() => [
    { id: 'A', rot: `Só compensar quem tem até ${n0(x)} h`, ...calc(true, false) },
    { id: 'B', rot: `Só o Top 100 compensando ${pct}% do saldo`, ...calc(false, true) },
    { id: 'AB', rot: 'Os dois juntos', ...calc(true, true) },
  ], [dados, x, pct, horas]) // eslint-disable-line react-hooks/exhaustive-deps
  const escolhido = usarA && usarB ? linhas[2] : usarA ? linhas[0] : usarB ? linhas[1] : null
  const semIds = !dados.setor_ids

  const aceitar = () => {
    if (!escolhido) return
    const regras = [usarA && `zerar o banco de quem tem até ${n0(x)} h`, usarB && `compensar ${pct}% do saldo de quem está no Top 100`].filter(Boolean).join(' e ')
    const grupos = [...escolhido.porSetor.entries()].map(([setor, g]) => ({ setor, colabs: g.colabs, meta: g.base ? g.comp / g.base : 0 }))
    if (!confirm(`Aceitar o cenário e notificar ${grupos.length} gestor(es) de setor, com ${escolhido.n.toLocaleString('pt-BR')} pessoa(s)?`)) return
    iniciar(async () => setRes(await aceitarCenarios(grupos, {
      titulo: usarA && usarB ? 'Compensar banco: até ' + n0(x) + ' h + Top 100' : usarA ? `Compensar banco de quem tem até ${n0(x)} h` : `Compensar ${pct}% do banco do Top 100`,
      descricao: `Cenário aprovado no painel: ${regras}. Programe as folgas das pessoas listadas até o prazo.`, prazo,
    })))
  }

  return (
    <section aria-labelledby="t-comb" className="grid gap-3 rounded-2xl border border-laranja/60 bg-laranja/5 p-4">
      <h3 id="t-comb" className="text-base font-bold">Combinar com o “E se…?” (Top 100) e decidir</h3>
      <p className="text-xs text-suave">O percentual do Top 100 é o mesmo do simulador “E se…?” acima. Quem está nos dois cenários conta uma vez só (zera o banco).</p>
      <p className="text-sm">Banco total hoje: <strong>{n0(horas)} h</strong> · alvo de {n0(alvo)} h. A coluna “Banco total depois” é o banco de todos, já descontadas as horas compensadas no cenário.</p>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="text-left text-xs uppercase text-suave"><tr className="border-b border-borda"><th className="py-1.5 pr-3">Cenário</th><th className="pr-3">Pessoas</th><th className="pr-3">Horas compensadas</th><th className="pr-3">Banco total depois</th><th className="pr-3">Passivo evitado</th><th>Meta</th></tr></thead>
          <tbody>
            <tr className="border-b border-borda/60 text-suave"><td className="py-1.5 pr-3">Hoje, sem compensar</td><td className="pr-3">—</td><td className="pr-3">—</td><td className="pr-3 tabular-nums">{n0(horas)} h</td><td className="pr-3">—</td><td className={horas <= alvo ? 'text-bom' : 'text-ruim'}>{horas <= alvo ? '✔ bate' : `faltam ${n0(horas - alvo)} h`}</td></tr>
            {linhas.map((l) => (
              <tr key={l.id} className={`border-b border-borda/60 ${escolhido?.id === l.id ? 'bg-laranja/10 font-semibold' : ''}`}>
                <td className="py-1.5 pr-3">{l.rot}{l.id === 'AB' && l.ambos > 0 && <span className="block text-[11px] font-normal text-suave">{n0(l.ambos)} pessoa(s) estão nos dois</span>}</td>
                <td className="pr-3 tabular-nums">{n0(l.n)}</td><td className="pr-3 tabular-nums">{n0(l.h)} h</td>
                <td className="pr-3 tabular-nums">{n0(l.novo)} h <span className="text-[11px] font-normal text-suave">(−{pc(horas ? l.h / horas : 0)})</span></td><td className="pr-3 tabular-nums">{brl(l.v)}</td>
                <td className={l.novo <= alvo ? 'text-bom' : 'text-ruim'}>{l.novo <= alvo ? '✔ bate' : `faltam ${n0(l.novo - alvo)} h`}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {podeDecidir && (
        <div className="flex flex-wrap items-end gap-3">
          <fieldset className="flex flex-wrap gap-3 text-sm"><legend className="sr-only">Cenários a aceitar</legend>
            <label className="flex items-center gap-2"><input type="checkbox" checked={usarA} onChange={() => setA(!usarA)} className="h-4 w-4 accent-[var(--cor-laranja)]" />Até {n0(x)} h</label>
            <label className="flex items-center gap-2"><input type="checkbox" checked={usarB} onChange={() => setB(!usarB)} className="h-4 w-4 accent-[var(--cor-laranja)]" />Top 100 ({pct}%)</label>
          </fieldset>
          <label className="grid gap-1 text-xs text-suave">Prazo para as folgas<input type="date" value={prazo} min={new Date().toISOString().slice(0, 10)} onChange={(e) => setPrazo(e.target.value)} className="rounded-lg border border-borda bg-fundo px-3 py-2 text-sm text-texto" /></label>
          <button type="button" onClick={aceitar} disabled={!escolhido || !escolhido.n || pend || semIds}
            className="min-h-11 rounded-xl bg-laranja px-4 text-sm font-bold text-black disabled:opacity-50">
            {pend ? 'Enviando…' : escolhido ? `Aceitar e notificar gestores (${n0(escolhido.n)} pessoas)` : 'Marque ao menos um cenário'}
          </button>
        </div>
      )}
      {res?.erro && <p role="alert" className="text-sm text-ruim">{res.erro}</p>}
      {res?.ok && <p role="status" className="text-sm text-bom">{res.ok}</p>}
    </section>
  )
}
