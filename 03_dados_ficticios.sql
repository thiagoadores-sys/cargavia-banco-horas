-- =====================================================================
-- 03_dados_ficticios.sql — DADOS 100% FICTÍCIOS (portfólio)
-- Cargavia Logística: 8 unidades, 97 setores, ~2.000 colaboradores,
-- 26 semanas (01/06/2026 a 29/11/2026). Nomes gerados por combinação.
-- Determinístico: rodar de novo gera exatamente os mesmos números.
-- Rode UMA vez, depois do 01_schema.sql e do 02_funcoes.sql.
-- =====================================================================

-- Objetos de apoio ficam no esquema "seed" (o SQL Editor pode rodar cada
-- comando numa sessão diferente, então não usamos tabelas temporárias).
create schema if not exists seed;

-- Número pseudoaleatório estável entre 0 e 1 a partir de um texto
create or replace function seed.rnd(k text) returns double precision
language sql immutable as $$
  select ('x' || substr(md5(k), 1, 12))::bit(48)::bigint / 281474976710656.0
$$;

-- ---------------------------------------------------------------------
-- Cadastros
-- ---------------------------------------------------------------------
insert into public.unidades (id, nome, cidade, uf, corporativo) values
  (1, 'Matriz', 'São Paulo', 'SP', true),
  (2, 'CD Guarulhos', 'Guarulhos', 'SP', false),
  (3, 'CD Cajamar', 'Cajamar', 'SP', false),
  (4, 'CD Campinas', 'Campinas', 'SP', false),
  (5, 'CD Contagem', 'Contagem', 'MG', false),
  (6, 'CD Curitiba', 'Curitiba', 'PR', false),
  (7, 'CD Joinville', 'Joinville', 'SC', false),
  (8, 'CD Recife', 'Recife', 'PE', false);

insert into public.diretorias (id, nome) values
  (1, 'Operações'), (2, 'Armazenagem'), (3, 'Transportes'),
  (4, 'Pessoas e Cultura'), (5, 'Financeira'), (6, 'Comercial e Clientes');

-- Fatores por unidade: tamanho, propensão a banco e tendência no semestre
create table seed.t_unid (unidade_id smallint, tam numeric, prop numeric, tend numeric);
insert into seed.t_unid values
  (1, 1.00, 0.70,  0.00), (2, 1.30, 1.25,  0.06), (3, 1.25, 1.10, -0.04),
  (4, 1.00, 0.90, -0.06), (5, 0.90, 1.00,  0.02), (6, 0.85, 0.80, -0.08),
  (7, 0.70, 0.75, -0.05), (8, 0.80, 1.15,  0.08);

