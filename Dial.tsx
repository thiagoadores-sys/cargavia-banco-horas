// Relógio da meta: anel externo = semanas do mês; anel interno = quanto da meta já foi cumprido
type Semana = { rotulo: string; reduziu: boolean; futura: boolean; atual: boolean }

const C = 200
const pt = (r: number, a: number) => [C + r * Math.sin(a), C - r * Math.cos(a)]
function arco(r: number, a0: number, a1: number) {
  const [x0, y0] = pt(r, a0), [x1, y1] = pt(r, a1)
  return `M${x0.toFixed(1)} ${y0.toFixed(1)} A${r} ${r} 0 ${a1 - a0 > Math.PI ? 1 : 0} 1 ${x1.toFixed(1)} ${y1.toFixed(1)}`
}

export function Dial({ semanas, progresso, centro, centroPct, rotulo, cor }: {
  semanas: Semana[]; progresso: number; centro: string; centroPct: string; rotulo: string; cor: string
}) {
  const n = Math.max(1, semanas.length)
  const fatia = (2 * Math.PI) / n
  const gap = 0.025
  const iAtual = Math.max(0, semanas.findIndex((s) => s.atual))
  const ang = (iAtual + 1) * fatia
  const [mx, my] = pt(118, ang)
  const p = Math.max(0, Math.min(0.999, progresso))
  return (
    <svg viewBox="0 0 400 400" className="mx-auto w-full max-w-[380px]" role="img"
      aria-label={`${rotulo}: ${centro} (${centroPct}). Semanas do mês: ${semanas.map((s) => `${s.rotulo} ${s.futura ? 'a vir' : s.reduziu ? 'reduziu' : 'aumentou'}`).join(', ')}`}>
      {semanas.map((s, i) => (
        <g key={s.rotulo}>
          <path d={arco(170, i * fatia + gap, (i + 1) * fatia - gap)} fill="none" strokeWidth={14}
            stroke={s.futura ? '#232327' : s.reduziu ? 'var(--cor-laranja)' : 'var(--cor-ruim)'} />
          {(() => { const [x, y] = pt(193, i * fatia + fatia / 2); return <text x={x} y={y + 4} textAnchor="middle" fontSize="12" fontWeight={s.atual ? 800 : 500} fill={s.atual ? '#fff' : '#8A8A93'}>{s.rotulo}</text> })()}
        </g>
      ))}
      <circle cx={C} cy={C} r={140} fill="none" stroke="#1C1C1F" strokeWidth={16} />
      {p > 0 && <path d={arco(140, 0, p * 2 * Math.PI)} fill="none" stroke={cor} strokeWidth={16} strokeLinecap="round" />}
      <line x1={C} y1={C} x2={mx} y2={my} stroke="#fff" strokeWidth={3} strokeLinecap="round" opacity={0.85} />
      <circle cx={C} cy={C} r={7} fill="#fff" />
      <circle cx={C} cy={C} r={92} fill="#141416" />
      <text x={C} y={C - 2} textAnchor="middle" fontSize="40" fontWeight="800" fill={cor} style={{ fontVariantNumeric: 'tabular-nums' }}>{centro}</text>
      <text x={C} y={C + 30} textAnchor="middle" fontSize="20" fontWeight="700" fill="#E4E4E7">{centroPct}</text>
      <text x={C} y={C + 54} textAnchor="middle" fontSize="12" fill="#A1A1AA">{rotulo}</text>
    </svg>
  )
}
