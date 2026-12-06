-- =====================================================================
-- 15_banco_com_cadastro.sql — O arquivo do banco de horas também atualiza o cadastro
-- O relatório do sistema de ponto já traz filial, função, escala e salário-hora de cada pessoa.
-- Colunas aceitas por linha (só matrícula e saldo são obrigatórias):
--   matricula, horas, nome, filial, setor, funcao, escala, valor_hora
--   • filial = nome da unidade no sistema; setor = nome do setor (se não vier, mantém o setor atual,
--     ou o setor de mesmo nome na nova filial quando a pessoa mudou de filial)
--   • valor_hora: o valor-hora passa a ser o do arquivo (mantém os adicionais e o divisor cadastrados)
--   • escala: 5x2, 6x1, 12x36, 12x72 ou 24x48 (aceita 12X36, "12 x 36")
--   • matrícula nova com nome, função e setor identificável → colaborador criado (admissão = início do período)
--   • período de apuração livre: o cliente escolhe as datas; repetir as mesmas datas substitui a importação
--   • histórico: cada importação guarda o período e o resumo do que mudou
-- Rode depois do 14. Pode rodar de novo.
-- =====================================================================

alter table public.importacoes add column if not exists detalhe jsonb not null default '{}';

-- Os dados de demonstração do extrato (10_dados_reais) saem: o vencimento passa a ser apurado pelo histórico de saldos importados
delete from public.banco_lancamentos where arquivo = 'demonstração';

