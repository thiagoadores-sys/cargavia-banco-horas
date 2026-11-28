'use client'
import { useState, useTransition } from 'react'
import { enviarDecisoes, type Retorno } from '@/app/actions/extra'

type Pessoa = { id: number; nome: string; funcao: string; horas: number }
export type SetorInfo = {
  id: number; nome: string; quadrante: string; defasagem: number; vagas: number; limite: number; ocupado: number
  pessoas: number; horas: number; hp: number; ferias: number; topo: Pessoa[]
}
const ACAO: Record<string, string> = {
  Contratar: 'Vagas abertas e banco alto: o banco nasce da falta de gente. Priorizar a reposição antes de cobrar compensação.',
  'Compensar folgas': 'Quadro completo e banco alto: dá para programar folgas sem contratar.',
  'Repor vagas': 'Há vagas, mas o banco ainda está controlado. Repor antes que vire banco.',
  'Sob controle': 'Quadro e banco dentro do esperado. Só acompanhar.',
}
const fh = (h: number) => `${Math.round(h).toLocaleString('pt-BR')} h`

export function SetorCard({ s, media, podeDecidir, hoje }: { s: SetorInfo; media: number; podeDecidir: boolean; hoje: string }) {
  const [aberto, setAberto] = useState(false)
  const [sel, setSel] = useState<number[]>(s.topo.filter((p) => p.horas >= 100).map((p) => p.id))
  const [contratar, setContratar] = useState(Math.min(s.vagas, 3))
  const [res, setRes] = useState<Retorno>(null)
  const [pend, iniciar] = useTransition()
  // Simulação simples: cada contratado absorve ~ a hora extra média por pessoa do setor
  const novoHp = s.horas / (s.pessoas + contratar)
  const quedaSemana = contratar * Math.max(1, s.hp * 0.08)
  const semanas = s.hp > media ? Math.ceil((s.hp - media) * s.pessoas / Math.max(1, quedaSemana)) : 0
  const prazo = new Date(new Date(hoje + 'T12:00:00').getTime() + 14 * 864e5).toISOString().slice(0, 10)
  const enviar = () => iniciar(async () => {
    const tipo = s.quadrante === 'Contratar' || s.quadrante === 'Repor vagas' ? 'contratar' : 'folgas'
    setRes(await enviarDecisoes([{ setor: s.id, colabs: sel }], {
      tipo, titulo: tipo === 'contratar' ? `Repor ${s.vagas} vaga(s) e compensar os maiores bancos` : 'Programar folgas para os maiores bancos',
      descricao: ACAO[s.quadrante], meta: 10, prazo,
    }))
  })
  return (
    <div className={`overflow-hidden rounded-xl border ${aberto ? 'border-laranja bg-[#1E1A17]' : 'border-borda bg-superficie-2'}`}>
      <button onClick={() => setAberto(!aberto)} aria-expanded={aberto} className="block w-full px-4 py-3 text-left">
        <span className="flex items-center justify-between gap-2"><span className="text-sm font-semibold">{s.nome}</span><span aria-hidden="true" className="text-xs text-neutro">{aberto ? '▲' : '▼'}</span></span>
        <span className="mt-1 block text-xs text-suave">{s.vagas} vaga(s) · {(s.defasagem * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}% de defasagem · {s.hp.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} h por pessoa · {fh(s.horas)}</span>
      </button>
      {aberto && (
        <div className="grid gap-3 px-4 pb-4">
          <div className="grid grid-cols-2 gap-2 text-sm">
            {[['Vagas em aberto', `${s.vagas} de ${s.limite}`], ['Pessoas', String(s.pessoas)], ['Dias de folga', Math.round(s.horas / 8.8).toLocaleString('pt-BR')], ['De férias', String(s.ferias)]].map(([t, v]) => (
              <div key={t} className="rounded-lg bg-superficie p-2"><p className="text-[11px] text-suave">{t}</p><p className="font-bold">{v}</p></div>
            ))}
          </div>
          <p className="text-xs text-texto/80">{ACAO[s.quadrante]}</p>
          {s.vagas > 0 && (
            <div className="rounded-lg bg-superficie p-3">
              <div className="flex items-center justify-between gap-2 text-sm"><span className="font-semibold">E se contratarmos?</span>
                <span className="flex items-center gap-2">
                  <button aria-label="Menos uma" onClick={() => setContratar(Math.max(0, contratar - 1))} className="h-8 w-8 rounded border border-borda">−</button>
                  <span className="w-20 text-center font-bold">{contratar} pessoa(s)</span>
                  <button aria-label="Mais uma" onClick={() => setContratar(Math.min(s.vagas, contratar + 1))} className="h-8 w-8 rounded border border-borda">+</button>
                </span>
              </div>
              <p className="mt-2 text-xs text-suave">Banco por pessoa cai de {s.hp.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} h para {novoHp.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} h na divisão{semanas ? ` e o setor sai do quadrante em ~${semanas} semana(s)` : ''}. Estimativa simples, para conversa.</p>
            </div>
          )}
          {podeDecidir && (
            <fieldset>
              <legend className="mb-1 text-xs font-semibold text-suave">Pessoas para comunicar ao gestor</legend>
              <div className="grid max-h-48 gap-1 overflow-y-auto">
                {s.topo.map((p) => (
                  <label key={p.id} className="flex items-center gap-2 rounded bg-superficie px-2 py-1.5 text-xs">
                    <input type="checkbox" checked={sel.includes(p.id)} onChange={() => setSel(sel.includes(p.id) ? sel.filter((x) => x !== p.id) : [...sel, p.id])} className="accent-[var(--cor-laranja)]" />
                    <span className="flex-1">{p.nome} <span className="text-suave">· {p.funcao}</span></span><strong>{fh(p.horas)}</strong>
                  </label>
                ))}
              </div>
              <button onClick={enviar} disabled={pend || !sel.length} className="mt-2 min-h-10 w-full rounded-lg bg-laranja px-4 text-sm font-bold text-black disabled:opacity-50">{pend ? 'Enviando…' : `Comunicar gestor (${sel.length})`}</button>
              {res?.ok && <p role="status" className="mt-2 text-xs text-bom">✔ {res.ok}</p>}
              {res?.erro && <p role="alert" className="mt-2 text-xs text-ruim">⚠ {res.erro}</p>}
            </fieldset>
          )}
        </div>
      )}
    </div>
  )
}
