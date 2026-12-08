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
    { causa: 'Falta de procedimento padrão', q: 'Cada pessoa faz de um jeito? Não há passo a passo escrito?', acao: 'Criar procedimento passo a passo e treinar a equipe', tipo: 'Padronizar / criar procedimento' },
    { causa: 'Retrabalho por erros ou devoluções', q: 'A tarefa volta para correção com frequência?', acao: 'Criar checklist de conferência na origem e medir as devoluções', tipo: 'Padronizar / criar procedimento' },
    { causa: 'Excesso de aprovações e conferências', q: 'Há etapas de aprovação ou conferência que não agregam?', acao: 'Revisar alçadas e eliminar aprovações que não agregam', tipo: 'Eliminar etapa ou aprovação' },
    { causa: 'Dependência de outra área para iniciar', q: 'A etapa só começa depois que outra área termina?', acao: 'Combinar prazo de entrega (SLA) com a outra área e antecipar etapas', tipo: 'Escalonar prazos' },
    { causa: 'Etapas manuais e repetitivas', q: 'Há copiar e colar, digitação ou conferência à mão?', acao: 'Automatizar a etapa no sistema ou com planilha modelo', tipo: 'Automatizar' },
    { causa: 'Fluxo com idas e vindas', q: 'O processo passa várias vezes pelas mesmas pessoas?', acao: 'Redesenhar o fluxo para cada etapa passar uma vez por pessoa', tipo: 'Padronizar / criar procedimento' },
    { causa: 'Prioridades mudam no meio do dia', q: 'O planejamento do dia é refeito por urgências?', acao: 'Definir janela de urgências e planejamento diário da equipe', tipo: 'Padronizar / criar procedimento' },
    { causa: 'Tarefas fora da função', q: 'A equipe faz atividades que seriam de outra área?', acao: 'Devolver as atividades à área responsável', tipo: 'Outro' },
  ] },
  { id: 'mao_obra', titulo: 'Mão de obra', guia: 'Quem faz o trabalho', perguntas: [
    { causa: 'Conhecimento concentrado, sem backup', q: 'Só uma ou duas pessoas sabem fazer as tarefas críticas?', acao: 'Treinar um backup para cada tarefa crítica', tipo: 'Treinar backup' },
    { causa: 'Equipe sem treinamento suficiente', q: 'Há alguém novo ou sem treinamento na função?', acao: 'Plano de treinamento com acompanhamento de 2 semanas', tipo: 'Treinar backup' },
    { causa: 'Ausências sem cobertura', q: 'Faltas, férias ou afastamentos sobrecarregam quem fica?', acao: 'Montar escala de cobertura para férias e faltas', tipo: 'Redistribuir tarefa' },
    { causa: 'Distribuição desigual de tarefas', q: 'Poucas pessoas concentram a maior parte do volume?', acao: 'Redistribuir tarefas para quem tem menos banco', tipo: 'Redistribuir tarefa' },
    { causa: 'Rotatividade alta', q: 'Gente nova entra e sai com frequência?', acao: 'Investigar motivos de saída e reforçar a integração de novos', tipo: 'Outro' },
    { causa: 'Funções e responsabilidades pouco claras', q: 'Há dúvida sobre quem é responsável por cada etapa?', acao: 'Definir matriz de responsabilidades por etapa', tipo: 'Padronizar / criar procedimento' },
    { causa: 'Hábito de ficar além do horário', q: 'Ficar depois do horário virou rotina, mesmo sem urgência?', acao: 'Exigir aprovação prévia da hora extra e encerrar o expediente no horário', tipo: 'Outro' },
    { causa: 'Liderança sem tempo para acompanhar', q: 'O gestor está tão ocupado que não consegue planejar a equipe?', acao: 'Reservar agenda semanal de planejamento da equipe', tipo: 'Outro' },
  ] },
  { id: 'maquina', titulo: 'Máquina / sistemas', guia: 'Ferramentas usadas', perguntas: [
    { causa: 'Sistema lento ou instável', q: 'O sistema fica lento ou cai nos horários de pico?', acao: 'Abrir chamado com TI e medir os horários de lentidão', tipo: 'Outro' },
    { causa: 'Falta de integração entre sistemas', q: 'A mesma informação é digitada em mais de um sistema?', acao: 'Integrar os sistemas ou criar importação automática', tipo: 'Automatizar' },
    { causa: 'Controles paralelos em planilhas', q: 'Há planilhas paralelas ao sistema para controlar o trabalho?', acao: 'Eliminar planilhas paralelas e usar o relatório do sistema', tipo: 'Eliminar etapa ou aprovação' },
    { causa: 'Falta de acessos ou equipamentos', q: 'Faltam acessos, computadores, licenças ou impressoras?', acao: 'Levantar e liberar acessos e equipamentos que faltam', tipo: 'Outro' },
    { causa: 'Relatórios montados manualmente', q: 'Algum relatório é montado à mão todo mês?', acao: 'Automatizar o relatório no sistema ou no painel', tipo: 'Automatizar' },
    { causa: 'Sistema não atende o processo', q: 'É preciso contornar o sistema para concluir a tarefa?', acao: 'Levantar ajustes do sistema com TI e fornecedor', tipo: 'Automatizar' },
    { causa: 'Falhas sem suporte rápido', q: 'Quando dá problema, o suporte demora a resolver?', acao: 'Combinar prazo de atendimento com o suporte', tipo: 'Outro' },
    { causa: 'Pouco uso de automação', q: 'Há tarefas que o sistema poderia fazer sozinho?', acao: 'Mapear tarefas que o sistema pode fazer sozinho e ativar', tipo: 'Automatizar' },
  ] },
  { id: 'material', titulo: 'Material / informação', guia: 'O que chega para o trabalho', perguntas: [
    { causa: 'Informação chega atrasada', q: 'As informações chegam depois do prazo combinado?', acao: 'Combinar data de corte para o envio das informações', tipo: 'Escalonar prazos' },
    { causa: 'Informação incompleta ou com erro', q: 'Os dados chegam faltando campos ou com erros?', acao: 'Criar formulário padrão com campos obrigatórios', tipo: 'Padronizar / criar procedimento' },
    { causa: 'Documentos dependem de cobrança', q: 'É preciso cobrar documentos de outras áreas ou fornecedores?', acao: 'Criar calendário de envio com lembrete automático', tipo: 'Automatizar' },
    { causa: 'Informação espalhada em várias fontes', q: 'A mesma informação vem de e-mail, WhatsApp, planilha e sistema?', acao: 'Centralizar os pedidos em um único canal', tipo: 'Padronizar / criar procedimento' },
    { causa: 'Pedidos chegam todos de uma vez', q: 'As demandas chegam acumuladas no fim do prazo?', acao: 'Escalonar a entrega das demandas ao longo do mês', tipo: 'Escalonar prazos' },
    { causa: 'Formatos diferentes a cada envio', q: 'Cada área ou cliente manda num formato diferente?', acao: 'Definir modelo único de envio', tipo: 'Padronizar / criar procedimento' },
    { causa: 'Falta de dados mestres atualizados', q: 'Cadastros (clientes, fornecedores, itens) estão desatualizados?', acao: 'Fazer saneamento dos cadastros e definir dono de cada cadastro', tipo: 'Padronizar / criar procedimento' },
    { causa: 'Volume acima do que foi dimensionado', q: 'O volume cresceu e o quadro foi pensado para menos?', acao: 'Rever o dimensionamento do quadro com dados de volume', tipo: 'Outro' },
  ] },
  { id: 'medicao', titulo: 'Medição', guia: 'Como o trabalho é controlado', perguntas: [
    { causa: 'Prazos concentrados no mesmo dia', q: 'Os prazos obrigam a fazer tudo no mesmo dia?', acao: 'Escalonar os prazos internos ao longo do mês', tipo: 'Escalonar prazos' },
    { causa: 'Controles que ninguém usa', q: 'Há controles ou relatórios exigidos que ninguém olha?', acao: 'Eliminar controles e relatórios sem uso', tipo: 'Eliminar etapa ou aprovação' },
    { causa: 'Ninguém mede o tempo das tarefas', q: 'A equipe sabe quanto tempo cada tarefa leva?', acao: 'Medir o tempo das principais tarefas por 2 semanas', tipo: 'Outro' },
    { causa: 'Hora extra sem aprovação prévia', q: 'A hora extra é feita sem aprovação ou análise antes?', acao: 'Exigir aprovação prévia da hora extra pelo gestor', tipo: 'Padronizar / criar procedimento' },
    { causa: 'Metas que estimulam fazer mais horas', q: 'Alguma meta ou bônus incentiva ficar mais tempo?', acao: 'Revisar metas e incentivos que estimulam hora extra', tipo: 'Outro' },
    { causa: 'Sem indicador de produtividade', q: 'Não há número que mostre se a equipe está produzindo bem?', acao: 'Criar indicador de produtividade da equipe', tipo: 'Outro' },
    { causa: 'Banco de horas não acompanhado', q: 'O saldo do banco não é olhado com a equipe?', acao: 'Acompanhar o banco com a equipe toda semana', tipo: 'Outro' },
    { causa: 'Conferência em duplicidade', q: 'Duas pessoas conferem a mesma coisa?', acao: 'Manter uma única conferência por etapa', tipo: 'Eliminar etapa ou aprovação' },
  ] },
  { id: 'meio', titulo: 'Meio ambiente', guia: 'O contexto em volta', perguntas: [
    { causa: 'Picos de demanda (fechamento, sazonalidade)', q: 'O volume tem picos no fechamento ou em épocas do ano?', acao: 'Antecipar o que der antes do pico e planejar folgas depois', tipo: 'Escalonar prazos' },
    { causa: 'Urgências de outras áreas', q: 'Outras áreas pedem urgências fora do fluxo?', acao: 'Definir regra e canal para urgências de outras áreas', tipo: 'Padronizar / criar procedimento' },
    { causa: 'Interrupções frequentes', q: 'Telefone, chat e pedidos de balcão interrompem o trabalho?', acao: 'Criar horários de foco sem interrupção', tipo: 'Padronizar / criar procedimento' },
    { causa: 'Reuniões em excesso', q: 'Reuniões tomam o horário mais produtivo?', acao: 'Reduzir reuniões e definir pauta e duração', tipo: 'Eliminar etapa ou aprovação' },
    { causa: 'Prazos externos curtos (clientes, órgãos)', q: 'Clientes, bancos ou órgãos impõem prazos apertados?', acao: 'Negociar prazos ou antecipar a preparação', tipo: 'Escalonar prazos' },
    { causa: 'Mudanças frequentes de regra', q: 'Regras, legislação ou políticas mudam com frequência?', acao: 'Centralizar as mudanças e treinar a equipe a cada mudança', tipo: 'Treinar backup' },
    { causa: 'Ambiente com muito ruído ou layout ruim', q: 'O espaço físico atrapalha a concentração?', acao: 'Ajustar o layout ou criar espaço de concentração', tipo: 'Outro' },
    { causa: 'Horário da operação diferente do administrativo', q: 'A operação roda em horários que o administrativo precisa acompanhar?', acao: 'Escalonar o horário da equipe para cobrir a operação', tipo: 'Escalonar prazos' },
  ] },
] as const
export const IMPACTOS = { alto: 'Alto', medio: 'Médio', baixo: 'Baixo' } as const

