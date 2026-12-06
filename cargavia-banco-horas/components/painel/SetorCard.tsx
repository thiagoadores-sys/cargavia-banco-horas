'use client'
import { useState, useTransition } from 'react'
import { enviarDecisoes, priorizarVagas, type Retorno } from '@/app/actions/extra'

type Pessoa = { id: number; nome: string; funcao: string; horas: number }
export type SetorInfo = {
  id: number; nome: string; quadrante: string; defasagem: number; vagas: number; limite: number; ocupado: number
  pessoas: number; horas: number; hp: number; ferias: number; topo: Pessoa[]
  // Vagas abertas por função (cadastro public.vagas)
  funcoes: { funcao: string; vagas: number; pessoas: number }[]
}
const ACAO: Record<string, string> = {
  Contratar: 'Vagas abertas e banco alto: o banco nasce da falta de gente. Priorizar a reposição antes de cobrar compensação.',
  'Compensar folgas': 'Quadro completo e banco alto: dá para programar folgas sem contratar.',
  'Repor vagas': 'Há vagas, mas o banco ainda está controlado. Repor antes que vire banco.',
  'Sob controle': 'Quadro e banco dentro do esperado. Só acompanhar.',
  'Rever processos': 'Setor administrativo com quadro completo e banco alto: o excesso costuma vir do processo, não da falta de gente. Antes de só compensar, revise o fluxo e redistribua as tarefas.',
}
const ROTEIRO = [
  'Mapear as atividades que mais geram hora extra',
  'Ver se tarefas críticas estão concentradas em poucas pessoas',
  'Escalonar picos de fechamento (mês, folha, faturamento)',
  'Cortar retrabalho e aprovações em excesso',
  'Automatizar tarefas manuais e repetitivas',
  'Redistribuir tarefas para quem tem menos banco',
]
const JORNADA = 8.8
const fh = (h: number) => `${Math.round(h).toLocaleString('pt-BR')} h`
const f1 = (h: number) => h.toLocaleString('pt-BR', { maximumFractionDigits: 1 })
const brl = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 })

