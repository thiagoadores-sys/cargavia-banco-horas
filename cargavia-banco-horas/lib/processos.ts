// Roteiro de revisão de processos (setores administrativos com quadro completo e banco alto).
// Usado no card da matriz (Presidência escolhe os pontos) e no plano que o gestor preenche.
export const ROTEIRO = [
  { id: 'atividades', titulo: 'Mapear as atividades que mais geram hora extra', guia: 'Quais 3 atividades mais consomem horas fora da jornada? Em que dias e horários acontecem?' },
  { id: 'concentracao', titulo: 'Ver se tarefas críticas estão concentradas em poucas pessoas', guia: 'O que só uma pessoa sabe fazer? Existe backup treinado para cada tarefa crítica?' },
  { id: 'picos', titulo: 'Escalonar picos de fechamento (mês, folha, faturamento)', guia: 'Quais prazos se acumulam nos mesmos dias? Dá para antecipar etapas ou distribuir ao longo do mês?' },
  { id: 'retrabalho', titulo: 'Cortar retrabalho e aprovações em excesso', guia: 'Onde a tarefa volta para correção? Quantas aprovações são realmente necessárias?' },
  { id: 'automacao', titulo: 'Automatizar tarefas manuais e repetitivas', guia: 'O que é digitado ou copiado à mão? Que planilhas poderiam virar relatório do sistema?' },
  { id: 'redistribuir', titulo: 'Redistribuir tarefas para quem tem menos banco', guia: 'Quem da equipe tem menos banco e pode assumir parte das tarefas, com treinamento se preciso?' },
] as const
export const TIPOS_ACAO = ['Redistribuir tarefa', 'Treinar backup', 'Padronizar / criar procedimento', 'Eliminar etapa ou aprovação', 'Automatizar', 'Escalonar prazos', 'Outro'] as const
export const STATUS_ACAO = { a_fazer: 'A fazer', andamento: 'Em andamento', feito: 'Feito' } as const
export const APOIOS = ['TI / sistemas', 'Outra área', 'Treinamento', 'Orçamento', 'Presidência'] as const

export type ItemDiagnostico = { id: string; verificado: boolean; problema: boolean; obs: string }
export type AcaoPlano = { o_que: string; tipo: string; responsavel: string; prazo: string; horas_mes: number; status: keyof typeof STATUS_ACAO }
export type PlanoProcessos = {
  diagnostico: ItemDiagnostico[]; acoes: AcaoPlano[]; redistribuicao: string; apoio: string[]; apoio_obs: string
  meta_pct: number; reavaliacao: string; enviado_em?: string | null; atualizado_em?: string | null
}

// Pontos que a Presidência marcou ao pedir o plano (vêm na descrição da decisão como "• item")
export function pedidos(descricao: string) {
  return ROTEIRO.filter((r) => descricao.split('\n').some((l) => l.replace(/^•\s*/, '').trim() === r.titulo)).map((r) => r.id as string)
}
export function progresso(p: PlanoProcessos | null | undefined) {
  const acoes = p?.acoes ?? []
  const feitas = acoes.filter((a) => a.status === 'feito').length
  const horas = acoes.reduce((t, a) => t + (Number(a.horas_mes) || 0), 0)
  return { total: acoes.length, feitas, horas, pct: acoes.length ? feitas / acoes.length : 0 }
}
