-- =====================================================================
-- 06_dados_fluxo.sql — Escalas, decisões, folgas e notificações FICTÍCIAS
-- para o fluxo ficar testável. Rode depois do 05_usuarios_teste.sql.
-- Também serve de RESET: apaga o fluxo e recria tudo do zero.
-- Datas são relativas a hoje, então a demonstração não "envelhece".
-- =====================================================================

delete from public.notificacoes;
delete from public.folgas;
delete from public.decisoes;   -- apaga eventos e medições em cascata
delete from public.escalas;

-- ---------------------------------------------------------------------
-- 1. Escalas pelo tipo de função (cadastro do RH)
-- ---------------------------------------------------------------------
insert into public.escalas (colaborador_id, setor_id, escala, inicio_ciclo, origem)
select c.id, c.setor_id,
  case
    when c.funcao like 'Motorista%' then '12x36'
    when c.funcao = 'Vigilante' then case when c.id % 2 = 0 then '24x48' else '12x36' end
    when c.funcao = 'Porteiro' then '12x36'
    when c.funcao in ('Mecânico', 'Eletricista de Manutenção') then '12x72'
    when c.funcao in ('Operador de Empilhadeira', 'Ajudante de Entrega') then '6x1'
    when u.corporativo then '5x2'
    when c.id % 3 = 0 then '6x1'
    else '5x2'
  end,
  date '2026-12-01' + (c.id % 4), 'rh'
from public.colaboradores c join public.setores s on s.id = c.setor_id join public.unidades u on u.id = s.unidade_id;

-- ---------------------------------------------------------------------
-- 2. Ajudantes
-- ---------------------------------------------------------------------
create or replace function pg_temp.uid(p_email text) returns uuid language sql as $$
  select id from auth.users where email = p_email;
$$;
create or replace function pg_temp.setor_do(p_email text) returns int language sql as $$
  select setor_ids[1] from public.perfis where email = p_email;
$$;
-- N maiores bancos do setor na semana mais recente
create or replace function pg_temp.top(p_setor int, p_n int, p_pular int default 0) returns int[] language sql as $$
  select array_agg(colaborador_id) from (
    select colaborador_id from public.banco_horas where setor_id = p_setor and semana_id = public.semana_atual()
    order by horas desc offset p_pular limit p_n) t;
$$;
create or replace function pg_temp.banco(p_colabs int[]) returns numeric language sql as $$
  select coalesce(sum(horas), 0) from public.banco_horas where semana_id = public.semana_atual() and colaborador_id = any (p_colabs);
$$;

-- Cria uma decisão com histórico. p_var = variação medida (null = ainda não medida)
create or replace function pg_temp.dec(p_gestor text, p_tipo text, p_titulo text, p_desc text, p_status text,
  p_prazo date, p_meta numeric, p_colabs int[], p_var numeric, p_externo boolean, p_dias_atras int,
  p_resposta text default null, p_motivo text default null, p_nova date default null, p_just jsonb default null)
returns uuid language plpgsql as $$
declare v_id uuid; v_dir uuid := pg_temp.uid('diretoria@cargavia.example'); v_g uuid := pg_temp.uid(p_gestor);
  v_ini numeric; v_cri timestamptz := now() - make_interval(days => p_dias_atras);
begin
  v_ini := round(case when p_var is null then pg_temp.banco(p_colabs) else pg_temp.banco(p_colabs) / (1 + p_var) end, 2);
  insert into public.decisoes (setor_id, tipo, titulo, descricao, colaborador_ids, meta_reducao, prazo, status, gestor_id, criado_por,
    criado_em, respondido_em, banco_inicial, resposta, motivo, nova_data, justificativa, prazo_justificativa)
  values (pg_temp.setor_do(p_gestor), p_tipo, p_titulo, p_desc, p_colabs, p_meta, p_prazo, p_status, v_g, v_dir,
    v_cri, case when p_status <> 'aguardando' then v_cri + interval '1 day 3 hours' end, v_ini, p_resposta, p_motivo, p_nova, p_just,
    case when p_status = 'justificar' then current_date + 2 end)
  returning id into v_id;
  insert into public.decisao_eventos (decisao_id, quando, autor, tipo, texto) values (v_id, v_cri, v_dir, 'criada', 'Decisão enviada ao gestor');
  if p_status <> 'aguardando' then
    insert into public.decisao_eventos (decisao_id, quando, autor, tipo, texto) values (v_id, v_cri + interval '1 day 3 hours', v_g,
      case when p_status = 'proposta' then 'proposta' when p_status = 'recusada' then 'recusada' else 'aceita' end,
      coalesce(p_motivo || coalesce(' · ' || p_resposta, ''), p_resposta, 'Gestor aceitou a decisão'));
  end if;
  if p_var is not null then
    insert into public.decisao_medicoes (decisao_id, gestor_id, medido_em, banco_inicial, banco_final, variacao, meta, resultado, externo_aceito)
    values (v_id, v_g, p_prazo + time '08:00', v_ini, round(v_ini * (1 + p_var), 2), p_var, p_meta,
      case when p_var <= -p_meta then 'eficaz' when p_var < 0 then 'parcial' else 'nao_eficaz' end, coalesce(p_externo, false));
    insert into public.decisao_eventos (decisao_id, quando, autor, tipo, texto) values (v_id, p_prazo + time '08:00', null, 'medida',
      (case when p_var <= -p_meta then 'Eficaz' when p_var < 0 then 'Parcial' else 'Não eficaz' end) || ': ' || to_char(p_var * 100, 'SG990D0') || '%');
  end if;
  if p_just is not null then
    insert into public.decisao_eventos (decisao_id, quando, autor, tipo, texto) values (v_id, p_prazo + time '18:00', v_g, 'justificada', p_just ->> 'texto');
  end if;
  return v_id;
