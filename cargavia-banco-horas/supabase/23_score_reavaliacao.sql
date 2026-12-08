-- =====================================================================
-- 23_score_reavaliacao.sql — Score do problema e reavaliação a cada 7 dias
--   • score do problema (0 a 100) = média das notas GUT das causas ÷ 125 (abaixo de 25 = controlado)
--   • ao enviar o plano: avaliação inicial e próxima avaliação em 7 dias
--   • f_decisao_reavaliar: o gestor dá as notas de novo; novo score, banco do setor, comentário;
--     próxima avaliação em +7 dias até marcar como resolvido (score abaixo de 25 ou todas as ações feitas)
--   • lembrete diário (pg_cron, 8h de Brasília) para avaliações vencidas; Presidência avisada após 3 dias de atraso
--   • redistribuição de demandas só para causas de concentração ou distribuição de tarefas
-- Rode depois do 22. Pode rodar de novo.
-- =====================================================================

create or replace function public._score_ishikawa(p jsonb)
returns int language sql immutable set search_path = '' as $$
  select coalesce(round(avg(
    coalesce((c ->> 'g')::numeric, case c ->> 'impacto' when 'alto' then 5 when 'baixo' then 1 else 3 end)
    * coalesce((c ->> 'u')::numeric, 3) * coalesce((c ->> 't')::numeric, 3)) / 125 * 100)::int, 0)
  from jsonb_each(coalesce(p, '{}')) cat, jsonb_array_elements(cat.value) c;
$$;

create or replace function public._causa_concentracao(p_por_que text)
returns boolean language sql immutable set search_path = '' as $$
  select coalesce(p_por_que, '') ~ '(Conhecimento concentrado, sem backup|Distribuição desigual de tarefas|Tarefas fora da função|Ausências sem cobertura)$';
$$;

create or replace function public.f_decisao_plano(p_id uuid, p_plano jsonb, p_enviar boolean default false)
returns text language plpgsql security definer set search_path = '' as $$
declare
  d public.decisoes; v_novo jsonb; v_validar boolean; n_diag int; n_ver int; n_acoes int; n_ok int; n_feitas int; v_meta numeric; n_causas int; n_princ int; n_red int; v_score int; v_banco numeric;
