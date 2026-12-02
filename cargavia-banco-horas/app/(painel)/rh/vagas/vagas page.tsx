import type { Metadata } from 'next'
import { atualizarVaga } from '@/app/actions/extra'
import { Aviso, Cabecalho } from '@/components/fluxo/ui'
import { dataCurta, hoje } from '@/lib/fluxo'
import { exigir } from '@/lib/perfil'
import { card } from '@/lib/ui'

export const metadata: Metadata = { title: 'Vagas prioritárias' }
type Vaga = {
  id: string; funcao: string; quantidade: number; prazo: string; mensagem: string; status: string; observacao_rh: string | null
  criado_em: string; setores: { nome: string; unidades: { nome: string } | null } | null
}
const COLS = [
  { status: 'aberta', titulo: 'Abertas', cor: 'text-laranja' },
  { status: 'em_andamento', titulo: 'Em recrutamento', cor: 'text-alerta' },
  { status: 'preenchida', titulo: 'Preenchidas', cor: 'text-bom' },
]

export default async function VagasRH({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams
  const { supabase, perfil } = await exigir(['rh', 'mestre', 'diretor', 'consultor'])
  const { data } = await supabase.from('vagas_prioridade').select('*, setores(nome, unidades(nome))').neq('status', 'cancelada').order('prazo')
  const vagas = (data ?? []) as unknown as Vaga[]
  const edita = perfil.papel === 'rh' || perfil.papel === 'mestre'
  const h = hoje()
  const abertas = vagas.filter((v) => v.status !== 'preenchida')
  const atrasadas = abertas.filter((v) => v.prazo < h)
  const total = (st: string) => vagas.filter((v) => v.status === st).reduce((a, v) => a + v.quantidade, 0)

  return (
    <>
      <Cabecalho kicker="RH · vagas priorizadas pela diretoria" titulo={`${total('aberta') + total('em_andamento')} vaga(s) para repor${atrasadas.length ? ` · ${atrasadas.length} com prazo vencido` : ''}`}
        sub="Vêm da tela Contratar × compensar: setores com banco alto por falta de gente. Atualize o andamento; quem priorizou é notificado." />
      <div className="mb-4"><Aviso erro={sp.erro} /></div>
      <div className="grid items-start gap-4 lg:grid-cols-3">
        {COLS.map((c) => {
          const lista = vagas.filter((v) => v.status === c.status)
          return (
            <section key={c.status} aria-label={c.titulo} className="grid gap-3 rounded-2xl border border-borda bg-fundo p-3">
              <h2 className={`flex justify-between px-1 text-xs font-bold uppercase tracking-wider ${c.cor}`}>{c.titulo}<span className="text-neutro">{lista.reduce((a, v) => a + v.quantidade, 0)} vaga(s)</span></h2>
              {lista.length === 0 && <p className="px-1 text-xs text-neutro">Nada aqui.</p>}
              {lista.map((v) => {
                const vencida = v.status !== 'preenchida' && v.prazo < h
                return (
                  <article key={v.id} className={`${card} grid gap-2 p-4 ${vencida ? 'border-ruim/60' : ''}`}>
                    <p className="text-lg font-bold">{v.quantidade} × {v.funcao}</p>
                    <p className="text-sm text-suave">{v.setores?.nome} · {v.setores?.unidades?.nome}</p>
                    <p className={`text-xs font-semibold ${vencida ? 'text-ruim' : 'text-suave'}`}>Prazo {dataCurta(v.prazo)}{vencida ? ' · vencido' : ''} · priorizada em {dataCurta(v.criado_em)}</p>
                    {v.mensagem && <p className="text-xs text-texto/80">“{v.mensagem}”</p>}
                    {v.observacao_rh && <p className="text-xs text-bom">RH: {v.observacao_rh}</p>}
                    {edita && v.status !== 'preenchida' && (
                      <form action={atualizarVaga} className="grid gap-2 border-t border-borda pt-2">
                        <input type="hidden" name="id" value={v.id} />
                        <input name="obs" placeholder="Observação (ex.: 3 candidatos em entrevista)" className="rounded-lg border border-borda bg-fundo px-2 py-1.5 text-xs" />
                        <div className="flex flex-wrap gap-2">
                          {v.status === 'aberta' && <button name="status" value="em_andamento" className="min-h-9 rounded-lg bg-laranja px-3 text-xs font-bold text-black">Iniciar recrutamento</button>}
                          <button name="status" value="preenchida" className="min-h-9 rounded-lg border border-bom/60 px-3 text-xs font-semibold text-bom">Marcar preenchida</button>
                          <button name="status" value="cancelada" className="min-h-9 rounded-lg border border-borda px-3 text-xs text-suave">Cancelar</button>
                        </div>
                      </form>
                    )}
                  </article>
                )
              })}
            </section>
          )
        })}
      </div>
    </>
  )
}
