import type { Metadata } from 'next'
import Link from 'next/link'
import { marcarLidas } from '@/app/actions/fluxo'
import { Cabecalho, btnSec } from '@/components/fluxo/ui'
import { dataHora } from '@/lib/fluxo'
import { perfilAtual } from '@/lib/perfil'
import { card } from '@/lib/ui'

export const metadata: Metadata = { title: 'Notificações' }

export default async function Notificacoes() {
  const { supabase } = await perfilAtual()
  const { data } = await supabase.from('notificacoes').select('id, titulo, texto, link, lida, criada_em').order('criada_em', { ascending: false }).limit(60)
  const itens = data ?? []
  const naoLidas = itens.filter((n) => !n.lida).length
  return (
    <>
      <Cabecalho kicker="Notificações" titulo={naoLidas ? `${naoLidas} não lidas` : 'Tudo lido'}
        sub="Decisões, respostas e folgas chegam aqui, sem e-mail."
        acoes={naoLidas > 0 && <form action={marcarLidas}><button className={btnSec}>Marcar todas como lidas</button></form>} />
      <ul className={`${card} divide-y divide-borda`}>
        {itens.length === 0 && <li className="p-5 text-sm text-suave">Nenhuma notificação ainda.</li>}
        {itens.map((n) => (
          <li key={n.id}>
            <Link href={n.link} className="flex items-start gap-3 p-4 hover:bg-superficie-2">
              <span aria-hidden="true" className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${n.lida ? 'bg-transparent' : 'bg-laranja'}`} />
              <span className="flex-1">
                <span className="block font-semibold">{n.titulo}{!n.lida && <span className="sr-only"> (não lida)</span>}</span>
                <span className="block text-sm text-suave">{n.texto}</span>
              </span>
              <span className="text-xs text-neutro">{dataHora(n.criada_em)}</span>
            </Link>
          </li>
        ))}
      </ul>
    </>
  )
}
