'use server'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'

export type Estado = { erro?: string; ok?: string } | null

export async function entrar(_: Estado, form: FormData): Promise<Estado> {
  const email = String(form.get('email') ?? '').trim().toLowerCase()
  const password = String(form.get('senha') ?? '')
  if (!email || !password) return { erro: 'Informe e-mail e senha.' }

  const supabase = await createClient()
  const { error } = await supabase.auth.signInWithPassword({ email, password })
  if (error) return { erro: 'E-mail ou senha inválidos.' }
  redirect('/inicio') // o middleware desvia para /trocar-senha se for o 1º acesso
}

export async function sair() {
  const supabase = await createClient()
  await supabase.auth.signOut()
  redirect('/login')
}

// Política de senha: 10+ caracteres, maiúscula, minúscula e número
function validarSenha(s: string) {
  if (s.length < 10) return 'A senha precisa ter pelo menos 10 caracteres.'
  if (!/[A-Z]/.test(s) || !/[a-z]/.test(s) || !/\d/.test(s)) return 'Use letras maiúsculas, minúsculas e números.'
  return null
}

export async function trocarSenha(_: Estado, form: FormData): Promise<Estado> {
  const nova = String(form.get('nova') ?? '')
  const confirma = String(form.get('confirma') ?? '')
  const problema = validarSenha(nova)
  if (problema) return { erro: problema }
  if (nova !== confirma) return { erro: 'As senhas não conferem.' }

  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) redirect('/login')

  const { error } = await supabase.auth.updateUser({ password: nova })
  if (error) {
    return { erro: error.message.includes('different') ? 'A nova senha precisa ser diferente da provisória.' : 'Não foi possível trocar a senha.' }
  }

  // Só o servidor libera o acesso (o usuário não pode alterar o próprio perfil)
  const admin = createAdminClient()
  const { error: e2 } = await admin
    .from('perfis')
    .update({ deve_trocar_senha: false, updated_at: new Date().toISOString() })
    .eq('id', user.id)
  if (e2) return { erro: 'Senha trocada, mas não foi possível liberar o acesso. Avise o administrador.' }

  redirect('/inicio')
}

// "Esqueci minha senha": o Supabase envia um link com token de uso único
export async function pedirRedefinicao(_: Estado, form: FormData): Promise<Estado> {
  const email = String(form.get('email') ?? '').trim().toLowerCase()
  if (!email) return { erro: 'Informe o e-mail.' }
  const supabase = await createClient()
  const site = process.env.NEXT_PUBLIC_SITE_URL ?? 'http://localhost:3000'
  await supabase.auth.resetPasswordForEmail(email, { redirectTo: `${site}/auth/callback?next=/redefinir-senha` })
  // Mesma resposta exista ou não o e-mail (não revela quem tem conta)
  return { ok: 'Se o e-mail estiver cadastrado, você vai receber um link para criar uma nova senha. Ele expira em 1 hora.' }
}
