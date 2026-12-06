-- =====================================================================
-- 19_ferias.sql — Importação de férias e afastamentos
-- Colunas: matricula, inicio, fim, tipo (Férias, Licença, Afastamento INSS…)
--   • guarda os períodos (inclusive férias programadas no futuro)
--   • preenche as férias de cada período do banco que se sobrepõe (card "Férias na semana", matriz)
--   • atualiza a situação no cadastro de quem está fora hoje (horas previstas da escala descontam)
--   • novos períodos do banco já nascem com as férias programadas
-- O arquivo traz tudo o que ocorre no período de apuração e substitui o que havia nele.
-- Rode depois do 18. Pode rodar de novo.
-- =====================================================================

create table if not exists public.ferias_periodos (
  id bigint generated always as identity primary key,
  colaborador_id int not null references public.colaboradores(id) on delete cascade,
  inicio date not null,
  fim date not null check (fim >= inicio),
  tipo text not null check (tipo in ('ferias', 'afastamento')),
  arquivo text not null default '',
  criado_em timestamptz not null default now()
);
create index if not exists ferias_periodos_idx on public.ferias_periodos (colaborador_id, inicio);
alter table public.ferias_periodos enable row level security;
drop policy if exists "escopo ferias periodos" on public.ferias_periodos;
create policy "escopo ferias periodos" on public.ferias_periodos for select to authenticated
  using (exists (select 1 from public.colaboradores c where c.id = colaborador_id and c.setor_id = any ((select public.setores_visiveis())::int[])));
grant select on public.ferias_periodos to authenticated;
grant all on public.ferias_periodos to service_role;

-- Período novo do banco já recebe as férias programadas
create or replace function public._semana_ferias()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.ferias (semana_id, colaborador_id, setor_id)
  select distinct new.id, f.colaborador_id, c.setor_id
  from public.ferias_periodos f join public.colaboradores c on c.id = f.colaborador_id
  where f.tipo = 'ferias' and daterange(f.inicio, f.fim, '[]') && daterange(new.inicio, new.fim, '[]')
  on conflict do nothing;
  return null;
end;
$$;
drop trigger if exists semana_ferias on public.semanas;
create trigger semana_ferias after insert on public.semanas for each row execute function public._semana_ferias();

