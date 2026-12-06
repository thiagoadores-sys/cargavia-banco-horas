import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { Cabecalho } from '@/components/fluxo/ui'
import { Importador } from '@/components/Importador'
import { ImportadorDados } from '@/components/ImportadorDados'
import { dataHora } from '@/lib/fluxo'
import { perfilAtual } from '@/lib/perfil'
import { card } from '@/lib/ui'

export const metadata: Metadata = { title: 'Importar dados' }
const BASES = [
  ['Cadastro de colaboradores 🔒', 'Salário, escala, acordo e convenção · só RH e Presidência', true], ['Extrato do banco de horas', 'Créditos e débitos com data · vencimento real', true],
  ['Banco de horas', 'Saldo de cada pessoa no período', true], ['Férias e afastamentos', 'Também pela situação no cadastro', false],
  ['Vagas em aberto', 'Semanal · relatório do recrutamento', false], ['Quadro: limite × real', 'Semanal', false],
  ['Horas extras (folha e rescisão)', 'Mensal', false], ['Turnover', 'Mensal', false],
] as const

export default async function Importacao() {
  const { supabase, perfil } = await perfilAtual()
  if (!['rh', 'mestre'].includes(perfil.papel) && !perfil.is_admin) redirect('/inicio')
  const [{ data: base }, { data: sem }, { data: hist }] = await Promise.all([
    supabase.rpc('f_matriculas'),
    supabase.from('semanas').select('fim').order('id', { ascending: false }).limit(1),
    supabase.from('importacoes').select('*').order('criado_em', { ascending: false }).limit(10),
  ])
  const ultimo = new Date((sem?.[0]?.fim as string) + 'T12:00:00')
  const ini = new Date(ultimo.getTime() + 864e5).toISOString().slice(0, 10), fim = new Date(ultimo.getTime() + 7 * 864e5).toISOString().slice(0, 10)
  return (
    <>
      <Cabecalho kicker="Gestão · importar dados" titulo="Sem copia e cola: o relatório do sistema entra direto"
        sub="Envie o arquivo exportado do sistema de ponto. O painel lê as colunas, valida e mostra a prévia antes de publicar." />
      <div className="mb-6 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        {BASES.map(([n, d, ativa]) => (
          <div key={n} className={`rounded-xl border p-3 ${ativa ? 'border-laranja bg-[#1E1A17]' : 'border-borda bg-superficie opacity-70'}`}>
            <p className="text-sm font-semibold">{n}</p><p className="text-xs text-suave">{d}</p>
            <p className={`mt-1 text-[11px] font-bold ${ativa ? 'text-laranja' : 'text-neutro'}`}>{ativa ? 'Disponível' : 'Próxima etapa'}</p>
          </div>
        ))}
      </div>
      <section className={`${card} mb-6 p-5`}>
        <h2 className="mb-3 font-semibold">Dados reais: cadastro e extrato</h2>
        <ImportadorDados />
      </section>
      <section className={`${card} mb-6 p-5`}><h2 className="mb-3 font-semibold">Saldo do banco de horas do período</h2><Importador base={(base ?? []).map((b: { matricula: string; nome: string; horas: number | null }) => ({ ...b, horas: b.horas === null ? null : Number(b.horas) }))} inicio={ini} fim={fim} /></section>
      <section className={`${card} p-5`}>
        <h2 className="mb-3 font-semibold">Histórico de importações</h2>
        <ul className="grid gap-2 text-sm">
          {(hist ?? []).length === 0 && <li className="text-suave">Nenhuma importação ainda.</li>}
          {(hist ?? []).map((h) => <li key={h.id} className="flex flex-wrap justify-between gap-2 rounded-lg bg-superficie-2 px-3 py-2"><span><strong>{h.base}</strong> · {h.arquivo}</span><span className="text-suave">{h.importadas} importadas · {h.ignoradas} ignoradas · {dataHora(h.criado_em)}</span></li>)}
        </ul>
      </section>
    </>
  )
}
