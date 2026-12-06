import { ROTEIRO, STATUS_ACAO, progresso, type PlanoProcessos } from '@/lib/processos'
import { dataCurta } from '@/lib/fluxo'

// Leitura do plano de revisão (Presidência e gestor)
export function PlanoProcessosVisao({ p }: { p: PlanoProcessos }) {
  const prog = progresso(p)
  const problemas = ROTEIRO.map((r, i) => ({ r, d: p.diagnostico[i] })).filter((x) => x.d?.problema)
  return (
    <div className="mt-5 grid gap-4 rounded-xl border border-[#60A5FA]/40 bg-[#60A5FA]/5 p-4 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs font-bold uppercase tracking-wider text-[#93C5FD]">Plano de revisão do gestor</p>
        <p className="text-xs text-suave">{p.enviado_em ? `Enviado em ${dataCurta(p.enviado_em.slice(0, 10))}` : 'Rascunho'}{p.atualizado_em ? ` · atualizado em ${dataCurta(p.atualizado_em.slice(0, 10))}` : ''}</p>
      </div>
      <div className="grid gap-2 sm:grid-cols-3">
        {[['Andamento', `${prog.feitas} de ${prog.total} ações`], ['Horas/mês evitadas (estimativa)', `${prog.horas.toLocaleString('pt-BR')} h`], ['Meta', `−${p.meta_pct}% até ${p.reavaliacao ? dataCurta(p.reavaliacao) : '—'}`]].map(([t, v]) => (
          <div key={t} className="rounded-lg bg-superficie-2 p-2"><p className="text-[11px] text-suave">{t}</p><p className="font-bold">{v}</p></div>
        ))}
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-superficie-2" role="progressbar" aria-valuenow={Math.round(prog.pct * 100)} aria-valuemin={0} aria-valuemax={100} aria-label="Ações concluídas">
        <div className="h-full bg-bom" style={{ width: `${prog.pct * 100}%` }} />
      </div>
      <div>
        <p className="mb-1 font-semibold">Problemas encontrados ({problemas.length} de 6 pontos)</p>
        {problemas.length === 0 ? <p className="text-suave">Nenhum ponto com problema.</p> : (
          <ul className="grid gap-1">{problemas.map(({ r, d }) => <li key={r.id}><strong>{r.titulo}:</strong> <span className="text-suave">{d.obs || 'sem descrição'}</span></li>)}</ul>
        )}
      </div>
      <div>
        <p className="mb-1 font-semibold">Ações</p>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="text-left text-suave"><tr><th className="py-1 pr-2">O quê</th><th className="pr-2">Tipo</th><th className="pr-2">Responsável</th><th className="pr-2">Prazo</th><th className="pr-2">h/mês</th><th>Andamento</th></tr></thead>
            <tbody>{p.acoes.map((a, i) => (
              <tr key={i} className="border-t border-borda">
                <td className="py-1 pr-2">{a.o_que}</td><td className="pr-2">{a.tipo}</td><td className="pr-2">{a.responsavel}</td><td className="pr-2">{a.prazo ? dataCurta(a.prazo) : '—'}</td>
                <td className="pr-2">{a.horas_mes || '—'}</td><td className={a.status === 'feito' ? 'text-bom' : a.status === 'andamento' ? 'text-alerta' : 'text-suave'}>{STATUS_ACAO[a.status]}</td>
              </tr>))}</tbody>
          </table>
        </div>
      </div>
      {p.redistribuicao && <p><strong>Redistribuição:</strong> {p.redistribuicao}</p>}
      {(p.apoio.length > 0 || p.apoio_obs) && <p><strong>Apoio necessário:</strong> {p.apoio.join(', ')}{p.apoio_obs ? ` · ${p.apoio_obs}` : ''}</p>}
    </div>
  )
}
