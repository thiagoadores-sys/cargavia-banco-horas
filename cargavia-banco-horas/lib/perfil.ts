import { redirect } from 'next/navigation'
import { cache } from 'react'
import { createClient } from '@/lib/supabase/server'

export type Papel = 'mestre' | 'diretor' | 'consultor' | 'gestor' | 'rh'
export type Perfil = { id: string; nome: string; email: string; papel: Papel; is_admin: boolean; setor_ids: number[] }

// Usuário logado + perfil. Redireciona para o login se não houver sessão.
// cache(): o menu e a página da mesma requisição reaproveitam a mesma consulta.
export const perfilAtual = cache(async function perfilAtual() {
  const supabase = await createClient()
  // Login conferido pela assinatura do token (sem ida ao servidor de autenticação)
  const { data: claims } = await supabase.auth.getClaims()
  const user = claims?.claims?.sub ? { id: claims.claims.sub as string } : null
  if (!user) redirect('/login')
  const { data } = await supabase.from('perfis').select('id, nome, email, papel, is_admin, setor_ids').eq('id', user.id).single()
  return { supabase, perfil: data as Perfil }
})

export const ehDiretoria = (p: Papel) => p === 'mestre' || p === 'diretor' || p === 'consultor'
export const podeDecidir = (p: Papel) => p === 'mestre' || p === 'diretor'

// Página inicial de cada perfil
export const inicioDe = (p: Papel) => (p === 'gestor' ? '/gestor' : p === 'rh' ? '/rh/folgas' : '/painel')

// Só deixa entrar quem tem um dos papéis
export async function exigir(papeis: Papel[]) {
  const ctx = await perfilAtual()
  if (!papeis.includes(ctx.perfil.papel)) redirect(inicioDe(ctx.perfil.papel))
  return ctx
}
