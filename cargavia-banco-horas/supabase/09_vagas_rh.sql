-- =====================================================================
-- 09_vagas_rh.sql — Cadastro de vagas abertas (função · setor · unidade)
-- e prioridades da diretoria para o RH.
--   public.vagas         → uma linha por lote de vagas de uma função num setor
--   public.vagas_quadro  → visão legível: função, setor, unidade, quantidade...
-- As vagas em aberto se atualizam sozinhas pelo quadro (gatilho). A diretoria prioriza
-- na tela Contratar × compensar; o RH acompanha em /rh/vagas.
-- Rode depois do 08 (quadro por função). Pode rodar de novo (recria o cadastro de exemplo).
-- =====================================================================

drop view if exists public.vagas_quadro;
drop table if exists public.vagas_prioridade cascade;   -- versão anterior
drop table if exists public.vagas cascade;

create table public.vagas (
  id uuid primary key default gen_random_uuid(),
  setor_id int not null references public.setores(id),
  funcao text not null,
  quantidade int not null check (quantidade > 0),
  motivo text not null default 'Reposição' check (motivo in ('Reposição', 'Aumento de quadro')),
  aberta_em date not null default current_date,
  status text not null default 'aberta' check (status in ('aberta', 'em_andamento', 'preenchida', 'cancelada')),
  -- Prioridade da diretoria (vem da tela Contratar × compensar)
  prioridade boolean not null default false,
  prazo date,
  mensagem text,
  priorizada_por uuid references auth.users(id),
  priorizada_em timestamptz,
  -- Acompanhamento do RH
  observacao_rh text,
  atualizado_por uuid references auth.users(id),
  atualizado_em timestamptz,
  criado_em timestamptz not null default now()
);
create index vagas_setor_idx on public.vagas (setor_id, status);
create index vagas_prioridade_idx on public.vagas (prioridade, status, prazo);

alter table public.vagas enable row level security;
create policy "escopo vagas" on public.vagas for select to authenticated
  using (setor_id = any ((select public.setores_visiveis())::int[]));
grant select on public.vagas to authenticated;
grant all on public.vagas to service_role;

-- Visão para ler no Supabase e nos relatórios: função · setor · unidade
create view public.vagas_quadro with (security_invoker = true) as
  select v.funcao, s.nome as setor, u.nome as unidade, v.quantidade, v.motivo, v.aberta_em,
         (current_date - v.aberta_em) as dias_aberta, v.status, v.prioridade, v.prazo, v.mensagem, v.observacao_rh,
         v.id, v.setor_id
  from public.vagas v
  join public.setores s on s.id = v.setor_id
  join public.unidades u on u.id = s.unidade_id
  order by u.nome, s.nome, v.funcao;
grant select on public.vagas_quadro to authenticated, service_role;

-- ---------------------------------------------------------------------
-- Marca N vagas de uma função como prioridade. Usa as vagas abertas do
-- cadastro (dividindo um lote se precisar); se pedir mais do que existe,
-- abre o restante como "Aumento de quadro" e aumenta o limite do quadro.
-- ---------------------------------------------------------------------
create or replace function public._vagas_marcar(p_setor int, p_funcao text, p_qtd int, p_prazo date, p_msg text, p_autor uuid, p_mexe_quadro boolean default true)
returns void language plpgsql security definer set search_path = '' as $$
declare r public.vagas; falta int := p_qtd;
begin
  for r in select * from public.vagas where setor_id = p_setor and funcao = p_funcao and status = 'aberta' and not prioridade order by aberta_em loop
    exit when falta <= 0;
    if r.quantidade > falta then
      update public.vagas set quantidade = quantidade - falta where id = r.id;
      insert into public.vagas (setor_id, funcao, quantidade, motivo, aberta_em, prioridade, prazo, mensagem, priorizada_por, priorizada_em)
      values (p_setor, p_funcao, falta, r.motivo, r.aberta_em, true, p_prazo, p_msg, p_autor, now());
      falta := 0;
    else
      update public.vagas set prioridade = true, prazo = p_prazo, mensagem = p_msg, priorizada_por = p_autor, priorizada_em = now() where id = r.id;
      falta := falta - r.quantidade;
    end if;
  end loop;
  if falta > 0 then
    insert into public.vagas (setor_id, funcao, quantidade, motivo, prioridade, prazo, mensagem, priorizada_por, priorizada_em)
    values (p_setor, p_funcao, falta, 'Aumento de quadro', true, p_prazo, p_msg, p_autor, now());
    if p_mexe_quadro then
      insert into public.quadro (semana_id, funcao, setor_id, limite, ocupado) values (public.semana_atual(), p_funcao, p_setor, falta, 0)
      on conflict (semana_id, setor_id, funcao) do update set limite = public.quadro.limite + excluded.limite;
    end if;
  end if;
