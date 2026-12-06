'use client'
import { useMemo, useState, useTransition } from 'react'
import { importarPessoal, type ResultadoPessoal } from '@/app/actions/extra'
import { chave, dataIso, horas as horasTxt, lerArquivo, numero } from '@/lib/planilha'

type Campo = { k: string; t: string; re: RegExp; obr?: boolean; conv?: 'num' | 'horas' | 'data' }
const MAT: Campo = { k: 'matricula', t: 'Matrícula', re: /matr|chapa|registro/ }
const FIL: Campo = { k: 'filial', t: 'Filial', re: /filial|unidade|estabelec/ }
const SET: Campo = { k: 'setor', t: 'Setor', re: /setor|depart|centro de custo/ }
// Colunas por base (matrícula OU filial + setor identificam o setor)
export const BASES_PESSOAL: Record<string, { titulo: string; ajuda: string; campos: Campo[]; exemplo: string; futuro?: boolean }> = {
  quadro: { titulo: 'Quadro: limite × real', ajuda: 'Uma linha por setor e função. Sem a coluna "ocupado", o sistema conta os ativos do cadastro. Vale para os períodos do banco que terminam entre as datas.',
    campos: [{ ...FIL, obr: true }, { ...SET, obr: true }, { k: 'funcao', t: 'Função', re: /funcao|cargo/, obr: true }, { k: 'limite', t: 'Limite aprovado', re: /limite|aprovad|orcad|previst/, obr: true, conv: 'num' }, { k: 'ocupado', t: 'Ocupado', re: /ocupad|real|ativos|atual/, conv: 'num' }],
    exemplo: 'FILIAL;SETOR;FUNCAO;LIMITE;OCUPADO' },
  turnover: { titulo: 'Turnover', ajuda: 'Uma linha por admissão ou desligamento no período. Motivo "aumento de quadro" ou "redução de quadro" sai do cálculo do turnover. Desligados do cadastro passam a "Desligado".',
    campos: [{ ...MAT }, { k: 'movimento', t: 'Movimento', re: /movim|tipo|evento/, obr: true }, { k: 'data', t: 'Data', re: /data/, conv: 'data' }, { k: 'motivo', t: 'Motivo', re: /motivo|causa/ }, FIL, SET],
    exemplo: 'MATRICULA;MOVIMENTO;DATA;MOTIVO;FILIAL;SETOR' },
  he_folha: { titulo: 'Horas extras · folha (FOPAG)', ajuda: 'Horas extras pagas na folha do período, por colaborador (ou por filial + setor).',
    campos: [MAT, { k: 'horas', t: 'Horas', re: /hora|qtd|quant/, obr: true, conv: 'horas' }, { k: 'valor', t: 'Valor (R$)', re: /valor|r\$|total|provent/, obr: true, conv: 'num' }, FIL, SET],
    exemplo: 'MATRICULA;HORAS;VALOR' },
  he_rescisao: { titulo: 'Horas extras · rescisão', ajuda: 'Horas do banco pagas nas rescisões do período (saldo que não foi compensado).',
    campos: [MAT, { k: 'horas', t: 'Horas', re: /hora|qtd|quant|saldo/, obr: true, conv: 'horas' }, { k: 'valor', t: 'Valor (R$)', re: /valor|r\$|total/, obr: true, conv: 'num' }, FIL, SET],
    exemplo: 'MATRICULA;HORAS;VALOR' },
  ferias: { titulo: 'Férias e afastamentos', ajuda: 'Uma linha por período de férias ou afastamento (licença, INSS…). Aceita férias programadas para depois de hoje. Quem está fora hoje muda de situação no cadastro e as horas previstas da escala descontam esses dias.',
    campos: [{ ...MAT, obr: true }, { k: 'inicio', t: 'Início', re: /inicio|de\b|saida|gozo ini/, obr: true, conv: 'data' }, { k: 'fim', t: 'Fim', re: /fim|ate\b|retorno|termino|gozo fim/, obr: true, conv: 'data' }, { k: 'tipo', t: 'Tipo', re: /tipo|motivo|evento/ }],
    exemplo: 'MATRICULA;INICIO;FIM;TIPO', futuro: true },
  absenteismo: { titulo: 'Absenteísmo', ajuda: 'Uma linha por ausência: atestado, falta ou outros (atrasos, licenças). O índice é horas ausentes ÷ horas possíveis da escala.',
    campos: [MAT, { k: 'horas', t: 'Horas ausentes', re: /hora|tempo|duracao/, obr: true, conv: 'horas' }, { k: 'tipo', t: 'Tipo / motivo', re: /tipo|motivo|ocorr|justif/ }, { k: 'data', t: 'Data', re: /data/, conv: 'data' }, FIL, SET],
    exemplo: 'MATRICULA;DATA;HORAS;TIPO' },
}
const fd = (d: string) => d.split('-').reverse().join('/')

