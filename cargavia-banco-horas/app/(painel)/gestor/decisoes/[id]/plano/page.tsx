import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
import { PlanoProcessosForm } from '@/components/fluxo/PlanoProcessosForm'
import { dataCurta, hoje, horasTxt } from '@/lib/fluxo'
import { carregarDecisoes } from '@/lib/decisoes'
import { exigir } from '@/lib/perfil'
import { pedidos } from '@/lib/processos'

export const metadata: Metadata = { title: 'Plano de revisão de processos' }

export default async function PlanoRevisao({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const { supabase, perfil } = await exigir(['gestor', 'mestre', 'diretor', 'consultor', 'rh'])
  const [d] = await carregarDecisoes(supabase, { id })
  if (!d || d.tipo !== 'processos') notFound()
  // Só o gestor responsável preenche; os outros perfis vão para o relatório (somente leitura)
  if (perfil.papel !== 'gestor' || !(perfil.setor_ids ?? []).includes(d.setor_id)) redirect(d.plano_processos ? `/plano-revisao/${d.id}` : `/decisoes/${d.id}`)
  const { data: sem } = await supabase.rpc('semana_atual')
  const { data: top } = await supabase.rpc('f_topo_setores', { p_semana: sem, p_setores: [d.setor_id] })
  const pessoas = ((top ?? []) as { nome: string; funcao: string; horas: number }[]).slice(0, 6).map((x) => ({ ...x, horas: Number(x.horas) }))
  // Equipe do setor com o banco de cada um (para a redistribuição por seleção)
  const { data: eq } = await supabase.from('banco_horas').select('horas, colaboradores(id, nome, funcao, situacao)').eq('semana_id', sem).eq('setor_id', d.setor_id).limit(1000)
  const equipe = ((eq ?? []) as unknown as { horas: number; colaboradores: { id: number; nome: string; funcao: string; situacao: string } | null }[])
    .filter((x) => x.colaboradores && x.colaboradores.situacao !== 'Desligado')
    .map((x) => ({ id: x.colaboradores!.id, nome: x.colaboradores!.nome, funcao: x.colaboradores!.funcao, horas: Number(x.horas) }))
    .sort((a, b) => b.horas - a.horas)
  const editavel = d.status === 'aguardando' || d.status === 'execucao'

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Link href="/gestor/decisoes" className="text-sm text-suave hover:text-texto">← Decisões</Link>
        {d.plano_processos && <Link href={`/plano-revisao/${d.id}`} className="rounded-lg border border-laranja px-3 py-1.5 text-sm font-semibold text-laranja">Ver relatório do plano</Link>}
      </div>
      <p className="mt-3 text-xs font-bold uppercase tracking-[0.16em] text-[#93C5FD]">Rever processos e redistribuir tarefas · {d.setor}</p>
      <h1 className="mt-1 text-2xl font-bold">Plano de revisão do setor</h1>
      <p className="mt-1 max-w-3xl text-sm text-suave">
        O quadro está completo e o banco continua alto: o excesso costuma vir do jeito que o trabalho está organizado. Use o roteiro para entender a causa com a equipe,
        defina ações com responsável e prazo e acompanhe o andamento por aqui. Banco do setor no pedido: {horasTxt(d.banco_inicial)} · prazo {dataCurta(d.prazo)}.
      </p>
      <div className="mt-5">
        {editavel ? (
          <PlanoProcessosForm id={d.id} inicial={d.plano_processos ?? null} pedidos={pedidos(d.descricao)} pessoas={pessoas} equipe={equipe}
            metaSugerida={d.meta_reducao} prazo={d.prazo} hoje={hoje()} enviado={d.status === 'execucao'}
            contexto={`Setor com quadro completo e banco de ${horasTxt(d.banco_inicial)} no pedido da Presidência.`} />
        ) : <p className="text-sm text-suave">Esta decisão está como “{d.status}” e o plano não pode mais ser editado.</p>}
      </div>
    </>
  )
}
