'use client'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { useOptimistic, useTransition } from 'react'
import { select } from '@/lib/ui'

type Props = {
  semanas: { id: number; rotulo: string; competencia: string }[]
  unidades: { id: number; nome: string }[]
  diretorias: { id: number; nome: string }[]
  setores: { id: number; nome: string; unidade_id: number; diretoria_id: number }[]
  valores: { semana: number; unidade: number | null; diretoria: number | null; setor: number | null }
  ocultarSemana?: boolean
}

const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez']

// Filtros globais em uma linha; cada mudança atualiza a URL (dá para compartilhar o link)
export function FilterBar({ semanas, unidades, diretorias, setores, valores: doServidor, ocultarSemana }: Props) {
  const router = useRouter()
  const path = usePathname()
  const sp = useSearchParams()
  const [pendente, iniciar] = useTransition()
  // A seleção aparece na hora; os números chegam logo depois, sem travar a tela
  const [valores, aplicar] = useOptimistic(doServidor, (atual, v: Partial<Props['valores']>) => ({ ...atual, ...v }))

  function mudar(chave: 'semana' | 'unidade' | 'diretoria' | 'setor', valor: string) {
    const novo = new URLSearchParams(sp.toString())
    if (valor) novo.set(chave, valor)
    else novo.delete(chave)
    if (chave === 'unidade' || chave === 'diretoria') novo.delete('setor')
    iniciar(() => {
      aplicar({ [chave]: valor ? Number(valor) : null, ...(chave === 'unidade' || chave === 'diretoria' ? { setor: null } : {}) })
      router.push(`${path}?${novo}`, { scroll: false })
    })
  }

  const setoresFiltrados = setores.filter(
    (s) => (!valores.unidade || s.unidade_id === valores.unidade) && (!valores.diretoria || s.diretoria_id === valores.diretoria)
  )
  const nomeUnidade = (id: number) => unidades.find((u) => u.id === id)?.nome ?? ''

  return (
    <div className="grid w-full grid-cols-2 items-end gap-2 sm:flex sm:w-auto sm:flex-wrap sm:gap-3" aria-busy={pendente}>
      {!ocultarSemana && (
        <label className="grid gap-1 text-xs text-suave">
          Semana
          <select className={select} value={valores.semana} onChange={(e) => mudar('semana', e.target.value)}>
            {[...semanas].reverse().map((s) => {
              const [, m] = s.competencia.split('-').map(Number)
              return (
                <option key={s.id} value={s.id}>
                  {s.rotulo} · {MESES[m - 1]}
                </option>
              )
            })}
          </select>
        </label>
      )}
      <label className="grid gap-1 text-xs text-suave">
        Unidade
        <select className={select} value={valores.unidade ?? ''} onChange={(e) => mudar('unidade', e.target.value)}>
          <option value="">Todas</option>
          {unidades.map((u) => <option key={u.id} value={u.id}>{u.nome}</option>)}
        </select>
      </label>
      <label className="grid gap-1 text-xs text-suave">
        Diretoria
        <select className={select} value={valores.diretoria ?? ''} onChange={(e) => mudar('diretoria', e.target.value)}>
          <option value="">Todas</option>
          {diretorias.map((d) => <option key={d.id} value={d.id}>{d.nome}</option>)}
        </select>
      </label>
      <label className="grid gap-1 text-xs text-suave">
        Setor
        <select className={`${select} sm:max-w-64`} value={valores.setor ?? ''} onChange={(e) => mudar('setor', e.target.value)}>
          <option value="">Todos</option>
          {setoresFiltrados.map((s) => (
            <option key={s.id} value={s.id}>{s.nome}{valores.unidade ? '' : ` · ${nomeUnidade(s.unidade_id)}`}</option>
          ))}
        </select>
      </label>
      {(valores.unidade || valores.diretoria || valores.setor) && (
        <button
          type="button"
          onClick={() => {
            const novo = new URLSearchParams()
            if (sp.get('semana')) novo.set('semana', sp.get('semana')!)
            iniciar(() => { aplicar({ unidade: null, diretoria: null, setor: null }); router.push(`${path}?${novo}`, { scroll: false }) })
          }}
          className="pb-2 text-sm text-laranja underline"
        >
          Limpar filtros
        </button>
      )}
      {pendente && <span className="pb-2 text-xs text-suave" role="status">Atualizando…</span>}
    </div>
  )
}
