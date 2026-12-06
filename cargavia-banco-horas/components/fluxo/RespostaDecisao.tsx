'use client'
import { useActionState, useState } from 'react'
import { responderDecisao, type Retorno } from '@/app/actions/fluxo'
import { MOTIVOS_RECUSA } from '@/lib/fluxo'
import { campo } from '@/lib/ui'

const b = 'inline-flex min-h-10 items-center justify-center rounded-lg px-4 text-sm font-semibold'

// Aceitar · propor outra data · recusar (com motivo obrigatório)
export function RespostaDecisao({ id, hoje, semAceitar = false }: { id: string; hoje: string; semAceitar?: boolean }) {
  const [modo, setModo] = useState<'nada' | 'propor' | 'recusar'>('nada')
  const [estado, acao, pendente] = useActionState<Retorno, FormData>(responderDecisao, null)
  if (estado?.ok) return <p role="status" className="mt-3 text-sm font-semibold text-bom">✔ {estado.ok}</p>
  return (
    <form action={acao} className="mt-3 grid gap-3">
      <input type="hidden" name="id" value={id} />
      {modo === 'nada' && (
        <div className="flex flex-wrap gap-2">
          {!semAceitar && <button name="acao" value="aceitar" disabled={pendente} className={`${b} bg-laranja text-black hover:bg-laranja-forte`}>Aceitar</button>}
          <button type="button" onClick={() => setModo('propor')} className={`${b} border border-borda hover:border-laranja`}>Propor outra data</button>
          <button type="button" onClick={() => setModo('recusar')} className={`${b} border border-ruim/60 text-ruim hover:bg-ruim/10`}>Recusar</button>
        </div>
      )}
      {modo === 'propor' && (
        <div className="grid gap-3 rounded-xl bg-fundo p-3">
          <label className="text-sm font-medium">Nova data para concluir<input type="date" name="data" min={hoje} required className={campo} /></label>
          <label className="text-sm font-medium">Motivo (vai para a diretoria)<textarea name="texto" rows={2} className={campo} placeholder="Ex.: inventário de fim de ano na semana do dia 15" /></label>
          <div className="flex gap-2">
            <button name="acao" value="propor" disabled={pendente} className={`${b} bg-laranja text-black`}>Enviar proposta</button>
            <button type="button" onClick={() => setModo('nada')} className={`${b} border border-borda`}>Cancelar</button>
          </div>
        </div>
      )}
      {modo === 'recusar' && (
        <div className="grid gap-3 rounded-xl border border-ruim/40 bg-fundo p-3">
          <p className="text-xs font-bold text-ruim">Recusar exige justificativa. A diretoria decide se aceita a recusa.</p>
          <fieldset className="flex flex-wrap gap-2"><legend className="mb-2 text-sm font-medium">Motivo</legend>
            {MOTIVOS_RECUSA.map((m) => (
              <label key={m} className="flex items-center gap-2 rounded-full border border-borda px-3 py-1.5 text-sm has-[:checked]:border-laranja has-[:checked]:text-laranja">
                <input type="radio" name="motivo" value={m} required className="accent-[var(--cor-laranja)]" />{m}
              </label>
            ))}
          </fieldset>
          <label className="text-sm font-medium">Explique<textarea name="texto" rows={2} required className={campo} placeholder="Ex.: semana de Black Friday, a operação não comporta folgas agora." /></label>
          <label className="text-sm font-medium">Quando dá para começar? (opcional)<input type="date" name="data" min={hoje} className={campo} /></label>
          <div className="flex gap-2">
            <button name="acao" value="recusar" disabled={pendente} className={`${b} bg-ruim text-black`}>Enviar recusa</button>
            <button type="button" onClick={() => setModo('nada')} className={`${b} border border-borda`}>Cancelar</button>
          </div>
        </div>
      )}
      {estado?.erro && <p role="alert" className="text-sm text-ruim">⚠ {estado.erro}</p>}
    </form>
  )
}
