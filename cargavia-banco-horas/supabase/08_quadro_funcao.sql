-- =====================================================================
-- 08_quadro_funcao.sql — Quadro por FUNÇÃO: semana · função · setor · limite · ocupado
-- Converte o quadro (antes por setor) distribuindo limite e ocupado pelas funções
-- de cada setor, conforme a composição da equipe. Vagas = limite − ocupado.
-- Também cria a visão public.quadro_detalhe (com nomes de setor e unidade).
-- Rode depois do 07 e antes do 09. Pode rodar de novo (só converte uma vez).
-- =====================================================================

do $$
begin
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'quadro' and column_name = 'funcao') then
    raise notice 'Quadro já está por função.';
    return;
  end if;

  create table public.quadro_novo (
    semana_id smallint not null references public.semanas(id),
    funcao text not null,
    setor_id int not null references public.setores(id),
    limite int not null check (limite >= 0),
    ocupado int not null check (ocupado >= 0 and ocupado <= limite),
    primary key (semana_id, setor_id, funcao)
  );

  -- Distribui ocupado e vagas de cada setor pelas funções (maiores restos)
  insert into public.quadro_novo (semana_id, funcao, setor_id, limite, ocupado)
  with comp as (
    select setor_id, funcao, count(*)::numeric as n from public.colaboradores group by 1, 2
  ), x as (
    select q.semana_id, q.setor_id, c.funcao, c.n, q.ocupado as o, greatest(q.limite - q.ocupado, 0) as v,
           c.n / sum(c.n) over (partition by q.semana_id, q.setor_id) as p
    from public.quadro q join comp c on c.setor_id = q.setor_id
  ), y as (
    select x.*, floor(o * p)::int as ob, floor(v * p)::int as vb,
      row_number() over (partition by semana_id, setor_id order by o * p - floor(o * p) desc, n desc, funcao) as ro,
      row_number() over (partition by semana_id, setor_id order by v * p - floor(v * p) desc, n desc, funcao) as rv,
      o - sum(floor(o * p)::int) over (partition by semana_id, setor_id) as so,
      v - sum(floor(v * p)::int) over (partition by semana_id, setor_id) as sv
    from x
  ), z as (
    select semana_id, setor_id, funcao, ob + (ro <= so)::int as oc, vb + (rv <= sv)::int as va from y
  )
  select semana_id, funcao, setor_id, oc + va, oc from z where oc + va > 0;

  -- Setor sem colaboradores cadastrados: fica numa linha "Geral"
  insert into public.quadro_novo (semana_id, funcao, setor_id, limite, ocupado)
  select q.semana_id, 'Geral', q.setor_id, q.limite, least(q.ocupado, q.limite) from public.quadro q
  where not exists (select 1 from public.colaboradores c where c.setor_id = q.setor_id) and q.limite > 0;

  drop table public.quadro cascade;
  alter table public.quadro_novo rename to quadro;
  alter index public.quadro_novo_pkey rename to quadro_pkey;
end $$;

alter table public.quadro enable row level security;
drop policy if exists "escopo quadro" on public.quadro;
create policy "escopo quadro" on public.quadro for select to authenticated
  using (setor_id = any ((select public.setores_visiveis())::int[]));
grant select on public.quadro to authenticated;
grant all on public.quadro to service_role;

-- Visão para ler no Supabase: semana · função · setor · unidade · limite · ocupado · vagas
drop view if exists public.quadro_detalhe;
create view public.quadro_detalhe with (security_invoker = true) as
  select w.rotulo as semana, q.funcao, s.nome as setor, u.nome as unidade, q.limite, q.ocupado,
         q.limite - q.ocupado as vagas, q.semana_id, q.setor_id
  from public.quadro q
  join public.semanas w on w.id = q.semana_id
  join public.setores s on s.id = q.setor_id
  join public.unidades u on u.id = s.unidade_id
  order by q.semana_id desc, u.nome, s.nome, q.funcao;
grant select on public.quadro_detalhe to authenticated, service_role;

-- Funções que leem o quadro, ajustadas para somar as funções do setor
create or replace function public.f_matriz(p_semana smallint, p_unidade smallint default null, p_diretoria smallint default null, p_setor int default null)
returns table (setor_id int, setor text, unidade text, diretoria text, limite int, ocupado int, vagas int,
               defasagem_pct numeric, colaboradores bigint, horas numeric, horas_por_colab numeric, ferias bigint)