create or replace function public.f_importar_banco(p_inicio date, p_fim date, p_arquivo text, p_linhas jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_sem smallint; v_novo boolean := false; n_ok int; n_tot int := 0; v_sem_cad text[] := '{}'; avisos jsonb := '[]';
  x jsonb; v_mat text; v_id int; v_set int; v_set_atual int; v_uni smallint; v_uni_atual smallint; v_nome_set text;
  v_funcao text; v_nome text; v_esc text; v_vh numeric; n_novos int := 0; n_cad int := 0; n_esc int := 0; n_sal int := 0; v_mudou boolean;
  v_linhas jsonb := '[]'; v_msg text;
begin
  if coalesce(public.meu_papel() not in ('rh', 'mestre'), true) and not public.is_admin() then raise exception 'Apenas RH ou administradores importam dados.'; end if;
  -- Período de apuração livre (definido pelo cliente). Mesmo período de novo = substitui a importação anterior.
  if p_inicio is null or p_fim is null or p_fim < p_inicio then raise exception 'Informe o período de apuração (data inicial e final).'; end if;
  if p_fim - p_inicio > 92 then raise exception 'Período de apuração de até 3 meses por arquivo.'; end if;
  if p_fim > current_date then raise exception 'O período não pode terminar no futuro.'; end if;
  select id into v_sem from public.semanas where inicio = p_inicio and fim = p_fim;
  if v_sem is null then
    select 'Esse período se sobrepõe ao já importado de ' || to_char(inicio, 'DD/MM/YYYY') || ' a ' || to_char(fim, 'DD/MM/YYYY')
           || '. Use exatamente as mesmas datas para substituir, ou um período que não se sobreponha.' into v_msg
      from public.semanas where daterange(inicio, fim, '[]') && daterange(p_inicio, p_fim, '[]') order by id limit 1;
    if v_msg is not null then raise exception '%', v_msg; end if;
    if p_inicio < (select max(fim) from public.semanas) then
      raise exception 'Períodos anteriores ao último importado (%) ainda não podem ser incluídos. Importe do mais antigo para o mais recente.', to_char((select max(fim) from public.semanas), 'DD/MM/YYYY');
    end if;
    v_sem := coalesce((select max(id) + 1 from public.semanas), 1); v_novo := true;
    insert into public.semanas (id, inicio, fim, competencia, rotulo)
    values (v_sem, p_inicio, p_fim, date_trunc('month', p_fim)::date,
            case when extract(year from p_inicio) = extract(year from current_date) then to_char(p_inicio, 'DD/MM') || ' a ' || to_char(p_fim, 'DD/MM')
                 else to_char(p_inicio, 'DD/MM/YY') || ' a ' || to_char(p_fim, 'DD/MM/YY') end);
    insert into public.quadro (semana_id, funcao, setor_id, limite, ocupado) select v_sem, funcao, setor_id, limite, ocupado from public.quadro where semana_id = v_sem - 1;
    insert into public.metas (competencia, unidade_id, meta_reducao, meta_ibh)
      select date_trunc('month', p_fim)::date, unidade_id, meta_reducao, meta_ibh from public.metas where competencia = (select competencia from public.semanas where id = v_sem - 1)
      on conflict do nothing;
  end if;

  -- 1. Cadastro vindo do próprio arquivo
  for x in select * from jsonb_array_elements(p_linhas) loop
    n_tot := n_tot + 1;
    v_mat := nullif(trim(x ->> 'matricula'), '');
    if v_mat is null or (x ->> 'horas') is null then continue; end if;
    v_nome := nullif(trim(x ->> 'nome'), ''); v_funcao := nullif(trim(x ->> 'funcao'), '');
    v_vh := nullif(replace(x ->> 'valor_hora', ',', '.'), '')::numeric;
    v_esc := nullif(lower(regexp_replace(coalesce(x ->> 'escala', ''), '\s', '', 'g')), '');
    v_id := null; v_set_atual := null; v_uni_atual := null; v_set := null; v_uni := null; v_mudou := false;
    select c.id, c.setor_id, s.unidade_id, s.nome into v_id, v_set_atual, v_uni_atual, v_nome_set
      from public.colaboradores c join public.setores s on s.id = c.setor_id where c.matricula = v_mat;

    -- Filial e setor
    if coalesce(trim(x ->> 'filial'), '') <> '' then
      select id into v_uni from public.unidades where lower(trim(nome)) = lower(trim(x ->> 'filial'));
      if v_uni is null then avisos := avisos || jsonb_build_object('matricula', v_mat, 'texto', 'filial "' || (x ->> 'filial') || '" não cadastrada no sistema: mantida a atual'); end if;
    end if;
    if coalesce(trim(x ->> 'setor'), '') <> '' then
      select id into v_set from public.setores where lower(trim(nome)) = lower(trim(x ->> 'setor')) and unidade_id = coalesce(v_uni, v_uni_atual);
      if v_set is null and v_uni is null and v_uni_atual is null then
        select min(id) into v_set from public.setores where lower(trim(nome)) = lower(trim(x ->> 'setor')) having count(*) = 1;
      end if;
      if v_set is null then avisos := avisos || jsonb_build_object('matricula', v_mat, 'texto', 'setor "' || (x ->> 'setor') || '" não encontrado na filial: mantido o atual'); end if;
    elsif v_uni is not null and v_id is not null and v_uni <> v_uni_atual then
      select id into v_set from public.setores where unidade_id = v_uni and lower(trim(nome)) = lower(trim(v_nome_set));
      if v_set is null then avisos := avisos || jsonb_build_object('matricula', v_mat, 'texto', 'mudou de filial, mas o setor "' || v_nome_set || '" não existe lá: informe o setor'); end if;
    end if;

    if v_id is null then
      if v_nome is null or v_funcao is null or v_set is null then
        v_sem_cad := v_sem_cad || v_mat;
        continue;
      end if;
      v_id := coalesce((select max(id) from public.colaboradores), 0) + 1;
      insert into public.colaboradores (id, matricula, nome, funcao, setor_id, valor_hora, admissao, situacao)
      values (v_id, v_mat, v_nome, v_funcao, v_set, coalesce(v_vh, 1), p_inicio, 'Ativo');
      v_set_atual := v_set; n_novos := n_novos + 1;
      avisos := avisos || jsonb_build_object('matricula', v_mat, 'texto', 'colaborador novo criado (' || v_nome || '): confira a data de admissão no cadastro');
    else
      update public.colaboradores c set nome = coalesce(v_nome, c.nome), funcao = coalesce(v_funcao, c.funcao), setor_id = coalesce(v_set, c.setor_id)
      where c.id = v_id and (c.nome is distinct from coalesce(v_nome, c.nome) or c.funcao is distinct from coalesce(v_funcao, c.funcao) or c.setor_id is distinct from coalesce(v_set, c.setor_id));
      if found then n_cad := n_cad + 1; end if;
      v_set_atual := coalesce(v_set, v_set_atual);
    end if;

    -- Salário-hora: mantém adicionais e divisor; o salário-base é ajustado para chegar ao valor-hora do arquivo
    if v_vh is not null then
      if v_vh <= 0 or v_vh > 1000 then
        avisos := avisos || jsonb_build_object('matricula', v_mat, 'texto', 'salário-hora ' || v_vh || ' fora do padrão: ignorado');
      else
        insert into public.remuneracoes as r (colaborador_id, salario_base, adicionais, divisor, atualizado_por)
        values (v_id, round(v_vh * 220, 2), 0, 220, auth.uid())
        on conflict (colaborador_id) do update
          set salario_base = greatest(round(v_vh * r.divisor - r.adicionais, 2), 0.01),
              adicionais = case when round(v_vh * r.divisor - r.adicionais, 2) > 0 then r.adicionais else 0 end,
              atualizado_por = auth.uid(), atualizado_em = now()
          where abs((r.salario_base + r.adicionais) / r.divisor - v_vh) >= 0.005;
        if found then n_sal := n_sal + 1; end if;
      end if;
    end if;

    -- Escala
    if v_esc is not null then
      if v_esc not in ('5x2', '6x1', '12x36', '12x72', '24x48') then
        avisos := avisos || jsonb_build_object('matricula', v_mat, 'texto', 'escala "' || (x ->> 'escala') || '" não reconhecida: mantida a atual');
      else
        insert into public.escalas as e (colaborador_id, setor_id, escala, inicio_ciclo, origem, alterado_por)
        values (v_id, v_set_atual, v_esc, p_inicio, 'rh', auth.uid())
        on conflict (colaborador_id) do update set escala = excluded.escala, setor_id = excluded.setor_id, origem = 'rh', alterado_por = auth.uid(), alterado_em = now()
          where e.escala is distinct from excluded.escala or e.setor_id is distinct from excluded.setor_id;
        if found then n_esc := n_esc + 1; end if;
      end if;
    end if;
    v_linhas := v_linhas || jsonb_build_object('colaborador_id', v_id, 'horas', (x ->> 'horas')::numeric);
  end loop;

  -- 2. Saldo do período (reimportação do mesmo período substitui tudo)
  if not v_novo then delete from public.banco_horas where semana_id = v_sem; end if;
  insert into public.banco_horas (semana_id, colaborador_id, setor_id, horas, valor)
  select v_sem, c.id, c.setor_id, round((l ->> 'horas')::numeric, 2), round((l ->> 'horas')::numeric * c.valor_hora * 1.5, 2)
  from jsonb_array_elements(v_linhas) l join public.colaboradores c on c.id = (l ->> 'colaborador_id')::int
  on conflict (semana_id, colaborador_id) do update set horas = excluded.horas, valor = excluded.valor, setor_id = excluded.setor_id;
  get diagnostics n_ok = row_count;

  if n_esc > 0 then perform public.f_recalcular_horas_possiveis(date_trunc('month', p_fim)::date); end if;
  -- O gatilho da importação recalcula o passivo com o valor-hora e a convenção de cada pessoa
  insert into public.importacoes (base, arquivo, semana_id, linhas, importadas, ignoradas, usuario_id, detalhe)
  values ('Banco de horas', p_arquivo, v_sem, n_tot, n_ok, n_tot - n_ok, auth.uid(),
          jsonb_build_object('inicio', p_inicio, 'fim', p_fim, 'substituiu', not v_novo, 'novos', n_novos, 'cadastro_alterado', n_cad,
                             'salarios', n_sal, 'escalas', n_esc, 'sem_cadastro', coalesce(array_length(v_sem_cad, 1), 0)));
  perform public.f_auditar('Importação publicada', 'Banco de horas · ' || p_arquivo || ' · ' || n_ok || ' linhas · período ' || to_char(p_inicio, 'DD/MM/YYYY') || ' a ' || to_char(p_fim, 'DD/MM/YYYY')
    || ' · cadastro: ' || n_novos || ' novos, ' || n_cad || ' alterados, ' || n_sal || ' salários-hora, ' || n_esc || ' escalas', true);
  return jsonb_build_object('semana', v_sem, 'nova', v_novo, 'importadas', n_ok, 'ignoradas', n_tot - n_ok,
    'sem_cadastro', coalesce(to_jsonb(v_sem_cad[1:10]), '[]'::jsonb), 'n_sem_cadastro', coalesce(array_length(v_sem_cad, 1), 0),
    'novos', n_novos, 'cadastro_alterado', n_cad, 'salarios', n_sal, 'escalas', n_esc,
    'avisos', (select coalesce(jsonb_agg(a), '[]') from (select a from jsonb_array_elements(avisos) a limit 100) q), 'n_avisos', jsonb_array_length(avisos));
end;
$$;

grant execute on function public.f_importar_banco(date, date, text, jsonb) to authenticated;
grant execute on all functions in schema public to service_role;

do $$ begin perform public.f_recalcular_passivo(s.id) from (select id from public.semanas order by id desc limit 2) s; end $$;
