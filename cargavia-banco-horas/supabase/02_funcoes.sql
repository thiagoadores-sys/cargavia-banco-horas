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
