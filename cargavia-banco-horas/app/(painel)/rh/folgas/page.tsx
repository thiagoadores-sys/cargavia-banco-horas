import { redirect } from 'next/navigation'

// Folgas não passam mais pela aprovação do RH: o agendamento do gestor já vale
export default function FolgasRH() {
  redirect('/painel')
}
