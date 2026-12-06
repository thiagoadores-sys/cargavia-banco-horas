'use client'
import { useMemo, useState, useTransition } from 'react'
import { importarBanco, type ResultadoBanco } from '@/app/actions/extra'
import { chave, horas as horasTxt, lerArquivo, numero } from '@/lib/planilha'

type Base = { matricula: string; nome: string; horas: number | null }
type Periodo = { id: number; inicio: string; fim: string; rotulo: string }
// Colunas que o relatório do sistema de ponto costuma trazer (só matrícula e saldo são obrigatórias)
const CAMPOS = [
  { k: 'matricula', t: 'Matrícula', re: /matr|chapa|registro|re\b/, obr: true },
  { k: 'horas', t: 'Saldo do banco', re: /saldo|banco|bh\b/, obr: true },
  { k: 'nome', t: 'Nome', re: /^nome|colaborador|funcionario/ , obr: false },
  { k: 'filial', t: 'Filial', re: /filial|unidade|estabelec|empresa/ , obr: false },
  { k: 'setor', t: 'Setor', re: /setor|depart|centro de custo|area/ , obr: false },
  { k: 'funcao', t: 'Função', re: /funcao|cargo/ , obr: false },
  { k: 'escala', t: 'Escala', re: /escala|jornada|turno/ , obr: false },
  { k: 'valor_hora', t: 'Salário-hora', re: /sal.*hora|valor.*hora|vl.*hora|hora.*sal/ , obr: false },
] as const
type K = (typeof CAMPOS)[number]['k']
const fd = (d: string) => d.split('-').reverse().join('/')
const somaDia = (d: string, n: number) => new Date(new Date(d + 'T12:00:00').getTime() + n * 864e5).toISOString().slice(0, 10)

