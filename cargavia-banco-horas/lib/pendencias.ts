import { carregarDecisoes } from '@/lib/decisoes'
import { hoje } from '@/lib/fluxo'
import { acaoCompleta, type AcaoPlano } from '@/lib/processos'

type SB = Parameters<typeof carregarDecisoes>[0]
type Dec = Awaited<ReturnType<typeof carregarDecisoes>>[number]
export type Pend = { setor: number; nome: string; gestor: string; semResposta: number; vencidas: number; pendentes: number; atrasadas: number; reavaliar: number; cobradoHa: number | null }

export const situacaoAcao = (a: AcaoPlano, hj = hoje()) => (!acaoCompleta(a) ? 'pendente' : a.status !== 'feito' && a.prazo < hj ? 'atrasada' : a.status)

// Pendências por gestor (setor) e há quantas horas foi a última cobrança.
// "Sem resolver" = foi cobrado e ainda tem pendência; 24 h ou mais = escalar para a diretoria.
export async function pendenciasGestores(sb: SB, decs?: Dec[]) {
  const hj = hoje()
  const [todas, { data: cobs }] = await Promise.all([
    decs ? Promise.resolve(decs) : carregarDecisoes(sb),
    sb.from('cobrancas').select('setor_id, criado_em').order('criado_em', { ascending: false }).limit(2000),
  ])
  const ultima = new Map<number, string>()
  for (const c of (cobs ?? []) as { setor_id: number; criado_em: string }[]) if (!ultima.has(c.setor_id)) ultima.set(c.setor_id, c.criado_em)
  const agora = Date.now()
  const m = new Map<number, Pend>()
  const de = (d: Dec) => m.get(d.setor_id) ?? { setor: d.setor_id, nome: d.setor, gestor: d.gestor, semResposta: 0, vencidas: 0, pendentes: 0, atrasadas: 0, reavaliar: 0,
    cobradoHa: ultima.has(d.setor_id) ? Math.floor((agora - new Date(ultima.get(d.setor_id)!).getTime()) / 36e5) : null }
  for (const d of todas) {
    const x = de(d)
    if (d.status === 'aguardando') { x.semResposta++; if (d.prazo < hj) x.vencidas++ }
    if (d.tipo === 'processos' && d.plano_processos && d.status !== 'cancelada') {
      const p = d.plano_processos
      if (d.status === 'execucao' && p.proxima_avaliacao && p.proxima_avaliacao < hj && !p.resolvido_em) x.reavaliar++
      for (const a of p.acoes.filter((a) => a.o_que.trim())) { const s = situacaoAcao(a, hj); if (s === 'pendente') x.pendentes++; if (s === 'atrasada') x.atrasadas++ }
    }
    m.set(d.setor_id, x)
  }
  const comPend = [...m.values()].filter((x) => x.semResposta + x.pendentes + x.atrasadas + x.reavaliar > 0)
  const semResp = comPend.filter((x) => x.cobradoHa !== null)
  const escalar = semResp.filter((x) => x.cobradoHa! >= 24)
  comPend.sort((a, b) => Number((b.cobradoHa ?? -1) >= 24) - Number((a.cobradoHa ?? -1) >= 24) || b.vencidas + b.atrasadas - (a.vencidas + a.atrasadas) || b.semResposta + b.pendentes - (a.semResposta + a.pendentes))
  return { comPend, semResp, escalar }
}

export const resumoPend = (x: Pend) => [x.semResposta && `${x.semResposta} decisão(ões) sem resposta${x.vencidas ? ` (${x.vencidas} vencida(s))` : ''}`,
  x.pendentes && `${x.pendentes} ação(ões) pendente(s) de responder`, x.atrasadas && `${x.atrasadas} ação(ões) atrasada(s)`, x.reavaliar && `${x.reavaliar} reavaliação(ões) vencida(s)`].filter(Boolean).join(' · ')
