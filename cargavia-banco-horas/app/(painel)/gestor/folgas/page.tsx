import type { Metadata } from 'next'
import Link from 'next/link'
import { cancelarFolga, confirmarFolga } from '@/app/actions/fluxo'
import { Aviso, Cabecalho, btnPrim } from '@/components/fluxo/ui'
import { SeletorSetor } from '@/components/fluxo/SeletorSetor'
import { MOTIVOS_NAO_FOLGA, dataSemana, descricaoFolga, hoje, horasTxt, type Folga } from '@/lib/fluxo'
import { setorEmFoco } from '@/lib/gestor'
import { exigir } from '@/lib/perfil'
import { card, select } from '@/lib/ui'

export const metadata: Metadata = { title: 'Folgas' }
const ST: Record<string, [string, string]> = { aguardando_rh: ['Aguardando RH', 'text-alerta'], aprovada: ['Aprovada', 'text-bom'], recusada_rh: ['Recusada pelo RH', 'text-ruim'] }
const CONF: Record<string, [string, string]> = {
  realizada: ['✔ Realizada', 'text-bom'], divergencia: ['⚠ Divergência: você disse Sim, mas o banco não caiu o esperado · o RH confere', 'text-laranja'],
  nao_tirada: ['Não tirada', 'text-ruim'], aguardando_base: ['Aguardando a próxima base semanal', 'text-suave'], sem_confirmacao: ['Sem confirmação', 'text-alerta'],
}

export default async function FolgasGestor({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams
  const { supabase, perfil } = await exigir(['gestor', 'mestre', 'rh'])
  const { opcoes, atual } = await setorEmFoco(supabase, perfil, sp.setor)
  if (!atual) return <p className="text-suave">Nenhum setor liberado.</p>
  const [{ data: fol }, { data: conf }] = await Promise.all([
    supabase.from('folgas').select('*, colaboradores(nome)').eq('setor_id', atual.id).neq('status', 'cancelada').order('dia'),
    supabase.rpc('f_conferencia', { p_setor: atual.id }),
  ])
  const folgas = (fol ?? []) as (Folga & { colaboradores: { nome: string } | null })[]
  const h = hoje()
  const confirmar = folgas.filter((f) => f.status === 'aprovada' && f.dia <= h && f.confirmacao === 'pendente')
  const futuras = folgas.filter((f) => f.dia > h)
  const resultado = new Map(((conf ?? []) as { folga_id: string; resultado: string }[]).map((c) => [c.folga_id, c.resultado]))
  const conferidas = folgas.filter((f) => f.dia <= h && f.confirmacao !== 'pendente').reverse()

  return (
    <>
      <Cabecalho kicker={`Folgas · ${atual.nome}`} titulo={confirmar.length ? `${confirmar.length} folga(s) para confirmar` : 'Folgas da equipe'}
        sub="O gestor agenda, o RH aprova e, depois do dia, o gestor confirma. A conferência usa a base semanal do banco (sem espelho de ponto)."
        acoes={<div className="flex flex-wrap gap-2"><SeletorSetor opcoes={opcoes} atual={atual.id} acao="/gestor/folgas" /><Link href={`/gestor/folgas/nova?setor=${atual.id}`} className={btnPrim}>+ Agendar folga</Link></div>} />
      <div className="mb-4"><Aviso erro={sp.erro} /></div>

      {confirmar.length > 0 && (
        <section aria-labelledby="t-conf" className="mb-5 rounded-2xl border border-laranja/60 bg-laranja/5 p-5">
          <h2 id="t-conf" className="mb-3 font-semibold">A folga aconteceu?</h2>
          <ul className="grid gap-2">
            {confirmar.map((f) => (
              <li key={f.id} className="flex flex-wrap items-center gap-3 rounded-xl bg-superficie p-3">
                <span className="flex-1 text-sm"><strong>{f.colaboradores?.nome}</strong><span className="block text-xs text-suave">{dataSemana(f.dia)} · {descricaoFolga(f)}</span></span>
                <form action={confirmarFolga} className="flex flex-wrap items-center gap-2">
                  <input type="hidden" name="id" value={f.id} />
                  <button name="resp" value="sim" className="min-h-10 rounded-lg bg-laranja px-4 text-sm font-bold text-black">Sim</button>
                  <select name="motivo" aria-label="Motivo se não aconteceu" className={`${select} text-xs`} defaultValue="">
                    <option value="">Motivo (se não)</option>{MOTIVOS_NAO_FOLGA.map((m) => <option key={m}>{m}</option>)}
                  </select>
                  <button name="resp" value="nao" className="min-h-10 rounded-lg border border-borda px-3 text-sm">Não</button>
                  <button name="resp" value="remarcar" className="min-h-10 rounded-lg border border-borda px-3 text-sm">Remarcar</button>
                </form>
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="grid gap-5 lg:grid-cols-2">
        <section className={`${card} p-4 sm:p-5`}>
          <h2 className="mb-3 font-semibold">Programadas · {horasTxt(futuras.reduce((a, f) => a + Number(f.horas), 0))}</h2>
          <ul className="grid gap-2 text-sm">
            {futuras.length === 0 && <li className="text-suave">Nenhuma folga futura.</li>}
            {futuras.map((f) => (
              <li key={f.id} className="flex items-center gap-3 rounded-lg bg-superficie-2 px-3 py-2">
                <span className="flex-1"><strong>{f.colaboradores?.nome}</strong> · {dataSemana(f.dia)} · {descricaoFolga(f)}</span>
                <span className={`text-xs font-bold ${ST[f.status]?.[1]}`}>{ST[f.status]?.[0]}</span>
                {f.status !== 'recusada_rh' && <form action={cancelarFolga}><input type="hidden" name="id" value={f.id} /><button className="text-xs text-ruim underline">cancelar</button></form>}
              </li>
            ))}
          </ul>
        </section>
        <section className={`${card} p-4 sm:p-5`}>
          <h2 className="mb-3 font-semibold">Conferidas com o banco</h2>
          <ul className="grid gap-2 text-sm">
            {conferidas.length === 0 && <li className="text-suave">Nada conferido ainda.</li>}
            {conferidas.map((f) => {
              const r = CONF[resultado.get(f.id) ?? 'aguardando_base'] ?? CONF.aguardando_base
              return (
                <li key={f.id} className="rounded-lg bg-superficie-2 px-3 py-2">
                  <strong>{f.colaboradores?.nome}</strong> · {dataSemana(f.dia)} · {descricaoFolga(f)}
                  <span className={`block text-xs font-bold ${r[1]}`}>{f.confirmacao === 'sim' ? r[0] : f.confirmacao === 'remarcar' ? '↻ Para remarcar' : `✕ Não tirada${f.motivo_nao ? ` · ${f.motivo_nao}` : ''}`}</span>
                </li>
              )
            })}
          </ul>
        </section>
      </div>
    </>
  )
}