// Simulação de COMPENSAR: calcula só com os colaboradores selecionados na lista
function SimCompensar({ s, media, valorHora, escolhidos }: { s: SetorInfo; media: number; valorHora: number; escolhidos: Pessoa[] }) {
  const zerar = Math.ceil(Math.max(0, ...escolhidos.map((p) => p.horas)) / JORNADA)
  const [dias, setDias] = useState(Math.max(1, Math.min(zerar || 1, 5)))
  const [semanas, setSemanas] = useState(4)
  if (!escolhidos.length) {
    return <div className="rounded-lg bg-superficie p-3 text-xs text-suave"><p className="text-sm font-semibold text-texto">E se compensarmos?</p><p className="mt-1">Marque na lista quem vai folgar para ver a simulação.</p></div>
  }
  const n = escolhidos.length
  const antes = escolhidos.reduce((t, p) => t + p.horas, 0)
  const comp = escolhidos.reduce((t, p) => t + Math.min(p.horas, dias * JORNADA), 0)
  const zerados = escolhidos.filter((p) => p.horas <= dias * JORNADA).length
  const novoHpSetor = (s.horas - comp) / Math.max(1, s.pessoas)
  const sai = novoHpSetor <= media
  const porSemana = Math.ceil((n * dias) / semanas)
  const carga = porSemana / Math.max(1, s.pessoas)
  return (
    <div className="rounded-lg bg-superficie p-3">
      <p className="text-sm font-semibold">E se compensarmos? <span className="font-normal text-suave">· {n} colaborador(es) selecionado(s)</span></p>
      <div className="mt-2 grid gap-2 text-xs">
        <label className="flex items-center justify-between gap-2">Folgas por pessoa
          <span className="flex items-center gap-2">
            <button aria-label="Um dia a menos" onClick={() => setDias(Math.max(1, dias - 1))} className="h-8 w-8 rounded border border-borda">−</button>
            <span className="w-16 text-center text-sm font-bold" aria-live="polite">{dias} dia(s)</span>
            <button aria-label="Um dia a mais" onClick={() => setDias(Math.min(30, dias + 1))} className="h-8 w-8 rounded border border-borda">+</button>
          </span>
        </label>
        <label className="flex items-center justify-between gap-2">Em
          <span className="flex items-center gap-2">
            <button aria-label="Uma semana a menos" onClick={() => setSemanas(Math.max(1, semanas - 1))} className="h-8 w-8 rounded border border-borda">−</button>
            <span className="w-16 text-center text-sm font-bold" aria-live="polite">{semanas} sem.</span>
            <button aria-label="Uma semana a mais" onClick={() => setSemanas(Math.min(12, semanas + 1))} className="h-8 w-8 rounded border border-borda">+</button>
          </span>
        </label>
      </div>
      <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
        <div className="rounded bg-superficie-2 p-2"><p className="text-suave">Banco dos selecionados</p><p className="text-sm font-bold">{fh(antes)} → {fh(antes - comp)}</p></div>
        <div className="rounded bg-superficie-2 p-2"><p className="text-suave">Zeram o banco</p><p className="text-sm font-bold">{zerados} de {n}</p></div>
        <div className={`rounded p-2 ${sai ? 'bg-bom/10' : 'bg-superficie-2'}`}><p className="text-suave">Média do setor por pessoa</p><p className={`text-sm font-bold ${sai ? 'text-bom' : ''}`}>{f1(s.hp)} → {f1(novoHpSetor)} h</p></div>
        <div className="rounded bg-superficie-2 p-2"><p className="text-suave">Folgas por semana</p><p className="text-sm font-bold">{porSemana} ({Math.round(carga * 100)}% da equipe fora)</p></div>
        <div className="col-span-2 rounded bg-superficie-2 p-2"><p className="text-suave">Horas compensadas · passivo evitado</p><p className="text-sm font-bold">{fh(comp)} · {brl(comp * valorHora)}</p></div>
      </div>
      <p className="mt-2 text-xs text-suave">
        {zerados < n ? `Para zerar todos os selecionados são ${zerar} dia(s) de folga para quem tem mais banco. ` : '✔ Todos os selecionados zeram o banco. '}
        {sai ? '✔ O setor volta para a média e sai do quadrante.' : `O setor ainda fica acima da média (${f1(media)} h por pessoa).`}
        {carga > 0.2 ? ' ⚠ Mais de 20% da equipe fora por semana: confirme a cobertura dos turnos.' : ''}
      </p>
    </div>
  )
}

