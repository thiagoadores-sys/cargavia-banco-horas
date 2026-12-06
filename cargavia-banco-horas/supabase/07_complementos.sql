-- =====================================================================
-- 07_complementos.sql — Metas editáveis, regras de custo, vencimento das
-- horas, importação da base semanal e auditoria (LGPD).
-- Rode DEPOIS do 06. Pode rodar de novo (recria tudo deste arquivo).
-- =====================================================================

drop table if exists public.auditoria, public.importacoes, public.regras_custo cascade;

-- ---------------------------------------------------------------------
-- 1. Auditoria: quem fez o quê (decisões, exportações, importações, metas)
-- ---------------------------------------------------------------------
create table public.auditoria (
  id bigint generated always as identity primary key,
  quando timestamptz not null default now(),
  usuario_id uuid references auth.users(id) on delete set null,
  usuario text,
  acao text not null,
  detalhe text not null default '',
  dado_pessoal boolean not null default false     -- envolveu dado nominal de colaborador
);
create index auditoria_quando_idx on public.auditoria (quando desc);
alter table public.auditoria enable row level security;
create policy "admin le auditoria" on public.auditoria for select to authenticated using ((select public.is_admin()));
grant select on public.auditoria to authenticated;

create or replace function public.f_auditar(p_acao text, p_detalhe text default '', p_pessoal boolean default false)
returns void language sql security definer set search_path = '' as $$
  insert into public.auditoria (usuario_id, usuario, acao, detalhe, dado_pessoal)
  select auth.uid(), (select coalesce(nome, email) from public.perfis where id = auth.uid()), left(p_acao, 80), left(coalesce(p_detalhe, ''), 500), p_pessoal
  where auth.uid() is not null;
$$;

-- ---------------------------------------------------------------------
-- 2. Metas editáveis (mestre/admin). Meses já fechados ficam travados.
-- ---------------------------------------------------------------------
insert into public.metas (competencia, unidade_id, meta_reducao, meta_ibh)
select date '2026-12-01', u.id, 0.08, m.meta_ibh - 0.005
from public.unidades u join public.metas m on m.unidade_id = u.id and m.competencia = date '2026-11-01'
on conflict (competencia, unidade_id) do nothing;

create or replace function public.f_meta_salvar(p_competencia date, p_unidade smallint, p_meta_reducao numeric, p_meta_ibh numeric)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(public.meu_papel() <> 'mestre', true) and not public.is_admin() then raise exception 'Apenas a diretoria (mestre) altera metas.'; end if;
  if p_competencia < (select max(competencia) from public.semanas) then raise exception 'Mês já fechado: a meta fica travada.'; end if;
  if p_meta_reducao < 0 or p_meta_reducao > 0.5 or p_meta_ibh <= 0 or p_meta_ibh > 0.5 then raise exception 'Valores fora do intervalo permitido.'; end if;
  insert into public.metas (competencia, unidade_id, meta_reducao, meta_ibh) values (p_competencia, p_unidade, p_meta_reducao, p_meta_ibh)
  on conflict (competencia, unidade_id) do update set meta_reducao = excluded.meta_reducao, meta_ibh = excluded.meta_ibh;
  perform public.f_auditar('Meta alterada', to_char(p_competencia, 'MM/YYYY') || ' · unidade ' || p_unidade || ' · redução ' || replace(round(p_meta_reducao * 100, 1)::text, '.', ',') || '% · teto IBH ' || replace(round(p_meta_ibh * 100, 2)::text, '.', ',') || '%');
end;
$$;