end;
$$;

-- ---------------------------------------------------------------------
-- 3. Decisões
-- ---------------------------------------------------------------------
do $$
declare
  exp int := pg_temp.setor_do('gestora.expedicao@cargavia.example');
  pick int := pg_temp.setor_do('gestora.picking@cargavia.example');
  frota int := pg_temp.setor_do('gestor.frota@cargavia.example');
  man int := pg_temp.setor_do('gestor.manutencao@cargavia.example');
  rec int := pg_temp.setor_do('gestor.recebimento@cargavia.example');
  rcf int := pg_temp.setor_do('gestora.recife@cargavia.example');
  hoje date := current_date;
begin
  -- Marina (Expedição · Guarulhos): um exemplo de cada etapa
  perform pg_temp.dec('gestora.expedicao@cargavia.example', 'folgas', 'Programar folgas para os 2 maiores bancos',
    'Começar por quem passa de 150 h. Prioridade sobre novas horas extras.', 'aguardando', hoje + 15, 0.10, pg_temp.top(exp, 2), null, false, 0);
  perform pg_temp.dec('gestora.expedicao@cargavia.example', 'suspender_he', 'Suspender horas extras aos sábados',
    'Até o banco da equipe voltar abaixo de 1.700 h. Exceções só com aprovação do diretor.', 'aguardando', hoje + 7, 0.05, '{}', null, false, 0);
  perform pg_temp.dec('gestora.expedicao@cargavia.example', 'folgas', 'Folgas para 3 conferentes',
    'Meta: −15% no banco das 3 pessoas até o prazo.', 'justificar', hoje - 1, 0.15, pg_temp.top(exp, 3, 3), 0.10, false, 15, 'Vamos programar 1 folga por semana para cada um.');
  perform pg_temp.dec('gestora.expedicao@cargavia.example', 'folgas', 'Revezamento no inventário',
    'Dividir o inventário em dois turnos para não gerar horas extras.', 'execucao', hoje + 10, 0.08, pg_temp.top(exp, 4, 6), null, false, 5, 'Escala de revezamento publicada.');
  perform pg_temp.dec('gestora.expedicao@cargavia.example', 'suspender_he', 'Reduzir horas extras da Expedição em 20%', '', 'concluida', hoje - 40, 0.20, pg_temp.top(exp, 10), -0.18, false, 70);
  perform pg_temp.dec('gestora.expedicao@cargavia.example', 'folgas', 'Folgas antes do inventário', '', 'concluida', hoje - 55, 0.10, pg_temp.top(exp, 3, 10), 0.04, true, 75, null, null, null,
    '{"motivos":["Equipe desfalcada (férias/afastamentos)"],"texto":"Duas pessoas de férias no período.","plano":["Reagendar as folgas não tiradas"],"novo_prazo":null}');
  perform pg_temp.dec('gestora.expedicao@cargavia.example', 'folgas', 'Folgas para líderes de turno', '', 'concluida', hoje - 90, 0.10, pg_temp.top(exp, 2, 14), -0.14, false, 110);
  perform pg_temp.dec('gestora.expedicao@cargavia.example', 'folgas', 'Revezamento de sábados', '', 'concluida', hoje - 70, 0.10, pg_temp.top(exp, 3, 16), -0.12, false, 95);

  -- Renata (Picking · Guarulhos): propôs outra data
  perform pg_temp.dec('gestora.picking@cargavia.example', 'folgas', 'Programar folgas para 5 separadores', 'Começar pelos acima de 120 h.',
    'proposta', hoje + 5, 0.12, pg_temp.top(pick, 5), null, false, 2, 'Antes do pico de fim de mês não dá; começamos depois.', null, hoje + 15);
  perform pg_temp.dec('gestora.picking@cargavia.example', 'folgas', 'Folgas de novembro', '', 'concluida', hoje - 20, 0.10, pg_temp.top(pick, 5, 5), -0.11, false, 45);
  perform pg_temp.dec('gestora.picking@cargavia.example', 'suspender_he', 'Suspender horas extras no domingo', '', 'concluida', hoje - 50, 0.08, pg_temp.top(pick, 8), 0.03, false, 75);
  perform pg_temp.dec('gestora.picking@cargavia.example', 'folgas', 'Folgas para líderes', '', 'concluida', hoje - 80, 0.10, pg_temp.top(pick, 3, 12), -0.06, false, 100);

  -- Joana (Picking · Recife): recusou com justificativa (pico de demanda)
  perform pg_temp.dec('gestora.recife@cargavia.example', 'folgas', 'Programar folgas para 4 separadores', 'Meta −10% até o prazo.',
    'recusada', hoje + 7, 0.10, pg_temp.top(rcf, 4), null, false, 1, 'Semana de Black Friday: a operação não comporta folgas agora. Proponho começar depois.',
    'Pico de demanda (ex.: Black Friday)', hoje + 21);
  perform pg_temp.dec('gestora.recife@cargavia.example', 'suspender_he', 'Suspender horas extras', '', 'concluida', hoje - 35, 0.10, pg_temp.top(rcf, 6), 0.06, false, 60);
  perform pg_temp.dec('gestora.recife@cargavia.example', 'folgas', 'Folgas de outubro', '', 'concluida', hoje - 60, 0.10, pg_temp.top(rcf, 4, 6), -0.04, false, 85);

  -- Rogério (Frota · Guarulhos): em execução e bom histórico
  perform pg_temp.dec('gestor.frota@cargavia.example', 'folgas', 'Programar folgas para 3 motoristas', '2 folgas por semana para cada motorista.',
    'execucao', hoje + 14, 0.10, pg_temp.top(frota, 3), null, false, 1, 'Vamos escalar 2 folgas por semana até o prazo.');
  perform pg_temp.dec('gestor.frota@cargavia.example', 'folgas', 'Folgas de outubro', '', 'concluida', hoje - 30, 0.10, pg_temp.top(frota, 4, 3), -0.13, false, 55);
  perform pg_temp.dec('gestor.frota@cargavia.example', 'suspender_he', 'Horas extras só com aprovação', '', 'concluida', hoje - 60, 0.08, pg_temp.top(frota, 6), -0.09, false, 85);
  perform pg_temp.dec('gestor.frota@cargavia.example', 'folgas', 'Folgas na semana de feriado', '', 'concluida', hoje - 90, 0.10, pg_temp.top(frota, 3, 8), 0.05, true, 110);

  -- Otávio (Manutenção · Contagem): justificativa vencida → escalada
  perform pg_temp.dec('gestor.manutencao@cargavia.example', 'folgas', 'Programar folgas (2 pessoas)', 'Compensar às sextas.',
    'escalada', hoje - 5, 0.10, pg_temp.top(man, 2), 0.05, false, 20, 'Ok.');
  perform pg_temp.dec('gestor.manutencao@cargavia.example', 'folgas', 'Compensar às sextas', '', 'concluida', hoje - 35, 0.10, pg_temp.top(man, 3), 0.02, false, 60);
  perform pg_temp.dec('gestor.manutencao@cargavia.example', 'suspender_he', 'Suspender horas extras', '', 'concluida', hoje - 65, 0.10, pg_temp.top(man, 4), -0.03, false, 90);
  perform pg_temp.dec('gestor.manutencao@cargavia.example', 'folgas', 'Pedir justificativa do banco', '', 'concluida', hoje - 100, 0.05, pg_temp.top(man, 2, 2), -0.07, false, 120);

  -- Hugo (Recebimento · Contagem): referência
  perform pg_temp.dec('gestor.recebimento@cargavia.example', 'folgas', '3 folgas por pessoa', '', 'concluida', hoje - 15, 0.15, pg_temp.top(rec, 3), -0.22, false, 40);
  perform pg_temp.dec('gestor.recebimento@cargavia.example', 'folgas', 'Folgas de outubro', '', 'concluida', hoje - 45, 0.10, pg_temp.top(rec, 4, 3), -0.16, false, 70);
  perform pg_temp.dec('gestor.recebimento@cargavia.example', 'suspender_he', 'Horas extras com aprovação', '', 'concluida', hoje - 75, 0.10, pg_temp.top(rec, 6), -0.12, false, 100);
