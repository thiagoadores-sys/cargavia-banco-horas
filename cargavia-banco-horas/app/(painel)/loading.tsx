// Aparece na hora ao trocar de tela, enquanto os dados chegam
export default function Carregando() {
  const bloco = 'animate-pulse rounded-2xl border border-borda bg-superficie'
  return (
    <div role="status" aria-label="Carregando" className="space-y-5">
      <div className="space-y-2">
        <div className="h-3 w-40 animate-pulse rounded bg-superficie-2" />
        <div className="h-8 w-3/4 max-w-xl animate-pulse rounded bg-superficie-2" />
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => <div key={i} className={`${bloco} h-24`} />)}
      </div>
      <div className={`${bloco} h-72`} />
      <div className={`${bloco} h-48`} />
      <span className="sr-only">Carregando…</span>
    </div>
  )
}
