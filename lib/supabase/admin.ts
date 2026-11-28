import { createClient } from '@supabase/supabase-js'

// Cliente com a CHAVE SECRETA: ignora o RLS. Use SOMENTE em Server Actions,
// depois de conferir quem está pedindo. Nunca importe em componente 'use client'.
export function createAdminClient() {
  if (typeof window !== 'undefined') throw new Error('createAdminClient só pode rodar no servidor')
  const key = process.env.SUPABASE_SECRET_KEY
  if (!key) throw new Error('SUPABASE_SECRET_KEY não configurada')
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, key, {
    auth: { autoRefreshToken: false, persistSession: false },
  })
}
