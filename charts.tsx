// Gráficos em SVG/HTML puros: leves, acessíveis (tabela oculta + <title> como dica ao passar o mouse)

type Ponto = { rotulo: string; valor: number; grupo?: string }

export function LineChart({
  titulo, dados, referencia, rotuloReferencia, formatar, formatarEixo, destacarUltimo = true, altura = 240,
}: {
  titulo: string
  dados: Ponto[]
  referencia?: number[] // linha tracejada (ex.: meta), mesmo tamanho de dados
  rotuloReferencia?: string
  formatar: (v: number) => string
  formatarEixo: (v: number) => string
  destacarUltimo?: boolean
  altura?: number
}) {
  if (!dados.length) return <p className="text-sm text-suave">Sem dados.</p>
  const L = 760, A = altura, M = { t: 16, r: 16, b: 34, l: 64 }
  const valores = [...dados.map((d) => d.valor), ...(referencia ?? [])]
  const max = Math.max(...valores) * 1.1 || 1
  const w = L - M.l - M.r, h = A - M.t - M.b
  const x = (i: number) => M.l + (dados.length === 1 ? w / 2 : (i / (dados.length - 1)) * w)
  const y = (v: number) => M.t + h - (v / max) * h
  const path = (vs: number[]) => vs.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ')
  const linha = path(dados.map((d) => d.valor))
  const area = `${linha} L${x(dados.length - 1)},${M.t + h} L${x(0)},${M.t + h} Z`
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => f * max)
  // divisórias entre grupos (meses)
  const quebras = dados.map((d, i) => (i > 0 && d.grupo !== dados[i - 1].grupo ? i : -1)).filter((i) => i > 0)
  const passo = Math.ceil(dados.length / 13)

  return (
    <figure>
      <svg viewBox={`0 0 ${L} ${A}`} className="h-auto w-full" role="img" aria-label={titulo}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={M.l} x2={L - M.r} y1={y(t)} y2={y(t)} stroke="var(--cor-borda)" strokeWidth="1" />
            <text x={M.l - 8} y={y(t) + 4} textAnchor="end" fontSize="11" fill="var(--cor-texto-suave)">{formatarEixo(t)}</text>
          </g>
        ))}
        {quebras.map((i) => (
          <g key={i}>
            <line x1={(x(i) + x(i - 1)) / 2} x2={(x(i) + x(i - 1)) / 2} y1={M.t} y2={M.t + h} stroke="var(--cor-borda)" strokeDasharray="2 4" />
            <text x={(x(i) + x(i - 1)) / 2 + 4} y={M.t + 10} fontSize="10" fill="var(--cor-neutro)">{dados[i].grupo}</text>
          </g>
        ))}
        {dados.map((d, i) =>
          i % passo === 0 || i === dados.length - 1 ? (
            <text key={i} x={x(i)} y={A - 10} textAnchor="middle" fontSize="10" fill="var(--cor-texto-suave)">{d.rotulo}</text>
          ) : null
        )}
        <path d={area} fill="var(--cor-laranja)" opacity="0.10" />
        {referencia && (
          <path d={path(referencia)} fill="none" stroke="var(--cor-texto-suave)" strokeWidth="1.5" strokeDasharray="6 5" />
        )}
        <path d={linha} fill="none" stroke="var(--cor-laranja)" strokeWidth="2" strokeLinejoin="round" />
        {dados.map((d, i) => (
          <g key={i}>
            <circle cx={x(i)} cy={y(d.valor)} r={destacarUltimo && i === dados.length - 1 ? 5 : 3}
              fill="var(--cor-laranja)" stroke="var(--cor-superficie)" strokeWidth="2" />
            {/* área de toque maior que o ponto */}
            <circle cx={x(i)} cy={y(d.valor)} r="12" fill="transparent">
              <title>{`${d.rotulo}${d.grupo ? ' (' + d.grupo + ')' : ''}: ${formatar(d.valor)}${referencia ? ` · ${rotuloReferencia}: ${formatar(referencia[i])}` : ''}`}</title>
            </circle>
          </g>
        ))}
        {destacarUltimo && (
          <text x={x(dados.length - 1) - 8} y={y(dados.at(-1)!.valor) - 10} textAnchor="end" fontSize="12" fontWeight="700" fill="var(--cor-texto)">
            {formatar(dados.at(-1)!.valor)}
          </text>
        )}
      </svg>
      {referencia && (
        <figcaption className="mt-1 flex gap-4 text-xs text-suave">
          <span className="inline-flex items-center gap-1.5"><span className="h-0.5 w-4 bg-laranja" aria-hidden="true" /> {titulo}</span>
          <span className="inline-flex items-center gap-1.5"><span className="w-4 border-t-2 border-dashed border-suave" aria-hidden="true" /> {rotuloReferencia}</span>
        </figcaption>
      )}
      <table className="sr-only">
        <caption>{titulo}</caption>
        <thead><tr><th>Período</th><th>Valor</th>{referencia && <th>{rotuloReferencia}</th>}</tr></thead>
        <tbody>{dados.map((d, i) => <tr key={i}><td>{d.rotulo}</td><td>{formatar(d.valor)}</td>{referencia && <td>{formatar(referencia[i])}</td>}</tr>)}</tbody>
      </table>
    </figure>
  )
}

