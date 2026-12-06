'use client'
import { useMemo, useState } from 'react'
import { SetorCard, type SetorInfo } from '@/components/painel/SetorCard'

const QUADS = ['Contratar', 'Compensar folgas', 'Rever processos', 'Repor vagas', 'Sob controle'] as const
type Quad = (typeof QUADS)[number]
const acao = (q: string) => q === 'Contratar' || q === 'Compensar folgas' || q === 'Rever processos'
const cor = (q: string) => (q === 'Rever processos' ? '#60A5FA' : acao(q) ? 'var(--cor-laranja)' : 'var(--cor-neutro)')
const f1 = (v: number) => v.toLocaleString('pt-BR', { maximumFractionDigits: 1 })

// Matriz contratar × compensar clicável: ponto abre o setor; quadrante filtra a lista
export function MatrizInterativa({ setores, media, limite, valorHora, podeDecidir, hoje, quadInicial }: {
  setores: SetorInfo[]; media: number; limite: number; valorHora: number; podeDecidir: boolean; hoje: string; quadInicial: Quad
}) {
  const [quad, setQuad] = useState<Quad>(quadInicial)
  const [sel, setSel] = useState<number | null>(null)
  const [hover, setHover] = useState<number | null>(null)

  const L = 760, A = 360, M = { t: 24, r: 20, b: 44, l: 56 }
  const maxX = Math.max(limite * 2, ...setores.map((p) => p.defasagem)) * 1.08
  const maxY = Math.max(media * 2, ...setores.map((p) => p.hp)) * 1.08
  const w = L - M.l - M.r, h = A - M.t - M.b
  const x = (v: number) => M.l + (v / maxX) * w
  const y = (v: number) => M.t + h - (v / maxY) * h
  const maxT = Math.max(...setores.map((p) => p.horas), 1)
  const raio = (p: SetorInfo) => 4 + 6 * Math.sqrt(p.horas / maxT)

  const cont = useMemo(() => Object.fromEntries(QUADS.map((q) => [q, setores.filter((s) => s.quadrante === q).length])) as Record<Quad, number>, [setores])
  const lista = setores.filter((s) => s.quadrante === quad).sort((a, b) => b.horas - a.horas)
  const atual = setores.find((s) => s.id === sel) ?? null
  const dica = setores.find((s) => s.id === hover) ?? null
  const rotular = [...setores].filter((p) => acao(p.quadrante)).sort((a, b) => b.hp - a.hp).slice(0, 5).map((p) => p.id)
  const escolherQuad = (q: Quad) => { setQuad(q); setSel(null) }
  const escolherPonto = (s: SetorInfo) => { setSel(s.id === sel ? null : s.id); setQuad(s.quadrante as Quad) }
  // Rótulos de quadrante clicáveis dentro do gráfico
  const qBox: Record<Quad, { x: number; y: number; anchor: 'start' | 'end' }> = {
    'Compensar folgas': { x: M.l + 6, y: M.t + 16, anchor: 'start' }, Contratar: { x: L - M.r - 6, y: M.t + 16, anchor: 'end' },
    'Rever processos': { x: M.l + 6, y: M.t + 32, anchor: 'start' },
    'Sob controle': { x: M.l + 6, y: M.t + h - 8, anchor: 'start' }, 'Repor vagas': { x: L - M.r - 6, y: M.t + h - 8, anchor: 'end' },
  }

  return (
    <div className="grid gap-6">
      <div role="group" aria-label="Quadrante" className="flex flex-wrap gap-2">
        {QUADS.map((q) => (
          <button key={q} onClick={() => escolherQuad(q)} aria-pressed={q === quad}
            className={`min-h-10 rounded-lg border px-4 text-sm font-semibold ${q === quad ? 'border-laranja bg-laranja text-black' : 'border-borda text-suave hover:border-laranja hover:text-texto'}`}>
            {q} ({cont[q]})
          </button>
        ))}
      </div>

      <div className="grid items-start gap-5 xl:grid-cols-[1.5fr_1fr]">
        <figure className="relative rounded-2xl border border-borda bg-superficie p-4">
          <svg viewBox={`0 0 ${L} ${A}`} className="h-auto w-full" role="img" aria-label="Matriz de setores: defasagem de quadro por banco de horas por pessoa. Clique num ponto para ver o setor.">
            <rect x={x(limite)} y={M.t} width={L - M.r - x(limite)} height={y(media) - M.t} fill="var(--cor-laranja)" opacity={quad === 'Contratar' ? 0.14 : 0.06} />
            <rect x={M.l} y={M.t} width={x(limite) - M.l} height={y(media) - M.t} fill="var(--cor-laranja)" opacity={quad === 'Compensar folgas' || quad === 'Rever processos' ? 0.12 : 0.035} />
            <rect x={x(limite)} y={y(media)} width={L - M.r - x(limite)} height={M.t + h - y(media)} fill="#FFFFFF" opacity={quad === 'Repor vagas' ? 0.05 : 0} />
            <rect x={M.l} y={y(media)} width={x(limite) - M.l} height={M.t + h - y(media)} fill="#FFFFFF" opacity={quad === 'Sob controle' ? 0.05 : 0} />
            <line x1={x(limite)} x2={x(limite)} y1={M.t} y2={M.t + h} stroke="var(--cor-neutro)" strokeDasharray="4 4" />
            <line x1={M.l} x2={L - M.r} y1={y(media)} y2={y(media)} stroke="var(--cor-neutro)" strokeDasharray="4 4" />
            <line x1={M.l} x2={L - M.r} y1={M.t + h} y2={M.t + h} stroke="var(--cor-borda)" />
            <line x1={M.l} x2={M.l} y1={M.t} y2={M.t + h} stroke="var(--cor-borda)" />
            {QUADS.map((q) => (
              <text key={q} x={qBox[q].x} y={qBox[q].y} textAnchor={qBox[q].anchor} fontSize={acao(q) ? 12 : 11} fontWeight={q === quad ? 800 : acao(q) ? 700 : 500}
                fill={q === quad ? '#FFFFFF' : q === 'Rever processos' ? '#93C5FD' : acao(q) ? 'var(--cor-laranja)' : 'var(--cor-texto-suave)'} style={{ cursor: 'pointer', textDecoration: q === quad ? 'underline' : 'none' }}
                onClick={() => escolherQuad(q)} role="button" tabIndex={0} aria-label={`Filtrar: ${q}`}
                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); escolherQuad(q) } }}>
                {q === 'Rever processos' ? 'REVER PROCESSOS (ADM.)' : q.toUpperCase()}
              </text>
            ))}
            {[0, 0.5, 1].map((f) => <text key={'x' + f} x={x(maxX * f)} y={A - 22} textAnchor="middle" fontSize="11" fill="var(--cor-texto-suave)">{Math.round(maxX * f * 100)}%</text>)}
            {[0, 0.5, 1].map((f) => <text key={'y' + f} x={M.l - 8} y={y(maxY * f) + 4} textAnchor="end" fontSize="11" fill="var(--cor-texto-suave)">{Math.round(maxY * f)} h</text>)}
            <text x={M.l + w / 2} y={A - 4} textAnchor="middle" fontSize="11" fill="var(--cor-texto-suave)">Defasagem do quadro (vagas ÷ limite)</text>
            <text transform={`translate(14 ${M.t + h / 2}) rotate(-90)`} textAnchor="middle" fontSize="11" fill="var(--cor-texto-suave)">Banco por pessoa</text>
            {/* Pontos: os do quadrante filtrado e o selecionado em destaque; o resto apagado */}
            {[...setores].sort((a, b) => (a.id === sel ? 1 : b.id === sel ? -1 : 0)).map((p) => {
              const noFoco = sel ? p.id === sel : p.quadrante === quad
              const on = p.id === sel
              return (
                <circle key={p.id} cx={x(p.defasagem)} cy={y(p.hp)} r={raio(p) + (on ? 3 : 0)}
                  fill={cor(p.quadrante)} fillOpacity={noFoco ? 0.95 : 0.18}
                  stroke={on ? '#FFFFFF' : 'var(--cor-superficie)'} strokeWidth={on ? 3 : 2} style={{ cursor: 'pointer' }}
                  tabIndex={0} role="button" aria-label={`${p.nome}: ${p.quadrante}, defasagem ${f1(p.defasagem * 100)}%, ${f1(p.hp)} h por pessoa`} aria-pressed={on}
                  onClick={() => escolherPonto(p)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); escolherPonto(p) } }}
                  onMouseEnter={() => setHover(p.id)} onMouseLeave={() => setHover(null)} onFocus={() => setHover(p.id)} onBlur={() => setHover(null)} />
              )
            })}
            {setores.filter((p) => (sel ? p.id === sel : rotular.includes(p.id))).map((p) => (
              <text key={'l' + p.id} x={x(p.defasagem) + raio(p) + 6} y={y(p.hp) + 4} fontSize="11" fontWeight={p.id === sel ? 700 : 400} fill="var(--cor-texto)" pointerEvents="none">{p.nome}</text>
            ))}
          </svg>
          {dica && (
            <div role="tooltip" className="pointer-events-none absolute z-10 w-64 rounded-xl border border-borda bg-fundo/95 p-3 text-xs shadow-xl"
              style={{ left: `${Math.min(70, (x(dica.defasagem) / L) * 100)}%`, top: `${Math.max(2, (y(dica.hp) / A) * 100 - 30)}%` }}>
              <p className="font-bold text-texto">{dica.nome}</p>
              <p className={dica.quadrante === 'Rever processos' ? 'text-[#93C5FD]' : 'text-laranja'}>{dica.quadrante}</p>
              <p className="mt-1 text-suave">Defasagem {f1(dica.defasagem * 100)}% · {dica.vagas} vaga(s)</p>
              <p className="text-suave">{f1(dica.hp)} h por pessoa · {Math.round(dica.horas).toLocaleString('pt-BR')} h no total</p>
              <p className="mt-1 text-neutro">Clique para abrir o setor</p>
            </div>
          )}
          <figcaption className="mt-1 text-xs text-suave">
            Clique num ponto para abrir o setor ou no nome de um quadrante para filtrar. Linhas tracejadas: defasagem de {Math.round(limite * 100)}% e média de {f1(media)} h por pessoa. Tamanho do ponto = horas totais do setor.
          </figcaption>
        </figure>

        <aside aria-live="polite" className="grid content-start gap-3">
          {atual ? (
            <>
              <div className="flex items-center justify-between"><p className="text-xs font-semibold uppercase tracking-[0.14em] text-laranja">Setor selecionado</p>
                <button onClick={() => setSel(null)} className="rounded-lg border border-borda px-3 py-1 text-xs hover:border-laranja">Fechar</button></div>
              <SetorCard key={atual.id} s={atual} media={media} valorHora={valorHora} podeDecidir={podeDecidir} hoje={hoje} abertoInicial destaque />
            </>
          ) : (
            <div className="rounded-2xl border border-dashed border-borda p-6 text-sm text-suave">
              <p className="font-semibold text-texto">Clique num ponto do gráfico</p>
              <p className="mt-1">{quad === 'Contratar' || quad === 'Repor vagas' ? 'O setor abre aqui com as funções que têm vagas abertas, a simulação “E se contratarmos?” e o botão para comunicar o RH.' : 'O setor abre aqui com os maiores bancos, a simulação “E se compensarmos?” e o botão para comunicar o gestor.'}</p>
            </div>
          )}
        </aside>
      </div>

      <section aria-labelledby="t-lista" className="rounded-2xl border border-borda bg-superficie p-5">
        <h2 id="t-lista" className="mb-4 text-lg font-bold">Setores para {quad.toLowerCase()} · {lista.length}</h2>
        <div className="grid items-start gap-3 md:grid-cols-2 xl:grid-cols-3">
          {lista.map((s) => (
            <SetorCard key={`${quad}-${s.id}`} s={s} media={media} valorHora={valorHora} podeDecidir={podeDecidir} hoje={hoje} destaque={s.id === sel} />
          ))}
          {lista.length === 0 && <p className="text-sm text-suave">Nenhum setor neste quadrante.</p>}
        </div>
      </section>
    </div>
  )
}
