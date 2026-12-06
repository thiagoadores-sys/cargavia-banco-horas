-- =====================================================================
-- 12_convencao_vinculos.sql — Parametrização: convenção por unidade e/ou função
-- Prioridade (da mais específica para a mais geral):
--   1. colaborador com convenção informada na planilha (exceção manual)
--   2. unidade + função   3. função (todas as unidades)   4. unidade   5. convenção padrão
-- Rode depois do 11. Pode rodar de novo.
-- =====================================================================

create table if not exists public.convencao_vinculos (
  id int generated always as identity primary key,
  convencao_id int not null references public.convencoes(id) on delete cascade,
  unidade_id smallint references public.unidades(id) on delete cascade,
  funcao text,
  criado_por uuid references auth.users(id),
  criado_em timestamptz not null default now(),
  check (unidade_id is not null or nullif(trim(funcao), '') is not null)
);
create unique index if not exists convencao_vinculos_unico on public.convencao_vinculos (coalesce(unidade_id, 0), lower(coalesce(trim(funcao), '')));
alter table public.convencao_vinculos enable row level security;
drop policy if exists "logado le vinculos" on public.convencao_vinculos;
create policy "logado le vinculos" on public.convencao_vinculos for select to authenticated using (true);
grant select on public.convencao_vinculos to authenticated;
grant all on public.convencao_vinculos to service_role;

-- Exceção manual vinda da planilha (sem ela, vale o vínculo por unidade/função)
alter table public.colaboradores add column if not exists convencao_manual boolean not null default false;
grant select (convencao_manual) on public.colaboradores to authenticated;

-- Convenção que vale para uma pessoa
create or replace function public._convencao_de(p_colab int)
returns int language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select c.convencao_id from public.colaboradores c where c.id = p_colab and c.convencao_manual and c.convencao_id is not null),
    (select v.convencao_id from public.colaboradores c join public.setores s on s.id = c.setor_id
       join public.convencao_vinculos v on (v.unidade_id is null or v.unidade_id = s.unidade_id)
        and (nullif(trim(v.funcao), '') is null or lower(trim(v.funcao)) = lower(trim(c.funcao)))
     where c.id = p_colab
     order by (v.unidade_id is not null and nullif(trim(v.funcao), '') is not null) desc,
              (nullif(trim(v.funcao), '') is not null) desc, v.id
     limit 1),
    (select min(id) from public.convencoes));
$$;

-- As regras passam a usar a convenção resolvida acima
create or replace function public._prazo_meses(p_colab int)
returns int language sql stable security definer set search_path = '' as $$
  select case c.acordo when 'coletivo' then v.prazo_coletivo_meses else v.prazo_individual_meses end
  from public.colaboradores c join public.convencoes v on v.id = public._convencao_de(c.id)
  where c.id = p_colab;
$$;

create or replace function public._adicional_dia(p_colab int, p_dia date)
returns numeric language sql stable security definer set search_path = '' as $$
  select case when public._eh_feriado(p_dia, s.unidade_id) then v.adicional_feriado
              when extract(isodow from p_dia) = 7 then v.adicional_domingo
              else v.adicional_util end
  from public.colaboradores c
  join public.setores s on s.id = c.setor_id
  join public.convencoes v on v.id = public._convencao_de(c.id)
  where c.id = p_colab;
$$;

create or replace function public._vencimento(p_colab int, p_data date)
returns date language sql stable security definer set search_path = '' as $$
  select case v.vencimento
    when 'data_exata' then (p_data + make_interval(months => public._prazo_meses(p_colab)))::date
    else (date_trunc('month', p_data) + make_interval(months => public._prazo_meses(p_colab)) - interval '1 day')::date
  end
  from public.colaboradores c join public.convencoes v on v.id = public._convencao_de(c.id)
  where c.id = p_colab;
$$;

