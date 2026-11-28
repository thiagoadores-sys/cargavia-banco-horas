import { NextResponse, type NextRequest } from 'next/server'
import { createClient } from '@/lib/supabase/server'

// Recebe o link do e-mail (código de uso único), abre a sessão e segue para a página pedida
export async function GET(request: NextRequest) {
  const url = new URL(request.url)
  const code = url.searchParams.get('code')
  const next = url.searchParams.get('next') ?? '/inicio'
  const destino = next.startsWith('/') ? next : '/inicio'
  if (code) {
    const supabase = await createClient()
    const { error } = await supabase.auth.exchangeCodeForSession(code)
    if (!error) return NextResponse.redirect(new URL(destino, url.origin))
  }
  return NextResponse.redirect(new URL('/login?erro=link', url.origin))
}