-- Modelos de setor: diretoria, headcount base, propensão, funções, R$/hora base
create table seed.t_setor (ordem int, nome text, diretoria_id smallint, hc int, prop numeric, funcoes text[], vh numeric, matriz boolean);
insert into seed.t_setor values
  (1, 'Recebimento', 2, 34, 1.00, array['Conferente','Auxiliar de Logística','Operador de Empilhadeira'], 16, false),
  (2, 'Separação (Picking)', 2, 64, 1.35, array['Separador','Separador','Auxiliar de Logística','Líder de Turno'], 14, false),
  (3, 'Expedição', 1, 46, 1.25, array['Conferente','Auxiliar de Expedição','Operador de Empilhadeira'], 15, false),
  (4, 'Armazenagem e Endereçamento', 2, 28, 0.90, array['Operador de Empilhadeira','Auxiliar de Logística'], 15, false),
  (5, 'Inventário', 2, 12, 0.70, array['Inventariante','Analista de Inventário'], 17, false),
  (6, 'Logística Reversa', 1, 14, 1.10, array['Auxiliar de Logística','Conferente'], 14, false),
  (7, 'Frota Própria', 3, 30, 1.50, array['Motorista de Entrega','Motorista Carreteiro','Ajudante de Entrega'], 22, false),
  (8, 'Roteirização', 3, 8, 0.80, array['Analista de Roteirização','Assistente de Tráfego'], 24, false),
  (9, 'Manutenção', 1, 10, 1.20, array['Mecânico','Eletricista de Manutenção'], 26, false),
  (10, 'Segurança Patrimonial', 1, 12, 0.60, array['Vigilante','Porteiro'], 15, false),
  (11, 'Qualidade', 1, 6, 0.50, array['Analista de Qualidade','Inspetor de Qualidade'], 21, false),
  (12, 'Administrativo do CD', 5, 7, 0.40, array['Assistente Administrativo','Analista Administrativo'], 20, false),
  (13, 'Atendimento ao Cliente', 6, 9, 0.60, array['Analista de Atendimento','Assistente de Atendimento'], 19, false),
  (14, 'Controladoria', 5, 10, 0.50, array['Analista Financeiro','Analista Contábil'], 32, true),
  (15, 'Folha e Benefícios', 4, 8, 0.60, array['Analista de Departamento Pessoal','Assistente de DP'], 28, true),
  (16, 'Atração e Seleção', 4, 7, 0.40, array['Analista de Recrutamento','Assistente de RH'], 27, true),
  (17, 'Comercial', 6, 12, 0.50, array['Executivo de Contas','Analista Comercial'], 34, true),
  (18, 'Tecnologia', 1, 14, 0.70, array['Analista de Sistemas','Suporte Técnico'], 38, true),
  (19, 'Planejamento de Transportes', 3, 9, 0.80, array['Analista de Planejamento','Coordenador de Transportes'], 33, true);

insert into public.setores (id, nome, unidade_id, diretoria_id)
select row_number() over (order by u.unidade_id, t.ordem), t.nome, u.unidade_id, t.diretoria_id
from seed.t_unid u join seed.t_setor t on t.matriz = (u.unidade_id = 1);

-- Semanas: segunda a domingo; competência = mês do domingo
insert into public.semanas (id, inicio, fim, competencia, rotulo)
select n, d::date, (d + interval '6 days')::date,
       date_trunc('month', d + interval '6 days')::date,
       to_char(d, 'DD/MM') || ' a ' || to_char(d + interval '6 days', 'DD/MM')
from generate_series(1, 26) n
cross join lateral (select date '2026-06-01' + (n - 1) * 7 as d) x;

-- Curva do semestre (pico de agosto, programa de redução em set/out, Black Friday no fim de novembro)
create table seed.t_curva (semana_id smallint, fator numeric);
insert into seed.t_curva
select i, v from unnest(array[
  0.92, 0.96, 1.00, 1.03,
  1.07, 1.10, 1.14, 1.17,
  1.21, 1.25, 1.28, 1.30, 1.31,
  1.27, 1.21, 1.16, 1.12,
  1.10, 1.07, 1.05, 1.03,
  1.00, 0.97, 0.95, 0.97, 1.05
]::numeric[]) with ordinality as a(v, i);

-- ---------------------------------------------------------------------
-- Colaboradores (nomes fictícios por combinação)
-- ---------------------------------------------------------------------
create table seed.t_nomes (lista text, pos int, nome text);
insert into seed.t_nomes select 'p', i, n from unnest(array[
  'Ana','Bruno','Carla','Diego','Eduarda','Felipe','Gabriela','Henrique','Isabela','João',
  'Karina','Lucas','Mariana','Nicolas','Olívia','Pedro','Queila','Rafael','Sabrina','Talita',
  'Ursula','Vinícius','Wesley','Yasmin','Alan','Beatriz','Caio','Daniela','Elias','Fernanda',
  'Gustavo','Helena','Igor','Juliana','Kevin','Larissa','Matheus','Natália','Otávio','Paula',
  'Renan','Simone','Tatiane','Vanessa','William','Aline','Bianca','Cristiano','Davi','Érica'
]) with ordinality as a(n, i);
insert into seed.t_nomes select 's', i, n from unnest(array[
  'Almeida','Barbosa','Cardoso','Dantas','Esteves','Ferraz','Gomes','Holanda','Ibrahim','Jardim',
  'Klein','Lacerda','Moreira','Nogueira','Oliveira','Prado','Queiroz','Rezende','Siqueira','Teixeira',
  'Uchoa','Vasconcelos','Werneck','Xavier','Yamada','Zanetti','Assis','Brandão','Couto','Duarte',
  'Freitas','Garcia','Hoffmann','Lopes','Macedo','Neves','Pacheco','Ramos','Sampaio','Toledo'
]) with ordinality as a(n, i);

