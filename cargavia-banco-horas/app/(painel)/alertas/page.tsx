import { CoberturaDados } from '@/components/CoberturaDados'
import type { Metadata } from 'next'
import Link from 'next/link'
import { contexto, matriz, ranking, resumo } from '@/lib/dados'
import { fmtHoras, fmtPct } from '@/lib/format'
import { LIMITE_DEFASAGEM } from '@/lib/regras'
import { card } from '@/lib/ui'

export const metadata: Metadata = { title: 'Alertas' }
type SP = Promise<Record<string, string | string[] | undefined>>
type Alerta = { nivel: 'Crítico' | 'Alto' | 'Atenção'; titulo: string; texto: string; href: string; acao: string }
const COR = { 'Crítico': 'border-ruim text-ruim', 'Alto': 'border-laranja text-laranja', 'Atenção': 'border-alerta text-alerta' }

// Alertas calculados na hora a partir dos dados (nada para configurar)
export default async function Alertas({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams
  const ctx = await contexto(sp)
  const f = ctx.filtros
  const [r, mat, unid, dec, venc] = await Promise.all([
    resumo(ctx.supabase, f), matriz(ctx.supabase, f), ranking(ctx.supabase, f, 'unidade'),
    ctx.supabase.from('decisoes').select('id, status, titulo, prazo_justificativa'),
    ctx.supabase.rpc('f_vencimentos', { p_unidade: f.unidade, p_diretoria: f.diretoria, p_setor: f.setor }),
  ])
  const a: Alerta[] = []
  if (r?.risco_compulsorio) a.push({ nivel: 'Crítico', titulo: `${r.risco_compulsorio} pessoas acima de 180 h`, texto: 'Risco de passivo e de reclamação trabalhista. Programe folgas primeiro para elas.', href: '/painel/colaboradores', acao: 'Ver no Top 100' })
  const v30 = ((venc.data ?? []) as { ate30: number | null }[]).reduce((s, v) => s + Number(v.ate30 ?? 0), 0)
  if (v30 > 0) a.push({ nivel: 'Alto', titulo: `${fmtHoras(v30)} h vencem nos próximos 30 dias`, texto: 'Se não forem compensadas, viram pagamento em dinheiro.', href: '/previsao', acao: 'Ver vencimentos' })
  if (r && r.horas > r.horas_ant * 1.03) a.push({ nivel: 'Alto', titulo: `Banco subiu ${fmtPct(r.horas / r.horas_ant - 1)} na semana`, texto: `+${fmtHoras(r.horas - r.horas_ant)} h. Veja quais setores puxaram a alta.`, href: '/painel/movimentacao', acao: 'Ver movimentação' })
  const media = mat.reduce((s, m) => s + m.horas, 0) / Math.max(1, mat.reduce((s, m) => s + m.colaboradores, 0))
  const contratar = mat.filter((m) => m.defasagem_pct > LIMITE_DEFASAGEM && m.horas_por_colab > media)
  if (contratar.length) a.push({ nivel: 'Atenção', titulo: `${contratar.length} setores com falta de gente e banco alto`, texto: contratar.slice(0, 3).map((m) => `${m.setor} · ${m.unidade}`).join(', '), href: '/painel/matriz?q=Contratar', acao: 'Ver setores' })
  const subiram = unid.filter((u) => u.horas > u.horas_ant).sort((x, y) => (y.horas - y.horas_ant) - (x.horas - x.horas_ant))
  if (subiram.length) a.push({ nivel: 'Atenção', titulo: `${subiram.length} unidade(s) com alta na semana`, texto: subiram.slice(0, 3).map((u) => `${u.chave} +${fmtHoras(u.horas - u.horas_ant)} h`).join(' · '), href: '/painel', acao: 'Abrir o relógio' })
  const ds = (dec.data ?? []) as { id: string; status: string; titulo: string }[]
  const esc = ds.filter((d) => d.status === 'escalada'), aval = ds.filter((d) => ['avaliar', 'recusada', 'proposta'].includes(d.status))
  if (esc.length) a.push({ nivel: 'Crítico', titulo: `${esc.length} decisão(ões) escalada(s) ao diretor`, texto: esc.map((d) => d.titulo).join(' · '), href: '/decisoes', acao: 'Abrir plano de ação' })
  if (aval.length) a.push({ nivel: 'Alto', titulo: `${aval.length} resposta(s) de gestores para avaliar`, texto: 'Recusas, novas datas propostas ou justificativas.', href: '/decisoes', acao: 'Avaliar' })
  const ordem = { 'Crítico': 0, 'Alto': 1, 'Atenção': 2 }
  a.sort((x, y) => ordem[x.nivel] - ordem[y.nivel])

  return (
    <div className="space-y-6">
      <CoberturaDados />
      <div>
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-laranja">Ação · alertas</p>
        <h1 className="mt-1 text-2xl font-bold sm:text-3xl tracking-tight">{a.length ? `${a.length} alertas pedem atenção` : 'Nenhum alerta agora'}</h1>
        <p className="mt-1 text-sm text-suave">Calculados na hora com a base mais recente e o seu escopo de acesso.</p>
      </div>
      <div className="grid gap-3">
        {a.map((x) => (
          <article key={x.titulo} className={`${card} flex flex-wrap items-center gap-4 border-l-4 p-5 ${COR[x.nivel].split(' ')[0]}`}>
            <div className="min-w-0 flex-1"><p className={`text-xs font-bold ${COR[x.nivel].split(' ')[1]}`}>{x.nivel}</p><p className="mt-1 font-bold">{x.titulo}</p><p className="text-sm text-suave">{x.texto}</p></div>
            <Link href={x.href} className="min-h-10 rounded-lg bg-laranja px-4 py-2.5 text-sm font-bold text-black">{x.acao} →</Link>
          </article>
        ))}
      </div>
    </div>
  )
}
