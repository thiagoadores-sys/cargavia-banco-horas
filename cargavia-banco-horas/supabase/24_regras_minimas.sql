-- =====================================================================
-- 24_regras_minimas.sql — Regras mínimas do plano de revisão
--   • ao menos 1 causa na espinha de peixe e 1 ação marcada para cada causa
--   • ao menos 3 dos 5 porquês respondidos (causa raiz em branco = último porquê)
--   • ao menos 1 ação preenchida (o quê, quem, quando; na redistribuição, as demandas e quem assume)
--   • as demais ações podem ficar pendentes de detalhamento e são completadas depois
-- Rode depois do 23. Pode rodar de novo.
-- =====================================================================

create or replace function public._titulo_6m(p_id text)
returns text language sql immutable set search_path = '' as $$
  select case p_id when 'metodo' then 'Método' when 'mao_obra' then 'Mão de obra' when 'maquina' then 'Máquina / sistemas'
    when 'material' then 'Material / informação' when 'medicao' then 'Medição' when 'meio' then 'Meio ambiente' else p_id end;
$$;

create or replace function public._acao_completa(a jsonb)
returns boolean language sql immutable set search_path = '' as $$
  select coalesce(trim(a ->> 'o_que'), '') <> '' and coalesce(trim(a ->> 'responsavel'), '') <> '' and coalesce(a ->> 'prazo', '') <> ''
    and (a ->> 'tipo' is distinct from 'Redistribuir tarefa' or (
      public._causa_concentracao(a ->> 'por_que') and coalesce(a -> 'de', 'null') <> 'null'
      and case when jsonb_array_length(coalesce(a -> 'demandas', '[]')) > 0
        then not exists (select 1 from jsonb_array_elements(a -> 'demandas') dm where coalesce(trim(dm ->> 'texto'), '') = '' or coalesce(dm -> 'para', 'null') = 'null')
        else coalesce(a -> 'para', 'null') <> 'null' end));
$$;

create or replace function public.f_decisao_plano(p_id uuid, p_plano jsonb, p_enviar boolean default false)
returns text language plpgsql security definer set search_path = '' as $$
declare
  d public.decisoes; v_novo jsonb; v_validar boolean; n_diag int; n_ver int; n_acoes int; n_ok int; n_feitas int; v_meta numeric; n_causas int; n_princ int; n_red int; v_score int; v_banco numeric; n_porques int; n_sem_acao int; n_pend int; v_plano jsonb;
