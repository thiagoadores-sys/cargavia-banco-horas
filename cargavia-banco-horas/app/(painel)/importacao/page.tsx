import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { Cabecalho } from '@/components/fluxo/ui'
import { Importador } from '@/components/Importador'
import { dataHora } from '@/lib/fluxo'
import { perfilAtual } from '@/lib/perfil'
import { card } from '@/lib/ui'

export const metadata: Metadata = { title: 'Importar dados' }
type Imp = { id: number; base: string; arquivo: string; semana_id: number | null; linhas: number; importadas: number; ignoradas: number; criado_em: string; detalhe: Record<string, number | boolean | string> }
const fd = (d: string) => d.split('-').reverse().join('/')
// Bases de importação: todas com período de apuração definido pelo cliente
const BASES = [
  ['Banco de horas', 'Saldo + filial, função, escala e salário-hora', true], ['Férias e afastamentos', 'Também pela situação no cadastro', false],
  ['Vagas em aberto', 'Relatório do recrutamento', false], ['Quadro: limite × real', 'Limite aprovado × ocupado por função', false],
  ['Horas extras (folha e rescisão)', 'Horas pagas no período', false], ['Turnover', 'Admissões e desligamentos', false],
] as const

export default async function Importacao() {
  const { supabase, perfil } = await perfilAtual()
  if (!['rh', 'mestre'].includes(perfil.papel) && !perfil.is_admin) redirect('/inicio')
  const [{ data: base }, { data: per }, { data: hist }] = await Promise.all([
    supabase.rpc('f_matriculas'),
    supabase.from('semanas').select('id, inicio, fim, rotulo').order('id', { ascending: false }).limit(200),
    supabase.from('importacoes').select('*').order('criado_em', { ascending: false }).limit(50),
  ])
  const periodos = (per ?? []) as { id: number; inicio: string; fim: string; rotulo: string }[]
  const porId = new Map(periodos.map((p) => [p.id, p]))
  const hoje = new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10)
  return (
    <>
      <Cabecalho kicker="Gestão · importar dados" titulo="Um arquivo só: saldo e cadastro de cada colaborador"
        sub="Envie o relatório do banco de horas exportado do sistema de ponto para o período de apuração que quiser. Ele já traz filial, função, escala e salário-hora: o painel atualiza o cadastro e o saldo juntos, depois de mostrar a prévia." />
      <div className="mb-6 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {BASES.map(([n, d, ativa]) => (
          <div key={n} className={`rounded-xl border p-3 ${ativa ? 'border-laranja bg-[#1E1A17]' : 'border-borda bg-superficie opacity-70'}`}>
            <p className="text-sm font-semibold">{n}</p><p className="text-xs text-suave">{d}</p>
            <p className={`mt-1 text-[11px] font-bold ${ativa ? 'text-laranja' : 'text-neutro'}`}>{ativa ? 'Disponível · período de apuração livre' : 'Próxima etapa · com período de apuração'}</p>
          </div>
        ))}
      </div>
      <section className={`${card} mb-6 p-5`}>
        <h2 className="mb-3 font-semibold">Importar banco de horas</h2>
        <Importador base={(base ?? []).map((b: { matricula: string; nome: string; horas: number | null }) => ({ ...b, horas: b.horas === null ? null : Number(b.horas) }))} periodos={periodos} hoje={hoje} />
      </section>
      <section className={`${card} p-5`}>
        <h2 className="mb-3 font-semibold">Histórico de importações</h2>
        {(hist ?? []).length === 0 ? <p className="text-sm text-suave">Nenhuma importação ainda.</p> : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-suave"><tr><th className="py-2 pr-3">Período de apuração</th><th className="pr-3">Arquivo</th><th className="pr-3">Saldos</th><th className="pr-3">Cadastro</th><th className="pr-3">Importado em</th></tr></thead>
              <tbody>
                {((hist ?? []) as Imp[]).map((h) => {
                  const p = h.semana_id ? porId.get(h.semana_id) : undefined
                  const d = h.detalhe ?? {}
                  const cad = 'novos' in d ? `${d.novos} novos · ${d.cadastro_alterado} alterados · ${d.salarios} salários · ${d.escalas} escalas` : '—'
                  return (
                    <tr key={h.id} className="border-t border-borda">
                      <td className="py-2 pr-3 font-semibold">{p ? `${fd(p.inicio)} a ${fd(p.fim)}` : h.base}{d.substituiu ? <span className="ml-2 rounded bg-alerta/15 px-1.5 text-[11px] text-alerta">correção</span> : null}</td>
                      <td className="pr-3">{h.arquivo}</td>
                      <td className="pr-3">{h.importadas.toLocaleString('pt-BR')}{h.ignoradas ? <span className="text-alerta"> · {h.ignoradas} sem cadastro</span> : null}</td>
                      <td className="pr-3 text-xs text-suave">{cad}</td>
                      <td className="pr-3 text-xs text-suave">{dataHora(h.criado_em)}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  )
}
