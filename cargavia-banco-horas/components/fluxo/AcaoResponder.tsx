'use client'
import { useState, useTransition } from 'react'
import { responderAcao, type Retorno } from '@/app/actions/fluxo'
import { campo } from '@/lib/ui'

// Responder uma ação do plano: quem, quando, como e andamento
export function AcaoResponder({ id, indice, inicial, hoje }: {
  id: string; indice: number; hoje: string
  inicial: { responsavel: string; prazo: string; como: string; status: string }
}) {
  const [aberto, setAberto] = useState(false)
  const [v, setV] = useState(inicial)
  const [res, setRes] = useState<Retorno>(null)
  const [pend, iniciar] = useTransition()
  const salvar = (extra?: Partial<typeof v>) => iniciar(async () => { const nv = { ...v, ...extra }; setV(nv); setRes(await responderAcao(id, indice, nv)) })
  const b = 'inline-flex min-h-11 items-center justify-center rounded-lg px-4 text-sm font-semibold disabled:opacity-50'
  if (!aberto) return (
    <div className="flex flex-wrap gap-2">
      <button type="button" onClick={() => setAberto(true)} className={`${b} border border-laranja text-laranja`}>Responder</button>
      {inicial.responsavel && inicial.prazo && inicial.status !== 'feito' && (
        <button type="button" disabled={pend} onClick={() => salvar({ status: inicial.status === 'a_fazer' ? 'andamento' : 'feito' })} className={`${b} border border-borda`}>
          {inicial.status === 'a_fazer' ? 'Iniciar' : 'Marcar como feita'}
        </button>
      )}
      {res?.ok && <p role="status" className="w-full text-xs text-bom">✔ {res.ok}</p>}
      {res?.erro && <p role="alert" className="w-full text-xs text-ruim">⚠ {res.erro}</p>}
    </div>
  )
  return (
    <div className="grid gap-2 rounded-xl border border-borda bg-superficie-2 p-3 sm:grid-cols-4">
      <label className="grid gap-1 text-xs text-suave sm:col-span-2">Quem *<input value={v.responsavel} onChange={(e) => setV({ ...v, responsavel: e.target.value })} placeholder="Quem tem autonomia?" className={campo} /></label>
      <label className="grid gap-1 text-xs text-suave">Quando *<input type="date" value={v.prazo} min={hoje} onChange={(e) => setV({ ...v, prazo: e.target.value })} className={campo} /></label>
      <label className="grid gap-1 text-xs text-suave">Andamento
        <select value={v.status} onChange={(e) => setV({ ...v, status: e.target.value })} className={campo}>
          <option value="a_fazer">A fazer</option><option value="andamento">Em andamento</option><option value="feito">Feito</option>
        </select>
      </label>
      <label className="grid gap-1 text-xs text-suave sm:col-span-4">Como<textarea value={v.como} onChange={(e) => setV({ ...v, como: e.target.value })} rows={2} placeholder="Quais passos? Como saber que terminou?" className={campo} /></label>
      <div className="flex flex-wrap items-center gap-2 sm:col-span-4">
        <button type="button" disabled={pend} onClick={() => salvar()} className={`${b} bg-laranja text-black`}>{pend ? 'Salvando…' : 'Salvar'}</button>
        <button type="button" onClick={() => setAberto(false)} className={`${b} border border-borda`}>Fechar</button>
        {res?.ok && <p role="status" className="text-xs text-bom">✔ {res.ok}</p>}
        {res?.erro && <p role="alert" className="text-xs text-ruim">⚠ {res.erro}</p>}
      </div>
    </div>
  )
}
