-- =====================================================================
-- 25_acoes_planos.sql — Responder uma ação do plano de revisão direto na tela "Ações dos planos"
-- O gestor completa quem, quando, como e o andamento de uma ação sem abrir o plano inteiro.
-- Rode depois do 24. Pode rodar de novo.
-- =====================================================================

create or replace function public.f_acao_atualizar(p_id uuid, p_indice int, p_campos jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare d public.decisoes; a jsonb; v_novo jsonb; v_completa boolean; n_acoes int; n_feitas int; n_pend int;
begin
  select * into d from public.decisoes where id = p_id for update;
  if d.id is null or d.tipo <> 'processos' or d.plano_processos is null then raise exception 'Plano de revisão não encontrado.'; end if;
  if not public._eh_gestor_de(d.setor_id) then raise exception 'Só o gestor do setor responde as ações.'; end if;
  if d.status not in ('aguardando', 'execucao') then raise exception 'Este plano não está mais aberto.'; end if;
  a := d.plano_processos -> 'acoes' -> p_indice;
  if a is null then raise exception 'Ação não encontrada.'; end if;
  if p_campos ? 'status' and p_campos ->> 'status' not in ('a_fazer', 'andamento', 'feito') then raise exception 'Andamento inválido.'; end if;
  if coalesce(p_campos ->> 'prazo', '') <> '' and (p_campos ->> 'prazo')::date < d.criado_em::date then raise exception 'Prazo anterior ao pedido.'; end if;

  -- Só os campos de detalhamento e andamento podem mudar por aqui
  a := a || (select coalesce(jsonb_object_agg(k, v), '{}') from jsonb_each(p_campos) e(k, v)
             where k in ('responsavel', 'prazo', 'como', 'onde', 'status', 'horas_mes', 'custo'));
  v_completa := public._acao_completa(a);
  if a ->> 'status' = 'feito' and not v_completa then raise exception 'Complete quem e quando antes de marcar como feita.'; end if;

  v_novo := jsonb_set(d.plano_processos, array['acoes', p_indice::text], a) || jsonb_build_object('atualizado_em', now());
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

revoke execute on function public.f_acao_atualizar(uuid, int, jsonb) from public, anon;
grant execute on function public.f_acao_atualizar(uuid, int, jsonb) to authenticated;
grant execute on all functions in schema public to service_role;
