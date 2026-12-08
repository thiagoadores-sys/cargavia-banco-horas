'use client'
import Link from 'next/link'
import { usePathname, useSearchParams } from 'next/navigation'
import { useEffect, useState } from 'react'
import { I, grupos, type Item } from '@/components/Sidebar'

// Celular: botão de menu (três listras) que abre o menu deslizante pela esquerda
export function MenuMobile({ papel, admin, notif, nome, perfilTxt, sair }: { papel: string; admin: boolean; notif: number; nome: string; perfilTxt: string; sair: React.ReactNode }) {
  const [aberto, setAberto] = useState(false)
  const path = usePathname()
  const sp = useSearchParams()
  useEffect(() => { setAberto(false) }, [path, sp])
  useEffect(() => {
    document.body.style.overflow = aberto ? 'hidden' : ''
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setAberto(false) }
    window.addEventListener('keydown', esc)
    return () => { document.body.style.overflow = ''; window.removeEventListener('keydown', esc) }
  }, [aberto])
  const manter = new URLSearchParams()
  for (const k of ['semana', 'unidade', 'diretoria', 'setor']) { const v = sp.get(k); if (v) manter.set(k, v) }
  const qs = manter.toString() ? `?${manter}` : ''
  const gs = grupos(papel, admin, notif)
  const ativo = (h: string) => path === h || (!['/painel', '/gestor'].includes(h) && path.startsWith(h + '/'))
  const href = (it: Item) => (it.filtros ? it.href + qs : it.href)

  return (
    <>
      <button type="button" onClick={() => setAberto(true)} aria-expanded={aberto} aria-controls="menu-lateral" aria-label="Abrir menu"
        className="flex h-10 w-10 shrink-0 flex-col items-center justify-center gap-[5px] rounded-lg border border-borda">
        <span className="h-0.5 w-5 rounded bg-texto" /><span className="h-0.5 w-5 rounded bg-texto" /><span className="h-0.5 w-5 rounded bg-texto" />
      </button>

      {/* Fundo escurecido: toque fora fecha */}
      <div aria-hidden="true" onClick={() => setAberto(false)}
        className={`fixed inset-0 z-40 bg-black/60 transition-opacity duration-300 lg:hidden ${aberto ? 'opacity-100' : 'pointer-events-none opacity-0'}`} />

      <div id="menu-lateral" role="dialog" aria-modal="true" aria-label="Menu" aria-hidden={!aberto} inert={!aberto ? true : undefined}
        className={`fixed inset-y-0 left-0 z-50 flex w-[84%] max-w-[320px] flex-col border-r border-borda bg-[#111113] shadow-2xl transition-transform duration-300 ease-out lg:hidden ${aberto ? 'translate-x-0' : '-translate-x-full'}`}>
        <div className="flex items-center justify-between gap-2 border-b border-borda px-4 py-3">
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold">{nome}</p>
            <p className="text-xs text-suave">{perfilTxt}</p>
          </div>
          <button type="button" onClick={() => setAberto(false)} aria-label="Fechar menu" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-borda">✕</button>
        </div>
        <nav aria-label="Menu principal" className="flex-1 overflow-y-auto px-2 py-3">
          {gs.map((g) => (
            <div key={g.titulo} className="mb-4">
              <p className="px-3 pb-1.5 text-[10px] font-semibold uppercase tracking-[0.16em] text-neutro">{g.titulo}</p>
              {g.itens.map((it) => {
                const on = ativo(it.href)
                return (
                  <Link key={it.href + it.rotulo} href={href(it)} aria-current={on ? 'page' : undefined} onClick={() => setAberto(false)}
                    className={`flex min-h-12 items-center gap-3 rounded-lg px-3 text-[15px] ${on ? 'bg-[#1E1A17] font-semibold text-white' : 'text-[#C4C4CC] active:bg-superficie-2'}`}>
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke={on ? 'var(--cor-laranja)' : 'currentColor'} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={I[it.icone]} /></svg>
                    {it.rotulo}
                    {!!it.badge && <span className="ml-auto flex h-5 min-w-5 items-center justify-center rounded-full bg-laranja px-1 text-[11px] font-bold text-black">{it.badge}</span>}
                  </Link>
                )
              })}
            </div>
          ))}
        </nav>
        <div className="border-t border-borda p-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">{sair}</div>
      </div>
    </>
  )
}