// Barras horizontais com rótulo, valor e detalhe
export function BarList({
  dados, formatar, detalhe, cor = 'bg-laranja',
}: {
  dados: { rotulo: string; valor: number; detalhe?: React.ReactNode }[]
  formatar: (v: number) => string
  detalhe?: boolean
  cor?: string
}) {
  const max = Math.max(...dados.map((d) => Math.abs(d.valor)), 1)
  return (
    <ol className="space-y-2.5">
      {dados.map((d, i) => (
        <li key={d.rotulo + i}>
          <div className="flex items-baseline justify-between gap-3 text-sm">
            <span className="min-w-0 truncate" title={d.rotulo}>
              <span className="mr-2 font-mono text-xs text-neutro">{i + 1}</span>{d.rotulo}
            </span>
            <span className="shrink-0 tabular-nums font-semibold">{formatar(d.valor)}</span>
          </div>
          <div className="mt-1 flex items-center gap-3">
            <div className="h-2 flex-1 rounded-full bg-superficie-2" aria-hidden="true">
              <div className={`h-2 rounded-full ${cor}`} style={{ width: `${(Math.abs(d.valor) / max) * 100}%` }} />
            </div>
            {detalhe && <span className="shrink-0 text-xs">{d.detalhe}</span>}
          </div>
        </li>
      ))}
    </ol>
  )
}

