-- =====================================================================
-- 04_fluxo.sql — Decisões da diretoria, notificações, folgas, escalas e
-- medição de eficácia. Rode DEPOIS do 01, 02 e 03.
-- Toda gravação passa por funções (security definer) que checam o perfil:
-- o navegador nunca grava direto nas tabelas.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Novo perfil: RH (vê todos os setores, aprova folgas, corrige escalas)
-- ---------------------------------------------------------------------
alter table public.perfis drop constraint if exists perfis_papel_check;
alter table public.perfis add constraint perfis_papel_check
  check (papel in ('mestre', 'diretor', 'consultor', 'gestor', 'rh'));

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

-- Papel do usuário logado (nulo enquanto a senha provisória não for trocada)
create or replace function public.meu_papel()
returns text language sql stable security definer set search_path = '' as $$
  select p.papel from public.perfis p where p.id = (select auth.uid()) and not p.deve_trocar_senha;
$$;

-- Semana mais recente com dados importados (data de referência das medições)
create or replace function public.semana_atual()
returns smallint language sql stable security definer set search_path = '' as $$
  select max(id) from public.semanas;
$$;

-- ---------------------------------------------------------------------
-- 2. Escalas e jornada
-- ---------------------------------------------------------------------
create table public.escalas (
  colaborador_id int primary key references public.colaboradores(id) on delete cascade,
  setor_id int not null references public.setores(id),
  escala text not null check (escala in ('5x2', '6x1', '12x36', '12x72', '24x48')),
  inicio_ciclo date not null default date '2026-12-01',  -- 1º plantão (escalas de plantão)
  origem text not null default 'rh' check (origem in ('rh', 'gestor')),
  alterado_por uuid references auth.users(id),
  alterado_em timestamptz not null default now()
);

create or replace function public.jornada(p_escala text)
returns numeric language sql immutable as $$
  select case p_escala when '5x2' then 8.8 when '6x1' then 7.3333 when '24x48' then 24 else 12 end;
$$;

-- A pessoa trabalha nesse dia, pela escala?
create or replace function public.trabalha(p_escala text, p_inicio date, p_dia date)
returns boolean language sql immutable as $$
  select case p_escala
    when '5x2' then extract(isodow from p_dia) between 1 and 5
    when '6x1' then extract(isodow from p_dia) between 1 and 6
    when '12x36' then mod(mod(p_dia - p_inicio, 2) + 2, 2) = 0
    when '12x72' then mod(mod(p_dia - p_inicio, 4) + 4, 4) = 0
    when '24x48' then mod(mod(p_dia - p_inicio, 3) + 3, 3) = 0
  end;
$$;

-- ---------------------------------------------------------------------
-- 3. Decisões, eventos, medições e notificações
-- ---------------------------------------------------------------------
create table public.decisoes (
  id uuid primary key default gen_random_uuid(),
  setor_id int not null references public.setores(id),
  tipo text not null check (tipo in ('folgas', 'suspender_he', 'contratar', 'justificar')),
  titulo text not null,
  descricao text not null default '',
  colaborador_ids int[] not null default '{}',
  meta_reducao numeric(5, 4) not null default 0.10,       -- 0.10 = reduzir 10%
  prazo date not null,
  status text not null default 'aguardando' check (status in
    ('aguardando', 'proposta', 'recusada', 'execucao', 'justificar', 'avaliar', 'concluida', 'escalada', 'cancelada')),
  gestor_id uuid references auth.users(id),
  criado_por uuid references auth.users(id),
  criado_em timestamptz not null default now(),
  respondido_em timestamptz,
  banco_inicial numeric(10, 2) not null default 0,
  resposta text,
  motivo text,
  nova_data date,
  prazo_justificativa date,
  justificativa jsonb,
  tentativas int not null default 0
);
create index decisoes_setor_idx on public.decisoes (setor_id, status);

create table public.decisao_eventos (
  id bigint generated always as identity primary key,
  decisao_id uuid not null references public.decisoes(id) on delete cascade,
  quando timestamptz not null default now(),
  autor uuid references auth.users(id),
  tipo text not null,
  texto text not null default ''
);
create index decisao_eventos_idx on public.decisao_eventos (decisao_id, quando);

