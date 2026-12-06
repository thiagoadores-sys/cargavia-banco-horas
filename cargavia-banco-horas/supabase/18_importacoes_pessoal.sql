-- =====================================================================
-- 18_importacoes_pessoal.sql — Quadro, turnover, horas extras (FOPAG e rescisão) e absenteísmo
-- Todas com período de apuração escolhido pelo cliente. A competência é o mês da data final.
-- Cada arquivo traz a base completa da competência e substitui a importação anterior dela.
--   he_folha / he_rescisao : matricula (ou filial + setor), horas, valor
--   absenteismo            : matricula (ou filial + setor), horas, tipo (atestado, falta, outros), data
--   turnover               : matricula, movimento (admissão/desligamento), data, motivo, filial, setor
--   quadro                 : filial, setor, funcao, limite, ocupado (vazio = conta os ativos do cadastro)
-- Rode depois do 17. Pode rodar de novo.
-- =====================================================================

create table if not exists public.absenteismo (
  competencia date not null,
  setor_id int not null references public.setores(id),
  tipo text not null check (tipo in ('atestado', 'falta', 'outros')),
  horas numeric(10, 2) not null check (horas >= 0),
  ocorrencias int not null default 0,
  primary key (competencia, setor_id, tipo)
);
alter table public.absenteismo enable row level security;
drop policy if exists "escopo absenteismo" on public.absenteismo;
create policy "escopo absenteismo" on public.absenteismo for select to authenticated using (setor_id = any ((select public.setores_visiveis())::int[]));
grant select on public.absenteismo to authenticated;
grant all on public.absenteismo to service_role;

-- Demonstração: 2% a 4% das horas possíveis de cada setor (só na primeira vez)
do $$
begin
  if not exists (select 1 from public.absenteismo) then
    insert into public.absenteismo (competencia, setor_id, tipo, horas, ocorrencias)
    select h.competencia, h.setor_id, t.tipo, round(h.horas * (0.02 + (h.setor_id % 7) * 0.003) * t.peso, 2), greatest(1, round(h.horas * 0.0015 * t.peso))::int
    from public.horas_possiveis h
    cross join (values ('atestado', 0.55), ('falta', 0.30), ('outros', 0.15)) as t(tipo, peso);
  end if;
end $$;

-- Absenteísmo do escopo na competência mais recente com dados (até a competência da semana)
create or replace function public.f_absenteismo(p_semana smallint, p_unidade smallint default null, p_diretoria smallint default null, p_setor int default null)
returns jsonb language sql stable security definer set search_path = '' as $$
  with s as (select id from public.setores where id = any (public.setores_visiveis()) and id in (select public.f_setores(p_unidade, p_diretoria, p_setor))),
  c as (select max(a.competencia) as comp from public.absenteismo a where a.setor_id in (select id from s)
        and a.competencia <= (select competencia from public.semanas where id = p_semana)),
  a as (select tipo, sum(horas) as h, sum(ocorrencias) as n from public.absenteismo where competencia = (select comp from c) and setor_id in (select id from s) group by 1),
  hp as (select sum(horas) as h from public.horas_possiveis where competencia = (select comp from c) and setor_id in (select id from s))
  select jsonb_build_object(
    'competencia', (select comp from c),
    'horas', coalesce((select sum(h) from a), 0),
    'atestado', coalesce((select h from a where tipo = 'atestado'), 0),
    'falta', coalesce((select h from a where tipo = 'falta'), 0),
    'outros', coalesce((select h from a where tipo = 'outros'), 0),
    'ocorrencias', coalesce((select sum(n) from a), 0),
    'horas_possiveis', coalesce((select h from hp), 0),
    'pct', coalesce((select sum(h) from a) / nullif((select h from hp), 0), 0));
$$;