// Contratar / Repor vagas: marca as funções (sem nomes de colaboradores), simula com as vagas
// marcadas e comunica o RH. As quantidades vêm do quadro: cada função entra com todas as vagas abertas.
function Contratar({ s, media, podeDecidir, hoje }: { s: SetorInfo; media: number; podeDecidir: boolean; hoje: string }) {
  const comVaga = s.funcoes.filter((f) => f.vagas > 0)
  // Quantas vagas de cada função entram na simulação (0 = função desmarcada; máximo = vagas abertas)
  const [qtd, setQtd] = useState<Record<string, number>>(Object.fromEntries(comVaga.map((f) => [f.funcao, f.vagas])))
  const [prazo, setPrazo] = useState(new Date(new Date(hoje + 'T12:00:00').getTime() + 21 * 864e5).toISOString().slice(0, 10))
  const [msg, setMsg] = useState(`Setor no quadrante "${s.quadrante}": banco de ${f1(s.hp)} h por pessoa com ${s.vagas} vaga(s) aberta(s). Priorizar a reposição.`)
  const [res, setRes] = useState<Retorno>(null)
  const [pend, iniciar] = useTransition()
  const escolhidas = comVaga.filter((f) => (qtd[f.funcao] ?? 0) > 0).map((f) => ({ ...f, quantidade: qtd[f.funcao] }))
  const n = escolhidas.reduce((a, f) => a + f.quantidade, 0)
  const ajustar = (funcao: string, v: number) => setQtd({ ...qtd, [funcao]: v })
  // Simulação: os contratados dividem o banco e absorvem parte das horas extras
  const novoHp = s.horas / Math.max(1, s.pessoas + n)
  const quedaSemana = n * Math.max(1, s.hp * 0.08)
  const semanas = n && s.hp > media ? Math.ceil(((s.hp - media) * s.pessoas) / quedaSemana) : 0
  const restam = Math.max(0, s.vagas - n)
  const defDepois = s.limite ? restam / s.limite : 0
  const enviar = () => iniciar(async () => {
    setRes(await priorizarVagas(s.id, escolhidas.map((f) => ({ funcao: f.funcao, quantidade: f.quantidade })), prazo, msg))
  })
  return (
    <>
      <fieldset>
        <legend className="mb-1 flex w-full items-center justify-between gap-2 text-xs font-semibold text-suave">
          <span>Funções com vagas abertas · marque para simular{podeDecidir ? ' e priorizar ao RH' : ''}</span>
          <span className="flex gap-2 font-normal">
            <button type="button" onClick={() => setQtd(Object.fromEntries(comVaga.map((f) => [f.funcao, f.vagas])))} className="underline">todas</button>
            <button type="button" onClick={() => setQtd({})} className="underline">nenhuma</button>
          </span>
        </legend>
        {comVaga.length === 0 && <p className="text-xs text-suave">Nenhuma vaga aberta no quadro deste setor.</p>}
        <div className="grid gap-1">
          {comVaga.map((f) => {
            const q = qtd[f.funcao] ?? 0
            return (
              <div key={f.funcao} className={`flex items-center gap-2 rounded px-2 py-1.5 text-xs ${q ? 'bg-laranja/10' : 'bg-superficie'}`}>
                <label className="flex flex-1 items-center gap-2">
                  <input type="checkbox" checked={q > 0} onChange={() => ajustar(f.funcao, q ? 0 : f.vagas)} className="accent-[var(--cor-laranja)]" />
                  <span className="flex-1"><strong>{f.funcao}</strong> <span className="text-suave">· {f.pessoas} no quadro · {f.vagas} aberta{f.vagas === 1 ? '' : 's'}</span></span>
                </label>
                {q > 0 ? (
                  <span className="flex items-center gap-1">
                    <button type="button" aria-label={`Uma vaga a menos de ${f.funcao}`} onClick={() => ajustar(f.funcao, Math.max(1, q - 1))} disabled={q <= 1} className="h-7 w-7 rounded border border-borda disabled:opacity-40">−</button>
                    <span className="w-12 text-center font-bold" aria-live="polite">{q} de {f.vagas}</span>
                    <button type="button" aria-label={`Uma vaga a mais de ${f.funcao}`} onClick={() => ajustar(f.funcao, Math.min(f.vagas, q + 1))} disabled={q >= f.vagas} className="h-7 w-7 rounded border border-borda disabled:opacity-40">+</button>
                  </span>
                ) : <strong className="text-suave">{f.vagas} vaga{f.vagas === 1 ? '' : 's'}</strong>}
              </div>
            )
          })}
        </div>
      </fieldset>

      <div className="rounded-lg bg-superficie p-3">
        <p className="text-sm font-semibold">E se contratarmos? <span className="font-normal text-suave">· {n} de {s.vagas} vaga(s) em {escolhidas.length} função(ões)</span></p>
        {n === 0 ? <p className="mt-1 text-xs text-suave">Marque na lista as funções que serão repostas para ver a simulação.</p> : (
          <>
            <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
              <div className="rounded bg-superficie-2 p-2"><p className="text-suave">Contratações</p><p className="text-sm font-bold">{n} pessoa(s)</p></div>
              <div className="rounded bg-superficie-2 p-2"><p className="text-suave">Vagas que continuam abertas</p><p className="text-sm font-bold">{restam} de {s.vagas}</p></div>
              <div className="rounded bg-superficie-2 p-2"><p className="text-suave">Banco por pessoa</p><p className="text-sm font-bold">{f1(s.hp)} → {f1(novoHp)} h</p></div>
              <div className="rounded bg-superficie-2 p-2"><p className="text-suave">Falta de pessoal</p><p className="text-sm font-bold">{(s.defasagem * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}% → {(defDepois * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%</p></div>
            </div>
            <p className="mt-2 text-xs text-suave">
              {semanas ? `Com as horas extras absorvidas, o setor volta para a média (${f1(media)} h por pessoa) em ~${semanas} semana(s). ` : ''}Estimativa simples, para conversa.
            </p>
          </>
        )}
      </div>

      {podeDecidir && (
        <div className="grid gap-2">
          <label className="flex items-center justify-between gap-2 text-xs">Prazo para o RH
            <input type="date" value={prazo} min={hoje} onChange={(e) => setPrazo(e.target.value)} className="rounded-lg border border-borda bg-fundo px-2 py-1.5" />
          </label>
          <textarea aria-label="Mensagem ao RH" rows={2} value={msg} onChange={(e) => setMsg(e.target.value)} className="rounded-lg border border-borda bg-fundo px-2 py-1.5 text-xs" />
          <button onClick={enviar} disabled={pend || n === 0} className="min-h-10 w-full rounded-lg bg-laranja px-4 text-sm font-bold text-black disabled:opacity-50">
            {pend ? 'Enviando…' : `Comunicar RH (${n} vaga${n === 1 ? '' : 's'})`}
          </button>
          {res?.ok && <p role="status" className="text-xs text-bom">✔ {res.ok}</p>}
          {res?.erro && <p role="alert" className="text-xs text-ruim">⚠ {res.erro}</p>}
        </div>
      )}
    </>
  )
}

// Setor administrativo com quadro completo e banco alto: rever processos e redistribuir tarefas
function RevisarProcessos({ s, media, valorHora, podeDecidir, hoje }: { s: SetorInfo; media: number; valorHora: number; podeDecidir: boolean; hoje: string }) {
  const [pct, setPct] = useState(30)
  const [itens, setItens] = useState<string[]>(ROTEIRO.slice(0, 4))
  const [prazo, setPrazo] = useState(new Date(new Date(hoje + 'T12:00:00').getTime() + 30 * 864e5).toISOString().slice(0, 10))
  const [res, setRes] = useState<Retorno>(null)
  const [pend, iniciar] = useTransition()
  const top5 = s.topo.slice(0, 5)
  const conc = s.horas ? top5.reduce((a, p) => a + p.horas, 0) / s.horas : 0
  const excesso = Math.max(0, s.horas - media * s.pessoas)
  const evitadas = excesso * (pct / 100)
  const enviar = () => iniciar(async () => {
    setRes(await enviarDecisoes([{ setor: s.id, colabs: top5.map((p) => p.id) }], {
      tipo: 'processos', titulo: 'Rever processos e redistribuir tarefas', meta: 10, prazo,
      descricao: `${ACAO['Rever processos']}\nPontos para revisar:\n${itens.map((i) => `• ${i}`).join('\n')}\nMeta: reduzir em ${pct}% o banco acima da média (≈ ${fh(evitadas)}).`,
    }))
  })
  return (
    <div className="grid gap-3 rounded-lg border border-[#60A5FA]/40 bg-[#60A5FA]/5 p-3">
      <p className="text-sm font-semibold text-[#93C5FD]">Rever processos e redistribuir tarefas</p>
      <div className="grid grid-cols-2 gap-2 text-xs">
        <div className="rounded bg-superficie p-2"><p className="text-suave">Concentração</p><p className="text-sm font-bold">{Math.round(conc * 100)}% do banco em {top5.length} pessoas</p></div>
        <div className="rounded bg-superficie p-2"><p className="text-suave">Acima da média do painel</p><p className="text-sm font-bold">{fh(excesso)}</p></div>
      </div>
      {conc >= 0.4 && <p className="text-xs text-alerta">⚠ Poucas pessoas concentram o banco: sinal de tarefa mal distribuída ou dependência de pessoas-chave.</p>}
      <fieldset>
        <legend className="mb-1 text-xs font-semibold text-suave">Roteiro de diagnóstico · marque o que entra no plano</legend>
        <div className="grid gap-1">
          {ROTEIRO.map((r) => (
            <label key={r} className="flex items-center gap-2 rounded bg-superficie px-2 py-1.5 text-xs">
              <input type="checkbox" checked={itens.includes(r)} onChange={() => setItens(itens.includes(r) ? itens.filter((x) => x !== r) : [...itens, r])} className="accent-[var(--cor-laranja)]" />{r}
            </label>
          ))}
        </div>
      </fieldset>
      <div className="rounded bg-superficie p-3">
        <p className="text-sm font-semibold">E se revisarmos o processo?</p>
        <label className="mt-2 flex items-center justify-between gap-2 text-xs">Parte do excesso que deixa de se formar
          <span className="flex items-center gap-2">
            <button type="button" aria-label="Menos 10%" onClick={() => setPct(Math.max(10, pct - 10))} className="h-8 w-8 rounded border border-borda">−</button>
            <span className="w-12 text-center text-sm font-bold" aria-live="polite">{pct}%</span>
            <button type="button" aria-label="Mais 10%" onClick={() => setPct(Math.min(60, pct + 10))} className="h-8 w-8 rounded border border-borda">+</button>
          </span>
        </label>
        <div className="mt-2 grid grid-cols-3 gap-2 text-xs">
          <div className="rounded bg-superficie-2 p-2"><p className="text-suave">Horas evitadas</p><p className="text-sm font-bold">{fh(evitadas)}</p></div>
          <div className="rounded bg-superficie-2 p-2"><p className="text-suave">Tempo devolvido</p><p className="text-sm font-bold">{f1(evitadas / Math.max(1, s.pessoas))} h por pessoa</p></div>
          <div className="rounded bg-superficie-2 p-2"><p className="text-suave">Passivo evitado</p><p className="text-sm font-bold">{brl(evitadas * valorHora)}</p></div>
        </div>
        <p className="mt-2 text-[11px] text-neutro">Estimativa para conversa: o ganho real depende do diagnóstico feito com a equipe.</p>
      </div>
      {podeDecidir && (
        <div className="grid gap-2">
          <label className="flex items-center justify-between gap-2 text-xs">Prazo para o plano
            <input type="date" value={prazo} min={hoje} onChange={(e) => setPrazo(e.target.value)} className="rounded-lg border border-borda bg-fundo px-2 py-1.5" />
          </label>
          <button onClick={enviar} disabled={pend || !itens.length} className="min-h-10 w-full rounded-lg bg-[#60A5FA] px-4 text-sm font-bold text-black disabled:opacity-50">{pend ? 'Enviando…' : 'Pedir plano de revisão ao gestor'}</button>
          {res?.ok && <p role="status" className="text-xs text-bom">✔ {res.ok}</p>}
          {res?.erro && <p role="alert" className="text-xs text-ruim">⚠ {res.erro}</p>}
        </div>
      )}
    </div>
  )
}

export function SetorCard({ s, media, valorHora = 0, podeDecidir, hoje, abertoInicial = false, destaque = false }: {
  s: SetorInfo; media: number; valorHora?: number; podeDecidir: boolean; hoje: string; abertoInicial?: boolean; destaque?: boolean
}) {
  const [aberto, setAberto] = useState(abertoInicial)
  const [sel, setSel] = useState<number[]>(s.topo.filter((p) => p.horas >= 100).map((p) => p.id))
  const [res, setRes] = useState<Retorno>(null)
  const [pend, iniciar] = useTransition()
  const processos = s.quadrante === 'Rever processos'
  const compensar = s.quadrante === 'Compensar folgas' || s.quadrante === 'Sob controle' || processos
  const prazo = new Date(new Date(hoje + 'T12:00:00').getTime() + 14 * 864e5).toISOString().slice(0, 10)
  const enviar = () => iniciar(async () => {
    setRes(await enviarDecisoes([{ setor: s.id, colabs: sel }], {
      tipo: 'folgas', titulo: 'Programar folgas para os maiores bancos', descricao: ACAO[s.quadrante], meta: 10, prazo,
    }))
  })
  return (
    <div className={`overflow-hidden rounded-xl border ${aberto || destaque ? 'border-laranja bg-[#1E1A17]' : 'border-borda bg-superficie-2'}`}>
      <button onClick={() => setAberto(!aberto)} aria-expanded={aberto} className="block w-full px-4 py-3 text-left">
        <span className="flex items-center justify-between gap-2"><span className="text-sm font-semibold">{s.nome}</span><span aria-hidden="true" className="text-xs text-neutro">{aberto ? '▲' : '▼'}</span></span>
        <span className="mt-1 block text-xs text-suave">{s.quadrante} · {s.vagas} vaga(s) · {(s.defasagem * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}% de defasagem · {f1(s.hp)} h por pessoa · {fh(s.horas)}</span>
      </button>
      {aberto && (
        <div className="grid gap-3 px-4 pb-4">
          <div className="grid grid-cols-2 gap-2 text-sm">
            {[['Vagas em aberto', `${s.vagas} de ${s.limite}`], ['Pessoas', String(s.pessoas)], ['Dias de folga no banco', Math.round(s.horas / JORNADA).toLocaleString('pt-BR')], ['De férias', String(s.ferias)]].map(([t, v]) => (
              <div key={t} className="rounded-lg bg-superficie p-2"><p className="text-[11px] text-suave">{t}</p><p className="font-bold">{v}</p></div>
            ))}
          </div>
          <p className="text-xs text-texto/80">{ACAO[s.quadrante]}</p>
          {!compensar && <Contratar s={s} media={media} podeDecidir={podeDecidir} hoje={hoje} />}
          {processos && <RevisarProcessos s={s} media={media} valorHora={valorHora} podeDecidir={podeDecidir} hoje={hoje} />}
          {processos && <p className="border-t border-borda pt-2 text-xs font-semibold text-suave">Enquanto isso, compensar o que já acumulou</p>}
          {compensar && (
            <fieldset>
              <legend className="mb-1 flex w-full items-center justify-between gap-2 text-xs font-semibold text-suave">
                <span>Maiores bancos · marque quem vai folgar</span>
                <span className="flex gap-2 font-normal">
                  <button type="button" onClick={() => setSel(s.topo.map((p) => p.id))} className="underline">todos</button>
                  <button type="button" onClick={() => setSel([])} className="underline">nenhum</button>
                </span>
              </legend>
              <div className="grid max-h-48 gap-1 overflow-y-auto">
                {s.topo.map((p) => (
                  <label key={p.id} className={`flex items-center gap-2 rounded px-2 py-1.5 text-xs ${sel.includes(p.id) ? 'bg-laranja/10' : 'bg-superficie'}`}>
                    <input type="checkbox" checked={sel.includes(p.id)} onChange={() => setSel(sel.includes(p.id) ? sel.filter((x) => x !== p.id) : [...sel, p.id])} className="accent-[var(--cor-laranja)]" />
                    <span className="flex-1">{p.nome} <span className="text-suave">· {p.funcao}</span></span><strong>{fh(p.horas)}</strong>
                  </label>
                ))}
              </div>
            </fieldset>
          )}
          {compensar && <SimCompensar s={s} media={media} valorHora={valorHora} escolhidos={s.topo.filter((p) => sel.includes(p.id))} />}
          {podeDecidir && compensar && (
            <div>
              <button onClick={enviar} disabled={pend || !sel.length} className="min-h-10 w-full rounded-lg bg-laranja px-4 text-sm font-bold text-black disabled:opacity-50">{pend ? 'Enviando…' : `Comunicar gestor (${sel.length})`}</button>
              {res?.ok && <p role="status" className="mt-2 text-xs text-bom">✔ {res.ok}</p>}
              {res?.erro && <p role="alert" className="mt-2 text-xs text-ruim">⚠ {res.erro}</p>}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
