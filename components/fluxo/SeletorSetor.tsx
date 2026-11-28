import { select } from '@/lib/ui'

// Formulário GET simples: funciona sem JavaScript
export function SeletorSetor({ opcoes, atual, acao }: { opcoes: { id: number; nome: string }[]; atual: number; acao: string }) {
  if (opcoes.length <= 1) return null
  return (
    <form method="get" action={acao} className="flex items-center gap-2 text-sm">
      <label htmlFor="setor" className="text-suave">Setor</label>
      <select id="setor" name="setor" defaultValue={atual} className={select}>
        {opcoes.map((o) => <option key={o.id} value={o.id}>{o.nome}</option>)}
      </select>
      <button className="rounded-lg border border-borda px-3 py-2 hover:border-laranja">Ver</button>
    </form>
  )
}