create table public.decisao_medicoes (
  id bigint generated always as identity primary key,
  decisao_id uuid not null references public.decisoes(id) on delete cascade,
  gestor_id uuid references auth.users(id),
  medido_em timestamptz not null default now(),
  banco_inicial numeric(10, 2) not null,
  banco_final numeric(10, 2) not null,
  variacao numeric(8, 4) not null,
  meta numeric(5, 4) not null,
  resultado text not null check (resultado in ('eficaz', 'parcial', 'nao_eficaz')),
  externo_aceito boolean not null default false   -- diretoria aceitou causa externa
);
create index decisao_medicoes_gestor_idx on public.decisao_medicoes (gestor_id);

create table public.notificacoes (
  id bigint generated always as identity primary key,
  usuario_id uuid not null references auth.users(id) on delete cascade,
  titulo text not null,
  texto text not null default '',
  link text not null default '/',
  lida boolean not null default false,
  criada_em timestamptz not null default now()
);
create index notificacoes_usuario_idx on public.notificacoes (usuario_id, lida, criada_em desc);

-- ---------------------------------------------------------------------
-- 4. Folgas (agendadas pelo gestor, aprovadas pelo RH, confirmadas depois)
-- ---------------------------------------------------------------------
create table public.folgas (
  id uuid primary key default gen_random_uuid(),
  colaborador_id int not null references public.colaboradores(id) on delete cascade,
  setor_id int not null references public.setores(id),
  dia date not null,
  tipo text not null check (tipo in ('dia', 'cedo', 'tarde')),
  horas numeric(5, 2) not null check (horas > 0),
  status text not null default 'aguardando_rh' check (status in ('aguardando_rh', 'aprovada', 'recusada_rh', 'cancelada')),
  confirmacao text not null default 'pendente' check (confirmacao in ('pendente', 'sim', 'nao', 'remarcar')),
  motivo_nao text,
  decisao_id uuid references public.decisoes(id) on delete set null,
  criado_por uuid references auth.users(id),
  criado_em timestamptz not null default now(),
  avaliado_por uuid references auth.users(id),
  avaliado_em timestamptz
);
create unique index folgas_unica_idx on public.folgas (colaborador_id, dia) where status <> 'cancelada';
create index folgas_setor_idx on public.folgas (setor_id, dia);

-- ---------------------------------------------------------------------
-- 5. RLS: leitura pelo escopo; gravação só pelas funções abaixo
-- ---------------------------------------------------------------------
alter table public.escalas enable row level security;
alter table public.decisoes enable row level security;
alter table public.decisao_eventos enable row level security;
alter table public.decisao_medicoes enable row level security;
alter table public.notificacoes enable row level security;
alter table public.folgas enable row level security;

create policy "escopo escalas" on public.escalas for select to authenticated
  using (setor_id = any ((select public.setores_visiveis())::int[]));
create policy "escopo decisoes" on public.decisoes for select to authenticated
  using (setor_id = any ((select public.setores_visiveis())::int[]));
create policy "escopo eventos" on public.decisao_eventos for select to authenticated
  using (exists (select 1 from public.decisoes d where d.id = decisao_id and d.setor_id = any ((select public.setores_visiveis())::int[])));
create policy "escopo medicoes" on public.decisao_medicoes for select to authenticated
  using (exists (select 1 from public.decisoes d where d.id = decisao_id and d.setor_id = any ((select public.setores_visiveis())::int[])));
create policy "minhas notificacoes" on public.notificacoes for select to authenticated
  using (usuario_id = (select auth.uid()));
create policy "escopo folgas" on public.folgas for select to authenticated
  using (setor_id = any ((select public.setores_visiveis())::int[]));

grant select on public.escalas, public.decisoes, public.decisao_eventos, public.decisao_medicoes, public.notificacoes, public.folgas to authenticated;

