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
