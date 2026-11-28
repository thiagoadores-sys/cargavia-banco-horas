'use client'
import { useActionState } from 'react'
import Link from 'next/link'
import { entrar, pedirRedefinicao, trocarSenha, type Estado } from '@/app/actions/auth'
import { botao, campo } from '@/lib/ui'

function Erro({ estado }: { estado: Estado }) {
  return (
    <p aria-live="polite" className="min-h-5 text-sm font-medium text-ruim">
      {estado?.erro ?? ''}
    </p>
  )
}

export function LoginForm() {
  const [estado, acao, pendente] = useActionState<Estado, FormData>(entrar, null)
  return (
    <form action={acao} className="grid gap-4">
      <div>
        <label htmlFor="email" className="text-sm font-medium">E-mail corporativo</label>
        <input id="email" name="email" type="email" required autoComplete="username" className={campo} />
      </div>
      <div>
        <label htmlFor="senha" className="text-sm font-medium">Senha</label>
        <input id="senha" name="senha" type="password" required autoComplete="current-password" className={campo} />
      </div>
      <Erro estado={estado} />
      <button type="submit" disabled={pendente} className={botao}>{pendente ? 'Entrando…' : 'Entrar'}</button>
      <Link href="/esqueci-senha" className="text-center text-sm text-suave underline hover:text-laranja">Esqueci minha senha</Link>
    </form>
  )
}

export function EsqueciForm() {
  const [estado, acao, pendente] = useActionState<Estado, FormData>(pedirRedefinicao, null)
  if (estado?.ok) return <p role="status" className="rounded-xl border border-bom/40 bg-bom/10 p-4 text-sm text-bom">✔ {estado.ok}</p>
  return (
    <form action={acao} className="grid gap-4">
      <div>
        <label htmlFor="email" className="text-sm font-medium">E-mail cadastrado</label>
        <input id="email" name="email" type="email" required autoComplete="username" className={campo} />
      </div>
      <Erro estado={estado} />
      <button type="submit" disabled={pendente} className={botao}>{pendente ? 'Enviando…' : 'Enviar link'}</button>
      <Link href="/login" className="text-center text-sm text-suave underline">Voltar ao login</Link>
    </form>
  )
}

export function TrocarSenhaForm() {
  const [estado, acao, pendente] = useActionState<Estado, FormData>(trocarSenha, null)
  return (
    <form action={acao} className="grid gap-4">
      <div>
        <label htmlFor="nova" className="text-sm font-medium">Nova senha</label>
        <input id="nova" name="nova" type="password" required minLength={10} autoComplete="new-password" aria-describedby="regra" className={campo} />
        <p id="regra" className="mt-1 text-xs text-suave">Mínimo de 10 caracteres, com maiúscula, minúscula e número.</p>
      </div>
      <div>
        <label htmlFor="confirma" className="text-sm font-medium">Confirme a nova senha</label>
        <input id="confirma" name="confirma" type="password" required autoComplete="new-password" className={campo} />
      </div>
      <Erro estado={estado} />
      <button type="submit" disabled={pendente} className={botao}>{pendente ? 'Salvando…' : 'Salvar e continuar'}</button>
    </form>
  )
}
