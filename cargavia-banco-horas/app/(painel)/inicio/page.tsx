import { redirect } from 'next/navigation'
import { inicioDe, perfilAtual } from '@/lib/perfil'

// Leva cada perfil para a sua tela principal
export default async function Inicio() {
  const { perfil } = await perfilAtual()
  redirect(inicioDe(perfil?.papel ?? 'gestor'))
}