-- ---------------------------------------------------------------------
-- 6. Funções internas (não expostas)
-- ---------------------------------------------------------------------
create or replace function public._notificar(p_usuario uuid, p_titulo text, p_texto text, p_link text)
returns void language sql security definer set search_path = '' as $$
  insert into public.notificacoes (usuario_id, titulo, texto, link)
  select p_usuario, p_titulo, p_texto, p_link where p_usuario is not null;
$$;

create or replace function public._notificar_papel(p_papeis text[], p_titulo text, p_texto text, p_link text)
returns void language sql security definer set search_path = '' as $$
  insert into public.notificacoes (usuario_id, titulo, texto, link)
  select p.id, p_titulo, p_texto, p_link from public.perfis p where p.papel = any (p_papeis);
$$;

create or replace function public._evento(p_decisao uuid, p_tipo text, p_texto text)
returns void language sql security definer set search_path = '' as $$
  insert into public.decisao_eventos (decisao_id, autor, tipo, texto) values (p_decisao, auth.uid(), p_tipo, coalesce(p_texto, ''));
$$;

-- Banco (horas) na semana mais recente das pessoas indicadas (ou do setor todo)
create or replace function public._banco_atual(p_setor int, p_colabs int[])
returns numeric language sql stable security definer set search_path = '' as $$
  select coalesce(sum(b.horas), 0) from public.banco_horas b
  where b.semana_id = public.semana_atual()
    and (case when coalesce(array_length(p_colabs, 1), 0) > 0 then b.colaborador_id = any (p_colabs) else b.setor_id = p_setor end);
$$;

create or replace function public._eh_gestor_de(p_setor int)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.perfis p where p.id = auth.uid() and not p.deve_trocar_senha
    and ((p.papel = 'gestor' and p_setor = any (p.setor_ids)) or p.papel in ('mestre', 'rh')));
$$;

create or replace function public._eh_diretoria()
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(public.meu_papel() in ('mestre', 'diretor'), false);
$$;

-- ---------------------------------------------------------------------
-- 7. Decisões: criar, responder, justificar, avaliar e medir
-- ---------------------------------------------------------------------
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
  select p.id, 'Nova decisão da diretoria', p_titulo || ' · ' || v_setor || ' · prazo ' || to_char(p_prazo, 'DD/MM'), '/gestor/decisoes'
  from public.perfis p where p.papel = 'gestor' and p_setor = any (p.setor_ids);
  return v_id;
end;
$$;

