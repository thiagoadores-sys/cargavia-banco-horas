import type { Metadata } from 'next'
import { Suspense } from 'react'
import { contexto, texto, topMov } from '@/lib/dados'
import { fmtHoras, fmtMoeda, fmtPct } from '@/lib/format'
import { FilterBar } from '@/components/painel/FilterBar'
import { Kpi, Painel, Segmentos, Vazio } from '@/components/painel/ui'
import { TopTable } from '@/components/painel/TopTable'
import { hoje } from '@/lib/fluxo'
import { podeDecidir } from '@/lib/perfil'

export const metadata: Metadata = { title: 'Top 100' }

type SP = Promise<Record<string, string | string[] | undefined>>

export default async function ColaboradoresPage({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams
  const ctx = await contexto(sp)
  const ordem = texto(sp.ordem, ['horas', 'valor'], 'horas')
  const barra = (
    <Suspense>
      <FilterBar semanas={ctx.semanas} unidades={ctx.unidades} diretorias={ctx.diretorias} setores={ctx.setores} valores={ctx.filtros} />
    </Suspense>
  )
  if (ctx.semAcesso) return <>{barra}<Vazio texto="Seu usuário ainda não tem escopo de acesso." /></>

  const mov = await topMov(ctx.supabase, ctx.filtros, ordem)
  const top = mov.filter((m) => m.pos !== null)
  const horas = top.reduce((s, m) => s + m.horas, 0)
  const valor = top.reduce((s, m) => s + m.valor, 0)
  const novos = top.filter((m) => m.pos_ant === null).length
  // Setor de cada pessoa (para agrupar uma decisão por setor)
  const unidadeNome = new Map(ctx.unidades.map((u) => [u.id, u.nome]))
  const setorId = new Map(ctx.setores.map((s) => [`${s.nome}|${unidadeNome.get(s.unidade_id)}`, s.id]))
  const setorDe = Object.fromEntries(top.map((m) => [m.colaborador_id, setorId.get(`${m.setor}|${m.unidade}`) ?? 0]))
  const subiram = top.filter((m) => m.horas > m.horas_ant).length

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold">Top 100 maiores bancos</h1>
          <p className="text-sm text-suave">Quem concentra o saldo, quanto custa e quantos dias de folga isso representa.</p>
        </div>
        {barra}
      </div>

      <section aria-label="Resumo do Top 100" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi titulo="Saldo do Top 100" valor={`${fmtHoras(horas)} h`} destaque detalhe={`${top.length} colaboradores`} />
        <Kpi titulo="Passivo do Top 100" valor={fmtMoeda(valor)} detalhe="Se o saldo fosse pago hoje (+50%)" />
        <Kpi titulo="Novos na lista" valor={String(novos)} detalhe="Não estavam no Top 100 na semana anterior" />
        <Kpi titulo="Aumentaram o saldo" valor={fmtPct(top.length ? subiram / top.length : 0, 0)} detalhe={`${subiram} de ${top.length} pessoas`} />
      </section>

      <Painel titulo="Lista nominal" subtitulo="Marque pessoas para enviar uma decisão aos gestores (uma notificação por setor). Busque e filtre pela faixa de risco."
        acoes={<Segmentos param="ordem" atual={ordem} sp={sp} path="/painel/colaboradores"
          opcoes={[{ valor: 'horas', rotulo: 'Ordenar por horas' }, { valor: 'valor', rotulo: 'Ordenar por custo' }]} />}>
        {top.length ? <TopTable linhas={top} setorDe={setorDe} podeDecidir={podeDecidir((ctx.perfil?.papel ?? 'gestor') as 'gestor')} hoje={hoje()} /> : <Vazio texto="Sem colaboradores neste recorte." />}
      </Painel>
    </div>
  )
}
