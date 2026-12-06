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
// Espinha de peixe (Ishikawa · 6M): opções de causa para selecionar, cada uma com a pergunta que confirma
export const CATEGORIAS_6M = [
  { id: 'metodo', titulo: 'Método', guia: 'Como o trabalho é feito', perguntas: [
    { causa: 'Falta de procedimento padrão', q: 'Cada pessoa faz de um jeito? Não há passo a passo escrito?' },
    { causa: 'Retrabalho por erros ou devoluções', q: 'A tarefa volta para correção com frequência?' },
    { causa: 'Excesso de aprovações e conferências', q: 'Há etapas de aprovação ou conferência que não agregam?' },
    { causa: 'Dependência de outra área para iniciar', q: 'A etapa só começa depois que outra área termina?' },
    { causa: 'Etapas manuais e repetitivas', q: 'Há copiar e colar, digitação ou conferência à mão?' },
    { causa: 'Fluxo com idas e vindas', q: 'O processo passa várias vezes pelas mesmas pessoas?' },
    { causa: 'Prioridades mudam no meio do dia', q: 'O planejamento do dia é refeito por urgências?' },
    { causa: 'Tarefas fora da função', q: 'A equipe faz atividades que seriam de outra área?' },
  ] },
  { id: 'mao_obra', titulo: 'Mão de obra', guia: 'Quem faz o trabalho', perguntas: [
    { causa: 'Conhecimento concentrado, sem backup', q: 'Só uma ou duas pessoas sabem fazer as tarefas críticas?' },
    { causa: 'Equipe sem treinamento suficiente', q: 'Há alguém novo ou sem treinamento na função?' },
    { causa: 'Ausências sem cobertura', q: 'Faltas, férias ou afastamentos sobrecarregam quem fica?' },
    { causa: 'Distribuição desigual de tarefas', q: 'Poucas pessoas concentram a maior parte do volume?' },
    { causa: 'Rotatividade alta', q: 'Gente nova entra e sai com frequência?' },
    { causa: 'Funções e responsabilidades pouco claras', q: 'Há dúvida sobre quem é responsável por cada etapa?' },
    { causa: 'Hábito de ficar além do horário', q: 'Ficar depois do horário virou rotina, mesmo sem urgência?' },
    { causa: 'Liderança sem tempo para acompanhar', q: 'O gestor está tão ocupado que não consegue planejar a equipe?' },
  ] },
  { id: 'maquina', titulo: 'Máquina / sistemas', guia: 'Ferramentas usadas', perguntas: [
    { causa: 'Sistema lento ou instável', q: 'O sistema fica lento ou cai nos horários de pico?' },
    { causa: 'Falta de integração entre sistemas', q: 'A mesma informação é digitada em mais de um sistema?' },
    { causa: 'Controles paralelos em planilhas', q: 'Há planilhas paralelas ao sistema para controlar o trabalho?' },
    { causa: 'Falta de acessos ou equipamentos', q: 'Faltam acessos, computadores, licenças ou impressoras?' },
    { causa: 'Relatórios montados manualmente', q: 'Algum relatório é montado à mão todo mês?' },
    { causa: 'Sistema não atende o processo', q: 'É preciso contornar o sistema para concluir a tarefa?' },
    { causa: 'Falhas sem suporte rápido', q: 'Quando dá problema, o suporte demora a resolver?' },
    { causa: 'Pouco uso de automação', q: 'Há tarefas que o sistema poderia fazer sozinho?' },
  ] },
  { id: 'material', titulo: 'Material / informação', guia: 'O que chega para o trabalho', perguntas: [
    { causa: 'Informação chega atrasada', q: 'As informações chegam depois do prazo combinado?' },
    { causa: 'Informação incompleta ou com erro', q: 'Os dados chegam faltando campos ou com erros?' },
    { causa: 'Documentos dependem de cobrança', q: 'É preciso cobrar documentos de outras áreas ou fornecedores?' },
    { causa: 'Informação espalhada em várias fontes', q: 'A mesma informação vem de e-mail, WhatsApp, planilha e sistema?' },
    { causa: 'Pedidos chegam todos de uma vez', q: 'As demandas chegam acumuladas no fim do prazo?' },
    { causa: 'Formatos diferentes a cada envio', q: 'Cada área ou cliente manda num formato diferente?' },
    { causa: 'Falta de dados mestres atualizados', q: 'Cadastros (clientes, fornecedores, itens) estão desatualizados?' },
    { causa: 'Volume acima do que foi dimensionado', q: 'O volume cresceu e o quadro foi pensado para menos?' },
  ] },
  { id: 'medicao', titulo: 'Medição', guia: 'Como o trabalho é controlado', perguntas: [
    { causa: 'Prazos concentrados no mesmo dia', q: 'Os prazos obrigam a fazer tudo no mesmo dia?' },
    { causa: 'Controles que ninguém usa', q: 'Há controles ou relatórios exigidos que ninguém olha?' },
    { causa: 'Ninguém mede o tempo das tarefas', q: 'A equipe sabe quanto tempo cada tarefa leva?' },
    { causa: 'Hora extra sem aprovação prévia', q: 'A hora extra é feita sem aprovação ou análise antes?' },
    { causa: 'Metas que estimulam fazer mais horas', q: 'Alguma meta ou bônus incentiva ficar mais tempo?' },
    { causa: 'Sem indicador de produtividade', q: 'Não há número que mostre se a equipe está produzindo bem?' },
    { causa: 'Banco de horas não acompanhado', q: 'O saldo do banco não é olhado com a equipe?' },
    { causa: 'Conferência em duplicidade', q: 'Duas pessoas conferem a mesma coisa?' },
  ] },
  { id: 'meio', titulo: 'Meio ambiente', guia: 'O contexto em volta', perguntas: [
    { causa: 'Picos de demanda (fechamento, sazonalidade)', q: 'O volume tem picos no fechamento ou em épocas do ano?' },
    { causa: 'Urgências de outras áreas', q: 'Outras áreas pedem urgências fora do fluxo?' },
    { causa: 'Interrupções frequentes', q: 'Telefone, chat e pedidos de balcão interrompem o trabalho?' },
    { causa: 'Reuniões em excesso', q: 'Reuniões tomam o horário mais produtivo?' },
    { causa: 'Prazos externos curtos (clientes, órgãos)', q: 'Clientes, bancos ou órgãos impõem prazos apertados?' },
    { causa: 'Mudanças frequentes de regra', q: 'Regras, legislação ou políticas mudam com frequência?' },
    { causa: 'Ambiente com muito ruído ou layout ruim', q: 'O espaço físico atrapalha a concentração?' },
    { causa: 'Horário da operação diferente do administrativo', q: 'A operação roda em horários que o administrativo precisa acompanhar?' },
  ] },
] as const
export const IMPACTOS = { alto: 'Alto', medio: 'Médio', baixo: 'Baixo' } as const