create or replace function public.f_importar_ferias(p_inicio date, p_fim date, p_arquivo text, p_linhas jsonb, p_gravar boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  x jsonb; i int := 0; erros jsonb := '[]'; avisos jsonb := '[]'; ok jsonb := '[]'; v_erro text;
  v_mat text; v_col int; v_ini date; v_fim date; v_tipo text; n_ok int := 0; v_resumo jsonb := '{}';
begin
  perform public._pode_importar();
  if p_inicio is null or p_fim is null or p_fim < p_inicio then raise exception 'Informe o período de apuração (data inicial e final).'; end if;
  if p_fim - p_inicio > 400 then raise exception 'Período de até 13 meses por arquivo.'; end if;

  for x in select * from jsonb_array_elements(p_linhas) loop
    i := i + 1; v_erro := null; v_col := null;
    v_mat := nullif(trim(x ->> 'matricula'), '');
    begin
      if v_mat is null then raise exception 'matrícula vazia'; end if;
      select id into v_col from public.colaboradores where matricula = v_mat;
      if v_col is null then raise exception 'matrícula % não cadastrada', v_mat; end if;
      v_ini := nullif(x ->> 'inicio', '')::date; v_fim := nullif(x ->> 'fim', '')::date;
      if v_ini is null or v_fim is null then raise exception 'informe início e fim'; end if;
      if v_fim < v_ini then raise exception 'fim antes do início'; end if;
      if v_fim - v_ini > 365 then raise exception 'período de % dias fora do padrão', v_fim - v_ini + 1; end if;
      v_tipo := translate(lower(coalesce(x ->> 'tipo', '')), 'áàâãéêíóôõúç', 'aaaaeeiooouc');
      v_tipo := case when v_tipo = '' or v_tipo like '%feri%' then 'ferias' else 'afastamento' end;
      if v_fim < p_inicio or v_ini > p_fim then avisos := avisos || jsonb_build_object('linha', i + 1, 'texto', 'fora do período de apuração: será gravado assim mesmo'); end if;
      if v_tipo = 'ferias' and v_fim - v_ini + 1 > 30 then avisos := avisos || jsonb_build_object('linha', i + 1, 'texto', 'férias com mais de 30 dias'); end if;
      ok := ok || jsonb_build_object('colaborador', v_col, 'inicio', v_ini, 'fim', v_fim, 'tipo', v_tipo);
    exception when others then
      v_erro := sqlerrm; erros := erros || jsonb_build_object('linha', i + 1, 'texto', v_erro);
    end;
    if v_erro is null then n_ok := n_ok + 1; end if;
  end loop;

  if p_gravar and n_ok > 0 then
    -- Substitui o que havia no período de apuração
    delete from public.ferias_periodos where daterange(inicio, fim, '[]') && daterange(p_inicio, p_fim, '[]');
    insert into public.ferias_periodos (colaborador_id, inicio, fim, tipo, arquivo)
    select (o ->> 'colaborador')::int, (o ->> 'inicio')::date, (o ->> 'fim')::date, o ->> 'tipo', p_arquivo from jsonb_array_elements(ok) o;

    -- Férias por período do banco (os que se sobrepõem ao período de apuração)
    delete from public.ferias f using public.semanas w where f.semana_id = w.id and daterange(w.inicio, w.fim, '[]') && daterange(p_inicio, p_fim, '[]');
    insert into public.ferias (semana_id, colaborador_id, setor_id)
    select distinct w.id, f.colaborador_id, c.setor_id
    from public.semanas w join public.ferias_periodos f on daterange(f.inicio, f.fim, '[]') && daterange(w.inicio, w.fim, '[]')
    join public.colaboradores c on c.id = f.colaborador_id
    where f.tipo = 'ferias' and daterange(w.inicio, w.fim, '[]') && daterange(p_inicio, p_fim, '[]')
    on conflict do nothing;

    -- Situação no cadastro: quem está fora hoje; quem voltou fica ativo
    update public.colaboradores c set situacao = 'Ativo', situacao_inicio = null, situacao_fim = null
    where c.situacao in ('Férias', 'Afastado') and c.situacao_fim is not null and c.situacao_fim < current_date;
    update public.colaboradores c set situacao = case f.tipo when 'ferias' then 'Férias' else 'Afastado' end, situacao_inicio = f.inicio, situacao_fim = f.fim
    from public.ferias_periodos f
    where f.colaborador_id = c.id and current_date between f.inicio and f.fim and c.situacao <> 'Desligado';

    select jsonb_build_object('ferias', count(*) filter (where o ->> 'tipo' = 'ferias'), 'afastamentos', count(*) filter (where o ->> 'tipo' = 'afastamento'),
                              'pessoas', count(distinct o ->> 'colaborador')) into v_resumo from jsonb_array_elements(ok) o;
    insert into public.importacoes (base, arquivo, semana_id, linhas, importadas, ignoradas, usuario_id, detalhe)
    values ('Férias e afastamentos', p_arquivo, null, i, n_ok, i - n_ok, auth.uid(), jsonb_build_object('inicio', p_inicio, 'fim', p_fim, 'base', 'ferias') || v_resumo);
    perform public.f_auditar('Importação publicada', 'Férias e afastamentos · ' || coalesce(nullif(p_arquivo, ''), 'arquivo') || ' · ' || n_ok || ' linhas · '
      || to_char(p_inicio, 'DD/MM/YYYY') || ' a ' || to_char(p_fim, 'DD/MM/YYYY'), true);
  end if;

  return jsonb_build_object('total', i, 'ok', n_ok, 'gravado', p_gravar and n_ok > 0, 'competencia', date_trunc('month', p_fim)::date, 'resumo', v_resumo,
    'erros', (select coalesce(jsonb_agg(e), '[]') from (select e from jsonb_array_elements(erros) e limit 200) q),
    'avisos', (select coalesce(jsonb_agg(a), '[]') from (select a from jsonb_array_elements(avisos) a limit 200) q),
    'n_erros', jsonb_array_length(erros), 'n_avisos', jsonb_array_length(avisos));
end;
$$;

revoke execute on function public._semana_ferias() from public, anon, authenticated;
revoke execute on function public.f_importar_ferias(date, date, text, jsonb, boolean) from public, anon;
grant execute on function public.f_importar_ferias(date, date, text, jsonb, boolean) to authenticated;
grant execute on all functions in schema public to service_role;
