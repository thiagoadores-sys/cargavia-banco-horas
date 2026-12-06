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
// Espinha de peixe (Ishikawa · 6M): cada pergunta, se a resposta for "sim", vira uma causa pronta
export const CATEGORIAS_6M = [
  { id: 'metodo', titulo: 'Método', guia: 'Como o trabalho é feito', perguntas: [
    { q: 'Existe procedimento escrito e seguido por todos?', causa: 'Falta de procedimento padrão' },
    { q: 'A tarefa volta para correção com frequência?', causa: 'Retrabalho por erros ou devoluções' },
    { q: 'Há aprovações ou conferências que não agregam?', causa: 'Excesso de aprovações e conferências' },
    { q: 'A etapa só começa depois que outra área termina?', causa: 'Dependência de outra área para iniciar' },
  ] },
  { id: 'mao_obra', titulo: 'Mão de obra', guia: 'Quem faz o trabalho', perguntas: [
    { q: 'Só uma ou duas pessoas sabem fazer as tarefas críticas?', causa: 'Conhecimento concentrado, sem backup' },
    { q: 'Há alguém novo ou sem treinamento na função?', causa: 'Equipe sem treinamento suficiente' },
    { q: 'Faltas, férias ou afastamentos sobrecarregam quem fica?', causa: 'Ausências sem cobertura' },
    { q: 'As tarefas estão divididas de forma equilibrada?', causa: 'Distribuição desigual de tarefas' },
  ] },
  { id: 'maquina', titulo: 'Máquina / sistemas', guia: 'Ferramentas usadas', perguntas: [
    { q: 'O sistema fica lento ou cai nos horários de pico?', causa: 'Sistema lento ou instável' },
    { q: 'A mesma informação é digitada em mais de um sistema ou planilha?', causa: 'Falta de integração entre sistemas' },
    { q: 'Faltam acessos, equipamentos ou licenças?', causa: 'Falta de acessos ou equipamentos' },
    { q: 'Algum relatório é montado à mão todo mês?', causa: 'Relatórios montados manualmente' },
  ] },
  { id: 'material', titulo: 'Material / informação', guia: 'O que chega para o trabalho', perguntas: [
    { q: 'As informações chegam dentro do prazo?', causa: 'Informação chega atrasada' },
    { q: 'Os dados chegam completos e corretos?', causa: 'Informação incompleta ou com erro' },
    { q: 'É preciso cobrar documentos de outras áreas?', causa: 'Documentos dependem de cobrança' },
    { q: 'A mesma informação vem de várias fontes diferentes?', causa: 'Informação espalhada em várias fontes' },
  ] },
  { id: 'medicao', titulo: 'Medição', guia: 'Como o trabalho é controlado', perguntas: [
    { q: 'Os prazos obrigam a fazer tudo no mesmo dia?', causa: 'Prazos concentrados no mesmo dia' },
    { q: 'Todos os controles e relatórios exigidos ainda são usados?', causa: 'Controles que ninguém usa' },
    { q: 'A equipe sabe quanto tempo cada tarefa leva?', causa: 'Ninguém mede o tempo das tarefas' },
    { q: 'A hora extra é feita sem aprovação ou análise prévia?', causa: 'Hora extra sem aprovação prévia' },
  ] },
  { id: 'meio', titulo: 'Meio ambiente', guia: 'O contexto em volta', perguntas: [
    { q: 'O volume tem picos (fechamento, fim de ano, sazonalidade)?', causa: 'Picos de demanda' },
    { q: 'Outras áreas pedem urgências fora do fluxo?', causa: 'Urgências de outras áreas' },
    { q: 'Interrupções constantes atrapalham a concentração?', causa: 'Interrupções frequentes' },
    { q: 'Reuniões tomam o horário produtivo?', causa: 'Reuniões em excesso' },
  ] },
] as const