create or replace function public.f_recalcular_passivo(p_semana smallint default null)
returns int language plpgsql security definer set search_path = '' as $$
declare v_sem smallint := coalesce(p_semana, (select max(id) from public.semanas)); v_fim date; n int;
begin
  select fim into v_fim from public.semanas where id = v_sem;
  with cam as (
    select k.colaborador_id, sum(k.horas) as h, sum(k.horas * public._adicional_dia(k.colaborador_id, k.data)) as ha
    from public._camadas(v_fim) k group by 1
  ),
  padrao as (
    select c.id, c.valor_hora, v.adicional_util from public.colaboradores c
    join public.convencoes v on v.id = public._convencao_de(c.id)
  )
  update public.banco_horas b
  set valor = round(greatest(b.horas, 0) * p.valor_hora * (1 + coalesce(cam.ha / nullif(cam.h, 0), p.adicional_util)), 2)
  from padrao p left join cam on cam.colaborador_id = p.id
  where b.semana_id = v_sem and p.id = b.colaborador_id;
  get diagnostics n = row_count;
  return n;
end;
$$;

-- Importação do cadastro: convenção em branco = segue o vínculo; preenchida = exceção manual
create or replace function public.f_importar_cadastro(p_linhas jsonb, p_gravar boolean default false, p_arquivo text default '')
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  x jsonb; i int := 0; erros jsonb := '[]'; avisos jsonb := '[]';
  v_mat text; v_setor int; v_conv int; v_esc text; v_ini date; v_adm date; v_sal numeric; v_adic numeric; v_div int; v_jd numeric;
  v_acordo text; v_sit text; v_id int; v_vh_ant numeric; n_ok int := 0; n_novos int := 0; n_atual int := 0; v_erro text;
  vistos text[] := '{}';
