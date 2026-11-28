'use client'
import { useMemo, useState, useTransition } from 'react'
import { importarBanco, type Retorno } from '@/app/actions/extra'

type Base = { matricula: string; nome: string; horas: number | null }
// "12:30" → 12,5 · "12,5" → 12,5 · "-3:15" → -3,25
function horasDe(t: string) {
  const s = t.trim().replace(/\s/g, '')
  if (!s) return NaN
  if (s.includes(':')) { const neg = s.startsWith('-'); const [h, m] = s.replace('-', '').split(':').map(Number); return (neg ? -1 : 1) * (h + (m || 0) / 60) }
  return Number(s.replace(/\./g, '').replace(',', '.'))
}
function lerCsv(txt: string) {
  const linhas = txt.replace(/^﻿/, '').split(/\r?\n/).filter((l) => l.trim())
  const sep = (linhas[0].match(/;/g)?.length ?? 0) >= (linhas[0].match(/,/g)?.length ?? 0) ? ';' : ','
  const quebra = (l: string) => l.split(sep).map((c) => c.trim().replace(/^"|"$/g, ''))
  return { cab: quebra(linhas[0]), dados: linhas.slice(1).map(quebra) }
}

export function Importador({ base, inicio, fim }: { base: Base[]; inicio: string; fim: string }) {
  const [arq, setArq] = useState<{ nome: string; cab: string[]; dados: string[][] } | null>(null)
  const [colMat, setColMat] = useState(0)
  const [colH, setColH] = useState(1)
  const [per, setPer] = useState({ inicio, fim })
  const [res, setRes] = useState<(Retorno & { detalhe?: unknown }) | null>(null)
  const [pend, iniciar] = useTransition()
  const mapa = useMemo(() => new Map(base.map((b) => [b.matricula, b])), [base])

  const previa = useMemo(() => {
    if (!arq) return null
    const ok: { matricula: string; horas: number }[] = []
    const erros: string[] = [], alertas: string[] = []
    let desconhecidas = 0
    arq.dados.forEach((l, i) => {
      const m = (l[colMat] ?? '').trim(), h = horasDe(l[colH] ?? '')
      if (!m) return
      if (Number.isNaN(h)) { erros.push(`Linha ${i + 2}: saldo "${l[colH]}" não é número`); return }
      const atual = mapa.get(m)
      if (!atual) { desconhecidas++; return }
      if (atual.horas !== null && Math.abs(h - atual.horas) > 40) alertas.push(`${atual.nome}: ${atual.horas.toFixed(1)} h → ${h.toFixed(1)} h`)
      ok.push({ matricula: m, horas: Math.round(h * 100) / 100 })
    })
    const total = ok.reduce((a, x) => a + x.horas, 0), antes = base.reduce((a, b) => a + (b.horas ?? 0), 0)
    return { ok, erros, alertas, desconhecidas, total, antes }
  }, [arq, colMat, colH, mapa, base])

  async function abrir(f: File) {
    const txt = await f.text()
    const { cab, dados } = lerCsv(txt)
    setArq({ nome: f.name, cab, dados }); setRes(null)
    const acha = (re: RegExp) => Math.max(0, cab.findIndex((c) => re.test(c.toLowerCase())))
    setColMat(acha(/matr|chapa|registro/)); setColH(acha(/saldo|banco|horas/))
  }
  function modelo() {
    const linhas = ['CHAPA;NOME;SALDO_BH', ...base.map((b) => `${b.matricula};${b.nome};${String(Math.max(0, (b.horas ?? 0) - 2).toFixed(2)).replace('.', ',')}`)]
    const url = URL.createObjectURL(new Blob(['﻿' + linhas.join('\n')], { type: 'text/csv;charset=utf-8' }))
    const a = document.createElement('a'); a.href = url; a.download = 'modelo_banco_horas.csv'; a.click(); URL.revokeObjectURL(url)
  }
  const sel = 'rounded-lg border border-borda bg-fundo px-3 py-2 text-sm'

  return (
    <div className="grid gap-5">
      <div className="flex flex-wrap items-end gap-3">
        <label className="grid gap-1 text-sm font-medium">Arquivo exportado do sistema (CSV)
          <input type="file" accept=".csv,text/csv" onChange={(e) => e.target.files?.[0] && abrir(e.target.files[0])} className="text-sm file:mr-3 file:rounded-lg file:border-0 file:bg-laranja file:px-4 file:py-2 file:font-bold file:text-black" />
        </label>
        <button onClick={modelo} className="min-h-10 rounded-lg border border-borda px-3 text-sm hover:border-laranja">Baixar arquivo de teste (base atual − 2 h)</button>
      </div>
      <p className="text-xs text-suave">Excel: Arquivo → Salvar como → CSV (separado por ponto e vírgula). Aceita saldo em horas decimais (12,5) ou no formato 12:30. O CPF, se vier no arquivo, é ignorado.</p>
      {arq && previa && (
        <>
          <section className="grid gap-3 rounded-2xl border border-borda bg-superficie-2 p-4">
            <p className="font-semibold">Regras de leitura · {arq.nome} · {arq.dados.length.toLocaleString('pt-BR')} linhas</p>
            <div className="flex flex-wrap gap-4 text-sm">
              <label className="grid gap-1">Coluna da matrícula<select value={colMat} onChange={(e) => setColMat(Number(e.target.value))} className={sel}>{arq.cab.map((c, i) => <option key={i} value={i}>{c}</option>)}</select></label>
              <label className="grid gap-1">Coluna do saldo<select value={colH} onChange={(e) => setColH(Number(e.target.value))} className={sel}>{arq.cab.map((c, i) => <option key={i} value={i}>{c}</option>)}</select></label>
              <label className="grid gap-1">Semana de<input type="date" value={per.inicio} onChange={(e) => setPer({ ...per, inicio: e.target.value })} className={sel} /></label>
              <label className="grid gap-1">até<input type="date" value={per.fim} onChange={(e) => setPer({ ...per, fim: e.target.value })} className={sel} /></label>
            </div>
          </section>
          <section className="grid gap-3 sm:grid-cols-4">
            {[['Linhas válidas', previa.ok.length.toLocaleString('pt-BR'), 'text-bom'], ['Com erro', String(previa.erros.length), previa.erros.length ? 'text-ruim' : ''],
              ['Matrícula sem cadastro', String(previa.desconhecidas), previa.desconhecidas ? 'text-alerta' : ''],
              ['Saldo total', `${Math.round(previa.total).toLocaleString('pt-BR')} h`, '']].map(([t, v, c]) => (
              <div key={t} className="rounded-xl border border-borda bg-superficie p-4"><p className="text-xs text-suave">{t}</p><p className={`text-2xl font-bold ${c}`}>{v}</p></div>
            ))}
          </section>
          <p className="text-sm text-suave">Antes: {Math.round(previa.antes).toLocaleString('pt-BR')} h → depois: {Math.round(previa.total).toLocaleString('pt-BR')} h ({previa.total >= previa.antes ? '+' : ''}{Math.round(previa.total - previa.antes).toLocaleString('pt-BR')} h)</p>
          {(previa.erros.length > 0 || previa.alertas.length > 0) && (
            <ul className="grid gap-1 rounded-xl border border-alerta/40 bg-alerta/5 p-4 text-sm">
              {previa.erros.slice(0, 5).map((e) => <li key={e} className="text-ruim">✕ {e}</li>)}
              {previa.alertas.slice(0, 5).map((e) => <li key={e} className="text-alerta">⚠ Variação acima de 40 h: {e}</li>)}
            </ul>
          )}
          <div className="flex flex-wrap items-center gap-3">
            <button disabled={pend || !previa.ok.length} onClick={() => iniciar(async () => setRes(await importarBanco(per.inicio, per.fim, arq.nome, previa.ok)))}
              className="min-h-11 rounded-xl bg-laranja px-6 font-bold text-black disabled:opacity-50">{pend ? 'Publicando…' : `Publicar ${previa.ok.length.toLocaleString('pt-BR')} linhas`}</button>
            <span className="text-xs text-suave">Tudo ou nada: se der erro no meio, nada é gravado.</span>
          </div>
        </>
      )}
      {res?.ok && <p role="status" className="rounded-xl border border-bom/40 bg-bom/10 px-4 py-3 text-sm text-bom">✔ {res.ok}</p>}
      {res?.erro && <p role="alert" className="rounded-xl border border-ruim/40 bg-ruim/10 px-4 py-3 text-sm text-ruim">⚠ {res.erro}</p>}
    </div>
  )
}