end $$;

-- Justificativa vencida (Otávio) e decisão pendente de avaliação (exemplo pronto)
insert into public.decisao_eventos (decisao_id, tipo, texto)
select id, 'escalada', 'Justificativa não enviada no prazo · 2ª decisão não eficaz seguida' from public.decisoes where status = 'escalada';

-- ---------------------------------------------------------------------
-- 4. Folgas (passadas para confirmar; futuras para o RH aprovar)
-- ---------------------------------------------------------------------
do $$
declare exp int := pg_temp.setor_do('gestora.expedicao@cargavia.example'); pick int := pg_temp.setor_do('gestora.picking@cargavia.example');
  g uuid := pg_temp.uid('gestora.expedicao@cargavia.example'); g2 uuid := pg_temp.uid('gestora.picking@cargavia.example');
  rh uuid := pg_temp.uid('rh@cargavia.example'); t int[];
begin
  t := pg_temp.top(exp, 8);
  -- passadas e aprovadas
  insert into public.folgas (colaborador_id, setor_id, dia, tipo, horas, status, confirmacao, criado_por, avaliado_por, avaliado_em) values
    (t[4], exp, current_date - 7, 'dia', 8.8, 'aprovada', 'sim', g, rh, now() - interval '10 days'),
    (t[5], exp, current_date - 7, 'dia', 8.8, 'aprovada', 'sim', g, rh, now() - interval '10 days'),
    (t[6], exp, current_date - 4, 'cedo', 3, 'aprovada', 'pendente', g, rh, now() - interval '6 days'),
    (t[6], exp, current_date - 2, 'dia', 7.33, 'aprovada', 'remarcar', g, rh, now() - interval '6 days'),
    (t[7], exp, current_date - 1, 'tarde', 2, 'aprovada', 'pendente', g, rh, now() - interval '5 days'),
    (t[8], exp, current_date - 1, 'dia', 8.8, 'aprovada', 'pendente', g, rh, now() - interval '5 days');
  -- futuras
  insert into public.folgas (colaborador_id, setor_id, dia, tipo, horas, status, criado_por, avaliado_por, avaliado_em) values
    (t[3], exp, current_date + 6, 'dia', 8.8, 'aprovada', g, rh, now() - interval '1 day'),
    (t[3], exp, current_date + 9, 'dia', 8.8, 'aprovada', g, rh, now() - interval '1 day');
  insert into public.folgas (colaborador_id, setor_id, dia, tipo, horas, status, criado_por) values
    (t[5], exp, current_date + 6, 'cedo', 3, 'aguardando_rh', g),
    (t[5], exp, current_date + 13, 'cedo', 3, 'aguardando_rh', g);
  t := pg_temp.top(pick, 3);
  insert into public.folgas (colaborador_id, setor_id, dia, tipo, horas, status, criado_por) values
    (t[1], pick, current_date + 4, 'dia', 8.8, 'aguardando_rh', g2),
    (t[2], pick, current_date + 5, 'dia', 7.33, 'aguardando_rh', g2),
    (t[3], pick, current_date + 8, 'tarde', 2, 'aguardando_rh', g2);
