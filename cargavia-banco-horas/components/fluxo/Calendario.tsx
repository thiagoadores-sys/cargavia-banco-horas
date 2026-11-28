'use client'
import { useMemo, useState, useTransition } from 'react'
import { agendarFolgas } from '@/app/actions/fluxo'
import { ESCALAS, trabalha, horasTxt, type Escala } from '@/lib/fluxo'

type Pessoa = { id: number; nome: string; horas: number; escala: Escala; inicio: string }
type Sel = { tipo: 'dia' | 'cedo' | 'tarde'; horas: number }
const SEM = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb']
const FER: Record<string, string> = { '2026-12-25': 'Natal', '2027-01-01': 'Ano-novo', '2027-02-16': 'Carnaval' }
const iso = (y: number, m: number, d: number) => `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`
const rot = (s: string) => { const [y, m, d] = s.split('-').map(Number); return `${SEM[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]}, ${String(d).padStart(2, '0')}/${String(m).padStart(2, '0')}` }
const curto = (n: string) => { const p = n.split(' '); return `${p[0]} ${p.at(-1)}` }

export function Calendario({ equipe, iniciais, hoje, fora }: { equipe: Pessoa[]; iniciais: number[]; hoje: string; fora: Record<string, number> }) {
  const [pes, setPes] = useState<number[]>(iniciais)
  const [mes, setMes] = useState(() => { const [y, m] = hoje.split('-').map(Number); return { y, m: m - 1 } })
  const [dias, setDias] = useState<Record<string, Sel>>({})
  const [msg, setMsg] = useState<{ erro?: string; ok?: string } | null>(null)
  const [pendente, iniciar] = useTransition()
  const sel = equipe.filter((p) => pes.includes(p.id))
  const jMin = sel.length ? Math.min(...sel.map((p) => ESCALAS[p.escala].jornada)) : 8.8
  const lista = Object.keys(dias).sort()

  const porPessoa = useMemo(() => sel.map((p) => {
    const hs = lista.filter((d) => trabalha(p.escala, p.inicio, d)).map((d) => (dias[d].tipo === 'dia' ? ESCALAS[p.escala].jornada : Math.min(dias[d].horas, ESCALAS[p.escala].jornada - 1)))
    return { p, n: hs.length, tot: hs.reduce((a, h) => a + h, 0) }
  }), [sel, lista, dias])
  const total = porPessoa.reduce((a, x) => a + x.tot, 0)

  const off = new Date(Date.UTC(mes.y, mes.m, 1)).getUTCDay()
  const nd = new Date(Date.UTC(mes.y, mes.m + 1, 0)).getUTCDate()
  const celulas: (string | null)[] = [...Array(off).fill(null), ...Array.from({ length: nd }, (_, i) => iso(mes.y, mes.m, i + 1))]
  const mudarMes = (d: number) => setMes(({ y, m }) => { const t = m + d; return { y: y + Math.floor(t / 12), m: ((t % 12) + 12) % 12 } })
  const nomeMes = new Date(Date.UTC(mes.y, mes.m, 1)).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric', timeZone: 'UTC' })

  const avisos: string[] = []
  const estoura = porPessoa.filter((x) => x.tot > x.p.horas).map((x) => curto(x.p.nome))
  if (estoura.length) avisos.push(`Mais horas do que o saldo de ${estoura.join(', ')}.`)
  const lotado = lista.filter((d) => (fora[d] ?? 0) + sel.length >= 4).map((d) => rot(d).split(', ')[1])
  if (lotado.length) avisos.push(`Em ${lotado.join(', ')} a equipe fica com 4 ou mais pessoas fora: confirme a cobertura.`)
  const foraEsc = sel.length > 1 ? porPessoa.filter((x) => x.n < lista.length).map((x) => curto(x.p.nome)) : []
  if (foraEsc.length) avisos.push(`Dias fora da escala não contam para ${foraEsc.join(', ')}.`)

  function enviar() {
    setMsg(null)
    iniciar(async () => {
      const r = await agendarFolgas(pes, lista.map((d) => ({ dia: d, tipo: dias[d].tipo, horas: dias[d].tipo === 'dia' ? null : dias[d].horas })))
      setMsg(r)
      if (r?.ok) setDias({})
    })
  }

  return (
    <div className="grid gap-5">
      <fieldset>
        <legend className="mb-2 text-sm font-semibold">Para quem</legend>
        <div className="flex flex-wrap gap-2">
          {equipe.map((p) => {
            const on = pes.includes(p.id)
            return (
              <button key={p.id} type="button" aria-pressed={on} onClick={() => setPes(on ? pes.filter((x) => x !== p.id) : [...pes, p.id])}
                className={`min-h-9 rounded-full border px-3 text-xs font-semibold ${on ? 'border-laranja bg-laranja text-black' : 'border-borda text-suave hover:border-laranja'}`}>
                {curto(p.nome)} · {horasTxt(p.horas)} · {p.escala}
              </button>
            )
          })}
        </div>
      </fieldset>
      {sel.length > 0 && (
        <div className="rounded-xl border border-sky-900 bg-sky-950/40 p-3 text-sm text-sky-100">
          <p className="text-xs font-bold text-sky-300">Jornada e escala · definem quanto o banco deve descer</p>
          {sel.map((p) => <p key={p.id}>{curto(p.nome)}: {p.escala} · {ESCALAS[p.escala].texto}</p>)}
        </div>
      )}
      <div className="grid gap-6 lg:grid-cols-2">
        <div>
          <div className="mb-2 flex items-center justify-between">
            <button type="button" onClick={() => mudarMes(-1)} aria-label="Mês anterior" className="h-9 w-9 rounded-lg border border-borda">‹</button>
            <p className="font-bold capitalize">{nomeMes}</p>
            <button type="button" onClick={() => mudarMes(1)} aria-label="Próximo mês" className="h-9 w-9 rounded-lg border border-borda">›</button>
          </div>
          <div className="grid grid-cols-7 gap-1 text-center">
            {['D', 'S', 'T', 'Q', 'Q', 'S', 'S'].map((d, i) => <span key={i} className="text-xs text-neutro" aria-hidden="true">{d}</span>)}
            {celulas.map((d, i) => {
              if (!d) return <span key={`v${i}`} />
              const fer = FER[d]; const passado = d < hoje
              const trab = !sel.length || sel.some((p) => trabalha(p.escala, p.inicio, d))
              const plantao = sel.some((p) => ESCALAS[p.escala].ciclo > 0 && trabalha(p.escala, p.inicio, d))
              const bloq = !!fer || passado || !trab
              const on = !!dias[d]; const f = fora[d] ?? 0
              const sub = fer ?? (on ? (dias[d].tipo === 'dia' ? (sel.length === 1 ? horasTxt(ESCALAS[sel[0].escala].jornada) : 'dia') : horasTxt(dias[d].horas)) : !trab ? 'folga' : f ? `${f} fora` : plantao ? 'plantão' : '')
              return (
                <button key={d} type="button" disabled={bloq} aria-pressed={on}
                  aria-label={`${rot(d)}${fer ? ', feriado' : ''}${!trab ? ', folga da escala' : ''}${plantao ? ', plantão' : ''}${f ? `, ${f} da equipe fora` : ''}`}
                  onClick={() => setDias((x) => { const n = { ...x }; if (n[d]) delete n[d]; else n[d] = { tipo: 'dia', horas: 2 }; return n })}
                  className={`flex min-h-12 flex-col items-center justify-center rounded-lg border text-sm font-semibold ${on ? 'border-laranja bg-laranja text-black' : bloq ? 'cursor-not-allowed border-transparent bg-fundo text-neutro/60' : plantao ? 'border-sky-800 bg-superficie-2' : f >= 2 ? 'border-laranja/40 bg-superficie-2' : 'border-borda bg-superficie-2 hover:border-laranja'}`}>
                  {Number(d.slice(8))}<span className={`text-[9px] ${on ? 'text-black' : plantao ? 'text-sky-300' : 'text-suave'}`}>{sub}</span>
                </button>
              )
            })}
          </div>
          <p className="mt-2 text-xs text-suave">Azul = plantão. Dias de folga da escala e feriados ficam bloqueados. “2 fora” = colegas já de folga.</p>
        </div>
        <div className="grid content-start gap-2">
          <p className="flex justify-between text-sm font-bold">Dias escolhidos <span className="text-laranja">{horasTxt(total)} em {lista.length} dia(s)</span></p>
          {lista.length === 0 && <p className="rounded-xl border border-dashed border-borda p-6 text-center text-sm text-suave">Clique nos dias do calendário. Dá para escolher vários.</p>}
          {lista.map((d) => {
            const x = dias[d]
            const set = (v: Partial<Sel>) => setDias((o) => ({ ...o, [d]: { ...o[d], ...v } }))
            return (
              <div key={d} className="grid gap-2 rounded-xl border border-borda bg-superficie-2 p-3">
                <p className="flex justify-between font-bold capitalize">{rot(d)}<button type="button" aria-label={`Remover ${rot(d)}`} onClick={() => setDias((o) => { const n = { ...o }; delete n[d]; return n })} className="text-suave">✕</button></p>
                <div className="flex gap-1" role="group" aria-label="Tipo de folga">
                  {([['dia', 'Dia inteiro'], ['cedo', 'Sair mais cedo'], ['tarde', 'Entrar mais tarde']] as const).map(([t, r]) => (
                    <button key={t} type="button" aria-pressed={x.tipo === t} onClick={() => set({ tipo: t })}
                      className={`min-h-9 flex-1 rounded-lg border px-2 text-xs font-semibold ${x.tipo === t ? 'border-laranja bg-laranja/10 text-laranja' : 'border-borda text-suave'}`}>{r}</button>
                  ))}
                </div>
                <div className="flex items-center gap-2 text-xs text-suave">
                  {x.tipo !== 'dia' && (
                    <span className="flex items-center gap-1">
                      <button type="button" aria-label="Menos uma hora" onClick={() => set({ horas: Math.max(1, x.horas - 1) })} className="h-8 w-8 rounded border border-borda text-texto">−</button>
                      <span className="w-10 text-center font-bold text-texto">{x.horas} h</span>
                      <button type="button" aria-label="Mais uma hora" onClick={() => set({ horas: Math.min(Math.floor(jMin - 0.01), x.horas + 1) })} className="h-8 w-8 rounded border border-borda text-texto">+</button>
                    </span>
                  )}
                  {x.tipo === 'dia' ? `Folga do dia todo · ${sel.length === 1 ? horasTxt(ESCALAS[sel[0].escala].jornada) : 'a jornada de cada um'}` : x.tipo === 'cedo' ? `Sai ${x.horas} h antes do fim do turno` : `Entra ${x.horas} h depois do início`}
                </div>
              </div>
            )
          })}
        </div>
      </div>
      {avisos.length > 0 && <p role="alert" className="rounded-xl border border-laranja/40 bg-laranja/5 px-4 py-3 text-sm text-laranja">⚠ {avisos.join(' ')}</p>}
      {msg?.erro && <p role="alert" className="text-sm text-ruim">⚠ {msg.erro}</p>}
      {msg?.ok && <p role="status" className="rounded-xl border border-bom/40 bg-bom/10 px-4 py-3 text-sm text-bom">✔ {msg.ok}</p>}
      <div className="flex flex-wrap items-center gap-3 border-t border-borda pt-4">
        <p className="flex-1 text-sm text-suave">
          {!sel.length ? 'Escolha ao menos uma pessoa.' : sel.length === 1 ? `Banco de ${curto(sel[0].nome)}: ${horasTxt(sel[0].horas)} → ${horasTxt(Math.max(0, sel[0].horas - total))} · o banco deve descer ${horasTxt(total)}` : porPessoa.map((x) => `${curto(x.p.nome)} ${horasTxt(x.tot)}`).join(' · ')}
        </p>
        <button type="button" onClick={enviar} disabled={!sel.length || !total || pendente}
          className="min-h-11 rounded-xl bg-laranja px-5 font-bold text-black hover:bg-laranja-forte disabled:cursor-not-allowed disabled:bg-superficie-2 disabled:text-neutro">
          {pendente ? 'Enviando…' : 'Enviar ao RH para aprovação'}
        </button>
      </div>
    </div>
  )
}
