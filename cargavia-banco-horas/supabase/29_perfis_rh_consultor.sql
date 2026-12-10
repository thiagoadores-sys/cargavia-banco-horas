-- =====================================================================
-- 29_perfis_rh_consultor.sql
--   • RH: vê o banco de horas da rede toda e as vagas (e responde cada vaga). Não aprova folgas nem importa dados.
--   • Folgas agendadas pelo gestor ficam aprovadas direto (sem etapa do RH).
--   • Consultor: vê só as unidades dele e pode cobrar o gestor (notificação) antes da diretoria.
-- Rode depois do 28. Pode rodar de novo.
-- =====================================================================

-- RH enxerga todos os setores (somente leitura; escrita continua nas funções com regra própria)
create or replace function public.setores_visiveis()
returns int[] language sql stable security definer set search_path = '' as $$
  select coalesce((
    select case p.papel
      when 'mestre'    then (select array_agg(s.id) from public.setores s)
      when 'rh'        then (select array_agg(s.id) from public.setores s)
      when 'diretor'   then (select array_agg(s.id) from public.setores s where s.diretoria_id = any (p.diretoria_ids))
      when 'consultor' then (select array_agg(s.id) from public.setores s where s.unidade_id = any (p.unidade_ids))
      when 'gestor'    then p.setor_ids
    end
    from public.perfis p
    where p.id = (select auth.uid()) and not p.deve_trocar_senha
  ), '{}'::int[]);
$$;

-- Importação e parametrização: só Presidência (mestre) e administradores
create or replace function public._pode_importar()
returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if coalesce(public.meu_papel() <> 'mestre', true) and not public.is_admin() then
    raise exception 'Apenas a Presidência ou administradores importam dados e alteram a parametrização.';
  end if;
end;
$$;

-- Folgas: sem aprovação do RH
alter table public.folgas alter column status set default 'aprovada';
update public.folgas set status = 'aprovada', avaliado_em = coalesce(avaliado_em, now()) where status = 'aguardando_rh';
delete from public.notificacoes where link = '/rh/folgas';

create or replace function public.f_folgas_agendar(p_colabs int[], p_dias jsonb, p_decisao uuid default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare c record; x jsonb; v_dia date; v_tipo text; v_h numeric; n int := 0; tot numeric := 0;
begin
  for c in select col.id, col.setor_id, coalesce(e.escala, '5x2') as escala, coalesce(e.inicio_ciclo, date '2026-12-01') as ini
           from public.colaboradores col left join public.escalas e on e.colaborador_id = col.id where col.id = any (p_colabs) loop
    if not public._eh_gestor_de(c.setor_id) then raise exception 'Pessoa fora da sua equipe.'; end if;
    for x in select * from jsonb_array_elements(p_dias) loop
      v_dia := (x ->> 'dia')::date; v_tipo := x ->> 'tipo';
      if v_dia < current_date or not public.trabalha(c.escala, c.ini, v_dia) then continue; end if;
      v_h := case when v_tipo = 'dia' then public.jornada(c.escala) else least(greatest((x ->> 'horas')::numeric, 1), public.jornada(c.escala) - 1) end;
      update public.folgas set status = 'cancelada' where colaborador_id = c.id and dia = v_dia and status <> 'cancelada';
      insert into public.folgas (colaborador_id, setor_id, dia, tipo, horas, decisao_id, criado_por, status, avaliado_por, avaliado_em)
      values (c.id, c.setor_id, v_dia, v_tipo, round(v_h, 2), p_decisao, auth.uid(), 'aprovada', auth.uid(), now());
      n := n + 1; tot := tot + v_h;
    end loop;
  end loop;
  return jsonb_build_object('dias', n, 'horas', round(tot, 2));
end;
$$;

-- Consultor (e diretoria) cobra o gestor do setor: notificação a todos os gestores do setor
create or replace function public.f_cobrar_gestor(p_setor int, p_texto text)
returns int language plpgsql security definer set search_path = '' as $$
declare v_setor text; n int;
begin
  if coalesce(public.meu_papel() not in ('consultor', 'mestre', 'diretor'), true) then raise exception 'Apenas consultor ou diretoria cobram gestores.'; end if;
  if not (p_setor = any (public.setores_visiveis())) then raise exception 'Setor fora do seu escopo.'; end if;
  if coalesce(trim(p_texto), '') = '' then raise exception 'Escreva o que o gestor precisa responder.'; end if;
  if exists (select 1 from public.notificacoes nt join public.perfis g on g.id = nt.usuario_id
             where g.papel = 'gestor' and p_setor = any (g.setor_ids) and nt.titulo = 'Cobrança de pendências' and nt.criada_em > now() - interval '12 hours') then
    raise exception 'Este gestor já foi cobrado nas últimas 12 horas.';
  end if;
  select s.nome || ' · ' || u.nome into v_setor from public.setores s join public.unidades u on u.id = s.unidade_id where s.id = p_setor;
  insert into public.notificacoes (usuario_id, titulo, texto, link)
  select g.id, 'Cobrança de pendências', left(trim(p_texto), 400) || ' · cobrado por ' || coalesce((select nullif(trim(nome), '') from public.perfis where id = auth.uid()), 'consultor'), '/acoes?filtro=pendente'
  from public.perfis g where g.papel = 'gestor' and p_setor = any (g.setor_ids);
  get diagnostics n = row_count;
  if n = 0 then raise exception 'Este setor não tem gestor cadastrado.'; end if;
  perform public.f_auditar('Gestor cobrado', v_setor || ' · ' || left(trim(p_texto), 200), false);
  return n;
end;
$$;

revoke execute on function public.f_cobrar_gestor(int, text) from public, anon;
grant execute on function public.f_cobrar_gestor(int, text), public.f_folgas_agendar(int[], jsonb, uuid) to authenticated;
grant execute on all functions in schema public to service_role;