language sql stable as $$
  with s as (select public.f_setores(p_unidade, p_diretoria, p_setor) as id),
  b as (
    select setor_id, count(*) as n, sum(horas) as horas
    from public.banco_horas where semana_id = p_semana and setor_id in (select id from s) group by setor_id
  ),
  f as (
    select setor_id, count(*) as n from public.ferias where semana_id = p_semana and setor_id in (select id from s) group by setor_id
  )
  select st.id, st.nome, u.nome, d.nome, q.limite, q.ocupado, greatest(q.limite - q.ocupado, 0),
    round(greatest(q.limite - q.ocupado, 0)::numeric / nullif(q.limite, 0), 4),
    coalesce(b.n, 0), coalesce(b.horas, 0), round(coalesce(b.horas, 0) / nullif(b.n, 0), 2), coalesce(f.n, 0)
  from public.setores st
  join public.unidades u on u.id = st.unidade_id
  join public.diretorias d on d.id = st.diretoria_id
  left join (select setor_id, sum(limite)::int as limite, sum(ocupado)::int as ocupado
             from public.quadro where semana_id = p_semana group by setor_id) q on q.setor_id = st.id
  left join b on b.setor_id = st.id
  left join f on f.setor_id = st.id
  where st.id in (select id from s);
$$;

create or replace function public.f_importar_banco(p_inicio date, p_fim date, p_arquivo text, p_linhas jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_sem smallint; v_novo boolean := false; n_ok int; n_tot int; v_sem_cad text[];
begin
  if coalesce(public.meu_papel() not in ('rh', 'mestre'), true) and not public.is_admin() then raise exception 'Apenas RH ou administradores importam dados.'; end if;
  if p_fim < p_inicio or p_fim - p_inicio > 7 then raise exception 'Período inválido: informe uma semana.'; end if;
  select id into v_sem from public.semanas where inicio = p_inicio;
  if v_sem is null then
    if p_inicio <= (select max(fim) from public.semanas) then raise exception 'A semana precisa ser a próxima depois da última importada (%).', to_char((select max(fim) from public.semanas) + 1, 'DD/MM/YYYY'); end if;
    v_sem := (select max(id) + 1 from public.semanas); v_novo := true;
    insert into public.semanas (id, inicio, fim, competencia, rotulo)
    values (v_sem, p_inicio, p_fim, date_trunc('month', p_fim)::date, to_char(p_inicio, 'DD/MM') || ' a ' || to_char(p_fim, 'DD/MM'));
    -- Quadro e metas seguem os da semana anterior até a base nova chegar
    insert into public.quadro (semana_id, funcao, setor_id, limite, ocupado) select v_sem, funcao, setor_id, limite, ocupado from public.quadro where semana_id = v_sem - 1;
    insert into public.metas (competencia, unidade_id, meta_reducao, meta_ibh)
      select date_trunc('month', p_fim)::date, unidade_id, meta_reducao, meta_ibh from public.metas where competencia = (select competencia from public.semanas where id = v_sem - 1)
      on conflict do nothing;
  end if;

  with l as (select trim(x ->> 'matricula') as matricula, (x ->> 'horas')::numeric as horas from jsonb_array_elements(p_linhas) x)
  select count(*), array_agg(l.matricula) filter (where c.id is null) into n_tot, v_sem_cad from l left join public.colaboradores c on c.matricula = l.matricula;

  insert into public.banco_horas (semana_id, colaborador_id, setor_id, horas, valor)
  select v_sem, c.id, c.setor_id, round(l.horas, 2), round(l.horas * c.valor_hora * 1.5, 2)
  from (select trim(x ->> 'matricula') as matricula, (x ->> 'horas')::numeric as horas from jsonb_array_elements(p_linhas) x) l
  join public.colaboradores c on c.matricula = l.matricula
  on conflict (semana_id, colaborador_id) do update set horas = excluded.horas, valor = excluded.valor, setor_id = excluded.setor_id;
  get diagnostics n_ok = row_count;

  insert into public.importacoes (base, arquivo, semana_id, linhas, importadas, ignoradas, usuario_id)
  values ('Banco de horas', p_arquivo, v_sem, n_tot, n_ok, n_tot - n_ok, auth.uid());
  perform public.f_auditar('Importação publicada', 'Banco de horas · ' || p_arquivo || ' · ' || n_ok || ' linhas · semana ' || to_char(p_inicio, 'DD/MM'), true);
  return jsonb_build_object('semana', v_sem, 'nova', v_novo, 'importadas', n_ok, 'ignoradas', n_tot - n_ok, 'sem_cadastro', coalesce(to_jsonb(v_sem_cad[1:10]), '[]'::jsonb));
end;
$$;
