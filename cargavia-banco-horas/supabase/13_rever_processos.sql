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
