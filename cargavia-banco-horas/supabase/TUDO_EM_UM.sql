-- CARGAVIA · TUDO EM UM (00 a 07 na ordem). Cole inteiro no SQL Editor e clique em Run. Pode rodar de novo.

-- >>>>>>>>>>>>>>>>>>>> 00_limpar.sql
-- =====================================================================
-- 00_limpar.sql — Apaga as tabelas e funções da Cargavia para recomeçar.
-- Seguro para rodar num projeto vazio. Os usuários de login (auth.users)
-- são mantidos; o 05 recria os perfis deles.
-- =====================================================================
drop schema if exists seed cascade;
drop trigger if exists ao_criar_usuario on auth.users;
drop table if exists
  public.auditoria, public.importacoes, public.regras_custo,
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

-- >>>>>>>>>>>>>>>>>>>> 01_schema.sql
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

-- >>>>>>>>>>>>>>>>>>>> 02_funcoes.sql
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
  left join public.quadro q on q.setor_id = st.id and q.semana_id = p_semana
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

-- >>>>>>>>>>>>>>>>>>>> 03_dados_ficticios.sql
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

-- >>>>>>>>>>>>>>>>>>>> 04_fluxo.sql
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

-- >>>>>>>>>>>>>>>>>>>> 05_usuarios_teste.sql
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

-- >>>>>>>>>>>>>>>>>>>> 06_dados_fluxo.sql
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

-- >>>>>>>>>>>>>>>>>>>> 07_complementos.sql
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
    insert into public.quadro (semana_id, setor_id, limite, ocupado) select v_sem, setor_id, limite, ocupado from public.quadro where semana_id = v_sem - 1;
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
