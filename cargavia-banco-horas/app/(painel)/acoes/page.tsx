import type { Metadata } from 'next'
import Link from 'next/link'
import { AcaoResponder } from '@/components/fluxo/AcaoResponder'
import { CobrarGestor } from '@/components/fluxo/CobrarGestor'
import { Cabecalho } from '@/components/fluxo/ui'
import { carregarDecisoes } from '@/lib/decisoes'
import { pendenciasGestores, resumoPend, type Pend } from '@/lib/pendencias'
import { dataCurta, hoje } from '@/lib/fluxo'
import { exigir } from '@/lib/perfil'
import { STATUS_ACAO, acaoCompleta, faltaNaAcao, type AcaoPlano } from '@/lib/processos'
import { card } from '@/lib/ui'

export const metadata: Metadata = { title: 'Ações dos planos' }
type SP = Promise<Record<string, string | undefined>>
const FILTROS = [
  { id: 'abertas', t: 'Em aberto' }, { id: 'pendente', t: 'Pendentes de responder' }, { id: 'atrasada', t: 'Atrasadas' },
  { id: 'a_fazer', t: 'A fazer' }, { id: 'andamento', t: 'Em andamento' }, { id: 'feito', t: 'Feitas' }, { id: 'todas', t: 'Todas' },
] as const

