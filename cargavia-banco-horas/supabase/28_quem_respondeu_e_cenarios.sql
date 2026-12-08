-- =====================================================================
-- 28_quem_respondeu_e_cenarios.sql
--   • Plano de revisão guarda quem preencheu, quem enviou, quem fez cada reavaliação e quem atualizou cada ação
--     (pode haver mais de um gestor no mesmo setor)
--   • f_distribuicao_banco devolve também o colaborador e o setor, para transformar o cenário em decisão
--   • f_decisao_criar: a notificação informa quantos colaboradores a decisão envolve
-- Rode depois do 27. Pode rodar de novo.
-- =====================================================================

create or replace function public._quem_sou()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', p.id, 'nome', coalesce(nullif(trim(p.nome), ''), p.email)) from public.perfis p where p.id = auth.uid();
$$;

create or replace function public.f_decisao_plano(p_id uuid, p_plano jsonb, p_enviar boolean default false)
returns text language plpgsql security definer set search_path = '' as $$
declare
  d public.decisoes; v_novo jsonb; v_validar boolean; n_diag int; n_ver int; n_acoes int; n_ok int; n_feitas int; v_meta numeric; n_causas int; n_princ int; n_red int; v_score int; v_banco numeric; n_porques int; n_sem_acao int; n_pend int; v_plano jsonb; v_eu jsonb;
begin
  select * into d from public.decisoes where id = p_id for update;
  if d.id is null then raise exception 'Decisão não encontrada.'; end if;
  if d.tipo <> 'processos' then raise exception 'Esta decisão não é de revisão de processos.'; end if;
  if not public._eh_gestor_responsavel(d.setor_id) then raise exception 'Só o gestor responsável pelo setor pode responder o plano.'; end if;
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

  v_eu := public._quem_sou();
  v_score := public._score_ishikawa(v_plano -> 'ishikawa');
  select sum(b.horas) into v_banco from public.banco_horas b where b.setor_id = d.setor_id and b.semana_id = (select max(id) from public.semanas);
  v_novo := (v_plano - 'avaliacoes' - 'proxima_avaliacao' - 'resolvido_em' - 'preenchido_por' - 'enviado_por' - 'atualizado_por')
    || jsonb_build_object('atualizado_em', now(), 'score', v_score, 'pendentes', n_pend,
    'preenchido_por', coalesce(d.plano_processos -> 'preenchido_por', v_eu),
    'enviado_por', coalesce(d.plano_processos -> 'enviado_por', case when p_enviar then v_eu else 'null'::jsonb end),
    'atualizado_por', v_eu,
    'enviado_em', coalesce(d.plano_processos -> 'enviado_em', case when p_enviar then to_jsonb(now()) else 'null'::jsonb end),
    'avaliacoes', coalesce(d.plano_processos -> 'avaliacoes', case when p_enviar then jsonb_build_array(jsonb_build_object('data', current_date, 'score', v_score, 'banco', round(v_banco, 2), 'comentario', 'Avaliação inicial', 'por', v_eu ->> 'nome')) else '[]'::jsonb end),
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

create or replace function public.f_decisao_reavaliar(p_id uuid, p_ishikawa jsonb, p_comentario text, p_resolvido boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare d public.decisoes; v_score int; v_banco numeric; v_feitas boolean; v_res boolean; v_ant int;
begin
  select * into d from public.decisoes where id = p_id for update;
  if d.id is null or d.tipo <> 'processos' then raise exception 'Plano de revisão não encontrado.'; end if;
  if not public._eh_gestor_responsavel(d.setor_id) then raise exception 'Só o gestor responsável pelo setor pode responder o plano.'; end if;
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
        'data', current_date, 'score', v_score, 'banco', round(v_banco, 2), 'comentario', trim(p_comentario), 'resolvido', v_res, 'por', public._quem_sou() ->> 'nome')),
      'atualizado_por', public._quem_sou(),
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

