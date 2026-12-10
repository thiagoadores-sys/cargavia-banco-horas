'use client'
import { useActionState, useEffect, useState } from 'react'
import { salvarConvencao, type Retorno } from '@/app/actions/extra'

export type Convencao = {
  id: number; nome: string; sindicato: string; adicional_util: number; adicional_domingo: number; adicional_feriado: number
  prazo_individual_meses: number; prazo_coletivo_meses: number; divisor_padrao: number; regra_descricao: string; regra_confirmada: boolean; vencimento?: string
  modo_he?: string; valor_he_util?: number | null; valor_he_domingo?: number | null; valor_he_feriado?: number | null
  reflexo_dsr?: number; reflexo_ferias_13?: number; encargo_fgts?: number
}
const pct = (v: number) => String(Math.round(Number(v) * 10000) / 100)

// Convenção cadastrada abre só para leitura; "Editar" libera os campos e "Cancelar" volta os valores salvos
export function ConvencaoForm({ c, edita }: { c: Convencao | null; edita: boolean }) {
  const [editando, setEditando] = useState(!c)
  const [versao, setVersao] = useState(0)
  return <Formulario key={versao} c={c} edita={edita} editando={editando} setEditando={setEditando} cancelar={() => { setEditando(false); setVersao((v) => v + 1) }} />
}