end $$;

-- ---------------------------------------------------------------------
-- 5. Notificações iniciais
-- ---------------------------------------------------------------------
insert into public.notificacoes (usuario_id, titulo, texto, link, criada_em)
select d.gestor_id, 'Nova decisão da diretoria', d.titulo || ' · prazo ' || to_char(d.prazo, 'DD/MM'), '/gestor/decisoes', d.criado_em
from public.decisoes d where d.status = 'aguardando';
insert into public.notificacoes (usuario_id, titulo, texto, link)
select d.gestor_id, 'Decisão não reduziu o banco: justifique', d.titulo, '/gestor/decisoes/' || d.id || '/justificar'
from public.decisoes d where d.status = 'justificar';
insert into public.notificacoes (usuario_id, titulo, texto, link)
select d.criado_por, case d.status when 'proposta' then 'Gestor propôs outra data' else 'Gestor recusou a decisão' end, d.titulo, '/decisoes/' || d.id
from public.decisoes d where d.status in ('proposta', 'recusada');
insert into public.notificacoes (usuario_id, titulo, texto, link)
select pg_temp.uid('rh@cargavia.example'), 'Folgas para aprovar', count(*) || ' dia(s) aguardando', '/rh/folgas'
from public.folgas where status = 'aguardando_rh';

select status, count(*) from public.decisoes group by 1 order by 1;
