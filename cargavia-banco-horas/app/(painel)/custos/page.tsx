import Link from 'next/link'
import type { Metadata } from 'next'
import { CoberturaDados } from '@/components/CoberturaDados'
import { Cabecalho } from '@/components/fluxo/ui'
import { Kpi } from '@/components/painel/ui'
import { exigir } from '@/lib/perfil'
import { card } from '@/lib/ui'

export const metadata: Metadata = { title: 'Custo do banco' }
type Passo = { rotulo: string; valor: number }
type PorConvencao = {
  id: number; nome: string; pessoas: number; horas: number; modo_he: string; adicional_util: number; valor_he_util: number | null
  dsr: number; ferias_13: number; fgts: number; so_adicional: number; completo: number; passos: Passo[]
}
type Custo = { horas: number; so_adicional: number; completo: number; valor_hora_medio: number; convencoes: PorConvencao[] }
const pc = (v: number) => `${(Number(v) * 100).toLocaleString('pt-BR', { maximumFractionDigits: 2 })}%`
const brl = (v: number, d = 2) => Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: d })

// Custo do banco: todo o cálculo roda no banco (f_custo), pessoa a pessoa, pela convenção de cada colaborador.
// A tela só exibe. As regras são editadas na Parametrização.
export default async function Custos() {
  const { supabase, perfil } = await exigir(['mestre', 'diretor', 'consultor', 'rh'])
  const { data: sem } = await supabase.rpc('semana_atual')
  const { data } = await supabase.rpc('f_custo', { p_semana: sem, p_unidade: null, p_diretoria: null, p_setor: null })
  const c = (data ?? { horas: 0, so_adicional: 0, completo: 0, valor_hora_medio: 0, convencoes: [] }) as Custo
  const edita = perfil.papel === 'rh' || perfil.papel === 'mestre' || perfil.is_admin
  const reflexo = Number(c.so_adicional) ? Number(c.completo) / Number(c.so_adicional) - 1 : 0

  return (
    <>
      <Cabecalho kicker="Gestão · custo do banco" titulo={`Passivo real: ${brl(c.completo, 0)} (+${pc(reflexo)} sobre a conta manual)`}
        sub="Calculado no sistema, colaborador a colaborador: valor-hora real × hora extra da convenção de cada um × reflexos e encargos da mesma convenção." />
      <CoberturaDados />
      <div className="mb-6 grid gap-3 sm:grid-cols-3">
        <Kpi titulo="Só a hora extra (conta manual)" valor={brl(c.so_adicional, 0)} />
        <Kpi titulo="Com reflexos e encargos" valor={brl(c.completo, 0)} destaque />
        <Kpi titulo="Horas no banco" valor={`${Math.round(Number(c.horas)).toLocaleString('pt-BR')} h`} />
      </div>

      <section className={`${card} mb-6 p-4 sm:p-5`}>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold">Regra aplicada em cada convenção</h2>
          {edita && <Link href="/regras" className="text-sm font-semibold text-laranja underline">Alterar na Parametrização</Link>}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-suave">
              <tr><th className="py-2 pr-3">Convenção</th><th className="pr-3">Pessoas</th><th className="pr-3">Horas</th><th className="pr-3">Hora extra</th><th className="pr-3">DSR</th><th className="pr-3">Férias + 13º</th><th className="pr-3">FGTS</th><th className="pr-3 text-right">Passivo real</th></tr>
            </thead>
            <tbody>
              {c.convencoes.map((v) => (
                <tr key={v.id} className="border-t border-borda">
                  <td className="py-2 pr-3 font-semibold">{v.nome}</td>
                  <td className="pr-3">{v.pessoas.toLocaleString('pt-BR')}</td>
                  <td className="pr-3">{Math.round(v.horas).toLocaleString('pt-BR')} h</td>
                  <td className="pr-3">{v.modo_he === 'valor_fixo' ? `${brl(v.valor_he_util ?? 0)} fixo` : `+${pc(v.adicional_util)} dia útil`}</td>
                  <td className="pr-3">{pc(v.dsr)}</td><td className="pr-3">{pc(v.ferias_13)}</td><td className="pr-3">{pc(v.fgts)}</td>
                  <td className="pr-3 text-right font-bold">{brl(v.completo, 0)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <div className="grid gap-5 lg:grid-cols-2">
        {c.convencoes.map((v) => (
          <section key={v.id} className={`${card} p-4 sm:p-5`}>
            <h2 className="font-semibold">A conta de 1 hora · {v.nome}</h2>
            <p className="mb-3 text-xs text-suave">Média ponderada pelas horas de quem está nesta convenção ({v.pessoas.toLocaleString('pt-BR')} pessoas). Domingos e feriados entram com o adicional próprio.</p>
            <ol className="grid gap-2 text-sm">
              {v.passos.map((p) => <li key={p.rotulo} className="flex justify-between gap-3 rounded-lg bg-superficie-2 px-3 py-2"><span>{p.rotulo}</span><strong>{brl(p.valor)}</strong></li>)}
            </ol>
          </section>
        ))}
      </div>
      <p className="mt-4 text-xs text-neutro">⚠ Percentuais de exemplo até a regra de cada convenção ser conferida pela folha e pelo jurídico do cliente.</p>
    </>
  )
}