end;
$$;

-- Diretoria: prioriza vagas de um setor e avisa o RH
-- p_itens: [{"funcao":"Conferente","quantidade":2}, ...]
create or replace function public.f_vagas_priorizar(p_setor int, p_itens jsonb, p_prazo date, p_mensagem text)
returns int language plpgsql security definer set search_path = '' as $$
declare x jsonb; n int := 0; v_total int := 0; v_setor text;
begin
  if not public._eh_diretoria() then raise exception 'Apenas a diretoria prioriza vagas.'; end if;
  if not (p_setor = any (public.setores_visiveis())) then raise exception 'Setor fora do seu escopo.'; end if;
  if p_prazo < current_date then raise exception 'O prazo precisa ser uma data futura.'; end if;
  for x in select * from jsonb_array_elements(p_itens) loop
    if coalesce((x ->> 'quantidade')::int, 0) > 0 and coalesce(trim(x ->> 'funcao'), '') <> '' then
      perform public._vagas_marcar(p_setor, trim(x ->> 'funcao'), (x ->> 'quantidade')::int, p_prazo, coalesce(p_mensagem, ''), auth.uid());
      n := n + 1; v_total := v_total + (x ->> 'quantidade')::int;
    end if;
  end loop;
  if n = 0 then raise exception 'Escolha ao menos uma função com quantidade.'; end if;
  select s.nome || ' · ' || u.nome into v_setor from public.setores s join public.unidades u on u.id = s.unidade_id where s.id = p_setor;
  perform public._notificar_papel(array['rh'], 'Vagas prioritárias da diretoria',
    v_total || ' vaga(s) em ' || v_setor || ' · prazo ' || to_char(p_prazo, 'DD/MM'), '/rh/vagas');
  perform public.f_auditar('Vagas priorizadas ao RH', v_total || ' vaga(s) · ' || v_setor || ' · prazo ' || to_char(p_prazo, 'DD/MM'), false);
  return n;
end;
$$;

