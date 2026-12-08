'use client'
import { auditar } from '@/app/actions/extra'

// Imprime ou salva em PDF o relatório do plano (registra na auditoria)
export function BotaoImprimirPlano({ titulo }: { titulo: string }) {
  return (
    <button type="button" onClick={async () => { await auditar('Relatório exportado', `Plano de revisão · ${titulo}`); window.print() }}
      className="inline-flex min-h-10 items-center rounded-lg bg-laranja px-4 text-sm font-bold text-black">Imprimir / salvar PDF</button>
  )
}
