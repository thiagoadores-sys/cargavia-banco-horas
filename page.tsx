import type { Metadata } from 'next'
import { Logo } from '@/components/Logo'
import { TrocarSenhaForm } from '@/components/AuthForms'

export const metadata: Metadata = { title: 'Nova senha' }

export default function Redefinir() {
  return (
    <main className="flex min-h-screen items-center justify-center p-6">
      <div className="w-full max-w-sm">
        <div className="mb-8"><Logo /></div>
        <h1 className="text-2xl font-bold">Crie uma nova senha</h1>
        <p className="mb-6 mt-1 text-sm text-suave">Link válido. Escolha uma senha que você não usou antes.</p>
        <TrocarSenhaForm />
      </div>
    </main>
  )
}
