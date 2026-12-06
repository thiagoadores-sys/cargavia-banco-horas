// Rótulos e regras compartilhadas do fluxo de decisões e folgas

export type Decisao = {
  id: string; setor_id: number; tipo: string; titulo: string; descricao: string; colaborador_ids: number[]
  meta_reducao: number; prazo: string; status: string; gestor_id: string | null; criado_por: string | null
  criado_em: string; respondido_em: string | null; banco_inicial: number; resposta: string | null; motivo: string | null
  nova_data: string | null; prazo_justificativa: string | null
  justificativa: { motivos: string[]; texto: string; plano: string[]; novo_prazo: string | null; quando?: string } | null
  tentativas: number
  plano_processos?: import('@/lib/processos').PlanoProcessos | null
}
export type Medicao = { decisao_id: string; banco_inicial: number; banco_final: number; variacao: number; meta: number; resultado: string; externo_aceito: boolean; medido_em: string }
export type Evento = { id: number; decisao_id: string; quando: string; autor: string | null; tipo: string; texto: string }
export type Folga = {
  id: string; colaborador_id: number; setor_id: number; dia: string; tipo: 'dia' | 'cedo' | 'tarde'; horas: number
  status: string; confirmacao: string; motivo_nao: string | null; decisao_id: string | null
}
export type Membro = {
  colaborador_id: number; nome: string; funcao: string; setor_id: number; setor: string; horas: number; variacao: number
  escala: Escala; inicio_ciclo: string; jornada: number; origem_escala: string; folgas_horas: number
}

export const STATUS: Record<string, { rotulo: string; cor: string }> = {
  aguardando: { rotulo: 'Aguardando gestor', cor: 'text-alerta' },
  proposta: { rotulo: 'Nova data proposta', cor: 'text-alerta' },
  recusada: { rotulo: 'Recusada pelo gestor', cor: 'text-ruim' },
  execucao: { rotulo: 'Em execução', cor: 'text-laranja' },
  justificar: { rotulo: 'Precisa de justificativa', cor: 'text-ruim' },
  avaliar: { rotulo: 'Justificativa para avaliar', cor: 'text-laranja' },
  concluida: { rotulo: 'Concluída', cor: 'text-bom' },
  escalada: { rotulo: 'Escalada ao diretor', cor: 'text-ruim' },
  cancelada: { rotulo: 'Cancelada', cor: 'text-neutro' },
}

export const TIPOS: Record<string, string> = {
  folgas: 'Programar folgas', suspender_he: 'Suspender horas extras', contratar: 'Contratar', justificar: 'Pedir justificativa',
  processos: 'Rever processos e redistribuir tarefas',
}

export const RESULTADO: Record<string, { rotulo: string; cor: string; borda: string }> = {
  eficaz: { rotulo: 'Eficaz', cor: 'text-bom', borda: 'border-bom' },
  parcial: { rotulo: 'Parcial', cor: 'text-alerta', borda: 'border-alerta' },
  nao_eficaz: { rotulo: 'Não eficaz', cor: 'text-ruim', borda: 'border-ruim' },
  externo: { rotulo: 'Não eficaz · justificado', cor: 'text-suave', borda: 'border-neutro' },
}

export const MOTIVOS_RECUSA = ['Pico de demanda (ex.: Black Friday)', 'Equipe desfalcada', 'Sem cobertura no turno', 'Outro']
export const MOTIVOS_JUST = ['Folga não tirada', 'Demanda aumentou', 'Equipe desfalcada (férias/afastamentos)', 'Vagas não repostas', 'Horas extras autorizadas pela diretoria', 'Outro']
export const PLANOS = ['Reagendar as folgas não tiradas', 'Suspender horas extras aos sábados', 'Pedir reforço temporário', 'Cobrar a reposição das vagas']
export const MOTIVOS_NAO_FOLGA = ['Demanda alta', 'Sem cobertura no turno', 'A pessoa pediu para trocar', 'Outro']

// ---------- Escalas ----------
export type Escala = '5x2' | '6x1' | '12x36' | '12x72' | '24x48'
export const ESCALAS: Record<Escala, { jornada: number; ciclo: number; dias?: number[]; texto: string }> = {
  '5x2': { jornada: 8.8, ciclo: 0, dias: [1, 2, 3, 4, 5], texto: 'seg a sex · 8:48 h por dia' },
  '6x1': { jornada: 22 / 3, ciclo: 0, dias: [1, 2, 3, 4, 5, 6], texto: 'seg a sáb · 7:20 h por dia' },
  '12x36': { jornada: 12, ciclo: 2, texto: 'plantão de 12 h, folga de 36 h' },
  '12x72': { jornada: 12, ciclo: 4, texto: 'plantão de 12 h, folga de 72 h' },
  '24x48': { jornada: 24, ciclo: 3, texto: 'plantão de 24 h, folga de 48 h' },
}
const dt = (iso: string) => { const [y, m, d] = iso.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)) }
// Mesma regra da função public.trabalha() no banco
export function trabalha(escala: Escala, inicio: string, dia: string) {
  const e = ESCALAS[escala]
  if (!e.ciclo) return e.dias!.includes(dt(dia).getUTCDay())
  const diff = Math.round((dt(dia).getTime() - dt(inicio).getTime()) / 86400000)
  return ((diff % e.ciclo) + e.ciclo) % e.ciclo === 0
}

// ---------- Formatação ----------
const SEM = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb']
export const dataCurta = (iso: string) => { const d = dt(iso.slice(0, 10)); return `${String(d.getUTCDate()).padStart(2, '0')}/${String(d.getUTCMonth() + 1).padStart(2, '0')}` }
export const dataSemana = (iso: string) => `${SEM[dt(iso).getUTCDay()]}, ${dataCurta(iso)}`
export const dataHora = (iso: string) => new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' })
export const hoje = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' })
export function horasTxt(h: number) {
  const a = Math.floor(Math.abs(h)); const m = Math.round((Math.abs(h) - a) * 60)
  return (h < 0 ? '-' : '') + (m === 0 ? `${a} h` : `${a}:${String(m === 60 ? 0 : m).padStart(2, '0')} h`)
}
export const pctTxt = (v: number) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`
export const descricaoFolga = (f: Pick<Folga, 'tipo' | 'horas'>) =>
  f.tipo === 'dia' ? `dia inteiro (${horasTxt(f.horas)})` : f.tipo === 'cedo' ? `sai ${horasTxt(f.horas)} mais cedo` : `entra ${horasTxt(f.horas)} mais tarde`
