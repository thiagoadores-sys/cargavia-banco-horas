import Link from 'next/link'

type Linha = { id: number | null; nome: string; horas: number[] }

// Mapa de calor: cada quadrado é a variação da semana. Clicar atualiza o painel inteiro (unidade + semana).
export function Heatmap({ linhas, semanas, unidadeAtual, semanaAtual, base }: {
  linhas: Linha[]; semanas: { id: number; rotulo: string; mes: string }[]; unidadeAtual: number | null; semanaAtual: number; base: string
}) {
  const cor = (v: number) => {
    const a = Math.min(1, Math.abs(v) / 0.05)
    return v < 0 ? `rgba(74,222,128,${0.15 + a * 0.75})` : v > 0 ? `rgba(248,113,113,${0.15 + a * 0.75})` : '#1C1C1F'
  }
  const href = (u: number | null, s: number) => {
    const q = new URLSearchParams(base)
    if (u) q.set('unidade', String(u)); else q.delete('unidade')
    q.set('semana', String(s))
    return `/painel?${q}`
  }
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-separate border-spacing-[3px] text-xs">
        <caption className="sr-only">Variação semanal do banco por unidade. Verde: caiu. Vermelho: subiu.</caption>
        <thead>
          <tr>
            <th scope="col" className="sticky left-0 bg-superficie text-left font-medium text-suave"><span className="sr-only">Unidade</span></th>
            {semanas.map((s, i) => (
              <th key={s.id} scope="col" className="min-w-[18px] font-medium text-neutro">{i === 0 || semanas[i - 1].mes !== s.mes ? s.mes : ''}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {linhas.map((l) => (
            <tr key={l.nome}>
              <th scope="row" className={`sticky left-0 whitespace-nowrap bg-superficie pr-2 text-left font-semibold ${l.id === unidadeAtual ? 'text-laranja' : ''}`}>{l.nome}</th>
              {semanas.map((s, i) => {
                const v = i > 0 && l.horas[i - 1] ? (l.horas[i] - l.horas[i - 1]) / l.horas[i - 1] : 0
                const sel = l.id === unidadeAtual && s.id === semanaAtual
                return (
                  <td key={s.id} className="p-0">
                    <Link href={href(l.id, s.id)} scroll={false}
                      aria-label={`${l.nome}, semana ${s.rotulo}: ${v === 0 ? 'sem variação' : `${v > 0 ? 'subiu' : 'caiu'} ${Math.abs(v * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`}`}
                      className={`block h-[22px] min-w-[18px] rounded-[4px] ${sel ? 'outline outline-2 outline-offset-1 outline-laranja' : 'hover:outline hover:outline-1 hover:outline-texto'}`}
                      style={{ background: cor(v) }} />
                  </td>
                )
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
