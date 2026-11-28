import type { Metadata } from 'next'
import { Logo } from '@/components/Logo'
import { TrocarSenhaForm } from '@/components/AuthForms'
import { sair } from '@/app/actions/auth'

export const metadata: Metadata = { title: 'Criar nova senha' }

export default function TrocarSenhaPage() {
  return (
    <main className="flex min-h-screen items-center justify-center p-6">
      <div className="w-full max-w-sm rounded-2xl border border-borda bg-superficie p-8">
        <Logo />
        <h1 className="mt-8 text-2xl font-bold">Crie sua senha</h1>
        <p className="mb-6 mt-1 text-sm text-suave">
          Por segurança, a senha provisória precisa ser trocada antes do primeiro acesso aos dados.
        </p>
        <TrocarSenhaForm />
        <form action={sair} className="mt-4 text-center">
          <button className="text-sm text-suave underline hover:text-texto">Sair</button>
        </form>
      </div>
    </main>
  )
}
