const moeda = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 })
const moedaCurta = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', notation: 'compact', maximumFractionDigits: 1 })
const inteiro = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 0 })
const decimal1 = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1, minimumFractionDigits: 1 })

export const fmtMoeda = (v: number) => moeda.format(v)
export const fmtMoedaCurta = (v: number) => moedaCurta.format(v)
export const fmtInt = (v: number) => inteiro.format(v)
export const fmtDec = (v: number) => decimal1.format(v)
export const fmtPct = (v: number, casas = 1) =>
  `${(v * 100).toLocaleString('pt-BR', { minimumFractionDigits: casas, maximumFractionDigits: casas })}%`

// Horas decimais -> "1.234:05"
export function fmtHoras(h: number) {
  const sinal = h < 0 ? '-' : ''
  const abs = Math.abs(h)
  let hh = Math.floor(abs)
  let mm = Math.round((abs - hh) * 60)
  if (mm === 60) {
    hh += 1
    mm = 0
  }
  return `${sinal}${inteiro.format(hh)}:${String(mm).padStart(2, '0')}`
}

export const fmtHorasSinal = (h: number) => (h > 0 ? '+' : '') + fmtHoras(h)

export function variacao(atual: number, anterior: number) {
  return anterior ? (atual - anterior) / anterior : 0
}

const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez']
export function fmtCompetencia(iso: string) {
  const [ano, mes] = iso.split('-').map(Number)
  return `${MESES[mes - 1]}/${String(ano).slice(2)}`
}
