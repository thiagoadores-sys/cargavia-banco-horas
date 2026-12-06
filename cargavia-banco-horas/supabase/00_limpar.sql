-- =====================================================================
-- 00_limpar.sql — Apaga as tabelas e funções da Cargavia para recomeçar.
-- Seguro para rodar num projeto vazio. Os usuários de login (auth.users)
-- são mantidos; o 05 recria os perfis deles.
-- =====================================================================
drop schema if exists seed cascade;
drop trigger if exists ao_criar_usuario on auth.users;
drop table if exists
  public.convencao_vinculos, public.absenteismo, public.ferias_periodos, public.banco_lancamentos, public.remuneracoes, public.feriados, public.convencoes,
  public.vagas, public.vagas_prioridade, public.quadro_novo, public.auditoria, public.importacoes, public.regras_custo,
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
