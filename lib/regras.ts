// Regras de negócio do painel em um só lugar (documentadas em docs/dicionario-kpis.md)

export const JORNADA_HORAS = 8 // para converter banco em dias de folga
export const LIMITE_DEFASAGEM = 0.08 // acima disso o setor é considerado com falta de pessoal

export type Risco = 'AÇÃO COMPULSÓRIA' | 'CRÍTICO' | 'ALTO' | 'MÉDIO' | 'BAIXO'

export function riscoPorHoras(h: number): Risco {
  if (h > 180) return 'AÇÃO COMPULSÓRIA'
  if (h > 100) return 'CRÍTICO'
  if (h > 60) return 'ALTO'
  if (h > 30) return 'MÉDIO'
  return 'BAIXO'
}

export const FAIXAS: { risco: Risco; regra: string }[] = [
  { risco: 'AÇÃO COMPULSÓRIA', regra: '> 180 h' },
  { risco: 'CRÍTICO', regra: '100–180 h' },
  { risco: 'ALTO', regra: '60–100 h' },
  { risco: 'MÉDIO', regra: '30–60 h' },
  { risco: 'BAIXO', regra: '≤ 30 h' },
]

// Turnover = ((admissões + desligamentos) − (aumento + redução de quadro)) ÷ 2 ÷ HC
export function turnover(hc: number, adm: number, desl: number, aum: number, red: number) {
  return hc > 0 ? (adm + desl - (aum + red)) / 2 / hc : 0
}

// Ritmo para a meta de redução do mês
export function ritmoMeta(r: {
  horas: number
  horas_base: number
  meta_reducao: number
  semanas_restantes: number
  semanas_decorridas: number
}) {
  const alvo = r.horas_base * (1 - r.meta_reducao)
  const realizada = r.horas_base ? (r.horas_base - r.horas) / r.horas_base : 0
  const ritmoAtual = r.semanas_decorridas > 0 ? (r.horas_base - r.horas) / r.semanas_decorridas : 0
  const falta = r.horas - alvo
  const necessario = r.semanas_restantes > 0 ? falta / r.semanas_restantes : falta
  const projecao = r.horas - ritmoAtual * r.semanas_restantes
  return {
    alvo,
    realizada,
    ritmoAtual,
    falta,
    necessario,
    projecao,
    noRitmo: falta <= 0 || (r.semanas_restantes > 0 && projecao <= alvo),
    mesFechado: r.semanas_restantes === 0,
  }
}