// Perguntas que guiam cada etapa do plano
export const GUIAS = {
  problema: ['Qual atividade mais faz a equipe ficar além do horário?', 'Em que dias da semana ou do mês as horas extras se concentram?',
    'Quantas pessoas e quantas horas isso envolve?', 'O que acontece se a tarefa não for feita no dia (prazo, multa, cliente)?'],
  checklist: ['Converse com quem faz o trabalho, não só com quem coordena.', 'Peça exemplos concretos da última semana ou do último fechamento.',
    'Se a resposta for "depende", anote de quê.'],
  ishikawa: ['Leia com a equipe a pergunta de cada opção. Se a resposta for "sim, acontece aqui", marque a causa.',
    'Para cada causa marcada, diga o impacto nas horas extras: alto, médio ou baixo.',
    'Não achou na lista? Use "outra causa" com as palavras da equipe.', 'Por fim, marque com ★ as 1 ou 2 causas que mais geram horas.'],
  porques: ['Comece pela causa principal (★).', 'A cada resposta, pergunte de novo: "por que isso acontece?".',
    'Pare quando a resposta for algo que a equipe ou a empresa consegue mudar.', 'Teste: se resolvermos isso, o problema volta?'],
  acoes: ['Qual ação concreta elimina a causa raiz, e não só o sintoma?', 'Quem tem autonomia para executar?',
    'Até quando é realista concluir?', 'Precisa de investimento ou de outra área?', 'Quantas horas por mês essa ação deve evitar?'],
  redistribuicao: ['Escolha de quem sai a tarefa (comece pelos maiores bancos) e para quem vai (os menores bancos aparecem primeiro).', 'Quem tem menos banco e pode assumir parte das tarefas?', 'Que tarefas podem mudar de mãos sem perder qualidade?',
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
export type Redistribuicao = { de: number | null; de_nome: string; de_horas: number; para: number | null; para_nome: string; para_horas: number; tarefa: string; inicio: string; treino: boolean }
export type Causa = { texto: string; principal: boolean; impacto?: keyof typeof IMPACTOS; outra?: boolean }
export type PlanoProcessos = {
  problema?: { descricao: string; onde: string; quando: string; impacto: string }
  diagnostico: ItemDiagnostico[]
  ishikawa?: Record<string, Causa[]>
  porques?: string[]; causa_raiz?: string
  acoes: AcaoPlano[]; redistribuicao: string; redistribuicoes?: Redistribuicao[]; apoio: string[]; apoio_obs: string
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
