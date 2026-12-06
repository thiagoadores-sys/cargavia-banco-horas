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
