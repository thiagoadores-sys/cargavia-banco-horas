// Bases de importação de pessoal: colunas reconhecidas e textos de ajuda (usado no servidor e no navegador)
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
