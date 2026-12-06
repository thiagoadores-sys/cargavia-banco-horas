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
