import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { Cabecalho } from '@/components/fluxo/ui'
import { dataHora } from '@/lib/fluxo'
import { perfilAtual } from '@/lib/perfil'
import { card } from '@/lib/ui'

export const metadata: Metadata = { title: 'Auditoria e LGPD' }

export default async function Auditoria({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams
  const { supabase, perfil } = await perfilAtual()
  if (!perfil.is_admin) redirect('/inicio')
  let q = supabase.from('auditoria').select('*').order('quando', { ascending: false }).limit(200)
  if (sp.pessoal === '1') q = q.eq('dado_pessoal', true)
  if (sp.busca) q = q.or(`acao.ilike.%${sp.busca.replace(/[%,()]/g, '')}%,detalhe.ilike.%${sp.busca.replace(/[%,()]/g, '')}%,usuario.ilike.%${sp.busca.replace(/[%,()]/g, '')}%`)
  const { data } = await q
  const itens = data ?? []
  return (
    <>
      <Cabecalho kicker="Gestão · auditoria e LGPD" titulo={`${itens.length} registro(s)`} sub="Quem exportou, importou, decidiu ou alterou metas e regras. Ações com dado nominal de colaborador ficam marcadas." />
      <form method="get" className="mb-4 flex flex-wrap items-center gap-3 text-sm">
        <input name="busca" defaultValue={sp.busca} placeholder="Buscar por pessoa, ação ou detalhe" className="w-72 rounded-lg border border-borda bg-fundo px-3 py-2" />
        <label className="flex items-center gap-2"><input type="checkbox" name="pessoal" value="1" defaultChecked={sp.pessoal === '1'} className="accent-[var(--cor-laranja)]" />Só com dado pessoal</label>
        <button className="rounded-lg border border-borda px-3 py-2 hover:border-laranja">Filtrar</button>
      </form>
      <div className={`${card} overflow-x-auto`}>
        <table className="w-full min-w-[760px] text-sm">
          <thead className="text-left text-xs uppercase text-suave"><tr className="border-b border-borda">{['Quando', 'Quem', 'Ação', 'Detalhe', 'LGPD'].map((h) => <th key={h} scope="col" className="px-4 py-3">{h}</th>)}</tr></thead>
          <tbody>{itens.map((a) => (
            <tr key={a.id} className="border-b border-borda last:border-0">
              <td className="whitespace-nowrap px-4 py-2 text-suave">{dataHora(a.quando)}</td><td className="px-4 py-2 font-semibold">{a.usuario ?? '—'}</td>
              <td className="px-4 py-2">{a.acao}</td><td className="px-4 py-2 text-suave">{a.detalhe}</td>
              <td className="px-4 py-2">{a.dado_pessoal ? <span className="rounded-full border border-laranja px-2 py-0.5 text-xs font-bold text-laranja">dado pessoal</span> : '—'}</td>
            </tr>))}</tbody>
        </table>
      </div>
      <p className="mt-3 text-xs text-suave">Pedido de titular (LGPD): filtre pelo nome da pessoa para ver quem acessou ou exportou dados dela. O CPF nunca é importado.</p>
    </>
  )
}