export function Importador({ base, periodos, hoje }: { base: Base[]; periodos: Periodo[]; hoje: string }) {
  const ultimo = periodos[0]
  const [arq, setArq] = useState<{ nome: string; cab: string[]; dados: string[][] } | null>(null)
  const [col, setCol] = useState<Record<K, number>>({ matricula: -1, horas: -1, nome: -1, filial: -1, setor: -1, funcao: -1, escala: -1, valor_hora: -1 })
  const [modo, setModo] = useState<'novo' | 'substituir'>('novo')
  const [per, setPer] = useState({ inicio: ultimo ? somaDia(ultimo.fim, 1) : somaDia(hoje, -6), fim: hoje })
  const [subst, setSubst] = useState(ultimo?.id ?? 0)
  const [erroArq, setErroArq] = useState('')
  const [res, setRes] = useState<ResultadoBanco | null>(null)
  const [pend, iniciar] = useTransition()
  const mapa = useMemo(() => new Map(base.map((b) => [b.matricula, b])), [base])
  const periodo = modo === 'substituir' ? periodos.find((p) => p.id === subst) : per

  const previa = useMemo(() => {
    if (!arq || col.matricula < 0 || col.horas < 0) return null
    const ok: Record<string, string | number>[] = []
    const erros: string[] = [], alertas: string[] = []
    let novos = 0
    arq.dados.forEach((l, i) => {
      const m = (l[col.matricula] ?? '').trim()
      if (!m) return
      const h = Number(horasTxt(l[col.horas] ?? ''))
      if (!(l[col.horas] ?? '').trim() || Number.isNaN(h)) { erros.push(`Linha ${i + 2}: saldo "${l[col.horas] ?? ''}" não é número`); return }
      const linha: Record<string, string | number> = { matricula: m, horas: Math.round(h * 100) / 100 }
      for (const c of CAMPOS) if (!c.obr && col[c.k] >= 0) linha[c.k] = c.k === 'valor_hora' ? numero(l[col[c.k]] ?? '') : (l[col[c.k]] ?? '').trim()
      const atual = mapa.get(m)
      if (!atual) novos++
      else if (atual.horas !== null && Math.abs(h - atual.horas) > 40) alertas.push(`${atual.nome}: ${atual.horas.toFixed(1)} h → ${h.toFixed(1)} h`)
      ok.push(linha)
    })
    const total = ok.reduce((a, x) => a + Number(x.horas), 0), antes = base.reduce((a, b) => a + (b.horas ?? 0), 0)
    return { ok, erros, alertas, novos, total, antes }
  }, [arq, col, mapa, base])

  async function abrir(f: File) {
    setErroArq(''); setRes(null)
    try {
      const abas = await lerArquivo(f)
      const linhas = Object.values(abas).find((a) => a.length > 1) ?? []
      if (!linhas.length) throw new Error('Arquivo vazio.')
      const cab = linhas[0].map((c) => String(c ?? ''))
      const usados = new Set<number>()
      const novo = {} as Record<K, number>
      for (const c of CAMPOS) {
        const i = cab.findIndex((t, j) => !usados.has(j) && c.re.test(chave(t)))
        novo[c.k] = i
        if (i >= 0) usados.add(i)
      }
      setCol(novo)
      setArq({ nome: f.name, cab, dados: linhas.slice(1).map((l) => l.map((c) => String(c ?? ''))) })
    } catch (e) { setArq(null); setErroArq(e instanceof Error ? e.message : 'Não foi possível ler o arquivo.') }
  }
  function modelo() {
    const linhas = ['MATRICULA;NOME;FILIAL;SETOR;FUNCAO;ESCALA;SALARIO_HORA;SALDO_BH', ...base.slice(0, 50).map((b) => `${b.matricula};${b.nome};;;;;;${String((b.horas ?? 0).toFixed(2)).replace('.', ',')}`)]
    const url = URL.createObjectURL(new Blob(['﻿' + linhas.join('\n')], { type: 'text/csv;charset=utf-8' }))
    const a = document.createElement('a'); a.href = url; a.download = 'modelo_banco_horas.csv'; a.click(); URL.revokeObjectURL(url)
  }
  const sel = 'rounded-lg border border-borda bg-fundo px-3 py-2 text-sm'
  const periodoOk = !!periodo && periodo.inicio <= periodo.fim

  return (
    <div className="grid gap-5">
      <fieldset className="grid gap-3 rounded-2xl border border-borda bg-superficie-2 p-4">
        <legend className="px-1 text-sm font-semibold">1. Período de apuração</legend>
        <div className="flex flex-wrap gap-4 text-sm">
          <label className="flex items-center gap-2"><input type="radio" checked={modo === 'novo'} onChange={() => setModo('novo')} className="accent-[var(--cor-laranja)]" />Novo período</label>
          {periodos.length > 0 && <label className="flex items-center gap-2"><input type="radio" checked={modo === 'substituir'} onChange={() => setModo('substituir')} className="accent-[var(--cor-laranja)]" />Corrigir um período já importado</label>}
        </div>
        {modo === 'novo' ? (
          <div className="flex flex-wrap items-end gap-3 text-sm">
            <label className="grid gap-1">De<input type="date" value={per.inicio} min={ultimo ? somaDia(ultimo.fim, 1) : undefined} max={hoje} onChange={(e) => setPer({ ...per, inicio: e.target.value })} className={sel} /></label>
            <label className="grid gap-1">Até<input type="date" value={per.fim} min={per.inicio} max={hoje} onChange={(e) => setPer({ ...per, fim: e.target.value })} className={sel} /></label>
            <p className="text-xs text-suave">O cliente define o período (semana, quinzena, mês…), até 3 meses por arquivo.{ultimo ? ` Último importado: ${fd(ultimo.inicio)} a ${fd(ultimo.fim)}.` : ''}</p>
          </div>
        ) : (
          <label className="grid max-w-md gap-1 text-sm">Período a substituir
            <select value={subst} onChange={(e) => setSubst(Number(e.target.value))} className={sel}>
              {periodos.map((p) => <option key={p.id} value={p.id}>{fd(p.inicio)} a {fd(p.fim)}</option>)}
            </select>
            <span className="text-xs text-alerta">Os saldos desse período serão trocados pelos do novo arquivo.</span>
          </label>
        )}
      </fieldset>

      <fieldset className="grid gap-3 rounded-2xl border border-borda bg-superficie-2 p-4">
        <legend className="px-1 text-sm font-semibold">2. Arquivo do banco de horas</legend>
        <div className="flex flex-wrap items-end gap-3">
          <input type="file" accept=".xlsx,.csv,text/csv" aria-label="Arquivo do banco de horas" onChange={(e) => e.target.files?.[0] && abrir(e.target.files[0])} className="text-sm file:mr-3 file:rounded-lg file:border-0 file:bg-laranja file:px-4 file:py-2 file:font-bold file:text-black" />
          <button onClick={modelo} className="min-h-10 rounded-lg border border-borda px-3 text-sm hover:border-laranja">Baixar modelo (CSV)</button>
        </div>
        <p className="text-xs text-suave">Excel (.xlsx) ou CSV. Além do saldo, o arquivo atualiza o cadastro: filial, setor, função, escala e salário-hora de cada pessoa. Saldo em horas decimais (12,5) ou 12:30. O CPF, se vier, é ignorado.</p>
        {erroArq && <p role="alert" className="text-sm text-ruim">⚠ {erroArq}</p>}
        {arq && (
          <div className="grid gap-2">
            <p className="text-sm font-semibold">{arq.nome} · {arq.dados.length.toLocaleString('pt-BR')} linhas · confira as colunas</p>
            <div className="grid gap-3 sm:grid-cols-4">
              {CAMPOS.map((c) => (
                <label key={c.k} className="grid gap-1 text-xs text-suave">{c.t}{c.obr ? ' *' : ''}
                  <select value={col[c.k]} onChange={(e) => setCol({ ...col, [c.k]: Number(e.target.value) })} className={sel}>
                    <option value={-1}>{c.obr ? 'Escolha a coluna' : '— não vem no arquivo —'}</option>
                    {arq.cab.map((t, i) => <option key={i} value={i}>{t}</option>)}
                  </select>
                </label>
              ))}
            </div>
          </div>
        )}
      </fieldset>

      {arq && previa && (
        <>
          <section className="grid gap-3 sm:grid-cols-4">
            {[['Linhas válidas', previa.ok.length.toLocaleString('pt-BR'), 'text-bom'], ['Com erro', String(previa.erros.length), previa.erros.length ? 'text-ruim' : ''],
              ['Matrículas novas', String(previa.novos), previa.novos ? 'text-alerta' : ''],
              ['Saldo total', `${Math.round(previa.total).toLocaleString('pt-BR')} h`, '']].map(([t, v, c]) => (
              <div key={t} className="rounded-xl border border-borda bg-superficie p-4"><p className="text-xs text-suave">{t}</p><p className={`text-2xl font-bold ${c}`}>{v}</p></div>
            ))}
          </section>
          {previa.novos > 0 && <p className="text-xs text-suave">Matrículas novas viram colaboradores quando o arquivo traz nome, função e setor (ou filial + setor). As outras aparecem como sem cadastro no resultado.</p>}
          {(previa.erros.length > 0 || previa.alertas.length > 0) && (
            <ul className="grid gap-1 rounded-xl border border-alerta/40 bg-alerta/5 p-4 text-sm">
              {previa.erros.slice(0, 5).map((e) => <li key={e} className="text-ruim">✕ {e}</li>)}
              {previa.alertas.slice(0, 5).map((e) => <li key={e} className="text-alerta">⚠ Variação acima de 40 h: {e}</li>)}
            </ul>
          )}
          <div className="flex flex-wrap items-center gap-3">
            <button disabled={pend || !previa.ok.length || !periodoOk} onClick={() => periodo && iniciar(async () => setRes(await importarBanco(periodo.inicio, periodo.fim, arq.nome, previa.ok)))}
              className="min-h-11 rounded-xl bg-laranja px-6 font-bold text-black disabled:opacity-50">
              {pend ? 'Publicando…' : `Publicar ${previa.ok.length.toLocaleString('pt-BR')} linhas · ${periodo ? `${fd(periodo.inicio)} a ${fd(periodo.fim)}` : ''}`}
            </button>
            <span className="text-xs text-suave">Tudo ou nada: se der erro no meio, nada é gravado.</span>
          </div>
        </>
      )}
      {res?.ok && (
        <div role="status" className="grid gap-2 rounded-xl border border-bom/40 bg-bom/10 px-4 py-3 text-sm text-bom">
          <p>✔ {res.ok}</p>
          {res.detalhe && <p className="text-xs text-texto/80">Cadastro: {res.detalhe.novos} novos · {res.detalhe.cadastro_alterado} com filial/setor/função alterados · {res.detalhe.salarios} salários-hora · {res.detalhe.escalas} escalas · {res.detalhe.n_sem_cadastro} sem cadastro{res.detalhe.sem_cadastro.length ? ` (${res.detalhe.sem_cadastro.join(', ')}${res.detalhe.n_sem_cadastro > res.detalhe.sem_cadastro.length ? '…' : ''})` : ''}</p>}
          {!!res.detalhe?.avisos.length && <ul className="grid gap-1 text-xs text-alerta">{res.detalhe.avisos.slice(0, 10).map((a, i) => <li key={i}>⚠ {a.matricula}: {a.texto}</li>)}{res.detalhe.n_avisos > 10 && <li>… e mais {res.detalhe.n_avisos - 10} avisos</li>}</ul>}
        </div>
      )}
      {res?.erro && <p role="alert" className="rounded-xl border border-ruim/40 bg-ruim/10 px-4 py-3 text-sm text-ruim">⚠ {res.erro}</p>}
    </div>
  )
}