-- ---------------------------------------------------------------------
-- 3. Regras de custo versionadas (valor de 1 hora do banco se for paga)
--    custo = valor-hora × (1 + adicional) × (1 + DSR) × (1 + férias e 13º) × (1 + FGTS)
--    ⚠ Valores de exemplo: validar com a folha e o jurídico.
-- ---------------------------------------------------------------------
create table public.regras_custo (
  id int generated always as identity primary key,
  vigencia date not null unique,
  divisor int not null default 220,
  adicional numeric(5, 4) not null default 0.50,
  dsr numeric(5, 4) not null default 0.1667,
  ferias_13 numeric(5, 4) not null default 0.1944,
  fgts numeric(5, 4) not null default 0.08,
  observacao text not null default '',
  criado_por uuid references auth.users(id),
  criado_em timestamptz not null default now()
);
alter table public.regras_custo enable row level security;
create policy "logado le regras" on public.regras_custo for select to authenticated using (public.meu_papel() is not null);
grant select on public.regras_custo to authenticated;
insert into public.regras_custo (vigencia, adicional, dsr, ferias_13, fgts, observacao) values
  ('2026-01-01', 0.50, 0, 0, 0, 'v1 · só o adicional de 50% (como era calculado à mão)'),
  ('2026-07-01', 0.50, 0.1667, 0, 0.08, 'v2 · inclui DSR e FGTS'),
  ('2026-10-01', 0.50, 0.1667, 0.1944, 0.08, 'v3 · inclui reflexo em férias + 1/3 e 13º');

