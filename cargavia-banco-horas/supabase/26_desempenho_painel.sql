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
