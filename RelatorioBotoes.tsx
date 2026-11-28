'use client'
import { useState } from 'react'
import type PptxGenJS from 'pptxgenjs'
import { auditar } from '@/app/actions/extra'

export type DadosRelatorio = {
  semana: string; escopo: string; mes: string
  horas: number; horasAnt: number; horasBase: number; meta: number; alvo: number; valor: number; colaboradores: number
  top100: number; riscos: { faixa: string; n: number }[]
  evolucao: { rotulo: string; horas: number }[]
  ranking: { nome: string; horas: number; var: number }[]
  top: { nome: string; setor: string; horas: number; var: number }[]
  decisoes: { aguardando: number; execucao: number; justificar: number; eficazes: number; medidas: number }
}
const n0 = (v: number) => Math.round(v).toLocaleString('pt-BR')
const pc = (v: number) => `${(v * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`

// Gera o PowerPoint no próprio navegador (sem servidor) e registra a exportação na auditoria
async function gerarPptx(d: DadosRelatorio) {
  const Pptx = (await import('pptxgenjs')).default
  const pres = new Pptx()
  pres.layout = 'LAYOUT_WIDE'
  pres.title = `Cargavia · Resumo semanal ${d.semana}`
  const PRETO = '0B0B0C', LAR = 'FF7A1A', CINZA = 'A1A1AA', BRANCO = 'F4F4F5'
  const titulo = (s: PptxGenJS.Slide, t: string, sub?: string) => {
    s.background = { color: PRETO }
    s.addText(t, { x: 0.5, y: 0.35, w: 12.3, h: 0.8, fontSize: 26, bold: true, color: BRANCO, fontFace: 'Arial' })
    if (sub) s.addText(sub, { x: 0.5, y: 1.05, w: 12.3, h: 0.4, fontSize: 13, color: CINZA, fontFace: 'Arial' })
    s.addText(`Cargavia · ${d.escopo} · semana ${d.semana} · dados fictícios`, { x: 0.5, y: 7.0, w: 12.3, h: 0.3, fontSize: 9, color: '71717A', fontFace: 'Arial' })
  }
  const reduzido = d.horasBase - d.horas
  let s = pres.addSlide(); s.background = { color: PRETO }
  s.addShape(pres.ShapeType.roundRect, { x: 0.6, y: 0.6, w: 0.7, h: 0.7, fill: { color: LAR }, rectRadius: 0.12 })
  s.addText('Cargavia', { x: 1.45, y: 0.6, w: 6, h: 0.7, fontSize: 28, bold: true, color: BRANCO, fontFace: 'Arial' })
  s.addText(`Resumo semanal do banco de horas`, { x: 0.6, y: 2.4, w: 12, h: 0.9, fontSize: 40, bold: true, color: BRANCO, fontFace: 'Arial' })
  s.addText(`${d.escopo} · semana ${d.semana}`, { x: 0.6, y: 3.3, w: 12, h: 0.6, fontSize: 20, color: LAR, fontFace: 'Arial' })
  s.addText(reduzido >= 0 ? `Reduzimos ${n0(reduzido)} h no mês (${pc(reduzido / d.horasBase)}); meta é ${pc(d.meta)}.` : `O banco subiu ${n0(-reduzido)} h no mês; a meta é reduzir ${pc(d.meta)}.`,
    { x: 0.6, y: 4.4, w: 12, h: 0.6, fontSize: 18, color: CINZA, fontFace: 'Arial' })

  s = pres.addSlide(); titulo(s, `Banco em ${n0(d.horas)} h: ${d.horas > d.horasAnt ? '+' : '−'}${n0(Math.abs(d.horas - d.horasAnt))} h na semana`, `Meta de ${d.mes}: chegar a ${n0(d.alvo)} h`)
  const kpis: [string, string][] = [['Banco atual', `${n0(d.horas)} h`], ['Início do mês', `${n0(d.horasBase)} h`], ['Alvo do mês', `${n0(d.alvo)} h`], ['Passivo se pago', d.valor.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 })]]
  kpis.forEach(([t, v], i) => {
    s.addShape(pres.ShapeType.roundRect, { x: 0.5 + i * 3.1, y: 1.7, w: 2.9, h: 1.4, fill: { color: '141416' }, line: { color: i === 0 ? LAR : '2A2A2E' }, rectRadius: 0.1 })
    s.addText(t, { x: 0.7 + i * 3.1, y: 1.8, w: 2.6, h: 0.4, fontSize: 12, color: CINZA, fontFace: 'Arial' })
    s.addText(v, { x: 0.7 + i * 3.1, y: 2.2, w: 2.6, h: 0.7, fontSize: 24, bold: true, color: BRANCO, fontFace: 'Arial' })
  })
  s.addChart(pres.ChartType.line, [{ name: 'Banco (h)', labels: d.evolucao.map((e) => e.rotulo.slice(0, 5)), values: d.evolucao.map((e) => Math.round(e.horas)) }], {
    x: 0.5, y: 3.4, w: 12.3, h: 3.4, chartColors: [LAR], lineSize: 2, showLegend: false, catAxisLabelColor: CINZA, valAxisLabelColor: CINZA,
    valGridLine: { color: '2A2A2E', size: 0.5 }, catGridLine: { style: 'none' }, catAxisLabelFontSize: 9, valAxisLabelFontSize: 9,
  })

  s = pres.addSlide(); titulo(s, 'Onde está o banco', 'Por unidade, com a variação da semana')
  s.addTable([[{ text: 'Unidade', options: { bold: true, color: CINZA } }, { text: 'Banco (h)', options: { bold: true, color: CINZA, align: 'right' } }, { text: 'Semana', options: { bold: true, color: CINZA, align: 'right' } }],
    ...d.ranking.map((r) => [{ text: r.nome, options: { color: BRANCO } }, { text: n0(r.horas), options: { color: BRANCO, align: 'right' as const } }, { text: `${r.var > 0 ? '▲ +' : '▼ '}${n0(r.var)}`, options: { color: r.var > 0 ? 'F87171' : '4ADE80', align: 'right' as const } }])],
    { x: 0.5, y: 1.6, w: 7.5, fontSize: 12, fontFace: 'Arial', border: { type: 'solid', color: '2A2A2E', pt: 0.5 }, fill: { color: '141416' } })
  s.addText(d.riscos.map((r) => `${r.faixa}: ${r.n} pessoas`).join('\n'), { x: 8.5, y: 1.6, w: 4.3, h: 2.5, fontSize: 14, color: BRANCO, fontFace: 'Arial', valign: 'top' })

  s = pres.addSlide(); titulo(s, `Top 10 maiores bancos · Top 100 concentra ${pc(d.top100 / d.horas)}`, 'Quem precisa de folga primeiro')
  s.addTable([[{ text: 'Pessoa', options: { bold: true, color: CINZA } }, { text: 'Setor', options: { bold: true, color: CINZA } }, { text: 'Banco (h)', options: { bold: true, color: CINZA, align: 'right' } }, { text: 'Semana', options: { bold: true, color: CINZA, align: 'right' } }],
    ...d.top.map((r) => [{ text: r.nome, options: { color: BRANCO } }, { text: r.setor, options: { color: CINZA } }, { text: n0(r.horas), options: { color: BRANCO, align: 'right' as const } }, { text: `${r.var > 0 ? '+' : ''}${n0(r.var)}`, options: { color: r.var > 0 ? 'F87171' : '4ADE80', align: 'right' as const } }])],
    { x: 0.5, y: 1.6, w: 12.3, fontSize: 12, fontFace: 'Arial', border: { type: 'solid', color: '2A2A2E', pt: 0.5 }, fill: { color: '141416' } })

  s = pres.addSlide(); titulo(s, `Plano de ação: ${d.decisoes.eficazes} de ${d.decisoes.medidas} decisões medidas foram eficazes`, 'Situação das decisões da diretoria')
  ;([['Aguardando gestor', d.decisoes.aguardando], ['Em execução', d.decisoes.execucao], ['Precisam de justificativa', d.decisoes.justificar]] as [string, number][]).forEach(([t, v], i) => {
    s.addText(String(v), { x: 0.5 + i * 4.1, y: 1.9, w: 3.9, h: 1.2, fontSize: 54, bold: true, color: i === 2 ? 'F87171' : LAR, fontFace: 'Arial' })
    s.addText(t, { x: 0.5 + i * 4.1, y: 3.1, w: 3.9, h: 0.5, fontSize: 16, color: BRANCO, fontFace: 'Arial' })
  })
  await pres.writeFile({ fileName: `cargavia-resumo-${d.semana.replace(/[^0-9]+/g, '-')}.pptx` })
}

export function RelatorioBotoes({ dados }: { dados: DadosRelatorio }) {
  const [gerando, setGerando] = useState(false)
  return (
    <div className="nao-imprimir flex flex-wrap gap-2">
      <button disabled={gerando} onClick={async () => { setGerando(true); try { await gerarPptx(dados); await auditar('Relatório exportado', `PowerPoint · ${dados.escopo} · ${dados.semana}`) } finally { setGerando(false) } }}
        className="min-h-11 rounded-xl bg-laranja px-5 font-bold text-black hover:bg-laranja-forte disabled:opacity-60">{gerando ? 'Gerando…' : 'Baixar PowerPoint'}</button>
      <button onClick={async () => { await auditar('Relatório exportado', `PDF · ${dados.escopo} · ${dados.semana}`); window.print() }}
        className="min-h-11 rounded-xl border border-borda px-5 font-semibold hover:border-laranja">Baixar PDF</button>
    </div>
  )
}
