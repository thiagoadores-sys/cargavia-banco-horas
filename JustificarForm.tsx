'use client'
import { useActionState } from 'react'
import { justificarDecisao, type Retorno } from '@/app/actions/fluxo'
import { MOTIVOS_JUST, PLANOS } from '@/lib/fluxo'
import { campo } from '@/lib/ui'

const chip = 'flex items-center gap-2 rounded-full border border-borda px-3 py-2 text-sm has-[:checked]:border-laranja has-[:checked]:bg-laranja/10 has-[:checked]:text-laranja'

export function JustificarForm({ id, hoje, sugeridos }: { id: string; hoje: string; sugeridos: string[] }) {
  const [estado, acao, pendente] = useActionState<Retorno, FormData>(justificarDecisao, null)
  return (
    <form action={acao} className="grid gap-5">
      <input type="hidden" name="id" value={id} />
      <fieldset><legend className="mb-2 font-bold">1. O que aconteceu? <span className="font-normal text-suave">(pode marcar mais de um)</span></legend>
        <div className="flex flex-wrap gap-2">{MOTIVOS_JUST.map((m) => (
          <label key={m} className={chip}><input type="checkbox" name="motivo" value={m} className="accent-[var(--cor-laranja)]" />{m}{sugeridos.includes(m) && <span className="text-xs text-suave">· sugerido pelos dados</span>}</label>
        ))}</div>
      </fieldset>
      <label className="font-bold">2. Explique em poucas linhas
        <textarea name="texto" rows={3} className={campo} placeholder="Ex.: com 2 conferentes de férias, mantive horas extras nos sábados para fechar a expedição." />
      </label>
      <fieldset><legend className="mb-2 font-bold">3. Novo plano</legend>
        <div className="flex flex-wrap gap-2">{PLANOS.map((m) => <label key={m} className={chip}><input type="checkbox" name="plano" value={m} className="accent-[var(--cor-laranja)]" />{m}</label>)}</div>
      </fieldset>
      <label className="font-bold">4. Novo prazo<input type="date" name="prazo" min={hoje} required className={`${campo} max-w-xs`} /></label>
      {estado?.erro && <p role="alert" className="text-sm text-ruim">⚠ {estado.erro}</p>}
      <div className="flex flex-wrap items-center gap-3 border-t border-borda pt-4">
        <button disabled={pendente} className="min-h-12 rounded-xl bg-laranja px-6 font-bold text-black hover:bg-laranja-forte disabled:opacity-60">{pendente ? 'Enviando…' : 'Enviar à diretoria'}</button>
        <span className="text-xs text-suave">Causas externas aceitas pela diretoria não contam contra você.</span>
      </div>
    </form>
  )
}