create or replace function public.f_acao_atualizar(p_id uuid, p_indice int, p_campos jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare d public.decisoes; a jsonb; v_novo jsonb; v_completa boolean; n_acoes int; n_feitas int; n_pend int;
begin
  select * into d from public.decisoes where id = p_id for update;
  if d.id is null or d.tipo <> 'processos' or d.plano_processos is null then raise exception 'Plano de revisão não encontrado.'; end if;
  if not public._eh_gestor_responsavel(d.setor_id) then raise exception 'Só o gestor responsável pelo setor responde as ações.'; end if;
  if d.status not in ('aguardando', 'execucao') then raise exception 'Este plano não está mais aberto.'; end if;
  a := d.plano_processos -> 'acoes' -> p_indice;
  if a is null then raise exception 'Ação não encontrada.'; end if;
  if p_campos ? 'status' and p_campos ->> 'status' not in ('a_fazer', 'andamento', 'feito') then raise exception 'Andamento inválido.'; end if;
  if coalesce(p_campos ->> 'prazo', '') <> '' and (p_campos ->> 'prazo')::date < d.criado_em::date then raise exception 'Prazo anterior ao pedido.'; end if;

  -- Só os campos de detalhamento e andamento podem mudar por aqui
  a := a || (select coalesce(jsonb_object_agg(k, v), '{}') from jsonb_each(p_campos) e(k, v)
             where k in ('responsavel', 'prazo', 'como', 'onde', 'status', 'horas_mes', 'custo'));
  a := a || jsonb_build_object('atualizado_por', public._quem_sou() ->> 'nome', 'atualizado_em', now());
  v_completa := public._acao_completa(a);
  if a ->> 'status' = 'feito' and not v_completa then raise exception 'Complete quem e quando antes de marcar como feita.'; end if;

  v_novo := jsonb_set(d.plano_processos, array['acoes', p_indice::text], a) || jsonb_build_object('atualizado_em', now(), 'atualizado_por', public._quem_sou());
  select count(*) filter (where coalesce(trim(x ->> 'o_que'), '') <> ''), count(*) filter (where x ->> 'status' = 'feito'),
         count(*) filter (where coalesce(trim(x ->> 'o_que'), '') <> '' and not public._acao_completa(x))
    into n_acoes, n_feitas, n_pend from jsonb_array_elements(v_novo -> 'acoes') x;
  v_novo := v_novo || jsonb_build_object('pendentes', n_pend);
  update public.decisoes set plano_processos = v_novo where id = p_id;

  perform public._evento(p_id, 'ação atualizada', (a ->> 'o_que') || ' · ' ||
    case when not v_completa then 'pendente de detalhamento' when a ->> 'status' = 'feito' then 'feita' when a ->> 'status' = 'andamento' then 'em andamento' else 'a fazer' end);
  if d.status = 'execucao' and n_acoes > 0 and n_feitas = n_acoes and n_pend = 0 then
    perform public._notificar(d.criado_por, 'Plano de revisão concluído pelo gestor', d.titulo || ' · todas as ações feitas', '/decisoes/' || p_id);
  end if;
  return jsonb_build_object('completa', v_completa, 'pendentes', n_pend, 'feitas', n_feitas, 'total', n_acoes);
end;
$$;

create or replace function public.f_distribuicao_banco(p_semana smallint, p_unidade smallint default null, p_diretoria smallint default null, p_setor int default null)
returns jsonb language sql stable security definer set search_path = '' as $$
  with b as (
    select b.horas, b.valor, b.setor_id, b.colaborador_id from public.banco_horas b
    where b.semana_id = p_semana and b.horas > 0 and b.setor_id = any (public.setores_visiveis())
      and b.setor_id in (select public.f_setores(p_unidade, p_diretoria, p_setor))
  ),
  s as (select distinct b.setor_id, st.nome || ' · ' || u.nome as nome from b join public.setores st on st.id = b.setor_id join public.unidades u on u.id = st.unidade_id),
  idx as (select setor_id, nome, (row_number() over (order by nome) - 1)::int as i from s)
  select jsonb_build_object(
    'setores', coalesce((select jsonb_agg(nome order by i) from idx), '[]'),
    'setor_ids', coalesce((select jsonb_agg(setor_id order by i) from idx), '[]'),
    'pessoas', coalesce((select jsonb_agg(jsonb_build_array(round(b.horas, 2), round(b.valor, 2), idx.i, b.colaborador_id) order by b.horas) from b join idx using (setor_id)), '[]'),
    'total_pessoas', (select count(*) from public.banco_horas x where x.semana_id = p_semana and x.setor_id = any (public.setores_visiveis())
                      and x.setor_id in (select public.f_setores(p_unidade, p_diretoria, p_setor))));
$$;

-- Notificação ao gestor já diz quantas pessoas a decisão envolve (a lista completa aparece em Decisões)
create or replace function public.f_decisao_criar(p_setor int, p_tipo text, p_titulo text, p_descricao text,
  p_colabs int[], p_meta numeric, p_prazo date)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_gestor uuid; v_setor text;
begin
  if not public._eh_diretoria() then raise exception 'Apenas a diretoria cria decisões.'; end if;
  if not (p_setor = any (public.setores_visiveis())) then raise exception 'Setor fora do seu escopo.'; end if;
  if p_prazo < current_date then raise exception 'O prazo precisa ser uma data futura.'; end if;
  select p.id into v_gestor from public.perfis p where p.papel = 'gestor' and p_setor = any (p.setor_ids) order by p.created_at limit 1;
  select s.nome || ' · ' || u.nome into v_setor from public.setores s join public.unidades u on u.id = s.unidade_id where s.id = p_setor;

  insert into public.decisoes (setor_id, tipo, titulo, descricao, colaborador_ids, meta_reducao, prazo, gestor_id, criado_por, banco_inicial)
  values (p_setor, p_tipo, p_titulo, coalesce(p_descricao, ''), coalesce(p_colabs, '{}'), greatest(coalesce(p_meta, 0.10), 0), p_prazo,
          v_gestor, auth.uid(), public._banco_atual(p_setor, p_colabs))
  returning id into v_id;

  perform public._evento(v_id, 'criada', 'Decisão enviada ao gestor' || case when v_gestor is null then ' (setor sem gestor cadastrado)' else '' end);
  insert into public.notificacoes (usuario_id, titulo, texto, link)
  select p.id, 'Nova decisão da diretoria', p_titulo || ' · ' || v_setor || case when cardinality(coalesce(p_colabs, '{}')) > 0 then ' · ' || cardinality(p_colabs) || ' colaborador(es) listados na decisão' else '' end || ' · prazo ' || to_char(p_prazo, 'DD/MM'), '/gestor/decisoes'
  from public.perfis p where p.papel = 'gestor' and p_setor = any (p.setor_ids);
  return v_id;
end;
$$;

revoke execute on function public._quem_sou() from public, anon;
grant execute on function public._quem_sou() to authenticated;
grant execute on function public.f_decisao_plano(uuid, jsonb, boolean), public.f_decisao_reavaliar(uuid, jsonb, text, boolean), public.f_acao_atualizar(uuid, int, jsonb),
  public.f_distribuicao_banco(smallint, smallint, smallint, int) to authenticated;
grant execute on all functions in schema public to service_role;
