import type { Metadata } from 'next'
import { Logo } from '@/components/Logo'
import { LoginForm } from '@/components/AuthForms'

export const metadata: Metadata = { title: 'Entrar' }

export default function LoginPage() {
  return (
    <main className="grid min-h-screen lg:grid-cols-2">
      <section className="hidden flex-col justify-between border-r border-borda bg-superficie p-12 lg:flex">
        <Logo size={40} />
        <div>
          <p className="text-sm font-semibold uppercase tracking-widest text-laranja">Painel da diretoria</p>
          <h1 className="mt-3 text-4xl font-bold leading-tight">Banco de horas sob controle, semana a semana.</h1>
          <p className="mt-4 max-w-md text-suave">
            Saldo, custo, metas de redução, quadro de pessoal e movimentação dos maiores bancos em um só lugar.
          </p>
        </div>
        <p className="text-xs text-neutro">Projeto de portfólio · empresa e dados fictícios</p>
      </section>
      <section className="flex items-center justify-center p-6">
        <div className="w-full max-w-sm">
          <div className="mb-8 lg:hidden"><Logo /></div>
          <h2 className="text-2xl font-bold">Entrar</h2>
          <p className="mb-6 mt-1 text-sm text-suave">Use o e-mail e a senha enviados pelo administrador.</p>
          <LoginForm />
          <p className="mt-6 text-xs text-neutro">No primeiro acesso você vai criar uma senha nova.</p>
          <div className="mt-6 rounded-xl border border-borda bg-superficie p-4 text-xs text-suave">
            <p className="font-semibold text-texto">Conta demo (portfólio)</p>
            <p className="mt-1">demo@cargavia.example · Cargavia@2026</p>
          </div>
        </div>
      </section>
    </main>
  )
}
