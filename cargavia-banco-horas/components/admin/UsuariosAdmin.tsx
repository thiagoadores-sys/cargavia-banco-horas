'use client'
import { useActionState, useEffect, useMemo, useState } from 'react'
import { excluirUsuario, redefinirSenha, salvarUsuario, type EstadoUsuario } from '@/app/actions/usuarios'
import { campo, select } from '@/lib/ui'

export type PerfilLinha = {
  id: string; nome: string | null; email: string | null; papel: string; is_admin: boolean; deve_trocar_senha: boolean
  diretoria_ids: number[]; unidade_ids: number[]; setor_ids: number[]; updated_at: string
}
type Op = { id: number; nome: string }

const PAPEIS = [
  { valor: 'mestre', rotulo: 'Mestre', desc: 'Vê todas as unidades e diretorias' },
  { valor: 'diretor', rotulo: 'Diretor', desc: 'Vê as diretorias selecionadas' },
  { valor: 'consultor', rotulo: 'Consultor', desc: 'Vê as unidades selecionadas' },
  { valor: 'gestor', rotulo: 'Gestor', desc: 'Vê os setores selecionados e responde às decisões' },
  { valor: 'rh', rotulo: 'RH', desc: 'Vê tudo, aprova folgas e corrige escalas' },
]