-- Gestor: aceitar, propor outra data ou recusar (recusa exige motivo)
create or replace function public.f_decisao_responder(p_id uuid, p_acao text, p_texto text default null,
  p_data date default null, p_motivo text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare d public.decisoes;
begin
  select * into d from public.decisoes where id = p_id for update;
  if d.id is null then raise exception 'Decisão não encontrada.'; end if;
  if not public._eh_gestor_de(d.setor_id) then raise exception 'Você não é gestor deste setor.'; end if;
  if d.status <> 'aguardando' then raise exception 'Esta decisão já foi respondida.'; end if;

  if p_acao = 'aceitar' then
    update public.decisoes set status = 'execucao', resposta = p_texto, respondido_em = now() where id = p_id;
    perform public._evento(p_id, 'aceita', coalesce(p_texto, 'Gestor aceitou a decisão'));
    perform public._notificar(d.criado_por, 'Decisão aceita', d.titulo, '/decisoes/' || p_id);
  elsif p_acao = 'propor' then
    if p_data is null or p_data < current_date then raise exception 'Informe uma nova data futura.'; end if;
    update public.decisoes set status = 'proposta', resposta = p_texto, nova_data = p_data, respondido_em = now() where id = p_id;
    perform public._evento(p_id, 'proposta', 'Nova data proposta: ' || to_char(p_data, 'DD/MM') || coalesce(' · ' || p_texto, ''));
    perform public._notificar(d.criado_por, 'Gestor propôs outra data', d.titulo || ' · ' || to_char(p_data, 'DD/MM'), '/decisoes/' || p_id);
  elsif p_acao = 'recusar' then
    if coalesce(trim(p_motivo), '') = '' then raise exception 'Para recusar, informe o motivo.'; end if;
    update public.decisoes set status = 'recusada', motivo = p_motivo, resposta = p_texto, nova_data = p_data, respondido_em = now() where id = p_id;
    perform public._evento(p_id, 'recusada', p_motivo || coalesce(' · ' || p_texto, ''));
    perform public._notificar(d.criado_por, 'Gestor recusou a decisão', d.titulo || ' · ' || p_motivo, '/decisoes/' || p_id);
  else
    raise exception 'Ação inválida.';
  end if;
end;
$$;

-- Gestor: justificativa de decisão não eficaz
create or replace function public.f_decisao_justificar(p_id uuid, p_motivos text[], p_texto text, p_plano text[], p_novo_prazo date)
returns void language plpgsql security definer set search_path = '' as $$
declare d public.decisoes;
begin
  select * into d from public.decisoes where id = p_id for update;
  if d.id is null or not public._eh_gestor_de(d.setor_id) then raise exception 'Sem permissão.'; end if;
  if d.status <> 'justificar' then raise exception 'Esta decisão não está aguardando justificativa.'; end if;
  if coalesce(array_length(p_motivos, 1), 0) = 0 or coalesce(array_length(p_plano, 1), 0) = 0 or p_novo_prazo is null then
    raise exception 'Informe motivo, novo plano e novo prazo.';
  end if;
  update public.decisoes set status = 'avaliar',
    justificativa = jsonb_build_object('motivos', p_motivos, 'texto', coalesce(p_texto, ''), 'plano', p_plano, 'novo_prazo', p_novo_prazo, 'quando', now())
  where id = p_id;
  perform public._evento(p_id, 'justificada', array_to_string(p_motivos, ', ') || coalesce(' · ' || nullif(p_texto, ''), ''));
  perform public._notificar(d.criado_por, 'Justificativa recebida', d.titulo, '/decisoes/' || p_id);
end;
$$;

-- Diretoria: avaliar proposta, recusa ou justificativa; escalar; concluir
create or replace function public.f_decisao_avaliar(p_id uuid, p_acao text, p_texto text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare d public.decisoes; v_novo date;
begin
  if not public._eh_diretoria() then raise exception 'Apenas a diretoria avalia.'; end if;
  select * into d from public.decisoes where id = p_id for update;
  if d.id is null then raise exception 'Decisão não encontrada.'; end if;

  if p_acao = 'aceitar_proposta' and d.status = 'proposta' then
    update public.decisoes set status = 'execucao', prazo = d.nova_data where id = p_id;
    perform public._evento(p_id, 'proposta_aceita', 'Novo prazo: ' || to_char(d.nova_data, 'DD/MM'));
    perform public._notificar(d.gestor_id, 'Nova data aceita', d.titulo, '/gestor/decisoes');
  elsif p_acao = 'aceitar_recusa' and d.status = 'recusada' then
    if d.nova_data is not null then
      update public.decisoes set status = 'execucao', prazo = d.nova_data where id = p_id;
      perform public._evento(p_id, 'recusa_aceita', 'Recusa aceita; começa com prazo ' || to_char(d.nova_data, 'DD/MM'));
    else
      update public.decisoes set status = 'cancelada' where id = p_id;
      perform public._evento(p_id, 'recusa_aceita', 'Recusa aceita; decisão cancelada');
    end if;
    perform public._notificar(d.gestor_id, 'Recusa aceita pela diretoria', d.titulo, '/gestor/decisoes');
  elsif p_acao = 'manter' and d.status in ('proposta', 'recusada') then
    update public.decisoes set status = 'execucao' where id = p_id;
    perform public._evento(p_id, 'mantida', coalesce(p_texto, 'Diretoria manteve a decisão e o prazo'));
    perform public._notificar(d.gestor_id, 'Diretoria manteve a decisão', d.titulo || ' · prazo ' || to_char(d.prazo, 'DD/MM'), '/gestor/decisoes');
  elsif p_acao = 'aceitar_justificativa' and d.status = 'avaliar' then
    v_novo := (d.justificativa ->> 'novo_prazo')::date;
    update public.decisao_medicoes set externo_aceito = true
      where id = (select max(id) from public.decisao_medicoes where decisao_id = p_id)
        and d.justificativa -> 'motivos' ?| array['Demanda aumentou', 'Equipe desfalcada (férias/afastamentos)', 'Vagas não repostas', 'Horas extras autorizadas pela diretoria'];
    update public.decisoes set status = 'execucao', prazo = v_novo, banco_inicial = public._banco_atual(d.setor_id, d.colaborador_ids),
      tentativas = d.tentativas + 1 where id = p_id;
    perform public._evento(p_id, 'justificativa_aceita', 'Novo prazo: ' || to_char(v_novo, 'DD/MM'));
    perform public._notificar(d.gestor_id, 'Justificativa aceita', d.titulo || ' · novo prazo ' || to_char(v_novo, 'DD/MM'), '/gestor/decisoes');
  elsif p_acao = 'escalar' and d.status in ('justificar', 'avaliar', 'recusada') then
    update public.decisoes set status = 'escalada' where id = p_id;
    perform public._evento(p_id, 'escalada', coalesce(p_texto, 'Escalada ao diretor'));
    perform public._notificar_papel(array['mestre', 'diretor'], 'Decisão escalada', d.titulo, '/decisoes/' || p_id);
    perform public._notificar(d.gestor_id, 'Decisão escalada ao diretor', d.titulo, '/gestor/decisoes');
  elsif p_acao = 'concluir' then
    update public.decisoes set status = 'concluida' where id = p_id;
    perform public._evento(p_id, 'concluida', coalesce(p_texto, 'Concluída pela diretoria'));
  else
    raise exception 'Ação inválida para o status atual (%).', d.status;
  end if;
end;
$$;

-- Mede as decisões em execução cujo prazo já passou (ou uma decisão, forçando).
-- Usa a base semanal mais recente. Também escala justificativas vencidas.
create or replace function public.f_medir(p_id uuid default null, p_forcar boolean default false)
returns int language plpgsql security definer set search_path = '' as $$
declare d public.decisoes; v_fim numeric; v_var numeric; v_res text; v_ref date; n int := 0; v_ant text;
begin
  if not public._eh_diretoria() then raise exception 'Apenas a diretoria mede decisões.'; end if;
  select max(fim) into v_ref from public.semanas;
  for d in select * from public.decisoes
           where status = 'execucao' and ((p_id is null and prazo <= v_ref) or (id = p_id and p_forcar)) for update
  loop
    v_fim := public._banco_atual(d.setor_id, d.colaborador_ids);
    v_var := case when d.banco_inicial > 0 then (v_fim - d.banco_inicial) / d.banco_inicial else 0 end;
    v_res := case when v_var <= -d.meta_reducao then 'eficaz' when v_var < 0 then 'parcial' else 'nao_eficaz' end;
    select m.resultado into v_ant from public.decisao_medicoes m where m.gestor_id = d.gestor_id and not m.externo_aceito order by m.medido_em desc limit 1;
    insert into public.decisao_medicoes (decisao_id, gestor_id, banco_inicial, banco_final, variacao, meta, resultado)
    values (d.id, d.gestor_id, d.banco_inicial, v_fim, v_var, d.meta_reducao, v_res);
    if v_res = 'nao_eficaz' then
      update public.decisoes set status = 'justificar', prazo_justificativa = current_date + case extract(isodow from current_date)::int when 4 then 4 when 5 then 4 when 6 then 3 else 2 end where id = d.id;
      perform public._evento(d.id, 'medida', 'Não eficaz: ' || to_char(v_var * 100, 'SG990D0') || '% (meta −' || to_char(d.meta_reducao * 100, 'FM990') || '%)');
      perform public._notificar(d.gestor_id, 'Decisão não reduziu o banco: justifique', d.titulo, '/gestor/decisoes/' || d.id || '/justificar');
      if v_ant = 'nao_eficaz' then
        perform public._evento(d.id, 'alerta', '2ª decisão não eficaz seguida deste gestor');
        perform public._notificar_papel(array['mestre', 'diretor'], '2ª decisão não eficaz seguida', d.titulo, '/decisoes/' || d.id);
      end if;
    else
      update public.decisoes set status = 'concluida' where id = d.id;
      perform public._evento(d.id, 'medida', initcap(v_res) || ': ' || to_char(v_var * 100, 'SG990D0') || '%');
      perform public._notificar(d.gestor_id, 'Decisão medida: ' || v_res, d.titulo, '/gestor/decisoes');
    end if;
    n := n + 1;
  end loop;
  -- Justificativas vencidas sobem sozinhas para o diretor
  for d in select * from public.decisoes where status = 'justificar' and prazo_justificativa < current_date and (p_id is null or id = p_id) for update loop
    update public.decisoes set status = 'escalada' where id = d.id;
    perform public._evento(d.id, 'escalada', 'Justificativa não enviada no prazo');
    perform public._notificar_papel(array['mestre', 'diretor'], 'Justificativa vencida: escalada', d.titulo, '/decisoes/' || d.id);
  end loop;
  return n;
end;
$$;

-- ---------------------------------------------------------------------
-- 8. Folgas e escalas
-- ---------------------------------------------------------------------
-- p_dias: [{"dia":"2026-12-05","tipo":"dia|cedo|tarde","horas":3}]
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
      insert into public.folgas (colaborador_id, setor_id, dia, tipo, horas, decisao_id, criado_por)
      values (c.id, c.setor_id, v_dia, v_tipo, round(v_h, 2), p_decisao, auth.uid());
      n := n + 1; tot := tot + v_h;
    end loop;
  end loop;
  if n > 0 then
    perform public._notificar_papel(array['rh'], 'Folgas para aprovar', n || ' dia(s) · ' || round(tot, 1) || ' h', '/rh/folgas');
  end if;
  return jsonb_build_object('dias', n, 'horas', round(tot, 2));
end;
$$;

create or replace function public.f_folga_cancelar(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare f public.folgas;
begin
  select * into f from public.folgas where id = p_id;
  if f.id is null or not public._eh_gestor_de(f.setor_id) then raise exception 'Sem permissão.'; end if;
  update public.folgas set status = 'cancelada' where id = p_id;
end;
$$;

-- RH aprova ou recusa
create or replace function public.f_folga_rh(p_id uuid, p_aprovar boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare f public.folgas;
begin
  if coalesce(public.meu_papel() not in ('rh', 'mestre'), true) then raise exception 'Apenas o RH aprova folgas.'; end if;
  select * into f from public.folgas where id = p_id for update;
  if f.status <> 'aguardando_rh' then raise exception 'Folga já avaliada.'; end if;
  update public.folgas set status = case when p_aprovar then 'aprovada' else 'recusada_rh' end, avaliado_por = auth.uid(), avaliado_em = now() where id = p_id;
  perform public._notificar(f.criado_por, case when p_aprovar then 'Folga aprovada pelo RH' else 'Folga recusada pelo RH' end,
    (select nome from public.colaboradores where id = f.colaborador_id) || ' · ' || to_char(f.dia, 'DD/MM'), '/gestor/folgas');
end;
$$;

-- Gestor confirma se a folga aconteceu (só depois do dia)
create or replace function public.f_folga_confirmar(p_id uuid, p_resp text, p_motivo text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare f public.folgas;
begin
  select * into f from public.folgas where id = p_id for update;
  if f.id is null or not public._eh_gestor_de(f.setor_id) then raise exception 'Sem permissão.'; end if;
  if f.dia > current_date then raise exception 'Só dá para confirmar depois do dia da folga.'; end if;
  if p_resp not in ('sim', 'nao', 'remarcar') then raise exception 'Resposta inválida.'; end if;
  update public.folgas set confirmacao = p_resp, motivo_nao = p_motivo where id = p_id;
end;
$$;

create or replace function public.f_escala_alterar(p_colab int, p_escala text, p_inicio date default null)
returns void language plpgsql security definer set search_path = '' as $$
declare v_setor int;
begin
  select setor_id into v_setor from public.colaboradores where id = p_colab;
  if v_setor is null or not public._eh_gestor_de(v_setor) then raise exception 'Sem permissão.'; end if;
  insert into public.escalas (colaborador_id, setor_id, escala, inicio_ciclo, origem, alterado_por, alterado_em)
  values (p_colab, v_setor, p_escala, coalesce(p_inicio, date '2026-12-01'), case when public.meu_papel() = 'rh' then 'rh' else 'gestor' end, auth.uid(), now())
  on conflict (colaborador_id) do update set escala = excluded.escala, inicio_ciclo = excluded.inicio_ciclo,
    origem = excluded.origem, alterado_por = excluded.alterado_por, alterado_em = now();
end;
$$;

create or replace function public.f_notificacoes_lidas()
returns void language sql security definer set search_path = '' as $$
  update public.notificacoes set lida = true where usuario_id = auth.uid() and not lida;
$$;

-- ---------------------------------------------------------------------
-- 9. Leituras prontas para as telas
-- ---------------------------------------------------------------------
-- Equipe: banco atual, variação da semana, escala e folgas programadas
create or replace function public.f_equipe(p_setor int default null)
returns table (colaborador_id int, nome text, funcao text, setor_id int, setor text, horas numeric, variacao numeric,
               escala text, inicio_ciclo date, jornada numeric, origem_escala text, folgas_horas numeric)
language sql stable security definer set search_path = '' as $$
  select c.id, c.nome, c.funcao, s.id, s.nome || ' · ' || u.nome, b.horas, b.horas - coalesce(b0.horas, 0),
         coalesce(e.escala, '5x2'), coalesce(e.inicio_ciclo, date '2026-12-01'), public.jornada(coalesce(e.escala, '5x2')), coalesce(e.origem, 'rh'),
         coalesce((select sum(f.horas) from public.folgas f where f.colaborador_id = c.id and f.status in ('aguardando_rh', 'aprovada') and f.dia >= current_date), 0)
  from public.colaboradores c
  join public.setores s on s.id = c.setor_id join public.unidades u on u.id = s.unidade_id
  join public.banco_horas b on b.colaborador_id = c.id and b.semana_id = public.semana_atual()
  left join public.banco_horas b0 on b0.colaborador_id = c.id and b0.semana_id = public.semana_atual() - 1
  left join public.escalas e on e.colaborador_id = c.id
  where c.setor_id = any (public.setores_visiveis()) and (p_setor is null or c.setor_id = p_setor)
  order by b.horas desc;
$$;

-- Conferência das folgas confirmadas com a base semanal do banco
create or replace function public.f_conferencia(p_setor int default null)
returns table (folga_id uuid, colaborador_id int, nome text, dia date, horas numeric, confirmacao text, esperado numeric, variacao_real numeric, resultado text)
language sql stable security definer set search_path = '' as $$
  with f as (
    select f.*, c.nome, w.id as semana_id from public.folgas f
    join public.colaboradores c on c.id = f.colaborador_id
    join public.semanas w on f.dia between w.inicio and w.fim
    where f.setor_id = any (public.setores_visiveis()) and (p_setor is null or f.setor_id = p_setor)
      and f.status = 'aprovada' and f.dia <= current_date
  ), esperado as (
    select colaborador_id, semana_id, -sum(horas) filter (where confirmacao = 'sim') as esp from f group by 1, 2
  )
  select f.id, f.colaborador_id, f.nome, f.dia, f.horas, f.confirmacao, e.esp, b1.horas - b0.horas,
    case when f.confirmacao = 'pendente' then 'sem_confirmacao'
         when f.confirmacao in ('nao', 'remarcar') then 'nao_tirada'
         when b1.horas is null then 'aguardando_base'
         when (b1.horas - b0.horas) <= e.esp * 0.7 then 'realizada'
         else 'divergencia' end
  from f join esperado e on e.colaborador_id = f.colaborador_id and e.semana_id = f.semana_id
  left join public.banco_horas b1 on b1.colaborador_id = f.colaborador_id and b1.semana_id = f.semana_id
  left join public.banco_horas b0 on b0.colaborador_id = f.colaborador_id and b0.semana_id = f.semana_id - 1
  order by f.dia desc;
$$;

-- Eficácia por gestor (últimos 6 meses). Ajustada = sem causas externas aceitas.
create or replace function public.f_eficacia_gestores()
returns table (gestor_id uuid, nome text, setores text, medidas bigint, eficaz bigint, parcial bigint, externo bigint, nao_eficaz bigint,
               ajustada numeric, resposta_dias numeric, folgas_confirmadas numeric, vencidas bigint)
language sql stable security definer set search_path = '' as $$
  select p.id, p.nome,
    (select string_agg(s.nome || ' · ' || u.nome, ', ') from public.setores s join public.unidades u on u.id = s.unidade_id where s.id = any (p.setor_ids)),
    count(m.id), count(m.id) filter (where m.resultado = 'eficaz'), count(m.id) filter (where m.resultado = 'parcial'),
    count(m.id) filter (where m.resultado = 'nao_eficaz' and m.externo_aceito), count(m.id) filter (where m.resultado = 'nao_eficaz' and not m.externo_aceito),
    round(count(m.id) filter (where m.resultado = 'eficaz')::numeric / nullif(count(m.id) - count(m.id) filter (where m.resultado = 'nao_eficaz' and m.externo_aceito), 0), 4),
    (select round(avg(extract(epoch from d.respondido_em - d.criado_em) / 86400)::numeric, 1) from public.decisoes d where d.gestor_id = p.id and d.respondido_em is not null),
    (select round(count(*) filter (where f.confirmacao <> 'pendente')::numeric / nullif(count(*), 0), 4)
       from public.folgas f where f.criado_por = p.id and f.status = 'aprovada' and f.dia <= current_date),
    (select count(*) from public.decisoes d where d.gestor_id = p.id and d.status = 'escalada')
  from public.perfis p
  left join public.decisao_medicoes m on m.gestor_id = p.id and m.medido_em > now() - interval '6 months'
  where p.papel = 'gestor' and not p.deve_trocar_senha and public._eh_diretoria()
  group by p.id, p.nome, p.setor_ids
  order by 9 desc nulls last;
$$;

-- Nomes de quem aparece nas decisões (perfis só são legíveis pelo próprio usuário)
create or replace function public.f_nomes(p_ids uuid[])
returns table (id uuid, nome text, papel text)
language sql stable security definer set search_path = '' as $$
  select p.id, p.nome, p.papel from public.perfis p where p.id = any (p_ids) and public.meu_papel() is not null;
$$;

-- ---------------------------------------------------------------------
-- 10. Permissões das funções
-- ---------------------------------------------------------------------
revoke execute on all functions in schema public from public, anon;
grant execute on function
  public.is_admin(), public.setores_visiveis(), public.meu_papel(), public.semana_atual(), public.jornada(text), public.trabalha(text, date, date),
  public.f_decisao_criar(int, text, text, text, int[], numeric, date), public.f_decisao_responder(uuid, text, text, date, text),
  public.f_decisao_justificar(uuid, text[], text, text[], date), public.f_decisao_avaliar(uuid, text, text), public.f_medir(uuid, boolean),
  public.f_folgas_agendar(int[], jsonb, uuid), public.f_folga_cancelar(uuid), public.f_folga_rh(uuid, boolean),
  public.f_folga_confirmar(uuid, text, text), public.f_escala_alterar(int, text, date), public.f_notificacoes_lidas(),
  public.f_equipe(int), public.f_conferencia(int), public.f_eficacia_gestores(), public.f_nomes(uuid[])
to authenticated;
-- KPIs do 02_funcoes.sql continuam liberados
grant execute on function public.f_setores(smallint, smallint, int), public.f_evolucao(smallint, smallint, int),
  public.f_resumo(smallint, smallint, smallint, int), public.f_ranking(smallint, text, smallint, smallint, int),
  public.f_top_mov(smallint, text, smallint, smallint, int), public.f_variacoes(smallint, int, smallint, smallint, int),
  public.f_matriz(smallint, smallint, smallint, int), public.f_ibh_mensal(smallint, smallint, int),
  public.f_ibh_ranking(date, text, smallint, smallint, int)
to authenticated;
