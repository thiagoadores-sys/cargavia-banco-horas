import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { UsuariosAdmin, type PerfilLinha } from '@/components/admin/UsuariosAdmin'

export const metadata: Metadata = { title: 'Usuários' }

export default async function UsuariosPage() {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) redirect('/login')
  const { data: eu } = await supabase.from('perfis').select('is_admin').eq('id', user.id).single()
  if (!eu?.is_admin) redirect('/painel')

  const [perfis, unidades, diretorias, setores] = await Promise.all([
    supabase.from('perfis').select('id, nome, email, papel, is_admin, deve_trocar_senha, diretoria_ids, unidade_ids, setor_ids, updated_at').order('email'),
    supabase.from('unidades').select('id, nome').order('id'),
    supabase.from('diretorias').select('id, nome').order('nome'),
    supabase.from('setores').select('id, nome, unidade_id').order('unidade_id').order('nome'),
  ])

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Gestão de usuários</h1>
        <p className="text-sm text-suave">
          Crie acessos com senha provisória (troca obrigatória no 1º login) e defina o escopo de cada perfil.
        </p>
      </div>
      <UsuariosAdmin
        meuId={user.id}
        perfis={(perfis.data ?? []) as PerfilLinha[]}
        unidades={unidades.data ?? []}
        diretorias={diretorias.data ?? []}
        setores={setores.data ?? []}
      />
    </div>
  )
}