begin
  perform public._pode_importar();
  for x in select * from jsonb_array_elements(p_linhas) loop
    i := i + 1; v_erro := null;
    v_mat := nullif(trim(x ->> 'matricula'), '');
    begin
      if v_mat is null then raise exception 'matrícula vazia'; end if;
      if v_mat = any (vistos) then raise exception 'matrícula repetida no arquivo'; end if;
      vistos := vistos || v_mat;
      select s.id into v_setor from public.setores s join public.unidades u on u.id = s.unidade_id
        where lower(trim(s.nome)) = lower(trim(x ->> 'setor')) and lower(trim(u.nome)) = lower(trim(x ->> 'unidade'));
      if v_setor is null then raise exception 'setor "%" na unidade "%" não existe no sistema', x ->> 'setor', x ->> 'unidade'; end if;
      select id into v_id from public.colaboradores where matricula = v_mat;
      if v_id is null and (coalesce(trim(x ->> 'nome'), '') = '' or coalesce(trim(x ->> 'funcao'), '') = '') then raise exception 'colaborador novo sem nome ou função'; end if;
      v_adm := nullif(x ->> 'admissao', '')::date;
      if v_id is null and v_adm is null then raise exception 'colaborador novo sem data de admissão'; end if;
      v_sit := coalesce(nullif(trim(x ->> 'situacao'), ''), 'Ativo');
      if v_sit not in ('Ativo', 'Férias', 'Afastado', 'Desligado') then raise exception 'situação "%" inválida (use Ativo, Férias, Afastado ou Desligado)', v_sit; end if;
      v_sal := nullif(replace(x ->> 'salario_base', ',', '.'), '')::numeric;
      v_adic := coalesce(nullif(replace(x ->> 'adicionais', ',', '.'), '')::numeric, 0);
      v_div := coalesce(nullif(x ->> 'divisor', '')::int, 220);
      if v_sal is not null and v_sal <= 0 then raise exception 'salário inválido'; end if;
      if v_adic < 0 then raise exception 'adicionais negativos'; end if;
      if v_div not between 100 and 240 then raise exception 'divisor % fora do padrão (100 a 240)', v_div; end if;
      v_esc := nullif(trim(x ->> 'escala'), '');
      if v_esc is not null and v_esc not in ('5x2', '6x1', '12x36', '12x72', '24x48') then raise exception 'escala "%" inválida', v_esc; end if;
      v_ini := nullif(x ->> 'inicio_escala', '')::date;
      if v_esc in ('12x36', '12x72', '24x48') and v_ini is null then raise exception 'escala % precisa da data do 1º plantão (inicio_escala)', v_esc; end if;
      v_jd := nullif(replace(x ->> 'jornada_diaria', ',', '.'), '')::numeric;
      if v_jd is not null and v_jd not between 1 and 24 then raise exception 'jornada diária % inválida', v_jd; end if;
      v_acordo := lower(coalesce(nullif(trim(x ->> 'acordo'), ''), 'individual'));
      if v_acordo not in ('individual', 'coletivo') then raise exception 'acordo "%" inválido (individual ou coletivo)', v_acordo; end if;
      v_conv := null;
      if coalesce(trim(x ->> 'convencao'), '') <> '' then
        select id into v_conv from public.convencoes where lower(nome) = lower(trim(x ->> 'convencao'));
        if v_conv is null then avisos := avisos || jsonb_build_object('linha', i + 1, 'matricula', v_mat, 'texto', 'convenção "' || (x ->> 'convencao') || '" não cadastrada: vale a convenção da unidade/função'); end if;
      end if;
      if v_sal is null then avisos := avisos || jsonb_build_object('linha', i + 1, 'matricula', v_mat, 'texto', 'sem salário: o passivo continua com o valor-hora atual'); end if;
      if v_esc is null then avisos := avisos || jsonb_build_object('linha', i + 1, 'matricula', v_mat, 'texto', 'sem escala: horas previstas não serão recalculadas'); end if;
      if v_id is not null and v_sal is not null then
        select (r.salario_base + r.adicionais) into v_vh_ant from public.remuneracoes r where r.colaborador_id = v_id;
        if v_vh_ant is not null and abs((v_sal + v_adic) / v_vh_ant - 1) > 0.5 then
          avisos := avisos || jsonb_build_object('linha', i + 1, 'matricula', v_mat, 'texto', 'remuneração mudou mais de 50% em relação à última importação');
        end if;
      end if;
    exception when others then
      v_erro := sqlerrm;
      erros := erros || jsonb_build_object('linha', i + 1, 'matricula', coalesce(v_mat, ''), 'texto', v_erro);
    end;

    if v_erro is null then
      n_ok := n_ok + 1;
      if v_id is null then n_novos := n_novos + 1; else n_atual := n_atual + 1; end if;
      if p_gravar then
        if v_id is null then
          v_id := coalesce((select max(id) from public.colaboradores), 0) + 1;
          insert into public.colaboradores (id, matricula, nome, funcao, setor_id, valor_hora, admissao, situacao, situacao_inicio, situacao_fim, convencao_id, convencao_manual, acordo)
          values (v_id, v_mat, trim(x ->> 'nome'), trim(x ->> 'funcao'), v_setor,
                  coalesce(round((v_sal + v_adic) / v_div, 2), 1), v_adm, v_sit, nullif(x ->> 'situacao_inicio', '')::date, nullif(x ->> 'situacao_fim', '')::date,
                  v_conv, v_conv is not null, v_acordo);
        else
          update public.colaboradores set
            nome = coalesce(nullif(trim(x ->> 'nome'), ''), nome), funcao = coalesce(nullif(trim(x ->> 'funcao'), ''), funcao),
            setor_id = v_setor, admissao = coalesce(v_adm, admissao), situacao = v_sit,
            situacao_inicio = nullif(x ->> 'situacao_inicio', '')::date, situacao_fim = nullif(x ->> 'situacao_fim', '')::date,
            convencao_id = v_conv, convencao_manual = v_conv is not null, acordo = v_acordo
          where id = v_id;
        end if;
        if v_sal is not null then
          insert into public.remuneracoes (colaborador_id, salario_base, adicionais, divisor, atualizado_por)
          values (v_id, v_sal, v_adic, v_div, auth.uid())
          on conflict (colaborador_id) do update set salario_base = excluded.salario_base, adicionais = excluded.adicionais,
            divisor = excluded.divisor, atualizado_por = excluded.atualizado_por, atualizado_em = now();
        end if;
        if v_esc is not null then
          insert into public.escalas (colaborador_id, setor_id, escala, inicio_ciclo, jornada_diaria, origem, alterado_por)
          values (v_id, v_setor, v_esc, coalesce(v_ini, date_trunc('month', current_date)::date), v_jd, 'rh', auth.uid())
          on conflict (colaborador_id) do update set setor_id = excluded.setor_id, escala = excluded.escala, inicio_ciclo = excluded.inicio_ciclo,
            jornada_diaria = excluded.jornada_diaria, origem = 'rh', alterado_por = excluded.alterado_por, alterado_em = now();
        end if;
      end if;
    end if;
  end loop;

  if p_gravar and n_ok > 0 then
    perform public.f_recalcular_passivo(null);
    perform public.f_recalcular_horas_possiveis((select competencia from public.semanas order by id desc limit 1));
    insert into public.importacoes (base, arquivo, semana_id, linhas, importadas, ignoradas, usuario_id)
    values ('Cadastro de colaboradores', p_arquivo, null, i, n_ok, i - n_ok, auth.uid());
    perform public.f_auditar('Importação publicada', 'Cadastro de colaboradores · ' || coalesce(nullif(p_arquivo, ''), 'arquivo') || ' · ' || n_ok || ' linhas (' || n_novos || ' novos)', true);
  end if;
  return jsonb_build_object('total', i, 'ok', n_ok, 'novos', n_novos, 'atualizados', n_atual, 'gravado', p_gravar and n_ok > 0,
    'erros', (select coalesce(jsonb_agg(e), '[]') from (select e from jsonb_array_elements(erros) e limit 200) q),
    'avisos', (select coalesce(jsonb_agg(a), '[]') from (select a from jsonb_array_elements(avisos) a limit 200) q),
    'n_erros', jsonb_array_length(erros), 'n_avisos', jsonb_array_length(avisos));