-- RH: atualiza o andamento. 'sem_prioridade' tira o alerta e mantém a vaga aberta.
-- 'preenchida' também atualiza o quadro ocupado da semana atual.
create or replace function public.f_vaga_status(p_id uuid, p_status text, p_obs text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare v public.vagas;
begin
  if coalesce(public.meu_papel() not in ('rh', 'mestre'), true) then raise exception 'Apenas o RH atualiza as vagas.'; end if;
  if p_status not in ('aberta', 'em_andamento', 'preenchida', 'cancelada', 'sem_prioridade') then raise exception 'Status inválido.'; end if;
  if p_status = 'sem_prioridade' then
    update public.vagas set prioridade = false, observacao_rh = coalesce(nullif(trim(p_obs), ''), observacao_rh),
      atualizado_por = auth.uid(), atualizado_em = now() where id = p_id returning * into v;
  else
    update public.vagas set status = p_status, observacao_rh = coalesce(nullif(trim(p_obs), ''), observacao_rh),
      atualizado_por = auth.uid(), atualizado_em = now() where id = p_id and status <> 'preenchida' returning * into v;
  end if;
  if v.id is null then raise exception 'Vaga não encontrada ou já preenchida.'; end if;
  if p_status = 'preenchida' then
    update public.quadro set ocupado = least(limite, ocupado + v.quantidade)
    where setor_id = v.setor_id and funcao = v.funcao and semana_id = public.semana_atual();
  end if;
  if v.priorizada_por is not null then
    perform public._notificar(v.priorizada_por,
      case p_status when 'preenchida' then 'Vaga preenchida' when 'em_andamento' then 'RH iniciou o recrutamento'
        when 'cancelada' then 'Vaga cancelada pelo RH' when 'sem_prioridade' then 'RH tirou a prioridade' else 'Vaga reaberta' end,
      v.quantidade || ' × ' || v.funcao, '/rh/vagas');
  end if;
end;
$$;

-- ---------------------------------------------------------------------
-- SINCRONIA COM O QUADRO: vagas em aberto de cada função = limite − ocupado
-- da semana atual. Roda sozinha (gatilho) sempre que o quadro muda.
--   • abriu vaga  → nova linha "Aberta" com a data de hoje
--   • fechou vaga → sai primeiro das não priorizadas; se só sobrar prioridade,
--                   a mais antiga vira "Preenchida" e quem priorizou é avisado
-- ---------------------------------------------------------------------
create or replace function public._vagas_sincronizar(p_setor int, p_funcao text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_gap int; v_abertas int; falta int; r public.vagas;
begin
  select coalesce(sum(greatest(limite - ocupado, 0)), 0) into v_gap
  from public.quadro where semana_id = public.semana_atual() and setor_id = p_setor and funcao = p_funcao;
  select coalesce(sum(quantidade), 0) into v_abertas
  from public.vagas where setor_id = p_setor and funcao = p_funcao and status in ('aberta', 'em_andamento');

  if v_gap > v_abertas then
    insert into public.vagas (setor_id, funcao, quantidade) values (p_setor, p_funcao, v_gap - v_abertas);
  elsif v_gap < v_abertas then
    falta := v_abertas - v_gap;
    -- 1º) vagas sem prioridade, das mais novas para as mais antigas
    for r in select * from public.vagas where setor_id = p_setor and funcao = p_funcao and status in ('aberta', 'em_andamento') and not prioridade
             order by (status = 'aberta') desc, aberta_em desc, criado_em desc loop
      exit when falta <= 0;
      if r.quantidade > falta then
        update public.vagas set quantidade = quantidade - falta where id = r.id; falta := 0;
      else
        delete from public.vagas where id = r.id; falta := falta - r.quantidade;
      end if;
    end loop;
    -- 2º) prioridades: as mais antigas viram "Preenchida"
    for r in select * from public.vagas where setor_id = p_setor and funcao = p_funcao and status in ('aberta', 'em_andamento') and prioridade
             order by aberta_em, criado_em loop
      exit when falta <= 0;
      if r.quantidade > falta then
        update public.vagas set quantidade = quantidade - falta where id = r.id;
        insert into public.vagas (setor_id, funcao, quantidade, motivo, aberta_em, status, prioridade, prazo, mensagem, priorizada_por, priorizada_em, observacao_rh, atualizado_em)
        values (p_setor, p_funcao, falta, r.motivo, r.aberta_em, 'preenchida', true, r.prazo, r.mensagem, r.priorizada_por, r.priorizada_em, 'Preenchida pelo quadro.', now());
        perform public._notificar(r.priorizada_por, 'Vaga preenchida', falta || ' × ' || p_funcao || ' (atualizado pelo quadro)', '/rh/vagas');
        falta := 0;
      else
        update public.vagas set status = 'preenchida', observacao_rh = coalesce(observacao_rh, 'Preenchida pelo quadro.'), atualizado_em = now() where id = r.id;
        perform public._notificar(r.priorizada_por, 'Vaga preenchida', r.quantidade || ' × ' || p_funcao || ' (atualizado pelo quadro)', '/rh/vagas');
        falta := falta - r.quantidade;
      end if;
    end loop;
  end if;
end;
$$;

-- Acerta todas as funções da semana atual (usado na carga inicial e quando precisar)
create or replace function public.f_vagas_sincronizar_tudo()
returns void language plpgsql security definer set search_path = '' as $$
declare x record;
begin
  for x in select setor_id, funcao from public.quadro where semana_id = public.semana_atual()
           union select setor_id, funcao from public.vagas where status in ('aberta', 'em_andamento') loop
    perform public._vagas_sincronizar(x.setor_id, x.funcao);
  end loop;
