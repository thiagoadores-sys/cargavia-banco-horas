import type { Metadata } from 'next'
import { criarDecisao } from '@/app/actions/fluxo'
import { Aviso, Cabecalho, btnPrim, btnSec } from '@/components/fluxo/ui'
import { TIPOS, hoje, horasTxt, type Membro } from '@/lib/fluxo'
import { exigir } from '@/lib/perfil'
import { campo, card, select } from '@/lib/ui'

export const metadata: Metadata = { title: 'Nova decisão' }

export default async function NovaDecisao({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams
  const { supabase } = await exigir(['mestre', 'diretor'])
  const { data: setores } = await supabase.from('setores').select('id, nome, unidades(nome)').order('nome')
  const opcoes = ((setores ?? []) as unknown as { id: number; nome: string; unidades: { nome: string } | null }[])
    .map((s) => ({ id: s.id, nome: `${s.nome} · ${s.unidades?.nome ?? ''}` })).sort((a, b) => a.nome.localeCompare(b.nome))
  const setor = Number(sp.setor) || null
  const equipe = setor ? (((await supabase.rpc('f_equipe', { p_setor: setor })).data ?? []) as Membro[]).slice(0, 40) : []
  const prazo = new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10)

  return (
    <>
      <Cabecalho kicker="Plano de ação" titulo="Nova decisão" sub="O gestor do setor recebe uma notificação e responde: aceitar, propor outra data ou recusar com justificativa." />
      <div className="mb-4"><Aviso erro={sp.erro} /></div>
      <form method="get" className={`${card} mb-4 flex flex-wrap items-end gap-3 p-5`}>
        <label className="text-sm font-medium">1. Setor
          <select name="setor" defaultValue={setor ?? ''} className={`${select} ml-0 mt-1 block min-w-72`} required>
            <option value="" disabled>Escolha o setor</option>
            {opcoes.map((o) => <option key={o.id} value={o.id}>{o.nome}</option>)}
          </select>
        </label>
        <button className={btnSec}>Carregar pessoas</button>
      </form>
      {setor && (
        <form action={criarDecisao} className={`${card} grid gap-5 p-5 lg:grid-cols-[1fr_1.2fr]`}>
          <input type="hidden" name="setor" value={setor} />
          <div className="grid content-start gap-4">
            <label className="text-sm font-medium">2. Tipo
              <select name="tipo" className={`${campo}`} defaultValue="folgas">
                {Object.entries(TIPOS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </label>
            <label className="text-sm font-medium">Título
              <input name="titulo" required maxLength={120} placeholder="Ex.: Programar folgas para os 3 maiores bancos" className={campo} />
            </label>
            <label className="text-sm font-medium">Orientação ao gestor
              <textarea name="descricao" rows={3} placeholder="Ex.: Começar por quem passa de 150 h." className={campo} />
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label className="text-sm font-medium">Meta de redução (%)
                <input name="meta" type="number" min={0} max={100} step={1} defaultValue={10} className={campo} />
              </label>
              <label className="text-sm font-medium">Prazo
                <input name="prazo" type="date" min={hoje()} defaultValue={prazo} required className={campo} />
              </label>
            </div>
            <button className={btnPrim}>Enviar ao gestor</button>
          </div>
          <fieldset>
            <legend className="mb-2 text-sm font-medium">3. Pessoas (opcional · sem seleção = setor inteiro). Já marcamos quem passa de 100 h.</legend>
            <div className="max-h-[420px] overflow-y-auto rounded-xl border border-borda">
              {equipe.map((m) => (
                <label key={m.colaborador_id} className="flex items-center gap-3 border-b border-borda px-3 py-2 text-sm last:border-0">
                  <input type="checkbox" name="colab" value={m.colaborador_id} defaultChecked={Number(m.horas) >= 100} className="h-4 w-4 accent-[var(--cor-laranja)]" />
                  <span className="flex-1"><span className="font-medium">{m.nome}</span> <span className="text-xs text-suave">· {m.funcao} · {m.escala}</span></span>
                  <span className="font-semibold tabular-nums">{horasTxt(Number(m.horas))}</span>
                </label>
              ))}
            </div>
          </fieldset>
        </form>
      )}
    </>
  )
}
