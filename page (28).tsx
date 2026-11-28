import type { Metadata } from 'next'
import { Logo } from '@/components/Logo'
import { EsqueciForm } from '@/components/AuthForms'

export const metadata: Metadata = { title: 'Esqueci minha senha' }

export default function Esqueci() {
  return (
    <main className="flex min-h-screen items-center justify-center p-6">
      <div className="w-full max-w-sm">
        <div className="mb-8"><Logo /></div>
        <h1 className="text-2xl font-bold">Esqueci minha senha</h1>
        <p className="mb-6 mt-1 text-sm text-suave">Enviamos um link seguro para o seu e-mail. Ele vale por 1 hora e só pode ser usado uma vez.</p>
        <EsqueciForm />
      </div>
    </main>
  )
}
