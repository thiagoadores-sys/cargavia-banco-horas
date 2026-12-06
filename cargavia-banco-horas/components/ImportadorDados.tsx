'use client'
import { useState, useTransition } from 'react'
import { importarDados, type Relatorio } from '@/app/actions/extra'
import { chave, dataIso, horas, lerArquivo, numero } from '@/lib/planilha'

type Tipo = 'cadastro' | 'extrato'
// Título da coluna na planilha-modelo (normalizado) → campo enviado ao banco
const COLUNAS: Record<Tipo, [string, string, 'texto' | 'data' | 'numero' | 'horas'][]> = {
  cadastro: [
    ['matricula', 'matricula', 'texto'], ['nome', 'nome', 'texto'], ['funcao', 'funcao', 'texto'], ['setor', 'setor', 'texto'], ['unidade', 'unidade', 'texto'],
    ['admissao', 'admissao', 'data'], ['situacao', 'situacao', 'texto'], ['inicio da situacao', 'situacao_inicio', 'data'], ['fim da situacao', 'situacao_fim', 'data'],
    ['salario base', 'salario_base', 'numero'], ['adicionais', 'adicionais', 'numero'], ['divisor', 'divisor', 'numero'],
    ['escala', 'escala', 'texto'], ['inicio da escala', 'inicio_escala', 'data'], ['jornada diaria', 'jornada_diaria', 'horas'],
    ['acordo', 'acordo', 'texto'], ['convencao', 'convencao', 'texto'],
  ],
  extrato: [['matricula', 'matricula', 'texto'], ['data', 'data', 'data'], ['horas', 'horas', 'horas']],
}
const ABA: Record<Tipo, string> = { cadastro: 'colaboradores', extrato: 'extrato' }

function converter(tipo: Tipo, linhas: string[][]) {
  const iCab = linhas.findIndex((l) => l.some((c) => chave(c) === 'matricula'))
  if (iCab < 0) throw new Error('Não achei a coluna "Matrícula". Use a planilha-modelo.')
  const cab = linhas[iCab].map(chave)
  const exigidas = tipo === 'cadastro' ? ['matricula', 'setor', 'unidade'] : ['matricula', 'data', 'horas']
  const faltam = exigidas.filter((t) => !cab.includes(t))
  if (faltam.length) throw new Error(`Faltam as colunas: ${faltam.join(', ')}.`)
  return linhas.slice(iCab + 1).filter((l) => (l[cab.indexOf('matricula')] ?? '').trim()).map((l) => {
    const o: Record<string, string> = {}
    for (const [t, campo, f] of COLUNAS[tipo]) {
      const i = cab.indexOf(t)
      const v = i < 0 ? '' : String(l[i] ?? '').trim()
      o[campo] = f === 'data' ? dataIso(v) : f === 'numero' ? numero(v) : f === 'horas' ? horas(v) : v
    }
    return o
  })
}

