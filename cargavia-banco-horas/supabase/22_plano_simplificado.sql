-- =====================================================================
-- 22_plano_simplificado.sql — Plano de revisão em 3 passos
-- O gestor responde a espinha de peixe (com nota GUT), os cinco porquês a partir da causa
-- de maior nota e monta o plano de ação. Redistribuição exige de quem sai e quem assume.
-- Deixam de ser obrigatórios: definição do problema e checklist de 6 pontos.
-- Rode depois do 21. Pode rodar de novo.
-- =====================================================================

create or replace function public.f_decisao_plano(p_id uuid, p_plano jsonb, p_enviar boolean default false)
returns text language plpgsql security definer set search_path = '' as $$
declare
  d public.decisoes; v_novo jsonb; v_validar boolean; n_diag int; n_ver int; n_acoes int; n_ok int; n_feitas int; v_meta numeric; n_causas int; n_princ int; n_red int;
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
  select count(*) into n_red from jsonb_array_elements(coalesce(p_plano -> 'acoes', '[]')) a
    where a ->> 'tipo' = 'Redistribuir tarefa' and (a -> 'de' is null or a -> 'de' = 'null' or a -> 'para' is null or a -> 'para' = 'null');
  select count(*), count(*) filter (where (c ->> 'principal')::boolean) into n_causas, n_princ
    from jsonb_each(coalesce(p_plano -> 'ishikawa', '{}')) cat, jsonb_array_elements(cat.value) c;

  if v_validar then
    if n_causas < 3 then raise exception 'Liste ao menos 3 causas na espinha de peixe (% até agora).', n_causas; end if;
    if coalesce(trim(p_plano ->> 'causa_raiz'), '') = '' then raise exception 'Defina a causa raiz nos cinco porquês (etapa 2).'; end if;
    if n_red > 0 then raise exception 'Nas ações de redistribuição, escolha de quem sai a tarefa e quem assume.'; end if;
    if n_ok = 0 then raise exception 'Inclua ao menos uma ação com o que fazer, responsável e prazo.'; end if;
    if n_ok < n_acoes then raise exception 'Toda ação precisa de o que fazer, responsável e prazo.'; end if;
    if coalesce(v_meta, 0) <= 0 or v_meta > 100 then raise exception 'Informe a meta de redução do banco (1 a 100%%).'; end if;
    if coalesce(p_plano ->> 'reavaliacao', '') = '' then raise exception 'Informe a data de reavaliação.'; end if;
  end if;

  v_novo := p_plano || jsonb_build_object('atualizado_em', now(),
    'enviado_em', coalesce(d.plano_processos -> 'enviado_em', case when p_enviar then to_jsonb(now()) else 'null'::jsonb end));
  update public.decisoes set plano_processos = v_novo where id = p_id;

  if p_enviar and d.status = 'aguardando' then
    update public.decisoes set status = 'execucao', respondido_em = now(), meta_reducao = round(v_meta / 100, 4),
      resposta = 'Plano de revisão enviado: ' || n_acoes || ' ações, meta −' || trim_scale(v_meta) || '% até ' || to_char((p_plano ->> 'reavaliacao')::date, 'DD/MM')
    where id = p_id;
    perform public._evento(p_id, 'plano enviado', n_acoes || ' ações · meta −' || trim_scale(v_meta) || '% · reavaliação ' || to_char((p_plano ->> 'reavaliacao')::date, 'DD/MM'));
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
