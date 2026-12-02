import type { Metadata } from 'next'
import Link from 'next/link'
import { atualizarVaga } from '@/app/actions/extra'
import { Aviso, Cabecalho } from '@/components/fluxo/ui'
import { dataCurta, hoje } from '@/lib/fluxo'
import { exigir } from '@/lib/perfil'
import { card } from '@/lib/ui'

export const metadata: Metadata = { title: 'Vagas abertas' }
type Vaga = {
  id: string; funcao: string; setor: string; unidade: string; quantidade: number; motivo: string; aberta_em: string; dias_aberta: number
  status: string; prioridade: boolean; prazo: string | null; mensagem: string | null; observacao_rh: string | null
}
const SIT: Record<string, { txt: string; cor: string }> = {
  aberta: { txt: 'Aberta', cor: 'text-suave' },
  em_andamento: { txt: 'Em recrutamento', cor: 'text-alerta' },
  preenchida: { txt: 'Preenchida', cor: 'text-bom' },
}

export default async function VagasRH({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams
  const { supabase, perfil } = await exigir(['rh', 'mestre', 'diretor', 'consultor'])
  const edita = perfil.papel === 'rh' || perfil.papel === 'mestre'
  const so = sp.f === 'prioridade'
  const unidade = sp.u ?? ''
  const h = hoje()

  // Cadastro de vagas (visão vagas_quadro: função · setor · unidade). Preenchidas só aparecem se foram prioridade (histórico).
  const { data } = await supabase.from('vagas_quadro').select('*').neq('status', 'cancelada')
  const todas = ((data ?? []) as Vaga[]).filter((v) => v.status !== 'preenchida' || v.prioridade)
  const unidades = [...new Set(todas.map((v) => v.unidade))].sort()
  const ativa = (v: Vaga) => v.prioridade && v.status !== 'preenchida'
  const vencida = (v: Vaga) => ativa(v) && !!v.prazo && v.prazo < h
  const lista = todas
    .filter((v) => (!so || v.prioridade) && (!unidade || v.unidade === unidade))
    .sort((a, b) => Number(vencida(b)) - Number(vencida(a)) || Number(ativa(b)) - Number(ativa(a))
      || a.unidade.localeCompare(b.unidade) || a.setor.localeCompare(b.setor) || a.funcao.localeCompare(b.funcao))

  const abertas = todas.filter((v) => v.status !== 'preenchida')
  const total = abertas.reduce((a, v) => a + v.quantidade, 0)
  const prio = abertas.filter((v) => v.prioridade)
  const nVencidas = todas.filter(vencida).length
  const url = (f: string, u: string) => `/rh/vagas?${new URLSearchParams({ ...(f ? { f } : {}), ...(u ? { u } : {}) })}`
  const chip = (on: boolean) => `rounded-full border px-3 py-1.5 text-xs font-semibold ${on ? 'border-laranja bg-laranja text-black' : 'border-borda text-suave hover:border-laranja'}`

  return (
    <>
      <Cabecalho kicker="RH · cadastro de vagas"
        titulo={`${total} vagas abertas · ${prio.reduce((a, v) => a + v.quantidade, 0)} priorizadas pela diretoria`}
        sub="Todas as vagas por função, setor e unidade. As linhas com ⚠ foram priorizadas na tela Contratar × compensar: comece por elas." />
      <div className="mb-4 grid gap-3">
        <Aviso erro={sp.erro} />
        {nVencidas > 0 && <p role="alert" className="rounded-lg border border-ruim/60 bg-ruim/10 px-3 py-2 text-sm text-ruim">⚠ {nVencidas} vaga(s) priorizada(s) com prazo vencido.</p>}
        <nav aria-label="Filtros" className="flex flex-wrap gap-2">
          <Link href={url('', unidade)} className={chip(!so)}>Todas</Link>
          <Link href={url('prioridade', unidade)} className={chip(so)}>⚠ Só priorizadas ({prio.length})</Link>
          <span className="mx-1 w-px bg-borda" aria-hidden="true" />
          <Link href={url(so ? 'prioridade' : '', '')} className={chip(!unidade)}>Todas as unidades</Link>
          {unidades.map((u) => <Link key={u} href={url(so ? 'prioridade' : '', u)} className={chip(unidade === u)}>{u}</Link>)}
        </nav>
      </div>

      <div className={`${card} overflow-x-auto p-0`}>
        <table className="w-full min-w-[860px] text-left text-sm">
          <caption className="sr-only">Vagas abertas por função, setor e unidade</caption>
          <thead className="border-b border-borda text-xs uppercase tracking-wider text-suave">
            <tr>
              <th scope="col" className="px-3 py-3">Função</th><th scope="col" className="px-3 py-3">Setor</th><th scope="col" className="px-3 py-3">Unidade</th>
              <th scope="col" className="px-3 py-3 text-right">Vagas</th><th scope="col" className="px-3 py-3">Motivo</th><th scope="col" className="px-3 py-3 text-right">Aberta há</th>
              <th scope="col" className="px-3 py-3">Situação</th>{edita && <th scope="col" className="px-3 py-3"><span className="sr-only">Ações</span></th>}
            </tr>
          </thead>
          <tbody>
            {lista.length === 0 && <tr><td colSpan={8} className="px-3 py-6 text-center text-suave">Nenhuma vaga com esses filtros.</td></tr>}
            {lista.map((v) => {
              const at = ativa(v), venc = vencida(v)
              return (
                <tr key={v.id} className={`border-b border-borda/60 align-top ${venc ? 'bg-ruim/10' : at ? 'bg-laranja/10' : ''}`}>
                  <td className={`px-3 py-3 font-semibold ${at ? `border-l-4 ${venc ? 'border-l-ruim' : 'border-l-laranja'}` : ''}`}>
                    {v.funcao}
                    {v.prioridade && (
                      <p className={`mt-1 text-xs font-semibold ${venc ? 'text-ruim' : at ? 'text-laranja' : 'text-bom'}`}>
                        {at ? '⚠ Prioridade da diretoria' : '✔ Prioridade atendida'}{v.prazo ? ` · prazo ${dataCurta(v.prazo)}${venc ? ' (vencido)' : ''}` : ''}
                      </p>
                    )}
                    {v.prioridade && v.mensagem && <p className="mt-1 max-w-xs text-xs font-normal text-texto/80">“{v.mensagem}”</p>}
                  </td>
                  <td className="px-3 py-3">{v.setor}</td>
                  <td className="px-3 py-3">{v.unidade}</td>
                  <td className="px-3 py-3 text-right text-base font-bold">{v.quantidade}</td>
                  <td className="px-3 py-3 text-xs">{v.motivo}</td>
                  <td className="px-3 py-3 text-right text-xs">{v.dias_aberta} dia(s)</td>
                  <td className="px-3 py-3 text-xs">
                    <span className={`font-semibold ${SIT[v.status]?.cor}`}>{SIT[v.status]?.txt ?? v.status}</span>
                    {v.observacao_rh && <p className="mt-1 max-w-[12rem] text-suave">RH: {v.observacao_rh}</p>}
                  </td>
                  {edita && (
                    <td className="px-3 py-3">
                      {v.status !== 'preenchida' && (
                        <details>
                          <summary className="cursor-pointer text-xs font-semibold text-laranja">Atualizar</summary>
                          <form action={atualizarVaga} className="mt-2 grid w-56 gap-2 text-xs">
                            <input type="hidden" name="id" value={v.id} />
                            <input name="obs" aria-label="Observação do RH" placeholder="Observação (opcional)" className="rounded-lg border border-borda bg-fundo px-2 py-1.5" />
                            {v.status === 'aberta' && <button name="status" value="em_andamento" className="min-h-9 rounded-lg bg-laranja px-3 font-bold text-black">Iniciar recrutamento</button>}
                            <button name="status" value="preenchida" className="min-h-9 rounded-lg border border-bom/60 px-3 font-semibold text-bom">Marcar preenchida</button>
                            {at && <button name="status" value="sem_prioridade" className="min-h-9 rounded-lg border border-borda px-3 text-suave">Tirar prioridade</button>}
                          </form>
                        </details>
                      )}
                    </td>
                  )}
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <p className="mt-3 text-[11px] text-neutro">Ao marcar uma vaga como preenchida, o quadro ocupado do setor é atualizado e quem priorizou é notificado.</p>
    </>
  )
}
