import { createServerClient } from '@supabase/ssr'
import { NextResponse, type NextRequest } from 'next/server'

// Páginas abertas sem login (portfólio, login, recuperação de senha e a imagem
// de prévia usada pelo WhatsApp/LinkedIn ao compartilhar o link)
const PUBLICAS = ['/', '/login', '/esqueci-senha', '/auth/callback', '/opengraph-image', '/robots.txt']

// Renova a sessão, exige login e força a troca da senha provisória
export async function updateSession(request: NextRequest) {
  // Link do e-mail que caiu na página inicial (quando o Supabase usa a Site URL):
  // encaminha o código de uso único para /auth/callback, que abre a redefinição de senha
  const codigo = request.nextUrl.searchParams.get('code')
  if (codigo && request.nextUrl.pathname === '/') {
    const url = request.nextUrl.clone()
    url.pathname = '/auth/callback'
    url.search = `?code=${encodeURIComponent(codigo)}&next=/redefinir-senha`
    return NextResponse.redirect(url)
  }

  let response = NextResponse.next({ request })

  const supabase = createServerClient(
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
  // Ao redirecionar, leva junto os cookies de sessão renovados (senão o login "cai")
  const redirecionar = (destino: string) => {
    const url = request.nextUrl.clone()
    url.pathname = destino
    url.search = ''
    const r = NextResponse.redirect(url)
    response.cookies.getAll().forEach((c) => r.cookies.set(c))
    return r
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
