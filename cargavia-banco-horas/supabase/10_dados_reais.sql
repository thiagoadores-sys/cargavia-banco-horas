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