// Ações que costumam resolver as causas de cada categoria (somadas à ação específica de cada causa)
export const ACOES_CATEGORIA: Record<string, { acao: string; tipo: string }[]> = {
  metodo: [
    { acao: 'Mapear o fluxo atual com a equipe e cortar etapas que não agregam', tipo: 'Eliminar etapa ou aprovação' },
    { acao: 'Escrever o passo a passo da tarefa e validar com quem executa', tipo: 'Padronizar / criar procedimento' },
    { acao: 'Planejar a semana da equipe com prioridades e prazos internos', tipo: 'Escalonar prazos' },
  ],
  mao_obra: [
    { acao: 'Treinar um backup e fazer rodízio nas tarefas críticas', tipo: 'Treinar backup' },
    { acao: 'Montar matriz de quem faz o quê e de quem cobre cada ausência', tipo: 'Padronizar / criar procedimento' },
  ],
  maquina: [
    { acao: 'Listar as tarefas manuais e pedir automação à TI', tipo: 'Automatizar' },
    { acao: 'Substituir planilhas paralelas por relatório do sistema', tipo: 'Eliminar etapa ou aprovação' },
    { acao: 'Registrar e acompanhar com a TI as falhas e lentidões', tipo: 'Outro' },
  ],
  material: [
    { acao: 'Combinar com as áreas fornecedoras data de corte e formato de envio', tipo: 'Escalonar prazos' },
    { acao: 'Criar modelo único com campos obrigatórios para os pedidos', tipo: 'Padronizar / criar procedimento' },
    { acao: 'Centralizar os pedidos em um único canal', tipo: 'Padronizar / criar procedimento' },
  ],
  medicao: [
    { acao: 'Exigir aprovação prévia da hora extra pelo gestor', tipo: 'Padronizar / criar procedimento' },
    { acao: 'Acompanhar o banco de horas com a equipe toda semana', tipo: 'Outro' },
    { acao: 'Eliminar controles e conferências que ninguém usa', tipo: 'Eliminar etapa ou aprovação' },
  ],
  meio: [
    { acao: 'Antecipar o que der antes dos picos e programar folgas depois', tipo: 'Escalonar prazos' },
    { acao: 'Combinar regra e canal para urgências de outras áreas', tipo: 'Padronizar / criar procedimento' },
    { acao: 'Criar horários de foco sem reuniões nem interrupções', tipo: 'Padronizar / criar procedimento' },
  ],
}
// Causas de concentração ou distribuição de tarefas: só nelas a redistribuição de demandas é oferecida,
// e a lista de quem assume inclui colegas de outros cargos (com treinamento)
export const CONCENTRACAO = ['Conhecimento concentrado, sem backup', 'Distribuição desigual de tarefas', 'Tarefas fora da função', 'Ausências sem cobertura']
export const permiteRedistribuir = (porQue: string | undefined) => CONCENTRACAO.some((c) => (porQue ?? '').endsWith(c))
export function opcoesAcao(catId: string, causa: string) {
  const cat = CATEGORIAS_6M.find((c) => c.id === catId)
  const esp = (cat?.perguntas as readonly { causa: string; acao: string; tipo: string }[] | undefined)?.find((g) => g.causa === causa)
  const conc = CONCENTRACAO.includes(causa)
  const l = [...(esp ? [{ acao: esp.acao, tipo: esp.tipo }] : []), ...(ACOES_CATEGORIA[catId] ?? [])].filter((x) => conc || x.tipo !== 'Redistribuir tarefa')
  if (conc && !l.some((x) => x.tipo === 'Redistribuir tarefa')) l.unshift({ acao: 'Passar parte das demandas para outras pessoas', tipo: 'Redistribuir tarefa' })
  return l.filter((x, i) => l.findIndex((y) => y.acao === x.acao) === i)
}