// Todas as ações dos planos de revisão: andamento, pendências e resposta direta pelo gestor
export default async function AcoesPlanos({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams
  const { supabase, perfil } = await exigir(['gestor', 'mestre', 'diretor', 'consultor', 'rh'])
  const hj = hoje()
  const cobra = ['consultor', 'mestre', 'diretor'].includes(perfil.papel)
  const todasDec = await carregarDecisoes(supabase)
  // Gestores com pendências, para o consultor (e a diretoria) cobrar antes de escalar
  const { comPend, semResp, escalar } = cobra ? await pendenciasGestores(supabase, todasDec) : { comPend: [], semResp: [], escalar: [] }
  const aCobrar = comPend
  const cobradoHa = (x: Pend) => x.cobradoHa
  const decisoes = todasDec.filter((d) => d.tipo === 'processos' && d.plano_processos && !['cancelada'].includes(d.status))
  // Só o gestor responsável pelo setor responde; os demais perfis apenas visualizam
  const podeResponder = (setor: number, status: string) => ['aguardando', 'execucao'].includes(status)
    && perfil.papel === 'gestor' && (perfil.setor_ids ?? []).includes(setor)
  const situacao = (a: AcaoPlano) => (!acaoCompleta(a) ? 'pendente' : a.status !== 'feito' && a.prazo < hj ? 'atrasada' : a.status)
  const todas = decisoes.flatMap((d) => d.plano_processos!.acoes.map((a, i) => ({ d, a, i, sit: situacao(a) })).filter((x) => x.a.o_que.trim()))
  const conta = (f: string) => todas.filter((x) => casa(x.sit, f)).length
  function casa(sit: string, f: string) {
    return f === 'todas' ? true : f === 'abertas' ? sit !== 'feito' : f === 'a_fazer' || f === 'andamento' ? sit === f : sit === f
  }
  const filtro = FILTROS.some((f) => f.id === sp.filtro) ? sp.filtro! : 'abertas'
  const setores = [...new Map(decisoes.map((d) => [d.setor_id, d.setor])).entries()].sort((a, b) => a[1].localeCompare(b[1]))
  const setor = sp.setor ? Number(sp.setor) : null
  const ordem: Record<string, number> = { pendente: 0, atrasada: 1, andamento: 2, a_fazer: 3, feito: 4 }
  const lista = todas.filter((x) => casa(x.sit, filtro) && (!setor || x.d.setor_id === setor))
    .sort((x, y) => ordem[x.sit] - ordem[y.sit] || (x.a.prazo || '9').localeCompare(y.a.prazo || '9'))
  const q = (o: Record<string, string | null>) => {
    const p = new URLSearchParams(); const v = { filtro, setor: setor ? String(setor) : null, ...o }
    Object.entries(v).forEach(([k, val]) => { if (val) p.set(k, val) }); return `/acoes?${p}`
  }
  const selo: Record<string, string> = { pendente: 'bg-alerta/15 text-alerta', atrasada: 'bg-ruim/15 text-ruim', a_fazer: 'bg-superficie-2 text-suave', andamento: 'bg-[#60A5FA]/15 text-[#93C5FD]', feito: 'bg-bom/15 text-bom' }
  const rotulo: Record<string, string> = { pendente: 'Pendente de responder', atrasada: 'Atrasada', ...STATUS_ACAO }


  return (
    <>
      <Cabecalho kicker="Ação · planos de revisão" titulo="Ações dos planos"
        sub={perfil.papel === 'gestor' ? 'Tudo o que você se comprometeu a fazer. Responda as pendentes e atualize o andamento por aqui.' : 'Somente visualização: andamento de todas as ações dos planos de revisão, com o que está pendente ou atrasado. Quem responde é o gestor responsável pelo setor.'} />
      {cobra && (
        <section aria-labelledby="t-cobrar" className={`${card} mb-6 grid gap-3 p-4`}>
          <h2 id="t-cobrar" className="font-semibold">Gestores com pendências ({aCobrar.length})</h2>
          <div className="grid grid-cols-3 gap-2">
            <div className="rounded-lg border border-borda bg-superficie-2 p-3"><p className="text-2xl font-bold tabular-nums">{comPend.length}</p><p className="text-xs text-suave">Gestores com pendência</p></div>
            <div className="rounded-lg border border-borda bg-superficie-2 p-3"><p className={`text-2xl font-bold tabular-nums ${semResp.length ? 'text-alerta' : ''}`}>{semResp.length}</p><p className="text-xs text-suave">Cobrados e ainda sem resolver</p></div>
            <div className={`rounded-lg border p-3 ${escalar.length ? 'border-ruim/60 bg-ruim/10' : 'border-borda bg-superficie-2'}`}><p className={`text-2xl font-bold tabular-nums ${escalar.length ? 'text-ruim' : ''}`}>{escalar.length}</p><p className="text-xs text-suave">Há mais de 24 h · escalar à diretoria</p></div>
          </div>
          <p className="text-xs text-suave">Cobre o gestor antes de a pendência chegar à diretoria. Ele recebe a mensagem nas notificações (no máximo 1 cobrança a cada 12 h por setor).</p>
          {aCobrar.length === 0 ? <p className="text-sm text-bom">✔ Nenhum gestor com pendência.</p> : (
            <ul className="grid gap-2">
              {aCobrar.map((x) => (
                <li key={x.setor} className="flex flex-wrap items-start justify-between gap-3 rounded-lg border border-borda bg-superficie-2 p-3">
                  <div className="min-w-0">
                    <p className="font-semibold">{x.gestor} <span className="font-normal text-suave">· {x.nome}</span></p>
                    <p className={`text-xs ${x.vencidas || x.atrasadas ? 'text-ruim' : 'text-alerta'}`}>{resumoPend(x)}</p>
                    {cobradoHa(x) !== null && (
                      <p className={`mt-1 text-xs font-semibold ${cobradoHa(x)! >= 24 ? 'text-ruim' : 'text-suave'}`}>
                        Cobrado há {cobradoHa(x)! < 1 ? 'menos de 1 h' : `${cobradoHa(x)} h`} e ainda sem resolver{cobradoHa(x)! >= 24 ? ' · escalar à diretoria' : ''}
                      </p>
                    )}
                  </div>
                  <CobrarGestor setor={x.setor} gestor={x.gestor} sugestao={`Olá! Há pendências no setor ${x.nome}: ${resumoPend(x)}. Responda pelo sistema até o fim do dia, por favor.`} />
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
      <div className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
        {FILTROS.map((f) => (
          <Link key={f.id} href={q({ filtro: f.id })} aria-current={f.id === filtro ? 'page' : undefined}
            className={`rounded-xl border p-3 ${f.id === filtro ? 'border-laranja bg-laranja/10' : 'border-borda bg-superficie hover:border-laranja'}`}>
            <p className={`text-2xl font-bold tabular-nums ${f.id === 'pendente' && conta(f.id) ? 'text-alerta' : f.id === 'atrasada' && conta(f.id) ? 'text-ruim' : ''}`}>{conta(f.id)}</p>
            <p className="text-xs text-suave">{f.t}</p>
          </Link>
        ))}
      </div>
      {setores.length > 1 && (
        <nav aria-label="Setor" className="mb-4 flex gap-2 overflow-x-auto pb-1">
          <Link href={q({ setor: null })} className={`shrink-0 rounded-full border px-3 py-1.5 text-xs ${!setor ? 'border-laranja text-laranja' : 'border-borda'}`}>Todos os setores</Link>
          {setores.map(([id, nome]) => <Link key={id} href={q({ setor: String(id) })} className={`shrink-0 rounded-full border px-3 py-1.5 text-xs ${setor === id ? 'border-laranja text-laranja' : 'border-borda'}`}>{nome}</Link>)}
        </nav>
      )}
      {lista.length === 0 ? <p className={`${card} p-6 text-sm text-suave`}>{todas.length === 0 ? 'Nenhum plano de revisão com ações ainda.' : 'Nada neste filtro.'}</p> : (
        <ul className="grid gap-3">
          {lista.map(({ d, a, i, sit }) => (
            <li key={d.id + i} className={`${card} grid gap-2 p-4`}>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-semibold">{a.o_que}</p>
                  <p className="text-xs text-suave">{d.setor} · {a.tipo}{a.por_que ? ` · ${a.por_que}` : ''}</p>
                </div>
                <span className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold ${selo[sit]}`}>{rotulo[sit]}</span>
              </div>
              <p className="text-sm">
                <span className="text-suave">Quem:</span> {a.responsavel || <em className="text-alerta">a definir</em>} · <span className="text-suave">Quando:</span>{' '}
                {a.prazo ? <span className={sit === 'atrasada' ? 'font-semibold text-ruim' : ''}>{dataCurta(a.prazo)}</span> : <em className="text-alerta">a definir</em>}
                {a.como ? <span className="block text-xs text-suave">Como: {a.como}</span> : null}
              </p>
              {sit === 'pendente' && <p className="text-xs text-alerta">Falta: {faltaNaAcao(a).join(', ') || 'detalhar'}</p>}
              {podeResponder(d.setor_id, d.status) ? (
                a.tipo === 'Redistribuir tarefa' && sit === 'pendente'
                  ? <Link href={`/gestor/decisoes/${d.id}/plano`} className="inline-flex min-h-11 w-fit items-center rounded-lg border border-laranja px-4 text-sm font-semibold text-laranja">Completar a redistribuição no plano</Link>
                  : <AcaoResponder id={d.id} indice={i} hoje={hj} inicial={{ responsavel: a.responsavel, prazo: a.prazo, como: a.como ?? '', status: a.status }} />
              ) : null}
              <Link href={`/plano-revisao/${d.id}`} className="w-fit text-xs text-suave underline">Ver o plano do setor</Link>
            </li>
          ))}
        </ul>
      )}
    </>
  )
}
