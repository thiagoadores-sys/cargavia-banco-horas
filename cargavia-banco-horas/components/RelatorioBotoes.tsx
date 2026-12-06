'use client'
import { useState } from 'react'
import type PptxGenJS from 'pptxgenjs'
import { auditar } from '@/app/actions/extra'
import { FORMATOS, type Analise, type Extra, type Formato } from '@/lib/relatorio'

const n0 = (v: number) => Math.round(v).toLocaleString('pt-BR')
const n1 = (v: number) => v.toLocaleString('pt-BR', { maximumFractionDigits: 1 })
const pc = (v: number) => `${(v * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`
const sn = (v: number) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${n0(Math.abs(v))}`
const brl = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 })

// Paleta da marca (preto + laranja); verde/vermelho só para status
const C = { fundo: '0B0B0C', card: '141416', borda: '2A2A2E', texto: 'F4F4F5', suave: 'A1A1AA', neutro: '71717A', lar: 'FF7A1A', bom: '4ADE80', ruim: 'F87171', alerta: 'FBBF24' }
const F = 'Arial'

// Gera o PowerPoint no navegador (nada vai para servidor externo)
async function gerarPptx(a: Analise, ex: Extra, formato: Formato) {
  const fm = FORMATOS[formato]
  const tem = (id: string) => (fm.secoes as readonly string[]).includes(id)
  const Pptx = (await import('pptxgenjs')).default
  const pres = new Pptx()
  pres.layout = 'LAYOUT_WIDE' // 13,33 × 7,5 pol.
  pres.title = `Cargavia · Relatório ${fm.titulo.toLowerCase()} (${fm.para}) ${a.semana}`
  pres.company = 'Cargavia Logística (fictícia)'
  let n = 0

  const base = (titulo: string, sub?: string) => {
    const s = pres.addSlide(); n++
    s.background = { color: C.fundo }
    s.addText(titulo, { x: 0.5, y: 0.3, w: 12.3, h: 0.75, fontSize: 24, bold: true, color: C.texto, fontFace: F, fit: 'shrink', isTextBox: true })
    if (sub) s.addText(sub, { x: 0.5, y: 1.0, w: 12.3, h: 0.4, fontSize: 13, color: C.suave, fontFace: F, isTextBox: true })
    s.addText(`Cargavia · ${a.escopo} · semana ${a.semana} · dados fictícios`, { x: 0.5, y: 7.05, w: 10, h: 0.3, fontSize: 9, color: C.neutro, fontFace: F, isTextBox: true })
    s.addText(String(n), { x: 12.3, y: 7.05, w: 0.5, h: 0.3, fontSize: 9, color: C.neutro, align: 'right', fontFace: F, isTextBox: true })
    return s
  }
  const card = (s: PptxGenJS.Slide, x: number, y: number, w: number, h: number, rotulo: string, valor: string, det?: string, destaque?: boolean, cor?: string) => {
    s.addShape(pres.ShapeType.roundRect, { x, y, w, h, fill: { color: C.card }, line: { color: destaque ? C.lar : C.borda, width: 1 }, rectRadius: 0.08 })
    s.addText(rotulo, { x: x + 0.2, y: y + 0.12, w: w - 0.4, h: 0.3, fontSize: 11, color: C.suave, fontFace: F, isTextBox: true })
    s.addText(valor, { x: x + 0.2, y: y + 0.42, w: w - 0.4, h: 0.55, fontSize: 22, bold: true, color: cor ?? C.texto, fontFace: F, fit: 'shrink', isTextBox: true })
    if (det) s.addText(det, { x: x + 0.2, y: y + 0.97, w: w - 0.4, h: h - 1.05, fontSize: 10, color: C.suave, fontFace: F, valign: 'top', isTextBox: true })
  }
  type Cel = { text: string; options?: PptxGenJS.TableCellProps }
  const tabela = (s: PptxGenJS.Slide, cab: string[], linhas: (string | Cel)[][], x: number, y: number, w: number, colW?: number[], fs = 11) => {
    const head: Cel[] = cab.map((t, i) => ({ text: t, options: { bold: true, color: C.suave, fill: { color: '1C1C1F' }, align: i === 0 ? 'left' : 'left' } }))
    const corpo: Cel[][] = linhas.map((l) => l.map((c) => (typeof c === 'string' ? { text: c, options: { color: C.texto } } : c)))
    s.addTable([head, ...corpo], { x, y, w, colW, fontSize: fs, fontFace: F, fill: { color: C.card }, border: { type: 'solid', color: C.borda, pt: 0.5 }, valign: 'middle' })
  }
  const cor = (v: number, menorMelhor = true) => ({ text: `${v > 0 ? '▲ ' : v < 0 ? '▼ ' : ''}${sn(v)} h`, options: { color: (menorMelhor ? v > 0 : v < 0) ? C.ruim : v === 0 ? C.suave : C.bom } })
  const k = a.kpis

  // 1. Capa
  let s = pres.addSlide(); n++
  s.background = { color: C.fundo }
  s.addShape(pres.ShapeType.roundRect, { x: 0.6, y: 0.6, w: 0.75, h: 0.75, fill: { color: C.lar }, rectRadius: 0.14 })
  s.addText('Cargavia', { x: 1.5, y: 0.62, w: 6, h: 0.7, fontSize: 28, bold: true, color: C.texto, fontFace: F, isTextBox: true })
  s.addText(`Relatório ${fm.titulo.toLowerCase()} · ${fm.para}`, { x: 0.6, y: 2.2, w: 12, h: 1, fontSize: 40, bold: true, color: C.texto, fontFace: F, isTextBox: true })
  s.addText(`${a.escopo} · semana ${a.semana}`, { x: 0.6, y: 3.2, w: 12, h: 0.6, fontSize: 22, color: C.lar, fontFace: F, isTextBox: true })
  s.addText(a.kpis.status, { x: 0.6, y: 4.1, w: 12, h: 0.6, fontSize: 18, color: a.kpis.noRitmo ? C.bom : C.ruim, fontFace: F, isTextBox: true })
  s.addText(`Gerado em ${a.geradoEm} · empresa e dados fictícios (portfólio)`, { x: 0.6, y: 6.7, w: 12, h: 0.4, fontSize: 11, color: C.neutro, fontFace: F, isTextBox: true })

  if (tem('resumo')) {
  // 2. Resumo executivo
  s = base('Resumo da semana', 'O que a diretoria precisa saber em 1 minuto')
  card(s, 0.5, 1.6, 2.9, 1.5, 'Banco atual', `${n0(k.horas)} h`, `${sn(k.horas - k.horasAnt)} h na semana`, true)
  card(s, 3.6, 1.6, 2.9, 1.5, 'Início do mês → alvo', `${n0(k.horasBase)} → ${n0(k.alvo)} h`, `meta −${pc(k.meta)}`)
  card(s, 6.7, 1.6, 2.9, 1.5, 'Passivo se pago', brl(k.valor), `${n1(k.porPessoa)} h por pessoa`)
  card(s, 9.8, 1.6, 3.0, 1.5, 'Pessoas no escopo', n0(k.pessoas), `Top 100 = ${pc(k.horas ? k.top100 / k.horas : 0)} do banco`)
  s.addText(a.resumo.map((t) => ({ text: t, options: { bullet: true, breakLine: true } })), { x: 0.5, y: 3.35, w: 12.3, h: 3.5, fontSize: 14, color: C.texto, fontFace: F, valign: 'top', paraSpaceAfter: 6, isTextBox: true })
  }

  if (tem('evolucao')) {
  // 3. Evolução e previsão
  s = base(`Evolução e previsão: em 5 semanas ≈ ${n0(a.previsao.at(-1)?.horas ?? k.horas)} h`, 'Histórico das últimas 12 semanas e tendência das próximas 5 (estimativa linear)')
  const rot = [...a.evolucao.map((e) => e.rotulo.slice(0, 5)), ...a.previsao.map((p) => p.rotulo)]
  s.addChart(pres.ChartType.line, [
    { name: 'Banco (histórico e previsão +1 a +5)', labels: rot, values: [...a.evolucao.map((e) => Math.round(e.horas)), ...a.previsao.map((p) => Math.round(p.horas))] },
    { name: 'Alvo do mês', labels: rot, values: rot.map(() => Math.round(k.alvo)) },
  ], { x: 0.5, y: 1.55, w: 12.3, h: 5.3, chartColors: [C.lar, C.bom], lineSize: 2, lineDataSymbol: 'circle', lineDataSymbolSize: 5, showLegend: true, legendPos: 'b', legendColor: C.suave,
    catAxisLabelColor: C.suave, valAxisLabelColor: C.suave, valGridLine: { color: C.borda, size: 0.5 }, catGridLine: { style: 'none' }, catAxisLabelFontSize: 9, valAxisLabelFontSize: 9, legendFontSize: 10, valAxisLabelFormatCode: '#,##0' })
  }

  if (tem('gargalos')) {
  // 4. Gargalos
  s = base('Onde está o maior gargalo', 'Pontos de maior pressão nesta semana')
  a.gargalos.slice(0, 6).forEach((g, i) => {
    const x = 0.5 + (i % 3) * 4.15, y = 1.6 + Math.floor(i / 3) * 2.6
    s.addShape(pres.ShapeType.roundRect, { x, y, w: 3.95, h: 2.4, fill: { color: C.card }, line: { color: i === 0 ? C.lar : C.borda }, rectRadius: 0.08 })
    s.addText(String(i + 1), { x: x + 0.2, y: y + 0.15, w: 0.5, h: 0.5, fontSize: 20, bold: true, color: C.lar, fontFace: F, isTextBox: true })
    s.addText(g.titulo, { x: x + 0.2, y: y + 0.65, w: 3.55, h: 0.75, fontSize: 14, bold: true, color: C.texto, fontFace: F, valign: 'top', fit: 'shrink', isTextBox: true })
    s.addText(g.texto, { x: x + 0.2, y: y + 1.4, w: 3.55, h: 0.9, fontSize: 11, color: C.suave, fontFace: F, valign: 'top', isTextBox: true })
  })
  }

  if (tem('faixas')) {
  // 5. Proporção de funcionários
  const altos = a.faixas[0].n + a.faixas[1].n
  s = base(`${pc(altos / Math.max(1, k.pessoas))} das pessoas têm mais de 100 h de banco`, 'Distribuição do quadro por faixa de banco de horas')
  s.addChart(pres.ChartType.bar, [{ name: 'Pessoas', labels: [...a.faixas].reverse().map((f) => f.faixa), values: [...a.faixas].reverse().map((f) => f.n) }], {
    x: 0.5, y: 1.55, w: 7.2, h: 5.2, barDir: 'bar', chartColors: [C.lar], showValue: true, dataLabelColor: C.texto, dataLabelFontSize: 10, dataLabelPosition: 'outEnd',
    catAxisLabelColor: C.suave, valAxisHidden: true, valGridLine: { style: 'none' }, catGridLine: { style: 'none' }, showLegend: false, catAxisLabelFontSize: 11 })
  tabela(s, ['Faixa', 'Pessoas', '% do quadro'], a.faixas.map((f) => [f.faixa, n0(f.n), pc(f.pct)]), 8.0, 1.7, 4.8, [2.2, 1.2, 1.4], 12)
  s.addText(`Acima de 180 h: prioridade de folga (risco de passivo e trabalhista).\nAté 30 h: ${pc(a.faixas[4].pct)} do quadro, sem pressão.`, { x: 8.0, y: 4.6, w: 4.8, h: 1.6, fontSize: 12, color: C.suave, fontFace: F, valign: 'top', isTextBox: true })
  }

  if (tem('unidades')) {
  // 6. Unidades
  s = base('Banco por unidade', 'Horas totais, variação da semana e concentração por pessoa')
  s.addChart(pres.ChartType.bar, [{ name: 'Banco (h)', labels: [...a.unidades].reverse().map((u) => u.nome), values: [...a.unidades].reverse().map((u) => Math.round(u.horas)) }], {
    x: 0.5, y: 1.55, w: 5.6, h: 5.2, barDir: 'bar', chartColors: [C.lar], showValue: true, dataLabelColor: C.texto, dataLabelFontSize: 9, dataLabelPosition: 'outEnd', dataLabelFormatCode: '#,##0',
    catAxisLabelColor: C.suave, valAxisHidden: true, valGridLine: { style: 'none' }, catGridLine: { style: 'none' }, showLegend: false, catAxisLabelFontSize: 10 })
  tabela(s, ['Unidade', 'Semana', 'Pessoas', 'h/pessoa', '>100 h'], a.unidades.map((u) => [u.nome, cor(u.var), n0(u.pessoas), n1(u.porPessoa), n0(u.acima100)]), 6.4, 1.65, 6.4, [2.0, 1.4, 1.0, 1.0, 1.0], 11)
  }

  if (tem('setores')) {
  // 7. Setores que subiram / caíram
  s = base('Setores que mais subiram e mais caíram na semana', 'Onde agir primeiro e o que está funcionando')
  s.addText('Mais subiram', { x: 0.5, y: 1.5, w: 6, h: 0.4, fontSize: 14, bold: true, color: C.ruim, fontFace: F, isTextBox: true })
  tabela(s, ['Setor', 'Semana', 'Banco'], a.setoresAlta.map((x) => [x.nome, cor(x.var), `${n0(x.horas)} h`]), 0.5, 1.95, 6.0, [3.6, 1.2, 1.2])
  s.addText('Mais caíram', { x: 6.8, y: 1.5, w: 6, h: 0.4, fontSize: 14, bold: true, color: C.bom, fontFace: F, isTextBox: true })
  tabela(s, ['Setor', 'Semana', 'Banco'], a.setoresQueda.map((x) => [x.nome, cor(x.var), `${n0(x.horas)} h`]), 6.8, 1.95, 6.0, [3.6, 1.2, 1.2])
  }

  if (tem('capacidade')) {
  // 8. Capacidade
  const cp = a.capacidade
  s = base(`Capacidade efetiva de ${pc(cp.efetiva)}: ${n0(cp.ferias + cp.vagas)} posições sem gente trabalhando`, 'Férias e vagas abertas explicam parte da alta: quem fica cobre quem falta')
  card(s, 0.5, 1.7, 3.0, 1.5, 'Limite do quadro', n0(cp.limite), 'posições previstas')
  card(s, 3.65, 1.7, 3.0, 1.5, 'Ocupado', n0(cp.ocupado), `${pc(cp.limite ? cp.ocupado / cp.limite : 0)} do limite`)
  card(s, 6.8, 1.7, 3.0, 1.5, 'De férias', n0(cp.ferias), `${pc(cp.ocupado ? cp.ferias / cp.ocupado : 0)} do time`)
  card(s, 9.95, 1.7, 2.85, 1.5, 'Vagas abertas', n0(cp.vagas), `${pc(cp.limite ? cp.vagas / cp.limite : 0)} do limite`, true, C.lar)
  s.addChart(pres.ChartType.doughnut, [{ name: 'Quadro', labels: ['Trabalhando', 'Férias', 'Vagas'], values: [Math.max(0, cp.ocupado - cp.ferias), cp.ferias, cp.vagas] }], {
    x: 3.9, y: 3.4, w: 5.5, h: 3.5, chartColors: [C.neutro, 'FFB066', C.lar], holeSize: 60, showLegend: true, legendPos: 'r', legendColor: C.suave, showPercent: true, dataLabelColor: C.texto, dataLabelFontSize: 10 })
  }

  if (tem('quadrantes')) {
  // 9. Contratar × compensar
  const q = a.quadrantes
  s = base(`Contratar × compensar: ${q[0].total} precisam de gente, ${q[1].total} de folgas, ${q[4]?.total ?? 0} de rever processos`, 'Falta de pessoal (vagas ÷ limite) × banco por pessoa · administrativos com quadro completo: rever processos')
  const lq = q.length, wq = (12.3 - (lq - 1) * 0.15) / lq
  q.forEach((x, i) => card(s, 0.5 + i * (wq + 0.15), 1.55, wq, 1.25, x.nome, `${x.total} setores`, undefined, i < 2 || i === 4, i === 0 ? C.lar : i === 4 ? '60A5FA' : undefined))
  s.addText('Contratar (falta gente e banco alto)', { x: 0.5, y: 3.0, w: 6, h: 0.35, fontSize: 13, bold: true, color: C.lar, fontFace: F, isTextBox: true })
  tabela(s, ['Setor', 'Vagas', 'h/pessoa', 'Banco'], q[0].setores.map((x) => [x.nome, `${x.vagas} (${pc(x.defasagem)})`, n1(x.hp), `${n0(x.horas)} h`]), 0.5, 3.4, 6.0, [3.0, 1.1, 0.9, 1.0], 10)
  s.addText('Compensar folgas (quadro completo, banco alto)', { x: 6.8, y: 3.0, w: 6, h: 0.35, fontSize: 13, bold: true, color: 'FFB066', fontFace: F, isTextBox: true })
  tabela(s, ['Setor', 'h/pessoa', 'Banco', 'Dias de folga'], q[1].setores.map((x) => [x.nome, n1(x.hp), `${n0(x.horas)} h`, n0(x.horas / 8.8)]), 6.8, 3.4, 6.0, [3.0, 0.9, 1.0, 1.1], 10)
  }

  if (tem('causas')) {
  // 10. Possíveis causas
  s = base('Possíveis causas', 'Leitura dos dados: hipóteses para confirmar com os gestores')
  tabela(s, ['Onde', 'Causa provável', 'Evidência nos dados'], a.causas.slice(0, 8).map((c) => [c.alvo, { text: c.causa, options: { bold: true, color: C.lar } }, c.evidencia]), 0.5, 1.6, 12.3, [3.2, 2.9, 6.2], 13)
  }

  if (tem('planos')) {
  // 11. Planos de ação sugeridos
  s = base('Planos de ação sugeridos', 'Do mais urgente ao acompanhamento')
  tabela(s, ['#', 'Ação', 'Para quem', 'Impacto esperado', 'Dono'], a.planos.map((p, i) => [String(i + 1), { text: p.acao, options: { bold: true, color: C.texto } }, p.alvo, p.impacto, p.dono]), 0.5, 1.6, 12.3, [0.4, 3.6, 2.6, 3.7, 2.0], 13)
  }

  if (tem('eficacia')) {
  // 12. Eficácia: foram bem
  const ef = a.decisoes.eficacia
  s = base(`Plano de ação: ${ef === null ? 'sem decisões medidas' : `${pc(ef)} das decisões medidas foram eficazes`}`, 'Setores que foram bem nas ações (atingiram a meta de redução)')
  card(s, 0.5, 1.55, 2.95, 1.2, 'Aguardando gestor', n0(a.decisoes.aguardando))
  card(s, 3.6, 1.55, 2.95, 1.2, 'Em execução', n0(a.decisoes.execucao), undefined, true)
  card(s, 6.7, 1.55, 2.95, 1.2, 'Pedem justificativa', n0(a.decisoes.justificar), undefined, false, a.decisoes.justificar ? C.ruim : undefined)
  card(s, 9.8, 1.55, 3.0, 1.2, 'Concluídas', n0(a.decisoes.concluidas))
  tabela(s, ['Decisão', 'Setor', 'Gestor', 'Resultado', 'Meta'], a.eficazes.length ? a.eficazes.map((d) => [d.titulo, d.setor, d.gestor, { text: pc(d.var), options: { color: C.bom, bold: true } }, `−${pc(d.meta)}`])
    : [['Nenhuma decisão eficaz medida ainda', '', '', '', '']], 0.5, 3.0, 12.3, [3.6, 3.3, 2.2, 1.6, 1.6], 12)
  }

  if (tem('eficacia')) {
  // 13. Eficácia: não funcionaram
  s = base('Ações sem eficácia', 'Decisões em que o banco não caiu, com o motivo informado pelo gestor')
  tabela(s, ['Decisão', 'Setor', 'Gestor', 'Resultado', 'Motivo'], a.naoEficazes.length ? a.naoEficazes.map((d) => [d.titulo, d.setor, d.gestor, { text: pc(d.var), options: { color: C.ruim, bold: true } }, d.motivo])
    : [['Nenhuma decisão sem eficácia', '', '', '', '']], 0.5, 1.6, 12.3, [3.0, 2.9, 1.8, 1.3, 3.3], 12)
  s.addText('Causas externas aceitas pela diretoria (demanda, férias, vagas) não contam contra o gestor na eficácia ajustada.', { x: 0.5, y: 6.5, w: 12.3, h: 0.4, fontSize: 11, color: C.suave, fontFace: F, isTextBox: true })
  }

  // Slides dos formatos por perfil
  if (tem('custo')) {
    s = base(`Custo real do banco: ${brl(ex.custo.completo)}`, 'Hora extra pela convenção de cada colaborador + DSR, férias e 13º e FGTS')
    card(s, 0.5, 1.6, 4.0, 1.5, 'Só a hora extra (conta manual)', brl(ex.custo.so))
    card(s, 4.65, 1.6, 4.0, 1.5, 'Com reflexos e encargos', brl(ex.custo.completo), undefined, true, C.lar)
    card(s, 8.8, 1.6, 4.0, 1.5, 'Diferença', `+${pc(ex.custo.so ? ex.custo.completo / ex.custo.so - 1 : 0)}`)
    if (ex.custo.convencoes.length) tabela(s, ['Convenção', 'Pessoas', 'Passivo real'], ex.custo.convencoes.map((c) => [c.nome, n0(c.pessoas), brl(c.completo)]), 0.5, 3.4, 12.3, [7.3, 2.0, 3.0], 12)
  }
  if (tem('vencimentos')) {
    const v = ex.vencimentos
    s = base(`${n0(v.a30)} h vencem em até 30 dias (${n0(v.pessoas30)} pessoas)`, `Folga antes do vencimento evita ≈ ${brl(v.a30 * v.valorHora)} em pagamento`)
    ;([['Até 30 dias', v.a30, true], ['31 a 60 dias', v.a60, false], ['61 a 90 dias', v.a90, false], ['91 a 180 dias', v.a180, false]] as [string, number, boolean][]).forEach(([t, h, d], i) =>
      card(s, 0.5 + i * 3.1, 1.6, 2.95, 1.6, t, `${n0(h)} h`, `≈ ${brl(h * v.valorHora)} se pagas`, d, d ? C.lar : undefined))
  }
  if (tem('pessoal')) {
    const pp = ex.pessoal
    s = base('Indicadores de pessoal', 'Turnover, absenteísmo, horas extras pagas e férias')
    card(s, 0.5, 1.6, 2.95, 1.9, 'Turnover', pc(pp.turnover), `${n0(pp.adm)} admissões · ${n0(pp.desl)} desligamentos · HC ${n0(pp.hc)}`)
    card(s, 3.6, 1.6, 2.95, 1.9, 'Absenteísmo', pc(pp.absPct), `${n0(pp.absH)} h · atestado ${n0(pp.atestado)} h · faltas ${n0(pp.falta)} h`)
    card(s, 6.7, 1.6, 2.95, 1.9, 'Horas extras pagas', brl(pp.heFolhaV + pp.heResV), `Folha ${brl(pp.heFolhaV)} · rescisão ${brl(pp.heResV)}`, true)
    card(s, 9.8, 1.6, 3.0, 1.9, 'Férias no período', `${n0(pp.ferias)} pessoas`)
  }
  if (tem('vagas')) {
    s = base(`Vagas abertas por função (${ex.vagas.reduce((t, v) => t + v.qtd, 0)} no escopo)`, 'Prioridades da Presidência primeiro')
    tabela(s, ['Setor', 'Função', 'Vagas', 'Situação', 'Prazo'], ex.vagas.length ? ex.vagas.map((v) => [v.setor, v.funcao, n0(v.qtd), `${v.status === 'em_andamento' ? 'Em andamento' : 'Aberta'}${v.prioridade ? ' · prioridade' : ''}`, v.prazo ? v.prazo.split('-').reverse().join('/') : '—'])
      : [['Nenhuma vaga aberta', '', '', '', '']], 0.5, 1.6, 12.3, [4.0, 3.3, 1.0, 2.4, 1.6], 11)
  }
  if (tem('abertas')) {
    s = base(`Decisões em aberto (${ex.abertas.length})`, 'Pela data de prazo · inclui o andamento dos planos de revisão de processos')
    tabela(s, ['Decisão', 'Setor', 'Gestor', 'Situação', 'Prazo'], ex.abertas.length ? ex.abertas.map((d) => [d.plano ? `${d.titulo} · ${d.plano}` : d.titulo, d.setor, d.gestor, d.status, d.prazo.split('-').reverse().join('/')])
      : [['Nenhuma decisão em aberto', '', '', '', '']], 0.5, 1.6, 12.3, [4.3, 3.0, 2.0, 1.8, 1.2], 11)
  }
  if (tem('gestores')) {
    s = base('Eficácia por gestor', 'Decisões medidas que atingiram a meta de redução')
    tabela(s, ['Gestor', 'Decisões', 'Medidas', 'Eficazes', 'Eficácia', 'Em aberto'], ex.gestores.length ? ex.gestores.map((g) => [g.gestor, n0(g.decisoes), n0(g.medidas), n0(g.eficazes),
      g.pct === null ? '—' : { text: pc(g.pct), options: { bold: true, color: g.pct >= 0.6 ? C.bom : g.pct >= 0.3 ? C.alerta : C.ruim } }, n0(g.abertas)]) : [['Sem decisões', '', '', '', '', '']], 0.5, 1.6, 12.3, [4.3, 1.6, 1.6, 1.6, 1.6, 1.6], 12)
  }

  if (tem('top')) {
  // 14. Top 10 e vencimentos
  s = base(`Top 10 maiores bancos · ${n0(a.vencer30.horas)} h vencem em 30 dias`, `Quem precisa de folga primeiro · vencimento evita ≈ ${brl(a.vencer30.valor)} em pagamento`)
  tabela(s, ['Pessoa', 'Setor', 'Banco', 'Semana', 'Dias de folga'], a.top.map((t) => [t.nome, t.setor, `${n0(t.horas)} h`, cor(t.var), n1(t.dias)]), 0.5, 1.6, 12.3, [3.0, 4.3, 1.5, 1.7, 1.8], 11)
  }

  if (tem('proximos')) {
  // 15. Próximos passos
  s = base('Próximos passos', 'Para sair da reunião com dono e prazo')
  const passos = [
    'Enviar as decisões desta reunião aos gestores pelo painel (Top 100 ou Contratar × compensar): uma notificação por setor.',
    'RH: aprovar as folgas pendentes e acelerar a reposição das vagas dos setores em "Contratar".',
    'Gestores: confirmar as folgas da semana (Sim/Não/Remarcar) e responder às decisões em até 2 dias úteis.',
    'Diretoria: avaliar recusas e justificativas no Plano de ação; medir as decisões vencidas.',
    'Próxima reunião: comparar o banco com o alvo do mês e revisar este resumo.',
  ]
  s.addText(passos.map((t) => ({ text: t, options: { bullet: { type: 'number' as const }, breakLine: true } })), { x: 0.5, y: 1.6, w: 12.3, h: 4.8, fontSize: 16, color: C.texto, fontFace: F, valign: 'top', paraSpaceAfter: 10, isTextBox: true })
  }

  await pres.writeFile({ fileName: `cargavia-${formato}-${a.semana.replace(/[^0-9]+/g, '-')}.pptx` })
}

export function RelatorioBotoes({ dados, extra, formato }: { dados: Analise; extra: Extra; formato: Formato }) {
  const [gerando, setGerando] = useState(false)
  const [erro, setErro] = useState('')
  return (
    <div className="nao-imprimir flex flex-wrap items-center gap-2">
      <button disabled={gerando} onClick={async () => {
        setGerando(true); setErro('')
        try { await gerarPptx(dados, extra, formato); await auditar('Relatório exportado', `PowerPoint · ${FORMATOS[formato].titulo} · ${dados.escopo} · ${dados.semana}`) }
        catch (e) { setErro('Não foi possível gerar o PowerPoint. Tente de novo.'); console.error(e) }
        finally { setGerando(false) }
      }} className="min-h-11 rounded-xl bg-laranja px-5 font-bold text-black hover:bg-laranja-forte disabled:opacity-60">{gerando ? 'Gerando…' : `Baixar PowerPoint · ${FORMATOS[formato].titulo}`}</button>
      <button onClick={async () => { await auditar('Relatório exportado', `PDF · ${FORMATOS[formato].titulo} · ${dados.escopo} · ${dados.semana}`); window.print() }}
        className="min-h-11 rounded-xl border border-borda px-5 font-semibold hover:border-laranja">Baixar PDF</button>
      {erro && <span role="alert" className="text-sm text-ruim">{erro}</span>}
    </div>
  )
}
