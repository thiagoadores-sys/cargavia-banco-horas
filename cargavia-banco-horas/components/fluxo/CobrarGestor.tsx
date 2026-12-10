'use client'
import { useActionState, useState } from 'react'
import { cobrarGestor, type Retorno } from '@/app/actions/extra'

// Botão "Cobrar gestor": abre a mensagem já escrita com as pendências; o gestor recebe por notificação
export function CobrarGestor({ setor, gestor, sugestao }: { setor: number; gestor: string; sugestao: string }) {
  const [aberto, setAberto] = useState(false)
  const [res, acao, pend] = useActionState<Retorno, FormData>(cobrarGestor, null)
  if (res?.ok) return <p role="status" className="text-xs text-bom">✔ {res.ok}</p>
  if (!aberto) return (
    <button type="button" onClick={() => setAberto(true)} className="min-h-10 rounded-lg border border-laranja px-3 text-sm font-semibold text-laranja">Cobrar gestor</button>
  )
  return (
    <form action={acao} className="grid w-full gap-2">
      <input type="hidden" name="setor" value={setor} />
      <label className="grid gap-1 text-xs text-suave">Mensagem para {gestor}
        <textarea name="texto" rows={3} required defaultValue={sugestao} maxLength={400} className="rounded-lg border border-borda bg-fundo px-3 py-2 text-sm text-texto" />
      </label>
      <div className="flex gap-2">
        <button disabled={pend} className="min-h-10 rounded-lg bg-laranja px-4 text-sm font-bold text-black disabled:opacity-50">{pend ? 'Enviando…' : 'Enviar cobrança'}</button>
        <button type="button" onClick={() => setAberto(false)} className="min-h-10 rounded-lg border border-borda px-3 text-sm">Cancelar</button>
      </div>
      {res?.erro && <p role="alert" className="text-xs text-ruim">⚠ {res.erro}</p>}
    </form>
  )
}
