// Marca fictícia: rota estilizada em quadrado laranja (sem marcas de terceiros)
export function Logo({ size = 32 }: { size?: number }) {
  return (
    <span className="inline-flex items-center gap-2.5">
      <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" focusable="false">
        <rect width="32" height="32" rx="8" fill="var(--cor-laranja)" />
        <path d="M8 22c4 0 4-12 8-12s4 12 8 12" fill="none" stroke="#0b0b0c" strokeWidth="3" strokeLinecap="round" />
        <circle cx="8" cy="22" r="2.4" fill="#0b0b0c" />
        <circle cx="24" cy="22" r="2.4" fill="#0b0b0c" />
      </svg>
      <span className="leading-none">
        <span className="block text-base font-bold tracking-tight">Cargavia</span>
        <span className="block text-[10px] font-semibold uppercase tracking-[0.18em] text-suave">Logística</span>
      </span>
    </span>
  )
}