begin
  select * into d from public.decisoes where id = p_id for update;
  if d.id is null then raise exception 'Decisão não encontrada.'; end if;
  if d.tipo <> 'processos' then raise exception 'Esta decisão não é de revisão de processos.'; end if;
  if not public._eh_gestor_de(d.setor_id) then raise exception 'Você não é gestor deste setor.'; end if;
  if d.status not in ('aguardando', 'execucao') then raise exception 'O plano só pode ser editado enquanto a decisão aguarda resposta ou está em execução.'; end if;

  v_validar := p_enviar or d.status = 'execucao';
  select count(*), count(*) filter (where (i ->> 'verificado')::boolean) into n_diag, n_ver from jsonb_array_elements(coalesce(p_plano -> 'diagnostico', '[]')) i;
  select count(*), count(*) filter (where a ->> 'status' = 'feito')
    into n_acoes, n_feitas from jsonb_array_elements(coalesce(p_plano -> 'acoes', '[]')) a where coalesce(trim(a ->> 'o_que'), '') <> '';
  v_meta := nullif(p_plano ->> 'meta_pct', '')::numeric;
  -- Redistribuição: só para causas de concentração; precisa de quem sai e, em cada demanda, de quem assume
  -- Redistribuição só para causas de concentração (regra fixa); dados faltando = ação pendente
  select count(*) into n_red from jsonb_array_elements(coalesce(p_plano -> 'acoes', '[]')) a
    where a ->> 'tipo' = 'Redistribuir tarefa' and not public._causa_concentracao(a ->> 'por_que');
  -- Ação preenchida: o quê, quem, quando e, na redistribuição, de quem sai e quem assume cada demanda
  select count(*) filter (where public._acao_completa(a)), count(*) filter (where coalesce(trim(a ->> 'o_que'), '') <> '' and not public._acao_completa(a))
    into n_ok, n_pend from jsonb_array_elements(coalesce(p_plano -> 'acoes', '[]')) a;
  select count(*) into n_porques from jsonb_array_elements_text(coalesce(p_plano -> 'porques', '[]')) q where trim(q) <> '';
  -- Causas sem nenhuma ação marcada
  select count(*) into n_sem_acao
  from jsonb_each(coalesce(p_plano -> 'ishikawa', '{}')) cat, jsonb_array_elements(cat.value) c
  where not exists (select 1 from jsonb_array_elements(coalesce(p_plano -> 'acoes', '[]')) a
    where coalesce(trim(a ->> 'o_que'), '') <> '' and a ->> 'por_que' = public._titulo_6m(cat.key) || ': ' || (c ->> 'texto'));
  select count(*), count(*) filter (where (c ->> 'principal')::boolean) into n_causas, n_princ
    from jsonb_each(coalesce(p_plano -> 'ishikawa', '{}')) cat, jsonb_array_elements(cat.value) c;

  if v_validar then
    if n_causas < 1 then raise exception 'Marque ao menos 1 causa na espinha de peixe.'; end if;
    if n_porques < 3 then raise exception 'Responda ao menos 3 dos 5 porquês (% respondidos).', n_porques; end if;
    if n_sem_acao > 0 then raise exception 'Marque ao menos 1 ação para cada causa (% causa(s) sem ação).', n_sem_acao; end if;
    if n_red > 0 then raise exception 'Redistribuição de demandas só vale para causas de concentração ou distribuição de tarefas.'; end if;
    if n_ok = 0 then raise exception 'Preencha ao menos 1 ação completa (o quê, quem e quando). As demais podem ficar pendentes.'; end if;
    if coalesce(v_meta, 0) <= 0 or v_meta > 100 then raise exception 'Informe a meta de redução do banco (1 a 100%%).'; end if;
    if coalesce(p_plano ->> 'reavaliacao', '') = '' then raise exception 'Informe a data de reavaliação.'; end if;
  end if;
  -- Causa raiz em branco: vale o último porquê respondido
  v_plano := p_plano;
  if coalesce(trim(v_plano ->> 'causa_raiz'), '') = '' then
    v_plano := v_plano || jsonb_build_object('causa_raiz', (select q from jsonb_array_elements_text(coalesce(p_plano -> 'porques', '[]')) with ordinality t(q, n) where trim(q) <> '' order by n desc limit 1));
  end if;

  v_score := public._score_ishikawa(v_plano -> 'ishikawa');
  select sum(b.horas) into v_banco from public.banco_horas b where b.setor_id = d.setor_id and b.semana_id = (select max(id) from public.semanas);
  v_novo := (v_plano - 'avaliacoes' - 'proxima_avaliacao' - 'resolvido_em') || jsonb_build_object('atualizado_em', now(), 'score', v_score, 'pendentes', n_pend,
    'enviado_em', coalesce(d.plano_processos -> 'enviado_em', case when p_enviar then to_jsonb(now()) else 'null'::jsonb end),
    'avaliacoes', coalesce(d.plano_processos -> 'avaliacoes', case when p_enviar then jsonb_build_array(jsonb_build_object('data', current_date, 'score', v_score, 'banco', round(v_banco, 2), 'comentario', 'Avaliação inicial')) else '[]'::jsonb end),
    'proxima_avaliacao', coalesce(d.plano_processos -> 'proxima_avaliacao', case when p_enviar then to_jsonb(current_date + 7) else 'null'::jsonb end),
    'resolvido_em', coalesce(d.plano_processos -> 'resolvido_em', 'null'::jsonb));
  update public.decisoes set plano_processos = v_novo where id = p_id;

  if p_enviar and d.status = 'aguardando' then
    update public.decisoes set status = 'execucao', respondido_em = now(), meta_reducao = round(v_meta / 100, 4),
      resposta = 'Plano de revisão enviado: ' || n_acoes || ' ações, meta −' || trim_scale(v_meta) || '% até ' || to_char((p_plano ->> 'reavaliacao')::date, 'DD/MM')
    where id = p_id;
    perform public._evento(p_id, 'plano enviado', n_acoes || ' ações (' || n_pend || ' pendentes) · score ' || v_score || ' · meta −' || trim_scale(v_meta) || '% · 1ª reavaliação ' || to_char(current_date + 7, 'DD/MM'));
    perform public._notificar(d.criado_por, 'Plano de revisão recebido', d.titulo, '/decisoes/' || p_id);
    return 'execucao';
  elsif d.status = 'execucao' then
    perform public._evento(p_id, 'plano atualizado', n_feitas || ' de ' || n_acoes || ' ações concluídas' || case when n_pend > 0 then ' · ' || n_pend || ' pendentes de detalhamento' else '' end);
    if n_feitas = n_acoes and n_acoes > 0 and n_pend = 0 then
      perform public._notificar(d.criado_por, 'Plano de revisão concluído pelo gestor', d.titulo || ' · todas as ações feitas', '/decisoes/' || p_id);
    end if;
  end if;
  return d.status;
end;
$$;

revoke execute on function public.f_decisao_plano(uuid, jsonb, boolean) from public, anon;
grant execute on function public.f_decisao_plano(uuid, jsonb, boolean) to authenticated;
grant execute on all functions in schema public to service_role;

revoke execute on function public._titulo_6m(text), public._acao_completa(jsonb) from public, anon, authenticated;
grant execute on function public.f_decisao_plano(uuid, jsonb, boolean) to authenticated;
grant execute on all functions in schema public to service_role;