// Perguntas que guiam cada etapa do plano
export const GUIAS = {
  problema: ['Qual atividade mais faz a equipe ficar além do horário?', 'Em que dias da semana ou do mês as horas extras se concentram?',
    'Quantas pessoas e quantas horas isso envolve?', 'O que acontece se a tarefa não for feita no dia (prazo, multa, cliente)?'],
  checklist: ['Converse com quem faz o trabalho, não só com quem coordena.', 'Peça exemplos concretos da última semana ou do último fechamento.',
    'Se a resposta for "depende", anote de quê.'],
  ishikawa: ['Leia as perguntas de cada categoria com a equipe.', 'Se a resposta for "sim, acontece aqui", toque em + causa ou escreva com as palavras da equipe.',
    'Depois marque com ★ as 1 ou 2 causas que mais geram horas.'],
  porques: ['Comece pela causa principal (★).', 'A cada resposta, pergunte de novo: "por que isso acontece?".',
    'Pare quando a resposta for algo que a equipe ou a empresa consegue mudar.', 'Teste: se resolvermos isso, o problema volta?'],
  acoes: ['Qual ação concreta elimina a causa raiz, e não só o sintoma?', 'Quem tem autonomia para executar?',
    'Até quando é realista concluir?', 'Precisa de investimento ou de outra área?', 'Quantas horas por mês essa ação deve evitar?'],
  redistribuicao: ['Quem tem menos banco e pode assumir parte das tarefas?', 'Que tarefas podem mudar de mãos sem perder qualidade?',
    'Precisa treinar? Por quanto tempo alguém acompanha?', 'Como garantir que a tarefa não volte para a mesma pessoa?'],
  apoio: ['Alguma ação depende de TI, de outra área ou de fornecedor?', 'Precisa de orçamento?', 'A Presidência precisa decidir ou destravar algo?'],
  acompanhamento: ['Que número vai mostrar que melhorou?', 'Com que frequência a equipe vai olhar esse número?',
    'O que pode dar errado e qual é o plano B?', 'Em quanto tempo o resultado deve aparecer?'],
} as const
export const TIPOS_ACAO = ['Redistribuir tarefa', 'Treinar backup', 'Padronizar / criar procedimento', 'Eliminar etapa ou aprovação', 'Automatizar', 'Escalonar prazos', 'Outro'] as const
export const STATUS_ACAO = { a_fazer: 'A fazer', andamento: 'Em andamento', feito: 'Feito' } as const
export const APOIOS = ['TI / sistemas', 'Outra área', 'Treinamento', 'Orçamento', 'Presidência'] as const

export type ItemDiagnostico = { id: string; verificado: boolean; problema: boolean; obs: string }
// Ação no formato 5W2H: o quê, por quê, onde, quem, quando, como, quanto
export type AcaoPlano = {
  o_que: string; tipo: string; responsavel: string; prazo: string; horas_mes: number; status: keyof typeof STATUS_ACAO
  por_que?: string; onde?: string; como?: string; custo?: number
}
export type Causa = { texto: string; principal: boolean }
export type PlanoProcessos = {
  problema?: { descricao: string; onde: string; quando: string; impacto: string }
  diagnostico: ItemDiagnostico[]
  ishikawa?: Record<string, Causa[]>
  porques?: string[]; causa_raiz?: string
  acoes: AcaoPlano[]; redistribuicao: string; apoio: string[]; apoio_obs: string
  indicadores?: string; riscos?: string
  meta_pct: number; reavaliacao: string; enviado_em?: string | null; atualizado_em?: string | null
}
export const ishikawaVazio = (): Record<string, Causa[]> => Object.fromEntries(CATEGORIAS_6M.map((c) => [c.id, []]))

// Pontos que a Presidência marcou ao pedir o plano (vêm na descrição da decisão como "• item")
export function pedidos(descricao: string) {
  return ROTEIRO.filter((r) => descricao.split('\n').some((l) => l.replace(/^•\s*/, '').trim() === r.titulo)).map((r) => r.id as string)
}
export function progresso(p: PlanoProcessos | null | undefined) {
  const acoes = p?.acoes ?? []
  const feitas = acoes.filter((a) => a.status === 'feito').length
  const horas = acoes.reduce((t, a) => t + (Number(a.horas_mes) || 0), 0)
  const custo = acoes.reduce((t, a) => t + (Number(a.custo) || 0), 0)
  return { total: acoes.length, feitas, horas, custo, pct: acoes.length ? feitas / acoes.length : 0 }
}