function Formulario({ c, edita: podeEditar, editando, setEditando, cancelar }: { c: Convencao | null; edita: boolean; editando: boolean; setEditando: (v: boolean) => void; cancelar: () => void }) {
  const [res, acao, pend] = useActionState<Retorno, FormData>(salvarConvencao, null)
  const edita = podeEditar && editando
  useEffect(() => { if (res?.ok && c) setEditando(false) }, [res, c, setEditando])
  const [modo, setModo] = useState(c?.modo_he ?? 'percentual')
  const rs = (v?: number | null) => (v == null ? '' : String(v))
  const campo = 'rounded-lg border border-borda bg-fundo px-3 py-2 text-sm disabled:opacity-70'
  const rot = 'grid gap-1 text-xs text-suave'
  return (
    <form action={acao} className="grid gap-3">
      {c && <input type="hidden" name="id" value={c.id} />}
      <div className="grid gap-3 sm:grid-cols-2">
        <label className={rot}>Nome da convenção<input name="nome" required defaultValue={c?.nome ?? ''} disabled={!edita} className={campo} /></label>
        <label className={rot}>Sindicato<input name="sindicato" defaultValue={c?.sindicato ?? ''} disabled={!edita} className={campo} /></label>
      </div>
      <fieldset className="grid gap-3 rounded-lg border border-borda p-3">
        <legend className="px-1 text-xs font-semibold text-suave">Valor da hora extra</legend>
        <label className={rot}>Forma de cálculo
          <select name="modo_he" value={modo} onChange={(e) => setModo(e.target.value)} disabled={!edita} className={campo}>
            <option value="percentual">Percentual sobre o valor-hora de cada colaborador</option>
            <option value="valor_fixo">Valor fixo em R$ por hora, definido na convenção</option>
          </select>
        </label>
        <div className={`grid gap-3 sm:grid-cols-3 ${modo === 'valor_fixo' ? 'opacity-60' : ''}`}>
        <label className={rot}>Adicional HE dia útil (%)<input name="adicional_util" type="number" min={50} step="0.01" required defaultValue={c ? pct(c.adicional_util) : '50'} disabled={!edita} className={campo} /></label>
        <label className={rot}>Adicional HE domingo (%)<input name="adicional_domingo" type="number" min={0} step="0.01" required defaultValue={c ? pct(c.adicional_domingo) : '100'} disabled={!edita} className={campo} /></label>
        <label className={rot}>Adicional HE feriado (%)<input name="adicional_feriado" type="number" min={0} step="0.01" required defaultValue={c ? pct(c.adicional_feriado) : '100'} disabled={!edita} className={campo} /></label>
        </div>
        {modo === 'valor_fixo' && (
          <div className="grid gap-3 sm:grid-cols-3">
            <label className={rot}>Hora extra dia útil (R$)<input name="valor_he_util" type="number" min={0.01} step="0.01" required defaultValue={rs(c?.valor_he_util)} disabled={!edita} className={campo} /></label>
            <label className={rot}>Hora extra domingo (R$)<input name="valor_he_domingo" type="number" min={0.01} step="0.01" defaultValue={rs(c?.valor_he_domingo)} disabled={!edita} className={campo} /></label>
            <label className={rot}>Hora extra feriado (R$)<input name="valor_he_feriado" type="number" min={0.01} step="0.01" defaultValue={rs(c?.valor_he_feriado)} disabled={!edita} className={campo} /></label>
          </div>
        )}
        <p className="text-[11px] text-neutro">{modo === 'valor_fixo' ? 'Cada hora em aberto vale o R$ do tipo de dia em que foi feita. Domingo ou feriado em branco usam o valor de dia útil. Os percentuais ficam como referência.' : 'Valor da hora extra = valor-hora do colaborador (salário + adicionais ÷ divisor) × (1 + percentual do tipo de dia).'}</p>
      </fieldset>
      <fieldset className="grid gap-3 rounded-lg border border-borda p-3">
        <legend className="px-1 text-xs font-semibold text-suave">Reflexos e encargos sobre a hora extra (custo real)</legend>
        <div className="grid gap-3 sm:grid-cols-3">
          <label className={rot}>Reflexo no DSR (%)<input name="reflexo_dsr" type="number" min={0} max={50} step="0.01" required defaultValue={pct(c?.reflexo_dsr ?? 0.1667)} disabled={!edita} className={campo} /></label>
          <label className={rot}>Férias + 1/3 e 13º (%)<input name="reflexo_ferias_13" type="number" min={0} max={50} step="0.01" required defaultValue={pct(c?.reflexo_ferias_13 ?? 0.1944)} disabled={!edita} className={campo} /></label>
          <label className={rot}>FGTS (%)<input name="encargo_fgts" type="number" min={0} max={20} step="0.01" required defaultValue={pct(c?.encargo_fgts ?? 0.08)} disabled={!edita} className={campo} /></label>
        </div>
        <p className="text-[11px] text-neutro">Custo de 1 hora = valor da hora extra × (1 + DSR) × (1 + férias e 13º) × (1 + FGTS). Calculado no sistema para cada colaborador desta convenção.</p>
      </fieldset>
      <div className="grid gap-3 sm:grid-cols-3">
        <label className={rot}>Prazo do acordo individual (meses)<input name="prazo_individual_meses" type="number" min={1} max={6} required defaultValue={c?.prazo_individual_meses ?? 6} disabled={!edita} className={campo} /></label>
        <label className={rot}>Prazo do acordo coletivo (meses)<input name="prazo_coletivo_meses" type="number" min={1} max={12} required defaultValue={c?.prazo_coletivo_meses ?? 12} disabled={!edita} className={campo} /></label>
        <label className={rot}>Divisor padrão<input name="divisor_padrao" type="number" min={100} max={240} required defaultValue={c?.divisor_padrao ?? 220} disabled={!edita} className={campo} /></label>
      </div>
      <label className={rot}>Vencimento das horas
        <select name="vencimento" defaultValue={c?.vencimento ?? 'mes_fechado'} disabled={!edita} className={campo}>
          <option value="mes_fechado">Mês fechado: horas do mês vencem no último dia do mês em que o prazo termina (ex.: junho → 30/11 com 6 meses)</option>
          <option value="data_exata">Data exata: data do crédito + prazo (ex.: 07/06 → 07/12 com 6 meses)</option>
        </select>
      </label>
      <label className={rot}>Regra de cálculo da hora extra (como o cliente calcula)
        <textarea name="regra_descricao" rows={3} defaultValue={c?.regra_descricao ?? ''} disabled={!edita} className={campo} />
      </label>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="regra_confirmada" defaultChecked={c?.regra_confirmada ?? false} disabled={!edita} className="accent-[var(--cor-laranja)]" />Regra conferida pelo jurídico/contabilidade do cliente</label>
      {podeEditar && !editando && c && (
        <button type="button" onClick={() => setEditando(true)} className="min-h-10 w-fit rounded-lg border border-laranja px-5 text-sm font-semibold text-laranja">✎ Editar convenção</button>
      )}
      {edita && (
        <div className="flex flex-wrap gap-2">
          <button disabled={pend} className="min-h-10 w-fit rounded-lg bg-laranja px-5 text-sm font-bold text-black disabled:opacity-50">{pend ? 'Salvando…' : c ? 'Salvar e recalcular passivo' : 'Criar convenção'}</button>
          {c && <button type="button" onClick={cancelar} disabled={pend} className="min-h-10 rounded-lg border border-borda px-4 text-sm">Cancelar</button>}
        </div>
      )}
      {res?.ok && <p role="status" className="text-sm text-bom">✔ {res.ok}</p>}
      {res?.erro && <p role="alert" className="text-sm text-ruim">⚠ {res.erro}</p>}
    </form>
  )
}
