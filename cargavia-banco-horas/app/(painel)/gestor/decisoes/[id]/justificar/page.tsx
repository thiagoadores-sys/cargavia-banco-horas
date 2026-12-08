import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { JustificarForm } from '@/components/fluxo/JustificarForm'
import { Kpi } from '@/components/painel/ui'
import { dataCurta, descricaoFolga, hoje, horasTxt, pctTxt, type Folga } from '@/lib/fluxo'
import { carregarDecisoes } from '@/lib/decisoes'
import { exigir } from '@/lib/perfil'
import { card } from '@/lib/ui'

export const metadata: Metadata = { title: 'Justificar decisão' }
const CONF: Record<string, [string, string]> = {
  realizada: ['✔ Realizada', 'text-bom'], divergencia: ['⚠ Divergência', 'text-laranja'], nao_tirada: ['Não tirada', 'text-ruim'],
  sem_confirmacao: ['Sem confirmação', 'text-alerta'], aguardando_base: ['Aguardando a base', 'text-suave'],
}

export default async function Justificar({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const { supabase } = await exigir(['gestor', 'mestre', 'rh'])
  const [d] = await carregarDecisoes(supabase, { id })
  if (!d || d.status !== 'justificar') notFound()
  const pessoas = d.colaborador_ids
  const [{ data: conf }, { data: fol }, { data: nomes }] = await Promise.all([
    supabase.rpc('f_conferencia', { p_setor: d.setor_id }),
    pessoas.length ? supabase.from('folgas').select('*').in('colaborador_id', pessoas).neq('status', 'cancelada').gte('dia', d.criado_em.slice(0, 10)) : Promise.resolve({ data: [] }),
    pessoas.length ? supabase.from('colaboradores').select('id, nome').in('id', pessoas) : Promise.resolve({ data: [] }),
  ])
  const nome = new Map((nomes ?? []).map((n) => [n.id as number, n.nome as string]))
  const resultadoDe = new Map(((conf ?? []) as { folga_id: string; resultado: string }[]).map((c) => [c.folga_id, c.resultado]))
  const folgas = (fol ?? []) as Folga[]
  const realizadas = folgas.filter((f) => resultadoDe.get(f.id) === 'realizada').length
  const sugeridos = [
    ...(folgas.some((f) => ['nao', 'remarcar'].includes(f.confirmacao)) ? ['Folga não tirada'] : []),
  ]
  const m = d.medicao

  return (
    <>
      <Link href="/gestor/decisoes" className="text-sm text-suave hover:text-texto">← Decisões</Link>
      <p className="mt-3 text-xs font-bold uppercase tracking-[0.16em] text-ruim">Não eficaz · justifique até {d.prazo_justificativa ? dataCurta(d.prazo_justificativa) : 'o prazo'}</p>
      <h1 className="mt-1 text-2xl font-bold sm:text-3xl">“{d.titulo}” não reduziu o banco</h1>
      <p className="mt-1 text-sm text-suave">{d.setor} · prazo {dataCurta(d.prazo)} · medida pela base semanal importada pelo RH</p>
      <div className="my-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Kpi titulo="Banco no início" valor={horasTxt(m?.banco_inicial ?? d.banco_inicial)} detalhe={`${pessoas.length || 'todas as'} pessoas`} />
        <Kpi titulo="Meta" valor={`−${Math.round(d.meta_reducao * 100)}%`} detalhe={horasTxt((m?.banco_inicial ?? d.banco_inicial) * (1 - d.meta_reducao))} />
        <Kpi titulo="Banco no prazo" valor={horasTxt(m?.banco_final ?? d.banco_atual)} />
        <Kpi titulo="Resultado" valor={pctTxt(m?.variacao ?? d.variacao_atual)} detalhe="subiu em vez de cair" destaque />
      </div>
      <div className="grid gap-5 lg:grid-cols-2">
        <section className={`${card} p-4 sm:p-5`}>
          <h2 className="font-semibold">O que os dados mostram</h2>
          <p className="mb-3 text-xs text-suave">Folgas das pessoas da decisão, conferidas com o banco da semana.</p>
          <p className="mb-3 text-sm"><strong>{realizadas} de {folgas.length}</strong> folgas confirmadas e conferidas no banco.</p>
          <ul className="grid gap-2 text-sm">
            {folgas.length === 0 && <li className="text-suave">Nenhuma folga foi agendada para estas pessoas depois da decisão.</li>}
            {folgas.map((f) => {
              const r = CONF[resultadoDe.get(f.id) ?? (f.dia > hoje() ? 'x' : 'sem_confirmacao')] ?? ['Futura', 'text-suave']
              return (
                <li key={f.id} className="flex justify-between gap-2 rounded-lg bg-superficie-2 px-3 py-2">
                  <span><strong>{nome.get(f.colaborador_id)}</strong> · {dataCurta(f.dia)} · {descricaoFolga(f)}</span>
                  <span className={`font-bold ${r[1]}`}>{r[0]}</span>
                </li>
              )
            })}
          </ul>
        </section>
        <section className="rounded-2xl border border-laranja/60 bg-superficie p-5">
          <h2 className="mb-4 text-xl font-bold">Sua justificativa</h2>
          <JustificarForm id={d.id} hoje={hoje()} sugeridos={sugeridos} />
        </section>
      </div>
    </>
  )
}
