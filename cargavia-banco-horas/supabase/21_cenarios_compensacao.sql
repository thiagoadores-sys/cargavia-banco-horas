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
