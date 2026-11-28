import type { Metadata } from 'next'
import { avaliarFolga } from '@/app/actions/fluxo'
import { Aviso, Cabecalho } from '@/components/fluxo/ui'
import { dataSemana, descricaoFolga, horasTxt, type Folga } from '@/lib/fluxo'
import { exigir } from '@/lib/perfil'
import { card } from '@/lib/ui'

export const metadata: Metadata = { title: 'Folgas para aprovar' }
type Linha = Folga & { colaboradores: { nome: string; matricula: string } | null; setores: { nome: string; unidades: { nome: string } | null } | null }

export default async function FolgasRH({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams
  const { supabase } = await exigir(['rh', 'mestre'])
  const { data } = await supabase.from('folgas').select('*, colaboradores(nome, matricula), setores(nome, unidades(nome))').eq('status', 'aguardando_rh').order('dia')
  const linhas = (data ?? []) as unknown as Linha[]
  const total = linhas.reduce((a, f) => a + Number(f.horas), 0)
  return (
    <>
      <Cabecalho kicker="Recursos Humanos" titulo={linhas.length ? `${linhas.length} folga(s) para aprovar · ${horasTxt(total)}` : 'Nenhuma folga aguardando'}
        sub="Ao aprovar, lance a folga no sistema de ponto. O gestor é notificado da sua decisão." />
      <div className="mb-4"><Aviso erro={sp.erro} /></div>
      <div className={`${card} overflow-x-auto`}>
        <table className="w-full min-w-[760px] text-sm">
          <caption className="sr-only">Folgas aguardando aprovação</caption>
          <thead className="text-left text-xs uppercase tracking-wider text-suave"><tr className="border-b border-borda">
            {['Pessoa', 'Setor', 'Dia', 'Folga', 'Decisão'].map((h) => <th key={h} scope="col" className="px-4 py-3 font-semibold">{h}</th>)}
          </tr></thead>
          <tbody>
            {linhas.map((f) => (
              <tr key={f.id} className="border-b border-borda last:border-0">
                <th scope="row" className="px-4 py-3 text-left font-semibold">{f.colaboradores?.nome}<span className="block text-xs font-normal text-suave">matrícula {f.colaboradores?.matricula}</span></th>
                <td className="px-4 py-3">{f.setores?.nome} · {f.setores?.unidades?.nome}</td>
                <td className="px-4 py-3">{dataSemana(f.dia)}</td>
                <td className="px-4 py-3">{descricaoFolga(f)}</td>
                <td className="px-4 py-3">
                  <form action={avaliarFolga} className="flex gap-2">
                    <input type="hidden" name="id" value={f.id} />
                    <button name="aprovar" value="1" className="min-h-9 rounded-lg bg-laranja px-3 text-xs font-bold text-black">Aprovar</button>
                    <button name="aprovar" value="0" className="min-h-9 rounded-lg border border-ruim/60 px-3 text-xs font-semibold text-ruim">Recusar</button>
                  </form>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  )
}