begin
  select * into d from public.decisoes where id = p_id for update;
  if d.id is null then raise exception 'Decisão não encontrada.'; end if;
  if d.tipo <> 'processos' then raise exception 'Esta decisão não é de revisão de processos.'; end if;
  if not public._eh_gestor_de(d.setor_id) then raise exception 'Você não é gestor deste setor.'; end if;
  if d.status not in ('aguardando', 'execucao') then raise exception 'O plano só pode ser editado enquanto a decisão aguarda resposta ou está em execução.'; end if;

  v_validar := p_enviar or d.status = 'execucao';
  select count(*), count(*) filter (where (i ->> 'verificado')::boolean) into n_diag, n_ver from jsonb_array_elements(coalesce(p_plano -> 'diagnostico', '[]')) i;
  select count(*), count(*) filter (where coalesce(trim(a ->> 'o_que'), '') <> '' and coalesce(trim(a ->> 'responsavel'), '') <> '' and coalesce(a ->> 'prazo', '') <> ''),
         count(*) filter (where a ->> 'status' = 'feito')
    into n_acoes, n_ok, n_feitas from jsonb_array_elements(coalesce(p_plano -> 'acoes', '[]')) a;
  v_meta := nullif(p_plano ->> 'meta_pct', '')::numeric;
  -- Redistribuição: só para causas de concentração; precisa de quem sai e, em cada demanda, de quem assume
  select count(*) into n_red from jsonb_array_elements(coalesce(p_plano -> 'acoes', '[]')) a
    where a ->> 'tipo' = 'Redistribuir tarefa' and (
      not public._causa_concentracao(a ->> 'por_que')
      or coalesce(a -> 'de', 'null') = 'null'
      or (jsonb_array_length(coalesce(a -> 'demandas', '[]')) = 0 and coalesce(a -> 'para', 'null') = 'null')
      or exists (select 1 from jsonb_array_elements(coalesce(a -> 'demandas', '[]')) dm where coalesce(trim(dm ->> 'texto'), '') = '' or coalesce(dm -> 'para', 'null') = 'null'));
  select count(*), count(*) filter (where (c ->> 'principal')::boolean) into n_causas, n_princ
    from jsonb_each(coalesce(p_plano -> 'ishikawa', '{}')) cat, jsonb_array_elements(cat.value) c;

  if v_validar then
    if n_causas < 3 then raise exception 'Liste ao menos 3 causas na espinha de peixe (% até agora).', n_causas; end if;
    if coalesce(trim(p_plano ->> 'causa_raiz'), '') = '' then raise exception 'Defina a causa raiz nos cinco porquês (etapa 2).'; end if;
    if n_red > 0 then raise exception 'Redistribuição: ligue a ação a uma causa de concentração e informe de quem saem as demandas, cada demanda e quem assume.'; end if;
    if n_ok = 0 then raise exception 'Inclua ao menos uma ação com o que fazer, responsável e prazo.'; end if;
    if n_ok < n_acoes then raise exception 'Toda ação precisa de o que fazer, responsável e prazo.'; end if;
    if coalesce(v_meta, 0) <= 0 or v_meta > 100 then raise exception 'Informe a meta de redução do banco (1 a 100%%).'; end if;
    if coalesce(p_plano ->> 'reavaliacao', '') = '' then raise exception 'Informe a data de reavaliação.'; end if;
  end if;

  -- Campos controlados pelo servidor (score e reavaliações) não são sobrescritos pelo formulário
  v_score := public._score_ishikawa(p_plano -> 'ishikawa');
  select sum(b.horas) into v_banco from public.banco_horas b where b.setor_id = d.setor_id and b.semana_id = (select max(id) from public.semanas);
  v_novo := (p_plano - 'avaliacoes' - 'proxima_avaliacao' - 'resolvido_em') || jsonb_build_object('atualizado_em', now(), 'score', v_score,
    'enviado_em', coalesce(d.plano_processos -> 'enviado_em', case when p_enviar then to_jsonb(now()) else 'null'::jsonb end),
    'avaliacoes', coalesce(d.plano_processos -> 'avaliacoes', case when p_enviar then jsonb_build_array(jsonb_build_object('data', current_date, 'score', v_score, 'banco', round(v_banco, 2), 'comentario', 'Avaliação inicial')) else '[]'::jsonb end),
    'proxima_avaliacao', coalesce(d.plano_processos -> 'proxima_avaliacao', case when p_enviar then to_jsonb(current_date + 7) else 'null'::jsonb end),
    'resolvido_em', coalesce(d.plano_processos -> 'resolvido_em', 'null'::jsonb));
  update public.decisoes set plano_processos = v_novo where id = p_id;

  if p_enviar and d.status = 'aguardando' then
    update public.decisoes set status = 'execucao', respondido_em = now(), meta_reducao = round(v_meta / 100, 4),
      resposta = 'Plano de revisão enviado: ' || n_acoes || ' ações, meta −' || trim_scale(v_meta) || '% até ' || to_char((p_plano ->> 'reavaliacao')::date, 'DD/MM')
    where id = p_id;
    perform public._evento(p_id, 'plano enviado', n_acoes || ' ações · score ' || v_score || ' · meta −' || trim_scale(v_meta) || '% · 1ª reavaliação ' || to_char(current_date + 7, 'DD/MM'));
    perform public._notificar(d.criado_por, 'Plano de revisão recebido', d.titulo, '/decisoes/' || p_id);
    return 'execucao';
  elsif d.status = 'execucao' then
    perform public._evento(p_id, 'plano atualizado', n_feitas || ' de ' || n_acoes || ' ações concluídas');
    if n_feitas = n_acoes and n_acoes > 0 then
      perform public._notificar(d.criado_por, 'Plano de revisão concluído pelo gestor', d.titulo || ' · todas as ações feitas', '/decisoes/' || p_id);
    end if;
  end if;
  return d.status;
end;
$$;

revoke execute on function public.f_decisao_plano(uuid, jsonb, boolean) from public, anon;
grant execute on function public.f_decisao_plano(uuid, jsonb, boolean) to authenticated;
grant execute on all functions in schema public to service_role;