create table seed.t_colab as
with base as (
  select s.id as setor_id, s.unidade_id, ts.funcoes, ts.vh, ts.prop as prop_setor, u.prop as prop_unid, u.tend,
         generate_series(1, greatest(3, round(ts.hc * u.tam)::int)) as k
  from public.setores s
  join seed.t_setor ts on ts.nome = s.nome
  join seed.t_unid u on u.unidade_id = s.unidade_id
)
select row_number() over (order by setor_id, k)::int as id, b.*
from base b;

insert into public.colaboradores (id, matricula, nome, funcao, setor_id, valor_hora, admissao)
select c.id,
  'CV' || lpad((10000 + c.id * 7)::text, 5, '0'),
  (select nome from seed.t_nomes where lista = 'p' and pos = 1 + floor(seed.rnd('p' || c.id) * 50)::int) || ' ' ||
  (select nome from seed.t_nomes where lista = 's' and pos = 1 + floor(seed.rnd('s' || c.id) * 40)::int) || ' ' ||
  (select nome from seed.t_nomes where lista = 's' and pos = 1 + floor(seed.rnd('s2' || c.id) * 40)::int),
  c.funcoes[1 + floor(seed.rnd('f' || c.id) * array_length(c.funcoes, 1))::int],
  c.setor_id,
  round((c.vh * (0.85 + 0.4 * seed.rnd('vh' || c.id)))::numeric, 2),
  date '2015-01-01' + floor(seed.rnd('adm' || c.id) * 3950)::int
from seed.t_colab c;

-- ---------------------------------------------------------------------
-- Banco de horas semanal (saldo acumulado por pessoa)
-- ---------------------------------------------------------------------
insert into public.banco_horas (semana_id, colaborador_id, setor_id, horas, valor)
select w.semana_id, c.id, c.setor_id, h.horas, round(h.horas * col.valor_hora * 1.5, 2)
from seed.t_colab c
join public.colaboradores col on col.id = c.id
cross join seed.t_curva w
cross join lateral (
  select round((
    18
    * (-ln(1 - seed.rnd('prop' || c.id) * 0.999))                     -- propensão individual
    * case when seed.rnd('cauda' || c.id) < 0.04 then 3 else 1 end   -- poucos casos extremos
    * c.prop_setor * c.prop_unid
    * w.fator * (1 + c.tend * (w.semana_id - 13) / 13.0)                -- curva do semestre por unidade
    * (0.85 + 0.30 * seed.rnd('n' || c.id || '-' || w.semana_id))    -- variação semanal
  )::numeric, 2) as horas
) h;

-- Férias: ~55% tiram um bloco de 4 semanas no período
insert into public.ferias (semana_id, colaborador_id, setor_id)
select w, c.id, c.setor_id
from seed.t_colab c
cross join lateral (select 1 + floor(seed.rnd('fi' || c.id) * 23)::int as ini) f
cross join lateral generate_series(f.ini, f.ini + 3) w
where seed.rnd('fe' || c.id) < 0.55;

