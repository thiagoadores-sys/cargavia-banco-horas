import type { Metadata } from 'next'
import Link from 'next/link'
import { Calendario } from '@/components/fluxo/Calendario'
import { Cabecalho } from '@/components/fluxo/ui'
import { hoje } from '@/lib/fluxo'
import { equipe, setorEmFoco } from '@/lib/gestor'
import { exigir } from '@/lib/perfil'
import { card } from '@/lib/ui'

export const metadata: Metadata = { title: 'Agendar folga' }

export default async function NovaFolga({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams
  const { supabase, perfil } = await exigir(['gestor', 'mestre', 'rh'])
  const { atual } = await setorEmFoco(supabase, perfil, typeof sp.setor === 'string' ? sp.setor : undefined)
  if (!atual) return <p className="text-suave">Nenhum setor liberado.</p>
  const time = await equipe(supabase, atual.id)
  const { data: fol } = await supabase.from('folgas').select('dia').eq('setor_id', atual.id).in('status', ['aguardando_rh', 'aprovada']).gte('dia', hoje())
  const fora: Record<string, number> = {}
  for (const f of fol ?? []) fora[f.dia] = (fora[f.dia] ?? 0) + 1
  const pedidos = ([] as string[]).concat(sp.c ?? []).map(Number).filter((n) => time.some((m) => m.colaborador_id === n))

  return (
    <>
      <Link href={`/gestor?setor=${atual.id}`} className="text-sm text-suave hover:text-texto">← Minha equipe</Link>
      <Cabecalho kicker={`Agendar folga · ${atual.nome}`} titulo="Escolha os dias e as horas" sub="Vários dias de uma vez, dia inteiro ou parcial (sair mais cedo / entrar mais tarde). O RH aprova e você recebe a resposta por notificação." />
      <div className={`${card} p-4 sm:p-5`}>
        <Calendario hoje={hoje()} fora={fora} iniciais={pedidos}
          equipe={time.slice(0, 40).map((m) => ({ id: m.colaborador_id, nome: m.nome, horas: m.horas, escala: m.escala, inicio: m.inicio_ciclo }))} />
      </div>
    </>
  )
}