export function UsuariosAdmin({ meuId, perfis, unidades, diretorias, setores }: {
  meuId: string; perfis: PerfilLinha[]; unidades: Op[]; diretorias: Op[]; setores: (Op & { unidade_id: number })[]
}) {
  const [busca, setBusca] = useState('')
  const [editando, setEditando] = useState<PerfilLinha | 'novo' | null>(null)
  const [estadoReset, acaoReset] = useActionState<EstadoUsuario, FormData>(redefinirSenha, null)
  const [estadoExc, acaoExc] = useActionState<EstadoUsuario, FormData>(excluirUsuario, null)
  const [confirmar, setConfirmar] = useState<string | null>(null)

  const nomeDe = (lista: Op[], ids: number[]) => ids.map((i) => lista.find((o) => o.id === i)?.nome).filter(Boolean).join(', ')
  const escopo = (p: PerfilLinha) =>
    p.papel === 'mestre' || p.papel === 'rh' ? 'Tudo' : p.papel === 'diretor' ? nomeDe(diretorias, p.diretoria_ids)
      : p.papel === 'consultor' ? nomeDe(unidades, p.unidade_ids) : `${p.setor_ids.length} setor(es)`

  const lista = useMemo(() => {
    const t = busca.toLowerCase().trim()
    return perfis.filter((p) => !t || `${p.nome} ${p.email} ${p.papel}`.toLowerCase().includes(t))
  }, [perfis, busca])

  const aviso = estadoReset ?? estadoExc

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <label className="grid gap-1 text-xs text-suave">
          Buscar
          <input type="search" value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Nome, e-mail ou perfil" className={`${select} w-72`} />
        </label>
        <button onClick={() => setEditando('novo')} className="rounded-lg bg-laranja px-4 py-2 text-sm font-semibold text-black hover:bg-laranja-forte">
          + Novo usuário
        </button>
      </div>

      {aviso && <Aviso estado={aviso} />}

      {editando && (
        <FormUsuario key={editando === 'novo' ? 'novo' : editando.id} perfil={editando === 'novo' ? null : editando} meuId={meuId}
          unidades={unidades} diretorias={diretorias} setores={setores} onFechar={() => setEditando(null)} />
      )}

      <div className="overflow-auto rounded-2xl border border-borda bg-superficie">
        <table className="w-full min-w-[900px] text-sm">
          <thead className="bg-superficie-2 text-left text-xs uppercase text-suave">
            <tr>
              <th className="px-4 py-3">Usuário</th><th className="px-4 py-3">Perfil</th><th className="px-4 py-3">Escopo</th>
              <th className="px-4 py-3">Situação</th><th className="px-4 py-3 text-right">Ações</th>
            </tr>
          </thead>
          <tbody>
            {lista.map((p) => (
              <tr key={p.id} className="border-t border-borda align-top">
                <th scope="row" className="px-4 py-3 text-left font-medium">
                  {p.nome ?? '—'}<span className="block text-xs font-normal text-suave">{p.email}</span>
                </th>
                <td className="px-4 py-3">
                  <span className="rounded-full border border-laranja/40 bg-laranja/10 px-2 py-0.5 text-xs font-semibold text-laranja capitalize">{p.papel}</span>
                  {p.is_admin && <span className="ml-1.5 rounded-full bg-laranja px-2 py-0.5 text-xs font-bold text-black">Admin</span>}
                </td>
                <td className="max-w-xs px-4 py-3 text-suave">{escopo(p) || <span className="text-ruim">Sem escopo</span>}</td>
                <td className="px-4 py-3 text-xs">
                  {p.deve_trocar_senha ? <span className="text-alerta">⏳ Aguardando 1º acesso</span> : <span className="text-bom">✔ Ativo</span>}
                </td>
                <td className="px-4 py-3">
                  <div className="flex justify-end gap-2">
                    <button onClick={() => setEditando(p)} className="rounded-md border border-borda px-2.5 py-1 text-xs hover:border-laranja">Editar</button>
                    <form action={acaoReset}>
                      <input type="hidden" name="id" value={p.id} /><input type="hidden" name="email" value={p.email ?? ''} />
                      <button className="rounded-md border border-borda px-2.5 py-1 text-xs hover:border-laranja">Nova senha</button>
                    </form>
                    {p.id !== meuId && (confirmar === p.id ? (
                      <form action={acaoExc} className="flex gap-1">
                        <input type="hidden" name="id" value={p.id} />
                        <button className="rounded-md bg-ruim px-2.5 py-1 text-xs font-semibold text-black">Confirmar exclusão</button>
                        <button type="button" onClick={() => setConfirmar(null)} className="px-1.5 text-xs text-suave">Cancelar</button>
                      </form>
                    ) : (
                      <button onClick={() => setConfirmar(p.id)} className="rounded-md border border-ruim/40 px-2.5 py-1 text-xs text-ruim hover:bg-ruim/10">Excluir</button>
                    ))}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

function Aviso({ estado }: { estado: NonNullable<EstadoUsuario> }) {
  const [copiado, setCopiado] = useState(false)
  if (estado.erro) return <p role="alert" className="rounded-lg border border-ruim/40 bg-ruim/10 p-3 text-sm text-ruim">{estado.erro}</p>
  return (
    <div role="status" className="rounded-lg border border-bom/40 bg-bom/10 p-3 text-sm">
      <p className="font-semibold text-bom">✔ {estado.ok}</p>
      {estado.senhaProvisoria && (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <span className="text-suave">Senha provisória de {estado.email}:</span>
          <code className="rounded bg-fundo px-2 py-1 font-mono text-texto">{estado.senhaProvisoria}</code>
          <button type="button" className="text-xs text-laranja underline"
            onClick={() => { navigator.clipboard?.writeText(estado.senhaProvisoria!); setCopiado(true) }}>
            {copiado ? 'Copiada' : 'Copiar'}
          </button>
          <span className="w-full text-xs text-suave">Ela aparece só agora. Envie ao usuário por um canal seguro; ele será obrigado a trocá-la no 1º acesso.</span>
        </div>
      )}
    </div>
  )
}

function FormUsuario({ perfil, meuId, unidades, diretorias, setores, onFechar }: {
  perfil: PerfilLinha | null; meuId: string; unidades: Op[]; diretorias: Op[]; setores: (Op & { unidade_id: number })[]; onFechar: () => void
}) {
  const [estado, acao, pendente] = useActionState<EstadoUsuario, FormData>(salvarUsuario, null)
  const [papel, setPapel] = useState(perfil?.papel ?? 'gestor')
  const [filtroUnid, setFiltroUnid] = useState<number>(0)

  useEffect(() => {
    if (estado?.ok && perfil) onFechar()
  }, [estado, perfil, onFechar])

  const nomeUnid = (id: number) => unidades.find((u) => u.id === id)?.nome ?? ''

  return (
    <form action={acao} className="space-y-4 rounded-2xl border border-laranja/50 bg-superficie p-5">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-semibold">{perfil ? `Editar ${perfil.email}` : 'Novo usuário'}</h2>
        <button type="button" onClick={onFechar} className="text-sm text-suave hover:text-texto">Fechar ✕</button>
      </div>
      {perfil && <input type="hidden" name="id" value={perfil.id} />}

      <div className="grid gap-4 md:grid-cols-2">
        <div>
          <label htmlFor="u-email" className="text-sm font-medium">E-mail *</label>
          <input id="u-email" name="email" type="email" required={!perfil} disabled={!!perfil} defaultValue={perfil?.email ?? ''} className={campo} />
        </div>
        <div>
          <label htmlFor="u-nome" className="text-sm font-medium">Nome</label>
          <input id="u-nome" name="nome" defaultValue={perfil?.nome ?? ''} className={campo} />
        </div>
      </div>

      <fieldset>
        <legend className="text-sm font-medium">Perfil de acesso *</legend>
        <div className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          {PAPEIS.map((p) => (
            <label key={p.valor} className={`cursor-pointer rounded-lg border p-3 text-sm ${papel === p.valor ? 'border-laranja bg-laranja/10' : 'border-borda'}`}>
              <input type="radio" name="papel" value={p.valor} checked={papel === p.valor} onChange={() => setPapel(p.valor)} className="sr-only" />
              <span className="font-semibold">{p.rotulo}</span>
              <span className="block text-xs text-suave">{p.desc}</span>
            </label>
          ))}
        </div>
      </fieldset>

      {papel === 'diretor' && <Checks titulo="Diretorias" nome="diretoria_ids" itens={diretorias} marcados={perfil?.diretoria_ids ?? []} />}
      {papel === 'consultor' && <Checks titulo="Unidades" nome="unidade_ids" itens={unidades} marcados={perfil?.unidade_ids ?? []} />}
      {papel === 'gestor' && (
        <div>
          <div className="mb-2 flex items-center gap-2 text-sm">
            <span className="font-medium">Setores</span>
            <select value={filtroUnid} onChange={(e) => setFiltroUnid(Number(e.target.value))} className={select} aria-label="Filtrar setores por unidade">
              <option value={0}>Todas as unidades</option>
              {unidades.map((u) => <option key={u.id} value={u.id}>{u.nome}</option>)}
            </select>
          </div>
          {/* Todos os setores ficam no formulário; o filtro só esconde (não perde marcações) */}
          <Checks nome="setor_ids" itens={setores.map((s) => ({ id: s.id, nome: `${s.nome} · ${nomeUnid(s.unidade_id)}` }))}
            marcados={perfil?.setor_ids ?? []} ocultos={new Set(setores.filter((s) => filtroUnid && s.unidade_id !== filtroUnid).map((s) => s.id))} />
        </div>
      )}

      <label className="flex items-center gap-2 rounded-lg border border-borda bg-fundo p-3 text-sm">
        <input type="checkbox" name="is_admin" defaultChecked={perfil?.is_admin ?? false} disabled={perfil?.id === meuId}
          className="h-4 w-4 accent-[var(--cor-laranja)]" />
        Administrador do app (pode gerenciar usuários)
        {perfil?.id === meuId && <input type="hidden" name="is_admin" value="on" />}
      </label>

      {estado && <Aviso estado={estado} />}

      <div className="flex justify-end gap-2">
        <button type="button" onClick={onFechar} className="rounded-lg border border-borda px-4 py-2 text-sm">Cancelar</button>
        <button disabled={pendente} className="rounded-lg bg-laranja px-4 py-2 text-sm font-semibold text-black disabled:opacity-60">
          {pendente ? 'Salvando…' : perfil ? 'Salvar alterações' : 'Criar usuário'}
        </button>
      </div>
    </form>
  )
}

// Lista de marcação com pesquisa: o filtro só esconde (as marcações escondidas continuam no formulário)
function Checks({ titulo, nome, itens, marcados, ocultos }: { titulo?: string; nome: string; itens: Op[]; marcados: number[]; ocultos?: Set<number> }) {
  const [sel, setSel] = useState<Set<number>>(() => new Set(marcados))
  const [q, setQ] = useState('')
  const [soMarcados, setSoMarcados] = useState(false)
  const norm = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  const termos = norm(q).split(/\s+/).filter(Boolean)
  const visivel = (i: Op) => !ocultos?.has(i.id) && (!soMarcados || sel.has(i.id)) && termos.every((t) => norm(i.nome).includes(t))
  const visiveis = itens.filter(visivel)
  const marcarVisiveis = (v: boolean) => { const n = new Set(sel); visiveis.forEach((i) => (v ? n.add(i.id) : n.delete(i.id))); setSel(n) }
  return (
    <fieldset>
      {titulo && <legend className="mb-2 text-sm font-medium">{titulo}</legend>}
      <div className="mb-2 flex flex-wrap items-center gap-2 text-xs">
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={`Pesquisar ${titulo?.toLowerCase() ?? 'setores'}…`}
          aria-label={`Pesquisar ${titulo?.toLowerCase() ?? 'setores'}`} className="min-w-48 flex-1 rounded-lg border border-borda bg-fundo px-3 py-2 text-sm" />
        <span className="text-suave" aria-live="polite">{sel.size} marcado(s) · {visiveis.length} na lista</span>
        <button type="button" onClick={() => marcarVisiveis(true)} className="rounded border border-borda px-2 py-1 hover:border-laranja">Marcar visíveis</button>
        <button type="button" onClick={() => marcarVisiveis(false)} className="rounded border border-borda px-2 py-1 hover:border-laranja">Desmarcar visíveis</button>
        <label className="flex items-center gap-1"><input type="checkbox" checked={soMarcados} onChange={(e) => setSoMarcados(e.target.checked)} className="accent-[var(--cor-laranja)]" />Só marcados</label>
      </div>
      <div className="grid max-h-56 gap-1 overflow-y-auto rounded-lg border border-borda bg-fundo p-2 sm:grid-cols-2 lg:grid-cols-3">
        {visiveis.length === 0 && <p className="col-span-full px-2 py-1 text-sm text-suave">Nada encontrado para “{q}”.</p>}
        {itens.map((i) => (
          <label key={i.id} className={`flex items-center gap-2 rounded px-2 py-1 text-sm hover:bg-superficie-2 ${visivel(i) ? '' : 'hidden'}`}>
            <input type="checkbox" name={nome} value={i.id} checked={sel.has(i.id)}
              onChange={() => { const n = new Set(sel); if (n.has(i.id)) n.delete(i.id); else n.add(i.id); setSel(n) }} className="h-4 w-4 accent-[var(--cor-laranja)]" />
            {i.nome}
          </label>
        ))}
      </div>
    </fieldset>
  )
}
