'use client'
import { useSyncExternalStore } from 'react'

// Estado compartilhado entre os dois simuladores do painel ("E se…?" e "Compensar até X horas"),
// para combinar os cenários sem o usuário digitar duas vezes
type Cenarios = { pct: number; limite: number }
let estado: Cenarios = { pct: 15, limite: 24 }
const ouvintes = new Set<() => void>()

export function mudarCenarios(v: Partial<Cenarios>) {
  estado = { ...estado, ...v }
  ouvintes.forEach((f) => f())
}
const inscrever = (f: () => void) => { ouvintes.add(f); return () => { ouvintes.delete(f) } }
const ler = () => estado

export function useCenarios() {
  return useSyncExternalStore(inscrever, ler, ler)
}
