import Link from 'next/link'
import { card } from '@/lib/ui'

// Selo de variação. "menorMelhor": para banco de horas, cair é bom.
export function Delta({ valor, texto, menorMelhor = true }: { valor: number; texto: string; menorMelhor?: boolean }) {
  if (Math.abs(valor) < 0.0005) return <span className="text-xs font-semibold text-suave">= {texto}</span>
  const bom = menorMelhor ? valor < 0 : valor > 0
  return (
    <span className={`text-xs font-semibold ${bom ? 'text-bom' : 'text-ruim'}`}>
      <span aria-hidden="true">{valor < 0 ? '▼' : '▲'}</span> {texto}
      <span className="sr-only">{bom ? ' (melhora)' : ' (piora)'}</span>
    </span>
  )
}

export function Kpi({
  titulo, valor, detalhe, destaque, children,
}: { titulo: string; valor: string; detalhe?: React.ReactNode; destaque?: boolean; children?: React.ReactNode }) {
  return (
    <div className={`${card} flex flex-col gap-1 p-4 ${destaque ? 'border-laranja/60 shadow-[inset_3px_0_0_var(--cor-laranja)]' : ''}`}>
      <p className="text-xs font-semibold uppercase tracking-wide text-suave">{titulo}</p>
      <p className="text-2xl font-bold tabular-nums">{valor}</p>
      {detalhe && <div className="text-xs text-suave">{detalhe}</div>}
      {children}
    </div>
  )
}

export function Painel({
  titulo, subtitulo, acoes, children, className = '',
}: { titulo: string; subtitulo?: string; acoes?: React.ReactNode; children: React.ReactNode; className?: string }) {
  const id = 't-' + titulo.toLowerCase().replace(/[^a-z0-9]+/g, '-')
  return (
    <section aria-labelledby={id} className={`${card} p-4 sm:p-5 ${className}`}>
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id={id} className="text-base font-semibold">{titulo}</h2>
          {subtitulo && <p className="text-xs text-suave">{subtitulo}</p>}
        </div>
        {acoes}
      </div>
      {children}
    </section>
  )
}

// Botões segmentados que trocam um parâmetro da URL (funcionam sem JavaScript)
export function Segmentos({
  opcoes, atual, param, sp, path,
}: { opcoes: { valor: string; rotulo: string }[]; atual: string; param: string; sp: Record<string, string | string[] | undefined>; path: string }) {
  return (
    <div className="inline-flex rounded-lg border border-borda bg-fundo p-0.5 text-xs font-semibold" role="group">
      {opcoes.map((o) => {
        const q = new URLSearchParams()
        for (const [k, v] of Object.entries(sp)) if (typeof v === 'string') q.set(k, v)
        q.set(param, o.valor)
        const ativo = o.valor === atual
        return (
          <Link
            key={o.valor}
            href={`${path}?${q}`}
            scroll={false}
            aria-current={ativo ? 'true' : undefined}
            className={`rounded-md px-2.5 py-1 ${ativo ? 'bg-laranja text-black' : 'text-suave hover:text-texto'}`}
          >
            {o.rotulo}
          </Link>
        )
      })}
    </div>
  )
}

const CORES_RISCO: Record<string, string> = {
  'AÇÃO COMPULSÓRIA': 'bg-ruim text-black',
  'CRÍTICO': 'bg-ruim/20 text-ruim border border-ruim/40',
  'ALTO': 'bg-alerta/15 text-alerta border border-alerta/40',
  'MÉDIO': 'bg-laranja/10 text-laranja border border-laranja/30',
  'BAIXO': 'bg-superficie-2 text-suave border border-borda',
}
export function SeloRisco({ risco }: { risco: string }) {
  return <span className={`inline-block whitespace-nowrap rounded-full px-2 py-0.5 text-[10px] font-bold ${CORES_RISCO[risco] ?? ''}`}>{risco}</span>
}

export function Vazio({ texto }: { texto: string }) {
  return <p className="py-6 text-center text-sm text-suave">{texto}</p>
}