end;
$$;

-- Vínculos (RH e Presidência)
create or replace function public.f_vinculo_salvar(p_convencao int, p_unidade smallint, p_funcao text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public._pode_importar();
  if p_unidade is null and nullif(trim(p_funcao), '') is null then raise exception 'Escolha uma unidade, uma função ou as duas.'; end if;
  if exists (select 1 from public.convencao_vinculos where coalesce(unidade_id, 0) = coalesce(p_unidade, 0) and lower(coalesce(trim(funcao), '')) = lower(coalesce(trim(p_funcao), ''))) then
    raise exception 'Já existe uma convenção vinculada a essa combinação. Remova a anterior primeiro.';
  end if;
  insert into public.convencao_vinculos (convencao_id, unidade_id, funcao, criado_por) values (p_convencao, p_unidade, nullif(trim(p_funcao), ''), auth.uid());
  perform public.f_recalcular_passivo(null);
  perform public.f_auditar('Convenção vinculada', (select nome from public.convencoes where id = p_convencao) || ' · '
    || coalesce((select nome from public.unidades where id = p_unidade), 'todas as unidades') || ' · ' || coalesce(nullif(trim(p_funcao), ''), 'todas as funções'), true);
end;
$$;

create or replace function public.f_vinculo_excluir(p_id int)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public._pode_importar();
  delete from public.convencao_vinculos where id = p_id;
  perform public.f_recalcular_passivo(null);
  perform public.f_auditar('Vínculo de convenção removido', 'vínculo ' || p_id, true);
end;
$$;

-- Quantos colaboradores (no escopo de quem consulta) cada convenção atende hoje
create or replace function public.f_convencoes_uso()
returns table (convencao_id int, colaboradores bigint, manuais bigint)
language sql stable security definer set search_path = '' as $$
  select public._convencao_de(c.id), count(*), count(*) filter (where c.convencao_manual)
  from public.colaboradores c
  where c.situacao <> 'Desligado' and c.setor_id = any (public.setores_visiveis())
  group by 1;
$$;

do $$ begin perform public.f_recalcular_passivo(s.id) from (select id from public.semanas order by id desc limit 2) s; end $$;

revoke execute on function public._convencao_de(int) from public, anon, authenticated;
revoke execute on function public.f_vinculo_salvar(int, smallint, text), public.f_vinculo_excluir(int) from public, anon;
grant execute on function public.f_vinculo_salvar(int, smallint, text), public.f_vinculo_excluir(int), public.f_convencoes_uso(),
  public.f_importar_cadastro(jsonb, boolean, text) to authenticated;
grant execute on all functions in schema public to service_role;

-- ---------------------------------------------------------------------
-- Valor da hora extra por convenção
--   percentual: valor-hora da pessoa × (1 + adicional do tipo de dia)
--   valor_fixo: R$ por hora definido na convenção (dia útil, domingo, feriado)
-- ---------------------------------------------------------------------
alter table public.convencoes add column if not exists modo_he text not null default 'percentual';
alter table public.convencoes drop constraint if exists convencoes_modo_he_check;
alter table public.convencoes add constraint convencoes_modo_he_check check (modo_he in ('percentual', 'valor_fixo'));
alter table public.convencoes add column if not exists valor_he_util numeric(10, 2) check (valor_he_util is null or valor_he_util > 0);
alter table public.convencoes add column if not exists valor_he_domingo numeric(10, 2) check (valor_he_domingo is null or valor_he_domingo > 0);
alter table public.convencoes add column if not exists valor_he_feriado numeric(10, 2) check (valor_he_feriado is null or valor_he_feriado > 0);

-- Valor em R$ de uma hora extra feita por uma pessoa num dia
create or replace function public._valor_he(p_colab int, p_dia date)
returns numeric language sql stable security definer set search_path = '' as $$
  select case when v.modo_he = 'valor_fixo' then
      coalesce(case when public._eh_feriado(p_dia, s.unidade_id) then v.valor_he_feriado
                    when extract(isodow from p_dia) = 7 then v.valor_he_domingo
                    else v.valor_he_util end,
               v.valor_he_util, c.valor_hora * (1 + public._adicional_dia(p_colab, p_dia)))
    else c.valor_hora * (1 + public._adicional_dia(p_colab, p_dia)) end
  from public.colaboradores c join public.setores s on s.id = c.setor_id
  join public.convencoes v on v.id = public._convencao_de(c.id)
  where c.id = p_colab;
$$;

-- Passivo: com extrato, cada hora em aberto vale o valor do dia em que foi feita; sem extrato, o valor de dia útil
create or replace function public.f_recalcular_passivo(p_semana smallint default null)
returns int language plpgsql security definer set search_path = '' as $$
declare v_sem smallint := coalesce(p_semana, (select max(id) from public.semanas)); v_fim date; n int;
begin
  select fim into v_fim from public.semanas where id = v_sem;
  with cam as (
    select k.colaborador_id, sum(k.horas) as h, sum(k.horas * public._valor_he(k.colaborador_id, k.data)) as hv
    from public._camadas(v_fim) k group by 1
  ),
  padrao as (
    select c.id, case when v.modo_he = 'valor_fixo' and v.valor_he_util is not null then v.valor_he_util
                      else c.valor_hora * (1 + v.adicional_util) end as vhe
    from public.colaboradores c join public.convencoes v on v.id = public._convencao_de(c.id)
  )
  update public.banco_horas b
  set valor = round(greatest(b.horas, 0) * coalesce(cam.hv / nullif(cam.h, 0), p.vhe), 2)
  from padrao p left join cam on cam.colaborador_id = p.id
  where b.semana_id = v_sem and p.id = b.colaborador_id;
  get diagnostics n = row_count;
  return n;
end;
$$;

-- Salvar convenção: adicionais, prazos, vencimento e forma de cálculo da hora extra
create or replace function public.f_convencao_salvar(p jsonb)
returns int language plpgsql security definer set search_path = '' as $$
declare
  v_id int := nullif(p ->> 'id', '')::int; v_venc text := coalesce(nullif(p ->> 'vencimento', ''), 'mes_fechado');
  v_modo text := coalesce(nullif(p ->> 'modo_he', ''), 'percentual');
  v_vu numeric := nullif(p ->> 'valor_he_util', '')::numeric; v_vd numeric := nullif(p ->> 'valor_he_domingo', '')::numeric; v_vf numeric := nullif(p ->> 'valor_he_feriado', '')::numeric;
begin
  perform public._pode_importar();
  if v_venc not in ('mes_fechado', 'data_exata') then raise exception 'Regra de vencimento inválida.'; end if;
  if v_modo not in ('percentual', 'valor_fixo') then raise exception 'Forma de cálculo inválida.'; end if;
  if v_modo = 'valor_fixo' and coalesce(v_vu, 0) <= 0 then raise exception 'Com valor fixo, informe ao menos o valor da hora extra em dia útil.'; end if;
  if v_id is null then
    insert into public.convencoes (nome, sindicato, adicional_util, adicional_domingo, adicional_feriado, prazo_individual_meses, prazo_coletivo_meses, divisor_padrao,
                                   regra_descricao, regra_confirmada, vencimento, modo_he, valor_he_util, valor_he_domingo, valor_he_feriado, atualizado_por)
    values (trim(p ->> 'nome'), coalesce(p ->> 'sindicato', ''), (p ->> 'adicional_util')::numeric, (p ->> 'adicional_domingo')::numeric, (p ->> 'adicional_feriado')::numeric,
            (p ->> 'prazo_individual_meses')::int, (p ->> 'prazo_coletivo_meses')::int, (p ->> 'divisor_padrao')::int,
            coalesce(nullif(p ->> 'regra_descricao', ''), 'Aguardando a regra de cálculo da hora extra do cliente.'), coalesce((p ->> 'regra_confirmada')::boolean, false),
            v_venc, v_modo, v_vu, v_vd, v_vf, auth.uid())
    returning id into v_id;
  else
    update public.convencoes set nome = trim(p ->> 'nome'), sindicato = coalesce(p ->> 'sindicato', ''),
      adicional_util = (p ->> 'adicional_util')::numeric, adicional_domingo = (p ->> 'adicional_domingo')::numeric, adicional_feriado = (p ->> 'adicional_feriado')::numeric,
      prazo_individual_meses = (p ->> 'prazo_individual_meses')::int, prazo_coletivo_meses = (p ->> 'prazo_coletivo_meses')::int, divisor_padrao = (p ->> 'divisor_padrao')::int,
      regra_descricao = coalesce(nullif(p ->> 'regra_descricao', ''), regra_descricao), regra_confirmada = coalesce((p ->> 'regra_confirmada')::boolean, false),
      vencimento = v_venc, modo_he = v_modo, valor_he_util = v_vu, valor_he_domingo = v_vd, valor_he_feriado = v_vf,
      atualizado_por = auth.uid(), atualizado_em = now()
    where id = v_id;
  end if;
  perform public.f_recalcular_passivo(null);
  perform public.f_auditar('Regra trabalhista alterada', 'Convenção ' || (p ->> 'nome') || ' · '
    || case v_modo when 'valor_fixo' then 'HE valor fixo R$ ' || v_vu || ' / dom. ' || coalesce(v_vd::text, '-') || ' / fer. ' || coalesce(v_vf::text, '-')
       else 'HE ' || round((p ->> 'adicional_util')::numeric * 100) || '% / dom. ' || round((p ->> 'adicional_domingo')::numeric * 100) || '% / fer. ' || round((p ->> 'adicional_feriado')::numeric * 100) || '%' end
    || ' · vencimento ' || case v_venc when 'mes_fechado' then 'por mês fechado' else 'pela data exata' end, true);
  return v_id;
end;
$$;

do $$ begin perform public.f_recalcular_passivo(s.id) from (select id from public.semanas order by id desc limit 2) s; end $$;
revoke execute on function public._valor_he(int, date) from public, anon, authenticated;
grant execute on function public.f_convencao_salvar(jsonb) to authenticated;
grant execute on all functions in schema public to service_role;
