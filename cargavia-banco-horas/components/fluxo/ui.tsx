import Link from 'next/link'
import { RESULTADO, STATUS } from '@/lib/fluxo'

export function Selo({ resultado, externo }: { resultado?: string | null; externo?: boolean }) {
  if (!resultado) return null
  const r = RESULTADO[externo && resultado === 'nao_eficaz' ? 'externo' : resultado]
  return <span className={`inline-block rounded-full border px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wide ${r.cor} ${r.borda}`}>{r.rotulo}</span>
}

export function StatusTxt({ status }: { status: string }) {
  const s = STATUS[status] ?? { rotulo: status, cor: 'text-suave' }
  return <span className={`text-xs font-bold ${s.cor}`}>{s.rotulo}</span>
}

// Mensagens vindas da URL (?erro= / ?ok=) depois de um formulário
export function Aviso({ erro, ok }: { erro?: string; ok?: string }) {
  if (erro) return <p role="alert" className="rounded-xl border border-ruim/50 bg-ruim/10 px-4 py-3 text-sm text-ruim">⚠ {erro}</p>
  if (ok) return <p role="status" className="rounded-xl border border-bom/40 bg-bom/10 px-4 py-3 text-sm text-bom">✔ {ok}</p>
  return null
}

export function Cabecalho({ kicker, titulo, sub, acoes }: { kicker: string; titulo: string; sub?: string; acoes?: React.ReactNode }) {
  return (
    <header className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-laranja">{kicker}</p>
        <h1 className="mt-1 text-2xl font-bold sm:text-3xl tracking-tight">{titulo}</h1>
        {sub && <p className="mt-1 text-sm text-suave">{sub}</p>}
      </div>
      {acoes}
    </header>
  )
}

export function Faixa({ href, icone, titulo, texto, acao, tom = 'laranja' }: { href: string; icone: string; titulo: string; texto: string; acao: string; tom?: 'laranja' | 'ruim' }) {
  const cor = tom === 'ruim' ? 'border-ruim/50 bg-ruim/5 text-ruim' : 'border-laranja/50 bg-laranja/5 text-laranja'
  return (
    <Link href={href} className={`flex items-center gap-3 rounded-2xl border px-4 py-3 ${cor}`}>
      <span aria-hidden="true" className="text-xl">{icone}</span>
      <span className="flex-1 text-texto"><span className="block font-bold">{titulo}</span><span className="text-xs text-suave">{texto}</span></span>
      <span className="font-bold">{acao} →</span>
    </Link>
  )
}

export const btn = 'inline-flex min-h-10 items-center justify-center rounded-lg px-4 text-sm font-semibold'
export const btnPrim = `${btn} bg-laranja text-black hover:bg-laranja-forte`
export const btnSec = `${btn} border border-borda text-texto hover:border-laranja`
export const btnPerigo = `${btn} border border-ruim/60 text-ruim hover:bg-ruim/10`
