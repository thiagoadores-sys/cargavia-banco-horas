import type { Metadata } from 'next'
import Link from 'next/link'
import { atualizarVaga } from '@/app/actions/extra'
import { Aviso, Cabecalho } from '@/components/fluxo/ui'
import { contexto, matriz } from '@/lib/dados'
import { dataCurta, hoje } from '@/lib/fluxo'
import { exigir } from '@/lib/perfil'
import { card } from '@/lib/ui'
import { vagasPorFuncao } from '@/lib/vagas'

export const metadata: Metadata = { title: 'Vagas abertas' }
type Prioridade = {
  id: string; setor_id: number; funcao: string; quantidade: number; prazo: string; mensagem: string | null
  status: string; observacao_rh: string | null; criado_em: string
}
type Linha = { funcao: string; vagas: number; pessoas: number; prio?: Prioridade }
const STATUS: Record<string, { txt: string; cor: string }> = {
  aberta: { txt: 'Aguardando o RH', cor: 'text-laranja' },
  em_andamento: { txt: 'Em recrutamento', cor: 'text-alerta' },
  preenchida: { txt: 'Preenchida', cor: 'text-bom' },
}

export default async function VagasRH({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams
  const { perfil } = await exigir(['rh', 'mestre', 'diretor', 'consultor'])
  const ctx = await contexto({})
  const edita = perfil.papel === 'rh' || perfil.papel === 'mestre'
  const so = sp.f === 'prioridade'
  const h = hoje()

  // Todas as vagas abertas da semana atual, por setor e função
  const mat = (await matriz(ctx.supabase, ctx.filtros)).filter((m) => m.vagas > 0)
  const funcoes = await vagasPorFuncao(ctx.supabase, mat)
  const { data } = await ctx.supabase.from('vagas_prioridade').select('*').neq('status', 'cancelada').order('prazo')
  const prios = (data ?? []) as Prioridade[]

  // Junta a prioridade da diretoria com a vaga da mesma função no mesmo setor
  const setores = mat.map((m) => {
    const linhas: Linha[] = (funcoes.get(m.setor_id) ?? []).filter((f) => f.vagas > 0).map((f) => ({ ...f }))
    for (const p of prios.filter((x) => x.setor_id === m.setor_id)) {
      const l = linhas.find((x) => x.funcao === p.funcao)
      if (l) l.prio = p
      else linhas.push({ funcao: p.funcao, vagas: p.quantidade, pessoas: 0, prio: p })
    }
    linhas.sort((a, b) => Number(!!b.prio && b.prio.status !== 'preenchida') - Number(!!a.prio && a.prio.status !== 'preenchida') || b.vagas - a.vagas)
    return { ...m, linhas, prio: linhas.some((l) => l.prio && l.prio.status !== 'preenchida') }
  })
    .filter((s) => !so || s.prio)
    .sort((a, b) => Number(b.prio) - Number(a.prio) || b.vagas - a.vagas)

  const totalVagas = mat.reduce((a, m) => a + m.vagas, 0)
  const ativas = prios.filter((p) => p.status !== 'preenchida')
  const vencidas = ativas.filter((p) => p.prazo < h).length
  const filtro = (ativo: boolean) => `rounded-full border px-3 py-1.5 text-xs font-semibold ${ativo ? 'border-laranja bg-laranja text-black' : 'border-borda text-suave hover:border-laranja'}`

  return (
    <>
      <Cabecalho kicker="RH · vagas abertas"
        titulo={`${totalVagas} vagas abertas em ${mat.length} setores · ${ativas.reduce((a, p) => a + p.quantidade, 0)} priorizadas pela diretoria`}
        sub="Todas as vagas da semana atual, por setor e função. As marcadas com ⚠ foram priorizadas na tela Contratar × compensar: comece por elas." />
      <div className="mb-4 grid gap-3">
        <Aviso erro={sp.erro} />
        {vencidas > 0 && <p role="alert" className="rounded-lg border border-ruim/60 bg-ruim/10 px-3 py-2 text-sm text-ruim">⚠ {vencidas} vaga(s) priorizada(s) com prazo vencido.</p>}
        <nav aria-label="Filtro" className="flex gap-2">
          <Link href="/rh/vagas" className={filtro(!so)}>Todas</Link>
          <Link href="/rh/vagas?f=prioridade" className={filtro(so)}>⚠ Só priorizadas ({ativas.length})</Link>
        </nav>
      </div>
      {setores.length === 0 && <p className="text-sm text-suave">Nenhuma vaga {so ? 'priorizada' : 'aberta'} no momento.</p>}
      <div className="grid items-start gap-4 lg:grid-cols-2">
        {setores.map((s) => (
          <section key={s.setor_id} aria-label={`${s.setor} · ${s.unidade}`} className={`${card} grid gap-3 p-4 ${s.prio ? 'border-laranja' : ''}`}>
            <header className="flex items-start justify-between gap-2">
              <div><h2 className="font-bold">{s.setor}</h2><p className="text-xs text-suave">{s.unidade} · {s.colaboradores} pessoas · {s.horas_por_colab.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} h de banco por pessoa</p></div>
              <p className="text-right"><span className="text-2xl font-bold">{s.vagas}</span><span className="block text-[11px] text-suave">vaga(s) de {s.limite}</span></p>
            </header>
            <ul className="grid gap-2">
              {s.linhas.map((l) => {
                const p = l.prio
                const ativa = p && p.status !== 'preenchida'
                const vencida = ativa && p.prazo < h
                return (
                  <li key={l.funcao} className={`rounded-lg p-3 text-sm ${ativa ? `border ${vencida ? 'border-ruim/70 bg-ruim/10' : 'border-laranja/70 bg-laranja/10'}` : 'bg-superficie'}`}>
                    <div className="flex items-center justify-between gap-2">
                      <span><strong>{l.funcao}</strong>{l.pessoas > 0 && <span className="text-xs text-suave"> · {l.pessoas} no quadro</span>}</span>
                      <span className="font-bold">{l.vagas} vaga(s)</span>
                    </div>
                    {p && (
                      <div className="mt-2 grid gap-1 text-xs">
                        <p className={`font-semibold ${vencida ? 'text-ruim' : ativa ? 'text-laranja' : 'text-bom'}`}>
                          {ativa ? '⚠ Prioridade da diretoria' : '✔ Prioridade atendida'} · {p.quantidade} vaga(s) · prazo {dataCurta(p.prazo)}{vencida ? ' (vencido)' : ''}
                          {' · '}<span className={STATUS[p.status]?.cor}>{STATUS[p.status]?.txt ?? p.status}</span>
                        </p>
                        {p.mensagem && <p className="text-texto/80">“{p.mensagem}”</p>}
                        {p.observacao_rh && <p className="text-bom">RH: {p.observacao_rh}</p>}
                        {edita && ativa && (
                          <form action={atualizarVaga} className="mt-1 grid gap-2">
                            <input type="hidden" name="id" value={p.id} />
                            <input name="obs" aria-label="Observação do RH" placeholder="Observação (ex.: 3 candidatos em entrevista)" className="rounded-lg border border-borda bg-fundo px-2 py-1.5" />
                            <div className="flex flex-wrap gap-2">
                              {p.status === 'aberta' && <button name="status" value="em_andamento" className="min-h-9 rounded-lg bg-laranja px-3 font-bold text-black">Iniciar recrutamento</button>}
                              <button name="status" value="preenchida" className="min-h-9 rounded-lg border border-bom/60 px-3 font-semibold text-bom">Marcar preenchida</button>
                              <button name="status" value="cancelada" className="min-h-9 rounded-lg border border-borda px-3 text-suave">Tirar prioridade</button>
                            </div>
                          </form>
                        )}
                      </div>
                    )}
                  </li>
                )
              })}
            </ul>
          </section>
        ))}
      </div>
      <p className="mt-4 text-[11px] text-neutro">Divisão das vagas por função estimada pela composição do quadro de cada setor; fica exata quando a base de vagas do recrutamento for importada.</p>
    </>
  )
}