-- Quadro (limite × ocupado): setores com mais banco tendem a ter mais vagas abertas
insert into public.quadro (semana_id, setor_id, limite, ocupado)
select w.semana_id, s.id, q.limite, q.limite - q.vagas
from public.setores s
join seed.t_setor ts on ts.nome = s.nome
join (select setor_id, count(*) n from seed.t_colab group by setor_id) n on n.setor_id = s.id
cross join seed.t_curva w
cross join lateral (select ceil(n.n * 1.06)::int as limite) l
cross join lateral (
  select l.limite,
    least(l.limite, round(l.limite * (0.01 + 0.09 * seed.rnd('vg' || s.id) * ts.prop)
          * (0.8 + 0.4 * seed.rnd('vgw' || s.id || '-' || w.semana_id)))::int) as vagas
) q;

-- Horas possíveis no mês: pessoas × 176 h × 93% (descontando férias e ausências)
insert into public.horas_possiveis (competencia, setor_id, horas)
select m.competencia, c.setor_id, round(count(*) * 176 * 0.93, 2)
from seed.t_colab c cross join (select distinct competencia from public.semanas) m
group by m.competencia, c.setor_id;

-- Metas por unidade e mês
insert into public.metas (competencia, unidade_id, meta_reducao, meta_ibh)
select m.competencia, u.unidade_id,
  case extract(month from m.competencia)::int when 6 then 0.05 when 7 then 0.05 when 8 then 0.06
       when 9 then 0.10 when 10 then 0.08 else 0.10 end,
  case when u.unidade_id = 1 then 0.08
       else 0.14 - 0.005 * (extract(month from m.competencia)::int - 6) end
from (select distinct competencia from public.semanas) m cross join seed.t_unid u;

-- Horas extras pagas em folha e em rescisão (por setor e mês)
insert into public.horas_extras (competencia, setor_id, tipo, horas, valor)
select m.competencia, c.setor_id, 'folha',
  round(sum(4 * c.prop_setor * c.prop_unid * m.fator * (0.6 + 0.8 * seed.rnd('he' || c.id || m.competencia)))::numeric, 2),
  round(sum(4 * c.prop_setor * c.prop_unid * m.fator * (0.6 + 0.8 * seed.rnd('he' || c.id || m.competencia)) * col.valor_hora * 1.5)::numeric, 2)
from seed.t_colab c
join public.colaboradores col on col.id = c.id
join (select s.competencia, avg(w.fator) as fator from public.semanas s join seed.t_curva w on w.semana_id = s.id group by 1) m on true
group by m.competencia, c.setor_id;

insert into public.turnover (competencia, setor_id, hc, admissoes, desligamentos, aumento_quadro, reducao_quadro)
select m.competencia, n.setor_id, n.n,
  t.desl + round(n.n * 0.012 * seed.rnd('ad' || n.setor_id || m.competencia))::int,
  t.desl,
  round(t.desl * 0.3 * seed.rnd('au' || n.setor_id || m.competencia))::int,
  round(t.desl * 0.15 * seed.rnd('rd' || n.setor_id || m.competencia))::int
from (select setor_id, count(*) n from seed.t_colab group by setor_id) n
cross join (select distinct competencia from public.semanas) m
cross join lateral (select round(n.n * (0.012 + 0.03 * seed.rnd('dl' || n.setor_id || m.competencia)))::int as desl) t;

insert into public.horas_extras (competencia, setor_id, tipo, horas, valor)
select t.competencia, t.setor_id, 'rescisao',
  round((t.desligamentos * 22 * (0.5 + seed.rnd('rh' || t.setor_id || t.competencia)))::numeric, 2),
  round((t.desligamentos * 22 * (0.5 + seed.rnd('rh' || t.setor_id || t.competencia)) * v.vh * 1.5)::numeric, 2)
from public.turnover t
join (select setor_id, avg(valor_hora) vh from public.colaboradores group by setor_id) v on v.setor_id = t.setor_id
where t.desligamentos > 0;

-- Conferência rápida
select
  (select count(*) from public.setores) as setores,
  (select count(*) from public.colaboradores) as colaboradores,
  (select count(*) from public.banco_horas) as linhas_banco,
  (select round(sum(horas)) from public.banco_horas where semana_id = 26) as saldo_ultima_semana;

drop schema if exists seed cascade;
