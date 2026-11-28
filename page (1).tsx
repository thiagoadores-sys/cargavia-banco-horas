import type { Metadata } from 'next'
import Link from 'next/link'
import { Logo } from '@/components/Logo'

export const metadata: Metadata = {
  title: 'Cargavia · Banco de Horas — case de portfólio',
  description: 'Painel de banco de horas que mede, prevê, simula e comunica decisões aos gestores. Empresa e dados fictícios.',
  robots: { index: true, follow: true },
}

const DESTAQUES = [
  ['Medir', 'Relógio da meta', 'Saldo, meta de redução e ritmo semanal por unidade.'],
  ['Decidir', 'Decisão em tempo real', 'A diretoria seleciona pessoas e o gestor recebe uma notificação na hora.'],
  ['Responder', 'Aceitar, propor ou recusar', 'O gestor pode recusar, desde que justifique (ex.: semana de Black Friday).'],
  ['Executar', 'Calendário de folgas', 'Vários dias, dia inteiro ou parcial, respeitando a escala (5x2, 6x1, 12x36, 12x72, 24x48).'],
  ['Conferir', 'Sem espelho de ponto', 'O gestor confirma a folga e o sistema confere com a base semanal do banco.'],
  ['Cobrar', 'Eficácia dos gestores', 'Cada decisão é medida no prazo. Se não funcionou, o gestor justifica.'],
]

export default function Case() {
  return (
    <main className="mx-auto flex min-h-screen max-w-6xl flex-col gap-16 px-6 py-12">
      <header className="flex items-center justify-between"><Logo size={36} /><Link href="/login" className="rounded-lg border border-borda px-4 py-2 text-sm font-semibold hover:border-laranja">Entrar</Link></header>
      <section className="grid items-center gap-10 lg:grid-cols-[1.3fr_1fr]">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.18em] text-laranja">Case de portfólio · empresa fictícia</p>
          <h1 className="mt-4 text-4xl font-bold leading-tight tracking-tight sm:text-5xl">Banco de horas que vira decisão, não só relatório.</h1>
          <p className="mt-5 text-lg text-suave">Painel para a diretoria de uma operação logística com 8 unidades e cerca de 2.000 pessoas. Mede, decide, comunica aos gestores e cobra a eficácia, com segurança por perfil.</p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link href="/login" className="rounded-xl bg-laranja px-6 py-3 font-bold text-black hover:bg-laranja-forte">Entrar com a conta demo</Link>
          </div>
          <p className="mt-3 text-sm text-suave">demo@cargavia.example · senha <span className="font-mono text-texto">Cargavia@2026</span></p>
        </div>
        <svg viewBox="0 0 220 220" className="mx-auto w-64" aria-hidden="true">
          <circle cx="110" cy="110" r="96" fill="none" stroke="#1C1C1F" strokeWidth="12" />
          <path d="M110 14 A96 96 0 0 1 201.3 80.3" fill="none" stroke="#FF7A1A" strokeWidth="12" />
          <path d="M203.6 88.1 A96 96 0 0 1 166.4 187.7" fill="none" stroke="#FF7A1A" strokeWidth="12" />
          <path d="M159.9 191.9 A96 96 0 0 1 60.1 191.9" fill="none" stroke="#F87171" strokeWidth="12" />
          <circle cx="110" cy="110" r="72" fill="none" stroke="#232327" strokeWidth="14" />
          <path d="M110 38 A72 72 0 1 1 41.5 132.2" fill="none" stroke="#FF7A1A" strokeWidth="14" strokeLinecap="round" />
          <circle cx="110" cy="110" r="6" fill="#fff" />
        </svg>
      </section>
      <section aria-labelledby="t-dest">
        <h2 id="t-dest" className="mb-5 text-2xl font-bold">O que tem de diferente</h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {DESTAQUES.map(([k, t, d]) => (
            <div key={t} className="rounded-2xl border border-borda bg-superficie p-5">
              <p className="text-xs font-bold text-laranja">{k}</p><p className="mt-1 text-lg font-bold">{t}</p><p className="mt-2 text-sm text-suave">{d}</p>
            </div>
          ))}
        </div>
      </section>
      <section className="grid gap-8 md:grid-cols-2">
        <div><h2 className="text-2xl font-bold">Por baixo</h2>
          <ul className="mt-3 list-disc space-y-1 pl-5 text-suave"><li>Next.js + TypeScript na Vercel</li><li>Supabase (Postgres + Auth): KPIs e fluxo calculados no banco</li><li>Segurança por perfil com Row Level Security</li><li>Diretoria, gestor e RH com telas próprias</li></ul></div>
        <div><h2 className="text-2xl font-bold">Decisões de design</h2>
          <ul className="mt-3 list-disc space-y-1 pl-5 text-suave"><li>Títulos que já dão a resposta</li><li>Preto e laranja; verde e vermelho só para status, sempre com seta e texto</li><li>Todo número com contexto: meta, semana anterior ou teto</li><li>Notificação no sistema em vez de e-mail</li></ul></div>
      </section>
      <footer className="border-t border-borda pt-6 text-sm text-neutro">[SEU NOME] · [SEU LINKEDIN] — Cargavia Logística é fictícia; todos os nomes e números são de demonstração.</footer>
    </main>
  )
}