export function ImportadorPessoal({ base, inicio, fim, hoje }: { base: string; inicio: string; fim: string; hoje: string }) {
  const def = BASES_PESSOAL[base]
  const [per, setPer] = useState({ inicio, fim })
  const [arq, setArq] = useState<{ nome: string; cab: string[]; dados: string[][] } | null>(null)
  const [col, setCol] = useState<Record<string, number>>({})
  const [erroArq, setErroArq] = useState('')
  const [conf, setConf] = useState<ResultadoPessoal | null>(null)
  const [res, setRes] = useState<ResultadoPessoal | null>(null)
  const [pend, iniciar] = useTransition()

  const linhas = useMemo(() => {
    if (!arq) return []
    return arq.dados.filter((l) => l.some((c) => c.trim())).map((l) => {
      const o: Record<string, string> = {}
      for (const c of def.campos) {
        const i = col[c.k] ?? -1
        if (i < 0) continue
        const v = (l[i] ?? '').trim()
        o[c.k] = c.conv === 'num' ? numero(v) : c.conv === 'horas' ? horasTxt(v) : c.conv === 'data' ? dataIso(v) : v
      }
      return o
    })
  }, [arq, col, def])
  const faltando = def.campos.filter((c) => c.obr && (col[c.k] ?? -1) < 0).map((c) => c.t)
  const semSetor = !def.campos.some((c) => c.obr && c.k === 'setor') && (col.matricula ?? -1) < 0 && ((col.filial ?? -1) < 0 || (col.setor ?? -1) < 0)

  async function abrir(f: File) {
    setErroArq(''); setConf(null); setRes(null)
    try {
      const abas = await lerArquivo(f)
      const l = Object.values(abas).find((a) => a.length > 1) ?? []
      if (!l.length) throw new Error('Arquivo vazio.')
      const cab = l[0].map((c) => String(c ?? ''))
      const usados = new Set<number>(); const novo: Record<string, number> = {}
      for (const c of def.campos) {
        const i = cab.findIndex((t, j) => !usados.has(j) && c.re.test(chave(t)))
        novo[c.k] = i
        if (i >= 0) usados.add(i)
      }
      setCol(novo); setArq({ nome: f.name, cab, dados: l.slice(1).map((x) => x.map((c) => String(c ?? ''))) })
    } catch (e) { setArq(null); setErroArq(e instanceof Error ? e.message : 'Não foi possível ler o arquivo.') }
  }
  const rodar = (gravar: boolean) => iniciar(async () => {
    const r = await importarPessoal(base, per.inicio, per.fim, arq?.nome ?? '', linhas, gravar)
    if (gravar) setRes(r); else { setConf(r); setRes(null) }
  })
  function modelo() {
    const url = URL.createObjectURL(new Blob(['﻿' + def.exemplo + '\n'], { type: 'text/csv;charset=utf-8' }))
    const a = document.createElement('a'); a.href = url; a.download = `modelo_${base}.csv`; a.click(); URL.revokeObjectURL(url)
  }
  const sel = 'rounded-lg border border-borda bg-fundo px-3 py-2 text-sm'
  const r = res ?? conf

  return (
    <div className="grid gap-5">
      <p className="text-sm text-suave">{def.ajuda}</p>
      <fieldset className="grid gap-3 rounded-2xl border border-borda bg-superficie-2 p-4">
        <legend className="px-1 text-sm font-semibold">1. Período de apuração</legend>
        <div className="flex flex-wrap items-end gap-3 text-sm">
          <label className="grid gap-1">De<input type="date" value={per.inicio} max={def.futuro ? undefined : hoje} onChange={(e) => { setPer({ ...per, inicio: e.target.value }); setConf(null) }} className={sel} /></label>
          <label className="grid gap-1">Até<input type="date" value={per.fim} min={per.inicio} max={def.futuro ? undefined : hoje} onChange={(e) => { setPer({ ...per, fim: e.target.value }); setConf(null) }} className={sel} /></label>
          <p className="text-xs text-suave">{def.futuro ? 'O arquivo traz tudo o que ocorre entre essas datas e substitui o que havia nelas. Pode incluir os próximos meses.' : 'Competência: mês da data final. Importar de novo a mesma competência substitui a anterior.'}</p>
        </div>
      </fieldset>
      <fieldset className="grid gap-3 rounded-2xl border border-borda bg-superficie-2 p-4">
        <legend className="px-1 text-sm font-semibold">2. Arquivo</legend>
        <div className="flex flex-wrap items-end gap-3">
          <input type="file" accept=".xlsx,.csv,text/csv" aria-label={`Arquivo de ${def.titulo}`} onChange={(e) => e.target.files?.[0] && abrir(e.target.files[0])} className="text-sm file:mr-3 file:rounded-lg file:border-0 file:bg-laranja file:px-4 file:py-2 file:font-bold file:text-black" />
          <button onClick={modelo} className="min-h-10 rounded-lg border border-borda px-3 text-sm hover:border-laranja">Baixar modelo (CSV)</button>
        </div>
        {erroArq && <p role="alert" className="text-sm text-ruim">⚠ {erroArq}</p>}
        {arq && (
          <>
            <p className="text-sm font-semibold">{arq.nome} · {linhas.length.toLocaleString('pt-BR')} linhas · confira as colunas</p>
            <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-5">
              {def.campos.map((c) => (
                <label key={c.k} className="grid gap-1 text-xs text-suave">{c.t}{c.obr ? ' *' : ''}
                  <select value={col[c.k] ?? -1} onChange={(e) => { setCol({ ...col, [c.k]: Number(e.target.value) }); setConf(null) }} className={sel}>
                    <option value={-1}>{c.obr ? 'Escolha a coluna' : '— não vem no arquivo —'}</option>
                    {arq.cab.map((t, i) => <option key={i} value={i}>{t}</option>)}
                  </select>
                </label>
              ))}
            </div>
            {faltando.length > 0 && <p className="text-xs text-alerta">Falta indicar: {faltando.join(', ')}.</p>}
            {semSetor && <p className="text-xs text-alerta">Indique a matrícula ou filial + setor para o sistema saber de que setor é cada linha.</p>}
            <div className="flex flex-wrap items-center gap-3">
              <button disabled={pend || !linhas.length || faltando.length > 0 || semSetor} onClick={() => rodar(false)} className="min-h-11 rounded-xl border border-laranja px-5 font-semibold text-laranja disabled:opacity-50">{pend && !conf ? 'Conferindo…' : 'Conferir'}</button>
              {conf && conf.detalhe && conf.detalhe.ok > 0 && !res && (
                <button disabled={pend} onClick={() => rodar(true)} className="min-h-11 rounded-xl bg-laranja px-6 font-bold text-black disabled:opacity-50">
                  {pend ? 'Publicando…' : `Publicar ${conf.detalhe.ok.toLocaleString('pt-BR')} linhas · ${fd(per.inicio)} a ${fd(per.fim)}`}
                </button>
              )}
            </div>
          </>
        )}
      </fieldset>
      {r?.erro && <p role="alert" className="rounded-xl border border-ruim/40 bg-ruim/10 px-4 py-3 text-sm text-ruim">⚠ {r.erro}</p>}
      {r?.detalhe && (
        <div role="status" className={`grid gap-2 rounded-xl border px-4 py-3 text-sm ${res ? 'border-bom/40 bg-bom/10' : 'border-borda bg-superficie-2'}`}>
          <p className={res ? 'font-semibold text-bom' : 'font-semibold'}>{res ? `✔ ${res.ok}` : `Conferência: ${r.detalhe.ok} linhas válidas de ${r.detalhe.total} · ${r.detalhe.n_erros} com erro`}</p>
          {r.detalhe.erros.length > 0 && <ul className="grid gap-1 text-xs text-ruim">{r.detalhe.erros.slice(0, 8).map((e, i) => <li key={i}>✕ Linha {e.linha}: {e.texto}</li>)}{r.detalhe.n_erros > 8 && <li>… e mais {r.detalhe.n_erros - 8}</li>}</ul>}
          {r.detalhe.avisos.length > 0 && <ul className="grid gap-1 text-xs text-alerta">{r.detalhe.avisos.slice(0, 5).map((e, i) => <li key={i}>⚠ Linha {e.linha}: {e.texto}</li>)}</ul>}
          {!res && r.detalhe.n_erros > 0 && <p className="text-xs text-suave">As linhas com erro ficam de fora. Corrija o arquivo e confira de novo, ou publique só as válidas.</p>}
        </div>
      )}
    </div>
  )
}