create or replace function public.f_regra_custo_salvar(p_vigencia date, p_adicional numeric, p_dsr numeric, p_ferias_13 numeric, p_fgts numeric, p_obs text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'Apenas administradores alteram as regras de custo.'; end if;
  insert into public.regras_custo (vigencia, adicional, dsr, ferias_13, fgts, observacao, criado_por)
  values (p_vigencia, p_adicional, p_dsr, p_ferias_13, p_fgts, coalesce(p_obs, ''), auth.uid())
  on conflict (vigencia) do update set adicional = excluded.adicional, dsr = excluded.dsr, ferias_13 = excluded.ferias_13,
    fgts = excluded.fgts, observacao = excluded.observacao, criado_por = excluded.criado_por, criado_em = now();
  perform public.f_auditar('Regra de custo salva', 'vigência ' || to_char(p_vigencia, 'DD/MM/YYYY'));
end;
$$;

-- Passivo pela regra vigente (comparado ao valor só com o adicional)
create or replace function public.f_custo(p_semana smallint, p_unidade smallint default null, p_diretoria smallint default null, p_setor int default null)
returns jsonb language sql stable security definer set search_path = '' as $$
  with r as (select * from public.regras_custo where vigencia <= (select fim from public.semanas where id = p_semana) order by vigencia desc limit 1),
  b as (
    select b.horas, c.valor_hora from public.banco_horas b join public.colaboradores c on c.id = b.colaborador_id
    where b.semana_id = p_semana and b.setor_id = any (public.setores_visiveis())
      and b.setor_id in (select public.f_setores(p_unidade, p_diretoria, p_setor))
  )
  select jsonb_build_object(
    'horas', coalesce(sum(b.horas), 0),
    'valor_hora_medio', round(coalesce(sum(b.horas * b.valor_hora) / nullif(sum(b.horas), 0), 0), 2),
    'so_adicional', round(coalesce(sum(b.horas * b.valor_hora * (1 + r.adicional)), 0), 2),
    'completo', round(coalesce(sum(b.horas * b.valor_hora * (1 + r.adicional) * (1 + r.dsr) * (1 + r.ferias_13) * (1 + r.fgts)), 0), 2),
    'regra', to_jsonb(r))
  from b, r group by r.*;
$$;

-- ---------------------------------------------------------------------
-- 4. Vencimento das horas (FIFO): as horas mais antigas vencem primeiro.
--    Origem = semana em que o saldo cresceu; vence 180 dias depois
--    (acordo individual · confirmar com o jurídico).
-- ---------------------------------------------------------------------
create or replace function public.f_vencimentos(p_unidade smallint default null, p_diretoria smallint default null, p_setor int default null, p_prazo_dias int default 180)
returns table (colaborador_id int, nome text, setor text, unidade text, horas numeric, ate30 numeric, ate60 numeric, ate90 numeric, ate180 numeric, primeiro_vencimento date)
language sql stable security definer set search_path = '' as $$
  with ref as (select max(fim) as hoje, max(id) as ult from public.semanas),
  b as (
    select b.colaborador_id, b.semana_id, w.fim, b.horas,
      greatest(b.horas - coalesce(lag(b.horas) over (partition by b.colaborador_id order by b.semana_id), 0), 0) as inc
    from public.banco_horas b join public.semanas w on w.id = b.semana_id
    where b.setor_id = any (public.setores_visiveis()) and b.setor_id in (select public.f_setores(p_unidade, p_diretoria, p_setor))
  ),
  saldo as (select b.colaborador_id, b.horas from b, ref where b.semana_id = ref.ult),
  camadas as (
    select b.colaborador_id, b.fim, b.inc,
      coalesce(sum(b.inc) over (partition by b.colaborador_id order by b.semana_id desc rows between unbounded preceding and 1 preceding), 0) as depois
    from b
  ),
  restante as (
    select c.colaborador_id, c.fim + p_prazo_dias as vence, greatest(0, least(c.inc, s.horas - c.depois)) as h
    from camadas c join saldo s on s.colaborador_id = c.colaborador_id
  )
  select r.colaborador_id, col.nome, st.nome, u.nome, round(sum(r.h), 2),
    round(sum(r.h) filter (where r.vence - ref.hoje <= 30), 2), round(sum(r.h) filter (where r.vence - ref.hoje between 31 and 60), 2),
    round(sum(r.h) filter (where r.vence - ref.hoje between 61 and 90), 2), round(sum(r.h) filter (where r.vence - ref.hoje between 91 and 180), 2),
    min(r.vence) filter (where r.h > 0)
  from restante r cross join ref
  join public.colaboradores col on col.id = r.colaborador_id
  join public.setores st on st.id = col.setor_id join public.unidades u on u.id = st.unidade_id
  where r.h > 0
  group by r.colaborador_id, col.nome, st.nome, u.nome
  order by 6 desc nulls last, 5 desc;
$$;

-- ---------------------------------------------------------------------
-- 5. Importação da base semanal do banco de horas (relatório do sistema)
--    p_linhas: [{"matricula":"CV00123","horas":12.5}, ...]
-- ---------------------------------------------------------------------
create table public.importacoes (
  id bigint generated always as identity primary key,
  base text not null,
  arquivo text not null,
  semana_id smallint,
  linhas int not null,
  importadas int not null,
  ignoradas int not null,
  usuario_id uuid references auth.users(id),
  criado_em timestamptz not null default now()
);
alter table public.importacoes enable row level security;
create policy "rh le importacoes" on public.importacoes for select to authenticated using (public.meu_papel() in ('rh', 'mestre') or (select public.is_admin()));
grant select on public.importacoes to authenticated;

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

-- Matrículas e saldos atuais (para validar a prévia da importação)
create or replace function public.f_matriculas()
returns table (matricula text, nome text, horas numeric)
language sql stable security definer set search_path = '' as $$
  select c.matricula, c.nome, b.horas from public.colaboradores c
  left join public.banco_horas b on b.colaborador_id = c.id and b.semana_id = public.semana_atual()
  where public.meu_papel() in ('rh', 'mestre') or public.is_admin();
$$;

-- ---------------------------------------------------------------------
-- 6. Histórico de auditoria inicial (exemplo) e permissões
-- ---------------------------------------------------------------------
insert into public.auditoria (quando, usuario, acao, detalhe, dado_pessoal) values
  (now() - interval '3 days', 'Ana Ribeiro', 'Importação publicada', 'Banco de horas · banco_horas_semana.csv · 1.968 linhas', true),
  (now() - interval '2 days', 'Diretoria Cargavia', 'Relatório exportado', 'Resumo semanal · PowerPoint', false),
  (now() - interval '1 day', 'Diretoria Cargavia', 'Top 100 exportado', 'Lista nominal · Excel', true),
  (now() - interval '5 hours', 'Paulo Andrade', 'Decisão enviada', 'Programar folgas · Expedição · CD Guarulhos', true);

grant execute on function public.f_auditar(text, text, boolean), public.f_meta_salvar(date, smallint, numeric, numeric),
  public.f_regra_custo_salvar(date, numeric, numeric, numeric, numeric, text), public.f_custo(smallint, smallint, smallint, int),
  public.f_vencimentos(smallint, smallint, int, int), public.f_importar_banco(date, date, text, jsonb), public.f_matriculas()
to authenticated;

-- ---------------------------------------------------------------------
-- 7. Permissões da chave secreta (service_role), usada pelo servidor para
--    criar usuários e liberar o acesso depois da troca de senha.
--    Projetos novos do Supabase podem vir sem essas permissões.
-- ---------------------------------------------------------------------
grant usage on schema public to service_role;
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant execute on all functions in schema public to service_role;
