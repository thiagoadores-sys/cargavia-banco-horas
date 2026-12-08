import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { Cabecalho } from '@/components/fluxo/ui'
import { Importador } from '@/components/Importador'
import { ImportadorPessoal } from '@/components/ImportadorPessoal'
import { BASES_PESSOAL } from '@/lib/bases-importacao'
import Link from 'next/link'
import { dataHora } from '@/lib/fluxo'
import { perfilAtual } from '@/lib/perfil'
import { card } from '@/lib/ui'

export const metadata: Metadata = { title: 'Importar dados' }
type Imp = { id: number; base: string; arquivo: string; semana_id: number | null; linhas: number; importadas: number; ignoradas: number; criado_em: string; detalhe: Record<string, number | boolean | string> }
const fd = (d: string) => d.split('-').reverse().join('/')
// Bases de importação: todas com período de apuração definido pelo cliente
const BASES = [
  { id: 'banco', nome: 'Banco de horas', d: 'Saldo + filial, função, escala e salário-hora' },
  { id: 'quadro', nome: 'Quadro: limite × real', d: 'Limite aprovado × ocupado por função' },
  { id: 'turnover', nome: 'Turnover', d: 'Admissões e desligamentos' },
  { id: 'he_folha', nome: 'Hora extra · FOPAG', d: 'Horas extras pagas na folha' },
  { id: 'he_rescisao', nome: 'Hora extra · rescisão', d: 'Banco pago nas rescisões' },
  { id: 'absenteismo', nome: 'Absenteísmo', d: 'Atestados, faltas e outras ausências' },
  { id: 'ferias', nome: 'Férias e afastamentos', d: 'Períodos de férias, licenças e INSS' },
] as const
const AUTO = [['Vagas em aberto', 'Automático: limite − ocupado do quadro']] as const

export default async function Importacao({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams
  const base = BASES.some((b) => b.id === sp.base) ? (sp.base as string) : 'banco'
  const { supabase, perfil } = await perfilAtual()
  if (!['rh', 'mestre'].includes(perfil.papel) && !perfil.is_admin) redirect('/inicio')
  const [{ data: bh }, { data: per }, { data: hist }] = await Promise.all([
    supabase.rpc('f_matriculas'),
    supabase.from('semanas').select('id, inicio, fim, rotulo').order('id', { ascending: false }).limit(200),
    supabase.from('importacoes').select('*').order('criado_em', { ascending: false }).limit(50),
  ])
  const periodos = (per ?? []) as { id: number; inicio: string; fim: string; rotulo: string }[]
  const porId = new Map(periodos.map((p) => [p.id, p]))
  const hoje = new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10)
  return (
    <>
      <Cabecalho kicker="Gestão · importar dados" titulo="Sem copia e cola: os relatórios entram direto"
        sub="Escolha a base, o período de apuração e envie o arquivo exportado do sistema (Excel ou CSV). O painel lê as colunas, confere e só publica depois da sua confirmação. O banco de horas também atualiza filial, função, escala e salário-hora." />
      <nav aria-label="Bases de importação" className="mb-6 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        {BASES.map((b) => (
          <Link key={b.id} href={`/importacao?base=${b.id}`} aria-current={b.id === base ? 'page' : undefined}
            className={`rounded-xl border p-3 ${b.id === base ? 'border-laranja bg-[#1E1A17]' : 'border-borda bg-superficie hover:border-laranja'}`}>
            <p className="text-sm font-semibold">{b.nome}</p><p className="text-xs text-suave">{b.d}</p>
            <p className="mt-1 text-[11px] font-bold text-laranja">{b.id === base ? 'Selecionada' : 'Disponível'} · período livre</p>
          </Link>
        ))}
        {AUTO.map(([n, d]) => (
          <div key={n} className="rounded-xl border border-borda bg-superficie p-3 opacity-80">
            <p className="text-sm font-semibold">{n}</p><p className="text-xs text-suave">{d}</p><p className="mt-1 text-[11px] font-bold text-neutro">Sem arquivo</p>
          </div>
        ))}
      </nav>
      <section className={`${card} mb-6 p-4 sm:p-5`}>
        <h2 className="mb-3 font-semibold">Importar · {base === 'banco' ? 'Banco de horas' : BASES_PESSOAL[base].titulo}</h2>
        {base === 'banco'
          ? <Importador base={(bh ?? []).map((b: { matricula: string; nome: string; horas: number | null }) => ({ ...b, horas: b.horas === null ? null : Number(b.horas) }))} periodos={periodos} hoje={hoje} />
          : <ImportadorPessoal key={base} base={base} inicio={hoje.slice(0, 8) + '01'} fim={hoje} hoje={hoje} />}
      </section>
      <section className={`${card} p-4 sm:p-5`}>
        <h2 className="mb-3 font-semibold">Histórico de importações</h2>
        {(hist ?? []).length === 0 ? <p className="text-sm text-suave">Nenhuma importação ainda.</p> : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-suave"><tr><th className="py-2 pr-3">Base · período de apuração</th><th className="pr-3">Arquivo</th><th className="pr-3">Linhas</th><th className="pr-3">Resumo</th><th className="pr-3">Importado em</th></tr></thead>
              <tbody>
                {((hist ?? []) as Imp[]).map((h) => {
                  const p = h.semana_id ? porId.get(h.semana_id) : undefined
                  const d = h.detalhe ?? {}
                  const ini = (p?.inicio ?? d.inicio) as string | undefined, fimP = (p?.fim ?? d.fim) as string | undefined
                  const cad = 'novos' in d ? `Cadastro: ${d.novos} novos · ${d.cadastro_alterado} alterados · ${d.salarios} salários · ${d.escalas} escalas`
                    : 'admissoes' in d ? `${d.admissoes} admissões · ${d.desligamentos} desligamentos`
                    : 'valor' in d ? `${Number(d.horas).toLocaleString('pt-BR')} h · ${Number(d.valor).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}`
                    : 'ocorrencias' in d ? `${Number(d.horas).toLocaleString('pt-BR')} h ausentes · ${d.ocorrencias} ocorrências`
                    : 'afastamentos' in d ? `${d.ferias} férias · ${d.afastamentos} afastamentos · ${d.pessoas} pessoas`
                    : 'funcoes' in d ? `${d.funcoes} funções · limite ${d.limite} · ${d.periodos} período(s)` : '—'
                  return (
                    <tr key={h.id} className="border-t border-borda">
                      <td className="py-2 pr-3 font-semibold">{h.base}{ini && fimP ? <span className="block text-xs font-normal text-suave">{fd(ini)} a {fd(fimP)}</span> : null}{d.substituiu ? <span className="ml-2 rounded bg-alerta/15 px-1.5 text-[11px] text-alerta">correção</span> : null}</td>
                      <td className="pr-3">{h.arquivo}</td>
                      <td className="pr-3">{h.importadas.toLocaleString('pt-BR')}{h.ignoradas ? <span className="text-alerta"> · {h.ignoradas} ignoradas</span> : null}</td>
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