export function ImportadorDados() {
  const [tipo, setTipo] = useState<Tipo>('cadastro')
  const [arq, setArq] = useState<{ nome: string; linhas: Record<string, string>[] } | null>(null)
  const [rel, setRel] = useState<Relatorio | null>(null)
  const [erro, setErro] = useState('')
  const [pend, iniciar] = useTransition()

  async function abrir(f: File) {
    setErro(''); setRel(null); setArq(null)
    try {
      const abas = await lerArquivo(f)
      const nome = Object.keys(abas).find((n) => chave(n) === ABA[tipo]) ?? Object.keys(abas)[0]
      const linhas = converter(tipo, abas[nome] ?? [])
      if (!linhas.length) throw new Error('A planilha não tem linhas preenchidas.')
      setArq({ nome: f.name, linhas })
      iniciar(async () => { const r = await importarDados(tipo, linhas, false, f.name); if (r.erro) setErro(r.erro); else setRel(r.relatorio ?? null) })
    } catch (e) { setErro(e instanceof Error ? e.message : 'Não foi possível ler o arquivo.') }
  }
  const gravar = () => arq && iniciar(async () => { const r = await importarDados(tipo, arq.linhas, true, arq.nome); if (r.erro) setErro(r.erro); else setRel(r.relatorio ?? null) })
  const trocar = (t: Tipo) => { setTipo(t); setArq(null); setRel(null); setErro('') }
  const aba = (on: boolean) => `rounded-full border px-4 py-2 text-sm font-semibold ${on ? 'border-laranja bg-laranja text-black' : 'border-borda text-suave'}`

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={() => trocar('cadastro')} className={aba(tipo === 'cadastro')}>Cadastro de colaboradores</button>
        <button type="button" onClick={() => trocar('extrato')} className={aba(tipo === 'extrato')}>Extrato do banco de horas</button>
        <a href="/modelo-importacao-cpl.xlsx" download className="ml-auto text-sm font-semibold text-laranja underline">Baixar planilha-modelo</a>
      </div>
      <p className="text-sm text-suave">
        {tipo === 'cadastro'
          ? 'Salário, adicionais, divisor, escala, acordo e convenção de cada pessoa. O valor-hora e o passivo passam a ser calculados com esses dados. Salários só são vistos pela Presidência e pelo RH.'
          : 'Cada crédito (+) e débito (−) com a data. Com isso o vencimento das horas é calculado pela data real e pelo prazo do acordo de cada pessoa.'}
      </p>
      <label className="grid cursor-pointer place-items-center rounded-xl border-2 border-dashed border-borda p-6 text-center text-sm hover:border-laranja">
        <input type="file" accept=".xlsx,.csv" className="sr-only" onChange={(e) => e.target.files?.[0] && abrir(e.target.files[0])} />
        <span className="font-semibold">{arq ? arq.nome : 'Escolha o arquivo (.xlsx ou .csv)'}</span>
        <span className="text-xs text-suave">{arq ? `${arq.linhas.length.toLocaleString('pt-BR')} linhas lidas · clique para trocar` : `Aba "${tipo === 'cadastro' ? 'Colaboradores' : 'Extrato'}" da planilha-modelo`}</span>
      </label>
      {pend && <p role="status" className="text-sm text-suave">Conferindo…</p>}
      {erro && <p role="alert" className="rounded-lg border border-ruim/50 bg-ruim/10 px-3 py-2 text-sm text-ruim">⚠ {erro}</p>}
      {rel && (
        <div className="grid gap-3">
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {[['Linhas', rel.total], ['Válidas', rel.ok], ['Com erro', rel.n_erros], ['Avisos', rel.n_avisos]].map(([t, v]) => (
              <div key={t} className="rounded-lg bg-superficie-2 p-3"><p className="text-xs text-suave">{t}</p><p className="text-xl font-bold">{Number(v).toLocaleString('pt-BR')}</p></div>
            ))}
          </div>
          {rel.gravado
            ? <p role="status" className="rounded-lg border border-bom/50 bg-bom/10 px-3 py-2 text-sm text-bom">✔ {rel.ok.toLocaleString('pt-BR')} linhas gravadas{tipo === 'cadastro' ? ` (${rel.novos} novos, ${rel.atualizados} atualizados)` : ''}. Passivo{tipo === 'cadastro' ? ', horas previstas' : ' e vencimentos'} recalculados.</p>
            : <p className="text-sm">{rel.n_erros ? 'As linhas com erro não serão gravadas. Corrija na planilha e envie de novo, ou grave só as válidas.' : 'Tudo certo na conferência.'}{tipo === 'cadastro' && rel.novos ? ` ${rel.novos} colaborador(es) novo(s).` : ''}</p>}
          {rel.erros.length > 0 && <Lista titulo="Erros (não serão gravados)" itens={rel.erros} cor="text-ruim" />}
          {rel.avisos.length > 0 && <Lista titulo="Avisos (serão gravados, confira)" itens={rel.avisos} cor="text-alerta" />}
          {!rel.gravado && (
            <button type="button" onClick={gravar} disabled={pend || rel.ok === 0} className="min-h-11 rounded-lg bg-laranja px-5 text-sm font-bold text-black disabled:opacity-50">
              {pend ? 'Gravando…' : `Confirmar e gravar ${rel.ok.toLocaleString('pt-BR')} linha(s) válida(s)`}
            </button>
          )}
        </div>
      )}
    </div>
  )
}

function Lista({ titulo, itens, cor }: { titulo: string; itens: Relatorio['erros']; cor: string }) {
  return (
    <details open className="rounded-lg border border-borda p-3">
      <summary className={`cursor-pointer text-sm font-semibold ${cor}`}>{titulo} · {itens.length}{itens.length >= 200 ? '+ (mostrando os 200 primeiros)' : ''}</summary>
      <ul className="mt-2 grid max-h-64 gap-1 overflow-y-auto text-xs">
        {itens.map((e, i) => <li key={i} className="rounded bg-superficie-2 px-2 py-1">{e.linha ? `Linha ${e.linha} · ` : ''}<strong>{e.matricula}</strong> · {e.texto}</li>)}
      </ul>
    </details>
  )
}
