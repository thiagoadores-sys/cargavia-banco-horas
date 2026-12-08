'use client'
import Link from 'next/link'
import { usePathname, useSearchParams } from 'next/navigation'
import { useEffect, useState } from 'react'
import { I, grupos, type Item } from '@/components/Sidebar'

// Atalhos da barra inferior no celular, por perfil (o resto fica em "Mais")
const ATALHOS: Record<string, string[]> = {
  gestor: ['/gestor', '/gestor/decisoes', '/acoes', '/gestor/folgas'],
  rh: ['/rh/folgas', '/rh/vagas', '/importacao', '/painel'],
  padrao: ['/painel', '/painel/matriz', '/decisoes', '/acoes'],
}
const CURTO: Record<string, string> = {
  '/painel': 'Meta', '/painel/matriz': 'Matriz', '/decisoes': 'Decisões', '/acoes': 'Ações', '/gestor': 'Equipe',
  '/gestor/decisoes': 'Decisões', '/gestor/folgas': 'Folgas', '/rh/folgas': 'Folgas', '/rh/vagas': 'Vagas', '/importacao': 'Importar',
}

function Icone({ d, on }: { d: string; on?: boolean }) {
  return <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke={on ? 'var(--cor-laranja)' : 'currentColor'} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>
}

// Navegação do celular: barra fixa embaixo + menu completo em tela cheia
export function MenuMobile({ papel, admin, notif, nome, perfilTxt, sair }: { papel: string; admin: boolean; notif: number; nome: string; perfilTxt: string; sair: React.ReactNode }) {
  const [aberto, setAberto] = useState(false)
  const path = usePathname()
  const sp = useSearchParams()
  useEffect(() => { setAberto(false) }, [path, sp])
  useEffect(() => { document.body.style.overflow = aberto ? 'hidden' : ''; return () => { document.body.style.overflow = '' } }, [aberto])
  const manter = new URLSearchParams()
  for (const k of ['semana', 'unidade', 'diretoria', 'setor']) { const v = sp.get(k); if (v) manter.set(k, v) }
  const qs = manter.toString() ? `?${manter}` : ''
  const gs = grupos(papel, admin, notif)
  const todos = gs.flatMap((g) => g.itens)
  const atalhos = (ATALHOS[papel] ?? ATALHOS.padrao).map((h) => todos.find((i) => i.href === h)).filter(Boolean) as Item[]
  const ativo = (h: string) => path === h || (!['/painel', '/gestor'].includes(h) && path.startsWith(h + '/'))
  const href = (it: Item) => (it.filtros ? it.href + qs : it.href)

  return (
    <>
      <nav aria-label="Atalhos" className="nao-imprimir fixed inset-x-0 bottom-0 z-40 border-t border-borda bg-[#111113]/95 pb-[env(safe-area-inset-bottom)] backdrop-blur lg:hidden">
        <ul className="grid grid-cols-5">
          {atalhos.map((it) => (
            <li key={it.href}>
              <Link href={href(it)} aria-current={ativo(it.href) ? 'page' : undefined}
                className={`flex min-h-14 flex-col items-center justify-center gap-0.5 text-[11px] ${ativo(it.href) ? 'font-semibold text-white' : 'text-[#A1A1AA]'}`}>
                <Icone d={I[it.icone]} on={ativo(it.href)} />{CURTO[it.href] ?? it.rotulo}
              </Link>
            </li>
          ))}
          <li>
            <button type="button" onClick={() => setAberto(true)} aria-expanded={aberto} aria-controls="menu-mobile"
              className="relative flex min-h-14 w-full flex-col items-center justify-center gap-0.5 text-[11px] text-[#A1A1AA]">
              <Icone d={I.mais} />Mais
              {notif > 0 && <span className="absolute right-[22%] top-1.5 h-2.5 w-2.5 rounded-full bg-laranja" aria-label={`${notif} notificações`} />}
            </button>
          </li>
        </ul>
      </nav>

      {aberto && (
        <div id="menu-mobile" role="dialog" aria-modal="true" aria-label="Menu" className="fixed inset-0 z-50 flex flex-col bg-fundo lg:hidden">
          <div className="flex items-center justify-between border-b border-borda px-4 py-3">
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold">{nome}</p>
              <p className="text-xs text-suave">{perfilTxt}</p>
            </div>
            <button type="button" onClick={() => setAberto(false)} aria-label="Fechar menu" className="flex h-11 w-11 items-center justify-center rounded-lg border border-borda text-lg">✕</button>
          </div>
          <nav aria-label="Menu principal" className="flex-1 overflow-y-auto px-3 py-4">
            {gs.map((g) => (
              <div key={g.titulo} className="mb-5">
                <p className="px-3 pb-2 text-[11px] font-semibold uppercase tracking-[0.16em] text-neutro">{g.titulo}</p>
                <ul className="grid grid-cols-2 gap-2">
                  {g.itens.map((it) => (
                    <li key={it.href + it.rotulo}>
                      <Link href={href(it)} aria-current={ativo(it.href) ? 'page' : undefined}
                        className={`flex min-h-16 items-center gap-2 rounded-xl border px-3 text-sm ${ativo(it.href) ? 'border-laranja bg-[#1E1A17] font-semibold' : 'border-borda bg-superficie'}`}>
                        <Icone d={I[it.icone]} on={ativo(it.href)} /><span className="leading-tight">{it.rotulo}</span>
                        {!!it.badge && <span className="ml-auto flex h-5 min-w-5 items-center justify-center rounded-full bg-laranja px-1 text-[11px] font-bold text-black">{it.badge}</span>}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </nav>
          <div className="border-t border-borda p-4 pb-[calc(1rem+env(safe-area-inset-bottom))]">{sair}</div>
        </div>
      )}
    </>
  )
}
