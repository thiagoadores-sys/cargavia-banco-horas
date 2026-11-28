'use server'
import { randomInt } from 'node:crypto'
import { revalidatePath } from 'next/cache'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'

export type EstadoUsuario = { ok?: string; erro?: string; senhaProvisoria?: string; email?: string } | null

const PAPEIS = ['mestre', 'diretor', 'consultor', 'gestor', 'rh'] as const

// Só administradores chegam até a chave secreta
async function exigirAdmin() {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) throw new Error('Sessão expirada.')
  const { data } = await supabase.from('perfis').select('is_admin').eq('id', user.id).single()
  if (!data?.is_admin) throw new Error('Acesso negado: apenas administradores gerenciam usuários.')
  return user.id
}

function senhaProvisoria() {
  const letras = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz'
  const bloco = (n: number) => Array.from({ length: n }, () => letras[randomInt(letras.length)]).join('')
  return `Cv-${bloco(4)}-${randomInt(1000, 9999)}-${bloco(4)}`
}

// Lê papel e escopo do formulário; o escopo só vale para o papel correspondente
function lerPerfil(form: FormData) {
  const papel = String(form.get('papel') ?? '')
  if (!PAPEIS.includes(papel as (typeof PAPEIS)[number])) throw new Error('Escolha um perfil de acesso.')
  const ids = (k: string) => form.getAll(k).map(Number).filter((n) => Number.isInteger(n) && n > 0)
  const escopo = {
    diretoria_ids: papel === 'diretor' ? ids('diretoria_ids') : [],
    unidade_ids: papel === 'consultor' ? ids('unidade_ids') : [],
    setor_ids: papel === 'gestor' ? ids('setor_ids') : [],
  }
  if (papel === 'diretor' && !escopo.diretoria_ids.length) throw new Error('Selecione ao menos uma diretoria.')
  if (papel === 'consultor' && !escopo.unidade_ids.length) throw new Error('Selecione ao menos uma unidade.')
  if (papel === 'gestor' && !escopo.setor_ids.length) throw new Error('Selecione ao menos um setor.')
  return {
    nome: String(form.get('nome') ?? '').trim() || null,
    papel,
    is_admin: form.get('is_admin') === 'on',
    ...escopo,
    updated_at: new Date().toISOString(),
  }
}

export async function salvarUsuario(_: EstadoUsuario, form: FormData): Promise<EstadoUsuario> {
  try {
    const meuId = await exigirAdmin()
    const admin = createAdminClient()
    const id = String(form.get('id') ?? '')
    const dados = lerPerfil(form)

    if (id) {
      if (id === meuId && !dados.is_admin) return { erro: 'Você não pode remover o seu próprio acesso de administrador.' }
      const { error } = await admin.from('perfis').update(dados).eq('id', id)
      if (error) return { erro: 'Não foi possível salvar as alterações.' }
      revalidatePath('/admin/usuarios')
      return { ok: 'Usuário atualizado.' }
    }

    const email = String(form.get('email') ?? '').trim().toLowerCase()
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return { erro: 'Informe um e-mail válido.' }
    const senha = senhaProvisoria()
    const { data, error } = await admin.auth.admin.createUser({
      email,
      password: senha,
      email_confirm: true,
      user_metadata: { nome: dados.nome },
    })
    if (error || !data.user) {
      return { erro: error?.message.includes('already') ? 'Já existe um usuário com este e-mail.' : 'Não foi possível criar o usuário.' }
    }
    await admin.from('perfis').update({ ...dados, email, deve_trocar_senha: true }).eq('id', data.user.id)
    revalidatePath('/admin/usuarios')
    return { ok: 'Usuário criado.', senhaProvisoria: senha, email }
  } catch (e) {
    return { erro: (e as Error).message }
  }
}

export async function redefinirSenha(_: EstadoUsuario, form: FormData): Promise<EstadoUsuario> {
  try {
    await exigirAdmin()
    const admin = createAdminClient()
    const id = String(form.get('id') ?? '')
    const email = String(form.get('email') ?? '')
    const senha = senhaProvisoria()
    const { error } = await admin.auth.admin.updateUserById(id, { password: senha })
    if (error) return { erro: 'Não foi possível redefinir a senha.' }
    await admin.from('perfis').update({ deve_trocar_senha: true, updated_at: new Date().toISOString() }).eq('id', id)
    revalidatePath('/admin/usuarios')
    return { ok: 'Senha redefinida. O usuário criará uma nova no próximo acesso.', senhaProvisoria: senha, email }
  } catch (e) {
    return { erro: (e as Error).message }
  }
}

export async function excluirUsuario(_: EstadoUsuario, form: FormData): Promise<EstadoUsuario> {
  try {
    const meuId = await exigirAdmin()
    const id = String(form.get('id') ?? '')
    if (id === meuId) return { erro: 'Você não pode excluir o próprio usuário.' }
    const { error } = await createAdminClient().auth.admin.deleteUser(id)
    if (error) return { erro: 'Não foi possível excluir.' }
    revalidatePath('/admin/usuarios')
    return { ok: 'Usuário excluído.' }
  } catch (e) {
    return { erro: (e as Error).message }
  }
}