// Matriz contratar × compensar (dispersão com quadrantes)
export function MatrizChart({
  pontos, limiteX, limiteY,
}: {
  pontos: { rotulo: string; x: number; y: number; tamanho: number }[]
  limiteX: number
  limiteY: number
}) {
  const L = 760, A = 340, M = { t: 24, r: 20, b: 44, l: 56 }
  const maxX = Math.max(limiteX * 2, ...pontos.map((p) => p.x)) * 1.08
  const maxY = Math.max(limiteY * 2, ...pontos.map((p) => p.y)) * 1.08
  const w = L - M.l - M.r, h = A - M.t - M.b
  const x = (v: number) => M.l + (v / maxX) * w
  const y = (v: number) => M.t + h - (v / maxY) * h
  const maxT = Math.max(...pontos.map((p) => p.tamanho), 1)
  const quad = (p: { x: number; y: number }) =>
    p.y > limiteY ? (p.x > limiteX ? 'Contratar' : 'Compensar folgas') : p.x > limiteX ? 'Repor vagas' : 'Sob controle'
  const acao = (q: string) => q === 'Contratar' || q === 'Compensar folgas'
  const rotular = [...pontos].filter((p) => acao(quad(p))).sort((a, b) => b.y - a.y).slice(0, 5)

  return (
    <figure>
      <svg viewBox={`0 0 ${L} ${A}`} className="h-auto w-full" role="img" aria-label="Matriz de setores: defasagem de quadro por horas de banco por pessoa">
        <rect x={x(limiteX)} y={M.t} width={L - M.r - x(limiteX)} height={y(limiteY) - M.t} fill="var(--cor-laranja)" opacity="0.07" />
        <rect x={M.l} y={M.t} width={x(limiteX) - M.l} height={y(limiteY) - M.t} fill="var(--cor-laranja)" opacity="0.04" />
        <line x1={x(limiteX)} x2={x(limiteX)} y1={M.t} y2={M.t + h} stroke="var(--cor-neutro)" strokeDasharray="4 4" />
        <line x1={M.l} x2={L - M.r} y1={y(limiteY)} y2={y(limiteY)} stroke="var(--cor-neutro)" strokeDasharray="4 4" />
        <line x1={M.l} x2={L - M.r} y1={M.t + h} y2={M.t + h} stroke="var(--cor-borda)" />
        <line x1={M.l} x2={M.l} y1={M.t} y2={M.t + h} stroke="var(--cor-borda)" />
        <text x={L - M.r - 6} y={M.t + 14} textAnchor="end" fontSize="12" fontWeight="700" fill="var(--cor-laranja)">CONTRATAR</text>
        <text x={M.l + 6} y={M.t + 14} fontSize="12" fontWeight="700" fill="var(--cor-laranja)">COMPENSAR FOLGAS</text>
        <text x={L - M.r - 6} y={M.t + h - 8} textAnchor="end" fontSize="11" fill="var(--cor-texto-suave)">REPOR VAGAS</text>
        <text x={M.l + 6} y={M.t + h - 8} fontSize="11" fill="var(--cor-texto-suave)">SOB CONTROLE</text>
        {[0, 0.5, 1].map((f) => (
          <text key={f} x={x(maxX * f)} y={A - 22} textAnchor="middle" fontSize="11" fill="var(--cor-texto-suave)">{Math.round(maxX * f * 100)}%</text>
        ))}
        {[0, 0.5, 1].map((f) => (
          <text key={f} x={M.l - 8} y={y(maxY * f) + 4} textAnchor="end" fontSize="11" fill="var(--cor-texto-suave)">{Math.round(maxY * f)} h</text>
        ))}
        <text x={M.l + w / 2} y={A - 4} textAnchor="middle" fontSize="11" fill="var(--cor-texto-suave)">Defasagem do quadro (vagas ÷ limite)</text>
        <text transform={`translate(14 ${M.t + h / 2}) rotate(-90)`} textAnchor="middle" fontSize="11" fill="var(--cor-texto-suave)">Banco por pessoa</text>
        {pontos.map((p) => {
          const q = quad(p)
          return (
            <circle key={p.rotulo} cx={x(p.x)} cy={y(p.y)} r={4 + 6 * Math.sqrt(p.tamanho / maxT)}
              fill={acao(q) ? 'var(--cor-laranja)' : 'var(--cor-neutro)'} fillOpacity={acao(q) ? 0.85 : 0.5}
              stroke="var(--cor-superficie)" strokeWidth="2">
              <title>{`${p.rotulo} — ${q}: defasagem ${(p.x * 100).toFixed(1)}%, ${p.y.toFixed(1)} h por pessoa`}</title>
            </circle>
          )
        })}
        {rotular.map((p) => (
          <text key={'l' + p.rotulo} x={x(p.x) + 10} y={y(p.y) + 4} fontSize="10" fill="var(--cor-texto)">{p.rotulo}</text>
        ))}
      </svg>
      <figcaption className="mt-1 text-xs text-suave">
        Linhas tracejadas: defasagem de {(limiteX * 100).toFixed(0)}% e média de {limiteY.toFixed(1)} h por pessoa. Tamanho do ponto = horas totais do setor.
      </figcaption>
    </figure>
  )
}
