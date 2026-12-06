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