end;
$$;

create or replace function public._quadro_mudou()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op in ('UPDATE', 'DELETE') and old.semana_id = public.semana_atual() then
    perform public._vagas_sincronizar(old.setor_id, old.funcao);
  end if;
  if tg_op in ('INSERT', 'UPDATE') and new.semana_id = public.semana_atual() then
    perform public._vagas_sincronizar(new.setor_id, new.funcao);
  end if;
  return null;
end;
$$;
drop trigger if exists quadro_sincroniza_vagas on public.quadro;
create trigger quadro_sincroniza_vagas after insert or update or delete on public.quadro
  for each row execute function public._quadro_mudou();

-- ---------------------------------------------------------------------
-- Carga inicial: as vagas saem do quadro da semana atual
-- ---------------------------------------------------------------------
do $$ begin perform public.f_vagas_sincronizar_tudo(); end $$;
-- Datas de abertura variadas e alguns "Aumento de quadro", só para a demonstração
update public.vagas set aberta_em = current_date - (5 + (setor_id * 7 + length(funcao) * 3) % 55),
  motivo = case when (setor_id + length(funcao)) % 5 = 0 then 'Aumento de quadro' else 'Reposição' end;

-- Prioridades de exemplo: as 2 funções com mais vagas em 2 setores
-- (sem mexer no quadro, para o script poder rodar de novo)
do $$
declare d uuid := (select id from auth.users where email = 'diretoria@cargavia.example');
        msg text := 'Setor no quadrante "Contratar": banco alto por falta de gente. Priorizar a reposição.';
        f record;
begin
  for f in
    select v.setor_id, v.funcao, sum(v.quantidade)::int as q, x.dias,
           case when row_number() over (partition by v.setor_id order by sum(v.quantidade) desc, v.funcao) = 2 and x.ordem = 1 then 'em_andamento' else 'aberta' end as st,
           row_number() over (partition by v.setor_id order by sum(v.quantidade) desc, v.funcao) as pos
    from (values ('Separação (Picking)', 'CD Recife', 14, 1), ('Frota Própria', 'CD Cajamar', 21, 2)) as x(setor, unidade, dias, ordem)
    join public.unidades u on u.nome = x.unidade
    join public.setores s on s.nome = x.setor and s.unidade_id = u.id
    join public.vagas v on v.setor_id = s.id and v.status = 'aberta'
    group by v.setor_id, v.funcao, x.dias, x.ordem
  loop
    continue when f.pos > 2;
    perform public._vagas_marcar(f.setor_id, f.funcao, f.q, current_date + f.dias, msg, d, false);
    update public.vagas set status = f.st, observacao_rh = case when f.st = 'em_andamento' then '2 candidatos em entrevista.' end
    where setor_id = f.setor_id and funcao = f.funcao and prioridade;
  end loop;
  -- Uma prioridade já atendida, para o histórico
  insert into public.vagas (setor_id, funcao, quantidade, motivo, aberta_em, status, prioridade, prazo, mensagem, priorizada_por, priorizada_em, observacao_rh, atualizado_em)
  select s.id, 'Mecânico', 1, 'Reposição', current_date - 40, 'preenchida', true, current_date - 5, msg, d, now() - interval '30 days', 'Contratado e em integração.', now() - interval '6 days'
  from public.setores s join public.unidades u on u.id = s.unidade_id where s.nome = 'Manutenção' and u.nome = 'CD Contagem';
end $$;

revoke execute on function public._vagas_marcar(int, text, int, date, text, uuid, boolean), public._vagas_sincronizar(int, text),
  public._quadro_mudou() from public, anon, authenticated;
revoke execute on function public.f_vagas_sincronizar_tudo() from public, anon;
grant execute on function public.f_vagas_sincronizar_tudo() to service_role;
revoke execute on function public.f_vagas_priorizar(int, jsonb, date, text), public.f_vaga_status(uuid, text, text) from public, anon;
grant execute on function public.f_vagas_priorizar(int, jsonb, date, text), public.f_vaga_status(uuid, text, text) to authenticated, service_role;