create or replace function public.f_decisao_reavaliar(p_id uuid, p_ishikawa jsonb, p_comentario text, p_resolvido boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare d public.decisoes; v_score int; v_banco numeric; v_feitas boolean; v_res boolean; v_ant int;
begin
  select * into d from public.decisoes where id = p_id for update;
  if d.id is null or d.tipo <> 'processos' then raise exception 'Plano de revisão não encontrado.'; end if;
  if not public._eh_gestor_de(d.setor_id) then raise exception 'Você não é gestor deste setor.'; end if;
  if d.status <> 'execucao' or d.plano_processos is null then raise exception 'A reavaliação começa depois que o plano é enviado.'; end if;
  if d.plano_processos ->> 'resolvido_em' is not null then raise exception 'Este problema já foi marcado como resolvido.'; end if;
  if coalesce(trim(p_comentario), '') = '' then raise exception 'Conte em uma frase o que mudou desde a última avaliação.'; end if;

  v_score := public._score_ishikawa(p_ishikawa);
  v_ant := (d.plano_processos #>> '{score}')::int;
  select sum(b.horas) into v_banco from public.banco_horas b where b.setor_id = d.setor_id and b.semana_id = (select max(id) from public.semanas);
  select coalesce(bool_and(a ->> 'status' = 'feito'), false) into v_feitas from jsonb_array_elements(coalesce(d.plano_processos -> 'acoes', '[]')) a;
  v_res := p_resolvido;
  if v_res and v_score >= 25 and not v_feitas then
    raise exception 'Para marcar como resolvido, o score precisa estar abaixo de 25 (hoje %) ou todas as ações precisam estar feitas.', v_score;
  end if;

  update public.decisoes set plano_processos = plano_processos || jsonb_build_object(
      'ishikawa', p_ishikawa, 'score', v_score, 'atualizado_em', now(),
      'avaliacoes', coalesce(plano_processos -> 'avaliacoes', '[]') || jsonb_build_array(jsonb_build_object(
        'data', current_date, 'score', v_score, 'banco', round(v_banco, 2), 'comentario', trim(p_comentario), 'resolvido', v_res)),
      'proxima_avaliacao', case when v_res then 'null'::jsonb else to_jsonb(current_date + 7) end,
      'resolvido_em', case when v_res then to_jsonb(current_date) else 'null'::jsonb end)
  where id = p_id;
  perform public._evento(p_id, case when v_res then 'problema resolvido' else 'reavaliação' end,
    'score ' || coalesce(v_ant::text, '–') || ' → ' || v_score || case when v_res then '' else ' · próxima em ' || to_char(current_date + 7, 'DD/MM') end);
  perform public._notificar(d.criado_por, case when v_res then 'Problema resolvido pelo gestor' else 'Reavaliação do plano de revisão' end,
    d.titulo || ' · score ' || coalesce(v_ant::text, '–') || ' → ' || v_score, '/decisoes/' || p_id);
  return jsonb_build_object('score', v_score, 'anterior', v_ant, 'resolvido', v_res, 'proxima', case when v_res then null else current_date + 7 end);
end;
$$;

-- Lembrete diário: gestor com reavaliação vencida; Presidência quando passa de 3 dias
create or replace function public.f_lembrar_reavaliacoes()
returns int language plpgsql security definer set search_path = '' as $$
declare r record; n int := 0;
begin
  for r in
    select d.id, d.setor_id, d.titulo, d.criado_por, (d.plano_processos ->> 'proxima_avaliacao')::date as prox
    from public.decisoes d
    where d.tipo = 'processos' and d.status = 'execucao' and d.plano_processos ->> 'resolvido_em' is null
      and (d.plano_processos ->> 'proxima_avaliacao')::date <= current_date
  loop
    insert into public.notificacoes (usuario_id, titulo, texto, link)
    select p.id, 'Reavaliação do plano vencida', r.titulo || ' · era para ' || to_char(r.prox, 'DD/MM'), '/gestor/decisoes/' || r.id || '/plano'
    from public.perfis p
    where p.papel = 'gestor' and r.setor_id = any (p.setor_ids)
      and not exists (select 1 from public.notificacoes x where x.usuario_id = p.id and x.link = '/gestor/decisoes/' || r.id || '/plano' and x.criada_em::date = current_date);
    if current_date - r.prox >= 3 then
      insert into public.notificacoes (usuario_id, titulo, texto, link)
      select r.criado_por, 'Gestor com reavaliação atrasada', r.titulo || ' · ' || (current_date - r.prox) || ' dias de atraso', '/decisoes/' || r.id
      where r.criado_por is not null and not exists (select 1 from public.notificacoes x where x.usuario_id = r.criado_por and x.link = '/decisoes/' || r.id
        and x.titulo = 'Gestor com reavaliação atrasada' and x.criada_em::date = current_date);
    end if;
    n := n + 1;
  end loop;
  return n;
end;
$$;

-- Agenda diária às 11h UTC (8h de Brasília), quando o pg_cron estiver disponível
do $$
begin
  begin
    create extension if not exists pg_cron;
  exception when others then raise notice 'pg_cron indisponível: lembrete diário não agendado'; return;
  end;
  perform cron.unschedule(jobid) from cron.job where jobname = 'lembrar-reavaliacoes';
  perform cron.schedule('lembrar-reavaliacoes', '0 11 * * *', 'select public.f_lembrar_reavaliacoes()');
end $$;

revoke execute on function public.f_lembrar_reavaliacoes(), public._score_ishikawa(jsonb), public._causa_concentracao(text) from public, anon, authenticated;
revoke execute on function public.f_decisao_reavaliar(uuid, jsonb, text, boolean) from public, anon;
grant execute on function public.f_decisao_reavaliar(uuid, jsonb, text, boolean), public.f_decisao_plano(uuid, jsonb, boolean) to authenticated;
grant execute on all functions in schema public to service_role;
