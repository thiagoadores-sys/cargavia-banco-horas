import type { Metadata } from 'next'
import Link from 'next/link'
import { alterarEscala } from '@/app/actions/fluxo'
import { Aviso, Cabecalho, Faixa, btnPrim } from '@/components/fluxo/ui'
import { SeletorSetor } from '@/components/fluxo/SeletorSetor'
import { Kpi } from '@/components/painel/ui'
import { ESCALAS, hoje, horasTxt, type Escala } from '@/lib/fluxo'
import { equipe, setorEmFoco } from '@/lib/gestor'
import { exigir } from '@/lib/perfil'
import { card, select } from '@/lib/ui'

export const metadata: Metadata = { title: 'Minha equipe' }

const risco = (h: number) => h > 180 ? ['Crítico', 'text-ruim border-ruim'] : h >= 100 ? ['Alto', 'text-laranja border-laranja'] : h >= 60 ? ['Atenção', 'text-alerta border-alerta'] : ['Controlado', 'text-suave border-borda']

export default async function MinhaEquipe({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams
  const { supabase, perfil } = await exigir(['gestor', 'rh', 'mestre'])
  const { opcoes, atual } = await setorEmFoco(supabase, perfil, sp.setor)
  if (!atual) return <p className="text-suave">Nenhum setor liberado para o seu usuário. Fale com o administrador.</p>
  const [time, dec, conf] = await Promise.all([
    equipe(supabase, atual.id),
    supabase.from('decisoes').select('id, status, titulo, prazo_justificativa').eq('setor_id', atual.id).in('status', ['aguardando', 'justificar']),
    supabase.from('folgas').select('id').eq('setor_id', atual.id).eq('status', 'aprovada').eq('confirmacao', 'pendente').lte('dia', hoje()),
  ])
  const total = time.reduce((a, m) => a + m.horas, 0)
  const varSem = time.reduce((a, m) => a + m.variacao, 0)
  const programadas = time.reduce((a, m) => a + m.folgas_horas, 0)
  const pendentes = (dec.data ?? []).filter((d) => d.status === 'aguardando').length
  const justificar = (dec.data ?? []).find((d) => d.status === 'justificar')
  const nConf = (conf.data ?? []).length
  const volta = `/gestor?setor=${atual.id}`

  return (
    <>
      <Cabecalho kicker={`Minha equipe · ${atual.nome}`} titulo={pendentes ? `${pendentes} decisão(ões) esperam a sua resposta` : 'Tudo respondido. Foco nas folgas.'}
        sub="Dados da semana mais recente importada pelo RH."
        acoes={<SeletorSetor opcoes={opcoes} atual={atual.id} acao="/gestor" />} />
      <div className="mb-4 grid gap-3"><Aviso erro={sp.erro} ok={sp.ok === 'escala' ? 'Escala atualizada.' : undefined} /></div>
      <div className="mb-5 grid gap-3 md:grid-cols-3">
        {pendentes > 0 && <Faixa href="/gestor/decisoes" icone="✓" titulo={`${pendentes} decisão(ões) da diretoria`} texto="Aceite, proponha outra data ou recuse com justificativa" acao="Responder" />}
        {justificar && <Faixa href={`/gestor/decisoes/${justificar.id}/justificar`} icone="⚠" titulo="1 decisão não reduziu o banco" texto={justificar.titulo} acao="Justificar" tom="ruim" />}
        {nConf > 0 && <Faixa href="/gestor/folgas" icone="📅" titulo={`${nConf} folga(s) para confirmar`} texto="Diga se as folgas que já passaram aconteceram" acao="Confirmar" />}
      </div>
      <div className="mb-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Kpi titulo="Banco da equipe" valor={horasTxt(total)} detalhe={`${time.length} pessoas · ${horasTxt(total / Math.max(1, time.length))} por pessoa`} />
        <Kpi titulo="Na semana" valor={`${varSem > 0 ? '▲ +' : '▼ '}${horasTxt(varSem)}`} detalhe="vs semana anterior" destaque={varSem > 0} />
        <Kpi titulo="Acima de 100 h" valor={String(time.filter((m) => m.horas >= 100).length)} detalhe="começar por elas" />
        <Kpi titulo="Folgas programadas" valor={horasTxt(programadas)} detalhe="aguardando RH ou aprovadas" />
      </div>
      <form method="get" action="/gestor/folgas/nova" className={`${card} p-4 sm:p-5`}>
        <input type="hidden" name="setor" value={atual.id} />
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <div><h2 className="font-semibold">Pessoas da equipe</h2><p className="text-xs text-suave">Marque uma ou mais pessoas e escolha os dias no calendário. A escala vem do cadastro do RH; corrija se estiver errada.</p></div>
          <button className={btnPrim}>📅 Agendar folga para as marcadas</button>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[900px] text-sm">
            <caption className="sr-only">Equipe ordenada pelo maior banco</caption>
            <thead className="text-left text-xs uppercase tracking-wider text-suave"><tr className="border-b border-borda">
              <th scope="col" className="w-10 px-2 py-2"><span className="sr-only">Selecionar</span></th>
              {['Pessoa', 'Banco', 'Semana', 'Risco', 'Escala', 'Programadas', ''].map((h) => <th key={h} scope="col" className="px-2 py-2 font-semibold">{h}</th>)}
            </tr></thead>
            <tbody>
              {time.map((m) => {
                const [r, rc] = risco(m.horas)
                return (
                  <tr key={m.colaborador_id} className="border-b border-borda last:border-0">
                    <td className="px-2 py-2"><input type="checkbox" name="c" value={m.colaborador_id} aria-label={`Selecionar ${m.nome}`} className="h-4 w-4 accent-[var(--cor-laranja)]" /></td>
                    <th scope="row" className="px-2 py-2 text-left font-semibold">{m.nome}<span className="block text-xs font-normal text-suave">{m.funcao}</span></th>
                    <td className="px-2 py-2 font-bold tabular-nums">{horasTxt(m.horas)}</td>
                    <td className={`px-2 py-2 tabular-nums ${m.variacao > 0 ? 'text-ruim' : m.variacao < 0 ? 'text-bom' : 'text-suave'}`}>{m.variacao > 0 ? '▲ +' : m.variacao < 0 ? '▼ ' : ''}{horasTxt(m.variacao)}</td>
                    <td className="px-2 py-2"><span className={`rounded-full border px-2 py-0.5 text-xs font-bold ${rc}`}>{r}</span></td>
                    <td className="px-2 py-2">
                      <span className="font-semibold">{m.escala}</span> <span className="text-xs text-suave">· {horasTxt(m.jornada)}{m.origem_escala === 'gestor' ? ' · corrigida' : ''}</span>
                      <details className="text-xs">
                        <summary className="cursor-pointer text-laranja">corrigir</summary>
                        <EscalaForm colab={m.colaborador_id} escala={m.escala} inicio={m.inicio_ciclo} />
                      </details>
                    </td>
                    <td className="px-2 py-2 tabular-nums">{m.folgas_horas ? horasTxt(m.folgas_horas) : '—'}</td>
                    <td className="px-2 py-2"><Link href={`/gestor/folgas/nova?setor=${atual.id}&c=${m.colaborador_id}`} className="rounded-lg border border-borda px-3 py-1.5 text-xs font-semibold hover:border-laranja">Agendar</Link></td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </form>
      {/* Formulários de escala ficam fora da tabela; os campos usam o atributo form */}
      {time.map((m) => (
        <form key={m.colaborador_id} id={`esc-${m.colaborador_id}`} action={alterarEscala} hidden>
          <input type="hidden" name="colab" value={m.colaborador_id} /><input type="hidden" name="volta" value={volta} />
        </form>
      ))}
    </>
  )
}

// Formulário separado (form dentro de form não é permitido): usa o atributo form
function EscalaForm({ colab, escala, inicio }: { colab: number; escala: Escala; inicio: string }) {
  const id = `esc-${colab}`
  return (
    <span className="mt-1 flex flex-wrap items-center gap-1">
      <select name="escala" form={id} defaultValue={escala} className={`${select} py-1 text-xs`} aria-label="Escala">
        {Object.entries(ESCALAS).map(([k, v]) => <option key={k} value={k}>{k} · {v.texto}</option>)}
      </select>
      <input type="date" name="inicio" form={id} defaultValue={inicio} aria-label="1º plantão (escalas de plantão)" className={`${select} py-1 text-xs`} />
      <button form={id} className="rounded border border-borda px-2 py-1 hover:border-laranja">Salvar</button>
    </span>
  )
}
