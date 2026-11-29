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
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll: (toSet) => {
          toSet.forEach(({ name, value }) => request.cookies.set(name, value))
          response = NextResponse.next({ request })
          toSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options))
        },
      },
    }
  )

  const {
    data: { user },
  } = await supabase.auth.getUser()
  const path = request.nextUrl.pathname
  const redirecionar = (destino: string) => {
    const url = request.nextUrl.clone()
    url.pathname = destino
    url.search = ''
    return NextResponse.redirect(url)
  }

  if (!user) {
    return PUBLICAS.includes(path) ? response : redirecionar('/login')
  }

  const { data: perfil } = await supabase.from('perfis').select('deve_trocar_senha').eq('id', user.id).single()
  const deveTrocar = perfil?.deve_trocar_senha ?? true

  if (path === '/auth/callback' || path === '/redefinir-senha' || path === '/') return response
  if (deveTrocar && path !== '/trocar-senha') return redirecionar('/trocar-senha')
  if (!deveTrocar && (path === '/trocar-senha' || path === '/login' || path === '/esqueci-senha')) return redirecionar('/inicio')

  return response
}
