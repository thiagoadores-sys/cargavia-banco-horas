import Link from 'next/link'
import { createClient } from '@/lib/supabase/server'

// Diz em uma linha se os valores em reais vêm de dados reais ou estimados
export async function CoberturaDados() {
  const sb = await createClient()
  const { data } = await sb.rpc('f_cobertura_dados')
  const c = (data ?? {}) as { colaboradores?: number; com_remuneracao?: number; com_extrato?: number; regra_confirmada?: boolean }
  if (!c.colaboradores) return null
  const sal = Math.round(((c.com_remuneracao ?? 0) / c.colaboradores) * 100), ext = Math.round(((c.com_extrato ?? 0) / c.colaboradores) * 100)
  const ok = sal === 100 && c.regra_confirmada
  return (
    <p className={`mb-4 rounded-lg border px-3 py-2 text-xs ${ok ? 'border-bom/40 text-bom' : 'border-alerta/50 bg-alerta/5 text-alerta'}`}>
      {ok ? '✔' : '⚠'} Passivo com salário real de {sal}% dos colaboradores · vencimento pelo extrato em {ext}%
      {c.regra_confirmada ? '' : ' · regra da hora extra a confirmar'}
      {' · '}<Link href="/regras" className="underline">regras</Link>
    </p>
  )
}
