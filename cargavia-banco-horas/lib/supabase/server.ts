import { createServerClient } from '@supabase/ssr'
import { cookies } from 'next/headers'

// Cliente com a sessão do usuário logado: o RLS do banco decide o que ele vê
export async function createClient() {
  const cookieStore = await cookies()
  return createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      cookies: {
        getAll: () => cookieStore.getAll(),
        setAll: (toSet) => {
          try {
            toSet.forEach(({ name, value, options }) => cookieStore.set(name, value, options))
          } catch {
            // chamado de Server Component: o middleware renova a sessão
          }
        },
      },
    }
  )
}
