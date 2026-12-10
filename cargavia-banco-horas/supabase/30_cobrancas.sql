-- =====================================================================
-- 30_cobrancas.sql — histórico das cobranças aos gestores
--   Base do contador "gestores cobrados e ainda com pendência" (consultor e diretoria)
-- Rode depois do 29. Pode rodar de novo.
-- =====================================================================
create table if not exists public.cobrancas (
  id bigint generated always as identity primary key,
  setor_id int not null references public.setores(id),
  texto text not null,
  cobrado_por uuid references auth.users(id),
  criado_em timestamptz not null default now()
);
create index if not exists cobrancas_setor_idx on public.cobrancas (setor_id, criado_em desc);
alter table public.cobrancas enable row level security;
drop policy if exists "escopo cobrancas" on public.cobrancas;
create policy "escopo cobrancas" on public.cobrancas for select to authenticated using (setor_id = any (public.setores_visiveis()));
revoke insert, update, delete on public.cobrancas from anon, authenticated;
grant select on public.cobrancas to authenticated;

-- Cobranças já enviadas antes desta tabela (pelas notificações)
insert into public.cobrancas (setor_id, texto, criado_em)
select distinct on (s.id) s.id, n.texto, n.criada_em from public.notificacoes n join public.perfis g on g.id = n.usuario_id
cross join lateral unnest(g.setor_ids) s(id)
where n.titulo = 'Cobrança de pendências' and not exists (select 1 from public.cobrancas)
order by s.id, n.criada_em desc;

create or replace function public.f_cobrar_gestor(p_setor int, p_texto text)
returns int language plpgsql security definer set search_path = '' as $$
declare v_setor text; n int;
begin
  if coalesce(public.meu_papel() not in ('consultor', 'mestre', 'diretor'), true) then raise exception 'Apenas consultor ou diretoria cobram gestores.'; end if;
  if not (p_setor = any (public.setores_visiveis())) then raise exception 'Setor fora do seu escopo.'; end if;
  if coalesce(trim(p_texto), '') = '' then raise exception 'Escreva o que o gestor precisa responder.'; end if;
  if exists (select 1 from public.notificacoes nt join public.perfis g on g.id = nt.usuario_id
             where g.papel = 'gestor' and p_setor = any (g.setor_ids) and nt.titulo = 'Cobrança de pendências' and nt.criada_em > now() - interval '12 hours') then
    raise exception 'Este gestor já foi cobrado nas últimas 12 horas.';
  end if;
  select s.nome || ' · ' || u.nome into v_setor from public.setores s join public.unidades u on u.id = s.unidade_id where s.id = p_setor;
  insert into public.notificacoes (usuario_id, titulo, texto, link)
  select g.id, 'Cobrança de pendências', left(trim(p_texto), 400) || ' · cobrado por ' || coalesce((select nullif(trim(nome), '') from public.perfis where id = auth.uid()), 'consultor'), '/acoes?filtro=pendente'
  from public.perfis g where g.papel = 'gestor' and p_setor = any (g.setor_ids);
  get diagnostics n = row_count;
  if n = 0 then raise exception 'Este setor não tem gestor cadastrado.'; end if;
  insert into public.cobrancas (setor_id, texto, cobrado_por) values (p_setor, left(trim(p_texto), 400), auth.uid());
  perform public.f_auditar('Gestor cobrado', v_setor || ' · ' || left(trim(p_texto), 200), false);
  return n;
end;
$$;