-- Importação das bases de pessoal (p_gravar = false só confere)
create or replace function public.f_importar_pessoal(p_base text, p_inicio date, p_fim date, p_arquivo text, p_linhas jsonb, p_gravar boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_comp date; x jsonb; i int := 0; erros jsonb := '[]'; avisos jsonb := '[]'; ok jsonb := '[]'; v_erro text;
  v_mat text; v_col int; v_set int; v_uni smallint; v_h numeric; v_v numeric; v_tipo text; v_lim int; v_ocu int; v_data date;
  v_semanas smallint[]; n_ok int := 0; v_resumo jsonb := '{}'; v_rotulo text;
begin
  perform public._pode_importar();
  if p_base not in ('he_folha', 'he_rescisao', 'absenteismo', 'turnover', 'quadro') then raise exception 'Base de importação inválida.'; end if;
  if p_inicio is null or p_fim is null or p_fim < p_inicio then raise exception 'Informe o período de apuração (data inicial e final).'; end if;
  if p_fim - p_inicio > 92 then raise exception 'Período de apuração de até 3 meses por arquivo.'; end if;
  if p_fim > current_date then raise exception 'O período não pode terminar no futuro.'; end if;
  v_comp := date_trunc('month', p_fim)::date;
  v_rotulo := case p_base when 'he_folha' then 'Horas extras · folha (FOPAG)' when 'he_rescisao' then 'Horas extras · rescisão'
                          when 'absenteismo' then 'Absenteísmo' when 'turnover' then 'Turnover' else 'Quadro: limite × real' end;
  if p_base = 'quadro' then
    select array_agg(id) into v_semanas from public.semanas where fim between p_inicio and p_fim;
    if v_semanas is null then raise exception 'Nenhum período do banco de horas termina entre essas datas. Importe o banco do período antes do quadro.'; end if;
  end if;

  for x in select * from jsonb_array_elements(p_linhas) loop
    i := i + 1; v_erro := null; v_col := null; v_set := null; v_uni := null;
    v_mat := nullif(trim(x ->> 'matricula'), '');
    begin
      -- Setor: pela matrícula (cadastro) ou por filial + setor
      if v_mat is not null and p_base <> 'quadro' then
        select id, setor_id into v_col, v_set from public.colaboradores where matricula = v_mat;
      end if;
      if v_set is null and coalesce(trim(x ->> 'setor'), '') <> '' then
        if coalesce(trim(x ->> 'filial'), '') <> '' then
          select id into v_uni from public.unidades where lower(trim(nome)) = lower(trim(x ->> 'filial'));
          if v_uni is null then raise exception 'filial "%" não cadastrada', x ->> 'filial'; end if;
          select id into v_set from public.setores where unidade_id = v_uni and lower(trim(nome)) = lower(trim(x ->> 'setor'));
        else
          select min(id) into v_set from public.setores where lower(trim(nome)) = lower(trim(x ->> 'setor')) having count(*) = 1;
        end if;
        if v_set is null then raise exception 'setor "%" não encontrado%', x ->> 'setor', case when v_uni is null then ' (informe a filial)' else ' na filial' end; end if;
      end if;
      if v_set is null then
        raise exception '%', case when v_mat is not null and p_base <> 'quadro' then 'matrícula ' || v_mat || ' não cadastrada (informe filial e setor)' else 'informe filial e setor' end;
      end if;

      if p_base in ('he_folha', 'he_rescisao') then
        v_h := nullif(replace(x ->> 'horas', ',', '.'), '')::numeric; v_v := coalesce(nullif(replace(x ->> 'valor', ',', '.'), '')::numeric, 0);
        if v_h is null or v_h < 0 then raise exception 'horas inválidas'; end if;
        if v_v < 0 then raise exception 'valor negativo'; end if;
        if v_h > 0 and v_v = 0 then avisos := avisos || jsonb_build_object('linha', i + 1, 'texto', 'horas sem valor em R$'); end if;
        ok := ok || jsonb_build_object('setor', v_set, 'horas', v_h, 'valor', v_v);
      elsif p_base = 'absenteismo' then
        v_h := nullif(replace(x ->> 'horas', ',', '.'), '')::numeric;
        if v_h is null or v_h <= 0 then raise exception 'horas de ausência inválidas'; end if;
        if v_h > 220 then raise exception 'ausência de % h numa linha: fora do padrão', v_h; end if;
        v_tipo := lower(coalesce(x ->> 'tipo', ''));
        v_tipo := case when v_tipo like '%atest%' or v_tipo like '%medic%' or v_tipo like '%cid%' then 'atestado'
                       when v_tipo like '%falt%' or v_tipo like '%injust%' or v_tipo like '%atras%' then 'falta' else 'outros' end;
        ok := ok || jsonb_build_object('setor', v_set, 'horas', v_h, 'tipo', v_tipo);
      elsif p_base = 'turnover' then
        v_tipo := lower(coalesce(x ->> 'movimento', ''));
        v_tipo := case when v_tipo like 'adm%' or v_tipo like '%entrada%' or v_tipo like '%contrat%' then 'admissao'
                       when v_tipo like '%deslig%' or v_tipo like '%demiss%' or v_tipo like '%saida%' or v_tipo like '%saída%' or v_tipo like '%rescis%' then 'desligamento' end;
        if v_tipo is null then raise exception 'movimento "%" não reconhecido (use admissão ou desligamento)', x ->> 'movimento'; end if;
        v_data := nullif(x ->> 'data', '')::date;
        if v_data is not null and (v_data < p_inicio or v_data > p_fim) then avisos := avisos || jsonb_build_object('linha', i + 1, 'texto', 'data fora do período de apuração'); end if;
        ok := ok || jsonb_build_object('setor', v_set, 'colaborador', v_col, 'tipo', v_tipo, 'data', v_data, 'motivo', lower(coalesce(x ->> 'motivo', '')));
      else -- quadro
        if coalesce(trim(x ->> 'funcao'), '') = '' then raise exception 'função vazia'; end if;
        v_lim := nullif(x ->> 'limite', '')::numeric::int;
        if v_lim is null or v_lim < 0 then raise exception 'limite inválido'; end if;
        v_ocu := nullif(x ->> 'ocupado', '')::numeric::int;
        if v_ocu is not null and v_ocu < 0 then raise exception 'ocupado inválido'; end if;
        ok := ok || jsonb_build_object('setor', v_set, 'funcao', trim(x ->> 'funcao'), 'limite', v_lim, 'ocupado', v_ocu);
      end if;
    exception when others then
      v_erro := sqlerrm; erros := erros || jsonb_build_object('linha', i + 1, 'texto', v_erro);
    end;
    if v_erro is null then n_ok := n_ok + 1; end if;
  end loop;

  if p_gravar and n_ok > 0 then
    if p_base in ('he_folha', 'he_rescisao') then
      delete from public.horas_extras where competencia = v_comp and tipo = case p_base when 'he_folha' then 'folha' else 'rescisao' end;
      insert into public.horas_extras (competencia, setor_id, tipo, horas, valor)
      select v_comp, (o ->> 'setor')::int, case p_base when 'he_folha' then 'folha' else 'rescisao' end, sum((o ->> 'horas')::numeric), sum((o ->> 'valor')::numeric)
      from jsonb_array_elements(ok) o group by 2;
      select jsonb_build_object('horas', round(sum((o ->> 'horas')::numeric), 2), 'valor', round(sum((o ->> 'valor')::numeric), 2)) into v_resumo from jsonb_array_elements(ok) o;
    elsif p_base = 'absenteismo' then
      delete from public.absenteismo where competencia = v_comp;
      insert into public.absenteismo (competencia, setor_id, tipo, horas, ocorrencias)
      select v_comp, (o ->> 'setor')::int, o ->> 'tipo', sum((o ->> 'horas')::numeric), count(*) from jsonb_array_elements(ok) o group by 2, 3;
      select jsonb_build_object('horas', round(sum((o ->> 'horas')::numeric), 2), 'ocorrencias', count(*)) into v_resumo from jsonb_array_elements(ok) o;
    elsif p_base = 'turnover' then
      -- Desligados do cadastro saem do quadro ativo
      update public.colaboradores c set situacao = 'Desligado', situacao_inicio = coalesce((o ->> 'data')::date, p_fim), situacao_fim = null
      from jsonb_array_elements(ok) o where o ->> 'tipo' = 'desligamento' and c.id = (o ->> 'colaborador')::int and c.situacao <> 'Desligado';
      delete from public.turnover where competencia = v_comp;
      insert into public.turnover (competencia, setor_id, hc, admissoes, desligamentos, aumento_quadro, reducao_quadro)
      select v_comp, s.id,
        (select count(*) from public.colaboradores c where c.setor_id = s.id and c.situacao <> 'Desligado'),
        count(*) filter (where o ->> 'tipo' = 'admissao'), count(*) filter (where o ->> 'tipo' = 'desligamento'),
        count(*) filter (where o ->> 'tipo' = 'admissao' and o ->> 'motivo' like '%aument%'),
        count(*) filter (where o ->> 'tipo' = 'desligamento' and (o ->> 'motivo' like '%redu%' or o ->> 'motivo' like '%extin%'))
      from public.setores s left join jsonb_array_elements(ok) o on (o ->> 'setor')::int = s.id
      group by s.id
      having (select count(*) from public.colaboradores c where c.setor_id = s.id and c.situacao <> 'Desligado') > 0 or count(o) > 0;
      select jsonb_build_object('admissoes', count(*) filter (where o ->> 'tipo' = 'admissao'), 'desligamentos', count(*) filter (where o ->> 'tipo' = 'desligamento')) into v_resumo from jsonb_array_elements(ok) o;
    else
      delete from public.quadro q where q.semana_id = any (v_semanas) and q.setor_id in (select (o ->> 'setor')::int from jsonb_array_elements(ok) o);
      insert into public.quadro (semana_id, funcao, setor_id, limite, ocupado)
      select w, o.funcao, o.setor, o.limite,
        coalesce(o.ocupado, (select count(*) from public.colaboradores c where c.setor_id = o.setor and lower(trim(c.funcao)) = lower(o.funcao) and c.situacao <> 'Desligado'))::int
      from unnest(v_semanas) w
      cross join (select (j ->> 'setor')::int as setor, j ->> 'funcao' as funcao, sum((j ->> 'limite')::int)::int as limite,
                         sum(nullif(j ->> 'ocupado', '')::int)::int as ocupado
                  from jsonb_array_elements(ok) j group by 1, 2) o;
      select jsonb_build_object('funcoes', count(*), 'limite', sum((o ->> 'limite')::int), 'periodos', array_length(v_semanas, 1)) into v_resumo from jsonb_array_elements(ok) o;
    end if;
    insert into public.importacoes (base, arquivo, semana_id, linhas, importadas, ignoradas, usuario_id, detalhe)
    values (v_rotulo, p_arquivo, null, i, n_ok, i - n_ok, auth.uid(), jsonb_build_object('inicio', p_inicio, 'fim', p_fim, 'competencia', v_comp, 'base', p_base) || v_resumo);
    perform public.f_auditar('Importação publicada', v_rotulo || ' · ' || coalesce(nullif(p_arquivo, ''), 'arquivo') || ' · ' || n_ok || ' linhas · '
      || to_char(p_inicio, 'DD/MM/YYYY') || ' a ' || to_char(p_fim, 'DD/MM/YYYY'), true);
  end if;

  return jsonb_build_object('total', i, 'ok', n_ok, 'gravado', p_gravar and n_ok > 0, 'competencia', v_comp, 'resumo', v_resumo,
    'erros', (select coalesce(jsonb_agg(e), '[]') from (select e from jsonb_array_elements(erros) e limit 200) q),
    'avisos', (select coalesce(jsonb_agg(a), '[]') from (select a from jsonb_array_elements(avisos) a limit 200) q),
    'n_erros', jsonb_array_length(erros), 'n_avisos', jsonb_array_length(avisos));
end;
$$;

revoke execute on function public.f_importar_pessoal(text, date, date, text, jsonb, boolean) from public, anon;
grant execute on function public.f_importar_pessoal(text, date, date, text, jsonb, boolean), public.f_absenteismo(smallint, smallint, smallint, int) to authenticated;
grant execute on all functions in schema public to service_role;
