import type { Metadata } from 'next'
import { excluirFeriado, excluirVinculo, salvarFeriado, salvarNatureza, salvarVinculo } from '@/app/actions/extra'
import { Aviso, Cabecalho } from '@/components/fluxo/ui'
import { ConvencaoForm, type Convencao } from '@/components/RegrasForm'
import { dataCurta } from '@/lib/fluxo'
import { exigir } from '@/lib/perfil'
import { card } from '@/lib/ui'

export const metadata: Metadata = { title: 'Parametrização' }
type Vinculo = { id: number; convencao_id: number; unidade_id: number | null; funcao: string | null }

export default async function Regras({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams
  const { supabase, perfil } = await exigir(['rh', 'mestre', 'diretor', 'consultor'])
  const edita = perfil.papel === 'rh' || perfil.papel === 'mestre' || perfil.is_admin
  const [{ data: conv }, { data: fer }, { data: unid }, { data: cob }, { data: vinc }, { data: uso }, { data: funcs }] = await Promise.all([
    supabase.from('convencoes').select('*').order('id'),
    supabase.from('feriados').select('id, data, nome, unidade_id').gte('data', new Date().getFullYear() + '-01-01').order('data').limit(80),
    supabase.from('unidades').select('id, nome').order('nome'),
    supabase.rpc('f_cobertura_dados'),
    supabase.from('convencao_vinculos').select('id, convencao_id, unidade_id, funcao').order('id'),
    supabase.rpc('f_convencoes_uso'),
    supabase.from('quadro').select('funcao').order('funcao').limit(1000),
  ])
  const { data: setoresNat } = await supabase.from('setores').select('nome, natureza').order('nome')
  const naturezas = new Map<string, Set<string>>()
  for (const x of (setoresNat ?? []) as { nome: string; natureza: string }[]) naturezas.set(x.nome, (naturezas.get(x.nome) ?? new Set()).add(x.natureza))
  const vinculos = (vinc ?? []) as Vinculo[]
  const usoDe = new Map(((uso ?? []) as { convencao_id: number; colaboradores: number; manuais: number }[]).map((u) => [u.convencao_id, u]))
  const funcoes = [...new Set(((funcs ?? []) as { funcao: string }[]).map((f) => f.funcao))]
  const convs = (conv ?? []) as Convencao[]
  const pendente = convs.some((c) => !c.regra_confirmada)
  const c = (cob ?? {}) as { colaboradores?: number; com_remuneracao?: number; com_escala?: number; com_extrato?: number }
  const pctDe = (n?: number) => (c.colaboradores ? Math.round(((n ?? 0) / c.colaboradores) * 100) : 0)
  const nomeUnid = new Map((unid ?? []).map((u) => [u.id, u.nome]))
  const campo = 'rounded-lg border border-borda bg-fundo px-3 py-2 text-sm'
  return (
    <>
      <Cabecalho kicker="Gestão · parametrização" titulo="Convenções, valor da hora extra e onde cada regra vale"
        sub="Cadastre cada convenção com o valor da hora extra e os prazos, e vincule às unidades e funções. Toda alteração recalcula o passivo e fica na auditoria." />
      <div className="mb-4 grid gap-3">
        <Aviso erro={sp.erro} ok={sp.ok === 'vinculo' ? 'Vínculo salvo. O passivo foi recalculado.' : sp.ok === 'natureza' ? 'Natureza do setor salva. A matriz Contratar × compensar já usa a nova classificação.' : undefined} />
        <p className="rounded-lg border border-borda bg-superficie px-3 py-2 text-xs text-suave"><strong className="text-texto">Qual convenção vale para cada pessoa:</strong> 1º a informada na planilha (exceção) · 2º unidade + função · 3º função em todas as unidades · 4º unidade inteira · 5º a convenção padrão.</p>
        {pendente && <p role="alert" className="rounded-lg border border-alerta/60 bg-alerta/10 px-3 py-2 text-sm text-alerta">⚠ Regra de cálculo da hora extra ainda não conferida. Os valores em reais são provisórios até a regra do cliente ser cadastrada e confirmada.</p>}
      </div>
      <section className={`${card} mb-6 grid gap-3 p-5 sm:grid-cols-3`} aria-label="Cobertura dos dados reais">
        {[['Com salário real', c.com_remuneracao], ['Com escala cadastrada', c.com_escala], ['Com extrato (vencimento real)', c.com_extrato]].map(([t, n]) => (
          <div key={String(t)}><p className="text-xs text-suave">{t}</p><p className="text-2xl font-bold">{pctDe(Number(n))}%</p><p className="text-xs text-neutro">{Number(n ?? 0).toLocaleString('pt-BR')} de {(c.colaboradores ?? 0).toLocaleString('pt-BR')} colaboradores</p></div>
        ))}
      </section>
      {convs.map((cv) => {
        const u = usoDe.get(cv.id), vs = vinculos.filter((v) => v.convencao_id === cv.id)
        return (
          <section key={cv.id} className={`${card} mb-6 grid gap-4 p-5`}>
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="font-semibold">{cv.nome}</h2>
              <p className="text-xs text-suave">{(u?.colaboradores ?? 0).toLocaleString('pt-BR')} colaborador(es) usam esta convenção{u?.manuais ? ` · ${u.manuais} por exceção na planilha` : ''}</p>
            </div>
            <ConvencaoForm c={cv} edita={edita} />
            <div className="border-t border-borda pt-3">
              <p className="mb-2 text-xs font-semibold text-suave">ONDE VALE</p>
              {vs.length === 0 && <p className="mb-2 text-xs text-neutro">{cv.id === Math.min(...convs.map((x) => x.id)) ? 'Convenção padrão: vale para quem não se encaixa em nenhum vínculo.' : 'Ainda sem vínculo: só vale para quem tiver esta convenção na planilha.'}</p>}
              <ul className="mb-3 flex flex-wrap gap-2">
                {vs.map((v) => (
                  <li key={v.id} className="flex items-center gap-2 rounded-full bg-superficie-2 px-3 py-1 text-xs">
                    <span>{v.unidade_id ? nomeUnid.get(v.unidade_id) : 'Todas as unidades'} · {v.funcao ?? 'todas as funções'}</span>
                    {edita && <form action={excluirVinculo}><input type="hidden" name="id" value={v.id} /><button className="text-suave hover:text-ruim" aria-label="Remover vínculo">✕</button></form>}
                  </li>
                ))}
              </ul>
              {edita && (
                <form action={salvarVinculo} className="flex flex-wrap items-end gap-2">
                  <input type="hidden" name="convencao" value={cv.id} />
                  <label className="grid gap-1 text-xs text-suave">Unidade<select name="unidade" className={campo}><option value="">Todas</option>{(unid ?? []).map((x) => <option key={x.id} value={x.id}>{x.nome}</option>)}</select></label>
                  <label className="grid gap-1 text-xs text-suave">Função<input name="funcao" list={`funcoes-${cv.id}`} placeholder="Todas" className={campo} /></label>
                  <datalist id={`funcoes-${cv.id}`}>{funcoes.map((f) => <option key={f} value={f} />)}</datalist>
                  <button className="min-h-10 rounded-lg border border-laranja px-4 text-sm font-semibold text-laranja">Vincular</button>
                </form>
              )}
            </div>
          </section>
        )
      })}
      {edita && <details className={`${card} mb-6 p-4 sm:p-5`}><summary className="cursor-pointer font-semibold">+ Nova convenção (outro sindicato)</summary><div className="mt-3"><ConvencaoForm c={null} edita /></div></details>}
      <section id="natureza" className={`${card} mb-6 p-4 sm:p-5`}>
        <h2 className="mb-1 font-semibold">Natureza dos setores</h2>
        <p className="mb-3 text-xs text-suave">Setores <strong className="text-texto">administrativos</strong> com quadro completo e banco alto aparecem como <strong className="text-[#93C5FD]">Rever processos</strong> na matriz: a sugestão passa a ser revisar o fluxo e redistribuir tarefas, e não só compensar. Vale para o setor em todas as unidades.</p>
        <ul className="grid gap-2 sm:grid-cols-2">
          {[...naturezas.entries()].map(([nome, nats]) => {
            const atual = nats.size > 1 ? '' : [...nats][0]
            return (
              <li key={nome}>
                <form action={salvarNatureza} className="flex items-center gap-2 rounded-lg bg-superficie-2 px-3 py-2 text-sm">
                  <input type="hidden" name="nome" value={nome} />
                  <span className="flex-1">{nome}{nats.size > 1 && <span className="text-xs text-alerta"> · misto entre unidades</span>}</span>
                  <select name="natureza" defaultValue={atual || 'operacional'} disabled={!edita} aria-label={`Natureza de ${nome}`} className="rounded-lg border border-borda bg-fundo px-2 py-1 text-xs">
                    <option value="operacional">Operacional</option><option value="administrativo">Administrativo</option>
                  </select>
                  {edita && <button className="text-xs font-semibold text-laranja">Salvar</button>}
                </form>
              </li>
            )
          })}
        </ul>
      </section>
      <section className={`${card} p-4 sm:p-5`}>
        <h2 className="mb-1 font-semibold">Feriados</h2>
        <p className="mb-3 text-xs text-suave">Nacionais já cadastrados. Inclua os estaduais e municipais de cada unidade: entram nas horas previstas e no adicional de feriado.</p>
        {edita && (
          <form action={salvarFeriado} className="mb-4 flex flex-wrap items-end gap-2">
            <label className="grid gap-1 text-xs text-suave">Data<input name="data" type="date" required className={campo} /></label>
            <label className="grid gap-1 text-xs text-suave">Unidade<select name="unidade" className={campo}><option value="">Todas (nacional)</option>{(unid ?? []).map((u) => <option key={u.id} value={u.id}>{u.nome}</option>)}</select></label>
            <label className="grid flex-1 gap-1 text-xs text-suave">Nome<input name="nome" required placeholder="Ex.: Aniversário da cidade" className={campo} /></label>
            <button className="min-h-10 rounded-lg bg-laranja px-4 text-sm font-bold text-black">Adicionar</button>
          </form>
        )}
        <ul className="grid gap-1 text-sm sm:grid-cols-2">
          {(fer ?? []).map((f) => (
            <li key={f.id} className="flex items-center justify-between gap-2 rounded bg-superficie-2 px-3 py-1.5">
              <span><strong>{dataCurta(f.data)}</strong> · {f.nome} <span className="text-xs text-suave">· {f.unidade_id ? nomeUnid.get(f.unidade_id) : 'nacional'}</span></span>
              {edita && <form action={excluirFeriado}><input type="hidden" name="id" value={f.id} /><button className="text-xs text-suave underline" aria-label={`Excluir ${f.nome}`}>excluir</button></form>}
            </li>
          ))}
        </ul>
      </section>
    </>
  )
}
