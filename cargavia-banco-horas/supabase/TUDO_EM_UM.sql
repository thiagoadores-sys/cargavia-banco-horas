-- =====================================================================
-- 00_limpar.sql — Apaga as tabelas e funções da Cargavia para recomeçar.
-- Seguro para rodar num projeto vazio. Os usuários de login (auth.users)
-- são mantidos; o 05 recria os perfis deles.
-- =====================================================================
drop schema if exists seed cascade;
drop trigger if exists ao_criar_usuario on auth.users;
drop table if exists
  public.convencao_vinculos, public.absenteismo, public.ferias_periodos, public.banco_lancamentos, public.remuneracoes, public.feriados, public.convencoes,
  public.vagas, public.vagas_prioridade, public.quadro_novo, public.auditoria, public.importacoes, public.regras_custo,
  public.notificacoes, public.folgas, public.decisao_medicoes, public.decisao_eventos, public.decisoes, public.escalas,
  public.metas, public.horas_possiveis, public.turnover, public.horas_extras, public.quadro, public.ferias,
  public.banco_horas, public.semanas, public.colaboradores, public.setores, public.diretorias, public.unidades, public.perfis
  cascade;
do $$
declare r record;
begin
  for r in
    select p.oid::regprocedure as f from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and (p.proname like 'f\_%' or p.proname like '\_%'
      or p.proname in ('criar_perfil', 'is_admin', 'setores_visiveis', 'meu_papel', 'semana_atual', 'jornada', 'trabalha'))
  loop
    execute 'drop function if exists ' || r.f || ' cascade';
  end loop;
end $$;
-- =====================================================================
-- CARGAVIA LOGÍSTICA (EMPRESA FICTÍCIA) — Painel de Banco de Horas
-- 01_schema.sql: tabelas, segurança por perfil (RLS) e permissões
-- Rode no SQL Editor do Supabase ANTES do 02_funcoes.sql e 03_dados_ficticios.sql
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Cadastros (dimensões)
-- ---------------------------------------------------------------------
create table public.unidades (
  id smallint primary key,
  nome text not null unique,
  cidade text not null,
  uf char(2) not null,
  corporativo boolean not null default false
);

create table public.diretorias (
  id smallint primary key,
  nome text not null unique
);

create table public.setores (
  id int primary key,
  nome text not null,
  unidade_id smallint not null references public.unidades(id),
  diretoria_id smallint not null references public.diretorias(id),
  unique (unidade_id, nome)
);

create table public.colaboradores (
  id int primary key,
  matricula text not null unique,
  nome text not null,
  funcao text not null,
  setor_id int not null references public.setores(id),
  valor_hora numeric(8, 2) not null check (valor_hora > 0),
  admissao date not null,
  situacao text not null default 'Ativo'
);
create index colaboradores_setor_idx on public.colaboradores (setor_id);

-- Semanas de apuração. competencia = 1º dia do mês ao qual a semana pertence
create table public.semanas (
  id smallint primary key,
  inicio date not null,
  fim date not null,
  competencia date not null,
  rotulo text not null
);

-- ---------------------------------------------------------------------
-- 2. Fatos (setor_id gravado em cada linha = setor da pessoa naquela semana)
-- ---------------------------------------------------------------------
create table public.banco_horas (
  semana_id smallint not null references public.semanas(id),
  colaborador_id int not null references public.colaboradores(id),
  setor_id int not null references public.setores(id),
  horas numeric(7, 2) not null,   -- saldo acumulado ao fim da semana
  valor numeric(10, 2) not null,  -- passivo em R$ se o saldo fosse pago
  primary key (semana_id, colaborador_id)
);
create index banco_horas_setor_semana_idx on public.banco_horas (setor_id, semana_id);

create table public.ferias (
  semana_id smallint not null references public.semanas(id),
  colaborador_id int not null references public.colaboradores(id),
  setor_id int not null references public.setores(id),
  primary key (semana_id, colaborador_id)
);
create index ferias_setor_idx on public.ferias (setor_id, semana_id);

create table public.quadro (
  semana_id smallint not null references public.semanas(id),
  setor_id int not null references public.setores(id),
  limite int not null check (limite >= 0),
  ocupado int not null check (ocupado >= 0),
  primary key (semana_id, setor_id)
);

create table public.horas_extras (
  competencia date not null,
  setor_id int not null references public.setores(id),
  tipo text not null check (tipo in ('folha', 'rescisao')),
  horas numeric(10, 2) not null,
  valor numeric(12, 2) not null,
  primary key (competencia, setor_id, tipo)
);

create table public.turnover (
  competencia date not null,
  setor_id int not null references public.setores(id),
  hc int not null,
  admissoes int not null,
  desligamentos int not null,
  aumento_quadro int not null,
  reducao_quadro int not null,
  primary key (competencia, setor_id)
);

create table public.horas_possiveis (
  competencia date not null,
  setor_id int not null references public.setores(id),
  horas numeric(12, 2) not null,
  primary key (competencia, setor_id)
);

create table public.metas (
  competencia date not null,
  unidade_id smallint not null references public.unidades(id),
  meta_reducao numeric(5, 4) not null,  -- % de redução do saldo no mês (ex.: 0.10)
  meta_ibh numeric(5, 4) not null,      -- teto do Índice de Banco de Horas (ex.: 0.09)
  primary key (competencia, unidade_id)
);

-- ---------------------------------------------------------------------
-- 3. Usuários: perfil, papel e escopo
--    mestre    → vê tudo
--    diretor   → vê as diretorias em diretoria_ids
--    consultor → vê as unidades em unidade_ids
--    gestor    → vê os setores em setor_ids
-- ---------------------------------------------------------------------
create table public.perfis (
  id uuid primary key references auth.users(id) on delete cascade,
  nome text,
  email text,
  papel text not null default 'gestor' check (papel in ('mestre', 'diretor', 'consultor', 'gestor')),
  is_admin boolean not null default false,
  deve_trocar_senha boolean not null default true,
  diretoria_ids smallint[] not null default '{}',
  unidade_ids smallint[] not null default '{}',
  setor_ids int[] not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Todo usuário novo nasce sem acesso a dados e obrigado a trocar a senha
create or replace function public.criar_perfil()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.perfis (id, email, nome)
  values (new.id, new.email, coalesce(new.raw_user_meta_data ->> 'nome', split_part(new.email, '@', 1)));
  return new;
end;
$$;

create trigger ao_criar_usuario after insert on auth.users
  for each row execute function public.criar_perfil();

create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select p.is_admin from public.perfis p where p.id = (select auth.uid())), false);
$$;

-- Setores que o usuário logado pode ver. Enquanto a senha provisória não for
-- trocada, retorna vazio: o bloqueio vale no banco, não só na tela.
create or replace function public.setores_visiveis()
returns int[] language sql stable security definer set search_path = '' as $$
  select coalesce((
    select case p.papel
      when 'mestre'    then (select array_agg(s.id) from public.setores s)
      when 'diretor'   then (select array_agg(s.id) from public.setores s where s.diretoria_id = any (p.diretoria_ids))
      when 'consultor' then (select array_agg(s.id) from public.setores s where s.unidade_id = any (p.unidade_ids))
      when 'gestor'    then p.setor_ids
    end
    from public.perfis p
    where p.id = (select auth.uid()) and not p.deve_trocar_senha
  ), '{}'::int[]);
$$;

-- ---------------------------------------------------------------------
-- 4. Row Level Security
-- ---------------------------------------------------------------------
alter table public.unidades enable row level security;
alter table public.diretorias enable row level security;
alter table public.setores enable row level security;
alter table public.colaboradores enable row level security;
alter table public.semanas enable row level security;
alter table public.banco_horas enable row level security;
alter table public.ferias enable row level security;
alter table public.quadro enable row level security;
alter table public.horas_extras enable row level security;
alter table public.turnover enable row level security;
alter table public.horas_possiveis enable row level security;
alter table public.metas enable row level security;
alter table public.perfis enable row level security;

-- Cadastros gerais: qualquer usuário logado lê
create policy "logado le unidades" on public.unidades for select to authenticated using (true);
create policy "logado le diretorias" on public.diretorias for select to authenticated using (true);
create policy "logado le semanas" on public.semanas for select to authenticated using (true);
create policy "logado le metas" on public.metas for select to authenticated using (true);

-- Dados por setor: só o escopo do usuário
create policy "escopo setores" on public.setores for select to authenticated
  using (id = any ((select public.setores_visiveis())::int[]));
create policy "escopo colaboradores" on public.colaboradores for select to authenticated
  using (setor_id = any ((select public.setores_visiveis())::int[]));
create policy "escopo banco" on public.banco_horas for select to authenticated
  using (setor_id = any ((select public.setores_visiveis())::int[]));
create policy "escopo ferias" on public.ferias for select to authenticated
  using (setor_id = any ((select public.setores_visiveis())::int[]));
create policy "escopo quadro" on public.quadro for select to authenticated
  using (setor_id = any ((select public.setores_visiveis())::int[]));
create policy "escopo he" on public.horas_extras for select to authenticated
  using (setor_id = any ((select public.setores_visiveis())::int[]));
create policy "escopo turnover" on public.turnover for select to authenticated
  using (setor_id = any ((select public.setores_visiveis())::int[]));
create policy "escopo horas possiveis" on public.horas_possiveis for select to authenticated
  using (setor_id = any ((select public.setores_visiveis())::int[]));

-- Perfis: cada um lê o seu; admin lê todos. Gravação só pelo servidor (chave secreta).
create policy "le o proprio perfil" on public.perfis for select to authenticated
  using (id = (select auth.uid()) or (select public.is_admin()));

-- ---------------------------------------------------------------------
-- 5. Permissões (projetos novos do Supabase podem vir sem elas)
-- ---------------------------------------------------------------------
revoke all on all tables in schema public from anon;
grant usage on schema public to authenticated;
grant select on all tables in schema public to authenticated;
grant execute on function public.is_admin() to authenticated;
grant execute on function public.setores_visiveis() to authenticated;
-- =====================================================================
-- 02_funcoes.sql: funções de KPI chamadas pelo painel (supabase.rpc)
-- Todas rodam como o usuário logado (security invoker): o RLS do
-- 01_schema.sql filtra automaticamente o que cada perfil enxerga.
-- Parâmetros de filtro opcionais: p_unidade, p_diretoria, p_setor (null = todos)
-- =====================================================================

-- Setores dentro dos filtros E do escopo do usuário (RLS de setores)
create or replace function public.f_setores(p_unidade smallint default null, p_diretoria smallint default null, p_setor int default null)
returns setof int language sql stable as $$
  select s.id from public.setores s
  where (p_unidade is null or s.unidade_id = p_unidade)
    and (p_diretoria is null or s.diretoria_id = p_diretoria)
    and (p_setor is null or s.id = p_setor);
$$;

-- ---------------------------------------------------------------------
-- Evolução semanal do saldo (gráfico de tendência)
-- ---------------------------------------------------------------------
create or replace function public.f_evolucao(p_unidade smallint default null, p_diretoria smallint default null, p_setor int default null)
returns table (semana_id smallint, rotulo text, competencia date, horas numeric, valor numeric, colaboradores bigint)
language sql stable as $$
  select w.id, w.rotulo, w.competencia,
         coalesce(sum(b.horas), 0), coalesce(sum(b.valor), 0), count(b.colaborador_id)
  from public.semanas w
  left join public.banco_horas b
    on b.semana_id = w.id and b.setor_id in (select public.f_setores(p_unidade, p_diretoria, p_setor))
  group by w.id
  order by w.id;
$$;

-- ---------------------------------------------------------------------
-- Resumo da semana: todos os KPIs dos cards em um JSON
-- ---------------------------------------------------------------------
create or replace function public.f_resumo(p_semana smallint, p_unidade smallint default null, p_diretoria smallint default null, p_setor int default null)
returns jsonb language plpgsql stable as $$
declare
  v_comp date; v_comp_ant date;
  v_ini smallint; v_fim smallint; v_base smallint;
  r jsonb;
begin
  select competencia into v_comp from public.semanas where id = p_semana;
  if v_comp is null then return null; end if;
  v_comp_ant := (v_comp - interval '1 month')::date;
  select min(id), max(id) into v_ini, v_fim from public.semanas where competencia = v_comp;
  -- Base da meta = fechamento do mês anterior (última semana); se não houver, 1ª semana do mês
  select coalesce(max(id), v_ini) into v_base from public.semanas where competencia = v_comp_ant;

  with s as (select public.f_setores(p_unidade, p_diretoria, p_setor) as id),
  b as (
    select b.semana_id, b.horas, b.valor, b.colaborador_id, st.unidade_id
    from public.banco_horas b join public.setores st on st.id = b.setor_id
    where b.setor_id in (select id from s) and b.semana_id in (p_semana, p_semana - 1, v_base)
  ),
  atual as (select * from b where semana_id = p_semana),
  top100 as (select horas from atual order by horas desc limit 100),
  meta_u as (
    select bb.unidade_id, sum(bb.horas) as base_u, max(m.meta_reducao) as meta
    from b bb join public.metas m on m.unidade_id = bb.unidade_id and m.competencia = v_comp
    where bb.semana_id = v_base group by bb.unidade_id
  ),
  hp as (
    select st.unidade_id, sum(h.horas) as horas, max(m.meta_ibh) as meta
    from public.horas_possiveis h join public.setores st on st.id = h.setor_id
    left join public.metas m on m.unidade_id = st.unidade_id and m.competencia = v_comp
    where h.competencia = v_comp and h.setor_id in (select id from s) group by st.unidade_id
  )
  select jsonb_build_object(
    'competencia', v_comp,
    'semana_inicio_mes', v_ini, 'semana_fim_mes', v_fim, 'semana_base', v_base,
    'semanas_restantes', v_fim - p_semana,
    'semanas_decorridas', p_semana - v_base,
    'horas', coalesce((select sum(horas) from atual), 0),
    'valor', coalesce((select sum(valor) from atual), 0),
    'colaboradores', (select count(*) from atual),
    'horas_ant', coalesce((select sum(horas) from b where semana_id = p_semana - 1), 0),
    'valor_ant', coalesce((select sum(valor) from b where semana_id = p_semana - 1), 0),
    'horas_base', coalesce((select sum(horas) from b where semana_id = v_base), 0),
    'valor_base', coalesce((select sum(valor) from b where semana_id = v_base), 0),
    'meta_reducao', coalesce((select sum(base_u * meta) / nullif(sum(base_u), 0) from meta_u), 0.10),
    'top100_horas', coalesce((select sum(horas) from top100), 0),
    'risco_compulsorio', (select count(*) from atual where horas > 180),
    'risco_critico', (select count(*) from atual where horas > 100 and horas <= 180),
    'risco_alto', (select count(*) from atual where horas > 60 and horas <= 100),
    'risco_medio', (select count(*) from atual where horas > 30 and horas <= 60),
    'he_folha_horas', coalesce((select sum(horas) from public.horas_extras where competencia = v_comp_ant and tipo = 'folha' and setor_id in (select id from s)), 0),
    'he_folha_valor', coalesce((select sum(valor) from public.horas_extras where competencia = v_comp_ant and tipo = 'folha' and setor_id in (select id from s)), 0),
    'he_rescisao_horas', coalesce((select sum(horas) from public.horas_extras where competencia = v_comp_ant and tipo = 'rescisao' and setor_id in (select id from s)), 0),
    'he_rescisao_valor', coalesce((select sum(valor) from public.horas_extras where competencia = v_comp_ant and tipo = 'rescisao' and setor_id in (select id from s)), 0),
    'competencia_ant', v_comp_ant,
    'tn_hc', coalesce((select sum(hc) from public.turnover where competencia = v_comp_ant and setor_id in (select id from s)), 0),
    'tn_adm', coalesce((select sum(admissoes) from public.turnover where competencia = v_comp_ant and setor_id in (select id from s)), 0),
    'tn_desl', coalesce((select sum(desligamentos) from public.turnover where competencia = v_comp_ant and setor_id in (select id from s)), 0),
    'tn_aum', coalesce((select sum(aumento_quadro) from public.turnover where competencia = v_comp_ant and setor_id in (select id from s)), 0),
    'tn_red', coalesce((select sum(reducao_quadro) from public.turnover where competencia = v_comp_ant and setor_id in (select id from s)), 0),
    'quadro_limite', coalesce((select sum(limite) from public.quadro where semana_id = p_semana and setor_id in (select id from s)), 0),
    'quadro_ocupado', coalesce((select sum(ocupado) from public.quadro where semana_id = p_semana and setor_id in (select id from s)), 0),
    'ferias', (select count(*) from public.ferias where semana_id = p_semana and setor_id in (select id from s)),
    'horas_possiveis', coalesce((select sum(horas) from hp), 0),
    'meta_ibh', coalesce((select sum(horas * meta) / nullif(sum(horas), 0) from hp), 0.09)
  ) into r;
  return r;
end;
$$;

-- ---------------------------------------------------------------------
-- Ranking por unidade / diretoria / setor (semana atual vs anterior)
-- ---------------------------------------------------------------------
create or replace function public.f_ranking(p_semana smallint, p_dim text default 'diretoria', p_unidade smallint default null, p_diretoria smallint default null, p_setor int default null)
returns table (chave text, horas numeric, valor numeric, colaboradores bigint, criticos bigint, horas_ant numeric, valor_ant numeric)
language sql stable as $$
  with b as (
    select b.semana_id, b.horas, b.valor,
      case p_dim when 'unidade' then u.nome when 'setor' then st.nome || ' · ' || u.nome else d.nome end as chave
    from public.banco_horas b
    join public.setores st on st.id = b.setor_id
    join public.unidades u on u.id = st.unidade_id
    join public.diretorias d on d.id = st.diretoria_id
    where b.semana_id in (p_semana, p_semana - 1)
      and b.setor_id in (select public.f_setores(p_unidade, p_diretoria, p_setor))
  )
  select chave,
    coalesce(sum(horas) filter (where semana_id = p_semana), 0),
    coalesce(sum(valor) filter (where semana_id = p_semana), 0),
    count(*) filter (where semana_id = p_semana),
    count(*) filter (where semana_id = p_semana and horas > 100),
    coalesce(sum(horas) filter (where semana_id = p_semana - 1), 0),
    coalesce(sum(valor) filter (where semana_id = p_semana - 1), 0)
  from b group by chave
  order by 2 desc;
$$;

-- ---------------------------------------------------------------------
-- Top 100 com posição atual e anterior (tabela + entradas/saídas)
-- ---------------------------------------------------------------------
create or replace function public.f_top_mov(p_semana smallint, p_ordem text default 'horas', p_unidade smallint default null, p_diretoria smallint default null, p_setor int default null)
returns table (colaborador_id int, matricula text, nome text, funcao text, setor text, unidade text, diretoria text,
               horas numeric, valor numeric, horas_ant numeric, valor_ant numeric, pos bigint, pos_ant bigint)
language sql stable as $$
  with s as (select public.f_setores(p_unidade, p_diretoria, p_setor) as id),
  cur as (
    select b.colaborador_id, b.horas, b.valor, b.setor_id,
      row_number() over (order by case when p_ordem = 'valor' then b.valor else b.horas end desc, b.colaborador_id) as pos
    from public.banco_horas b where b.semana_id = p_semana and b.setor_id in (select id from s)
  ),
  ant as (
    select b.colaborador_id, b.horas, b.valor, b.setor_id,
      row_number() over (order by case when p_ordem = 'valor' then b.valor else b.horas end desc, b.colaborador_id) as pos
    from public.banco_horas b where b.semana_id = p_semana - 1 and b.setor_id in (select id from s)
  ),
  ids as (
    select colaborador_id from cur where pos <= 100
    union select colaborador_id from ant where pos <= 100
  )
  select c.id, c.matricula, c.nome, c.funcao, st.nome, u.nome, d.nome,
    coalesce(cur.horas, 0), coalesce(cur.valor, 0), coalesce(ant.horas, 0), coalesce(ant.valor, 0),
    case when cur.pos <= 100 then cur.pos end, case when ant.pos <= 100 then ant.pos end
  from ids
  join public.colaboradores c on c.id = ids.colaborador_id
  left join cur on cur.colaborador_id = ids.colaborador_id
  left join ant on ant.colaborador_id = ids.colaborador_id
  join public.setores st on st.id = coalesce(cur.setor_id, ant.setor_id)
  join public.unidades u on u.id = st.unidade_id
  join public.diretorias d on d.id = st.diretoria_id
  order by cur.pos nulls last, ant.pos;
$$;

-- ---------------------------------------------------------------------
-- Maiores variações individuais na semana (reduções e aumentos)
-- ---------------------------------------------------------------------
create or replace function public.f_variacoes(p_semana smallint, p_limite int default 10, p_unidade smallint default null, p_diretoria smallint default null, p_setor int default null)
returns table (tipo text, colaborador_id int, nome text, unidade text, setor text, horas numeric, horas_ant numeric, diff_horas numeric, diff_valor numeric)
language sql stable as $$
  with s as (select public.f_setores(p_unidade, p_diretoria, p_setor) as id),
  v as (
    select coalesce(a.colaborador_id, p.colaborador_id) as colaborador_id,
      coalesce(a.setor_id, p.setor_id) as setor_id,
      coalesce(a.horas, 0) as horas, coalesce(p.horas, 0) as horas_ant,
      coalesce(a.horas, 0) - coalesce(p.horas, 0) as diff_horas,
      coalesce(a.valor, 0) - coalesce(p.valor, 0) as diff_valor
    from (select * from public.banco_horas where semana_id = p_semana and setor_id in (select id from s)) a
    full join (select * from public.banco_horas where semana_id = p_semana - 1 and setor_id in (select id from s)) p
      on p.colaborador_id = a.colaborador_id
  ),
  ranked as (
    (select 'reducao'::text as tipo, * from v where diff_horas < 0 order by diff_horas asc limit p_limite)
    union all
    (select 'aumento'::text, * from v where diff_horas > 0 order by diff_horas desc limit p_limite)
  )
  select r.tipo, r.colaborador_id, c.nome, u.nome, st.nome, r.horas, r.horas_ant, r.diff_horas, r.diff_valor
  from ranked r
  join public.colaboradores c on c.id = r.colaborador_id
  join public.setores st on st.id = r.setor_id
  join public.unidades u on u.id = st.unidade_id;
$$;

-- ---------------------------------------------------------------------
-- Matriz "contratar × compensar": defasagem de quadro × banco por pessoa
-- ---------------------------------------------------------------------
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

-- ---------------------------------------------------------------------
-- Índice de Banco de Horas (IBH) = saldo no fechamento ÷ horas possíveis
-- ---------------------------------------------------------------------
create or replace function public.f_ibh_mensal(p_unidade smallint default null, p_diretoria smallint default null, p_setor int default null)
returns table (competencia date, horas_banco numeric, horas_possiveis numeric, ibh numeric, meta_ibh numeric)
language sql stable as $$
  with s as (select public.f_setores(p_unidade, p_diretoria, p_setor) as id),
  fech as (select competencia, max(id) as semana_id from public.semanas group by competencia),
  bh as (
    select f.competencia, sum(b.horas) as horas
    from fech f join public.banco_horas b on b.semana_id = f.semana_id
    where b.setor_id in (select id from s) group by f.competencia
  ),
  hp as (
    select h.competencia, sum(h.horas) as horas, sum(h.horas * m.meta_ibh) / nullif(sum(h.horas), 0) as meta
    from public.horas_possiveis h
    join public.setores st on st.id = h.setor_id
    join public.metas m on m.unidade_id = st.unidade_id and m.competencia = h.competencia
    where h.setor_id in (select id from s) group by h.competencia
  )
  select hp.competencia, coalesce(bh.horas, 0), hp.horas,
         round(coalesce(bh.horas, 0) / nullif(hp.horas, 0), 4), round(hp.meta, 4)
  from hp left join bh on bh.competencia = hp.competencia
  order by hp.competencia;
$$;

create or replace function public.f_ibh_ranking(p_competencia date, p_dim text default 'setor', p_unidade smallint default null, p_diretoria smallint default null, p_setor int default null)
returns table (chave text, horas_possiveis numeric, horas_banco numeric, ibh numeric, meta numeric, desvio numeric)
language sql stable as $$
  with s as (select public.f_setores(p_unidade, p_diretoria, p_setor) as id),
  fech as (select max(id) as semana_id from public.semanas where competencia = p_competencia),
  base as (
    select st.id as setor_id,
      case p_dim when 'unidade' then u.nome when 'diretoria' then d.nome else st.nome || ' · ' || u.nome end as chave,
      h.horas as hp, m.meta_ibh,
      coalesce((select sum(b.horas) from public.banco_horas b where b.setor_id = st.id and b.semana_id = (select semana_id from fech)), 0) as bh
    from public.setores st
    join public.unidades u on u.id = st.unidade_id
    join public.diretorias d on d.id = st.diretoria_id
    join public.horas_possiveis h on h.setor_id = st.id and h.competencia = p_competencia
    join public.metas m on m.unidade_id = st.unidade_id and m.competencia = p_competencia
    where st.id in (select id from s)
  )
  select chave, sum(hp), sum(bh),
    round(sum(bh) / nullif(sum(hp), 0), 4),
    round(sum(hp * meta_ibh) / nullif(sum(hp), 0), 4),
    round(sum(bh) / nullif(sum(hp), 0) - sum(hp * meta_ibh) / nullif(sum(hp), 0), 4)
  from base group by chave
  order by 6 desc;
$$;

revoke execute on all functions in schema public from public, anon;
grant execute on all functions in schema public to authenticated;
-- =====================================================================
-- 03_dados_ficticios.sql — DADOS 100% FICTÍCIOS (portfólio)
-- Cargavia Logística: 8 unidades, 97 setores, ~2.000 colaboradores,
-- 26 semanas (01/06/2026 a 29/11/2026). Nomes gerados por combinação.
-- Determinístico: rodar de novo gera exatamente os mesmos números.
-- Rode UMA vez, depois do 01_schema.sql e do 02_funcoes.sql.
-- =====================================================================

-- Objetos de apoio ficam no esquema "seed" (o SQL Editor pode rodar cada
-- comando numa sessão diferente, então não usamos tabelas temporárias).
create schema if not exists seed;

-- Número pseudoaleatório estável entre 0 e 1 a partir de um texto
create or replace function seed.rnd(k text) returns double precision
language sql immutable as $$
  select ('x' || substr(md5(k), 1, 12))::bit(48)::bigint / 281474976710656.0
$$;

-- ---------------------------------------------------------------------
-- Cadastros
-- ---------------------------------------------------------------------
insert into public.unidades (id, nome, cidade, uf, corporativo) values
  (1, 'Matriz', 'São Paulo', 'SP', true),
  (2, 'CD Guarulhos', 'Guarulhos', 'SP', false),
  (3, 'CD Cajamar', 'Cajamar', 'SP', false),
  (4, 'CD Campinas', 'Campinas', 'SP', false),
  (5, 'CD Contagem', 'Contagem', 'MG', false),
  (6, 'CD Curitiba', 'Curitiba', 'PR', false),
  (7, 'CD Joinville', 'Joinville', 'SC', false),
  (8, 'CD Recife', 'Recife', 'PE', false);

insert into public.diretorias (id, nome) values
  (1, 'Operações'), (2, 'Armazenagem'), (3, 'Transportes'),
  (4, 'Pessoas e Cultura'), (5, 'Financeira'), (6, 'Comercial e Clientes');

-- Fatores por unidade: tamanho, propensão a banco e tendência no semestre
create table seed.t_unid (unidade_id smallint, tam numeric, prop numeric, tend numeric);
insert into seed.t_unid values
  (1, 1.00, 0.70,  0.00), (2, 1.30, 1.25,  0.06), (3, 1.25, 1.10, -0.04),
  (4, 1.00, 0.90, -0.06), (5, 0.90, 1.00,  0.02), (6, 0.85, 0.80, -0.08),
  (7, 0.70, 0.75, -0.05), (8, 0.80, 1.15,  0.08);

-- Modelos de setor: diretoria, headcount base, propensão, funções, R$/hora base
create table seed.t_setor (ordem int, nome text, diretoria_id smallint, hc int, prop numeric, funcoes text[], vh numeric, matriz boolean);
insert into seed.t_setor values
  (1, 'Recebimento', 2, 34, 1.00, array['Conferente','Auxiliar de Logística','Operador de Empilhadeira'], 16, false),
  (2, 'Separação (Picking)', 2, 64, 1.35, array['Separador','Separador','Auxiliar de Logística','Líder de Turno'], 14, false),
  (3, 'Expedição', 1, 46, 1.25, array['Conferente','Auxiliar de Expedição','Operador de Empilhadeira'], 15, false),
  (4, 'Armazenagem e Endereçamento', 2, 28, 0.90, array['Operador de Empilhadeira','Auxiliar de Logística'], 15, false),
  (5, 'Inventário', 2, 12, 0.70, array['Inventariante','Analista de Inventário'], 17, false),
  (6, 'Logística Reversa', 1, 14, 1.10, array['Auxiliar de Logística','Conferente'], 14, false),
  (7, 'Frota Própria', 3, 30, 1.50, array['Motorista de Entrega','Motorista Carreteiro','Ajudante de Entrega'], 22, false),
  (8, 'Roteirização', 3, 8, 0.80, array['Analista de Roteirização','Assistente de Tráfego'], 24, false),
  (9, 'Manutenção', 1, 10, 1.20, array['Mecânico','Eletricista de Manutenção'], 26, false),
  (10, 'Segurança Patrimonial', 1, 12, 0.60, array['Vigilante','Porteiro'], 15, false),
  (11, 'Qualidade', 1, 6, 0.50, array['Analista de Qualidade','Inspetor de Qualidade'], 21, false),
  (12, 'Administrativo do CD', 5, 7, 0.40, array['Assistente Administrativo','Analista Administrativo'], 20, false),
  (13, 'Atendimento ao Cliente', 6, 9, 0.60, array['Analista de Atendimento','Assistente de Atendimento'], 19, false),
  (14, 'Controladoria', 5, 10, 0.50, array['Analista Financeiro','Analista Contábil'], 32, true),
  (15, 'Folha e Benefícios', 4, 8, 0.60, array['Analista de Departamento Pessoal','Assistente de DP'], 28, true),
  (16, 'Atração e Seleção', 4, 7, 0.40, array['Analista de Recrutamento','Assistente de RH'], 27, true),
  (17, 'Comercial', 6, 12, 0.50, array['Executivo de Contas','Analista Comercial'], 34, true),
  (18, 'Tecnologia', 1, 14, 0.70, array['Analista de Sistemas','Suporte Técnico'], 38, true),
  (19, 'Planejamento de Transportes', 3, 9, 0.80, array['Analista de Planejamento','Coordenador de Transportes'], 33, true);

insert into public.setores (id, nome, unidade_id, diretoria_id)
select row_number() over (order by u.unidade_id, t.ordem), t.nome, u.unidade_id, t.diretoria_id
from seed.t_unid u join seed.t_setor t on t.matriz = (u.unidade_id = 1);

-- Semanas: segunda a domingo; competência = mês do domingo
insert into public.semanas (id, inicio, fim, competencia, rotulo)
select n, d::date, (d + interval '6 days')::date,
       date_trunc('month', d + interval '6 days')::date,
       to_char(d, 'DD/MM') || ' a ' || to_char(d + interval '6 days', 'DD/MM')
from generate_series(1, 26) n
cross join lateral (select date '2026-06-01' + (n - 1) * 7 as d) x;

-- Curva do semestre (pico de agosto, programa de redução em set/out, Black Friday no fim de novembro)
create table seed.t_curva (semana_id smallint, fator numeric);
insert into seed.t_curva
select i, v from unnest(array[
  0.92, 0.96, 1.00, 1.03,
  1.07, 1.10, 1.14, 1.17,
  1.21, 1.25, 1.28, 1.30, 1.31,
  1.27, 1.21, 1.16, 1.12,
  1.10, 1.07, 1.05, 1.03,
  1.00, 0.97, 0.95, 0.97, 1.05
]::numeric[]) with ordinality as a(v, i);

-- ---------------------------------------------------------------------
-- Colaboradores (nomes fictícios por combinação)
-- ---------------------------------------------------------------------
create table seed.t_nomes (lista text, pos int, nome text);
insert into seed.t_nomes select 'p', i, n from unnest(array[
  'Ana','Bruno','Carla','Diego','Eduarda','Felipe','Gabriela','Henrique','Isabela','João',
  'Karina','Lucas','Mariana','Nicolas','Olívia','Pedro','Queila','Rafael','Sabrina','Talita',
  'Ursula','Vinícius','Wesley','Yasmin','Alan','Beatriz','Caio','Daniela','Elias','Fernanda',
  'Gustavo','Helena','Igor','Juliana','Kevin','Larissa','Matheus','Natália','Otávio','Paula',
  'Renan','Simone','Tatiane','Vanessa','William','Aline','Bianca','Cristiano','Davi','Érica'
]) with ordinality as a(n, i);
insert into seed.t_nomes select 's', i, n from unnest(array[
  'Almeida','Barbosa','Cardoso','Dantas','Esteves','Ferraz','Gomes','Holanda','Ibrahim','Jardim',
  'Klein','Lacerda','Moreira','Nogueira','Oliveira','Prado','Queiroz','Rezende','Siqueira','Teixeira',
  'Uchoa','Vasconcelos','Werneck','Xavier','Yamada','Zanetti','Assis','Brandão','Couto','Duarte',
  'Freitas','Garcia','Hoffmann','Lopes','Macedo','Neves','Pacheco','Ramos','Sampaio','Toledo'
]) with ordinality as a(n, i);

create table seed.t_colab as
with base as (
  select s.id as setor_id, s.unidade_id, ts.funcoes, ts.vh, ts.prop as prop_setor, u.prop as prop_unid, u.tend,
         generate_series(1, greatest(3, round(ts.hc * u.tam)::int)) as k
  from public.setores s
  join seed.t_setor ts on ts.nome = s.nome
  join seed.t_unid u on u.unidade_id = s.unidade_id
)
select row_number() over (order by setor_id, k)::int as id, b.*
from base b;

insert into public.colaboradores (id, matricula, nome, funcao, setor_id, valor_hora, admissao)
select c.id,
  'CV' || lpad((10000 + c.id * 7)::text, 5, '0'),
  (select nome from seed.t_nomes where lista = 'p' and pos = 1 + floor(seed.rnd('p' || c.id) * 50)::int) || ' ' ||
  (select nome from seed.t_nomes where lista = 's' and pos = 1 + floor(seed.rnd('s' || c.id) * 40)::int) || ' ' ||
  (select nome from seed.t_nomes where lista = 's' and pos = 1 + floor(seed.rnd('s2' || c.id) * 40)::int),
  c.funcoes[1 + floor(seed.rnd('f' || c.id) * array_length(c.funcoes, 1))::int],
  c.setor_id,
  round((c.vh * (0.85 + 0.4 * seed.rnd('vh' || c.id)))::numeric, 2),
  date '2015-01-01' + floor(seed.rnd('adm' || c.id) * 3950)::int
from seed.t_colab c;

-- ---------------------------------------------------------------------
-- Banco de horas semanal (saldo acumulado por pessoa)
-- ---------------------------------------------------------------------
insert into public.banco_horas (semana_id, colaborador_id, setor_id, horas, valor)
select w.semana_id, c.id, c.setor_id, h.horas, round(h.horas * col.valor_hora * 1.5, 2)
from seed.t_colab c
join public.colaboradores col on col.id = c.id
cross join seed.t_curva w
cross join lateral (
  select round((
    18
    * (-ln(1 - seed.rnd('prop' || c.id) * 0.999))                     -- propensão individual
    * case when seed.rnd('cauda' || c.id) < 0.04 then 3 else 1 end   -- poucos casos extremos
    * c.prop_setor * c.prop_unid
    * w.fator * (1 + c.tend * (w.semana_id - 13) / 13.0)                -- curva do semestre por unidade
    * (0.85 + 0.30 * seed.rnd('n' || c.id || '-' || w.semana_id))    -- variação semanal
  )::numeric, 2) as horas
) h;

-- Férias: ~55% tiram um bloco de 4 semanas no período
insert into public.ferias (semana_id, colaborador_id, setor_id)
select w, c.id, c.setor_id
from seed.t_colab c
cross join lateral (select 1 + floor(seed.rnd('fi' || c.id) * 23)::int as ini) f
cross join lateral generate_series(f.ini, f.ini + 3) w
where seed.rnd('fe' || c.id) < 0.55;

-- Quadro (limite × ocupado): setores com mais banco tendem a ter mais vagas abertas
insert into public.quadro (semana_id, setor_id, limite, ocupado)
select w.semana_id, s.id, q.limite, q.limite - q.vagas
from public.setores s
join seed.t_setor ts on ts.nome = s.nome
join (select setor_id, count(*) n from seed.t_colab group by setor_id) n on n.setor_id = s.id
cross join seed.t_curva w
cross join lateral (select ceil(n.n * 1.06)::int as limite) l
cross join lateral (
  select l.limite,
    least(l.limite, round(l.limite * (0.01 + 0.09 * seed.rnd('vg' || s.id) * ts.prop)
          * (0.8 + 0.4 * seed.rnd('vgw' || s.id || '-' || w.semana_id)))::int) as vagas
) q;

-- Horas possíveis no mês: pessoas × 176 h × 93% (descontando férias e ausências)
insert into public.horas_possiveis (competencia, setor_id, horas)
select m.competencia, c.setor_id, round(count(*) * 176 * 0.93, 2)
from seed.t_colab c cross join (select distinct competencia from public.semanas) m
group by m.competencia, c.setor_id;

-- Metas por unidade e mês
insert into public.metas (competencia, unidade_id, meta_reducao, meta_ibh)
select m.competencia, u.unidade_id,
  case extract(month from m.competencia)::int when 6 then 0.05 when 7 then 0.05 when 8 then 0.06
       when 9 then 0.10 when 10 then 0.08 else 0.10 end,
  case when u.unidade_id = 1 then 0.08
       else 0.14 - 0.005 * (extract(month from m.competencia)::int - 6) end
from (select distinct competencia from public.semanas) m cross join seed.t_unid u;

-- Horas extras pagas em folha e em rescisão (por setor e mês)
insert into public.horas_extras (competencia, setor_id, tipo, horas, valor)
select m.competencia, c.setor_id, 'folha',
  round(sum(4 * c.prop_setor * c.prop_unid * m.fator * (0.6 + 0.8 * seed.rnd('he' || c.id || m.competencia)))::numeric, 2),
  round(sum(4 * c.prop_setor * c.prop_unid * m.fator * (0.6 + 0.8 * seed.rnd('he' || c.id || m.competencia)) * col.valor_hora * 1.5)::numeric, 2)
from seed.t_colab c
join public.colaboradores col on col.id = c.id
join (select s.competencia, avg(w.fator) as fator from public.semanas s join seed.t_curva w on w.semana_id = s.id group by 1) m on true
group by m.competencia, c.setor_id;

insert into public.turnover (competencia, setor_id, hc, admissoes, desligamentos, aumento_quadro, reducao_quadro)
select m.competencia, n.setor_id, n.n,
  t.desl + round(n.n * 0.012 * seed.rnd('ad' || n.setor_id || m.competencia))::int,
  t.desl,
  round(t.desl * 0.3 * seed.rnd('au' || n.setor_id || m.competencia))::int,
  round(t.desl * 0.15 * seed.rnd('rd' || n.setor_id || m.competencia))::int
from (select setor_id, count(*) n from seed.t_colab group by setor_id) n
cross join (select distinct competencia from public.semanas) m
cross join lateral (select round(n.n * (0.012 + 0.03 * seed.rnd('dl' || n.setor_id || m.competencia)))::int as desl) t;

insert into public.horas_extras (competencia, setor_id, tipo, horas, valor)
select t.competencia, t.setor_id, 'rescisao',
  round((t.desligamentos * 22 * (0.5 + seed.rnd('rh' || t.setor_id || t.competencia)))::numeric, 2),
  round((t.desligamentos * 22 * (0.5 + seed.rnd('rh' || t.setor_id || t.competencia)) * v.vh * 1.5)::numeric, 2)
from public.turnover t
join (select setor_id, avg(valor_hora) vh from public.colaboradores group by setor_id) v on v.setor_id = t.setor_id
where t.desligamentos > 0;

-- Conferência rápida
select
  (select count(*) from public.setores) as setores,
  (select count(*) from public.colaboradores) as colaboradores,
  (select count(*) from public.banco_horas) as linhas_banco,
  (select round(sum(horas)) from public.banco_horas where semana_id = 26) as saldo_ultima_semana;

drop schema if exists seed cascade;
-- =====================================================================
-- 04_fluxo.sql — Decisões da diretoria, notificações, folgas, escalas e
-- medição de eficácia. Rode DEPOIS do 01, 02 e 03.
-- Toda gravação passa por funções (security definer) que checam o perfil:
-- o navegador nunca grava direto nas tabelas.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Novo perfil: RH (vê todos os setores, aprova folgas, corrige escalas)
-- ---------------------------------------------------------------------
alter table public.perfis drop constraint if exists perfis_papel_check;
alter table public.perfis add constraint perfis_papel_check
  check (papel in ('mestre', 'diretor', 'consultor', 'gestor', 'rh'));

create or replace function public.setores_visiveis()
returns int[] language sql stable security definer set search_path = '' as $$
  select coalesce((
    select case p.papel
      when 'mestre'    then (select array_agg(s.id) from public.setores s)
      when 'rh'        then (select array_agg(s.id) from public.setores s)
      when 'diretor'   then (select array_agg(s.id) from public.setores s where s.diretoria_id = any (p.diretoria_ids))
      when 'consultor' then (select array_agg(s.id) from public.setores s where s.unidade_id = any (p.unidade_ids))
      when 'gestor'    then p.setor_ids
    end
    from public.perfis p
    where p.id = (select auth.uid()) and not p.deve_trocar_senha
  ), '{}'::int[]);
$$;

-- Papel do usuário logado (nulo enquanto a senha provisória não for trocada)
create or replace function public.meu_papel()
returns text language sql stable security definer set search_path = '' as $$
  select p.papel from public.perfis p where p.id = (select auth.uid()) and not p.deve_trocar_senha;
$$;

-- Semana mais recente com dados importados (data de referência das medições)
create or replace function public.semana_atual()
returns smallint language sql stable security definer set search_path = '' as $$
  select max(id) from public.semanas;
$$;

-- ---------------------------------------------------------------------
-- 2. Escalas e jornada
-- ---------------------------------------------------------------------
create table public.escalas (
  colaborador_id int primary key references public.colaboradores(id) on delete cascade,
  setor_id int not null references public.setores(id),
  escala text not null check (escala in ('5x2', '6x1', '12x36', '12x72', '24x48')),
  inicio_ciclo date not null default date '2026-12-01',  -- 1º plantão (escalas de plantão)
  origem text not null default 'rh' check (origem in ('rh', 'gestor')),
  alterado_por uuid references auth.users(id),
  alterado_em timestamptz not null default now()
);

create or replace function public.jornada(p_escala text)
returns numeric language sql immutable as $$
  select case p_escala when '5x2' then 8.8 when '6x1' then 7.3333 when '24x48' then 24 else 12 end;
$$;

-- A pessoa trabalha nesse dia, pela escala?
create or replace function public.trabalha(p_escala text, p_inicio date, p_dia date)
returns boolean language sql immutable as $$
  select case p_escala
    when '5x2' then extract(isodow from p_dia) between 1 and 5
    when '6x1' then extract(isodow from p_dia) between 1 and 6
    when '12x36' then mod(mod(p_dia - p_inicio, 2) + 2, 2) = 0
    when '12x72' then mod(mod(p_dia - p_inicio, 4) + 4, 4) = 0
    when '24x48' then mod(mod(p_dia - p_inicio, 3) + 3, 3) = 0
  end;
$$;

-- ---------------------------------------------------------------------
-- 3. Decisões, eventos, medições e notificações
-- ---------------------------------------------------------------------
create table public.decisoes (
  id uuid primary key default gen_random_uuid(),
  setor_id int not null references public.setores(id),
  tipo text not null check (tipo in ('folgas', 'suspender_he', 'contratar', 'justificar')),
  titulo text not null,
  descricao text not null default '',
  colaborador_ids int[] not null default '{}',
  meta_reducao numeric(5, 4) not null default 0.10,       -- 0.10 = reduzir 10%
  prazo date not null,
  status text not null default 'aguardando' check (status in
    ('aguardando', 'proposta', 'recusada', 'execucao', 'justificar', 'avaliar', 'concluida', 'escalada', 'cancelada')),
  gestor_id uuid references auth.users(id),
  criado_por uuid references auth.users(id),
  criado_em timestamptz not null default now(),
  respondido_em timestamptz,
  banco_inicial numeric(10, 2) not null default 0,
  resposta text,
  motivo text,
  nova_data date,
  prazo_justificativa date,
  justificativa jsonb,
  tentativas int not null default 0
);
create index decisoes_setor_idx on public.decisoes (setor_id, status);

create table public.decisao_eventos (
  id bigint generated always as identity primary key,
  decisao_id uuid not null references public.decisoes(id) on delete cascade,
  quando timestamptz not null default now(),
  autor uuid references auth.users(id),
  tipo text not null,
  texto text not null default ''
);
create index decisao_eventos_idx on public.decisao_eventos (decisao_id, quando);

create table public.decisao_medicoes (
  id bigint generated always as identity primary key,
  decisao_id uuid not null references public.decisoes(id) on delete cascade,
  gestor_id uuid references auth.users(id),
  medido_em timestamptz not null default now(),
  banco_inicial numeric(10, 2) not null,
  banco_final numeric(10, 2) not null,
  variacao numeric(8, 4) not null,
  meta numeric(5, 4) not null,
  resultado text not null check (resultado in ('eficaz', 'parcial', 'nao_eficaz')),
  externo_aceito boolean not null default false   -- diretoria aceitou causa externa
);
create index decisao_medicoes_gestor_idx on public.decisao_medicoes (gestor_id);

create table public.notificacoes (
  id bigint generated always as identity primary key,
  usuario_id uuid not null references auth.users(id) on delete cascade,
  titulo text not null,
  texto text not null default '',
  link text not null default '/',
  lida boolean not null default false,
  criada_em timestamptz not null default now()
);
create index notificacoes_usuario_idx on public.notificacoes (usuario_id, lida, criada_em desc);

-- ---------------------------------------------------------------------
-- 4. Folgas (agendadas pelo gestor, aprovadas pelo RH, confirmadas depois)
-- ---------------------------------------------------------------------
create table public.folgas (
  id uuid primary key default gen_random_uuid(),
  colaborador_id int not null references public.colaboradores(id) on delete cascade,
  setor_id int not null references public.setores(id),
  dia date not null,
  tipo text not null check (tipo in ('dia', 'cedo', 'tarde')),
  horas numeric(5, 2) not null check (horas > 0),
  status text not null default 'aguardando_rh' check (status in ('aguardando_rh', 'aprovada', 'recusada_rh', 'cancelada')),
  confirmacao text not null default 'pendente' check (confirmacao in ('pendente', 'sim', 'nao', 'remarcar')),
  motivo_nao text,
  decisao_id uuid references public.decisoes(id) on delete set null,
  criado_por uuid references auth.users(id),
  criado_em timestamptz not null default now(),
  avaliado_por uuid references auth.users(id),
  avaliado_em timestamptz
);
create unique index folgas_unica_idx on public.folgas (colaborador_id, dia) where status <> 'cancelada';
create index folgas_setor_idx on public.folgas (setor_id, dia);

-- ---------------------------------------------------------------------
-- 5. RLS: leitura pelo escopo; gravação só pelas funções abaixo
-- ---------------------------------------------------------------------
alter table public.escalas enable row level security;
alter table public.decisoes enable row level security;
alter table public.decisao_eventos enable row level security;
alter table public.decisao_medicoes enable row level security;
alter table public.notificacoes enable row level security;
alter table public.folgas enable row level security;

create policy "escopo escalas" on public.escalas for select to authenticated
  using (setor_id = any ((select public.setores_visiveis())::int[]));
create policy "escopo decisoes" on public.decisoes for select to authenticated
  using (setor_id = any ((select public.setores_visiveis())::int[]));
create policy "escopo eventos" on public.decisao_eventos for select to authenticated
  using (exists (select 1 from public.decisoes d where d.id = decisao_id and d.setor_id = any ((select public.setores_visiveis())::int[])));
create policy "escopo medicoes" on public.decisao_medicoes for select to authenticated
  using (exists (select 1 from public.decisoes d where d.id = decisao_id and d.setor_id = any ((select public.setores_visiveis())::int[])));
create policy "minhas notificacoes" on public.notificacoes for select to authenticated
  using (usuario_id = (select auth.uid()));
create policy "escopo folgas" on public.folgas for select to authenticated
  using (setor_id = any ((select public.setores_visiveis())::int[]));

grant select on public.escalas, public.decisoes, public.decisao_eventos, public.decisao_medicoes, public.notificacoes, public.folgas to authenticated;

-- ---------------------------------------------------------------------
-- 6. Funções internas (não expostas)
-- ---------------------------------------------------------------------
create or replace function public._notificar(p_usuario uuid, p_titulo text, p_texto text, p_link text)
returns void language sql security definer set search_path = '' as $$
  insert into public.notificacoes (usuario_id, titulo, texto, link)
  select p_usuario, p_titulo, p_texto, p_link where p_usuario is not null;
$$;

create or replace function public._notificar_papel(p_papeis text[], p_titulo text, p_texto text, p_link text)
returns void language sql security definer set search_path = '' as $$
  insert into public.notificacoes (usuario_id, titulo, texto, link)
  select p.id, p_titulo, p_texto, p_link from public.perfis p where p.papel = any (p_papeis);
$$;

create or replace function public._evento(p_decisao uuid, p_tipo text, p_texto text)
returns void language sql security definer set search_path = '' as $$
  insert into public.decisao_eventos (decisao_id, autor, tipo, texto) values (p_decisao, auth.uid(), p_tipo, coalesce(p_texto, ''));
$$;

-- Banco (horas) na semana mais recente das pessoas indicadas (ou do setor todo)
create or replace function public._banco_atual(p_setor int, p_colabs int[])
returns numeric language sql stable security definer set search_path = '' as $$
  select coalesce(sum(b.horas), 0) from public.banco_horas b
  where b.semana_id = public.semana_atual()
    and (case when coalesce(array_length(p_colabs, 1), 0) > 0 then b.colaborador_id = any (p_colabs) else b.setor_id = p_setor end);
$$;

create or replace function public._eh_gestor_de(p_setor int)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.perfis p where p.id = auth.uid() and not p.deve_trocar_senha
    and ((p.papel = 'gestor' and p_setor = any (p.setor_ids)) or p.papel in ('mestre', 'rh')));
$$;

create or replace function public._eh_diretoria()
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(public.meu_papel() in ('mestre', 'diretor'), false);
$$;

-- ---------------------------------------------------------------------
-- 7. Decisões: criar, responder, justificar, avaliar e medir
-- ---------------------------------------------------------------------
create or replace function public.f_decisao_criar(p_setor int, p_tipo text, p_titulo text, p_descricao text,
  p_colabs int[], p_meta numeric, p_prazo date)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_gestor uuid; v_setor text;
begin
  if not public._eh_diretoria() then raise exception 'Apenas a diretoria cria decisões.'; end if;
  if not (p_setor = any (public.setores_visiveis())) then raise exception 'Setor fora do seu escopo.'; end if;
  if p_prazo < current_date then raise exception 'O prazo precisa ser uma data futura.'; end if;
  select p.id into v_gestor from public.perfis p where p.papel = 'gestor' and p_setor = any (p.setor_ids) order by p.created_at limit 1;
  select s.nome || ' · ' || u.nome into v_setor from public.setores s join public.unidades u on u.id = s.unidade_id where s.id = p_setor;

  insert into public.decisoes (setor_id, tipo, titulo, descricao, colaborador_ids, meta_reducao, prazo, gestor_id, criado_por, banco_inicial)
  values (p_setor, p_tipo, p_titulo, coalesce(p_descricao, ''), coalesce(p_colabs, '{}'), greatest(coalesce(p_meta, 0.10), 0), p_prazo,
          v_gestor, auth.uid(), public._banco_atual(p_setor, p_colabs))
  returning id into v_id;

  perform public._evento(v_id, 'criada', 'Decisão enviada ao gestor' || case when v_gestor is null then ' (setor sem gestor cadastrado)' else '' end);
  insert into public.notificacoes (usuario_id, titulo, texto, link)
  select p.id, 'Nova decisão da diretoria', p_titulo || ' · ' || v_setor || ' · prazo ' || to_char(p_prazo, 'DD/MM'), '/gestor/decisoes'
  from public.perfis p where p.papel = 'gestor' and p_setor = any (p.setor_ids);
  return v_id;
end;
$$;

-- Gestor: aceitar, propor outra data ou recusar (recusa exige motivo)
create or replace function public.f_decisao_responder(p_id uuid, p_acao text, p_texto text default null,
  p_data date default null, p_motivo text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare d public.decisoes;
begin
  select * into d from public.decisoes where id = p_id for update;
  if d.id is null then raise exception 'Decisão não encontrada.'; end if;
  if not public._eh_gestor_de(d.setor_id) then raise exception 'Você não é gestor deste setor.'; end if;
  if d.status <> 'aguardando' then raise exception 'Esta decisão já foi respondida.'; end if;

  if p_acao = 'aceitar' then
    update public.decisoes set status = 'execucao', resposta = p_texto, respondido_em = now() where id = p_id;
    perform public._evento(p_id, 'aceita', coalesce(p_texto, 'Gestor aceitou a decisão'));
    perform public._notificar(d.criado_por, 'Decisão aceita', d.titulo, '/decisoes/' || p_id);
  elsif p_acao = 'propor' then
    if p_data is null or p_data < current_date then raise exception 'Informe uma nova data futura.'; end if;
    update public.decisoes set status = 'proposta', resposta = p_texto, nova_data = p_data, respondido_em = now() where id = p_id;
    perform public._evento(p_id, 'proposta', 'Nova data proposta: ' || to_char(p_data, 'DD/MM') || coalesce(' · ' || p_texto, ''));
    perform public._notificar(d.criado_por, 'Gestor propôs outra data', d.titulo || ' · ' || to_char(p_data, 'DD/MM'), '/decisoes/' || p_id);
  elsif p_acao = 'recusar' then
    if coalesce(trim(p_motivo), '') = '' then raise exception 'Para recusar, informe o motivo.'; end if;
    update public.decisoes set status = 'recusada', motivo = p_motivo, resposta = p_texto, nova_data = p_data, respondido_em = now() where id = p_id;
    perform public._evento(p_id, 'recusada', p_motivo || coalesce(' · ' || p_texto, ''));
    perform public._notificar(d.criado_por, 'Gestor recusou a decisão', d.titulo || ' · ' || p_motivo, '/decisoes/' || p_id);
  else
    raise exception 'Ação inválida.';
  end if;
end;
$$;

-- Gestor: justificativa de decisão não eficaz
create or replace function public.f_decisao_justificar(p_id uuid, p_motivos text[], p_texto text, p_plano text[], p_novo_prazo date)
returns void language plpgsql security definer set search_path = '' as $$
declare d public.decisoes;
begin
  select * into d from public.decisoes where id = p_id for update;
  if d.id is null or not public._eh_gestor_de(d.setor_id) then raise exception 'Sem permissão.'; end if;
  if d.status <> 'justificar' then raise exception 'Esta decisão não está aguardando justificativa.'; end if;
  if coalesce(array_length(p_motivos, 1), 0) = 0 or coalesce(array_length(p_plano, 1), 0) = 0 or p_novo_prazo is null then
    raise exception 'Informe motivo, novo plano e novo prazo.';
  end if;
  update public.decisoes set status = 'avaliar',
    justificativa = jsonb_build_object('motivos', p_motivos, 'texto', coalesce(p_texto, ''), 'plano', p_plano, 'novo_prazo', p_novo_prazo, 'quando', now())
  where id = p_id;
  perform public._evento(p_id, 'justificada', array_to_string(p_motivos, ', ') || coalesce(' · ' || nullif(p_texto, ''), ''));
  perform public._notificar(d.criado_por, 'Justificativa recebida', d.titulo, '/decisoes/' || p_id);
end;
$$;

-- Diretoria: avaliar proposta, recusa ou justificativa; escalar; concluir
create or replace function public.f_decisao_avaliar(p_id uuid, p_acao text, p_texto text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare d public.decisoes; v_novo date;
begin
  if not public._eh_diretoria() then raise exception 'Apenas a diretoria avalia.'; end if;
  select * into d from public.decisoes where id = p_id for update;
  if d.id is null then raise exception 'Decisão não encontrada.'; end if;

  if p_acao = 'aceitar_proposta' and d.status = 'proposta' then
    update public.decisoes set status = 'execucao', prazo = d.nova_data where id = p_id;
    perform public._evento(p_id, 'proposta_aceita', 'Novo prazo: ' || to_char(d.nova_data, 'DD/MM'));
    perform public._notificar(d.gestor_id, 'Nova data aceita', d.titulo, '/gestor/decisoes');
  elsif p_acao = 'aceitar_recusa' and d.status = 'recusada' then
    if d.nova_data is not null then
      update public.decisoes set status = 'execucao', prazo = d.nova_data where id = p_id;
      perform public._evento(p_id, 'recusa_aceita', 'Recusa aceita; começa com prazo ' || to_char(d.nova_data, 'DD/MM'));
    else
      update public.decisoes set status = 'cancelada' where id = p_id;
      perform public._evento(p_id, 'recusa_aceita', 'Recusa aceita; decisão cancelada');
    end if;
    perform public._notificar(d.gestor_id, 'Recusa aceita pela diretoria', d.titulo, '/gestor/decisoes');
  elsif p_acao = 'manter' and d.status in ('proposta', 'recusada') then
    update public.decisoes set status = 'execucao' where id = p_id;
    perform public._evento(p_id, 'mantida', coalesce(p_texto, 'Diretoria manteve a decisão e o prazo'));
    perform public._notificar(d.gestor_id, 'Diretoria manteve a decisão', d.titulo || ' · prazo ' || to_char(d.prazo, 'DD/MM'), '/gestor/decisoes');
  elsif p_acao = 'aceitar_justificativa' and d.status = 'avaliar' then
    v_novo := (d.justificativa ->> 'novo_prazo')::date;
    update public.decisao_medicoes set externo_aceito = true
      where id = (select max(id) from public.decisao_medicoes where decisao_id = p_id)
        and d.justificativa -> 'motivos' ?| array['Demanda aumentou', 'Equipe desfalcada (férias/afastamentos)', 'Vagas não repostas', 'Horas extras autorizadas pela diretoria'];
    update public.decisoes set status = 'execucao', prazo = v_novo, banco_inicial = public._banco_atual(d.setor_id, d.colaborador_ids),
      tentativas = d.tentativas + 1 where id = p_id;
    perform public._evento(p_id, 'justificativa_aceita', 'Novo prazo: ' || to_char(v_novo, 'DD/MM'));
    perform public._notificar(d.gestor_id, 'Justificativa aceita', d.titulo || ' · novo prazo ' || to_char(v_novo, 'DD/MM'), '/gestor/decisoes');
  elsif p_acao = 'escalar' and d.status in ('justificar', 'avaliar', 'recusada') then
    update public.decisoes set status = 'escalada' where id = p_id;
    perform public._evento(p_id, 'escalada', coalesce(p_texto, 'Escalada ao diretor'));
    perform public._notificar_papel(array['mestre', 'diretor'], 'Decisão escalada', d.titulo, '/decisoes/' || p_id);
    perform public._notificar(d.gestor_id, 'Decisão escalada ao diretor', d.titulo, '/gestor/decisoes');
  elsif p_acao = 'concluir' then
    update public.decisoes set status = 'concluida' where id = p_id;
    perform public._evento(p_id, 'concluida', coalesce(p_texto, 'Concluída pela diretoria'));
  else
    raise exception 'Ação inválida para o status atual (%).', d.status;
  end if;
end;
$$;

-- Mede as decisões em execução cujo prazo já passou (ou uma decisão, forçando).
-- Usa a base semanal mais recente. Também escala justificativas vencidas.
create or replace function public.f_medir(p_id uuid default null, p_forcar boolean default false)
returns int language plpgsql security definer set search_path = '' as $$
declare d public.decisoes; v_fim numeric; v_var numeric; v_res text; v_ref date; n int := 0; v_ant text;
begin
  if not public._eh_diretoria() then raise exception 'Apenas a diretoria mede decisões.'; end if;
  select max(fim) into v_ref from public.semanas;
  for d in select * from public.decisoes
           where status = 'execucao' and ((p_id is null and prazo <= v_ref) or (id = p_id and p_forcar)) for update
  loop
    v_fim := public._banco_atual(d.setor_id, d.colaborador_ids);
    v_var := case when d.banco_inicial > 0 then (v_fim - d.banco_inicial) / d.banco_inicial else 0 end;
    v_res := case when v_var <= -d.meta_reducao then 'eficaz' when v_var < 0 then 'parcial' else 'nao_eficaz' end;
    select m.resultado into v_ant from public.decisao_medicoes m where m.gestor_id = d.gestor_id and not m.externo_aceito order by m.medido_em desc limit 1;
    insert into public.decisao_medicoes (decisao_id, gestor_id, banco_inicial, banco_final, variacao, meta, resultado)
    values (d.id, d.gestor_id, d.banco_inicial, v_fim, v_var, d.meta_reducao, v_res);
    if v_res = 'nao_eficaz' then
      update public.decisoes set status = 'justificar', prazo_justificativa = current_date + case extract(isodow from current_date)::int when 4 then 4 when 5 then 4 when 6 then 3 else 2 end where id = d.id;
      perform public._evento(d.id, 'medida', 'Não eficaz: ' || to_char(v_var * 100, 'SG990D0') || '% (meta −' || to_char(d.meta_reducao * 100, 'FM990') || '%)');
      perform public._notificar(d.gestor_id, 'Decisão não reduziu o banco: justifique', d.titulo, '/gestor/decisoes/' || d.id || '/justificar');
      if v_ant = 'nao_eficaz' then
        perform public._evento(d.id, 'alerta', '2ª decisão não eficaz seguida deste gestor');
        perform public._notificar_papel(array['mestre', 'diretor'], '2ª decisão não eficaz seguida', d.titulo, '/decisoes/' || d.id);
      end if;
    else
      update public.decisoes set status = 'concluida' where id = d.id;
      perform public._evento(d.id, 'medida', initcap(v_res) || ': ' || to_char(v_var * 100, 'SG990D0') || '%');
      perform public._notificar(d.gestor_id, 'Decisão medida: ' || v_res, d.titulo, '/gestor/decisoes');
    end if;
    n := n + 1;
  end loop;
  -- Justificativas vencidas sobem sozinhas para o diretor
  for d in select * from public.decisoes where status = 'justificar' and prazo_justificativa < current_date and (p_id is null or id = p_id) for update loop
    update public.decisoes set status = 'escalada' where id = d.id;
    perform public._evento(d.id, 'escalada', 'Justificativa não enviada no prazo');
    perform public._notificar_papel(array['mestre', 'diretor'], 'Justificativa vencida: escalada', d.titulo, '/decisoes/' || d.id);
  end loop;
  return n;
end;
$$;

-- ---------------------------------------------------------------------
-- 8. Folgas e escalas
-- ---------------------------------------------------------------------
-- p_dias: [{"dia":"2026-12-05","tipo":"dia|cedo|tarde","horas":3}]
create or replace function public.f_folgas_agendar(p_colabs int[], p_dias jsonb, p_decisao uuid default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare c record; x jsonb; v_dia date; v_tipo text; v_h numeric; n int := 0; tot numeric := 0;
begin
  for c in select col.id, col.setor_id, coalesce(e.escala, '5x2') as escala, coalesce(e.inicio_ciclo, date '2026-12-01') as ini
           from public.colaboradores col left join public.escalas e on e.colaborador_id = col.id where col.id = any (p_colabs) loop
    if not public._eh_gestor_de(c.setor_id) then raise exception 'Pessoa fora da sua equipe.'; end if;
    for x in select * from jsonb_array_elements(p_dias) loop
      v_dia := (x ->> 'dia')::date; v_tipo := x ->> 'tipo';
      if v_dia < current_date or not public.trabalha(c.escala, c.ini, v_dia) then continue; end if;
      v_h := case when v_tipo = 'dia' then public.jornada(c.escala) else least(greatest((x ->> 'horas')::numeric, 1), public.jornada(c.escala) - 1) end;
      update public.folgas set status = 'cancelada' where colaborador_id = c.id and dia = v_dia and status <> 'cancelada';
      insert into public.folgas (colaborador_id, setor_id, dia, tipo, horas, decisao_id, criado_por)
      values (c.id, c.setor_id, v_dia, v_tipo, round(v_h, 2), p_decisao, auth.uid());
      n := n + 1; tot := tot + v_h;
    end loop;
  end loop;
  if n > 0 then
    perform public._notificar_papel(array['rh'], 'Folgas para aprovar', n || ' dia(s) · ' || round(tot, 1) || ' h', '/rh/folgas');
  end if;
  return jsonb_build_object('dias', n, 'horas', round(tot, 2));
end;
$$;

create or replace function public.f_folga_cancelar(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare f public.folgas;
begin
  select * into f from public.folgas where id = p_id;
  if f.id is null or not public._eh_gestor_de(f.setor_id) then raise exception 'Sem permissão.'; end if;
  update public.folgas set status = 'cancelada' where id = p_id;
end;
$$;

-- RH aprova ou recusa
create or replace function public.f_folga_rh(p_id uuid, p_aprovar boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare f public.folgas;
begin
  if coalesce(public.meu_papel() not in ('rh', 'mestre'), true) then raise exception 'Apenas o RH aprova folgas.'; end if;
  select * into f from public.folgas where id = p_id for update;
  if f.status <> 'aguardando_rh' then raise exception 'Folga já avaliada.'; end if;
  update public.folgas set status = case when p_aprovar then 'aprovada' else 'recusada_rh' end, avaliado_por = auth.uid(), avaliado_em = now() where id = p_id;
  perform public._notificar(f.criado_por, case when p_aprovar then 'Folga aprovada pelo RH' else 'Folga recusada pelo RH' end,
    (select nome from public.colaboradores where id = f.colaborador_id) || ' · ' || to_char(f.dia, 'DD/MM'), '/gestor/folgas');
end;
$$;

-- Gestor confirma se a folga aconteceu (só depois do dia)
create or replace function public.f_folga_confirmar(p_id uuid, p_resp text, p_motivo text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare f public.folgas;
begin
  select * into f from public.folgas where id = p_id for update;
  if f.id is null or not public._eh_gestor_de(f.setor_id) then raise exception 'Sem permissão.'; end if;
  if f.dia > current_date then raise exception 'Só dá para confirmar depois do dia da folga.'; end if;
  if p_resp not in ('sim', 'nao', 'remarcar') then raise exception 'Resposta inválida.'; end if;
  update public.folgas set confirmacao = p_resp, motivo_nao = p_motivo where id = p_id;
end;
$$;

create or replace function public.f_escala_alterar(p_colab int, p_escala text, p_inicio date default null)
returns void language plpgsql security definer set search_path = '' as $$
declare v_setor int;
begin
  select setor_id into v_setor from public.colaboradores where id = p_colab;
  if v_setor is null or not public._eh_gestor_de(v_setor) then raise exception 'Sem permissão.'; end if;
  insert into public.escalas (colaborador_id, setor_id, escala, inicio_ciclo, origem, alterado_por, alterado_em)
  values (p_colab, v_setor, p_escala, coalesce(p_inicio, date '2026-12-01'), case when public.meu_papel() = 'rh' then 'rh' else 'gestor' end, auth.uid(), now())
  on conflict (colaborador_id) do update set escala = excluded.escala, inicio_ciclo = excluded.inicio_ciclo,
    origem = excluded.origem, alterado_por = excluded.alterado_por, alterado_em = now();
end;
$$;

create or replace function public.f_notificacoes_lidas()
returns void language sql security definer set search_path = '' as $$
  update public.notificacoes set lida = true where usuario_id = auth.uid() and not lida;
$$;

-- ---------------------------------------------------------------------
-- 9. Leituras prontas para as telas
-- ---------------------------------------------------------------------
-- Equipe: banco atual, variação da semana, escala e folgas programadas
create or replace function public.f_equipe(p_setor int default null)
returns table (colaborador_id int, nome text, funcao text, setor_id int, setor text, horas numeric, variacao numeric,
               escala text, inicio_ciclo date, jornada numeric, origem_escala text, folgas_horas numeric)
language sql stable security definer set search_path = '' as $$
  select c.id, c.nome, c.funcao, s.id, s.nome || ' · ' || u.nome, b.horas, b.horas - coalesce(b0.horas, 0),
         coalesce(e.escala, '5x2'), coalesce(e.inicio_ciclo, date '2026-12-01'), public.jornada(coalesce(e.escala, '5x2')), coalesce(e.origem, 'rh'),
         coalesce((select sum(f.horas) from public.folgas f where f.colaborador_id = c.id and f.status in ('aguardando_rh', 'aprovada') and f.dia >= current_date), 0)
  from public.colaboradores c
  join public.setores s on s.id = c.setor_id join public.unidades u on u.id = s.unidade_id
  join public.banco_horas b on b.colaborador_id = c.id and b.semana_id = public.semana_atual()
  left join public.banco_horas b0 on b0.colaborador_id = c.id and b0.semana_id = public.semana_atual() - 1
  left join public.escalas e on e.colaborador_id = c.id
  where c.setor_id = any (public.setores_visiveis()) and (p_setor is null or c.setor_id = p_setor)
  order by b.horas desc;
$$;

-- Conferência das folgas confirmadas com a base semanal do banco
create or replace function public.f_conferencia(p_setor int default null)
returns table (folga_id uuid, colaborador_id int, nome text, dia date, horas numeric, confirmacao text, esperado numeric, variacao_real numeric, resultado text)
language sql stable security definer set search_path = '' as $$
  with f as (
    select f.*, c.nome, w.id as semana_id from public.folgas f
    join public.colaboradores c on c.id = f.colaborador_id
    join public.semanas w on f.dia between w.inicio and w.fim
    where f.setor_id = any (public.setores_visiveis()) and (p_setor is null or f.setor_id = p_setor)
      and f.status = 'aprovada' and f.dia <= current_date
  ), esperado as (
    select colaborador_id, semana_id, -sum(horas) filter (where confirmacao = 'sim') as esp from f group by 1, 2
  )
  select f.id, f.colaborador_id, f.nome, f.dia, f.horas, f.confirmacao, e.esp, b1.horas - b0.horas,
    case when f.confirmacao = 'pendente' then 'sem_confirmacao'
         when f.confirmacao in ('nao', 'remarcar') then 'nao_tirada'
         when b1.horas is null then 'aguardando_base'
         when (b1.horas - b0.horas) <= e.esp * 0.7 then 'realizada'
         else 'divergencia' end
  from f join esperado e on e.colaborador_id = f.colaborador_id and e.semana_id = f.semana_id
  left join public.banco_horas b1 on b1.colaborador_id = f.colaborador_id and b1.semana_id = f.semana_id
  left join public.banco_horas b0 on b0.colaborador_id = f.colaborador_id and b0.semana_id = f.semana_id - 1
  order by f.dia desc;
$$;

-- Eficácia por gestor (últimos 6 meses). Ajustada = sem causas externas aceitas.
create or replace function public.f_eficacia_gestores()
returns table (gestor_id uuid, nome text, setores text, medidas bigint, eficaz bigint, parcial bigint, externo bigint, nao_eficaz bigint,
               ajustada numeric, resposta_dias numeric, folgas_confirmadas numeric, vencidas bigint)
language sql stable security definer set search_path = '' as $$
  select p.id, p.nome,
    (select string_agg(s.nome || ' · ' || u.nome, ', ') from public.setores s join public.unidades u on u.id = s.unidade_id where s.id = any (p.setor_ids)),
    count(m.id), count(m.id) filter (where m.resultado = 'eficaz'), count(m.id) filter (where m.resultado = 'parcial'),
    count(m.id) filter (where m.resultado = 'nao_eficaz' and m.externo_aceito), count(m.id) filter (where m.resultado = 'nao_eficaz' and not m.externo_aceito),
    round(count(m.id) filter (where m.resultado = 'eficaz')::numeric / nullif(count(m.id) - count(m.id) filter (where m.resultado = 'nao_eficaz' and m.externo_aceito), 0), 4),
    (select round(avg(extract(epoch from d.respondido_em - d.criado_em) / 86400)::numeric, 1) from public.decisoes d where d.gestor_id = p.id and d.respondido_em is not null),
    (select round(count(*) filter (where f.confirmacao <> 'pendente')::numeric / nullif(count(*), 0), 4)
       from public.folgas f where f.criado_por = p.id and f.status = 'aprovada' and f.dia <= current_date),
    (select count(*) from public.decisoes d where d.gestor_id = p.id and d.status = 'escalada')
  from public.perfis p
  left join public.decisao_medicoes m on m.gestor_id = p.id and m.medido_em > now() - interval '6 months'
  where p.papel = 'gestor' and not p.deve_trocar_senha and public._eh_diretoria()
  group by p.id, p.nome, p.setor_ids
  order by 9 desc nulls last;
$$;

-- Nomes de quem aparece nas decisões (perfis só são legíveis pelo próprio usuário)
create or replace function public.f_nomes(p_ids uuid[])
returns table (id uuid, nome text, papel text)
language sql stable security definer set search_path = '' as $$
  select p.id, p.nome, p.papel from public.perfis p where p.id = any (p_ids) and public.meu_papel() is not null;
$$;

-- ---------------------------------------------------------------------
-- 10. Permissões das funções
-- ---------------------------------------------------------------------
revoke execute on all functions in schema public from public, anon;
grant execute on function
  public.is_admin(), public.setores_visiveis(), public.meu_papel(), public.semana_atual(), public.jornada(text), public.trabalha(text, date, date),
  public.f_decisao_criar(int, text, text, text, int[], numeric, date), public.f_decisao_responder(uuid, text, text, date, text),
  public.f_decisao_justificar(uuid, text[], text, text[], date), public.f_decisao_avaliar(uuid, text, text), public.f_medir(uuid, boolean),
  public.f_folgas_agendar(int[], jsonb, uuid), public.f_folga_cancelar(uuid), public.f_folga_rh(uuid, boolean),
  public.f_folga_confirmar(uuid, text, text), public.f_escala_alterar(int, text, date), public.f_notificacoes_lidas(),
  public.f_equipe(int), public.f_conferencia(int), public.f_eficacia_gestores(), public.f_nomes(uuid[])
to authenticated;
-- KPIs do 02_funcoes.sql continuam liberados
grant execute on function public.f_setores(smallint, smallint, int), public.f_evolucao(smallint, smallint, int),
  public.f_resumo(smallint, smallint, smallint, int), public.f_ranking(smallint, text, smallint, smallint, int),
  public.f_top_mov(smallint, text, smallint, smallint, int), public.f_variacoes(smallint, int, smallint, smallint, int),
  public.f_matriz(smallint, smallint, smallint, int), public.f_ibh_mensal(smallint, smallint, int),
  public.f_ibh_ranking(date, text, smallint, smallint, int)
to authenticated;
-- =====================================================================
-- 05_usuarios_teste.sql — Usuários FICTÍCIOS para testar cada perfil.
-- Rode depois do 04_fluxo.sql. Pode rodar de novo: quem já existe é mantido.
-- Domínio @cargavia.example não recebe e-mail (é reservado para exemplos).
--
--   Senha de todos: Cargavia@2026   ·   novo@: Provisoria@2026 (troca obrigatória)
-- =====================================================================

-- Objetos de apoio ficam no esquema "seed" (o SQL Editor pode rodar cada
-- comando numa sessão diferente, então não usamos tabelas temporárias).
create schema if not exists seed;

create or replace function seed.usuario(p_email text, p_nome text, p_senha text)
returns uuid language plpgsql as $$
declare v_id uuid;
begin
  select id into v_id from auth.users where email = p_email;
  if v_id is not null then return v_id; end if;
  v_id := gen_random_uuid();
  insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
    confirmation_token, email_change, email_change_token_new, recovery_token)
  values ('00000000-0000-0000-0000-000000000000', v_id, 'authenticated', 'authenticated', p_email,
    extensions.crypt(p_senha, extensions.gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', jsonb_build_object('nome', p_nome), now(), now(), '', '', '', '');
  insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
  values (gen_random_uuid(), v_id, v_id::text, jsonb_build_object('sub', v_id::text, 'email', p_email, 'email_verified', true),
    'email', now(), now(), now());
  return v_id;
end;
$$;

-- Setor pelo nome + unidade
create or replace function seed.setor(p_nome text, p_unidade text) returns int language sql as $$
  select s.id from public.setores s join public.unidades u on u.id = s.unidade_id where s.nome = p_nome and u.nome = p_unidade;
$$;

do $$
declare s text := 'Cargavia@2026';
begin
  perform seed.usuario('diretoria@cargavia.example', 'Diretoria Cargavia', s);
  perform seed.usuario('demo@cargavia.example', 'Conta Demo (portfólio)', s);
  perform seed.usuario('diretor.operacoes@cargavia.example', 'Paulo Andrade', s);
  perform seed.usuario('gestora.expedicao@cargavia.example', 'Marina Costa', s);
  perform seed.usuario('gestora.picking@cargavia.example', 'Renata Quintela', s);
  perform seed.usuario('gestor.frota@cargavia.example', 'Rogério Pires', s);
  perform seed.usuario('gestor.manutencao@cargavia.example', 'Otávio Brum', s);
  perform seed.usuario('gestor.recebimento@cargavia.example', 'Hugo Arantes', s);
  perform seed.usuario('gestora.recife@cargavia.example', 'Joana Vilela', s);
  perform seed.usuario('rh@cargavia.example', 'Ana Ribeiro', s);
  perform seed.usuario('novo@cargavia.example', 'Novo Usuário', 'Provisoria@2026');
end $$;

-- Garante a linha de perfil (se o usuário já existia antes de um reset, o gatilho não roda de novo)
insert into public.perfis (id, email, nome)
select u.id, u.email, coalesce(u.raw_user_meta_data ->> 'nome', split_part(u.email, '@', 1))
from auth.users u where u.email like '%@cargavia.example'
on conflict (id) do nothing;

-- Perfis: papel e escopo
update public.perfis set papel = 'mestre', is_admin = true,  deve_trocar_senha = false where email = 'diretoria@cargavia.example';
update public.perfis set papel = 'mestre', is_admin = false, deve_trocar_senha = false where email = 'demo@cargavia.example';
update public.perfis set papel = 'diretor', diretoria_ids = '{1}', deve_trocar_senha = false where email = 'diretor.operacoes@cargavia.example';
update public.perfis set papel = 'rh', deve_trocar_senha = false where email = 'rh@cargavia.example';
update public.perfis set papel = 'gestor', deve_trocar_senha = false, setor_ids = array[seed.setor('Expedição', 'CD Guarulhos')] where email = 'gestora.expedicao@cargavia.example';
update public.perfis set papel = 'gestor', deve_trocar_senha = false, setor_ids = array[seed.setor('Separação (Picking)', 'CD Guarulhos')] where email = 'gestora.picking@cargavia.example';
update public.perfis set papel = 'gestor', deve_trocar_senha = false, setor_ids = array[seed.setor('Frota Própria', 'CD Guarulhos')] where email = 'gestor.frota@cargavia.example';
update public.perfis set papel = 'gestor', deve_trocar_senha = false, setor_ids = array[seed.setor('Manutenção', 'CD Contagem')] where email = 'gestor.manutencao@cargavia.example';
update public.perfis set papel = 'gestor', deve_trocar_senha = false, setor_ids = array[seed.setor('Recebimento', 'CD Contagem')] where email = 'gestor.recebimento@cargavia.example';
update public.perfis set papel = 'gestor', deve_trocar_senha = false, setor_ids = array[seed.setor('Separação (Picking)', 'CD Recife')] where email = 'gestora.recife@cargavia.example';
update public.perfis set papel = 'gestor', deve_trocar_senha = true,  setor_ids = array[seed.setor('Expedição', 'CD Guarulhos')] where email = 'novo@cargavia.example';

select email, nome, papel, is_admin, deve_trocar_senha, setor_ids from public.perfis where email like '%@cargavia.example' order by papel, email;

drop schema if exists seed cascade;
-- =====================================================================
-- 06_dados_fluxo.sql — Escalas, decisões, folgas e notificações FICTÍCIAS
-- para o fluxo ficar testável. Rode depois do 05_usuarios_teste.sql.
-- Também serve de RESET: apaga o fluxo e recria tudo do zero.
-- Datas são relativas a hoje, então a demonstração não "envelhece".
-- =====================================================================

-- Objetos de apoio ficam no esquema "seed" (o SQL Editor pode rodar cada
-- comando numa sessão diferente, então não usamos tabelas temporárias).
create schema if not exists seed;

delete from public.notificacoes;
delete from public.folgas;
delete from public.decisoes;   -- apaga eventos e medições em cascata
delete from public.escalas;

-- ---------------------------------------------------------------------
-- 1. Escalas pelo tipo de função (cadastro do RH)
-- ---------------------------------------------------------------------
insert into public.escalas (colaborador_id, setor_id, escala, inicio_ciclo, origem)
select c.id, c.setor_id,
  case
    when c.funcao like 'Motorista%' then '12x36'
    when c.funcao = 'Vigilante' then case when c.id % 2 = 0 then '24x48' else '12x36' end
    when c.funcao = 'Porteiro' then '12x36'
    when c.funcao in ('Mecânico', 'Eletricista de Manutenção') then '12x72'
    when c.funcao in ('Operador de Empilhadeira', 'Ajudante de Entrega') then '6x1'
    when u.corporativo then '5x2'
    when c.id % 3 = 0 then '6x1'
    else '5x2'
  end,
  date '2026-12-01' + (c.id % 4), 'rh'
from public.colaboradores c join public.setores s on s.id = c.setor_id join public.unidades u on u.id = s.unidade_id;

-- ---------------------------------------------------------------------
-- 2. Ajudantes
-- ---------------------------------------------------------------------
create or replace function seed.uid(p_email text) returns uuid language sql as $$
  select id from auth.users where email = p_email;
$$;
create or replace function seed.setor_do(p_email text) returns int language sql as $$
  select setor_ids[1] from public.perfis where email = p_email;
$$;
-- N maiores bancos do setor na semana mais recente
create or replace function seed.top(p_setor int, p_n int, p_pular int default 0) returns int[] language sql as $$
  select array_agg(colaborador_id) from (
    select colaborador_id from public.banco_horas where setor_id = p_setor and semana_id = public.semana_atual()
    order by horas desc offset p_pular limit p_n) t;
$$;
create or replace function seed.banco(p_colabs int[]) returns numeric language sql as $$
  select coalesce(sum(horas), 0) from public.banco_horas where semana_id = public.semana_atual() and colaborador_id = any (p_colabs);
$$;

-- Cria uma decisão com histórico. p_var = variação medida (null = ainda não medida)
create or replace function seed.dec(p_gestor text, p_tipo text, p_titulo text, p_desc text, p_status text,
  p_prazo date, p_meta numeric, p_colabs int[], p_var numeric, p_externo boolean, p_dias_atras int,
  p_resposta text default null, p_motivo text default null, p_nova date default null, p_just jsonb default null)
returns uuid language plpgsql as $$
declare v_id uuid; v_dir uuid := seed.uid('diretoria@cargavia.example'); v_g uuid := seed.uid(p_gestor);
  v_ini numeric; v_cri timestamptz := now() - make_interval(days => p_dias_atras);
begin
  v_ini := round(case when p_var is null then seed.banco(p_colabs) else seed.banco(p_colabs) / (1 + p_var) end, 2);
  insert into public.decisoes (setor_id, tipo, titulo, descricao, colaborador_ids, meta_reducao, prazo, status, gestor_id, criado_por,
    criado_em, respondido_em, banco_inicial, resposta, motivo, nova_data, justificativa, prazo_justificativa)
  values (seed.setor_do(p_gestor), p_tipo, p_titulo, p_desc, p_colabs, p_meta, p_prazo, p_status, v_g, v_dir,
    v_cri, case when p_status <> 'aguardando' then v_cri + interval '1 day 3 hours' end, v_ini, p_resposta, p_motivo, p_nova, p_just,
    case when p_status = 'justificar' then current_date + 2 end)
  returning id into v_id;
  insert into public.decisao_eventos (decisao_id, quando, autor, tipo, texto) values (v_id, v_cri, v_dir, 'criada', 'Decisão enviada ao gestor');
  if p_status <> 'aguardando' then
    insert into public.decisao_eventos (decisao_id, quando, autor, tipo, texto) values (v_id, v_cri + interval '1 day 3 hours', v_g,
      case when p_status = 'proposta' then 'proposta' when p_status = 'recusada' then 'recusada' else 'aceita' end,
      coalesce(p_motivo || coalesce(' · ' || p_resposta, ''), p_resposta, 'Gestor aceitou a decisão'));
  end if;
  if p_var is not null then
    insert into public.decisao_medicoes (decisao_id, gestor_id, medido_em, banco_inicial, banco_final, variacao, meta, resultado, externo_aceito)
    values (v_id, v_g, p_prazo + time '08:00', v_ini, round(v_ini * (1 + p_var), 2), p_var, p_meta,
      case when p_var <= -p_meta then 'eficaz' when p_var < 0 then 'parcial' else 'nao_eficaz' end, coalesce(p_externo, false));
    insert into public.decisao_eventos (decisao_id, quando, autor, tipo, texto) values (v_id, p_prazo + time '08:00', null, 'medida',
      (case when p_var <= -p_meta then 'Eficaz' when p_var < 0 then 'Parcial' else 'Não eficaz' end) || ': ' || to_char(p_var * 100, 'SG990D0') || '%');
  end if;
  if p_just is not null then
    insert into public.decisao_eventos (decisao_id, quando, autor, tipo, texto) values (v_id, p_prazo + time '18:00', v_g, 'justificada', p_just ->> 'texto');
  end if;
  return v_id;
end;
$$;

-- ---------------------------------------------------------------------
-- 3. Decisões
-- ---------------------------------------------------------------------
do $$
declare
  exp int := seed.setor_do('gestora.expedicao@cargavia.example');
  pick int := seed.setor_do('gestora.picking@cargavia.example');
  frota int := seed.setor_do('gestor.frota@cargavia.example');
  man int := seed.setor_do('gestor.manutencao@cargavia.example');
  rec int := seed.setor_do('gestor.recebimento@cargavia.example');
  rcf int := seed.setor_do('gestora.recife@cargavia.example');
  hoje date := current_date;
begin
  -- Marina (Expedição · Guarulhos): um exemplo de cada etapa
  perform seed.dec('gestora.expedicao@cargavia.example', 'folgas', 'Programar folgas para os 2 maiores bancos',
    'Começar por quem passa de 150 h. Prioridade sobre novas horas extras.', 'aguardando', hoje + 15, 0.10, seed.top(exp, 2), null, false, 0);
  perform seed.dec('gestora.expedicao@cargavia.example', 'suspender_he', 'Suspender horas extras aos sábados',
    'Até o banco da equipe voltar abaixo de 1.700 h. Exceções só com aprovação do diretor.', 'aguardando', hoje + 7, 0.05, '{}', null, false, 0);
  perform seed.dec('gestora.expedicao@cargavia.example', 'folgas', 'Folgas para 3 conferentes',
    'Meta: −15% no banco das 3 pessoas até o prazo.', 'justificar', hoje - 1, 0.15, seed.top(exp, 3, 3), 0.10, false, 15, 'Vamos programar 1 folga por semana para cada um.');
  perform seed.dec('gestora.expedicao@cargavia.example', 'folgas', 'Revezamento no inventário',
    'Dividir o inventário em dois turnos para não gerar horas extras.', 'execucao', hoje + 10, 0.08, seed.top(exp, 4, 6), null, false, 5, 'Escala de revezamento publicada.');
  perform seed.dec('gestora.expedicao@cargavia.example', 'suspender_he', 'Reduzir horas extras da Expedição em 20%', '', 'concluida', hoje - 40, 0.20, seed.top(exp, 10), -0.18, false, 70);
  perform seed.dec('gestora.expedicao@cargavia.example', 'folgas', 'Folgas antes do inventário', '', 'concluida', hoje - 55, 0.10, seed.top(exp, 3, 10), 0.04, true, 75, null, null, null,
    '{"motivos":["Equipe desfalcada (férias/afastamentos)"],"texto":"Duas pessoas de férias no período.","plano":["Reagendar as folgas não tiradas"],"novo_prazo":null}');
  perform seed.dec('gestora.expedicao@cargavia.example', 'folgas', 'Folgas para líderes de turno', '', 'concluida', hoje - 90, 0.10, seed.top(exp, 2, 14), -0.14, false, 110);
  perform seed.dec('gestora.expedicao@cargavia.example', 'folgas', 'Revezamento de sábados', '', 'concluida', hoje - 70, 0.10, seed.top(exp, 3, 16), -0.12, false, 95);

  -- Renata (Picking · Guarulhos): propôs outra data
  perform seed.dec('gestora.picking@cargavia.example', 'folgas', 'Programar folgas para 5 separadores', 'Começar pelos acima de 120 h.',
    'proposta', hoje + 5, 0.12, seed.top(pick, 5), null, false, 2, 'Antes do pico de fim de mês não dá; começamos depois.', null, hoje + 15);
  perform seed.dec('gestora.picking@cargavia.example', 'folgas', 'Folgas de novembro', '', 'concluida', hoje - 20, 0.10, seed.top(pick, 5, 5), -0.11, false, 45);
  perform seed.dec('gestora.picking@cargavia.example', 'suspender_he', 'Suspender horas extras no domingo', '', 'concluida', hoje - 50, 0.08, seed.top(pick, 8), 0.03, false, 75);
  perform seed.dec('gestora.picking@cargavia.example', 'folgas', 'Folgas para líderes', '', 'concluida', hoje - 80, 0.10, seed.top(pick, 3, 12), -0.06, false, 100);

  -- Joana (Picking · Recife): recusou com justificativa (pico de demanda)
  perform seed.dec('gestora.recife@cargavia.example', 'folgas', 'Programar folgas para 4 separadores', 'Meta −10% até o prazo.',
    'recusada', hoje + 7, 0.10, seed.top(rcf, 4), null, false, 1, 'Semana de Black Friday: a operação não comporta folgas agora. Proponho começar depois.',
    'Pico de demanda (ex.: Black Friday)', hoje + 21);
  perform seed.dec('gestora.recife@cargavia.example', 'suspender_he', 'Suspender horas extras', '', 'concluida', hoje - 35, 0.10, seed.top(rcf, 6), 0.06, false, 60);
  perform seed.dec('gestora.recife@cargavia.example', 'folgas', 'Folgas de outubro', '', 'concluida', hoje - 60, 0.10, seed.top(rcf, 4, 6), -0.04, false, 85);

  -- Rogério (Frota · Guarulhos): em execução e bom histórico
  perform seed.dec('gestor.frota@cargavia.example', 'folgas', 'Programar folgas para 3 motoristas', '2 folgas por semana para cada motorista.',
    'execucao', hoje + 14, 0.10, seed.top(frota, 3), null, false, 1, 'Vamos escalar 2 folgas por semana até o prazo.');
  perform seed.dec('gestor.frota@cargavia.example', 'folgas', 'Folgas de outubro', '', 'concluida', hoje - 30, 0.10, seed.top(frota, 4, 3), -0.13, false, 55);
  perform seed.dec('gestor.frota@cargavia.example', 'suspender_he', 'Horas extras só com aprovação', '', 'concluida', hoje - 60, 0.08, seed.top(frota, 6), -0.09, false, 85);
  perform seed.dec('gestor.frota@cargavia.example', 'folgas', 'Folgas na semana de feriado', '', 'concluida', hoje - 90, 0.10, seed.top(frota, 3, 8), 0.05, true, 110);

  -- Otávio (Manutenção · Contagem): justificativa vencida → escalada
  perform seed.dec('gestor.manutencao@cargavia.example', 'folgas', 'Programar folgas (2 pessoas)', 'Compensar às sextas.',
    'escalada', hoje - 5, 0.10, seed.top(man, 2), 0.05, false, 20, 'Ok.');
  perform seed.dec('gestor.manutencao@cargavia.example', 'folgas', 'Compensar às sextas', '', 'concluida', hoje - 35, 0.10, seed.top(man, 3), 0.02, false, 60);
  perform seed.dec('gestor.manutencao@cargavia.example', 'suspender_he', 'Suspender horas extras', '', 'concluida', hoje - 65, 0.10, seed.top(man, 4), -0.03, false, 90);
  perform seed.dec('gestor.manutencao@cargavia.example', 'folgas', 'Pedir justificativa do banco', '', 'concluida', hoje - 100, 0.05, seed.top(man, 2, 2), -0.07, false, 120);

  -- Hugo (Recebimento · Contagem): referência
  perform seed.dec('gestor.recebimento@cargavia.example', 'folgas', '3 folgas por pessoa', '', 'concluida', hoje - 15, 0.15, seed.top(rec, 3), -0.22, false, 40);
  perform seed.dec('gestor.recebimento@cargavia.example', 'folgas', 'Folgas de outubro', '', 'concluida', hoje - 45, 0.10, seed.top(rec, 4, 3), -0.16, false, 70);
  perform seed.dec('gestor.recebimento@cargavia.example', 'suspender_he', 'Horas extras com aprovação', '', 'concluida', hoje - 75, 0.10, seed.top(rec, 6), -0.12, false, 100);
end $$;

-- Justificativa vencida (Otávio) e decisão pendente de avaliação (exemplo pronto)
insert into public.decisao_eventos (decisao_id, tipo, texto)
select id, 'escalada', 'Justificativa não enviada no prazo · 2ª decisão não eficaz seguida' from public.decisoes where status = 'escalada';

-- ---------------------------------------------------------------------
-- 4. Folgas (passadas para confirmar; futuras para o RH aprovar)
-- ---------------------------------------------------------------------
do $$
declare exp int := seed.setor_do('gestora.expedicao@cargavia.example'); pick int := seed.setor_do('gestora.picking@cargavia.example');
  g uuid := seed.uid('gestora.expedicao@cargavia.example'); g2 uuid := seed.uid('gestora.picking@cargavia.example');
  rh uuid := seed.uid('rh@cargavia.example'); t int[];
begin
  t := seed.top(exp, 8);
  -- passadas e aprovadas
  insert into public.folgas (colaborador_id, setor_id, dia, tipo, horas, status, confirmacao, criado_por, avaliado_por, avaliado_em) values
    (t[4], exp, current_date - 7, 'dia', 8.8, 'aprovada', 'sim', g, rh, now() - interval '10 days'),
    (t[5], exp, current_date - 7, 'dia', 8.8, 'aprovada', 'sim', g, rh, now() - interval '10 days'),
    (t[6], exp, current_date - 4, 'cedo', 3, 'aprovada', 'pendente', g, rh, now() - interval '6 days'),
    (t[6], exp, current_date - 2, 'dia', 7.33, 'aprovada', 'remarcar', g, rh, now() - interval '6 days'),
    (t[7], exp, current_date - 1, 'tarde', 2, 'aprovada', 'pendente', g, rh, now() - interval '5 days'),
    (t[8], exp, current_date - 1, 'dia', 8.8, 'aprovada', 'pendente', g, rh, now() - interval '5 days');
  -- futuras
  insert into public.folgas (colaborador_id, setor_id, dia, tipo, horas, status, criado_por, avaliado_por, avaliado_em) values
    (t[3], exp, current_date + 6, 'dia', 8.8, 'aprovada', g, rh, now() - interval '1 day'),
    (t[3], exp, current_date + 9, 'dia', 8.8, 'aprovada', g, rh, now() - interval '1 day');
  insert into public.folgas (colaborador_id, setor_id, dia, tipo, horas, status, criado_por) values
    (t[5], exp, current_date + 6, 'cedo', 3, 'aguardando_rh', g),
    (t[5], exp, current_date + 13, 'cedo', 3, 'aguardando_rh', g);
  t := seed.top(pick, 3);
  insert into public.folgas (colaborador_id, setor_id, dia, tipo, horas, status, criado_por) values
    (t[1], pick, current_date + 4, 'dia', 8.8, 'aguardando_rh', g2),
    (t[2], pick, current_date + 5, 'dia', 7.33, 'aguardando_rh', g2),
    (t[3], pick, current_date + 8, 'tarde', 2, 'aguardando_rh', g2);
end $$;

-- ---------------------------------------------------------------------
-- 5. Notificações iniciais
-- ---------------------------------------------------------------------
insert into public.notificacoes (usuario_id, titulo, texto, link, criada_em)
select d.gestor_id, 'Nova decisão da diretoria', d.titulo || ' · prazo ' || to_char(d.prazo, 'DD/MM'), '/gestor/decisoes', d.criado_em
from public.decisoes d where d.status = 'aguardando';
insert into public.notificacoes (usuario_id, titulo, texto, link)
select d.gestor_id, 'Decisão não reduziu o banco: justifique', d.titulo, '/gestor/decisoes/' || d.id || '/justificar'
from public.decisoes d where d.status = 'justificar';
insert into public.notificacoes (usuario_id, titulo, texto, link)
select d.criado_por, case d.status when 'proposta' then 'Gestor propôs outra data' else 'Gestor recusou a decisão' end, d.titulo, '/decisoes/' || d.id
from public.decisoes d where d.status in ('proposta', 'recusada');
insert into public.notificacoes (usuario_id, titulo, texto, link)
select seed.uid('rh@cargavia.example'), 'Folgas para aprovar', count(*) || ' dia(s) aguardando', '/rh/folgas'
from public.folgas where status = 'aguardando_rh';

select status, count(*) from public.decisoes group by 1 order by 1;

drop schema if exists seed cascade;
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
-- =====================================================================
-- 09_vagas_rh.sql — Cadastro de vagas abertas (função · setor · unidade)
-- e prioridades da diretoria para o RH.
--   public.vagas         → uma linha por lote de vagas de uma função num setor
--   public.vagas_quadro  → visão legível: função, setor, unidade, quantidade...
-- As vagas em aberto se atualizam sozinhas pelo quadro (gatilho). A diretoria prioriza
-- na tela Contratar × compensar; o RH acompanha em /rh/vagas.
-- Rode depois do 08 (quadro por função). Pode rodar de novo (recria o cadastro de exemplo).
-- =====================================================================

drop view if exists public.vagas_quadro;
drop table if exists public.vagas_prioridade cascade;   -- versão anterior
drop table if exists public.vagas cascade;

create table public.vagas (
  id uuid primary key default gen_random_uuid(),
  setor_id int not null references public.setores(id),
  funcao text not null,
  quantidade int not null check (quantidade > 0),
  motivo text not null default 'Reposição' check (motivo in ('Reposição', 'Aumento de quadro')),
  aberta_em date not null default current_date,
  status text not null default 'aberta' check (status in ('aberta', 'em_andamento', 'preenchida', 'cancelada')),
  -- Prioridade da diretoria (vem da tela Contratar × compensar)
  prioridade boolean not null default false,
  prazo date,
  mensagem text,
  priorizada_por uuid references auth.users(id),
  priorizada_em timestamptz,
  -- Acompanhamento do RH
  observacao_rh text,
  atualizado_por uuid references auth.users(id),
  atualizado_em timestamptz,
  criado_em timestamptz not null default now()
);
create index vagas_setor_idx on public.vagas (setor_id, status);
create index vagas_prioridade_idx on public.vagas (prioridade, status, prazo);

alter table public.vagas enable row level security;
create policy "escopo vagas" on public.vagas for select to authenticated
  using (setor_id = any ((select public.setores_visiveis())::int[]));
grant select on public.vagas to authenticated;
grant all on public.vagas to service_role;

-- Visão para ler no Supabase e nos relatórios: função · setor · unidade
create view public.vagas_quadro with (security_invoker = true) as
  select v.funcao, s.nome as setor, u.nome as unidade, v.quantidade, v.motivo, v.aberta_em,
         (current_date - v.aberta_em) as dias_aberta, v.status, v.prioridade, v.prazo, v.mensagem, v.observacao_rh,
         v.id, v.setor_id
  from public.vagas v
  join public.setores s on s.id = v.setor_id
  join public.unidades u on u.id = s.unidade_id
  order by u.nome, s.nome, v.funcao;
grant select on public.vagas_quadro to authenticated, service_role;

-- ---------------------------------------------------------------------
-- Marca N vagas de uma função como prioridade. Usa as vagas abertas do
-- cadastro (dividindo um lote se precisar); se pedir mais do que existe,
-- abre o restante como "Aumento de quadro" e aumenta o limite do quadro.
-- ---------------------------------------------------------------------
create or replace function public._vagas_marcar(p_setor int, p_funcao text, p_qtd int, p_prazo date, p_msg text, p_autor uuid, p_mexe_quadro boolean default true)
returns void language plpgsql security definer set search_path = '' as $$
declare r public.vagas; falta int := p_qtd;
begin
  for r in select * from public.vagas where setor_id = p_setor and funcao = p_funcao and status = 'aberta' and not prioridade order by aberta_em loop
    exit when falta <= 0;
    if r.quantidade > falta then
      update public.vagas set quantidade = quantidade - falta where id = r.id;
      insert into public.vagas (setor_id, funcao, quantidade, motivo, aberta_em, prioridade, prazo, mensagem, priorizada_por, priorizada_em)
      values (p_setor, p_funcao, falta, r.motivo, r.aberta_em, true, p_prazo, p_msg, p_autor, now());
      falta := 0;
    else
      update public.vagas set prioridade = true, prazo = p_prazo, mensagem = p_msg, priorizada_por = p_autor, priorizada_em = now() where id = r.id;
      falta := falta - r.quantidade;
    end if;
  end loop;
  if falta > 0 then
    insert into public.vagas (setor_id, funcao, quantidade, motivo, prioridade, prazo, mensagem, priorizada_por, priorizada_em)
    values (p_setor, p_funcao, falta, 'Aumento de quadro', true, p_prazo, p_msg, p_autor, now());
    if p_mexe_quadro then
      insert into public.quadro (semana_id, funcao, setor_id, limite, ocupado) values (public.semana_atual(), p_funcao, p_setor, falta, 0)
      on conflict (semana_id, setor_id, funcao) do update set limite = public.quadro.limite + excluded.limite;
    end if;
  end if;
end;
$$;

-- Diretoria: prioriza vagas de um setor e avisa o RH
-- p_itens: [{"funcao":"Conferente","quantidade":2}, ...]
create or replace function public.f_vagas_priorizar(p_setor int, p_itens jsonb, p_prazo date, p_mensagem text)
returns int language plpgsql security definer set search_path = '' as $$
declare x jsonb; n int := 0; v_total int := 0; v_setor text;
begin
  if not public._eh_diretoria() then raise exception 'Apenas a diretoria prioriza vagas.'; end if;
  if not (p_setor = any (public.setores_visiveis())) then raise exception 'Setor fora do seu escopo.'; end if;
  if p_prazo < current_date then raise exception 'O prazo precisa ser uma data futura.'; end if;
  for x in select * from jsonb_array_elements(p_itens) loop
    if coalesce((x ->> 'quantidade')::int, 0) > 0 and coalesce(trim(x ->> 'funcao'), '') <> '' then
      perform public._vagas_marcar(p_setor, trim(x ->> 'funcao'), (x ->> 'quantidade')::int, p_prazo, coalesce(p_mensagem, ''), auth.uid());
      n := n + 1; v_total := v_total + (x ->> 'quantidade')::int;
    end if;
  end loop;
  if n = 0 then raise exception 'Escolha ao menos uma função com quantidade.'; end if;
  select s.nome || ' · ' || u.nome into v_setor from public.setores s join public.unidades u on u.id = s.unidade_id where s.id = p_setor;
  perform public._notificar_papel(array['rh'], 'Vagas prioritárias da diretoria',
    v_total || ' vaga(s) em ' || v_setor || ' · prazo ' || to_char(p_prazo, 'DD/MM'), '/rh/vagas');
  perform public.f_auditar('Vagas priorizadas ao RH', v_total || ' vaga(s) · ' || v_setor || ' · prazo ' || to_char(p_prazo, 'DD/MM'), false);
  return n;
end;
$$;

-- RH: atualiza o andamento. 'sem_prioridade' tira o alerta e mantém a vaga aberta.
-- 'preenchida' também atualiza o quadro ocupado da semana atual.
create or replace function public.f_vaga_status(p_id uuid, p_status text, p_obs text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare v public.vagas;
begin
  if coalesce(public.meu_papel() not in ('rh', 'mestre'), true) then raise exception 'Apenas o RH atualiza as vagas.'; end if;
  if p_status not in ('aberta', 'em_andamento', 'preenchida', 'cancelada', 'sem_prioridade') then raise exception 'Status inválido.'; end if;
  if p_status = 'sem_prioridade' then
    update public.vagas set prioridade = false, observacao_rh = coalesce(nullif(trim(p_obs), ''), observacao_rh),
      atualizado_por = auth.uid(), atualizado_em = now() where id = p_id returning * into v;
  else
    update public.vagas set status = p_status, observacao_rh = coalesce(nullif(trim(p_obs), ''), observacao_rh),
      atualizado_por = auth.uid(), atualizado_em = now() where id = p_id and status <> 'preenchida' returning * into v;
  end if;
  if v.id is null then raise exception 'Vaga não encontrada ou já preenchida.'; end if;
  if p_status = 'preenchida' then
    update public.quadro set ocupado = least(limite, ocupado + v.quantidade)
    where setor_id = v.setor_id and funcao = v.funcao and semana_id = public.semana_atual();
  end if;
  if v.priorizada_por is not null then
    perform public._notificar(v.priorizada_por,
      case p_status when 'preenchida' then 'Vaga preenchida' when 'em_andamento' then 'RH iniciou o recrutamento'
        when 'cancelada' then 'Vaga cancelada pelo RH' when 'sem_prioridade' then 'RH tirou a prioridade' else 'Vaga reaberta' end,
      v.quantidade || ' × ' || v.funcao, '/rh/vagas');
  end if;
end;
$$;

-- ---------------------------------------------------------------------
-- SINCRONIA COM O QUADRO: vagas em aberto de cada função = limite − ocupado
-- da semana atual. Roda sozinha (gatilho) sempre que o quadro muda.
--   • abriu vaga  → nova linha "Aberta" com a data de hoje
--   • fechou vaga → sai primeiro das não priorizadas; se só sobrar prioridade,
--                   a mais antiga vira "Preenchida" e quem priorizou é avisado
-- ---------------------------------------------------------------------
create or replace function public._vagas_sincronizar(p_setor int, p_funcao text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_gap int; v_abertas int; falta int; r public.vagas;
begin
  select coalesce(sum(greatest(limite - ocupado, 0)), 0) into v_gap
  from public.quadro where semana_id = public.semana_atual() and setor_id = p_setor and funcao = p_funcao;
  select coalesce(sum(quantidade), 0) into v_abertas
  from public.vagas where setor_id = p_setor and funcao = p_funcao and status in ('aberta', 'em_andamento');

  if v_gap > v_abertas then
    insert into public.vagas (setor_id, funcao, quantidade) values (p_setor, p_funcao, v_gap - v_abertas);
  elsif v_gap < v_abertas then
    falta := v_abertas - v_gap;
    -- 1º) vagas sem prioridade, das mais novas para as mais antigas
    for r in select * from public.vagas where setor_id = p_setor and funcao = p_funcao and status in ('aberta', 'em_andamento') and not prioridade
             order by (status = 'aberta') desc, aberta_em desc, criado_em desc loop
      exit when falta <= 0;
      if r.quantidade > falta then
        update public.vagas set quantidade = quantidade - falta where id = r.id; falta := 0;
      else
        delete from public.vagas where id = r.id; falta := falta - r.quantidade;
      end if;
    end loop;
    -- 2º) prioridades: as mais antigas viram "Preenchida"
    for r in select * from public.vagas where setor_id = p_setor and funcao = p_funcao and status in ('aberta', 'em_andamento') and prioridade
             order by aberta_em, criado_em loop
      exit when falta <= 0;
      if r.quantidade > falta then
        update public.vagas set quantidade = quantidade - falta where id = r.id;
        insert into public.vagas (setor_id, funcao, quantidade, motivo, aberta_em, status, prioridade, prazo, mensagem, priorizada_por, priorizada_em, observacao_rh, atualizado_em)
        values (p_setor, p_funcao, falta, r.motivo, r.aberta_em, 'preenchida', true, r.prazo, r.mensagem, r.priorizada_por, r.priorizada_em, 'Preenchida pelo quadro.', now());
        perform public._notificar(r.priorizada_por, 'Vaga preenchida', falta || ' × ' || p_funcao || ' (atualizado pelo quadro)', '/rh/vagas');
        falta := 0;
      else
        update public.vagas set status = 'preenchida', observacao_rh = coalesce(observacao_rh, 'Preenchida pelo quadro.'), atualizado_em = now() where id = r.id;
        perform public._notificar(r.priorizada_por, 'Vaga preenchida', r.quantidade || ' × ' || p_funcao || ' (atualizado pelo quadro)', '/rh/vagas');
        falta := falta - r.quantidade;
      end if;
    end loop;
  end if;
end;
$$;

-- Acerta todas as funções da semana atual (usado na carga inicial e quando precisar)
create or replace function public.f_vagas_sincronizar_tudo()
returns void language plpgsql security definer set search_path = '' as $$
declare x record;
begin
  for x in select setor_id, funcao from public.quadro where semana_id = public.semana_atual()
           union select setor_id, funcao from public.vagas where status in ('aberta', 'em_andamento') loop
    perform public._vagas_sincronizar(x.setor_id, x.funcao);
  end loop;
end;
$$;

create or replace function public._quadro_mudou()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op in ('UPDATE', 'DELETE') and old.semana_id = public.semana_atual() then
    perform public._vagas_sincronizar(old.setor_id, old.funcao);
  end if;
  if tg_op in ('INSERT', 'UPDATE') and new.semana_id = public.semana_atual() then
    perform public._vagas_sincronizar(new.setor_id, new.funcao);
  end if;
  return null;
end;
$$;
drop trigger if exists quadro_sincroniza_vagas on public.quadro;
create trigger quadro_sincroniza_vagas after insert or update or delete on public.quadro
  for each row execute function public._quadro_mudou();

-- ---------------------------------------------------------------------
-- Carga inicial: as vagas saem do quadro da semana atual
-- ---------------------------------------------------------------------
do $$ begin perform public.f_vagas_sincronizar_tudo(); end $$;
-- Datas de abertura variadas e alguns "Aumento de quadro", só para a demonstração
update public.vagas set aberta_em = current_date - (5 + (setor_id * 7 + length(funcao) * 3) % 55),
  motivo = case when (setor_id + length(funcao)) % 5 = 0 then 'Aumento de quadro' else 'Reposição' end;

-- Prioridades de exemplo: as 2 funções com mais vagas em 2 setores
-- (sem mexer no quadro, para o script poder rodar de novo)
do $$
declare d uuid := (select id from auth.users where email = 'diretoria@cargavia.example');
        msg text := 'Setor no quadrante "Contratar": banco alto por falta de gente. Priorizar a reposição.';
        f record;
begin
  for f in
    select v.setor_id, v.funcao, sum(v.quantidade)::int as q, x.dias,
           case when row_number() over (partition by v.setor_id order by sum(v.quantidade) desc, v.funcao) = 2 and x.ordem = 1 then 'em_andamento' else 'aberta' end as st,
           row_number() over (partition by v.setor_id order by sum(v.quantidade) desc, v.funcao) as pos
    from (values ('Separação (Picking)', 'CD Recife', 14, 1), ('Frota Própria', 'CD Cajamar', 21, 2)) as x(setor, unidade, dias, ordem)
    join public.unidades u on u.nome = x.unidade
    join public.setores s on s.nome = x.setor and s.unidade_id = u.id
    join public.vagas v on v.setor_id = s.id and v.status = 'aberta'
    group by v.setor_id, v.funcao, x.dias, x.ordem
  loop
    continue when f.pos > 2;
    perform public._vagas_marcar(f.setor_id, f.funcao, f.q, current_date + f.dias, msg, d, false);
    update public.vagas set status = f.st, observacao_rh = case when f.st = 'em_andamento' then '2 candidatos em entrevista.' end
    where setor_id = f.setor_id and funcao = f.funcao and prioridade;
  end loop;
  -- Uma prioridade já atendida, para o histórico
  insert into public.vagas (setor_id, funcao, quantidade, motivo, aberta_em, status, prioridade, prazo, mensagem, priorizada_por, priorizada_em, observacao_rh, atualizado_em)
  select s.id, 'Mecânico', 1, 'Reposição', current_date - 40, 'preenchida', true, current_date - 5, msg, d, now() - interval '30 days', 'Contratado e em integração.', now() - interval '6 days'
  from public.setores s join public.unidades u on u.id = s.unidade_id where s.nome = 'Manutenção' and u.nome = 'CD Contagem';
end $$;

revoke execute on function public._vagas_marcar(int, text, int, date, text, uuid, boolean), public._vagas_sincronizar(int, text),
  public._quadro_mudou() from public, anon, authenticated;
revoke execute on function public.f_vagas_sincronizar_tudo() from public, anon;
grant execute on function public.f_vagas_sincronizar_tudo() to service_role;
revoke execute on function public.f_vagas_priorizar(int, jsonb, date, text), public.f_vaga_status(uuid, text, text) from public, anon;
grant execute on function public.f_vagas_priorizar(int, jsonb, date, text), public.f_vaga_status(uuid, text, text) to authenticated, service_role;
-- =====================================================================
-- 10_dados_reais.sql — Valores reais por colaborador (evita números errados)
--   • remuneracoes      salário + adicionais + divisor → valor-hora real (só Presidência e RH)
--   • convencoes        adicionais de hora extra e prazos de compensação (regra configurável)
--   • feriados          nacionais e por unidade
--   • banco_lancamentos extrato com a data de cada crédito e débito (vencimento real)
--   • escalas           + jornada diária própria e início do ciclo vindos da importação
--   • importação com conferência: valida primeiro, grava só depois de confirmar
-- Rode depois do 09. Pode rodar de novo.
-- PENDENTE: a regra de cálculo do valor da hora extra do cliente substitui _adicional_dia().
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Convenções coletivas (regras de hora extra e prazos)
-- ---------------------------------------------------------------------
create table if not exists public.convencoes (
  id int generated always as identity primary key,
  nome text not null unique,
  sindicato text not null default '',
  adicional_util numeric(5, 4) not null default 0.50 check (adicional_util >= 0.50),
  adicional_domingo numeric(5, 4) not null default 1.00 check (adicional_domingo >= 0),
  adicional_feriado numeric(5, 4) not null default 1.00 check (adicional_feriado >= 0),
  prazo_individual_meses int not null default 6 check (prazo_individual_meses between 1 and 6),
  prazo_coletivo_meses int not null default 12 check (prazo_coletivo_meses between 1 and 12),
  divisor_padrao int not null default 220 check (divisor_padrao between 100 and 240),
  regra_descricao text not null default 'Aguardando a regra de cálculo da hora extra do cliente.',
  regra_confirmada boolean not null default false,
  atualizado_por uuid references auth.users(id),
  atualizado_em timestamptz not null default now()
);
alter table public.convencoes enable row level security;
drop policy if exists "logado le convencoes" on public.convencoes;
create policy "logado le convencoes" on public.convencoes for select to authenticated using (true);
grant select on public.convencoes to authenticated;
grant all on public.convencoes to service_role;
insert into public.convencoes (nome) values ('Convenção padrão') on conflict (nome) do nothing;

-- ---------------------------------------------------------------------
-- 2. Feriados (unidade nula = nacional)
-- ---------------------------------------------------------------------
create table if not exists public.feriados (
  id int generated always as identity primary key,
  data date not null,
  unidade_id smallint references public.unidades(id) on delete cascade,
  nome text not null
);
create unique index if not exists feriados_unico on public.feriados (data, coalesce(unidade_id, 0));
alter table public.feriados enable row level security;
drop policy if exists "logado le feriados" on public.feriados;
create policy "logado le feriados" on public.feriados for select to authenticated using (true);
grant select on public.feriados to authenticated;
grant all on public.feriados to service_role;
insert into public.feriados (data, nome)
select d::date, n from (values
  ('2026-01-01', 'Confraternização Universal'), ('2026-04-03', 'Sexta-feira Santa'), ('2026-04-21', 'Tiradentes'),
  ('2026-05-01', 'Dia do Trabalho'), ('2026-09-07', 'Independência'), ('2026-10-12', 'Nossa Senhora Aparecida'),
  ('2026-11-02', 'Finados'), ('2026-11-15', 'Proclamação da República'), ('2026-11-20', 'Consciência Negra'), ('2026-12-25', 'Natal'),
  ('2027-01-01', 'Confraternização Universal'), ('2027-03-26', 'Sexta-feira Santa'), ('2027-04-21', 'Tiradentes'),
  ('2027-05-01', 'Dia do Trabalho'), ('2027-09-07', 'Independência'), ('2027-10-12', 'Nossa Senhora Aparecida'),
  ('2027-11-02', 'Finados'), ('2027-11-15', 'Proclamação da República'), ('2027-11-20', 'Consciência Negra'), ('2027-12-25', 'Natal')
) as f(d, n)
on conflict do nothing;

-- ---------------------------------------------------------------------
-- 3. Colaboradores: acordo, convenção e período da situação.
--    O valor-hora deixa de ser legível pelos perfis (só funções o usam).
-- ---------------------------------------------------------------------
alter table public.colaboradores add column if not exists convencao_id int references public.convencoes(id);
alter table public.colaboradores add column if not exists acordo text not null default 'individual';
alter table public.colaboradores add column if not exists situacao_inicio date;
alter table public.colaboradores add column if not exists situacao_fim date;
update public.colaboradores set convencao_id = (select min(id) from public.convencoes) where convencao_id is null;
alter table public.colaboradores drop constraint if exists colaboradores_acordo_check;
alter table public.colaboradores add constraint colaboradores_acordo_check check (acordo in ('individual', 'coletivo'));

revoke select on public.colaboradores from authenticated, anon;
grant select (id, matricula, nome, funcao, setor_id, admissao, situacao, convencao_id, acordo, situacao_inicio, situacao_fim)
  on public.colaboradores to authenticated;

-- ---------------------------------------------------------------------
-- 4. Remuneração (sem leitura direta: só funções de Presidência e RH)
-- ---------------------------------------------------------------------
create table if not exists public.remuneracoes (
  colaborador_id int primary key references public.colaboradores(id) on delete cascade,
  salario_base numeric(12, 2) not null check (salario_base > 0),
  adicionais numeric(12, 2) not null default 0 check (adicionais >= 0),
  divisor int not null default 220 check (divisor between 100 and 240),
  atualizado_por uuid references auth.users(id),
  atualizado_em timestamptz not null default now()
);
alter table public.remuneracoes enable row level security;
revoke all on public.remuneracoes from authenticated, anon;
grant all on public.remuneracoes to service_role;

create or replace function public._remuneracao_mudou()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.colaboradores set valor_hora = round((new.salario_base + new.adicionais) / new.divisor, 2)
  where id = new.colaborador_id;
  return null;
end;
$$;
drop trigger if exists remuneracao_valor_hora on public.remuneracoes;
create trigger remuneracao_valor_hora after insert or update on public.remuneracoes
  for each row execute function public._remuneracao_mudou();

-- ---------------------------------------------------------------------
-- 5. Escalas: jornada diária própria (ex.: 8h no 5x2 de 40 h)
-- ---------------------------------------------------------------------
alter table public.escalas add column if not exists jornada_diaria numeric(5, 2) check (jornada_diaria is null or jornada_diaria between 1 and 24);

-- ---------------------------------------------------------------------
-- 6. Extrato do banco de horas (créditos +, débitos −)
-- ---------------------------------------------------------------------
create table if not exists public.banco_lancamentos (
  id bigint generated always as identity primary key,
  colaborador_id int not null references public.colaboradores(id) on delete cascade,
  data date not null,
  horas numeric(7, 2) not null check (horas <> 0),
  arquivo text not null default '',
  criado_em timestamptz not null default now()
);
create index if not exists banco_lancamentos_colab_idx on public.banco_lancamentos (colaborador_id, data);
alter table public.banco_lancamentos enable row level security;
drop policy if exists "escopo lancamentos" on public.banco_lancamentos;
create policy "escopo lancamentos" on public.banco_lancamentos for select to authenticated
  using (exists (select 1 from public.colaboradores c where c.id = colaborador_id and c.setor_id = any ((select public.setores_visiveis())::int[])));
grant select on public.banco_lancamentos to authenticated;
grant all on public.banco_lancamentos to service_role;

-- ---------------------------------------------------------------------
-- 7. Regras de cálculo
-- ---------------------------------------------------------------------
create or replace function public._eh_feriado(p_dia date, p_unidade smallint)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.feriados f where f.data = p_dia and (f.unidade_id is null or f.unidade_id = p_unidade));
$$;

create or replace function public._prazo_meses(p_colab int)
returns int language sql stable security definer set search_path = '' as $$
  select case c.acordo when 'coletivo' then v.prazo_coletivo_meses else v.prazo_individual_meses end
  from public.colaboradores c join public.convencoes v on v.id = coalesce(c.convencao_id, (select min(id) from public.convencoes))
  where c.id = p_colab;
$$;

-- Adicional da hora extra pelo tipo de dia em que a hora foi feita.
-- PROVISÓRIO: substituir pela regra de cálculo enviada pelo cliente.
create or replace function public._adicional_dia(p_colab int, p_dia date)
returns numeric language sql stable security definer set search_path = '' as $$
  select case when public._eh_feriado(p_dia, s.unidade_id) then v.adicional_feriado
              when extract(isodow from p_dia) = 7 then v.adicional_domingo
              else v.adicional_util end
  from public.colaboradores c
  join public.setores s on s.id = c.setor_id
  join public.convencoes v on v.id = coalesce(c.convencao_id, (select min(id) from public.convencoes))
  where c.id = p_colab;
$$;

-- Créditos ainda não compensados até uma data (débitos consomem os créditos mais antigos)
create or replace function public._camadas(p_ate date)
returns table (colaborador_id int, data date, horas numeric)
language sql stable security definer set search_path = '' as $$
  with l as (select * from public.banco_lancamentos where data <= p_ate),
  deb as (select colaborador_id, -sum(horas) as d from l where horas < 0 group by 1),
  cred as (
    select l.colaborador_id, l.data, l.horas,
      sum(l.horas) over (partition by l.colaborador_id order by l.data, l.id) as acum
    from l where l.horas > 0
  )
  select c.colaborador_id, c.data, round(greatest(0, least(c.horas, c.acum - coalesce(d.d, 0))), 2)
  from cred c left join deb d on d.colaborador_id = c.colaborador_id
  where c.acum - coalesce(d.d, 0) > 0;
$$;

-- Horas previstas de trabalho de uma pessoa num período (escala, feriados, férias e afastamentos)
create or replace function public.f_horas_previstas(p_colab int, p_inicio date, p_fim date)
returns numeric language sql stable security definer set search_path = '' as $$
  select coalesce(sum(coalesce(e.jornada_diaria, public.jornada(e.escala))), 0)
  from generate_series(p_inicio, p_fim, interval '1 day') g(dia)
  join public.escalas e on e.colaborador_id = p_colab
  join public.colaboradores c on c.id = p_colab
  join public.setores s on s.id = c.setor_id
  where public.trabalha(e.escala, e.inicio_ciclo, g.dia::date)
    and not public._eh_feriado(g.dia::date, s.unidade_id)
    and not (c.situacao in ('Férias', 'Afastado') and g.dia::date between coalesce(c.situacao_inicio, '-infinity') and coalesce(c.situacao_fim, 'infinity'))
    and g.dia::date >= c.admissao;
$$;

-- Recalcula o passivo (R$) de uma semana com o valor-hora real e o adicional de cada pessoa.
-- Com extrato: adicional ponderado pelos dias em que as horas ainda em aberto foram feitas.
create or replace function public.f_recalcular_passivo(p_semana smallint default null)
returns int language plpgsql security definer set search_path = '' as $$
declare v_sem smallint := coalesce(p_semana, (select max(id) from public.semanas)); v_fim date; n int;
begin
  select fim into v_fim from public.semanas where id = v_sem;
  with cam as (
    select k.colaborador_id, sum(k.horas) as h, sum(k.horas * public._adicional_dia(k.colaborador_id, k.data)) as ha
    from public._camadas(v_fim) k group by 1
  ),
  padrao as (
    select c.id, c.valor_hora, v.adicional_util from public.colaboradores c
    join public.convencoes v on v.id = coalesce(c.convencao_id, (select min(id) from public.convencoes))
  )
  update public.banco_horas b
  set valor = round(greatest(b.horas, 0) * p.valor_hora * (1 + coalesce(cam.ha / nullif(cam.h, 0), p.adicional_util)), 2)
  from padrao p left join cam on cam.colaborador_id = p.id
  where b.semana_id = v_sem and p.id = b.colaborador_id;
  get diagnostics n = row_count;
  return n;
end;
$$;

-- Toda importação de banco de horas recalcula o passivo da semana importada
create or replace function public._importacao_banco()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.base = 'Banco de horas' and new.semana_id is not null then perform public.f_recalcular_passivo(new.semana_id); end if;
  return null;
end;
$$;
drop trigger if exists importacao_recalcula on public.importacoes;
create trigger importacao_recalcula after insert on public.importacoes for each row execute function public._importacao_banco();

-- Horas possíveis (base do índice de banco de horas) pela escala real.
-- Só recalcula setores em que todos os ativos têm escala cadastrada; os outros ficam como estão.
create or replace function public.f_recalcular_horas_possiveis(p_competencia date)
returns int language plpgsql security definer set search_path = '' as $$
declare n int; v_ini date := date_trunc('month', p_competencia)::date; v_fim date;
begin
  v_fim := (v_ini + interval '1 month - 1 day')::date;
  with cobertos as (
    select c.setor_id from public.colaboradores c left join public.escalas e on e.colaborador_id = c.id
    where c.situacao <> 'Desligado' group by c.setor_id having count(*) = count(e.colaborador_id)
  ),
  calc as (
    select c.setor_id, sum(public.f_horas_previstas(c.id, v_ini, v_fim)) as h
    from public.colaboradores c where c.setor_id in (select setor_id from cobertos) and c.situacao <> 'Desligado' group by 1
  )
  insert into public.horas_possiveis (competencia, setor_id, horas)
  select v_ini, setor_id, round(h, 2) from calc where h > 0
  on conflict (competencia, setor_id) do update set horas = excluded.horas;
  get diagnostics n = row_count;
  return n;
end;
$$;

-- Vencimentos: pelo extrato real quando existe; senão, estimado pelas semanas (como antes).
-- O prazo vem do acordo (individual/coletivo) e da convenção de cada pessoa.
drop function if exists public.f_vencimentos(smallint, smallint, int, int);
create function public.f_vencimentos(p_unidade smallint default null, p_diretoria smallint default null, p_setor int default null, p_prazo_dias int default 180)
returns table (colaborador_id int, nome text, setor text, unidade text, horas numeric, ate30 numeric, ate60 numeric, ate90 numeric, ate180 numeric, primeiro_vencimento date)
language sql stable security definer set search_path = '' as $$
  with ref as (select max(fim) as hoje, max(id) as ult from public.semanas),
  escopo as (
    select c.id from public.colaboradores c
    where c.setor_id = any (public.setores_visiveis()) and c.setor_id in (select public.f_setores(p_unidade, p_diretoria, p_setor))
  ),
  com_extrato as (select distinct l.colaborador_id from public.banco_lancamentos l where l.colaborador_id in (select id from escopo)),
  reais as (
    select k.colaborador_id, (k.data + make_interval(months => public._prazo_meses(k.colaborador_id)))::date as vence, k.horas as h
    from public._camadas((select hoje from ref)) k where k.colaborador_id in (select colaborador_id from com_extrato)
  ),
  b as (
    select b.colaborador_id, b.semana_id, w.fim, b.horas,
      greatest(b.horas - coalesce(lag(b.horas) over (partition by b.colaborador_id order by b.semana_id), 0), 0) as inc
    from public.banco_horas b join public.semanas w on w.id = b.semana_id
    where b.colaborador_id in (select id from escopo) and b.colaborador_id not in (select colaborador_id from com_extrato)
  ),
  saldo as (select b.colaborador_id, b.horas from b, ref where b.semana_id = ref.ult),
  camadas as (
    select b.colaborador_id, b.fim, b.inc,
      coalesce(sum(b.inc) over (partition by b.colaborador_id order by b.semana_id desc rows between unbounded preceding and 1 preceding), 0) as depois
    from b
  ),
  estimados as (
    select c.colaborador_id, (c.fim + make_interval(months => public._prazo_meses(c.colaborador_id)))::date as vence,
      greatest(0, least(c.inc, s.horas - c.depois)) as h
    from camadas c join saldo s on s.colaborador_id = c.colaborador_id
  ),
  restante as (select * from reais union all select * from estimados)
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

-- Custo: passa a usar o passivo real de cada pessoa (valor-hora e adicional próprios) + encargos da regra vigente
create or replace function public.f_custo(p_semana smallint, p_unidade smallint default null, p_diretoria smallint default null, p_setor int default null)
returns jsonb language sql stable security definer set search_path = '' as $$
  with r as (select * from public.regras_custo where vigencia <= (select fim from public.semanas where id = p_semana) order by vigencia desc limit 1),
  b as (
    select b.horas, b.valor, c.valor_hora from public.banco_horas b join public.colaboradores c on c.id = b.colaborador_id
    where b.semana_id = p_semana and b.setor_id = any (public.setores_visiveis())
      and b.setor_id in (select public.f_setores(p_unidade, p_diretoria, p_setor))
  )
  select jsonb_build_object(
    'horas', coalesce(sum(b.horas), 0),
    'valor_hora_medio', round(coalesce(sum(b.horas * b.valor_hora) / nullif(sum(b.horas), 0), 0), 2),
    'so_adicional', round(coalesce(sum(b.valor), 0), 2),
    'completo', round(coalesce(sum(b.valor * (1 + r.dsr) * (1 + r.ferias_13) * (1 + r.fgts)), 0), 2),
    'regra', to_jsonb(r))
  from b, r group by r.*;
$$;

-- Cobertura dos dados reais (para as telas dizerem o que é real e o que é estimado)
create or replace function public.f_cobertura_dados()
returns jsonb language sql stable security definer set search_path = '' as $$
  with c as (select id from public.colaboradores where setor_id = any (public.setores_visiveis()) and situacao <> 'Desligado')
  select jsonb_build_object(
    'colaboradores', (select count(*) from c),
    'com_remuneracao', (select count(*) from public.remuneracoes r where r.colaborador_id in (select id from c)),
    'com_escala', (select count(*) from public.escalas e where e.colaborador_id in (select id from c)),
    'com_extrato', (select count(distinct l.colaborador_id) from public.banco_lancamentos l where l.colaborador_id in (select id from c)),
    'regra_confirmada', coalesce((select bool_and(regra_confirmada) from public.convencoes), false));
$$;

-- ---------------------------------------------------------------------
-- 8. Importação com conferência (p_gravar = false só valida)
-- ---------------------------------------------------------------------
create or replace function public._pode_importar()
returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if coalesce(public.meu_papel() not in ('rh', 'mestre'), true) and not public.is_admin() then
    raise exception 'Apenas o RH ou a Presidência importam dados.';
  end if;
end;
$$;

-- Cadastro: matricula, nome, funcao, setor, unidade, admissao (AAAA-MM-DD), situacao, situacao_inicio, situacao_fim,
--           salario_base, adicionais, divisor, escala, inicio_escala, jornada_diaria, acordo, convencao
create or replace function public.f_importar_cadastro(p_linhas jsonb, p_gravar boolean default false, p_arquivo text default '')
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  x jsonb; i int := 0; erros jsonb := '[]'; avisos jsonb := '[]';
  v_mat text; v_setor int; v_conv int; v_esc text; v_ini date; v_adm date; v_sal numeric; v_adic numeric; v_div int; v_jd numeric;
  v_acordo text; v_sit text; v_id int; v_vh_ant numeric; n_ok int := 0; n_novos int := 0; n_atual int := 0; v_erro text;
  vistos text[] := '{}';
begin
  perform public._pode_importar();
  for x in select * from jsonb_array_elements(p_linhas) loop
    i := i + 1; v_erro := null;
    v_mat := nullif(trim(x ->> 'matricula'), '');
    begin
      if v_mat is null then raise exception 'matrícula vazia'; end if;
      if v_mat = any (vistos) then raise exception 'matrícula repetida no arquivo'; end if;
      vistos := vistos || v_mat;
      select s.id into v_setor from public.setores s join public.unidades u on u.id = s.unidade_id
        where lower(trim(s.nome)) = lower(trim(x ->> 'setor')) and lower(trim(u.nome)) = lower(trim(x ->> 'unidade'));
      if v_setor is null then raise exception 'setor "%" na unidade "%" não existe no sistema', x ->> 'setor', x ->> 'unidade'; end if;
      select id into v_id from public.colaboradores where matricula = v_mat;
      if v_id is null and (coalesce(trim(x ->> 'nome'), '') = '' or coalesce(trim(x ->> 'funcao'), '') = '') then raise exception 'colaborador novo sem nome ou função'; end if;
      v_adm := nullif(x ->> 'admissao', '')::date;
      if v_id is null and v_adm is null then raise exception 'colaborador novo sem data de admissão'; end if;
      v_sit := coalesce(nullif(trim(x ->> 'situacao'), ''), 'Ativo');
      if v_sit not in ('Ativo', 'Férias', 'Afastado', 'Desligado') then raise exception 'situação "%" inválida (use Ativo, Férias, Afastado ou Desligado)', v_sit; end if;
      v_sal := nullif(replace(x ->> 'salario_base', ',', '.'), '')::numeric;
      v_adic := coalesce(nullif(replace(x ->> 'adicionais', ',', '.'), '')::numeric, 0);
      v_div := coalesce(nullif(x ->> 'divisor', '')::int, 220);
      if v_sal is not null and v_sal <= 0 then raise exception 'salário inválido'; end if;
      if v_adic < 0 then raise exception 'adicionais negativos'; end if;
      if v_div not between 100 and 240 then raise exception 'divisor % fora do padrão (100 a 240)', v_div; end if;
      v_esc := nullif(trim(x ->> 'escala'), '');
      if v_esc is not null and v_esc not in ('5x2', '6x1', '12x36', '12x72', '24x48') then raise exception 'escala "%" inválida', v_esc; end if;
      v_ini := nullif(x ->> 'inicio_escala', '')::date;
      if v_esc in ('12x36', '12x72', '24x48') and v_ini is null then raise exception 'escala % precisa da data do 1º plantão (inicio_escala)', v_esc; end if;
      v_jd := nullif(replace(x ->> 'jornada_diaria', ',', '.'), '')::numeric;
      if v_jd is not null and v_jd not between 1 and 24 then raise exception 'jornada diária % inválida', v_jd; end if;
      v_acordo := lower(coalesce(nullif(trim(x ->> 'acordo'), ''), 'individual'));
      if v_acordo not in ('individual', 'coletivo') then raise exception 'acordo "%" inválido (individual ou coletivo)', v_acordo; end if;
      v_conv := null;
      if coalesce(trim(x ->> 'convencao'), '') <> '' then
        select id into v_conv from public.convencoes where lower(nome) = lower(trim(x ->> 'convencao'));
        if v_conv is null then avisos := avisos || jsonb_build_object('linha', i + 1, 'matricula', v_mat, 'texto', 'convenção "' || (x ->> 'convencao') || '" não cadastrada: usada a convenção padrão'); end if;
      end if;
      if v_sal is null then avisos := avisos || jsonb_build_object('linha', i + 1, 'matricula', v_mat, 'texto', 'sem salário: o passivo continua com o valor-hora atual'); end if;
      if v_esc is null then avisos := avisos || jsonb_build_object('linha', i + 1, 'matricula', v_mat, 'texto', 'sem escala: horas previstas não serão recalculadas'); end if;
      if v_id is not null and v_sal is not null then
        select (r.salario_base + r.adicionais) into v_vh_ant from public.remuneracoes r where r.colaborador_id = v_id;
        if v_vh_ant is not null and abs((v_sal + v_adic) / v_vh_ant - 1) > 0.5 then
          avisos := avisos || jsonb_build_object('linha', i + 1, 'matricula', v_mat, 'texto', 'remuneração mudou mais de 50% em relação à última importação');
        end if;
      end if;
    exception when others then
      v_erro := sqlerrm;
      erros := erros || jsonb_build_object('linha', i + 1, 'matricula', coalesce(v_mat, ''), 'texto', v_erro);
    end;

    if v_erro is null then
      n_ok := n_ok + 1;
      if v_id is null then n_novos := n_novos + 1; else n_atual := n_atual + 1; end if;
      if p_gravar then
        if v_id is null then
          v_id := coalesce((select max(id) from public.colaboradores), 0) + 1;
          insert into public.colaboradores (id, matricula, nome, funcao, setor_id, valor_hora, admissao, situacao, situacao_inicio, situacao_fim, convencao_id, acordo)
          values (v_id, v_mat, trim(x ->> 'nome'), trim(x ->> 'funcao'), v_setor,
                  coalesce(round((v_sal + v_adic) / v_div, 2), 1), v_adm, v_sit, nullif(x ->> 'situacao_inicio', '')::date, nullif(x ->> 'situacao_fim', '')::date,
                  coalesce(v_conv, (select min(id) from public.convencoes)), v_acordo);
        else
          update public.colaboradores set
            nome = coalesce(nullif(trim(x ->> 'nome'), ''), nome), funcao = coalesce(nullif(trim(x ->> 'funcao'), ''), funcao),
            setor_id = v_setor, admissao = coalesce(v_adm, admissao), situacao = v_sit,
            situacao_inicio = nullif(x ->> 'situacao_inicio', '')::date, situacao_fim = nullif(x ->> 'situacao_fim', '')::date,
            convencao_id = coalesce(v_conv, convencao_id), acordo = v_acordo
          where id = v_id;
        end if;
        if v_sal is not null then
          insert into public.remuneracoes (colaborador_id, salario_base, adicionais, divisor, atualizado_por)
          values (v_id, v_sal, v_adic, v_div, auth.uid())
          on conflict (colaborador_id) do update set salario_base = excluded.salario_base, adicionais = excluded.adicionais,
            divisor = excluded.divisor, atualizado_por = excluded.atualizado_por, atualizado_em = now();
        end if;
        if v_esc is not null then
          insert into public.escalas (colaborador_id, setor_id, escala, inicio_ciclo, jornada_diaria, origem, alterado_por)
          values (v_id, v_setor, v_esc, coalesce(v_ini, date_trunc('month', current_date)::date), v_jd, 'rh', auth.uid())
          on conflict (colaborador_id) do update set setor_id = excluded.setor_id, escala = excluded.escala, inicio_ciclo = excluded.inicio_ciclo,
            jornada_diaria = excluded.jornada_diaria, origem = 'rh', alterado_por = excluded.alterado_por, alterado_em = now();
        end if;
      end if;
    end if;
  end loop;

  if p_gravar and n_ok > 0 then
    perform public.f_recalcular_passivo(null);
    perform public.f_recalcular_horas_possiveis((select competencia from public.semanas order by id desc limit 1));
    insert into public.importacoes (base, arquivo, semana_id, linhas, importadas, ignoradas, usuario_id)
    values ('Cadastro de colaboradores', p_arquivo, null, i, n_ok, i - n_ok, auth.uid());
    perform public.f_auditar('Importação publicada', 'Cadastro de colaboradores · ' || coalesce(nullif(p_arquivo, ''), 'arquivo') || ' · ' || n_ok || ' linhas (' || n_novos || ' novos)', true);
  end if;
  return jsonb_build_object('total', i, 'ok', n_ok, 'novos', n_novos, 'atualizados', n_atual, 'gravado', p_gravar and n_ok > 0,
    'erros', (select coalesce(jsonb_agg(e), '[]') from (select e from jsonb_array_elements(erros) e limit 200) q),
    'avisos', (select coalesce(jsonb_agg(a), '[]') from (select a from jsonb_array_elements(avisos) a limit 200) q),
    'n_erros', jsonb_array_length(erros), 'n_avisos', jsonb_array_length(avisos));
end;
$$;

-- Extrato: matricula, data (AAAA-MM-DD), horas (+ crédito / − débito)
create or replace function public.f_importar_extrato(p_linhas jsonb, p_gravar boolean default false, p_arquivo text default '')
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  x jsonb; i int := 0; erros jsonb := '[]'; avisos jsonb := '[]'; v_mat text; v_id int; v_data date; v_h numeric; n_ok int := 0; v_erro text;
begin
  perform public._pode_importar();
  create temp table if not exists _extrato (colaborador_id int, data date, horas numeric) on commit drop;
  truncate pg_temp._extrato;
  for x in select * from jsonb_array_elements(p_linhas) loop
    i := i + 1; v_erro := null; v_mat := nullif(trim(x ->> 'matricula'), '');
    begin
      if v_mat is null then raise exception 'matrícula vazia'; end if;
      select id into v_id from public.colaboradores where matricula = v_mat;
      if v_id is null then raise exception 'matrícula não cadastrada (importe o cadastro antes)'; end if;
      v_data := (x ->> 'data')::date;
      if v_data > current_date then raise exception 'data futura'; end if;
      v_h := replace(x ->> 'horas', ',', '.')::numeric;
      if v_h = 0 then raise exception 'horas igual a zero'; end if;
      if abs(v_h) > 220 then raise exception 'lançamento de % h fora do padrão', v_h; end if;
      if abs(v_h) > 24 then avisos := avisos || jsonb_build_object('linha', i + 1, 'matricula', v_mat, 'texto', 'lançamento acima de 24 h num dia (' || v_h || ' h): confira se é um ajuste'); end if;
    exception when others then
      v_erro := sqlerrm; erros := erros || jsonb_build_object('linha', i + 1, 'matricula', coalesce(v_mat, ''), 'texto', v_erro);
    end;
    if v_erro is null then n_ok := n_ok + 1; insert into pg_temp._extrato values (v_id, v_data, round(v_h, 2)); end if;
  end loop;

  -- Saldo do extrato (arquivo + lançamentos fora do período do arquivo) x último saldo importado de cada pessoa
  avisos := avisos || coalesce((
    with p as (select colaborador_id, min(data) as ini, max(data) as fim, sum(horas) as s from pg_temp._extrato group by 1),
    fora as (
      select p.colaborador_id, coalesce(sum(l.horas), 0) as s from p
      left join public.banco_lancamentos l on l.colaborador_id = p.colaborador_id and l.data not between p.ini and p.fim
      group by 1
    ),
    ult as (select distinct on (b.colaborador_id) b.colaborador_id, b.horas from public.banco_horas b
            where b.colaborador_id in (select colaborador_id from p) order by b.colaborador_id, b.semana_id desc)
    select jsonb_agg(jsonb_build_object('linha', null, 'matricula', c.matricula,
      'texto', 'saldo pelo extrato (' || round(p.s + f.s, 2) || ' h) difere do último banco importado (' || round(u.horas, 2) || ' h)'))
    from p join fora f on f.colaborador_id = p.colaborador_id join ult u on u.colaborador_id = p.colaborador_id
    join public.colaboradores c on c.id = p.colaborador_id
    where abs(p.s + f.s - u.horas) > 1), '[]');

  if p_gravar and n_ok > 0 then
    delete from public.banco_lancamentos l using (select colaborador_id, min(data) as ini, max(data) as fim from pg_temp._extrato group by 1) p
      where l.colaborador_id = p.colaborador_id and l.data between p.ini and p.fim;
    insert into public.banco_lancamentos (colaborador_id, data, horas, arquivo) select colaborador_id, data, horas, p_arquivo from pg_temp._extrato;
    perform public.f_recalcular_passivo(null);
    insert into public.importacoes (base, arquivo, semana_id, linhas, importadas, ignoradas, usuario_id)
    values ('Extrato do banco de horas', p_arquivo, null, i, n_ok, i - n_ok, auth.uid());
    perform public.f_auditar('Importação publicada', 'Extrato do banco de horas · ' || coalesce(nullif(p_arquivo, ''), 'arquivo') || ' · ' || n_ok || ' lançamentos', true);
  end if;
  return jsonb_build_object('total', i, 'ok', n_ok, 'gravado', p_gravar and n_ok > 0,
    'colaboradores', (select count(distinct colaborador_id) from pg_temp._extrato),
    'erros', (select coalesce(jsonb_agg(e), '[]') from (select e from jsonb_array_elements(erros) e limit 200) q),
    'avisos', (select coalesce(jsonb_agg(a), '[]') from (select a from jsonb_array_elements(avisos) a limit 200) q),
    'n_erros', jsonb_array_length(erros), 'n_avisos', jsonb_array_length(avisos));
end;
$$;

-- ---------------------------------------------------------------------
-- 9. Manutenção das regras (RH e Presidência)
-- ---------------------------------------------------------------------
create or replace function public.f_convencao_salvar(p jsonb)
returns int language plpgsql security definer set search_path = '' as $$
declare v_id int := nullif(p ->> 'id', '')::int;
begin
  perform public._pode_importar();
  if v_id is null then
    insert into public.convencoes (nome, sindicato, adicional_util, adicional_domingo, adicional_feriado, prazo_individual_meses, prazo_coletivo_meses, divisor_padrao, regra_descricao, regra_confirmada, atualizado_por)
    values (trim(p ->> 'nome'), coalesce(p ->> 'sindicato', ''), (p ->> 'adicional_util')::numeric, (p ->> 'adicional_domingo')::numeric, (p ->> 'adicional_feriado')::numeric,
            (p ->> 'prazo_individual_meses')::int, (p ->> 'prazo_coletivo_meses')::int, (p ->> 'divisor_padrao')::int,
            coalesce(nullif(p ->> 'regra_descricao', ''), 'Aguardando a regra de cálculo da hora extra do cliente.'), coalesce((p ->> 'regra_confirmada')::boolean, false), auth.uid())
    returning id into v_id;
  else
    update public.convencoes set nome = trim(p ->> 'nome'), sindicato = coalesce(p ->> 'sindicato', ''),
      adicional_util = (p ->> 'adicional_util')::numeric, adicional_domingo = (p ->> 'adicional_domingo')::numeric, adicional_feriado = (p ->> 'adicional_feriado')::numeric,
      prazo_individual_meses = (p ->> 'prazo_individual_meses')::int, prazo_coletivo_meses = (p ->> 'prazo_coletivo_meses')::int, divisor_padrao = (p ->> 'divisor_padrao')::int,
      regra_descricao = coalesce(nullif(p ->> 'regra_descricao', ''), regra_descricao), regra_confirmada = coalesce((p ->> 'regra_confirmada')::boolean, false),
      atualizado_por = auth.uid(), atualizado_em = now()
    where id = v_id;
  end if;
  perform public.f_recalcular_passivo(null);
  perform public.f_auditar('Regra trabalhista alterada', 'Convenção ' || (p ->> 'nome') || ' · HE ' || round((p ->> 'adicional_util')::numeric * 100) || '% / dom. ' || round((p ->> 'adicional_domingo')::numeric * 100) || '% / fer. ' || round((p ->> 'adicional_feriado')::numeric * 100) || '%', true);
  return v_id;
end;
$$;

create or replace function public.f_feriado_salvar(p_data date, p_unidade smallint, p_nome text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public._pode_importar();
  insert into public.feriados (data, unidade_id, nome) values (p_data, p_unidade, trim(p_nome)) on conflict do nothing;
  perform public.f_auditar('Feriado cadastrado', to_char(p_data, 'DD/MM/YYYY') || ' · ' || p_nome, false);
end;
$$;

create or replace function public.f_feriado_excluir(p_id int)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public._pode_importar();
  delete from public.feriados where id = p_id;
end;
$$;

-- ---------------------------------------------------------------------
-- 10. Dados de demonstração: remuneração a partir do valor-hora atual e extrato a partir das semanas
-- ---------------------------------------------------------------------
insert into public.remuneracoes (colaborador_id, salario_base, adicionais, divisor)
select id, round(valor_hora * 220, 2), 0, 220 from public.colaboradores
on conflict (colaborador_id) do nothing;

do $$
begin
  if not exists (select 1 from public.banco_lancamentos) then
    insert into public.banco_lancamentos (colaborador_id, data, horas, arquivo)
    select colaborador_id, (fim - (colaborador_id % 7))::date, inc, 'demonstração'
    from (
      select b.colaborador_id, w.fim,
        round(b.horas - coalesce(lag(b.horas) over (partition by b.colaborador_id order by b.semana_id), 0), 2) as inc
      from public.banco_horas b join public.semanas w on w.id = b.semana_id
    ) q where inc <> 0;
  end if;
end $$;
do $$ begin perform public.f_recalcular_passivo(s.id) from (select id from public.semanas order by id desc limit 2) s; end $$;

-- ---------------------------------------------------------------------
-- 11. Permissões
-- ---------------------------------------------------------------------
revoke execute on function public._remuneracao_mudou(), public._importacao_banco(), public._camadas(date), public._pode_importar() from public, anon, authenticated;
revoke execute on function public.f_recalcular_passivo(smallint), public.f_recalcular_horas_possiveis(date) from public, anon, authenticated;
revoke execute on function public.f_importar_cadastro(jsonb, boolean, text), public.f_importar_extrato(jsonb, boolean, text),
  public.f_convencao_salvar(jsonb), public.f_feriado_salvar(date, smallint, text), public.f_feriado_excluir(int) from public, anon;
grant execute on function public.f_importar_cadastro(jsonb, boolean, text), public.f_importar_extrato(jsonb, boolean, text),
  public.f_convencao_salvar(jsonb), public.f_feriado_salvar(date, smallint, text), public.f_feriado_excluir(int),
  public.f_vencimentos(smallint, smallint, int, int), public.f_cobertura_dados(), public.f_horas_previstas(int, date, date) to authenticated;
grant execute on all functions in schema public to service_role;
-- =====================================================================
-- 11_vencimento_mes_fechado.sql — Vencimento das horas por mês fechado
-- Horas feitas num mês vencem no último dia do mês em que o prazo termina,
-- sem passar do prazo legal. Ex.: acordo de 6 meses → horas de junho vencem em 30/11.
-- A convenção pode trocar para "data exata" (data do crédito + prazo).
-- Rode depois do 10. Pode rodar de novo.
-- =====================================================================

alter table public.convencoes add column if not exists vencimento text not null default 'mes_fechado';
alter table public.convencoes drop constraint if exists convencoes_vencimento_check;
alter table public.convencoes add constraint convencoes_vencimento_check check (vencimento in ('mes_fechado', 'data_exata'));

-- Data de vencimento de um crédito feito em p_data, pela regra da convenção da pessoa
create or replace function public._vencimento(p_colab int, p_data date)
returns date language sql stable security definer set search_path = '' as $$
  select case v.vencimento
    when 'data_exata' then (p_data + make_interval(months => public._prazo_meses(p_colab)))::date
    else (date_trunc('month', p_data) + make_interval(months => public._prazo_meses(p_colab)) - interval '1 day')::date
  end
  from public.colaboradores c join public.convencoes v on v.id = coalesce(c.convencao_id, (select min(id) from public.convencoes))
  where c.id = p_colab;
$$;

drop function if exists public.f_vencimentos(smallint, smallint, int, int);
create function public.f_vencimentos(p_unidade smallint default null, p_diretoria smallint default null, p_setor int default null, p_prazo_dias int default 180)
returns table (colaborador_id int, nome text, setor text, unidade text, horas numeric, ate30 numeric, ate60 numeric, ate90 numeric, ate180 numeric, primeiro_vencimento date)
language sql stable security definer set search_path = '' as $$
  with ref as (select max(fim) as hoje, max(id) as ult from public.semanas),
  escopo as (
    select c.id from public.colaboradores c
    where c.setor_id = any (public.setores_visiveis()) and c.setor_id in (select public.f_setores(p_unidade, p_diretoria, p_setor))
  ),
  com_extrato as (select distinct l.colaborador_id from public.banco_lancamentos l where l.colaborador_id in (select id from escopo)),
  reais as (
    select k.colaborador_id, public._vencimento(k.colaborador_id, k.data) as vence, k.horas as h
    from public._camadas((select hoje from ref)) k where k.colaborador_id in (select colaborador_id from com_extrato)
  ),
  b as (
    select b.colaborador_id, b.semana_id, w.fim, b.horas,
      greatest(b.horas - coalesce(lag(b.horas) over (partition by b.colaborador_id order by b.semana_id), 0), 0) as inc
    from public.banco_horas b join public.semanas w on w.id = b.semana_id
    where b.colaborador_id in (select id from escopo) and b.colaborador_id not in (select colaborador_id from com_extrato)
  ),
  saldo as (select b.colaborador_id, b.horas from b, ref where b.semana_id = ref.ult),
  camadas as (
    select b.colaborador_id, b.fim, b.inc,
      coalesce(sum(b.inc) over (partition by b.colaborador_id order by b.semana_id desc rows between unbounded preceding and 1 preceding), 0) as depois
    from b
  ),
  estimados as (
    select c.colaborador_id, public._vencimento(c.colaborador_id, c.fim) as vence, greatest(0, least(c.inc, s.horas - c.depois)) as h
    from camadas c join saldo s on s.colaborador_id = c.colaborador_id
  ),
  restante as (select * from reais union all select * from estimados)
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

-- Salvar convenção agora inclui a regra de vencimento
create or replace function public.f_convencao_salvar(p jsonb)
returns int language plpgsql security definer set search_path = '' as $$
declare v_id int := nullif(p ->> 'id', '')::int; v_venc text := coalesce(nullif(p ->> 'vencimento', ''), 'mes_fechado');
begin
  perform public._pode_importar();
  if v_venc not in ('mes_fechado', 'data_exata') then raise exception 'Regra de vencimento inválida.'; end if;
  if v_id is null then
    insert into public.convencoes (nome, sindicato, adicional_util, adicional_domingo, adicional_feriado, prazo_individual_meses, prazo_coletivo_meses, divisor_padrao, regra_descricao, regra_confirmada, vencimento, atualizado_por)
    values (trim(p ->> 'nome'), coalesce(p ->> 'sindicato', ''), (p ->> 'adicional_util')::numeric, (p ->> 'adicional_domingo')::numeric, (p ->> 'adicional_feriado')::numeric,
            (p ->> 'prazo_individual_meses')::int, (p ->> 'prazo_coletivo_meses')::int, (p ->> 'divisor_padrao')::int,
            coalesce(nullif(p ->> 'regra_descricao', ''), 'Aguardando a regra de cálculo da hora extra do cliente.'), coalesce((p ->> 'regra_confirmada')::boolean, false), v_venc, auth.uid())
    returning id into v_id;
  else
    update public.convencoes set nome = trim(p ->> 'nome'), sindicato = coalesce(p ->> 'sindicato', ''),
      adicional_util = (p ->> 'adicional_util')::numeric, adicional_domingo = (p ->> 'adicional_domingo')::numeric, adicional_feriado = (p ->> 'adicional_feriado')::numeric,
      prazo_individual_meses = (p ->> 'prazo_individual_meses')::int, prazo_coletivo_meses = (p ->> 'prazo_coletivo_meses')::int, divisor_padrao = (p ->> 'divisor_padrao')::int,
      regra_descricao = coalesce(nullif(p ->> 'regra_descricao', ''), regra_descricao), regra_confirmada = coalesce((p ->> 'regra_confirmada')::boolean, false),
      vencimento = v_venc, atualizado_por = auth.uid(), atualizado_em = now()
    where id = v_id;
  end if;
  perform public.f_recalcular_passivo(null);
  perform public.f_auditar('Regra trabalhista alterada', 'Convenção ' || (p ->> 'nome') || ' · HE ' || round((p ->> 'adicional_util')::numeric * 100) || '% / dom. '
    || round((p ->> 'adicional_domingo')::numeric * 100) || '% / fer. ' || round((p ->> 'adicional_feriado')::numeric * 100) || '% · vencimento '
    || case v_venc when 'mes_fechado' then 'por mês fechado' else 'pela data exata' end, true);
  return v_id;
end;
$$;

revoke execute on function public._vencimento(int, date) from public, anon, authenticated;
grant execute on function public.f_vencimentos(smallint, smallint, int, int), public.f_convencao_salvar(jsonb) to authenticated;
grant execute on all functions in schema public to service_role;
-- =====================================================================
-- 12_convencao_vinculos.sql — Parametrização: convenção por unidade e/ou função
-- Prioridade (da mais específica para a mais geral):
--   1. colaborador com convenção informada na planilha (exceção manual)
--   2. unidade + função   3. função (todas as unidades)   4. unidade   5. convenção padrão
-- Rode depois do 11. Pode rodar de novo.
-- =====================================================================

create table if not exists public.convencao_vinculos (
  id int generated always as identity primary key,
  convencao_id int not null references public.convencoes(id) on delete cascade,
  unidade_id smallint references public.unidades(id) on delete cascade,
  funcao text,
  criado_por uuid references auth.users(id),
  criado_em timestamptz not null default now(),
  check (unidade_id is not null or nullif(trim(funcao), '') is not null)
);
create unique index if not exists convencao_vinculos_unico on public.convencao_vinculos (coalesce(unidade_id, 0), lower(coalesce(trim(funcao), '')));
alter table public.convencao_vinculos enable row level security;
drop policy if exists "logado le vinculos" on public.convencao_vinculos;
create policy "logado le vinculos" on public.convencao_vinculos for select to authenticated using (true);
grant select on public.convencao_vinculos to authenticated;
grant all on public.convencao_vinculos to service_role;

-- Exceção manual vinda da planilha (sem ela, vale o vínculo por unidade/função)
alter table public.colaboradores add column if not exists convencao_manual boolean not null default false;
grant select (convencao_manual) on public.colaboradores to authenticated;

-- Convenção que vale para uma pessoa
create or replace function public._convencao_de(p_colab int)
returns int language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select c.convencao_id from public.colaboradores c where c.id = p_colab and c.convencao_manual and c.convencao_id is not null),
    (select v.convencao_id from public.colaboradores c join public.setores s on s.id = c.setor_id
       join public.convencao_vinculos v on (v.unidade_id is null or v.unidade_id = s.unidade_id)
        and (nullif(trim(v.funcao), '') is null or lower(trim(v.funcao)) = lower(trim(c.funcao)))
     where c.id = p_colab
     order by (v.unidade_id is not null and nullif(trim(v.funcao), '') is not null) desc,
              (nullif(trim(v.funcao), '') is not null) desc, v.id
     limit 1),
    (select min(id) from public.convencoes));
$$;

-- As regras passam a usar a convenção resolvida acima
create or replace function public._prazo_meses(p_colab int)
returns int language sql stable security definer set search_path = '' as $$
  select case c.acordo when 'coletivo' then v.prazo_coletivo_meses else v.prazo_individual_meses end
  from public.colaboradores c join public.convencoes v on v.id = public._convencao_de(c.id)
  where c.id = p_colab;
$$;

create or replace function public._adicional_dia(p_colab int, p_dia date)
returns numeric language sql stable security definer set search_path = '' as $$
  select case when public._eh_feriado(p_dia, s.unidade_id) then v.adicional_feriado
              when extract(isodow from p_dia) = 7 then v.adicional_domingo
              else v.adicional_util end
  from public.colaboradores c
  join public.setores s on s.id = c.setor_id
  join public.convencoes v on v.id = public._convencao_de(c.id)
  where c.id = p_colab;
$$;

create or replace function public._vencimento(p_colab int, p_data date)
returns date language sql stable security definer set search_path = '' as $$
  select case v.vencimento
    when 'data_exata' then (p_data + make_interval(months => public._prazo_meses(p_colab)))::date
    else (date_trunc('month', p_data) + make_interval(months => public._prazo_meses(p_colab)) - interval '1 day')::date
  end
  from public.colaboradores c join public.convencoes v on v.id = public._convencao_de(c.id)
  where c.id = p_colab;
$$;

create or replace function public.f_recalcular_passivo(p_semana smallint default null)
returns int language plpgsql security definer set search_path = '' as $$
declare v_sem smallint := coalesce(p_semana, (select max(id) from public.semanas)); v_fim date; n int;
begin
  select fim into v_fim from public.semanas where id = v_sem;
  with cam as (
    select k.colaborador_id, sum(k.horas) as h, sum(k.horas * public._adicional_dia(k.colaborador_id, k.data)) as ha
    from public._camadas(v_fim) k group by 1
  ),
  padrao as (
    select c.id, c.valor_hora, v.adicional_util from public.colaboradores c
    join public.convencoes v on v.id = public._convencao_de(c.id)
  )
  update public.banco_horas b
  set valor = round(greatest(b.horas, 0) * p.valor_hora * (1 + coalesce(cam.ha / nullif(cam.h, 0), p.adicional_util)), 2)
  from padrao p left join cam on cam.colaborador_id = p.id
  where b.semana_id = v_sem and p.id = b.colaborador_id;
  get diagnostics n = row_count;
  return n;
end;
$$;

-- Importação do cadastro: convenção em branco = segue o vínculo; preenchida = exceção manual
create or replace function public.f_importar_cadastro(p_linhas jsonb, p_gravar boolean default false, p_arquivo text default '')
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  x jsonb; i int := 0; erros jsonb := '[]'; avisos jsonb := '[]';
  v_mat text; v_setor int; v_conv int; v_esc text; v_ini date; v_adm date; v_sal numeric; v_adic numeric; v_div int; v_jd numeric;
  v_acordo text; v_sit text; v_id int; v_vh_ant numeric; n_ok int := 0; n_novos int := 0; n_atual int := 0; v_erro text;
  vistos text[] := '{}';
begin
  perform public._pode_importar();
  for x in select * from jsonb_array_elements(p_linhas) loop
    i := i + 1; v_erro := null;
    v_mat := nullif(trim(x ->> 'matricula'), '');
    begin
      if v_mat is null then raise exception 'matrícula vazia'; end if;
      if v_mat = any (vistos) then raise exception 'matrícula repetida no arquivo'; end if;
      vistos := vistos || v_mat;
      select s.id into v_setor from public.setores s join public.unidades u on u.id = s.unidade_id
        where lower(trim(s.nome)) = lower(trim(x ->> 'setor')) and lower(trim(u.nome)) = lower(trim(x ->> 'unidade'));
      if v_setor is null then raise exception 'setor "%" na unidade "%" não existe no sistema', x ->> 'setor', x ->> 'unidade'; end if;
      select id into v_id from public.colaboradores where matricula = v_mat;
      if v_id is null and (coalesce(trim(x ->> 'nome'), '') = '' or coalesce(trim(x ->> 'funcao'), '') = '') then raise exception 'colaborador novo sem nome ou função'; end if;
      v_adm := nullif(x ->> 'admissao', '')::date;
      if v_id is null and v_adm is null then raise exception 'colaborador novo sem data de admissão'; end if;
      v_sit := coalesce(nullif(trim(x ->> 'situacao'), ''), 'Ativo');
      if v_sit not in ('Ativo', 'Férias', 'Afastado', 'Desligado') then raise exception 'situação "%" inválida (use Ativo, Férias, Afastado ou Desligado)', v_sit; end if;
      v_sal := nullif(replace(x ->> 'salario_base', ',', '.'), '')::numeric;
      v_adic := coalesce(nullif(replace(x ->> 'adicionais', ',', '.'), '')::numeric, 0);
      v_div := coalesce(nullif(x ->> 'divisor', '')::int, 220);
      if v_sal is not null and v_sal <= 0 then raise exception 'salário inválido'; end if;
      if v_adic < 0 then raise exception 'adicionais negativos'; end if;
      if v_div not between 100 and 240 then raise exception 'divisor % fora do padrão (100 a 240)', v_div; end if;
      v_esc := nullif(trim(x ->> 'escala'), '');
      if v_esc is not null and v_esc not in ('5x2', '6x1', '12x36', '12x72', '24x48') then raise exception 'escala "%" inválida', v_esc; end if;
      v_ini := nullif(x ->> 'inicio_escala', '')::date;
      if v_esc in ('12x36', '12x72', '24x48') and v_ini is null then raise exception 'escala % precisa da data do 1º plantão (inicio_escala)', v_esc; end if;
      v_jd := nullif(replace(x ->> 'jornada_diaria', ',', '.'), '')::numeric;
      if v_jd is not null and v_jd not between 1 and 24 then raise exception 'jornada diária % inválida', v_jd; end if;
      v_acordo := lower(coalesce(nullif(trim(x ->> 'acordo'), ''), 'individual'));
      if v_acordo not in ('individual', 'coletivo') then raise exception 'acordo "%" inválido (individual ou coletivo)', v_acordo; end if;
      v_conv := null;
      if coalesce(trim(x ->> 'convencao'), '') <> '' then
        select id into v_conv from public.convencoes where lower(nome) = lower(trim(x ->> 'convencao'));
        if v_conv is null then avisos := avisos || jsonb_build_object('linha', i + 1, 'matricula', v_mat, 'texto', 'convenção "' || (x ->> 'convencao') || '" não cadastrada: vale a convenção da unidade/função'); end if;
      end if;
      if v_sal is null then avisos := avisos || jsonb_build_object('linha', i + 1, 'matricula', v_mat, 'texto', 'sem salário: o passivo continua com o valor-hora atual'); end if;
      if v_esc is null then avisos := avisos || jsonb_build_object('linha', i + 1, 'matricula', v_mat, 'texto', 'sem escala: horas previstas não serão recalculadas'); end if;
      if v_id is not null and v_sal is not null then
        select (r.salario_base + r.adicionais) into v_vh_ant from public.remuneracoes r where r.colaborador_id = v_id;
        if v_vh_ant is not null and abs((v_sal + v_adic) / v_vh_ant - 1) > 0.5 then
          avisos := avisos || jsonb_build_object('linha', i + 1, 'matricula', v_mat, 'texto', 'remuneração mudou mais de 50% em relação à última importação');
        end if;
      end if;
    exception when others then
      v_erro := sqlerrm;
      erros := erros || jsonb_build_object('linha', i + 1, 'matricula', coalesce(v_mat, ''), 'texto', v_erro);
    end;

    if v_erro is null then
      n_ok := n_ok + 1;
      if v_id is null then n_novos := n_novos + 1; else n_atual := n_atual + 1; end if;
      if p_gravar then
        if v_id is null then
          v_id := coalesce((select max(id) from public.colaboradores), 0) + 1;
          insert into public.colaboradores (id, matricula, nome, funcao, setor_id, valor_hora, admissao, situacao, situacao_inicio, situacao_fim, convencao_id, convencao_manual, acordo)
          values (v_id, v_mat, trim(x ->> 'nome'), trim(x ->> 'funcao'), v_setor,
                  coalesce(round((v_sal + v_adic) / v_div, 2), 1), v_adm, v_sit, nullif(x ->> 'situacao_inicio', '')::date, nullif(x ->> 'situacao_fim', '')::date,
                  v_conv, v_conv is not null, v_acordo);
        else
          update public.colaboradores set
            nome = coalesce(nullif(trim(x ->> 'nome'), ''), nome), funcao = coalesce(nullif(trim(x ->> 'funcao'), ''), funcao),
            setor_id = v_setor, admissao = coalesce(v_adm, admissao), situacao = v_sit,
            situacao_inicio = nullif(x ->> 'situacao_inicio', '')::date, situacao_fim = nullif(x ->> 'situacao_fim', '')::date,
            convencao_id = v_conv, convencao_manual = v_conv is not null, acordo = v_acordo
          where id = v_id;
        end if;
        if v_sal is not null then
          insert into public.remuneracoes (colaborador_id, salario_base, adicionais, divisor, atualizado_por)
          values (v_id, v_sal, v_adic, v_div, auth.uid())
          on conflict (colaborador_id) do update set salario_base = excluded.salario_base, adicionais = excluded.adicionais,
            divisor = excluded.divisor, atualizado_por = excluded.atualizado_por, atualizado_em = now();
        end if;
        if v_esc is not null then
          insert into public.escalas (colaborador_id, setor_id, escala, inicio_ciclo, jornada_diaria, origem, alterado_por)
          values (v_id, v_setor, v_esc, coalesce(v_ini, date_trunc('month', current_date)::date), v_jd, 'rh', auth.uid())
          on conflict (colaborador_id) do update set setor_id = excluded.setor_id, escala = excluded.escala, inicio_ciclo = excluded.inicio_ciclo,
            jornada_diaria = excluded.jornada_diaria, origem = 'rh', alterado_por = excluded.alterado_por, alterado_em = now();
        end if;
      end if;
    end if;
  end loop;

  if p_gravar and n_ok > 0 then
    perform public.f_recalcular_passivo(null);
    perform public.f_recalcular_horas_possiveis((select competencia from public.semanas order by id desc limit 1));
    insert into public.importacoes (base, arquivo, semana_id, linhas, importadas, ignoradas, usuario_id)
    values ('Cadastro de colaboradores', p_arquivo, null, i, n_ok, i - n_ok, auth.uid());
    perform public.f_auditar('Importação publicada', 'Cadastro de colaboradores · ' || coalesce(nullif(p_arquivo, ''), 'arquivo') || ' · ' || n_ok || ' linhas (' || n_novos || ' novos)', true);
  end if;
  return jsonb_build_object('total', i, 'ok', n_ok, 'novos', n_novos, 'atualizados', n_atual, 'gravado', p_gravar and n_ok > 0,
    'erros', (select coalesce(jsonb_agg(e), '[]') from (select e from jsonb_array_elements(erros) e limit 200) q),
    'avisos', (select coalesce(jsonb_agg(a), '[]') from (select a from jsonb_array_elements(avisos) a limit 200) q),
    'n_erros', jsonb_array_length(erros), 'n_avisos', jsonb_array_length(avisos));
end;
$$;

-- Vínculos (RH e Presidência)
create or replace function public.f_vinculo_salvar(p_convencao int, p_unidade smallint, p_funcao text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public._pode_importar();
  if p_unidade is null and nullif(trim(p_funcao), '') is null then raise exception 'Escolha uma unidade, uma função ou as duas.'; end if;
  if exists (select 1 from public.convencao_vinculos where coalesce(unidade_id, 0) = coalesce(p_unidade, 0) and lower(coalesce(trim(funcao), '')) = lower(coalesce(trim(p_funcao), ''))) then
    raise exception 'Já existe uma convenção vinculada a essa combinação. Remova a anterior primeiro.';
  end if;
  insert into public.convencao_vinculos (convencao_id, unidade_id, funcao, criado_por) values (p_convencao, p_unidade, nullif(trim(p_funcao), ''), auth.uid());
  perform public.f_recalcular_passivo(null);
  perform public.f_auditar('Convenção vinculada', (select nome from public.convencoes where id = p_convencao) || ' · '
    || coalesce((select nome from public.unidades where id = p_unidade), 'todas as unidades') || ' · ' || coalesce(nullif(trim(p_funcao), ''), 'todas as funções'), true);
end;
$$;

create or replace function public.f_vinculo_excluir(p_id int)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public._pode_importar();
  delete from public.convencao_vinculos where id = p_id;
  perform public.f_recalcular_passivo(null);
  perform public.f_auditar('Vínculo de convenção removido', 'vínculo ' || p_id, true);
end;
$$;

-- Quantos colaboradores (no escopo de quem consulta) cada convenção atende hoje
create or replace function public.f_convencoes_uso()
returns table (convencao_id int, colaboradores bigint, manuais bigint)
language sql stable security definer set search_path = '' as $$
  select public._convencao_de(c.id), count(*), count(*) filter (where c.convencao_manual)
  from public.colaboradores c
  where c.situacao <> 'Desligado' and c.setor_id = any (public.setores_visiveis())
  group by 1;
$$;

do $$ begin perform public.f_recalcular_passivo(s.id) from (select id from public.semanas order by id desc limit 2) s; end $$;

revoke execute on function public._convencao_de(int) from public, anon, authenticated;
revoke execute on function public.f_vinculo_salvar(int, smallint, text), public.f_vinculo_excluir(int) from public, anon;
grant execute on function public.f_vinculo_salvar(int, smallint, text), public.f_vinculo_excluir(int), public.f_convencoes_uso(),
  public.f_importar_cadastro(jsonb, boolean, text) to authenticated;
grant execute on all functions in schema public to service_role;

-- ---------------------------------------------------------------------
-- Valor da hora extra por convenção
--   percentual: valor-hora da pessoa × (1 + adicional do tipo de dia)
--   valor_fixo: R$ por hora definido na convenção (dia útil, domingo, feriado)
-- ---------------------------------------------------------------------
alter table public.convencoes add column if not exists modo_he text not null default 'percentual';
alter table public.convencoes drop constraint if exists convencoes_modo_he_check;
alter table public.convencoes add constraint convencoes_modo_he_check check (modo_he in ('percentual', 'valor_fixo'));
alter table public.convencoes add column if not exists valor_he_util numeric(10, 2) check (valor_he_util is null or valor_he_util > 0);
alter table public.convencoes add column if not exists valor_he_domingo numeric(10, 2) check (valor_he_domingo is null or valor_he_domingo > 0);
alter table public.convencoes add column if not exists valor_he_feriado numeric(10, 2) check (valor_he_feriado is null or valor_he_feriado > 0);

-- Valor em R$ de uma hora extra feita por uma pessoa num dia
create or replace function public._valor_he(p_colab int, p_dia date)
returns numeric language sql stable security definer set search_path = '' as $$
  select case when v.modo_he = 'valor_fixo' then
      coalesce(case when public._eh_feriado(p_dia, s.unidade_id) then v.valor_he_feriado
                    when extract(isodow from p_dia) = 7 then v.valor_he_domingo
                    else v.valor_he_util end,
               v.valor_he_util, c.valor_hora * (1 + public._adicional_dia(p_colab, p_dia)))
    else c.valor_hora * (1 + public._adicional_dia(p_colab, p_dia)) end
  from public.colaboradores c join public.setores s on s.id = c.setor_id
  join public.convencoes v on v.id = public._convencao_de(c.id)
  where c.id = p_colab;
$$;

-- Passivo: com extrato, cada hora em aberto vale o valor do dia em que foi feita; sem extrato, o valor de dia útil
create or replace function public.f_recalcular_passivo(p_semana smallint default null)
returns int language plpgsql security definer set search_path = '' as $$
declare v_sem smallint := coalesce(p_semana, (select max(id) from public.semanas)); v_fim date; n int;
begin
  select fim into v_fim from public.semanas where id = v_sem;
  with cam as (
    select k.colaborador_id, sum(k.horas) as h, sum(k.horas * public._valor_he(k.colaborador_id, k.data)) as hv
    from public._camadas(v_fim) k group by 1
  ),
  padrao as (
    select c.id, case when v.modo_he = 'valor_fixo' and v.valor_he_util is not null then v.valor_he_util
                      else c.valor_hora * (1 + v.adicional_util) end as vhe
    from public.colaboradores c join public.convencoes v on v.id = public._convencao_de(c.id)
  )
  update public.banco_horas b
  set valor = round(greatest(b.horas, 0) * coalesce(cam.hv / nullif(cam.h, 0), p.vhe), 2)
  from padrao p left join cam on cam.colaborador_id = p.id
  where b.semana_id = v_sem and p.id = b.colaborador_id;
  get diagnostics n = row_count;
  return n;
end;
$$;

-- Salvar convenção: adicionais, prazos, vencimento e forma de cálculo da hora extra
create or replace function public.f_convencao_salvar(p jsonb)
returns int language plpgsql security definer set search_path = '' as $$
declare
  v_id int := nullif(p ->> 'id', '')::int; v_venc text := coalesce(nullif(p ->> 'vencimento', ''), 'mes_fechado');
  v_modo text := coalesce(nullif(p ->> 'modo_he', ''), 'percentual');
  v_vu numeric := nullif(p ->> 'valor_he_util', '')::numeric; v_vd numeric := nullif(p ->> 'valor_he_domingo', '')::numeric; v_vf numeric := nullif(p ->> 'valor_he_feriado', '')::numeric;
begin
  perform public._pode_importar();
  if v_venc not in ('mes_fechado', 'data_exata') then raise exception 'Regra de vencimento inválida.'; end if;
  if v_modo not in ('percentual', 'valor_fixo') then raise exception 'Forma de cálculo inválida.'; end if;
  if v_modo = 'valor_fixo' and coalesce(v_vu, 0) <= 0 then raise exception 'Com valor fixo, informe ao menos o valor da hora extra em dia útil.'; end if;
  if v_id is null then
    insert into public.convencoes (nome, sindicato, adicional_util, adicional_domingo, adicional_feriado, prazo_individual_meses, prazo_coletivo_meses, divisor_padrao,
                                   regra_descricao, regra_confirmada, vencimento, modo_he, valor_he_util, valor_he_domingo, valor_he_feriado, atualizado_por)
    values (trim(p ->> 'nome'), coalesce(p ->> 'sindicato', ''), (p ->> 'adicional_util')::numeric, (p ->> 'adicional_domingo')::numeric, (p ->> 'adicional_feriado')::numeric,
            (p ->> 'prazo_individual_meses')::int, (p ->> 'prazo_coletivo_meses')::int, (p ->> 'divisor_padrao')::int,
            coalesce(nullif(p ->> 'regra_descricao', ''), 'Aguardando a regra de cálculo da hora extra do cliente.'), coalesce((p ->> 'regra_confirmada')::boolean, false),
            v_venc, v_modo, v_vu, v_vd, v_vf, auth.uid())
    returning id into v_id;
  else
    update public.convencoes set nome = trim(p ->> 'nome'), sindicato = coalesce(p ->> 'sindicato', ''),
      adicional_util = (p ->> 'adicional_util')::numeric, adicional_domingo = (p ->> 'adicional_domingo')::numeric, adicional_feriado = (p ->> 'adicional_feriado')::numeric,
      prazo_individual_meses = (p ->> 'prazo_individual_meses')::int, prazo_coletivo_meses = (p ->> 'prazo_coletivo_meses')::int, divisor_padrao = (p ->> 'divisor_padrao')::int,
      regra_descricao = coalesce(nullif(p ->> 'regra_descricao', ''), regra_descricao), regra_confirmada = coalesce((p ->> 'regra_confirmada')::boolean, false),
      vencimento = v_venc, modo_he = v_modo, valor_he_util = v_vu, valor_he_domingo = v_vd, valor_he_feriado = v_vf,
      atualizado_por = auth.uid(), atualizado_em = now()
    where id = v_id;
  end if;
  perform public.f_recalcular_passivo(null);
  perform public.f_auditar('Regra trabalhista alterada', 'Convenção ' || (p ->> 'nome') || ' · '
    || case v_modo when 'valor_fixo' then 'HE valor fixo R$ ' || v_vu || ' / dom. ' || coalesce(v_vd::text, '-') || ' / fer. ' || coalesce(v_vf::text, '-')
       else 'HE ' || round((p ->> 'adicional_util')::numeric * 100) || '% / dom. ' || round((p ->> 'adicional_domingo')::numeric * 100) || '% / fer. ' || round((p ->> 'adicional_feriado')::numeric * 100) || '%' end
    || ' · vencimento ' || case v_venc when 'mes_fechado' then 'por mês fechado' else 'pela data exata' end, true);
  return v_id;
end;
$$;

do $$ begin perform public.f_recalcular_passivo(s.id) from (select id from public.semanas order by id desc limit 2) s; end $$;
revoke execute on function public._valor_he(int, date) from public, anon, authenticated;
grant execute on function public.f_convencao_salvar(jsonb) to authenticated;
grant execute on all functions in schema public to service_role;
-- =====================================================================
-- 13_rever_processos.sql — Setores administrativos: rever processos e redistribuir tarefas
--   • setores.natureza: operacional ou administrativo (editável na Parametrização)
--   • decisão do tipo "processos" (o gestor monta o plano de revisão)
--   • f_topo_setores: 10 maiores bancos de cada setor (sem o limite de 1.000 linhas da API)
-- Rode depois do 12. Pode rodar de novo.
-- =====================================================================

alter table public.setores add column if not exists natureza text not null default 'operacional';
alter table public.setores drop constraint if exists setores_natureza_check;
alter table public.setores add constraint setores_natureza_check check (natureza in ('operacional', 'administrativo'));

-- Demonstração: marca os setores de escritório como administrativos (só na primeira vez)
do $$
begin
  if not exists (select 1 from public.setores where natureza = 'administrativo') then
    update public.setores set natureza = 'administrativo'
    where nome in ('Administrativo do CD', 'Atendimento ao Cliente', 'Atração e Seleção', 'Comercial', 'Controladoria',
                   'Folha e Benefícios', 'Planejamento de Transportes', 'Qualidade', 'Roteirização', 'Tecnologia');
  end if;
end $$;

-- Novo tipo de decisão
alter table public.decisoes drop constraint if exists decisoes_tipo_check;
alter table public.decisoes add constraint decisoes_tipo_check check (tipo in ('folgas', 'suspender_he', 'contratar', 'justificar', 'processos'));

-- Natureza por nome de setor (vale para o mesmo setor em todas as unidades)
create or replace function public.f_setor_natureza(p_nome text, p_natureza text)
returns int language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  perform public._pode_importar();
  if p_natureza not in ('operacional', 'administrativo') then raise exception 'Natureza inválida.'; end if;
  update public.setores set natureza = p_natureza where lower(trim(nome)) = lower(trim(p_nome));
  get diagnostics n = row_count;
  perform public.f_auditar('Natureza do setor alterada', p_nome || ' → ' || p_natureza || ' (' || n || ' unidade(s))', false);
  return n;
end;
$$;

-- 10 maiores bancos de cada setor (respeita o escopo de quem consulta)
create or replace function public.f_topo_setores(p_semana smallint, p_setores int[])
returns table (setor_id int, colaborador_id int, nome text, funcao text, horas numeric)
language sql stable security definer set search_path = '' as $$
  select x.setor_id, x.colaborador_id, x.nome, x.funcao, x.horas from (
    select b.setor_id, c.id as colaborador_id, c.nome, c.funcao, b.horas,
      row_number() over (partition by b.setor_id order by b.horas desc, c.id) as pos
    from public.banco_horas b join public.colaboradores c on c.id = b.colaborador_id
    where b.semana_id = p_semana and b.setor_id = any (p_setores) and b.setor_id = any (public.setores_visiveis()) and b.horas > 0
  ) x where x.pos <= 10
  order by x.setor_id, x.horas desc;
$$;

revoke execute on function public.f_setor_natureza(text, text) from public, anon;
grant execute on function public.f_setor_natureza(text, text), public.f_topo_setores(smallint, int[]) to authenticated;
grant execute on all functions in schema public to service_role;
-- =====================================================================
-- 14_encargos_convencao.sql — Custo calculado no banco, pela convenção de cada pessoa
--   • reflexos e encargos (DSR, férias + 1/3 e 13º, FGTS) passam a ser da convenção
--   • f_custo soma pessoa a pessoa: valor da hora extra da convenção × reflexos e encargos da convenção
--   • devolve a "conta de 1 hora" de cada convenção já calculada (a tela só exibe)
--   • a tabela regras_custo (regra única) fica só como histórico
-- Rode depois do 13. Pode rodar de novo.
-- =====================================================================

alter table public.convencoes add column if not exists reflexo_dsr numeric(5, 4) not null default 0.1667;
alter table public.convencoes add column if not exists reflexo_ferias_13 numeric(5, 4) not null default 0.1944;
alter table public.convencoes add column if not exists encargo_fgts numeric(5, 4) not null default 0.08;
alter table public.convencoes drop constraint if exists convencoes_encargos_check;
alter table public.convencoes add constraint convencoes_encargos_check
  check (reflexo_dsr between 0 and 0.5 and reflexo_ferias_13 between 0 and 0.5 and encargo_fgts between 0 and 0.2);

-- Custo do banco: cada pessoa pela sua convenção
create or replace function public.f_custo(p_semana smallint, p_unidade smallint default null, p_diretoria smallint default null, p_setor int default null)
returns jsonb language sql stable security definer set search_path = '' as $$
  with b as (
    select b.horas, b.valor, c.valor_hora, v.id as conv, v.nome as conv_nome, v.modo_he, v.adicional_util, v.valor_he_util,
      v.reflexo_dsr as dsr, v.reflexo_ferias_13 as fer, v.encargo_fgts as fgts,
      b.valor * (1 + v.reflexo_dsr) * (1 + v.reflexo_ferias_13) * (1 + v.encargo_fgts) as completo
    from public.banco_horas b
    join public.colaboradores c on c.id = b.colaborador_id
    join public.convencoes v on v.id = public._convencao_de(c.id)
    where b.semana_id = p_semana and b.horas > 0 and b.setor_id = any (public.setores_visiveis())
      and b.setor_id in (select public.f_setores(p_unidade, p_diretoria, p_setor))
  ),
  pc as (
    select conv, conv_nome, modo_he, adicional_util, valor_he_util, dsr, fer, fgts, count(*) as pessoas, sum(horas) as horas,
      sum(horas * valor_hora) / nullif(sum(horas), 0) as vh, sum(valor) / nullif(sum(horas), 0) as vhe,
      sum(valor) as so_adicional, sum(completo) as completo
    from b group by 1, 2, 3, 4, 5, 6, 7, 8
  )
  select jsonb_build_object(
    'horas', coalesce((select sum(horas) from b), 0),
    'valor_hora_medio', round(coalesce((select sum(horas * valor_hora) / nullif(sum(horas), 0) from b), 0), 2),
    'so_adicional', round(coalesce((select sum(valor) from b), 0), 2),
    'completo', round(coalesce((select sum(completo) from b), 0), 2),
    'convencoes', coalesce((select jsonb_agg(jsonb_build_object(
        'id', conv, 'nome', conv_nome, 'pessoas', pessoas, 'horas', round(horas, 2), 'modo_he', modo_he,
        'adicional_util', adicional_util, 'valor_he_util', valor_he_util, 'dsr', dsr, 'ferias_13', fer, 'fgts', fgts,
        'so_adicional', round(so_adicional, 2), 'completo', round(completo, 2),
        'passos', jsonb_build_array(
          jsonb_build_object('rotulo', 'Valor-hora médio (salário + adicionais ÷ divisor)', 'valor', round(vh, 2)),
          jsonb_build_object('rotulo', case when modo_he = 'valor_fixo' then 'Hora extra pelo valor fixo da convenção' else 'Hora extra com os adicionais da convenção' end, 'valor', round(vhe, 2)),
          jsonb_build_object('rotulo', '× (1 + DSR ' || replace(trim_scale(round(dsr * 100, 2))::text, '.', ',') || '%)', 'valor', round(vhe * (1 + dsr), 2)),
          jsonb_build_object('rotulo', '× (1 + férias + 1/3 e 13º ' || replace(trim_scale(round(fer * 100, 2))::text, '.', ',') || '%)', 'valor', round(vhe * (1 + dsr) * (1 + fer), 2)),
          jsonb_build_object('rotulo', '× (1 + FGTS ' || replace(trim_scale(round(fgts * 100, 2))::text, '.', ',') || '%)', 'valor', round(vhe * (1 + dsr) * (1 + fer) * (1 + fgts), 2))
        )) order by completo desc) from pc), '[]'));
$$;

create or replace function public.f_convencao_salvar(p jsonb)
returns int language plpgsql security definer set search_path = '' as $$
declare
  v_id int := nullif(p ->> 'id', '')::int; v_venc text := coalesce(nullif(p ->> 'vencimento', ''), 'mes_fechado');
  v_modo text := coalesce(nullif(p ->> 'modo_he', ''), 'percentual');
  v_vu numeric := nullif(p ->> 'valor_he_util', '')::numeric; v_vd numeric := nullif(p ->> 'valor_he_domingo', '')::numeric; v_vf numeric := nullif(p ->> 'valor_he_feriado', '')::numeric;
  v_dsr numeric := coalesce(nullif(p ->> 'reflexo_dsr', '')::numeric, 0.1667); v_fer numeric := coalesce(nullif(p ->> 'reflexo_ferias_13', '')::numeric, 0.1944);
  v_fgts numeric := coalesce(nullif(p ->> 'encargo_fgts', '')::numeric, 0.08);
begin
  perform public._pode_importar();
  if v_venc not in ('mes_fechado', 'data_exata') then raise exception 'Regra de vencimento inválida.'; end if;
  if v_modo not in ('percentual', 'valor_fixo') then raise exception 'Forma de cálculo inválida.'; end if;
  if v_modo = 'valor_fixo' and coalesce(v_vu, 0) <= 0 then raise exception 'Com valor fixo, informe ao menos o valor da hora extra em dia útil.'; end if;
  if v_id is null then
    insert into public.convencoes (nome, sindicato, adicional_util, adicional_domingo, adicional_feriado, prazo_individual_meses, prazo_coletivo_meses, divisor_padrao,
                                   regra_descricao, regra_confirmada, vencimento, modo_he, valor_he_util, valor_he_domingo, valor_he_feriado,
                                   reflexo_dsr, reflexo_ferias_13, encargo_fgts, atualizado_por)
    values (trim(p ->> 'nome'), coalesce(p ->> 'sindicato', ''), (p ->> 'adicional_util')::numeric, (p ->> 'adicional_domingo')::numeric, (p ->> 'adicional_feriado')::numeric,
            (p ->> 'prazo_individual_meses')::int, (p ->> 'prazo_coletivo_meses')::int, (p ->> 'divisor_padrao')::int,
            coalesce(nullif(p ->> 'regra_descricao', ''), 'Aguardando a regra de cálculo da hora extra do cliente.'), coalesce((p ->> 'regra_confirmada')::boolean, false),
            v_venc, v_modo, v_vu, v_vd, v_vf, v_dsr, v_fer, v_fgts, auth.uid())
    returning id into v_id;
  else
    update public.convencoes set nome = trim(p ->> 'nome'), sindicato = coalesce(p ->> 'sindicato', ''),
      adicional_util = (p ->> 'adicional_util')::numeric, adicional_domingo = (p ->> 'adicional_domingo')::numeric, adicional_feriado = (p ->> 'adicional_feriado')::numeric,
      prazo_individual_meses = (p ->> 'prazo_individual_meses')::int, prazo_coletivo_meses = (p ->> 'prazo_coletivo_meses')::int, divisor_padrao = (p ->> 'divisor_padrao')::int,
      regra_descricao = coalesce(nullif(p ->> 'regra_descricao', ''), regra_descricao), regra_confirmada = coalesce((p ->> 'regra_confirmada')::boolean, false),
      vencimento = v_venc, modo_he = v_modo, valor_he_util = v_vu, valor_he_domingo = v_vd, valor_he_feriado = v_vf,
      reflexo_dsr = v_dsr, reflexo_ferias_13 = v_fer, encargo_fgts = v_fgts,
      atualizado_por = auth.uid(), atualizado_em = now()
    where id = v_id;
  end if;
  perform public.f_recalcular_passivo(null);
  perform public.f_auditar('Regra trabalhista alterada', 'Convenção ' || (p ->> 'nome') || ' · '
    || case v_modo when 'valor_fixo' then 'HE valor fixo R$ ' || v_vu || ' / dom. ' || coalesce(v_vd::text, '-') || ' / fer. ' || coalesce(v_vf::text, '-')
       else 'HE ' || round((p ->> 'adicional_util')::numeric * 100) || '% / dom. ' || round((p ->> 'adicional_domingo')::numeric * 100) || '% / fer. ' || round((p ->> 'adicional_feriado')::numeric * 100) || '%' end
    || ' · DSR ' || round(v_dsr * 100, 2) || '% / férias e 13º ' || round(v_fer * 100, 2) || '% / FGTS ' || round(v_fgts * 100, 2) || '%'
    || ' · vencimento ' || case v_venc when 'mes_fechado' then 'por mês fechado' else 'pela data exata' end, true);
  return v_id;
end;
$$;


revoke execute on function public.f_regra_custo_salvar(date, numeric, numeric, numeric, numeric, text) from authenticated;
grant execute on function public.f_custo(smallint, smallint, smallint, int), public.f_convencao_salvar(jsonb) to authenticated;
grant execute on all functions in schema public to service_role;
-- =====================================================================
-- 15_banco_com_cadastro.sql — O arquivo do banco de horas também atualiza o cadastro
-- O relatório do sistema de ponto já traz filial, função, escala e salário-hora de cada pessoa.
-- Colunas aceitas por linha (só matrícula e saldo são obrigatórias):
--   matricula, horas, nome, filial, setor, funcao, escala, valor_hora
--   • filial = nome da unidade no sistema; setor = nome do setor (se não vier, mantém o setor atual,
--     ou o setor de mesmo nome na nova filial quando a pessoa mudou de filial)
--   • valor_hora: o valor-hora passa a ser o do arquivo (mantém os adicionais e o divisor cadastrados)
--   • escala: 5x2, 6x1, 12x36, 12x72 ou 24x48 (aceita 12X36, "12 x 36")
--   • matrícula nova com nome, função e setor identificável → colaborador criado (admissão = início do período)
--   • período de apuração livre: o cliente escolhe as datas; repetir as mesmas datas substitui a importação
--   • histórico: cada importação guarda o período e o resumo do que mudou
-- Rode depois do 14. Pode rodar de novo.
-- =====================================================================

alter table public.importacoes add column if not exists detalhe jsonb not null default '{}';

-- Os dados de demonstração do extrato (10_dados_reais) saem: o vencimento passa a ser apurado pelo histórico de saldos importados
delete from public.banco_lancamentos where arquivo = 'demonstração';

create or replace function public.f_importar_banco(p_inicio date, p_fim date, p_arquivo text, p_linhas jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_sem smallint; v_novo boolean := false; n_ok int; n_tot int := 0; v_sem_cad text[] := '{}'; avisos jsonb := '[]';
  x jsonb; v_mat text; v_id int; v_set int; v_set_atual int; v_uni smallint; v_uni_atual smallint; v_nome_set text;
  v_funcao text; v_nome text; v_esc text; v_vh numeric; n_novos int := 0; n_cad int := 0; n_esc int := 0; n_sal int := 0; v_mudou boolean;
  v_linhas jsonb := '[]'; v_msg text;
begin
  if coalesce(public.meu_papel() not in ('rh', 'mestre'), true) and not public.is_admin() then raise exception 'Apenas RH ou administradores importam dados.'; end if;
  -- Período de apuração livre (definido pelo cliente). Mesmo período de novo = substitui a importação anterior.
  if p_inicio is null or p_fim is null or p_fim < p_inicio then raise exception 'Informe o período de apuração (data inicial e final).'; end if;
  if p_fim - p_inicio > 92 then raise exception 'Período de apuração de até 3 meses por arquivo.'; end if;
  if p_fim > current_date then raise exception 'O período não pode terminar no futuro.'; end if;
  select id into v_sem from public.semanas where inicio = p_inicio and fim = p_fim;
  if v_sem is null then
    select 'Esse período se sobrepõe ao já importado de ' || to_char(inicio, 'DD/MM/YYYY') || ' a ' || to_char(fim, 'DD/MM/YYYY')
           || '. Use exatamente as mesmas datas para substituir, ou um período que não se sobreponha.' into v_msg
      from public.semanas where daterange(inicio, fim, '[]') && daterange(p_inicio, p_fim, '[]') order by id limit 1;
    if v_msg is not null then raise exception '%', v_msg; end if;
    if p_inicio < (select max(fim) from public.semanas) then
      raise exception 'Períodos anteriores ao último importado (%) ainda não podem ser incluídos. Importe do mais antigo para o mais recente.', to_char((select max(fim) from public.semanas), 'DD/MM/YYYY');
    end if;
    v_sem := coalesce((select max(id) + 1 from public.semanas), 1); v_novo := true;
    insert into public.semanas (id, inicio, fim, competencia, rotulo)
    values (v_sem, p_inicio, p_fim, date_trunc('month', p_fim)::date,
            case when extract(year from p_inicio) = extract(year from current_date) then to_char(p_inicio, 'DD/MM') || ' a ' || to_char(p_fim, 'DD/MM')
                 else to_char(p_inicio, 'DD/MM/YY') || ' a ' || to_char(p_fim, 'DD/MM/YY') end);
    insert into public.quadro (semana_id, funcao, setor_id, limite, ocupado) select v_sem, funcao, setor_id, limite, ocupado from public.quadro where semana_id = v_sem - 1;
    insert into public.metas (competencia, unidade_id, meta_reducao, meta_ibh)
      select date_trunc('month', p_fim)::date, unidade_id, meta_reducao, meta_ibh from public.metas where competencia = (select competencia from public.semanas where id = v_sem - 1)
      on conflict do nothing;
  end if;

  -- 1. Cadastro vindo do próprio arquivo
  for x in select * from jsonb_array_elements(p_linhas) loop
    n_tot := n_tot + 1;
    v_mat := nullif(trim(x ->> 'matricula'), '');
    if v_mat is null or (x ->> 'horas') is null then continue; end if;
    v_nome := nullif(trim(x ->> 'nome'), ''); v_funcao := nullif(trim(x ->> 'funcao'), '');
    v_vh := nullif(replace(x ->> 'valor_hora', ',', '.'), '')::numeric;
    v_esc := nullif(lower(regexp_replace(coalesce(x ->> 'escala', ''), '\s', '', 'g')), '');
    v_id := null; v_set_atual := null; v_uni_atual := null; v_set := null; v_uni := null; v_mudou := false;
    select c.id, c.setor_id, s.unidade_id, s.nome into v_id, v_set_atual, v_uni_atual, v_nome_set
      from public.colaboradores c join public.setores s on s.id = c.setor_id where c.matricula = v_mat;

    -- Filial e setor
    if coalesce(trim(x ->> 'filial'), '') <> '' then
      select id into v_uni from public.unidades where lower(trim(nome)) = lower(trim(x ->> 'filial'));
      if v_uni is null then avisos := avisos || jsonb_build_object('matricula', v_mat, 'texto', 'filial "' || (x ->> 'filial') || '" não cadastrada no sistema: mantida a atual'); end if;
    end if;
    if coalesce(trim(x ->> 'setor'), '') <> '' then
      select id into v_set from public.setores where lower(trim(nome)) = lower(trim(x ->> 'setor')) and unidade_id = coalesce(v_uni, v_uni_atual);
      if v_set is null and v_uni is null and v_uni_atual is null then
        select min(id) into v_set from public.setores where lower(trim(nome)) = lower(trim(x ->> 'setor')) having count(*) = 1;
      end if;
      if v_set is null then avisos := avisos || jsonb_build_object('matricula', v_mat, 'texto', 'setor "' || (x ->> 'setor') || '" não encontrado na filial: mantido o atual'); end if;
    elsif v_uni is not null and v_id is not null and v_uni <> v_uni_atual then
      select id into v_set from public.setores where unidade_id = v_uni and lower(trim(nome)) = lower(trim(v_nome_set));
      if v_set is null then avisos := avisos || jsonb_build_object('matricula', v_mat, 'texto', 'mudou de filial, mas o setor "' || v_nome_set || '" não existe lá: informe o setor'); end if;
    end if;

    if v_id is null then
      if v_nome is null or v_funcao is null or v_set is null then
        v_sem_cad := v_sem_cad || v_mat;
        continue;
      end if;
      v_id := coalesce((select max(id) from public.colaboradores), 0) + 1;
      insert into public.colaboradores (id, matricula, nome, funcao, setor_id, valor_hora, admissao, situacao)
      values (v_id, v_mat, v_nome, v_funcao, v_set, coalesce(v_vh, 1), p_inicio, 'Ativo');
      v_set_atual := v_set; n_novos := n_novos + 1;
      avisos := avisos || jsonb_build_object('matricula', v_mat, 'texto', 'colaborador novo criado (' || v_nome || '): confira a data de admissão no cadastro');
    else
      update public.colaboradores c set nome = coalesce(v_nome, c.nome), funcao = coalesce(v_funcao, c.funcao), setor_id = coalesce(v_set, c.setor_id)
      where c.id = v_id and (c.nome is distinct from coalesce(v_nome, c.nome) or c.funcao is distinct from coalesce(v_funcao, c.funcao) or c.setor_id is distinct from coalesce(v_set, c.setor_id));
      if found then n_cad := n_cad + 1; end if;
      v_set_atual := coalesce(v_set, v_set_atual);
    end if;

    -- Salário-hora: mantém adicionais e divisor; o salário-base é ajustado para chegar ao valor-hora do arquivo
    if v_vh is not null then
      if v_vh <= 0 or v_vh > 1000 then
        avisos := avisos || jsonb_build_object('matricula', v_mat, 'texto', 'salário-hora ' || v_vh || ' fora do padrão: ignorado');
      else
        insert into public.remuneracoes as r (colaborador_id, salario_base, adicionais, divisor, atualizado_por)
        values (v_id, round(v_vh * 220, 2), 0, 220, auth.uid())
        on conflict (colaborador_id) do update
          set salario_base = greatest(round(v_vh * r.divisor - r.adicionais, 2), 0.01),
              adicionais = case when round(v_vh * r.divisor - r.adicionais, 2) > 0 then r.adicionais else 0 end,
              atualizado_por = auth.uid(), atualizado_em = now()
          where abs((r.salario_base + r.adicionais) / r.divisor - v_vh) >= 0.005;
        if found then n_sal := n_sal + 1; end if;
      end if;
    end if;

    -- Escala
    if v_esc is not null then
      if v_esc not in ('5x2', '6x1', '12x36', '12x72', '24x48') then
        avisos := avisos || jsonb_build_object('matricula', v_mat, 'texto', 'escala "' || (x ->> 'escala') || '" não reconhecida: mantida a atual');
      else
        insert into public.escalas as e (colaborador_id, setor_id, escala, inicio_ciclo, origem, alterado_por)
        values (v_id, v_set_atual, v_esc, p_inicio, 'rh', auth.uid())
        on conflict (colaborador_id) do update set escala = excluded.escala, setor_id = excluded.setor_id, origem = 'rh', alterado_por = auth.uid(), alterado_em = now()
          where e.escala is distinct from excluded.escala or e.setor_id is distinct from excluded.setor_id;
        if found then n_esc := n_esc + 1; end if;
      end if;
    end if;
    v_linhas := v_linhas || jsonb_build_object('colaborador_id', v_id, 'horas', (x ->> 'horas')::numeric);
  end loop;

  -- 2. Saldo do período (reimportação do mesmo período substitui tudo)
  if not v_novo then delete from public.banco_horas where semana_id = v_sem; end if;
  insert into public.banco_horas (semana_id, colaborador_id, setor_id, horas, valor)
  select v_sem, c.id, c.setor_id, round((l ->> 'horas')::numeric, 2), round((l ->> 'horas')::numeric * c.valor_hora * 1.5, 2)
  from jsonb_array_elements(v_linhas) l join public.colaboradores c on c.id = (l ->> 'colaborador_id')::int
  on conflict (semana_id, colaborador_id) do update set horas = excluded.horas, valor = excluded.valor, setor_id = excluded.setor_id;
  get diagnostics n_ok = row_count;

  if n_esc > 0 then perform public.f_recalcular_horas_possiveis(date_trunc('month', p_fim)::date); end if;
  -- O gatilho da importação recalcula o passivo com o valor-hora e a convenção de cada pessoa
  insert into public.importacoes (base, arquivo, semana_id, linhas, importadas, ignoradas, usuario_id, detalhe)
  values ('Banco de horas', p_arquivo, v_sem, n_tot, n_ok, n_tot - n_ok, auth.uid(),
          jsonb_build_object('inicio', p_inicio, 'fim', p_fim, 'substituiu', not v_novo, 'novos', n_novos, 'cadastro_alterado', n_cad,
                             'salarios', n_sal, 'escalas', n_esc, 'sem_cadastro', coalesce(array_length(v_sem_cad, 1), 0)));
  perform public.f_auditar('Importação publicada', 'Banco de horas · ' || p_arquivo || ' · ' || n_ok || ' linhas · período ' || to_char(p_inicio, 'DD/MM/YYYY') || ' a ' || to_char(p_fim, 'DD/MM/YYYY')
    || ' · cadastro: ' || n_novos || ' novos, ' || n_cad || ' alterados, ' || n_sal || ' salários-hora, ' || n_esc || ' escalas', true);
  return jsonb_build_object('semana', v_sem, 'nova', v_novo, 'importadas', n_ok, 'ignoradas', n_tot - n_ok,
    'sem_cadastro', coalesce(to_jsonb(v_sem_cad[1:10]), '[]'::jsonb), 'n_sem_cadastro', coalesce(array_length(v_sem_cad, 1), 0),
    'novos', n_novos, 'cadastro_alterado', n_cad, 'salarios', n_sal, 'escalas', n_esc,
    'avisos', (select coalesce(jsonb_agg(a), '[]') from (select a from jsonb_array_elements(avisos) a limit 100) q), 'n_avisos', jsonb_array_length(avisos));
end;
$$;

grant execute on function public.f_importar_banco(date, date, text, jsonb) to authenticated;
grant execute on all functions in schema public to service_role;

do $$ begin perform public.f_recalcular_passivo(s.id) from (select id from public.semanas order by id desc limit 2) s; end $$;
-- =====================================================================
-- 16_plano_processos.sql — Plano de revisão de processos preenchido pelo gestor
-- Decisões do tipo "processos": em vez de só aceitar, o gestor envia um plano com
--   diagnóstico (roteiro de 6 pontos), ações (o quê, tipo, responsável, prazo, horas/mês),
--   redistribuição de tarefas, apoio necessário, meta e data de reavaliação.
-- Depois do envio, o gestor atualiza o andamento das ações e a Presidência acompanha.
-- Rode depois do 15. Pode rodar de novo.
-- =====================================================================

alter table public.decisoes add column if not exists plano_processos jsonb;

create or replace function public.f_decisao_plano(p_id uuid, p_plano jsonb, p_enviar boolean default false)
returns text language plpgsql security definer set search_path = '' as $$
declare
  d public.decisoes; v_novo jsonb; v_validar boolean; n_diag int; n_ver int; n_acoes int; n_ok int; n_feitas int; v_meta numeric;
begin
  select * into d from public.decisoes where id = p_id for update;
  if d.id is null then raise exception 'Decisão não encontrada.'; end if;
  if d.tipo <> 'processos' then raise exception 'Esta decisão não é de revisão de processos.'; end if;
  if not public._eh_gestor_de(d.setor_id) then raise exception 'Você não é gestor deste setor.'; end if;
  if d.status not in ('aguardando', 'execucao') then raise exception 'O plano só pode ser editado enquanto a decisão aguarda resposta ou está em execução.'; end if;

  v_validar := p_enviar or d.status = 'execucao';
  select count(*), count(*) filter (where (i ->> 'verificado')::boolean) into n_diag, n_ver from jsonb_array_elements(coalesce(p_plano -> 'diagnostico', '[]')) i;
  select count(*), count(*) filter (where coalesce(trim(a ->> 'o_que'), '') <> '' and coalesce(trim(a ->> 'responsavel'), '') <> '' and coalesce(a ->> 'prazo', '') <> ''),
         count(*) filter (where a ->> 'status' = 'feito')
    into n_acoes, n_ok, n_feitas from jsonb_array_elements(coalesce(p_plano -> 'acoes', '[]')) a;
  v_meta := nullif(p_plano ->> 'meta_pct', '')::numeric;

  if v_validar then
    if n_ver < 6 then raise exception 'Passe pelos 6 pontos do diagnóstico antes de enviar (% de 6 verificados).', n_ver; end if;
    if n_ok = 0 then raise exception 'Inclua ao menos uma ação com o que fazer, responsável e prazo.'; end if;
    if n_ok < n_acoes then raise exception 'Toda ação precisa de o que fazer, responsável e prazo.'; end if;
    if coalesce(v_meta, 0) <= 0 or v_meta > 100 then raise exception 'Informe a meta de redução do banco (1 a 100%%).'; end if;
    if coalesce(p_plano ->> 'reavaliacao', '') = '' then raise exception 'Informe a data de reavaliação.'; end if;
  end if;

  v_novo := p_plano || jsonb_build_object('atualizado_em', now(),
    'enviado_em', coalesce(d.plano_processos -> 'enviado_em', case when p_enviar then to_jsonb(now()) else 'null'::jsonb end));
  update public.decisoes set plano_processos = v_novo where id = p_id;

  if p_enviar and d.status = 'aguardando' then
    update public.decisoes set status = 'execucao', respondido_em = now(), meta_reducao = round(v_meta / 100, 4),
      resposta = 'Plano de revisão enviado: ' || n_acoes || ' ações, meta −' || trim_scale(v_meta) || '% até ' || to_char((p_plano ->> 'reavaliacao')::date, 'DD/MM')
    where id = p_id;
    perform public._evento(p_id, 'plano enviado', n_acoes || ' ações · meta −' || trim_scale(v_meta) || '% · reavaliação ' || to_char((p_plano ->> 'reavaliacao')::date, 'DD/MM'));
    perform public._notificar(d.criado_por, 'Plano de revisão recebido', d.titulo, '/decisoes/' || p_id);
    return 'execucao';
  elsif d.status = 'execucao' then
    perform public._evento(p_id, 'plano atualizado', n_feitas || ' de ' || n_acoes || ' ações concluídas');
    if n_feitas = n_acoes and n_acoes > 0 then
      perform public._notificar(d.criado_por, 'Plano de revisão concluído pelo gestor', d.titulo || ' · todas as ações feitas', '/decisoes/' || p_id);
    end if;
  end if;
  return d.status;
end;
$$;

revoke execute on function public.f_decisao_plano(uuid, jsonb, boolean) from public, anon;
grant execute on function public.f_decisao_plano(uuid, jsonb, boolean) to authenticated;
grant execute on all functions in schema public to service_role;
-- =====================================================================
-- 17_desempenho.sql — Vencimentos e custo rápidos
-- A convenção, o prazo e a regra de vencimento são resolvidos uma vez por colaborador
-- (antes: uma vez por semana do histórico, o que passava do tempo limite da API).
-- Rode depois do 16. Pode rodar de novo.
-- =====================================================================

-- Regra de cada colaborador do escopo (convenção, prazo e forma de vencimento)
create or replace function public._regras_colab(p_ids int[])
returns table (colaborador_id int, convencao_id int, prazo int, vencimento text)
language sql stable security definer set search_path = '' as $$
  with c as (
    select c.id, c.funcao, c.acordo, c.convencao_id, c.convencao_manual, s.unidade_id
    from public.colaboradores c join public.setores s on s.id = c.setor_id where c.id = any (p_ids)
  ),
  r as (
    select c.id, c.acordo, coalesce(
      case when c.convencao_manual then c.convencao_id end,
      (select v.convencao_id from public.convencao_vinculos v
        where (v.unidade_id is null or v.unidade_id = c.unidade_id)
          and (nullif(trim(v.funcao), '') is null or lower(trim(v.funcao)) = lower(trim(c.funcao)))
        order by (v.unidade_id is not null and nullif(trim(v.funcao), '') is not null) desc, (nullif(trim(v.funcao), '') is not null) desc, v.id
        limit 1),
      (select min(id) from public.convencoes)) as conv
    from c
  )
  select r.id, r.conv, case r.acordo when 'coletivo' then v.prazo_coletivo_meses else v.prazo_individual_meses end, v.vencimento
  from r join public.convencoes v on v.id = r.conv;
$$;

drop function if exists public.f_vencimentos(smallint, smallint, int, int);
create function public.f_vencimentos(p_unidade smallint default null, p_diretoria smallint default null, p_setor int default null, p_prazo_dias int default 180)
returns table (colaborador_id int, nome text, setor text, unidade text, horas numeric, ate30 numeric, ate60 numeric, ate90 numeric, ate180 numeric, primeiro_vencimento date)
language sql stable security definer set search_path = '' as $$
  with ref as (select max(fim) as hoje, max(id) as ult from public.semanas),
  escopo as (
    select array_agg(c.id) as ids from public.colaboradores c
    where c.setor_id = any (public.setores_visiveis()) and c.setor_id in (select public.f_setores(p_unidade, p_diretoria, p_setor))
  ),
  regra as (select * from public._regras_colab((select ids from escopo))),
  com_extrato as (select distinct l.colaborador_id from public.banco_lancamentos l where l.colaborador_id = any ((select ids from escopo)::int[])),
  reais as (
    select k.colaborador_id, k.data as d, k.horas as h
    from public._camadas((select hoje from ref)) k where k.colaborador_id in (select colaborador_id from com_extrato)
  ),
  b as (
    select b.colaborador_id, b.semana_id, w.fim, b.horas,
      greatest(b.horas - coalesce(lag(b.horas) over (partition by b.colaborador_id order by b.semana_id), 0), 0) as inc
    from public.banco_horas b join public.semanas w on w.id = b.semana_id
    where b.colaborador_id = any ((select ids from escopo)::int[]) and b.colaborador_id not in (select colaborador_id from com_extrato)
  ),
  saldo as (select b.colaborador_id, b.horas from b, ref where b.semana_id = ref.ult),
  camadas as (
    select b.colaborador_id, b.fim, b.inc,
      coalesce(sum(b.inc) over (partition by b.colaborador_id order by b.semana_id desc rows between unbounded preceding and 1 preceding), 0) as depois
    from b
  ),
  estimados as (
    select c.colaborador_id, c.fim as d, greatest(0, least(c.inc, s.horas - c.depois)) as h
    from camadas c join saldo s on s.colaborador_id = c.colaborador_id
  ),
  restante as (
    select x.colaborador_id, x.h,
      case g.vencimento when 'data_exata' then (x.d + make_interval(months => g.prazo))::date
           else (date_trunc('month', x.d) + make_interval(months => g.prazo) - interval '1 day')::date end as vence
    from (select * from reais union all select * from estimados) x join regra g on g.colaborador_id = x.colaborador_id
    where x.h > 0
  )
  select r.colaborador_id, col.nome, st.nome, u.nome, round(sum(r.h), 2),
    round(sum(r.h) filter (where r.vence - ref.hoje <= 30), 2), round(sum(r.h) filter (where r.vence - ref.hoje between 31 and 60), 2),
    round(sum(r.h) filter (where r.vence - ref.hoje between 61 and 90), 2), round(sum(r.h) filter (where r.vence - ref.hoje between 91 and 180), 2),
    min(r.vence)
  from restante r cross join ref
  join public.colaboradores col on col.id = r.colaborador_id
  join public.setores st on st.id = col.setor_id join public.unidades u on u.id = st.unidade_id
  group by r.colaborador_id, col.nome, st.nome, u.nome
  order by 6 desc nulls last, 5 desc;
$$;

-- Custo: mesma ideia (convenção resolvida uma vez por colaborador)
create or replace function public.f_custo(p_semana smallint, p_unidade smallint default null, p_diretoria smallint default null, p_setor int default null)
returns jsonb language sql stable security definer set search_path = '' as $$
  with bb as (
    select b.colaborador_id, b.horas, b.valor from public.banco_horas b
    where b.semana_id = p_semana and b.horas > 0 and b.setor_id = any (public.setores_visiveis())
      and b.setor_id in (select public.f_setores(p_unidade, p_diretoria, p_setor))
  ),
  g as (select * from public._regras_colab((select array_agg(colaborador_id) from bb))),
  b as (
    select bb.horas, bb.valor, c.valor_hora, v.id as conv, v.nome as conv_nome, v.modo_he, v.adicional_util, v.valor_he_util,
      v.reflexo_dsr as dsr, v.reflexo_ferias_13 as fer, v.encargo_fgts as fgts,
      bb.valor * (1 + v.reflexo_dsr) * (1 + v.reflexo_ferias_13) * (1 + v.encargo_fgts) as completo
    from bb join public.colaboradores c on c.id = bb.colaborador_id
    join g on g.colaborador_id = bb.colaborador_id join public.convencoes v on v.id = g.convencao_id
  ),
  pc as (
    select conv, conv_nome, modo_he, adicional_util, valor_he_util, dsr, fer, fgts, count(*) as pessoas, sum(horas) as horas,
      sum(horas * valor_hora) / nullif(sum(horas), 0) as vh, sum(valor) / nullif(sum(horas), 0) as vhe,
      sum(valor) as so_adicional, sum(completo) as completo
    from b group by 1, 2, 3, 4, 5, 6, 7, 8
  )
  select jsonb_build_object(
    'horas', coalesce((select sum(horas) from b), 0),
    'valor_hora_medio', round(coalesce((select sum(horas * valor_hora) / nullif(sum(horas), 0) from b), 0), 2),
    'so_adicional', round(coalesce((select sum(valor) from b), 0), 2),
    'completo', round(coalesce((select sum(completo) from b), 0), 2),
    'convencoes', coalesce((select jsonb_agg(jsonb_build_object(
        'id', conv, 'nome', conv_nome, 'pessoas', pessoas, 'horas', round(horas, 2), 'modo_he', modo_he,
        'adicional_util', adicional_util, 'valor_he_util', valor_he_util, 'dsr', dsr, 'ferias_13', fer, 'fgts', fgts,
        'so_adicional', round(so_adicional, 2), 'completo', round(completo, 2),
        'passos', jsonb_build_array(
          jsonb_build_object('rotulo', 'Valor-hora médio (salário + adicionais ÷ divisor)', 'valor', round(vh, 2)),
          jsonb_build_object('rotulo', case when modo_he = 'valor_fixo' then 'Hora extra pelo valor fixo da convenção' else 'Hora extra com os adicionais da convenção' end, 'valor', round(vhe, 2)),
          jsonb_build_object('rotulo', '× (1 + DSR ' || replace(trim_scale(round(dsr * 100, 2))::text, '.', ',') || '%)', 'valor', round(vhe * (1 + dsr), 2)),
          jsonb_build_object('rotulo', '× (1 + férias + 1/3 e 13º ' || replace(trim_scale(round(fer * 100, 2))::text, '.', ',') || '%)', 'valor', round(vhe * (1 + dsr) * (1 + fer), 2)),
          jsonb_build_object('rotulo', '× (1 + FGTS ' || replace(trim_scale(round(fgts * 100, 2))::text, '.', ',') || '%)', 'valor', round(vhe * (1 + dsr) * (1 + fer) * (1 + fgts), 2))
        )) order by completo desc) from pc), '[]'));
$$;

-- Passivo: valor da hora extra padrão por colaborador resolvido em lote
create or replace function public.f_recalcular_passivo(p_semana smallint default null)
returns int language plpgsql security definer set search_path = '' as $$
declare v_sem smallint := coalesce(p_semana, (select max(id) from public.semanas)); v_fim date; n int;
begin
  select fim into v_fim from public.semanas where id = v_sem;
  with ids as (select array_agg(colaborador_id) as a from public.banco_horas where semana_id = v_sem),
  g as (select * from public._regras_colab((select a from ids))),
  cam as (
    select k.colaborador_id, sum(k.horas) as h, sum(k.horas * public._valor_he(k.colaborador_id, k.data)) as hv
    from public._camadas(v_fim) k group by 1
  ),
  padrao as (
    select c.id, case when v.modo_he = 'valor_fixo' and v.valor_he_util is not null then v.valor_he_util
                      else c.valor_hora * (1 + v.adicional_util) end as vhe
    from public.colaboradores c join g on g.colaborador_id = c.id join public.convencoes v on v.id = g.convencao_id
  )
  update public.banco_horas b
  set valor = round(greatest(b.horas, 0) * coalesce(cam.hv / nullif(cam.h, 0), p.vhe), 2)
  from padrao p left join cam on cam.colaborador_id = p.id
  where b.semana_id = v_sem and p.id = b.colaborador_id;
  get diagnostics n = row_count;
  return n;
end;
$$;

revoke execute on function public._regras_colab(int[]) from public, anon, authenticated;
grant execute on function public.f_vencimentos(smallint, smallint, int, int), public.f_custo(smallint, smallint, smallint, int) to authenticated;
grant execute on all functions in schema public to service_role;
-- =====================================================================
-- 18_importacoes_pessoal.sql — Quadro, turnover, horas extras (FOPAG e rescisão) e absenteísmo
-- Todas com período de apuração escolhido pelo cliente. A competência é o mês da data final.
-- Cada arquivo traz a base completa da competência e substitui a importação anterior dela.
--   he_folha / he_rescisao : matricula (ou filial + setor), horas, valor
--   absenteismo            : matricula (ou filial + setor), horas, tipo (atestado, falta, outros), data
--   turnover               : matricula, movimento (admissão/desligamento), data, motivo, filial, setor
--   quadro                 : filial, setor, funcao, limite, ocupado (vazio = conta os ativos do cadastro)
-- Rode depois do 17. Pode rodar de novo.
-- =====================================================================

create table if not exists public.absenteismo (
  competencia date not null,
  setor_id int not null references public.setores(id),
  tipo text not null check (tipo in ('atestado', 'falta', 'outros')),
  horas numeric(10, 2) not null check (horas >= 0),
  ocorrencias int not null default 0,
  primary key (competencia, setor_id, tipo)
);
alter table public.absenteismo enable row level security;
drop policy if exists "escopo absenteismo" on public.absenteismo;
create policy "escopo absenteismo" on public.absenteismo for select to authenticated using (setor_id = any ((select public.setores_visiveis())::int[]));
grant select on public.absenteismo to authenticated;
grant all on public.absenteismo to service_role;

-- Demonstração: 2% a 4% das horas possíveis de cada setor (só na primeira vez)
do $$
begin
  if not exists (select 1 from public.absenteismo) then
    insert into public.absenteismo (competencia, setor_id, tipo, horas, ocorrencias)
    select h.competencia, h.setor_id, t.tipo, round(h.horas * (0.02 + (h.setor_id % 7) * 0.003) * t.peso, 2), greatest(1, round(h.horas * 0.0015 * t.peso))::int
    from public.horas_possiveis h
    cross join (values ('atestado', 0.55), ('falta', 0.30), ('outros', 0.15)) as t(tipo, peso);
  end if;
end $$;

-- Absenteísmo do escopo na competência mais recente com dados (até a competência da semana)
create or replace function public.f_absenteismo(p_semana smallint, p_unidade smallint default null, p_diretoria smallint default null, p_setor int default null)
returns jsonb language sql stable security definer set search_path = '' as $$
  with s as (select id from public.setores where id = any (public.setores_visiveis()) and id in (select public.f_setores(p_unidade, p_diretoria, p_setor))),
  c as (select max(a.competencia) as comp from public.absenteismo a where a.setor_id in (select id from s)
        and a.competencia <= (select competencia from public.semanas where id = p_semana)),
  a as (select tipo, sum(horas) as h, sum(ocorrencias) as n from public.absenteismo where competencia = (select comp from c) and setor_id in (select id from s) group by 1),
  hp as (select sum(horas) as h from public.horas_possiveis where competencia = (select comp from c) and setor_id in (select id from s))
  select jsonb_build_object(
    'competencia', (select comp from c),
    'horas', coalesce((select sum(h) from a), 0),
    'atestado', coalesce((select h from a where tipo = 'atestado'), 0),
    'falta', coalesce((select h from a where tipo = 'falta'), 0),
    'outros', coalesce((select h from a where tipo = 'outros'), 0),
    'ocorrencias', coalesce((select sum(n) from a), 0),
    'horas_possiveis', coalesce((select h from hp), 0),
    'pct', coalesce((select sum(h) from a) / nullif((select h from hp), 0), 0));
$$;

-- Importação das bases de pessoal (p_gravar = false só confere)
create or replace function public.f_importar_pessoal(p_base text, p_inicio date, p_fim date, p_arquivo text, p_linhas jsonb, p_gravar boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_comp date; x jsonb; i int := 0; erros jsonb := '[]'; avisos jsonb := '[]'; ok jsonb := '[]'; v_erro text;
  v_mat text; v_col int; v_set int; v_uni smallint; v_h numeric; v_v numeric; v_tipo text; v_lim int; v_ocu int; v_data date;
  v_semanas smallint[]; n_ok int := 0; v_resumo jsonb := '{}'; v_rotulo text;
begin
  perform public._pode_importar();
  if p_base not in ('he_folha', 'he_rescisao', 'absenteismo', 'turnover', 'quadro') then raise exception 'Base de importação inválida.'; end if;
  if p_inicio is null or p_fim is null or p_fim < p_inicio then raise exception 'Informe o período de apuração (data inicial e final).'; end if;
  if p_fim - p_inicio > 92 then raise exception 'Período de apuração de até 3 meses por arquivo.'; end if;
  if p_fim > current_date then raise exception 'O período não pode terminar no futuro.'; end if;
  v_comp := date_trunc('month', p_fim)::date;
  v_rotulo := case p_base when 'he_folha' then 'Horas extras · folha (FOPAG)' when 'he_rescisao' then 'Horas extras · rescisão'
                          when 'absenteismo' then 'Absenteísmo' when 'turnover' then 'Turnover' else 'Quadro: limite × real' end;
  if p_base = 'quadro' then
    select array_agg(id) into v_semanas from public.semanas where fim between p_inicio and p_fim;
    if v_semanas is null then raise exception 'Nenhum período do banco de horas termina entre essas datas. Importe o banco do período antes do quadro.'; end if;
  end if;

  for x in select * from jsonb_array_elements(p_linhas) loop
    i := i + 1; v_erro := null; v_col := null; v_set := null; v_uni := null;
    v_mat := nullif(trim(x ->> 'matricula'), '');
    begin
      -- Setor: pela matrícula (cadastro) ou por filial + setor
      if v_mat is not null and p_base <> 'quadro' then
        select id, setor_id into v_col, v_set from public.colaboradores where matricula = v_mat;
      end if;
      if v_set is null and coalesce(trim(x ->> 'setor'), '') <> '' then
        if coalesce(trim(x ->> 'filial'), '') <> '' then
          select id into v_uni from public.unidades where lower(trim(nome)) = lower(trim(x ->> 'filial'));
          if v_uni is null then raise exception 'filial "%" não cadastrada', x ->> 'filial'; end if;
          select id into v_set from public.setores where unidade_id = v_uni and lower(trim(nome)) = lower(trim(x ->> 'setor'));
        else
          select min(id) into v_set from public.setores where lower(trim(nome)) = lower(trim(x ->> 'setor')) having count(*) = 1;
        end if;
        if v_set is null then raise exception 'setor "%" não encontrado%', x ->> 'setor', case when v_uni is null then ' (informe a filial)' else ' na filial' end; end if;
      end if;
      if v_set is null then
        raise exception '%', case when v_mat is not null and p_base <> 'quadro' then 'matrícula ' || v_mat || ' não cadastrada (informe filial e setor)' else 'informe filial e setor' end;
      end if;

      if p_base in ('he_folha', 'he_rescisao') then
        v_h := nullif(replace(x ->> 'horas', ',', '.'), '')::numeric; v_v := coalesce(nullif(replace(x ->> 'valor', ',', '.'), '')::numeric, 0);
        if v_h is null or v_h < 0 then raise exception 'horas inválidas'; end if;
        if v_v < 0 then raise exception 'valor negativo'; end if;
        if v_h > 0 and v_v = 0 then avisos := avisos || jsonb_build_object('linha', i + 1, 'texto', 'horas sem valor em R$'); end if;
        ok := ok || jsonb_build_object('setor', v_set, 'horas', v_h, 'valor', v_v);
      elsif p_base = 'absenteismo' then
        v_h := nullif(replace(x ->> 'horas', ',', '.'), '')::numeric;
        if v_h is null or v_h <= 0 then raise exception 'horas de ausência inválidas'; end if;
        if v_h > 220 then raise exception 'ausência de % h numa linha: fora do padrão', v_h; end if;
        v_tipo := lower(coalesce(x ->> 'tipo', ''));
        v_tipo := case when v_tipo like '%atest%' or v_tipo like '%medic%' or v_tipo like '%cid%' then 'atestado'
                       when v_tipo like '%falt%' or v_tipo like '%injust%' or v_tipo like '%atras%' then 'falta' else 'outros' end;
        ok := ok || jsonb_build_object('setor', v_set, 'horas', v_h, 'tipo', v_tipo);
      elsif p_base = 'turnover' then
        v_tipo := lower(coalesce(x ->> 'movimento', ''));
        v_tipo := case when v_tipo like 'adm%' or v_tipo like '%entrada%' or v_tipo like '%contrat%' then 'admissao'
                       when v_tipo like '%deslig%' or v_tipo like '%demiss%' or v_tipo like '%saida%' or v_tipo like '%saída%' or v_tipo like '%rescis%' then 'desligamento' end;
        if v_tipo is null then raise exception 'movimento "%" não reconhecido (use admissão ou desligamento)', x ->> 'movimento'; end if;
        v_data := nullif(x ->> 'data', '')::date;
        if v_data is not null and (v_data < p_inicio or v_data > p_fim) then avisos := avisos || jsonb_build_object('linha', i + 1, 'texto', 'data fora do período de apuração'); end if;
        ok := ok || jsonb_build_object('setor', v_set, 'colaborador', v_col, 'tipo', v_tipo, 'data', v_data, 'motivo', lower(coalesce(x ->> 'motivo', '')));
      else -- quadro
        if coalesce(trim(x ->> 'funcao'), '') = '' then raise exception 'função vazia'; end if;
        v_lim := nullif(x ->> 'limite', '')::numeric::int;
        if v_lim is null or v_lim < 0 then raise exception 'limite inválido'; end if;
        v_ocu := nullif(x ->> 'ocupado', '')::numeric::int;
        if v_ocu is not null and v_ocu < 0 then raise exception 'ocupado inválido'; end if;
        ok := ok || jsonb_build_object('setor', v_set, 'funcao', trim(x ->> 'funcao'), 'limite', v_lim, 'ocupado', v_ocu);
      end if;
    exception when others then
      v_erro := sqlerrm; erros := erros || jsonb_build_object('linha', i + 1, 'texto', v_erro);
    end;
    if v_erro is null then n_ok := n_ok + 1; end if;
  end loop;

  if p_gravar and n_ok > 0 then
    if p_base in ('he_folha', 'he_rescisao') then
      delete from public.horas_extras where competencia = v_comp and tipo = case p_base when 'he_folha' then 'folha' else 'rescisao' end;
      insert into public.horas_extras (competencia, setor_id, tipo, horas, valor)
      select v_comp, (o ->> 'setor')::int, case p_base when 'he_folha' then 'folha' else 'rescisao' end, sum((o ->> 'horas')::numeric), sum((o ->> 'valor')::numeric)
      from jsonb_array_elements(ok) o group by 2;
      select jsonb_build_object('horas', round(sum((o ->> 'horas')::numeric), 2), 'valor', round(sum((o ->> 'valor')::numeric), 2)) into v_resumo from jsonb_array_elements(ok) o;
    elsif p_base = 'absenteismo' then
      delete from public.absenteismo where competencia = v_comp;
      insert into public.absenteismo (competencia, setor_id, tipo, horas, ocorrencias)
      select v_comp, (o ->> 'setor')::int, o ->> 'tipo', sum((o ->> 'horas')::numeric), count(*) from jsonb_array_elements(ok) o group by 2, 3;
      select jsonb_build_object('horas', round(sum((o ->> 'horas')::numeric), 2), 'ocorrencias', count(*)) into v_resumo from jsonb_array_elements(ok) o;
    elsif p_base = 'turnover' then
      -- Desligados do cadastro saem do quadro ativo
      update public.colaboradores c set situacao = 'Desligado', situacao_inicio = coalesce((o ->> 'data')::date, p_fim), situacao_fim = null
      from jsonb_array_elements(ok) o where o ->> 'tipo' = 'desligamento' and c.id = (o ->> 'colaborador')::int and c.situacao <> 'Desligado';
      delete from public.turnover where competencia = v_comp;
      insert into public.turnover (competencia, setor_id, hc, admissoes, desligamentos, aumento_quadro, reducao_quadro)
      select v_comp, s.id,
        (select count(*) from public.colaboradores c where c.setor_id = s.id and c.situacao <> 'Desligado'),
        count(*) filter (where o ->> 'tipo' = 'admissao'), count(*) filter (where o ->> 'tipo' = 'desligamento'),
        count(*) filter (where o ->> 'tipo' = 'admissao' and o ->> 'motivo' like '%aument%'),
        count(*) filter (where o ->> 'tipo' = 'desligamento' and (o ->> 'motivo' like '%redu%' or o ->> 'motivo' like '%extin%'))
      from public.setores s left join jsonb_array_elements(ok) o on (o ->> 'setor')::int = s.id
      group by s.id
      having (select count(*) from public.colaboradores c where c.setor_id = s.id and c.situacao <> 'Desligado') > 0 or count(o) > 0;
      select jsonb_build_object('admissoes', count(*) filter (where o ->> 'tipo' = 'admissao'), 'desligamentos', count(*) filter (where o ->> 'tipo' = 'desligamento')) into v_resumo from jsonb_array_elements(ok) o;
    else
      delete from public.quadro q where q.semana_id = any (v_semanas) and q.setor_id in (select (o ->> 'setor')::int from jsonb_array_elements(ok) o);
      insert into public.quadro (semana_id, funcao, setor_id, limite, ocupado)
      select w, o.funcao, o.setor, o.limite,
        coalesce(o.ocupado, (select count(*) from public.colaboradores c where c.setor_id = o.setor and lower(trim(c.funcao)) = lower(o.funcao) and c.situacao <> 'Desligado'))::int
      from unnest(v_semanas) w
      cross join (select (j ->> 'setor')::int as setor, j ->> 'funcao' as funcao, sum((j ->> 'limite')::int)::int as limite,
                         sum(nullif(j ->> 'ocupado', '')::int)::int as ocupado
                  from jsonb_array_elements(ok) j group by 1, 2) o;
      select jsonb_build_object('funcoes', count(*), 'limite', sum((o ->> 'limite')::int), 'periodos', array_length(v_semanas, 1)) into v_resumo from jsonb_array_elements(ok) o;
    end if;
    insert into public.importacoes (base, arquivo, semana_id, linhas, importadas, ignoradas, usuario_id, detalhe)
    values (v_rotulo, p_arquivo, null, i, n_ok, i - n_ok, auth.uid(), jsonb_build_object('inicio', p_inicio, 'fim', p_fim, 'competencia', v_comp, 'base', p_base) || v_resumo);
    perform public.f_auditar('Importação publicada', v_rotulo || ' · ' || coalesce(nullif(p_arquivo, ''), 'arquivo') || ' · ' || n_ok || ' linhas · '
      || to_char(p_inicio, 'DD/MM/YYYY') || ' a ' || to_char(p_fim, 'DD/MM/YYYY'), true);
  end if;

  return jsonb_build_object('total', i, 'ok', n_ok, 'gravado', p_gravar and n_ok > 0, 'competencia', v_comp, 'resumo', v_resumo,
    'erros', (select coalesce(jsonb_agg(e), '[]') from (select e from jsonb_array_elements(erros) e limit 200) q),
    'avisos', (select coalesce(jsonb_agg(a), '[]') from (select a from jsonb_array_elements(avisos) a limit 200) q),
    'n_erros', jsonb_array_length(erros), 'n_avisos', jsonb_array_length(avisos));
end;
$$;

revoke execute on function public.f_importar_pessoal(text, date, date, text, jsonb, boolean) from public, anon;
grant execute on function public.f_importar_pessoal(text, date, date, text, jsonb, boolean), public.f_absenteismo(smallint, smallint, smallint, int) to authenticated;
grant execute on all functions in schema public to service_role;
-- =====================================================================
-- 19_ferias.sql — Importação de férias e afastamentos
-- Colunas: matricula, inicio, fim, tipo (Férias, Licença, Afastamento INSS…)
--   • guarda os períodos (inclusive férias programadas no futuro)
--   • preenche as férias de cada período do banco que se sobrepõe (card "Férias na semana", matriz)
--   • atualiza a situação no cadastro de quem está fora hoje (horas previstas da escala descontam)
--   • novos períodos do banco já nascem com as férias programadas
-- O arquivo traz tudo o que ocorre no período de apuração e substitui o que havia nele.
-- Rode depois do 18. Pode rodar de novo.
-- =====================================================================

create table if not exists public.ferias_periodos (
  id bigint generated always as identity primary key,
  colaborador_id int not null references public.colaboradores(id) on delete cascade,
  inicio date not null,
  fim date not null check (fim >= inicio),
  tipo text not null check (tipo in ('ferias', 'afastamento')),
  arquivo text not null default '',
  criado_em timestamptz not null default now()
);
create index if not exists ferias_periodos_idx on public.ferias_periodos (colaborador_id, inicio);
alter table public.ferias_periodos enable row level security;
drop policy if exists "escopo ferias periodos" on public.ferias_periodos;
create policy "escopo ferias periodos" on public.ferias_periodos for select to authenticated
  using (exists (select 1 from public.colaboradores c where c.id = colaborador_id and c.setor_id = any ((select public.setores_visiveis())::int[])));
grant select on public.ferias_periodos to authenticated;
grant all on public.ferias_periodos to service_role;

-- Período novo do banco já recebe as férias programadas
create or replace function public._semana_ferias()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.ferias (semana_id, colaborador_id, setor_id)
  select distinct new.id, f.colaborador_id, c.setor_id
  from public.ferias_periodos f join public.colaboradores c on c.id = f.colaborador_id
  where f.tipo = 'ferias' and daterange(f.inicio, f.fim, '[]') && daterange(new.inicio, new.fim, '[]')
  on conflict do nothing;
  return null;
end;
$$;
drop trigger if exists semana_ferias on public.semanas;
create trigger semana_ferias after insert on public.semanas for each row execute function public._semana_ferias();

create or replace function public.f_importar_ferias(p_inicio date, p_fim date, p_arquivo text, p_linhas jsonb, p_gravar boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  x jsonb; i int := 0; erros jsonb := '[]'; avisos jsonb := '[]'; ok jsonb := '[]'; v_erro text;
  v_mat text; v_col int; v_ini date; v_fim date; v_tipo text; n_ok int := 0; v_resumo jsonb := '{}';
begin
  perform public._pode_importar();
  if p_inicio is null or p_fim is null or p_fim < p_inicio then raise exception 'Informe o período de apuração (data inicial e final).'; end if;
  if p_fim - p_inicio > 400 then raise exception 'Período de até 13 meses por arquivo.'; end if;

  for x in select * from jsonb_array_elements(p_linhas) loop
    i := i + 1; v_erro := null; v_col := null;
    v_mat := nullif(trim(x ->> 'matricula'), '');
    begin
      if v_mat is null then raise exception 'matrícula vazia'; end if;
      select id into v_col from public.colaboradores where matricula = v_mat;
      if v_col is null then raise exception 'matrícula % não cadastrada', v_mat; end if;
      v_ini := nullif(x ->> 'inicio', '')::date; v_fim := nullif(x ->> 'fim', '')::date;
      if v_ini is null or v_fim is null then raise exception 'informe início e fim'; end if;
      if v_fim < v_ini then raise exception 'fim antes do início'; end if;
      if v_fim - v_ini > 365 then raise exception 'período de % dias fora do padrão', v_fim - v_ini + 1; end if;
      v_tipo := translate(lower(coalesce(x ->> 'tipo', '')), 'áàâãéêíóôõúç', 'aaaaeeiooouc');
      v_tipo := case when v_tipo = '' or v_tipo like '%feri%' then 'ferias' else 'afastamento' end;
      if v_fim < p_inicio or v_ini > p_fim then avisos := avisos || jsonb_build_object('linha', i + 1, 'texto', 'fora do período de apuração: será gravado assim mesmo'); end if;
      if v_tipo = 'ferias' and v_fim - v_ini + 1 > 30 then avisos := avisos || jsonb_build_object('linha', i + 1, 'texto', 'férias com mais de 30 dias'); end if;
      ok := ok || jsonb_build_object('colaborador', v_col, 'inicio', v_ini, 'fim', v_fim, 'tipo', v_tipo);
    exception when others then
      v_erro := sqlerrm; erros := erros || jsonb_build_object('linha', i + 1, 'texto', v_erro);
    end;
    if v_erro is null then n_ok := n_ok + 1; end if;
  end loop;

  if p_gravar and n_ok > 0 then
    -- Substitui o que havia no período de apuração
    delete from public.ferias_periodos where daterange(inicio, fim, '[]') && daterange(p_inicio, p_fim, '[]');
    insert into public.ferias_periodos (colaborador_id, inicio, fim, tipo, arquivo)
    select (o ->> 'colaborador')::int, (o ->> 'inicio')::date, (o ->> 'fim')::date, o ->> 'tipo', p_arquivo from jsonb_array_elements(ok) o;

    -- Férias por período do banco (os que se sobrepõem ao período de apuração)
    delete from public.ferias f using public.semanas w where f.semana_id = w.id and daterange(w.inicio, w.fim, '[]') && daterange(p_inicio, p_fim, '[]');
    insert into public.ferias (semana_id, colaborador_id, setor_id)
    select distinct w.id, f.colaborador_id, c.setor_id
    from public.semanas w join public.ferias_periodos f on daterange(f.inicio, f.fim, '[]') && daterange(w.inicio, w.fim, '[]')
    join public.colaboradores c on c.id = f.colaborador_id
    where f.tipo = 'ferias' and daterange(w.inicio, w.fim, '[]') && daterange(p_inicio, p_fim, '[]')
    on conflict do nothing;

    -- Situação no cadastro: quem está fora hoje; quem voltou fica ativo
    update public.colaboradores c set situacao = 'Ativo', situacao_inicio = null, situacao_fim = null
    where c.situacao in ('Férias', 'Afastado') and c.situacao_fim is not null and c.situacao_fim < current_date;
    update public.colaboradores c set situacao = case f.tipo when 'ferias' then 'Férias' else 'Afastado' end, situacao_inicio = f.inicio, situacao_fim = f.fim
    from public.ferias_periodos f
    where f.colaborador_id = c.id and current_date between f.inicio and f.fim and c.situacao <> 'Desligado';

    select jsonb_build_object('ferias', count(*) filter (where o ->> 'tipo' = 'ferias'), 'afastamentos', count(*) filter (where o ->> 'tipo' = 'afastamento'),
                              'pessoas', count(distinct o ->> 'colaborador')) into v_resumo from jsonb_array_elements(ok) o;
    insert into public.importacoes (base, arquivo, semana_id, linhas, importadas, ignoradas, usuario_id, detalhe)
    values ('Férias e afastamentos', p_arquivo, null, i, n_ok, i - n_ok, auth.uid(), jsonb_build_object('inicio', p_inicio, 'fim', p_fim, 'base', 'ferias') || v_resumo);
    perform public.f_auditar('Importação publicada', 'Férias e afastamentos · ' || coalesce(nullif(p_arquivo, ''), 'arquivo') || ' · ' || n_ok || ' linhas · '
      || to_char(p_inicio, 'DD/MM/YYYY') || ' a ' || to_char(p_fim, 'DD/MM/YYYY'), true);
  end if;

  return jsonb_build_object('total', i, 'ok', n_ok, 'gravado', p_gravar and n_ok > 0, 'competencia', date_trunc('month', p_fim)::date, 'resumo', v_resumo,
    'erros', (select coalesce(jsonb_agg(e), '[]') from (select e from jsonb_array_elements(erros) e limit 200) q),
    'avisos', (select coalesce(jsonb_agg(a), '[]') from (select a from jsonb_array_elements(avisos) a limit 200) q),
    'n_erros', jsonb_array_length(erros), 'n_avisos', jsonb_array_length(avisos));
end;
$$;

revoke execute on function public._semana_ferias() from public, anon, authenticated;
revoke execute on function public.f_importar_ferias(date, date, text, jsonb, boolean) from public, anon;
grant execute on function public.f_importar_ferias(date, date, text, jsonb, boolean) to authenticated;
grant execute on all functions in schema public to service_role;
-- =====================================================================
-- 20_plano_completo.sql — Plano de revisão mais completo
-- O envio passa a exigir: definição do problema e impacto, espinha de peixe (6M) com ao menos
-- 3 causas e 1 principal, e a causa raiz (5 porquês). Ações no formato 5W2H.
-- Rode depois do 19. Pode rodar de novo.
-- =====================================================================

create or replace function public.f_decisao_plano(p_id uuid, p_plano jsonb, p_enviar boolean default false)
returns text language plpgsql security definer set search_path = '' as $$
declare
  d public.decisoes; v_novo jsonb; v_validar boolean; n_diag int; n_ver int; n_acoes int; n_ok int; n_feitas int; v_meta numeric; n_causas int; n_princ int;
begin
  select * into d from public.decisoes where id = p_id for update;
  if d.id is null then raise exception 'Decisão não encontrada.'; end if;
  if d.tipo <> 'processos' then raise exception 'Esta decisão não é de revisão de processos.'; end if;
  if not public._eh_gestor_de(d.setor_id) then raise exception 'Você não é gestor deste setor.'; end if;
  if d.status not in ('aguardando', 'execucao') then raise exception 'O plano só pode ser editado enquanto a decisão aguarda resposta ou está em execução.'; end if;

  v_validar := p_enviar or d.status = 'execucao';
  select count(*), count(*) filter (where (i ->> 'verificado')::boolean) into n_diag, n_ver from jsonb_array_elements(coalesce(p_plano -> 'diagnostico', '[]')) i;
  select count(*), count(*) filter (where coalesce(trim(a ->> 'o_que'), '') <> '' and coalesce(trim(a ->> 'responsavel'), '') <> '' and coalesce(a ->> 'prazo', '') <> ''),
         count(*) filter (where a ->> 'status' = 'feito')
    into n_acoes, n_ok, n_feitas from jsonb_array_elements(coalesce(p_plano -> 'acoes', '[]')) a;
  v_meta := nullif(p_plano ->> 'meta_pct', '')::numeric;
  select count(*), count(*) filter (where (c ->> 'principal')::boolean) into n_causas, n_princ
    from jsonb_each(coalesce(p_plano -> 'ishikawa', '{}')) cat, jsonb_array_elements(cat.value) c;

  if v_validar then
    if coalesce(trim(p_plano #>> '{problema,descricao}'), '') = '' or coalesce(trim(p_plano #>> '{problema,impacto}'), '') = '' then
      raise exception 'Descreva o problema e o impacto (etapa 1).'; end if;
    if n_ver < 6 then raise exception 'Passe pelos 6 pontos do diagnóstico antes de enviar (% de 6 verificados).', n_ver; end if;
    if n_causas < 3 then raise exception 'Liste ao menos 3 causas na espinha de peixe (% até agora).', n_causas; end if;
    if n_princ = 0 then raise exception 'Marque com ★ ao menos uma causa principal na espinha de peixe.'; end if;
    if coalesce(trim(p_plano ->> 'causa_raiz'), '') = '' then raise exception 'Defina a causa raiz (etapa 4).'; end if;
    if n_ok = 0 then raise exception 'Inclua ao menos uma ação com o que fazer, responsável e prazo.'; end if;
    if n_ok < n_acoes then raise exception 'Toda ação precisa de o que fazer, responsável e prazo.'; end if;
    if coalesce(v_meta, 0) <= 0 or v_meta > 100 then raise exception 'Informe a meta de redução do banco (1 a 100%%).'; end if;
    if coalesce(p_plano ->> 'reavaliacao', '') = '' then raise exception 'Informe a data de reavaliação.'; end if;
  end if;

  v_novo := p_plano || jsonb_build_object('atualizado_em', now(),
    'enviado_em', coalesce(d.plano_processos -> 'enviado_em', case when p_enviar then to_jsonb(now()) else 'null'::jsonb end));
  update public.decisoes set plano_processos = v_novo where id = p_id;

  if p_enviar and d.status = 'aguardando' then
    update public.decisoes set status = 'execucao', respondido_em = now(), meta_reducao = round(v_meta / 100, 4),
      resposta = 'Plano de revisão enviado: ' || n_acoes || ' ações, meta −' || trim_scale(v_meta) || '% até ' || to_char((p_plano ->> 'reavaliacao')::date, 'DD/MM')
    where id = p_id;
    perform public._evento(p_id, 'plano enviado', n_acoes || ' ações · meta −' || trim_scale(v_meta) || '% · reavaliação ' || to_char((p_plano ->> 'reavaliacao')::date, 'DD/MM'));
    perform public._notificar(d.criado_por, 'Plano de revisão recebido', d.titulo, '/decisoes/' || p_id);
    return 'execucao';
  elsif d.status = 'execucao' then
    perform public._evento(p_id, 'plano atualizado', n_feitas || ' de ' || n_acoes || ' ações concluídas');
    if n_feitas = n_acoes and n_acoes > 0 then
      perform public._notificar(d.criado_por, 'Plano de revisão concluído pelo gestor', d.titulo || ' · todas as ações feitas', '/decisoes/' || p_id);
    end if;
  end if;
  return d.status;
end;
$$;

revoke execute on function public.f_decisao_plano(uuid, jsonb, boolean) from public, anon;
grant execute on function public.f_decisao_plano(uuid, jsonb, boolean) to authenticated;
grant execute on all functions in schema public to service_role;
-- =====================================================================
-- 21_cenarios_compensacao.sql — Base do simulador "compensar todos com até X horas"
-- Devolve o saldo e o passivo de cada pessoa do escopo (sem nomes) e o setor,
-- para o navegador calcular qualquer limite de horas na hora.
-- Rode depois do 20. Pode rodar de novo.
-- =====================================================================

create or replace function public.f_distribuicao_banco(p_semana smallint, p_unidade smallint default null, p_diretoria smallint default null, p_setor int default null)
returns jsonb language sql stable security definer set search_path = '' as $$
  with b as (
    select b.horas, b.valor, b.setor_id from public.banco_horas b
    where b.semana_id = p_semana and b.horas > 0 and b.setor_id = any (public.setores_visiveis())
      and b.setor_id in (select public.f_setores(p_unidade, p_diretoria, p_setor))
  ),
  s as (select distinct b.setor_id, st.nome || ' · ' || u.nome as nome from b join public.setores st on st.id = b.setor_id join public.unidades u on u.id = st.unidade_id),
  idx as (select setor_id, nome, (row_number() over (order by nome) - 1)::int as i from s)
  select jsonb_build_object(
    'setores', coalesce((select jsonb_agg(nome order by i) from idx), '[]'),
    'pessoas', coalesce((select jsonb_agg(jsonb_build_array(round(b.horas, 2), round(b.valor, 2), idx.i) order by b.horas) from b join idx using (setor_id)), '[]'),
    'total_pessoas', (select count(*) from public.banco_horas x where x.semana_id = p_semana and x.setor_id = any (public.setores_visiveis())
                      and x.setor_id in (select public.f_setores(p_unidade, p_diretoria, p_setor))));
$$;

grant execute on function public.f_distribuicao_banco(smallint, smallint, smallint, int) to authenticated;
grant execute on all functions in schema public to service_role;
-- =====================================================================
-- 22_plano_simplificado.sql — Plano de revisão em 3 passos
-- O gestor responde a espinha de peixe (com nota GUT), os cinco porquês a partir da causa
-- de maior nota e monta o plano de ação. Redistribuição exige de quem sai e quem assume.
-- Deixam de ser obrigatórios: definição do problema e checklist de 6 pontos.
-- Rode depois do 21. Pode rodar de novo.
-- =====================================================================

create or replace function public.f_decisao_plano(p_id uuid, p_plano jsonb, p_enviar boolean default false)
returns text language plpgsql security definer set search_path = '' as $$
declare
  d public.decisoes; v_novo jsonb; v_validar boolean; n_diag int; n_ver int; n_acoes int; n_ok int; n_feitas int; v_meta numeric; n_causas int; n_princ int; n_red int;
begin
  select * into d from public.decisoes where id = p_id for update;
  if d.id is null then raise exception 'Decisão não encontrada.'; end if;
  if d.tipo <> 'processos' then raise exception 'Esta decisão não é de revisão de processos.'; end if;
  if not public._eh_gestor_de(d.setor_id) then raise exception 'Você não é gestor deste setor.'; end if;
  if d.status not in ('aguardando', 'execucao') then raise exception 'O plano só pode ser editado enquanto a decisão aguarda resposta ou está em execução.'; end if;

  v_validar := p_enviar or d.status = 'execucao';
  select count(*), count(*) filter (where (i ->> 'verificado')::boolean) into n_diag, n_ver from jsonb_array_elements(coalesce(p_plano -> 'diagnostico', '[]')) i;
  select count(*), count(*) filter (where coalesce(trim(a ->> 'o_que'), '') <> '' and coalesce(trim(a ->> 'responsavel'), '') <> '' and coalesce(a ->> 'prazo', '') <> ''),
         count(*) filter (where a ->> 'status' = 'feito')
    into n_acoes, n_ok, n_feitas from jsonb_array_elements(coalesce(p_plano -> 'acoes', '[]')) a;
  v_meta := nullif(p_plano ->> 'meta_pct', '')::numeric;
  select count(*) into n_red from jsonb_array_elements(coalesce(p_plano -> 'acoes', '[]')) a
    where a ->> 'tipo' = 'Redistribuir tarefa' and (a -> 'de' is null or a -> 'de' = 'null' or a -> 'para' is null or a -> 'para' = 'null');
  select count(*), count(*) filter (where (c ->> 'principal')::boolean) into n_causas, n_princ
    from jsonb_each(coalesce(p_plano -> 'ishikawa', '{}')) cat, jsonb_array_elements(cat.value) c;

  if v_validar then
    if n_causas < 3 then raise exception 'Liste ao menos 3 causas na espinha de peixe (% até agora).', n_causas; end if;
    if coalesce(trim(p_plano ->> 'causa_raiz'), '') = '' then raise exception 'Defina a causa raiz nos cinco porquês (etapa 2).'; end if;
    if n_red > 0 then raise exception 'Nas ações de redistribuição, escolha de quem sai a tarefa e quem assume.'; end if;
    if n_ok = 0 then raise exception 'Inclua ao menos uma ação com o que fazer, responsável e prazo.'; end if;
    if n_ok < n_acoes then raise exception 'Toda ação precisa de o que fazer, responsável e prazo.'; end if;
    if coalesce(v_meta, 0) <= 0 or v_meta > 100 then raise exception 'Informe a meta de redução do banco (1 a 100%%).'; end if;
    if coalesce(p_plano ->> 'reavaliacao', '') = '' then raise exception 'Informe a data de reavaliação.'; end if;
  end if;

  v_novo := p_plano || jsonb_build_object('atualizado_em', now(),
    'enviado_em', coalesce(d.plano_processos -> 'enviado_em', case when p_enviar then to_jsonb(now()) else 'null'::jsonb end));
  update public.decisoes set plano_processos = v_novo where id = p_id;

  if p_enviar and d.status = 'aguardando' then
    update public.decisoes set status = 'execucao', respondido_em = now(), meta_reducao = round(v_meta / 100, 4),
      resposta = 'Plano de revisão enviado: ' || n_acoes || ' ações, meta −' || trim_scale(v_meta) || '% até ' || to_char((p_plano ->> 'reavaliacao')::date, 'DD/MM')
    where id = p_id;
    perform public._evento(p_id, 'plano enviado', n_acoes || ' ações · meta −' || trim_scale(v_meta) || '% · reavaliação ' || to_char((p_plano ->> 'reavaliacao')::date, 'DD/MM'));
    perform public._notificar(d.criado_por, 'Plano de revisão recebido', d.titulo, '/decisoes/' || p_id);
    return 'execucao';
  elsif d.status = 'execucao' then
    perform public._evento(p_id, 'plano atualizado', n_feitas || ' de ' || n_acoes || ' ações concluídas');
    if n_feitas = n_acoes and n_acoes > 0 then
      perform public._notificar(d.criado_por, 'Plano de revisão concluído pelo gestor', d.titulo || ' · todas as ações feitas', '/decisoes/' || p_id);
    end if;
  end if;
  return d.status;
end;
$$;

revoke execute on function public.f_decisao_plano(uuid, jsonb, boolean) from public, anon;
grant execute on function public.f_decisao_plano(uuid, jsonb, boolean) to authenticated;
grant execute on all functions in schema public to service_role;
-- =====================================================================
-- 23_score_reavaliacao.sql — Score do problema e reavaliação a cada 7 dias
--   • score do problema (0 a 100) = média das notas GUT das causas ÷ 125 (abaixo de 25 = controlado)
--   • ao enviar o plano: avaliação inicial e próxima avaliação em 7 dias
--   • f_decisao_reavaliar: o gestor dá as notas de novo; novo score, banco do setor, comentário;
--     próxima avaliação em +7 dias até marcar como resolvido (score abaixo de 25 ou todas as ações feitas)
--   • lembrete diário (pg_cron, 8h de Brasília) para avaliações vencidas; Presidência avisada após 3 dias de atraso
--   • redistribuição de demandas só para causas de concentração ou distribuição de tarefas
-- Rode depois do 22. Pode rodar de novo.
-- =====================================================================

create or replace function public._score_ishikawa(p jsonb)
returns int language sql immutable set search_path = '' as $$
  select coalesce(round(avg(
    coalesce((c ->> 'g')::numeric, case c ->> 'impacto' when 'alto' then 5 when 'baixo' then 1 else 3 end)
    * coalesce((c ->> 'u')::numeric, 3) * coalesce((c ->> 't')::numeric, 3)) / 125 * 100)::int, 0)
  from jsonb_each(coalesce(p, '{}')) cat, jsonb_array_elements(cat.value) c;
$$;

create or replace function public._causa_concentracao(p_por_que text)
returns boolean language sql immutable set search_path = '' as $$
  select coalesce(p_por_que, '') ~ '(Conhecimento concentrado, sem backup|Distribuição desigual de tarefas|Tarefas fora da função|Ausências sem cobertura)$';
$$;

create or replace function public.f_decisao_plano(p_id uuid, p_plano jsonb, p_enviar boolean default false)
returns text language plpgsql security definer set search_path = '' as $$
declare
  d public.decisoes; v_novo jsonb; v_validar boolean; n_diag int; n_ver int; n_acoes int; n_ok int; n_feitas int; v_meta numeric; n_causas int; n_princ int; n_red int; v_score int; v_banco numeric;
begin
  select * into d from public.decisoes where id = p_id for update;
  if d.id is null then raise exception 'Decisão não encontrada.'; end if;
  if d.tipo <> 'processos' then raise exception 'Esta decisão não é de revisão de processos.'; end if;
  if not public._eh_gestor_de(d.setor_id) then raise exception 'Você não é gestor deste setor.'; end if;
  if d.status not in ('aguardando', 'execucao') then raise exception 'O plano só pode ser editado enquanto a decisão aguarda resposta ou está em execução.'; end if;

  v_validar := p_enviar or d.status = 'execucao';
  select count(*), count(*) filter (where (i ->> 'verificado')::boolean) into n_diag, n_ver from jsonb_array_elements(coalesce(p_plano -> 'diagnostico', '[]')) i;
  select count(*), count(*) filter (where coalesce(trim(a ->> 'o_que'), '') <> '' and coalesce(trim(a ->> 'responsavel'), '') <> '' and coalesce(a ->> 'prazo', '') <> ''),
         count(*) filter (where a ->> 'status' = 'feito')
    into n_acoes, n_ok, n_feitas from jsonb_array_elements(coalesce(p_plano -> 'acoes', '[]')) a;
  v_meta := nullif(p_plano ->> 'meta_pct', '')::numeric;
  -- Redistribuição: só para causas de concentração; precisa de quem sai e, em cada demanda, de quem assume
  select count(*) into n_red from jsonb_array_elements(coalesce(p_plano -> 'acoes', '[]')) a
    where a ->> 'tipo' = 'Redistribuir tarefa' and (
      not public._causa_concentracao(a ->> 'por_que')
      or coalesce(a -> 'de', 'null') = 'null'
      or (jsonb_array_length(coalesce(a -> 'demandas', '[]')) = 0 and coalesce(a -> 'para', 'null') = 'null')
      or exists (select 1 from jsonb_array_elements(coalesce(a -> 'demandas', '[]')) dm where coalesce(trim(dm ->> 'texto'), '') = '' or coalesce(dm -> 'para', 'null') = 'null'));
  select count(*), count(*) filter (where (c ->> 'principal')::boolean) into n_causas, n_princ
    from jsonb_each(coalesce(p_plano -> 'ishikawa', '{}')) cat, jsonb_array_elements(cat.value) c;

  if v_validar then
    if n_causas < 3 then raise exception 'Liste ao menos 3 causas na espinha de peixe (% até agora).', n_causas; end if;
    if coalesce(trim(p_plano ->> 'causa_raiz'), '') = '' then raise exception 'Defina a causa raiz nos cinco porquês (etapa 2).'; end if;
    if n_red > 0 then raise exception 'Redistribuição: ligue a ação a uma causa de concentração e informe de quem saem as demandas, cada demanda e quem assume.'; end if;
    if n_ok = 0 then raise exception 'Inclua ao menos uma ação com o que fazer, responsável e prazo.'; end if;
    if n_ok < n_acoes then raise exception 'Toda ação precisa de o que fazer, responsável e prazo.'; end if;
    if coalesce(v_meta, 0) <= 0 or v_meta > 100 then raise exception 'Informe a meta de redução do banco (1 a 100%%).'; end if;
    if coalesce(p_plano ->> 'reavaliacao', '') = '' then raise exception 'Informe a data de reavaliação.'; end if;
  end if;

  -- Campos controlados pelo servidor (score e reavaliações) não são sobrescritos pelo formulário
  v_score := public._score_ishikawa(p_plano -> 'ishikawa');
  select sum(b.horas) into v_banco from public.banco_horas b where b.setor_id = d.setor_id and b.semana_id = (select max(id) from public.semanas);
  v_novo := (p_plano - 'avaliacoes' - 'proxima_avaliacao' - 'resolvido_em') || jsonb_build_object('atualizado_em', now(), 'score', v_score,
    'enviado_em', coalesce(d.plano_processos -> 'enviado_em', case when p_enviar then to_jsonb(now()) else 'null'::jsonb end),
    'avaliacoes', coalesce(d.plano_processos -> 'avaliacoes', case when p_enviar then jsonb_build_array(jsonb_build_object('data', current_date, 'score', v_score, 'banco', round(v_banco, 2), 'comentario', 'Avaliação inicial')) else '[]'::jsonb end),
    'proxima_avaliacao', coalesce(d.plano_processos -> 'proxima_avaliacao', case when p_enviar then to_jsonb(current_date + 7) else 'null'::jsonb end),
    'resolvido_em', coalesce(d.plano_processos -> 'resolvido_em', 'null'::jsonb));
  update public.decisoes set plano_processos = v_novo where id = p_id;

  if p_enviar and d.status = 'aguardando' then
    update public.decisoes set status = 'execucao', respondido_em = now(), meta_reducao = round(v_meta / 100, 4),
      resposta = 'Plano de revisão enviado: ' || n_acoes || ' ações, meta −' || trim_scale(v_meta) || '% até ' || to_char((p_plano ->> 'reavaliacao')::date, 'DD/MM')
    where id = p_id;
    perform public._evento(p_id, 'plano enviado', n_acoes || ' ações · score ' || v_score || ' · meta −' || trim_scale(v_meta) || '% · 1ª reavaliação ' || to_char(current_date + 7, 'DD/MM'));
    perform public._notificar(d.criado_por, 'Plano de revisão recebido', d.titulo, '/decisoes/' || p_id);
    return 'execucao';
  elsif d.status = 'execucao' then
    perform public._evento(p_id, 'plano atualizado', n_feitas || ' de ' || n_acoes || ' ações concluídas');
    if n_feitas = n_acoes and n_acoes > 0 then
      perform public._notificar(d.criado_por, 'Plano de revisão concluído pelo gestor', d.titulo || ' · todas as ações feitas', '/decisoes/' || p_id);
    end if;
  end if;
  return d.status;
end;
$$;

revoke execute on function public.f_decisao_plano(uuid, jsonb, boolean) from public, anon;
grant execute on function public.f_decisao_plano(uuid, jsonb, boolean) to authenticated;
grant execute on all functions in schema public to service_role;

create or replace function public.f_decisao_reavaliar(p_id uuid, p_ishikawa jsonb, p_comentario text, p_resolvido boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare d public.decisoes; v_score int; v_banco numeric; v_feitas boolean; v_res boolean; v_ant int;
begin
  select * into d from public.decisoes where id = p_id for update;
  if d.id is null or d.tipo <> 'processos' then raise exception 'Plano de revisão não encontrado.'; end if;
  if not public._eh_gestor_de(d.setor_id) then raise exception 'Você não é gestor deste setor.'; end if;
  if d.status <> 'execucao' or d.plano_processos is null then raise exception 'A reavaliação começa depois que o plano é enviado.'; end if;
  if d.plano_processos ->> 'resolvido_em' is not null then raise exception 'Este problema já foi marcado como resolvido.'; end if;
  if coalesce(trim(p_comentario), '') = '' then raise exception 'Conte em uma frase o que mudou desde a última avaliação.'; end if;

  v_score := public._score_ishikawa(p_ishikawa);
  v_ant := (d.plano_processos #>> '{score}')::int;
  select sum(b.horas) into v_banco from public.banco_horas b where b.setor_id = d.setor_id and b.semana_id = (select max(id) from public.semanas);
  select coalesce(bool_and(a ->> 'status' = 'feito'), false) into v_feitas from jsonb_array_elements(coalesce(d.plano_processos -> 'acoes', '[]')) a;
  v_res := p_resolvido;
  if v_res and v_score >= 25 and not v_feitas then
    raise exception 'Para marcar como resolvido, o score precisa estar abaixo de 25 (hoje %) ou todas as ações precisam estar feitas.', v_score;
  end if;

  update public.decisoes set plano_processos = plano_processos || jsonb_build_object(
      'ishikawa', p_ishikawa, 'score', v_score, 'atualizado_em', now(),
      'avaliacoes', coalesce(plano_processos -> 'avaliacoes', '[]') || jsonb_build_array(jsonb_build_object(
        'data', current_date, 'score', v_score, 'banco', round(v_banco, 2), 'comentario', trim(p_comentario), 'resolvido', v_res)),
      'proxima_avaliacao', case when v_res then 'null'::jsonb else to_jsonb(current_date + 7) end,
      'resolvido_em', case when v_res then to_jsonb(current_date) else 'null'::jsonb end)
  where id = p_id;
  perform public._evento(p_id, case when v_res then 'problema resolvido' else 'reavaliação' end,
    'score ' || coalesce(v_ant::text, '–') || ' → ' || v_score || case when v_res then '' else ' · próxima em ' || to_char(current_date + 7, 'DD/MM') end);
  perform public._notificar(d.criado_por, case when v_res then 'Problema resolvido pelo gestor' else 'Reavaliação do plano de revisão' end,
    d.titulo || ' · score ' || coalesce(v_ant::text, '–') || ' → ' || v_score, '/decisoes/' || p_id);
  return jsonb_build_object('score', v_score, 'anterior', v_ant, 'resolvido', v_res, 'proxima', case when v_res then null else current_date + 7 end);
end;
$$;

-- Lembrete diário: gestor com reavaliação vencida; Presidência quando passa de 3 dias
create or replace function public.f_lembrar_reavaliacoes()
returns int language plpgsql security definer set search_path = '' as $$
declare r record; n int := 0;
begin
  for r in
    select d.id, d.setor_id, d.titulo, d.criado_por, (d.plano_processos ->> 'proxima_avaliacao')::date as prox
    from public.decisoes d
    where d.tipo = 'processos' and d.status = 'execucao' and d.plano_processos ->> 'resolvido_em' is null
      and (d.plano_processos ->> 'proxima_avaliacao')::date <= current_date
  loop
    insert into public.notificacoes (usuario_id, titulo, texto, link)
    select p.id, 'Reavaliação do plano vencida', r.titulo || ' · era para ' || to_char(r.prox, 'DD/MM'), '/gestor/decisoes/' || r.id || '/plano'
    from public.perfis p
    where p.papel = 'gestor' and r.setor_id = any (p.setor_ids)
      and not exists (select 1 from public.notificacoes x where x.usuario_id = p.id and x.link = '/gestor/decisoes/' || r.id || '/plano' and x.criada_em::date = current_date);
    if current_date - r.prox >= 3 then
      insert into public.notificacoes (usuario_id, titulo, texto, link)
      select r.criado_por, 'Gestor com reavaliação atrasada', r.titulo || ' · ' || (current_date - r.prox) || ' dias de atraso', '/decisoes/' || r.id
      where r.criado_por is not null and not exists (select 1 from public.notificacoes x where x.usuario_id = r.criado_por and x.link = '/decisoes/' || r.id
        and x.titulo = 'Gestor com reavaliação atrasada' and x.criada_em::date = current_date);
    end if;
    n := n + 1;
  end loop;
  return n;
end;
$$;

-- Agenda diária às 11h UTC (8h de Brasília), quando o pg_cron estiver disponível
do $$
begin
  begin
    create extension if not exists pg_cron;
  exception when others then raise notice 'pg_cron indisponível: lembrete diário não agendado'; return;
  end;
  perform cron.unschedule(jobid) from cron.job where jobname = 'lembrar-reavaliacoes';
  perform cron.schedule('lembrar-reavaliacoes', '0 11 * * *', 'select public.f_lembrar_reavaliacoes()');
end $$;

revoke execute on function public.f_lembrar_reavaliacoes(), public._score_ishikawa(jsonb), public._causa_concentracao(text) from public, anon, authenticated;
revoke execute on function public.f_decisao_reavaliar(uuid, jsonb, text, boolean) from public, anon;
grant execute on function public.f_decisao_reavaliar(uuid, jsonb, text, boolean), public.f_decisao_plano(uuid, jsonb, boolean) to authenticated;
grant execute on all functions in schema public to service_role;
-- =====================================================================
-- 24_regras_minimas.sql — Regras mínimas do plano de revisão
--   • ao menos 1 causa na espinha de peixe e 1 ação marcada para cada causa
--   • ao menos 3 dos 5 porquês respondidos (causa raiz em branco = último porquê)
--   • ao menos 1 ação preenchida (o quê, quem, quando; na redistribuição, as demandas e quem assume)
--   • as demais ações podem ficar pendentes de detalhamento e são completadas depois
-- Rode depois do 23. Pode rodar de novo.
-- =====================================================================

create or replace function public._titulo_6m(p_id text)
returns text language sql immutable set search_path = '' as $$
  select case p_id when 'metodo' then 'Método' when 'mao_obra' then 'Mão de obra' when 'maquina' then 'Máquina / sistemas'
    when 'material' then 'Material / informação' when 'medicao' then 'Medição' when 'meio' then 'Meio ambiente' else p_id end;
$$;

create or replace function public._acao_completa(a jsonb)
returns boolean language sql immutable set search_path = '' as $$
  select coalesce(trim(a ->> 'o_que'), '') <> '' and coalesce(trim(a ->> 'responsavel'), '') <> '' and coalesce(a ->> 'prazo', '') <> ''
    and (a ->> 'tipo' is distinct from 'Redistribuir tarefa' or (
      public._causa_concentracao(a ->> 'por_que') and coalesce(a -> 'de', 'null') <> 'null'
      and case when jsonb_array_length(coalesce(a -> 'demandas', '[]')) > 0
        then not exists (select 1 from jsonb_array_elements(a -> 'demandas') dm where coalesce(trim(dm ->> 'texto'), '') = '' or coalesce(dm -> 'para', 'null') = 'null')
        else coalesce(a -> 'para', 'null') <> 'null' end));
$$;

create or replace function public.f_decisao_plano(p_id uuid, p_plano jsonb, p_enviar boolean default false)
returns text language plpgsql security definer set search_path = '' as $$
declare
  d public.decisoes; v_novo jsonb; v_validar boolean; n_diag int; n_ver int; n_acoes int; n_ok int; n_feitas int; v_meta numeric; n_causas int; n_princ int; n_red int; v_score int; v_banco numeric; n_porques int; n_sem_acao int; n_pend int; v_plano jsonb;
begin
  select * into d from public.decisoes where id = p_id for update;
  if d.id is null then raise exception 'Decisão não encontrada.'; end if;
  if d.tipo <> 'processos' then raise exception 'Esta decisão não é de revisão de processos.'; end if;
  if not public._eh_gestor_de(d.setor_id) then raise exception 'Você não é gestor deste setor.'; end if;
  if d.status not in ('aguardando', 'execucao') then raise exception 'O plano só pode ser editado enquanto a decisão aguarda resposta ou está em execução.'; end if;

  v_validar := p_enviar or d.status = 'execucao';
  select count(*), count(*) filter (where (i ->> 'verificado')::boolean) into n_diag, n_ver from jsonb_array_elements(coalesce(p_plano -> 'diagnostico', '[]')) i;
  select count(*), count(*) filter (where a ->> 'status' = 'feito')
    into n_acoes, n_feitas from jsonb_array_elements(coalesce(p_plano -> 'acoes', '[]')) a where coalesce(trim(a ->> 'o_que'), '') <> '';
  v_meta := nullif(p_plano ->> 'meta_pct', '')::numeric;
  -- Redistribuição: só para causas de concentração; precisa de quem sai e, em cada demanda, de quem assume
  -- Redistribuição só para causas de concentração (regra fixa); dados faltando = ação pendente
  select count(*) into n_red from jsonb_array_elements(coalesce(p_plano -> 'acoes', '[]')) a
    where a ->> 'tipo' = 'Redistribuir tarefa' and not public._causa_concentracao(a ->> 'por_que');
  -- Ação preenchida: o quê, quem, quando e, na redistribuição, de quem sai e quem assume cada demanda
  select count(*) filter (where public._acao_completa(a)), count(*) filter (where coalesce(trim(a ->> 'o_que'), '') <> '' and not public._acao_completa(a))
    into n_ok, n_pend from jsonb_array_elements(coalesce(p_plano -> 'acoes', '[]')) a;
  select count(*) into n_porques from jsonb_array_elements_text(coalesce(p_plano -> 'porques', '[]')) q where trim(q) <> '';
  -- Causas sem nenhuma ação marcada
  select count(*) into n_sem_acao
  from jsonb_each(coalesce(p_plano -> 'ishikawa', '{}')) cat, jsonb_array_elements(cat.value) c
  where not exists (select 1 from jsonb_array_elements(coalesce(p_plano -> 'acoes', '[]')) a
    where coalesce(trim(a ->> 'o_que'), '') <> '' and a ->> 'por_que' = public._titulo_6m(cat.key) || ': ' || (c ->> 'texto'));
  select count(*), count(*) filter (where (c ->> 'principal')::boolean) into n_causas, n_princ
    from jsonb_each(coalesce(p_plano -> 'ishikawa', '{}')) cat, jsonb_array_elements(cat.value) c;

  if v_validar then
    if n_causas < 1 then raise exception 'Marque ao menos 1 causa na espinha de peixe.'; end if;
    if n_porques < 3 then raise exception 'Responda ao menos 3 dos 5 porquês (% respondidos).', n_porques; end if;
    if n_sem_acao > 0 then raise exception 'Marque ao menos 1 ação para cada causa (% causa(s) sem ação).', n_sem_acao; end if;
    if n_red > 0 then raise exception 'Redistribuição de demandas só vale para causas de concentração ou distribuição de tarefas.'; end if;
    if n_ok = 0 then raise exception 'Preencha ao menos 1 ação completa (o quê, quem e quando). As demais podem ficar pendentes.'; end if;
    if coalesce(v_meta, 0) <= 0 or v_meta > 100 then raise exception 'Informe a meta de redução do banco (1 a 100%%).'; end if;
    if coalesce(p_plano ->> 'reavaliacao', '') = '' then raise exception 'Informe a data de reavaliação.'; end if;
  end if;
  -- Causa raiz em branco: vale o último porquê respondido
  v_plano := p_plano;
  if coalesce(trim(v_plano ->> 'causa_raiz'), '') = '' then
    v_plano := v_plano || jsonb_build_object('causa_raiz', (select q from jsonb_array_elements_text(coalesce(p_plano -> 'porques', '[]')) with ordinality t(q, n) where trim(q) <> '' order by n desc limit 1));
  end if;

  v_score := public._score_ishikawa(v_plano -> 'ishikawa');
  select sum(b.horas) into v_banco from public.banco_horas b where b.setor_id = d.setor_id and b.semana_id = (select max(id) from public.semanas);
  v_novo := (v_plano - 'avaliacoes' - 'proxima_avaliacao' - 'resolvido_em') || jsonb_build_object('atualizado_em', now(), 'score', v_score, 'pendentes', n_pend,
    'enviado_em', coalesce(d.plano_processos -> 'enviado_em', case when p_enviar then to_jsonb(now()) else 'null'::jsonb end),
    'avaliacoes', coalesce(d.plano_processos -> 'avaliacoes', case when p_enviar then jsonb_build_array(jsonb_build_object('data', current_date, 'score', v_score, 'banco', round(v_banco, 2), 'comentario', 'Avaliação inicial')) else '[]'::jsonb end),
    'proxima_avaliacao', coalesce(d.plano_processos -> 'proxima_avaliacao', case when p_enviar then to_jsonb(current_date + 7) else 'null'::jsonb end),
    'resolvido_em', coalesce(d.plano_processos -> 'resolvido_em', 'null'::jsonb));
  update public.decisoes set plano_processos = v_novo where id = p_id;

  if p_enviar and d.status = 'aguardando' then
    update public.decisoes set status = 'execucao', respondido_em = now(), meta_reducao = round(v_meta / 100, 4),
      resposta = 'Plano de revisão enviado: ' || n_acoes || ' ações, meta −' || trim_scale(v_meta) || '% até ' || to_char((p_plano ->> 'reavaliacao')::date, 'DD/MM')
    where id = p_id;
    perform public._evento(p_id, 'plano enviado', n_acoes || ' ações (' || n_pend || ' pendentes) · score ' || v_score || ' · meta −' || trim_scale(v_meta) || '% · 1ª reavaliação ' || to_char(current_date + 7, 'DD/MM'));
    perform public._notificar(d.criado_por, 'Plano de revisão recebido', d.titulo, '/decisoes/' || p_id);
    return 'execucao';
  elsif d.status = 'execucao' then
    perform public._evento(p_id, 'plano atualizado', n_feitas || ' de ' || n_acoes || ' ações concluídas' || case when n_pend > 0 then ' · ' || n_pend || ' pendentes de detalhamento' else '' end);
    if n_feitas = n_acoes and n_acoes > 0 and n_pend = 0 then
      perform public._notificar(d.criado_por, 'Plano de revisão concluído pelo gestor', d.titulo || ' · todas as ações feitas', '/decisoes/' || p_id);
    end if;
  end if;
  return d.status;
end;
$$;

revoke execute on function public.f_decisao_plano(uuid, jsonb, boolean) from public, anon;
grant execute on function public.f_decisao_plano(uuid, jsonb, boolean) to authenticated;
grant execute on all functions in schema public to service_role;

revoke execute on function public._titulo_6m(text), public._acao_completa(jsonb) from public, anon, authenticated;
grant execute on function public.f_decisao_plano(uuid, jsonb, boolean) to authenticated;
grant execute on all functions in schema public to service_role;
-- =====================================================================
-- 25_acoes_planos.sql — Responder uma ação do plano de revisão direto na tela "Ações dos planos"
-- O gestor completa quem, quando, como e o andamento de uma ação sem abrir o plano inteiro.
-- Rode depois do 24. Pode rodar de novo.
-- =====================================================================

create or replace function public.f_acao_atualizar(p_id uuid, p_indice int, p_campos jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare d public.decisoes; a jsonb; v_novo jsonb; v_completa boolean; n_acoes int; n_feitas int; n_pend int;
begin
  select * into d from public.decisoes where id = p_id for update;
  if d.id is null or d.tipo <> 'processos' or d.plano_processos is null then raise exception 'Plano de revisão não encontrado.'; end if;
  if not public._eh_gestor_de(d.setor_id) then raise exception 'Só o gestor do setor responde as ações.'; end if;
  if d.status not in ('aguardando', 'execucao') then raise exception 'Este plano não está mais aberto.'; end if;
  a := d.plano_processos -> 'acoes' -> p_indice;
  if a is null then raise exception 'Ação não encontrada.'; end if;
  if p_campos ? 'status' and p_campos ->> 'status' not in ('a_fazer', 'andamento', 'feito') then raise exception 'Andamento inválido.'; end if;
  if coalesce(p_campos ->> 'prazo', '') <> '' and (p_campos ->> 'prazo')::date < d.criado_em::date then raise exception 'Prazo anterior ao pedido.'; end if;

  -- Só os campos de detalhamento e andamento podem mudar por aqui
  a := a || (select coalesce(jsonb_object_agg(k, v), '{}') from jsonb_each(p_campos) e(k, v)
             where k in ('responsavel', 'prazo', 'como', 'onde', 'status', 'horas_mes', 'custo'));
  v_completa := public._acao_completa(a);
  if a ->> 'status' = 'feito' and not v_completa then raise exception 'Complete quem e quando antes de marcar como feita.'; end if;

  v_novo := jsonb_set(d.plano_processos, array['acoes', p_indice::text], a) || jsonb_build_object('atualizado_em', now());
  select count(*) filter (where coalesce(trim(x ->> 'o_que'), '') <> ''), count(*) filter (where x ->> 'status' = 'feito'),
         count(*) filter (where coalesce(trim(x ->> 'o_que'), '') <> '' and not public._acao_completa(x))
    into n_acoes, n_feitas, n_pend from jsonb_array_elements(v_novo -> 'acoes') x;
  v_novo := v_novo || jsonb_build_object('pendentes', n_pend);
  update public.decisoes set plano_processos = v_novo where id = p_id;

  perform public._evento(p_id, 'ação atualizada', (a ->> 'o_que') || ' · ' ||
    case when not v_completa then 'pendente de detalhamento' when a ->> 'status' = 'feito' then 'feita' when a ->> 'status' = 'andamento' then 'em andamento' else 'a fazer' end);
  if d.status = 'execucao' and n_acoes > 0 and n_feitas = n_acoes and n_pend = 0 then
    perform public._notificar(d.criado_por, 'Plano de revisão concluído pelo gestor', d.titulo || ' · todas as ações feitas', '/decisoes/' || p_id);
  end if;
  return jsonb_build_object('completa', v_completa, 'pendentes', n_pend, 'feitas', n_feitas, 'total', n_acoes);
end;
$$;

revoke execute on function public.f_acao_atualizar(uuid, int, jsonb) from public, anon;
grant execute on function public.f_acao_atualizar(uuid, int, jsonb) to authenticated;
grant execute on all functions in schema public to service_role;
-- =====================================================================
-- 26_desempenho_painel.sql — Relógio da meta mais rápido
-- Uma consulta devolve a evolução semanal de todas as unidades (antes: uma chamada por unidade).
-- Mesmo escopo de antes: roda com as permissões de quem consulta (RLS do banco de horas).
-- Rode depois do 25. Pode rodar de novo.
-- =====================================================================

create or replace function public.f_evolucao_unidades(p_diretoria smallint default null)
returns table (unidade_id smallint, semana_id smallint, horas numeric)
language sql stable as $$
  with s as (select st.id, st.unidade_id from public.setores st where p_diretoria is null or st.diretoria_id = p_diretoria),
  b as (
    select s.unidade_id, b.semana_id, sum(b.horas) as horas
    from public.banco_horas b join s on s.id = b.setor_id
    group by 1, 2
  )
  select u.id, w.id, coalesce(b.horas, 0)
  from public.unidades u cross join public.semanas w
  left join b on b.unidade_id = u.id and b.semana_id = w.id
  order by u.id, w.id;
$$;

grant execute on function public.f_evolucao_unidades(smallint) to authenticated;
-- =====================================================================
-- 27_somente_gestor_responde.sql — Planos de revisão: só o gestor responsável responde
-- Presidência, diretoria, consultor, RH e administradores só visualizam o plano, as ações e as reavaliações.
-- Rode depois do 26. Pode rodar de novo.
-- =====================================================================

create or replace function public._eh_gestor_responsavel(p_setor int)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.perfis p where p.id = auth.uid() and not p.deve_trocar_senha
    and p.papel = 'gestor' and p_setor = any (p.setor_ids));
$$;

create or replace function public.f_decisao_plano(p_id uuid, p_plano jsonb, p_enviar boolean default false)
returns text language plpgsql security definer set search_path = '' as $$
declare
  d public.decisoes; v_novo jsonb; v_validar boolean; n_diag int; n_ver int; n_acoes int; n_ok int; n_feitas int; v_meta numeric; n_causas int; n_princ int; n_red int; v_score int; v_banco numeric; n_porques int; n_sem_acao int; n_pend int; v_plano jsonb;
begin
  select * into d from public.decisoes where id = p_id for update;
  if d.id is null then raise exception 'Decisão não encontrada.'; end if;
  if d.tipo <> 'processos' then raise exception 'Esta decisão não é de revisão de processos.'; end if;
  if not public._eh_gestor_responsavel(d.setor_id) then raise exception 'Só o gestor responsável pelo setor pode responder o plano.'; end if;
  if d.status not in ('aguardando', 'execucao') then raise exception 'O plano só pode ser editado enquanto a decisão aguarda resposta ou está em execução.'; end if;

  v_validar := p_enviar or d.status = 'execucao';
  select count(*), count(*) filter (where (i ->> 'verificado')::boolean) into n_diag, n_ver from jsonb_array_elements(coalesce(p_plano -> 'diagnostico', '[]')) i;
  select count(*), count(*) filter (where a ->> 'status' = 'feito')
    into n_acoes, n_feitas from jsonb_array_elements(coalesce(p_plano -> 'acoes', '[]')) a where coalesce(trim(a ->> 'o_que'), '') <> '';
  v_meta := nullif(p_plano ->> 'meta_pct', '')::numeric;
  -- Redistribuição: só para causas de concentração; precisa de quem sai e, em cada demanda, de quem assume
  -- Redistribuição só para causas de concentração (regra fixa); dados faltando = ação pendente
  select count(*) into n_red from jsonb_array_elements(coalesce(p_plano -> 'acoes', '[]')) a
    where a ->> 'tipo' = 'Redistribuir tarefa' and not public._causa_concentracao(a ->> 'por_que');
  -- Ação preenchida: o quê, quem, quando e, na redistribuição, de quem sai e quem assume cada demanda
  select count(*) filter (where public._acao_completa(a)), count(*) filter (where coalesce(trim(a ->> 'o_que'), '') <> '' and not public._acao_completa(a))
    into n_ok, n_pend from jsonb_array_elements(coalesce(p_plano -> 'acoes', '[]')) a;
  select count(*) into n_porques from jsonb_array_elements_text(coalesce(p_plano -> 'porques', '[]')) q where trim(q) <> '';
  -- Causas sem nenhuma ação marcada
  select count(*) into n_sem_acao
  from jsonb_each(coalesce(p_plano -> 'ishikawa', '{}')) cat, jsonb_array_elements(cat.value) c
  where not exists (select 1 from jsonb_array_elements(coalesce(p_plano -> 'acoes', '[]')) a
    where coalesce(trim(a ->> 'o_que'), '') <> '' and a ->> 'por_que' = public._titulo_6m(cat.key) || ': ' || (c ->> 'texto'));
  select count(*), count(*) filter (where (c ->> 'principal')::boolean) into n_causas, n_princ
    from jsonb_each(coalesce(p_plano -> 'ishikawa', '{}')) cat, jsonb_array_elements(cat.value) c;

  if v_validar then
    if n_causas < 1 then raise exception 'Marque ao menos 1 causa na espinha de peixe.'; end if;
    if n_porques < 3 then raise exception 'Responda ao menos 3 dos 5 porquês (% respondidos).', n_porques; end if;
    if n_sem_acao > 0 then raise exception 'Marque ao menos 1 ação para cada causa (% causa(s) sem ação).', n_sem_acao; end if;
    if n_red > 0 then raise exception 'Redistribuição de demandas só vale para causas de concentração ou distribuição de tarefas.'; end if;
    if n_ok = 0 then raise exception 'Preencha ao menos 1 ação completa (o quê, quem e quando). As demais podem ficar pendentes.'; end if;
    if coalesce(v_meta, 0) <= 0 or v_meta > 100 then raise exception 'Informe a meta de redução do banco (1 a 100%%).'; end if;
    if coalesce(p_plano ->> 'reavaliacao', '') = '' then raise exception 'Informe a data de reavaliação.'; end if;
  end if;
  -- Causa raiz em branco: vale o último porquê respondido
  v_plano := p_plano;
  if coalesce(trim(v_plano ->> 'causa_raiz'), '') = '' then
    v_plano := v_plano || jsonb_build_object('causa_raiz', (select q from jsonb_array_elements_text(coalesce(p_plano -> 'porques', '[]')) with ordinality t(q, n) where trim(q) <> '' order by n desc limit 1));
  end if;

  v_score := public._score_ishikawa(v_plano -> 'ishikawa');
  select sum(b.horas) into v_banco from public.banco_horas b where b.setor_id = d.setor_id and b.semana_id = (select max(id) from public.semanas);
  v_novo := (v_plano - 'avaliacoes' - 'proxima_avaliacao' - 'resolvido_em') || jsonb_build_object('atualizado_em', now(), 'score', v_score, 'pendentes', n_pend,
    'enviado_em', coalesce(d.plano_processos -> 'enviado_em', case when p_enviar then to_jsonb(now()) else 'null'::jsonb end),
    'avaliacoes', coalesce(d.plano_processos -> 'avaliacoes', case when p_enviar then jsonb_build_array(jsonb_build_object('data', current_date, 'score', v_score, 'banco', round(v_banco, 2), 'comentario', 'Avaliação inicial')) else '[]'::jsonb end),
    'proxima_avaliacao', coalesce(d.plano_processos -> 'proxima_avaliacao', case when p_enviar then to_jsonb(current_date + 7) else 'null'::jsonb end),
    'resolvido_em', coalesce(d.plano_processos -> 'resolvido_em', 'null'::jsonb));
  update public.decisoes set plano_processos = v_novo where id = p_id;

  if p_enviar and d.status = 'aguardando' then
    update public.decisoes set status = 'execucao', respondido_em = now(), meta_reducao = round(v_meta / 100, 4),
      resposta = 'Plano de revisão enviado: ' || n_acoes || ' ações, meta −' || trim_scale(v_meta) || '% até ' || to_char((p_plano ->> 'reavaliacao')::date, 'DD/MM')
    where id = p_id;
    perform public._evento(p_id, 'plano enviado', n_acoes || ' ações (' || n_pend || ' pendentes) · score ' || v_score || ' · meta −' || trim_scale(v_meta) || '% · 1ª reavaliação ' || to_char(current_date + 7, 'DD/MM'));
    perform public._notificar(d.criado_por, 'Plano de revisão recebido', d.titulo, '/decisoes/' || p_id);
    return 'execucao';
  elsif d.status = 'execucao' then
    perform public._evento(p_id, 'plano atualizado', n_feitas || ' de ' || n_acoes || ' ações concluídas' || case when n_pend > 0 then ' · ' || n_pend || ' pendentes de detalhamento' else '' end);
    if n_feitas = n_acoes and n_acoes > 0 and n_pend = 0 then
      perform public._notificar(d.criado_por, 'Plano de revisão concluído pelo gestor', d.titulo || ' · todas as ações feitas', '/decisoes/' || p_id);
    end if;
  end if;
  return d.status;
end;
$$;

create or replace function public.f_decisao_reavaliar(p_id uuid, p_ishikawa jsonb, p_comentario text, p_resolvido boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare d public.decisoes; v_score int; v_banco numeric; v_feitas boolean; v_res boolean; v_ant int;
begin
  select * into d from public.decisoes where id = p_id for update;
  if d.id is null or d.tipo <> 'processos' then raise exception 'Plano de revisão não encontrado.'; end if;
  if not public._eh_gestor_responsavel(d.setor_id) then raise exception 'Só o gestor responsável pelo setor pode responder o plano.'; end if;
  if d.status <> 'execucao' or d.plano_processos is null then raise exception 'A reavaliação começa depois que o plano é enviado.'; end if;
  if d.plano_processos ->> 'resolvido_em' is not null then raise exception 'Este problema já foi marcado como resolvido.'; end if;
  if coalesce(trim(p_comentario), '') = '' then raise exception 'Conte em uma frase o que mudou desde a última avaliação.'; end if;

  v_score := public._score_ishikawa(p_ishikawa);
  v_ant := (d.plano_processos #>> '{score}')::int;
  select sum(b.horas) into v_banco from public.banco_horas b where b.setor_id = d.setor_id and b.semana_id = (select max(id) from public.semanas);
  select coalesce(bool_and(a ->> 'status' = 'feito'), false) into v_feitas from jsonb_array_elements(coalesce(d.plano_processos -> 'acoes', '[]')) a;
  v_res := p_resolvido;
  if v_res and v_score >= 25 and not v_feitas then
    raise exception 'Para marcar como resolvido, o score precisa estar abaixo de 25 (hoje %) ou todas as ações precisam estar feitas.', v_score;
  end if;

  update public.decisoes set plano_processos = plano_processos || jsonb_build_object(
      'ishikawa', p_ishikawa, 'score', v_score, 'atualizado_em', now(),
      'avaliacoes', coalesce(plano_processos -> 'avaliacoes', '[]') || jsonb_build_array(jsonb_build_object(
        'data', current_date, 'score', v_score, 'banco', round(v_banco, 2), 'comentario', trim(p_comentario), 'resolvido', v_res)),
      'proxima_avaliacao', case when v_res then 'null'::jsonb else to_jsonb(current_date + 7) end,
      'resolvido_em', case when v_res then to_jsonb(current_date) else 'null'::jsonb end)
  where id = p_id;
  perform public._evento(p_id, case when v_res then 'problema resolvido' else 'reavaliação' end,
    'score ' || coalesce(v_ant::text, '–') || ' → ' || v_score || case when v_res then '' else ' · próxima em ' || to_char(current_date + 7, 'DD/MM') end);
  perform public._notificar(d.criado_por, case when v_res then 'Problema resolvido pelo gestor' else 'Reavaliação do plano de revisão' end,
    d.titulo || ' · score ' || coalesce(v_ant::text, '–') || ' → ' || v_score, '/decisoes/' || p_id);
  return jsonb_build_object('score', v_score, 'anterior', v_ant, 'resolvido', v_res, 'proxima', case when v_res then null else current_date + 7 end);
end;
$$;

create or replace function public.f_acao_atualizar(p_id uuid, p_indice int, p_campos jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare d public.decisoes; a jsonb; v_novo jsonb; v_completa boolean; n_acoes int; n_feitas int; n_pend int;
begin
  select * into d from public.decisoes where id = p_id for update;
  if d.id is null or d.tipo <> 'processos' or d.plano_processos is null then raise exception 'Plano de revisão não encontrado.'; end if;
  if not public._eh_gestor_responsavel(d.setor_id) then raise exception 'Só o gestor responsável pelo setor responde as ações.'; end if;
  if d.status not in ('aguardando', 'execucao') then raise exception 'Este plano não está mais aberto.'; end if;
  a := d.plano_processos -> 'acoes' -> p_indice;
  if a is null then raise exception 'Ação não encontrada.'; end if;
  if p_campos ? 'status' and p_campos ->> 'status' not in ('a_fazer', 'andamento', 'feito') then raise exception 'Andamento inválido.'; end if;
  if coalesce(p_campos ->> 'prazo', '') <> '' and (p_campos ->> 'prazo')::date < d.criado_em::date then raise exception 'Prazo anterior ao pedido.'; end if;

  -- Só os campos de detalhamento e andamento podem mudar por aqui
  a := a || (select coalesce(jsonb_object_agg(k, v), '{}') from jsonb_each(p_campos) e(k, v)
             where k in ('responsavel', 'prazo', 'como', 'onde', 'status', 'horas_mes', 'custo'));
  v_completa := public._acao_completa(a);
  if a ->> 'status' = 'feito' and not v_completa then raise exception 'Complete quem e quando antes de marcar como feita.'; end if;

  v_novo := jsonb_set(d.plano_processos, array['acoes', p_indice::text], a) || jsonb_build_object('atualizado_em', now());
  select count(*) filter (where coalesce(trim(x ->> 'o_que'), '') <> ''), count(*) filter (where x ->> 'status' = 'feito'),
         count(*) filter (where coalesce(trim(x ->> 'o_que'), '') <> '' and not public._acao_completa(x))
    into n_acoes, n_feitas, n_pend from jsonb_array_elements(v_novo -> 'acoes') x;
  v_novo := v_novo || jsonb_build_object('pendentes', n_pend);
  update public.decisoes set plano_processos = v_novo where id = p_id;

  perform public._evento(p_id, 'ação atualizada', (a ->> 'o_que') || ' · ' ||
    case when not v_completa then 'pendente de detalhamento' when a ->> 'status' = 'feito' then 'feita' when a ->> 'status' = 'andamento' then 'em andamento' else 'a fazer' end);
  if d.status = 'execucao' and n_acoes > 0 and n_feitas = n_acoes and n_pend = 0 then
    perform public._notificar(d.criado_por, 'Plano de revisão concluído pelo gestor', d.titulo || ' · todas as ações feitas', '/decisoes/' || p_id);
  end if;
  return jsonb_build_object('completa', v_completa, 'pendentes', n_pend, 'feitas', n_feitas, 'total', n_acoes);
end;
$$;

revoke execute on function public._eh_gestor_responsavel(int) from public, anon;
grant execute on function public._eh_gestor_responsavel(int) to authenticated;
grant execute on function public.f_decisao_plano(uuid, jsonb, boolean), public.f_decisao_reavaliar(uuid, jsonb, text, boolean), public.f_acao_atualizar(uuid, int, jsonb) to authenticated;
grant execute on all functions in schema public to service_role;
-- =====================================================================
-- 28_quem_respondeu_e_cenarios.sql
--   • Plano de revisão guarda quem preencheu, quem enviou, quem fez cada reavaliação e quem atualizou cada ação
--     (pode haver mais de um gestor no mesmo setor)
--   • f_distribuicao_banco devolve também o colaborador e o setor, para transformar o cenário em decisão
--   • f_decisao_criar: a notificação informa quantos colaboradores a decisão envolve
-- Rode depois do 27. Pode rodar de novo.
-- =====================================================================

create or replace function public._quem_sou()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', p.id, 'nome', coalesce(nullif(trim(p.nome), ''), p.email)) from public.perfis p where p.id = auth.uid();
$$;

create or replace function public.f_decisao_plano(p_id uuid, p_plano jsonb, p_enviar boolean default false)
returns text language plpgsql security definer set search_path = '' as $$
declare
  d public.decisoes; v_novo jsonb; v_validar boolean; n_diag int; n_ver int; n_acoes int; n_ok int; n_feitas int; v_meta numeric; n_causas int; n_princ int; n_red int; v_score int; v_banco numeric; n_porques int; n_sem_acao int; n_pend int; v_plano jsonb; v_eu jsonb;
begin
  select * into d from public.decisoes where id = p_id for update;
  if d.id is null then raise exception 'Decisão não encontrada.'; end if;
  if d.tipo <> 'processos' then raise exception 'Esta decisão não é de revisão de processos.'; end if;
  if not public._eh_gestor_responsavel(d.setor_id) then raise exception 'Só o gestor responsável pelo setor pode responder o plano.'; end if;
  if d.status not in ('aguardando', 'execucao') then raise exception 'O plano só pode ser editado enquanto a decisão aguarda resposta ou está em execução.'; end if;

  v_validar := p_enviar or d.status = 'execucao';
  select count(*), count(*) filter (where (i ->> 'verificado')::boolean) into n_diag, n_ver from jsonb_array_elements(coalesce(p_plano -> 'diagnostico', '[]')) i;
  select count(*), count(*) filter (where a ->> 'status' = 'feito')
    into n_acoes, n_feitas from jsonb_array_elements(coalesce(p_plano -> 'acoes', '[]')) a where coalesce(trim(a ->> 'o_que'), '') <> '';
  v_meta := nullif(p_plano ->> 'meta_pct', '')::numeric;
  -- Redistribuição: só para causas de concentração; precisa de quem sai e, em cada demanda, de quem assume
  -- Redistribuição só para causas de concentração (regra fixa); dados faltando = ação pendente
  select count(*) into n_red from jsonb_array_elements(coalesce(p_plano -> 'acoes', '[]')) a
    where a ->> 'tipo' = 'Redistribuir tarefa' and not public._causa_concentracao(a ->> 'por_que');
  -- Ação preenchida: o quê, quem, quando e, na redistribuição, de quem sai e quem assume cada demanda
  select count(*) filter (where public._acao_completa(a)), count(*) filter (where coalesce(trim(a ->> 'o_que'), '') <> '' and not public._acao_completa(a))
    into n_ok, n_pend from jsonb_array_elements(coalesce(p_plano -> 'acoes', '[]')) a;
  select count(*) into n_porques from jsonb_array_elements_text(coalesce(p_plano -> 'porques', '[]')) q where trim(q) <> '';
  -- Causas sem nenhuma ação marcada
  select count(*) into n_sem_acao
  from jsonb_each(coalesce(p_plano -> 'ishikawa', '{}')) cat, jsonb_array_elements(cat.value) c
  where not exists (select 1 from jsonb_array_elements(coalesce(p_plano -> 'acoes', '[]')) a
    where coalesce(trim(a ->> 'o_que'), '') <> '' and a ->> 'por_que' = public._titulo_6m(cat.key) || ': ' || (c ->> 'texto'));
  select count(*), count(*) filter (where (c ->> 'principal')::boolean) into n_causas, n_princ
    from jsonb_each(coalesce(p_plano -> 'ishikawa', '{}')) cat, jsonb_array_elements(cat.value) c;

  if v_validar then
    if n_causas < 1 then raise exception 'Marque ao menos 1 causa na espinha de peixe.'; end if;
    if n_porques < 3 then raise exception 'Responda ao menos 3 dos 5 porquês (% respondidos).', n_porques; end if;
    if n_sem_acao > 0 then raise exception 'Marque ao menos 1 ação para cada causa (% causa(s) sem ação).', n_sem_acao; end if;
    if n_red > 0 then raise exception 'Redistribuição de demandas só vale para causas de concentração ou distribuição de tarefas.'; end if;
    if n_ok = 0 then raise exception 'Preencha ao menos 1 ação completa (o quê, quem e quando). As demais podem ficar pendentes.'; end if;
    if coalesce(v_meta, 0) <= 0 or v_meta > 100 then raise exception 'Informe a meta de redução do banco (1 a 100%%).'; end if;
    if coalesce(p_plano ->> 'reavaliacao', '') = '' then raise exception 'Informe a data de reavaliação.'; end if;
  end if;
  -- Causa raiz em branco: vale o último porquê respondido
  v_plano := p_plano;
  if coalesce(trim(v_plano ->> 'causa_raiz'), '') = '' then
    v_plano := v_plano || jsonb_build_object('causa_raiz', (select q from jsonb_array_elements_text(coalesce(p_plano -> 'porques', '[]')) with ordinality t(q, n) where trim(q) <> '' order by n desc limit 1));
  end if;

  v_eu := public._quem_sou();
  v_score := public._score_ishikawa(v_plano -> 'ishikawa');
  select sum(b.horas) into v_banco from public.banco_horas b where b.setor_id = d.setor_id and b.semana_id = (select max(id) from public.semanas);
  v_novo := (v_plano - 'avaliacoes' - 'proxima_avaliacao' - 'resolvido_em' - 'preenchido_por' - 'enviado_por' - 'atualizado_por')
    || jsonb_build_object('atualizado_em', now(), 'score', v_score, 'pendentes', n_pend,
    'preenchido_por', coalesce(d.plano_processos -> 'preenchido_por', v_eu),
    'enviado_por', coalesce(d.plano_processos -> 'enviado_por', case when p_enviar then v_eu else 'null'::jsonb end),
    'atualizado_por', v_eu,
    'enviado_em', coalesce(d.plano_processos -> 'enviado_em', case when p_enviar then to_jsonb(now()) else 'null'::jsonb end),
    'avaliacoes', coalesce(d.plano_processos -> 'avaliacoes', case when p_enviar then jsonb_build_array(jsonb_build_object('data', current_date, 'score', v_score, 'banco', round(v_banco, 2), 'comentario', 'Avaliação inicial', 'por', v_eu ->> 'nome')) else '[]'::jsonb end),
    'proxima_avaliacao', coalesce(d.plano_processos -> 'proxima_avaliacao', case when p_enviar then to_jsonb(current_date + 7) else 'null'::jsonb end),
    'resolvido_em', coalesce(d.plano_processos -> 'resolvido_em', 'null'::jsonb));
  update public.decisoes set plano_processos = v_novo where id = p_id;

  if p_enviar and d.status = 'aguardando' then
    update public.decisoes set status = 'execucao', respondido_em = now(), meta_reducao = round(v_meta / 100, 4),
      resposta = 'Plano de revisão enviado: ' || n_acoes || ' ações, meta −' || trim_scale(v_meta) || '% até ' || to_char((p_plano ->> 'reavaliacao')::date, 'DD/MM')
    where id = p_id;
    perform public._evento(p_id, 'plano enviado', n_acoes || ' ações (' || n_pend || ' pendentes) · score ' || v_score || ' · meta −' || trim_scale(v_meta) || '% · 1ª reavaliação ' || to_char(current_date + 7, 'DD/MM'));
    perform public._notificar(d.criado_por, 'Plano de revisão recebido', d.titulo, '/decisoes/' || p_id);
    return 'execucao';
  elsif d.status = 'execucao' then
    perform public._evento(p_id, 'plano atualizado', n_feitas || ' de ' || n_acoes || ' ações concluídas' || case when n_pend > 0 then ' · ' || n_pend || ' pendentes de detalhamento' else '' end);
    if n_feitas = n_acoes and n_acoes > 0 and n_pend = 0 then
      perform public._notificar(d.criado_por, 'Plano de revisão concluído pelo gestor', d.titulo || ' · todas as ações feitas', '/decisoes/' || p_id);
    end if;
  end if;
  return d.status;
end;
$$;

create or replace function public.f_decisao_reavaliar(p_id uuid, p_ishikawa jsonb, p_comentario text, p_resolvido boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare d public.decisoes; v_score int; v_banco numeric; v_feitas boolean; v_res boolean; v_ant int;
begin
  select * into d from public.decisoes where id = p_id for update;
  if d.id is null or d.tipo <> 'processos' then raise exception 'Plano de revisão não encontrado.'; end if;
  if not public._eh_gestor_responsavel(d.setor_id) then raise exception 'Só o gestor responsável pelo setor pode responder o plano.'; end if;
  if d.status <> 'execucao' or d.plano_processos is null then raise exception 'A reavaliação começa depois que o plano é enviado.'; end if;
  if d.plano_processos ->> 'resolvido_em' is not null then raise exception 'Este problema já foi marcado como resolvido.'; end if;
  if coalesce(trim(p_comentario), '') = '' then raise exception 'Conte em uma frase o que mudou desde a última avaliação.'; end if;

  v_score := public._score_ishikawa(p_ishikawa);
  v_ant := (d.plano_processos #>> '{score}')::int;
  select sum(b.horas) into v_banco from public.banco_horas b where b.setor_id = d.setor_id and b.semana_id = (select max(id) from public.semanas);
  select coalesce(bool_and(a ->> 'status' = 'feito'), false) into v_feitas from jsonb_array_elements(coalesce(d.plano_processos -> 'acoes', '[]')) a;
  v_res := p_resolvido;
  if v_res and v_score >= 25 and not v_feitas then
    raise exception 'Para marcar como resolvido, o score precisa estar abaixo de 25 (hoje %) ou todas as ações precisam estar feitas.', v_score;
  end if;

  update public.decisoes set plano_processos = plano_processos || jsonb_build_object(
      'ishikawa', p_ishikawa, 'score', v_score, 'atualizado_em', now(),
      'avaliacoes', coalesce(plano_processos -> 'avaliacoes', '[]') || jsonb_build_array(jsonb_build_object(
        'data', current_date, 'score', v_score, 'banco', round(v_banco, 2), 'comentario', trim(p_comentario), 'resolvido', v_res, 'por', public._quem_sou() ->> 'nome')),
      'atualizado_por', public._quem_sou(),
      'proxima_avaliacao', case when v_res then 'null'::jsonb else to_jsonb(current_date + 7) end,
      'resolvido_em', case when v_res then to_jsonb(current_date) else 'null'::jsonb end)
  where id = p_id;
  perform public._evento(p_id, case when v_res then 'problema resolvido' else 'reavaliação' end,
    'score ' || coalesce(v_ant::text, '–') || ' → ' || v_score || case when v_res then '' else ' · próxima em ' || to_char(current_date + 7, 'DD/MM') end);
  perform public._notificar(d.criado_por, case when v_res then 'Problema resolvido pelo gestor' else 'Reavaliação do plano de revisão' end,
    d.titulo || ' · score ' || coalesce(v_ant::text, '–') || ' → ' || v_score, '/decisoes/' || p_id);
  return jsonb_build_object('score', v_score, 'anterior', v_ant, 'resolvido', v_res, 'proxima', case when v_res then null else current_date + 7 end);
end;
$$;

create or replace function public.f_acao_atualizar(p_id uuid, p_indice int, p_campos jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare d public.decisoes; a jsonb; v_novo jsonb; v_completa boolean; n_acoes int; n_feitas int; n_pend int;
begin
  select * into d from public.decisoes where id = p_id for update;
  if d.id is null or d.tipo <> 'processos' or d.plano_processos is null then raise exception 'Plano de revisão não encontrado.'; end if;
  if not public._eh_gestor_responsavel(d.setor_id) then raise exception 'Só o gestor responsável pelo setor responde as ações.'; end if;
  if d.status not in ('aguardando', 'execucao') then raise exception 'Este plano não está mais aberto.'; end if;
  a := d.plano_processos -> 'acoes' -> p_indice;
  if a is null then raise exception 'Ação não encontrada.'; end if;
  if p_campos ? 'status' and p_campos ->> 'status' not in ('a_fazer', 'andamento', 'feito') then raise exception 'Andamento inválido.'; end if;
  if coalesce(p_campos ->> 'prazo', '') <> '' and (p_campos ->> 'prazo')::date < d.criado_em::date then raise exception 'Prazo anterior ao pedido.'; end if;

  -- Só os campos de detalhamento e andamento podem mudar por aqui
  a := a || (select coalesce(jsonb_object_agg(k, v), '{}') from jsonb_each(p_campos) e(k, v)
             where k in ('responsavel', 'prazo', 'como', 'onde', 'status', 'horas_mes', 'custo'));
  a := a || jsonb_build_object('atualizado_por', public._quem_sou() ->> 'nome', 'atualizado_em', now());
  v_completa := public._acao_completa(a);
  if a ->> 'status' = 'feito' and not v_completa then raise exception 'Complete quem e quando antes de marcar como feita.'; end if;

  v_novo := jsonb_set(d.plano_processos, array['acoes', p_indice::text], a) || jsonb_build_object('atualizado_em', now(), 'atualizado_por', public._quem_sou());
  select count(*) filter (where coalesce(trim(x ->> 'o_que'), '') <> ''), count(*) filter (where x ->> 'status' = 'feito'),
         count(*) filter (where coalesce(trim(x ->> 'o_que'), '') <> '' and not public._acao_completa(x))
    into n_acoes, n_feitas, n_pend from jsonb_array_elements(v_novo -> 'acoes') x;
  v_novo := v_novo || jsonb_build_object('pendentes', n_pend);
  update public.decisoes set plano_processos = v_novo where id = p_id;

  perform public._evento(p_id, 'ação atualizada', (a ->> 'o_que') || ' · ' ||
    case when not v_completa then 'pendente de detalhamento' when a ->> 'status' = 'feito' then 'feita' when a ->> 'status' = 'andamento' then 'em andamento' else 'a fazer' end);
  if d.status = 'execucao' and n_acoes > 0 and n_feitas = n_acoes and n_pend = 0 then
    perform public._notificar(d.criado_por, 'Plano de revisão concluído pelo gestor', d.titulo || ' · todas as ações feitas', '/decisoes/' || p_id);
  end if;
  return jsonb_build_object('completa', v_completa, 'pendentes', n_pend, 'feitas', n_feitas, 'total', n_acoes);
end;
$$;

create or replace function public.f_distribuicao_banco(p_semana smallint, p_unidade smallint default null, p_diretoria smallint default null, p_setor int default null)
returns jsonb language sql stable security definer set search_path = '' as $$
  with b as (
    select b.horas, b.valor, b.setor_id, b.colaborador_id from public.banco_horas b
    where b.semana_id = p_semana and b.horas > 0 and b.setor_id = any (public.setores_visiveis())
      and b.setor_id in (select public.f_setores(p_unidade, p_diretoria, p_setor))
  ),
  s as (select distinct b.setor_id, st.nome || ' · ' || u.nome as nome from b join public.setores st on st.id = b.setor_id join public.unidades u on u.id = st.unidade_id),
  idx as (select setor_id, nome, (row_number() over (order by nome) - 1)::int as i from s)
  select jsonb_build_object(
    'setores', coalesce((select jsonb_agg(nome order by i) from idx), '[]'),
    'setor_ids', coalesce((select jsonb_agg(setor_id order by i) from idx), '[]'),
    'pessoas', coalesce((select jsonb_agg(jsonb_build_array(round(b.horas, 2), round(b.valor, 2), idx.i, b.colaborador_id) order by b.horas) from b join idx using (setor_id)), '[]'),
    'total_pessoas', (select count(*) from public.banco_horas x where x.semana_id = p_semana and x.setor_id = any (public.setores_visiveis())
                      and x.setor_id in (select public.f_setores(p_unidade, p_diretoria, p_setor))));
$$;

-- Notificação ao gestor já diz quantas pessoas a decisão envolve (a lista completa aparece em Decisões)
create or replace function public.f_decisao_criar(p_setor int, p_tipo text, p_titulo text, p_descricao text,
  p_colabs int[], p_meta numeric, p_prazo date)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_gestor uuid; v_setor text;
begin
  if not public._eh_diretoria() then raise exception 'Apenas a diretoria cria decisões.'; end if;
  if not (p_setor = any (public.setores_visiveis())) then raise exception 'Setor fora do seu escopo.'; end if;
  if p_prazo < current_date then raise exception 'O prazo precisa ser uma data futura.'; end if;
  select p.id into v_gestor from public.perfis p where p.papel = 'gestor' and p_setor = any (p.setor_ids) order by p.created_at limit 1;
  select s.nome || ' · ' || u.nome into v_setor from public.setores s join public.unidades u on u.id = s.unidade_id where s.id = p_setor;

  insert into public.decisoes (setor_id, tipo, titulo, descricao, colaborador_ids, meta_reducao, prazo, gestor_id, criado_por, banco_inicial)
  values (p_setor, p_tipo, p_titulo, coalesce(p_descricao, ''), coalesce(p_colabs, '{}'), greatest(coalesce(p_meta, 0.10), 0), p_prazo,
          v_gestor, auth.uid(), public._banco_atual(p_setor, p_colabs))
  returning id into v_id;

  perform public._evento(v_id, 'criada', 'Decisão enviada ao gestor' || case when v_gestor is null then ' (setor sem gestor cadastrado)' else '' end);
  insert into public.notificacoes (usuario_id, titulo, texto, link)
  select p.id, 'Nova decisão da diretoria', p_titulo || ' · ' || v_setor || case when cardinality(coalesce(p_colabs, '{}')) > 0 then ' · ' || cardinality(p_colabs) || ' colaborador(es) listados na decisão' else '' end || ' · prazo ' || to_char(p_prazo, 'DD/MM'), '/gestor/decisoes'
  from public.perfis p where p.papel = 'gestor' and p_setor = any (p.setor_ids);
  return v_id;
end;
$$;

revoke execute on function public._quem_sou() from public, anon;
grant execute on function public._quem_sou() to authenticated;
grant execute on function public.f_decisao_plano(uuid, jsonb, boolean), public.f_decisao_reavaliar(uuid, jsonb, text, boolean), public.f_acao_atualizar(uuid, int, jsonb),
  public.f_distribuicao_banco(smallint, smallint, smallint, int) to authenticated;
grant execute on all functions in schema public to service_role;
-- =====================================================================
-- 29_perfis_rh_consultor.sql
--   • RH: vê o banco de horas da rede toda e as vagas (e responde cada vaga). Não aprova folgas nem importa dados.
--   • Folgas agendadas pelo gestor ficam aprovadas direto (sem etapa do RH).
--   • Consultor: vê só as unidades dele e pode cobrar o gestor (notificação) antes da diretoria.
-- Rode depois do 28. Pode rodar de novo.
-- =====================================================================

-- RH enxerga todos os setores (somente leitura; escrita continua nas funções com regra própria)
create or replace function public.setores_visiveis()
returns int[] language sql stable security definer set search_path = '' as $$
  select coalesce((
    select case p.papel
      when 'mestre'    then (select array_agg(s.id) from public.setores s)
      when 'rh'        then (select array_agg(s.id) from public.setores s)
      when 'diretor'   then (select array_agg(s.id) from public.setores s where s.diretoria_id = any (p.diretoria_ids))
      when 'consultor' then (select array_agg(s.id) from public.setores s where s.unidade_id = any (p.unidade_ids))
      when 'gestor'    then p.setor_ids
    end
    from public.perfis p
    where p.id = (select auth.uid()) and not p.deve_trocar_senha
  ), '{}'::int[]);
$$;

-- Importação e parametrização: só Presidência (mestre) e administradores
create or replace function public._pode_importar()
returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if coalesce(public.meu_papel() <> 'mestre', true) and not public.is_admin() then
    raise exception 'Apenas a Presidência ou administradores importam dados e alteram a parametrização.';
  end if;
end;
$$;

-- Folgas: sem aprovação do RH
alter table public.folgas alter column status set default 'aprovada';
update public.folgas set status = 'aprovada', avaliado_em = coalesce(avaliado_em, now()) where status = 'aguardando_rh';
delete from public.notificacoes where link = '/rh/folgas';

create or replace function public.f_folgas_agendar(p_colabs int[], p_dias jsonb, p_decisao uuid default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare c record; x jsonb; v_dia date; v_tipo text; v_h numeric; n int := 0; tot numeric := 0;
begin
  for c in select col.id, col.setor_id, coalesce(e.escala, '5x2') as escala, coalesce(e.inicio_ciclo, date '2026-12-01') as ini
           from public.colaboradores col left join public.escalas e on e.colaborador_id = col.id where col.id = any (p_colabs) loop
    if not public._eh_gestor_de(c.setor_id) then raise exception 'Pessoa fora da sua equipe.'; end if;
    for x in select * from jsonb_array_elements(p_dias) loop
      v_dia := (x ->> 'dia')::date; v_tipo := x ->> 'tipo';
      if v_dia < current_date or not public.trabalha(c.escala, c.ini, v_dia) then continue; end if;
      v_h := case when v_tipo = 'dia' then public.jornada(c.escala) else least(greatest((x ->> 'horas')::numeric, 1), public.jornada(c.escala) - 1) end;
      update public.folgas set status = 'cancelada' where colaborador_id = c.id and dia = v_dia and status <> 'cancelada';
      insert into public.folgas (colaborador_id, setor_id, dia, tipo, horas, decisao_id, criado_por, status, avaliado_por, avaliado_em)
      values (c.id, c.setor_id, v_dia, v_tipo, round(v_h, 2), p_decisao, auth.uid(), 'aprovada', auth.uid(), now());
      n := n + 1; tot := tot + v_h;
    end loop;
  end loop;
  return jsonb_build_object('dias', n, 'horas', round(tot, 2));
end;
$$;

-- Consultor (e diretoria) cobra o gestor do setor: notificação a todos os gestores do setor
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
  perform public.f_auditar('Gestor cobrado', v_setor || ' · ' || left(trim(p_texto), 200), false);
  return n;
end;
$$;

revoke execute on function public.f_cobrar_gestor(int, text) from public, anon;
grant execute on function public.f_cobrar_gestor(int, text), public.f_folgas_agendar(int[], jsonb, uuid) to authenticated;
grant execute on all functions in schema public to service_role;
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