// Score do problema (0 a 100): média das notas GUT das causas ÷ 125. Abaixo de 25 = controlado.
export function scoreProblema(ish: Record<string, Causa[]> | undefined) {
  const notas = Object.values(ish ?? {}).flat().map(notaGut)
  return notas.length ? Math.round((notas.reduce((t, n) => t + n, 0) / notas.length / 125) * 100) : 0
}
export const faixaScore = (s: number) => (s >= 50 ? { rotulo: 'Crítico', cor: 'text-ruim' } : s >= 25 ? { rotulo: 'Em atenção', cor: 'text-alerta' } : { rotulo: 'Controlado', cor: 'text-bom' })
export type Avaliacao = { data: string; score: number; banco: number | null; comentario: string; resolvido?: boolean; por?: string }
export type Quem = { id: string; nome: string } | null

// Perguntas que guiam cada etapa do plano
export const GUIAS = {
  problema: ['Qual atividade mais faz a equipe ficar além do horário?', 'Em que dias da semana ou do mês as horas extras se concentram?',
    'Quantas pessoas e quantas horas isso envolve?', 'O que acontece se a tarefa não for feita no dia (prazo, multa, cliente)?'],
  checklist: ['Converse com quem faz o trabalho, não só com quem coordena.', 'Peça exemplos concretos da última semana ou do último fechamento.',
    'Se a resposta for "depende", anote de quê.'],
  ishikawa: ['Leia com a equipe a pergunta de cada opção. Se a resposta for "sim, acontece aqui", marque a causa.',
    'Dê a nota GUT de cada causa marcada: gravidade (quanto gera de horas), urgência e tendência, de 1 a 5.',
    'Não achou na lista? Use "outra causa" com as palavras da equipe.', 'Por fim, marque com ★ as 1 ou 2 causas que mais geram horas.'],
  porques: ['Começa pela causa de maior nota no diagnóstico (ou pela que você marcou com ★).', 'A cada resposta, pergunte de novo: "por que isso acontece?".',
    'Pare quando a resposta for algo que a equipe ou a empresa consegue mudar.', 'Teste: se resolvermos isso, o problema volta?'],
  acoes: ['As causas aparecem da maior para a menor nota. Marque as ações que fazem sentido para o seu setor.', 'Depois complete quem faz, até quando e como.', 'Qual ação concreta elimina a causa raiz, e não só o sintoma?', 'Quem tem autonomia para executar?',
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
  por_que?: string; onde?: string; como?: string; custo?: number; atualizado_por?: string
  // Redistribuição: de quem sai e, para cada demanda, quem assume
  de?: Pessoa | null
  para?: Pessoa | null
  demandas?: { texto: string; para: Pessoa | null }[]
}
export type Redistribuicao = { de: number | null; de_nome: string; de_horas: number; para: number | null; para_nome: string; para_horas: number; tarefa: string; inicio: string; treino: boolean }
// Matriz GUT: gravidade (impacto nas horas), urgência e tendência, de 1 a 5 cada → nota de 1 a 125
export type Pessoa = { id: number; nome: string; funcao: string; horas: number }
export type Causa = { texto: string; principal: boolean; impacto?: keyof typeof IMPACTOS; outra?: boolean; g?: number; u?: number; t?: number }
export const GUT = {
  g: { rotulo: 'Gravidade', ajuda: 'Quanto essa causa gera de horas extras? 1 = quase nada · 5 = a maior parte' },
  u: { rotulo: 'Urgência', ajuda: 'Quanto tempo dá para esperar? 1 = pode esperar · 5 = precisa agir já' },
  t: { rotulo: 'Tendência', ajuda: 'Se nada for feito? 1 = melhora sozinha · 5 = piora rápido' },
} as const
const IMP_G = { alto: 5, medio: 3, baixo: 1 } as const
export const notaGut = (c: Causa) => (c.g ?? IMP_G[c.impacto ?? 'medio']) * (c.u ?? 3) * (c.t ?? 3)
export const faixaGut = (n: number) => (n >= 64 ? { rotulo: 'Crítica', cor: 'text-ruim' } : n >= 27 ? { rotulo: 'Alta', cor: 'text-laranja' } : n >= 8 ? { rotulo: 'Média', cor: 'text-alerta' } : { rotulo: 'Baixa', cor: 'text-bom' })

// Diagnóstico automático da espinha de peixe
export function diagnosticar(ish: Record<string, Causa[]> | undefined) {
  const ranking = CATEGORIAS_6M.flatMap((c) => (ish?.[c.id] ?? []).map((x) => {
    const op = (c.perguntas as readonly { causa: string; acao: string; tipo: string }[]).find((g) => g.causa === x.texto)
    return { ...x, cat: c.titulo, catId: c.id, nota: notaGut(x), acao: op?.acao ?? null, tipo: op?.tipo ?? null }
  })).sort((a, b) => b.nota - a.nota)
  const total = ranking.reduce((t, r) => t + r.nota, 0)
  const porCategoria = CATEGORIAS_6M.map((c) => {
    const l = ranking.filter((r) => r.catId === c.id)
    return { id: c.id, titulo: c.titulo, causas: l.length, soma: l.reduce((t, r) => t + r.nota, 0), pct: total ? l.reduce((t, r) => t + r.nota, 0) / total : 0 }
  }).sort((a, b) => b.soma - a.soma)
  let acum = 0
  const pareto = ranking.filter((r) => { const dentro = acum < total * 0.8; acum += r.nota; return dentro })
  const foco = porCategoria[0]
  const texto = ranking.length === 0 ? '' : [
    `${ranking.length} causas avaliadas. O problema se concentra em ${foco.titulo} (${Math.round(foco.pct * 100)}% da pontuação).`,
    `${pareto.length} causa(s) respondem por 80% da pontuação: ${pareto.map((r) => r.texto).join('; ')}.`,
    `Prioridade 1: ${ranking[0].texto} (nota ${ranking[0].nota}, ${faixaGut(ranking[0].nota).rotulo.toLowerCase()}).`,
  ].join(' ')
  return { ranking, porCategoria, pareto, total, texto, sugeridas: ranking.slice(0, Math.min(2, ranking.length)).filter((r) => r.nota >= 27) }
}
export type PlanoProcessos = {
  problema?: { descricao: string; onde: string; quando: string; impacto: string }
  diagnostico: ItemDiagnostico[]
  ishikawa?: Record<string, Causa[]>
  porques?: string[]; causa_raiz?: string
  acoes: AcaoPlano[]; redistribuicao: string; redistribuicoes?: Redistribuicao[]; apoio: string[]; apoio_obs: string
  indicadores?: string; riscos?: string
  meta_pct: number; reavaliacao: string; enviado_em?: string | null; atualizado_em?: string | null
  avaliacoes?: Avaliacao[]; proxima_avaliacao?: string | null; resolvido_em?: string | null; score?: number
  // Quem respondeu (pode haver mais de um gestor no setor); gravado pelo banco
  preenchido_por?: Quem; enviado_por?: Quem; atualizado_por?: Quem
}
export const ishikawaVazio = (): Record<string, Causa[]> => Object.fromEntries(CATEGORIAS_6M.map((c) => [c.id, []]))

// Pontos que a Presidência marcou ao pedir o plano (vêm na descrição da decisão como "• item")
export function pedidos(descricao: string) {
  return ROTEIRO.filter((r) => descricao.split('\n').some((l) => l.replace(/^•\s*/, '').trim() === r.titulo)).map((r) => r.id as string)
}
// Ação preenchida: o quê, quem e quando (e, na redistribuição, de quem sai e quem assume cada demanda).
// Marcada mas sem esses dados = pendente de detalhamento.
export function acaoCompleta(a: AcaoPlano) {
  if (!a.o_que.trim() || !a.responsavel.trim() || !a.prazo) return false
  if (a.tipo !== 'Redistribuir tarefa') return true
  const dem = a.demandas ?? []
  return permiteRedistribuir(a.por_que) && !!a.de && (dem.length > 0 ? dem.every((d) => d.texto.trim() && d.para) : !!a.para)
}
export const faltaNaAcao = (a: AcaoPlano) => [!a.responsavel.trim() && 'quem', !a.prazo && 'quando',
  a.tipo === 'Redistribuir tarefa' && !acaoCompletaRed(a) && 'demandas e quem assume'].filter(Boolean) as string[]
const acaoCompletaRed = (a: AcaoPlano) => { const dem = a.demandas ?? []; return !!a.de && (dem.length > 0 ? dem.every((d) => d.texto.trim() && d.para) : !!a.para) }
export function progresso(p: PlanoProcessos | null | undefined) {
  const acoes = (p?.acoes ?? []).filter((a) => a.o_que.trim())
  const feitas = acoes.filter((a) => a.status === 'feito').length
  const pendentes = acoes.filter((a) => !acaoCompleta(a)).length
  const horas = acoes.reduce((t, a) => t + (Number(a.horas_mes) || 0), 0)
  const custo = acoes.reduce((t, a) => t + (Number(a.custo) || 0), 0)
  return { total: acoes.length, feitas, pendentes, horas, custo, pct: acoes.length ? feitas / acoes.length : 0 }
}
