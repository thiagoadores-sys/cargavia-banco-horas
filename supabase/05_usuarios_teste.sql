-- =====================================================================
-- 05_usuarios_teste.sql — Usuários FICTÍCIOS para testar cada perfil.
-- Rode depois do 04_fluxo.sql. Pode rodar de novo: quem já existe é mantido.
-- Domínio @cargavia.example não recebe e-mail (é reservado para exemplos).
--
--   Senha de todos: Cargavia@2026   ·   novo@: Provisoria@2026 (troca obrigatória)
-- =====================================================================

create or replace function pg_temp.usuario(p_email text, p_nome text, p_senha text)
returns uuid language plpgsql as $$
declare v_id uuid;
begin
  select id into v_id from auth.users where email = p_email;
  if v_id is not null then return v_id; end if;
  v_id := gen_random_uuid();
  insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
    confirmation_token, email_change, email_change_token_new, recovery_token)
  values ('00000000-0000-0000-0000-000000000000', v_id, 'authenticated', 'authenticated', p_email,
    extensions.crypt(p_senha, extensions.gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', jsonb_build_object('nome', p_nome), now(), now(), '', '', '', '');
  insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
  values (gen_random_uuid(), v_id, v_id::text, jsonb_build_object('sub', v_id::text, 'email', p_email, 'email_verified', true),
    'email', now(), now(), now());
  return v_id;
end;
$$;

-- Setor pelo nome + unidade
create or replace function pg_temp.setor(p_nome text, p_unidade text) returns int language sql as $$
  select s.id from public.setores s join public.unidades u on u.id = s.unidade_id where s.nome = p_nome and u.nome = p_unidade;
$$;

do $$
declare s text := 'Cargavia@2026';
begin
  perform pg_temp.usuario('diretoria@cargavia.example', 'Diretoria Cargavia', s);
  perform pg_temp.usuario('demo@cargavia.example', 'Conta Demo (portfólio)', s);
  perform pg_temp.usuario('diretor.operacoes@cargavia.example', 'Paulo Andrade', s);
  perform pg_temp.usuario('gestora.expedicao@cargavia.example', 'Marina Costa', s);
  perform pg_temp.usuario('gestora.picking@cargavia.example', 'Renata Quintela', s);
  perform pg_temp.usuario('gestor.frota@cargavia.example', 'Rogério Pires', s);
  perform pg_temp.usuario('gestor.manutencao@cargavia.example', 'Otávio Brum', s);
  perform pg_temp.usuario('gestor.recebimento@cargavia.example', 'Hugo Arantes', s);
  perform pg_temp.usuario('gestora.recife@cargavia.example', 'Joana Vilela', s);
  perform pg_temp.usuario('rh@cargavia.example', 'Ana Ribeiro', s);
  perform pg_temp.usuario('novo@cargavia.example', 'Novo Usuário', 'Provisoria@2026');
end $$;

-- Perfis (o gatilho criar_perfil já criou a linha; aqui definimos papel e escopo)
update public.perfis set papel = 'mestre', is_admin = true,  deve_trocar_senha = false where email = 'diretoria@cargavia.example';
update public.perfis set papel = 'mestre', is_admin = false, deve_trocar_senha = false where email = 'demo@cargavia.example';
update public.perfis set papel = 'diretor', diretoria_ids = '{1}', deve_trocar_senha = false where email = 'diretor.operacoes@cargavia.example';
update public.perfis set papel = 'rh', deve_trocar_senha = false where email = 'rh@cargavia.example';
update public.perfis set papel = 'gestor', deve_trocar_senha = false, setor_ids = array[pg_temp.setor('Expedição', 'CD Guarulhos')] where email = 'gestora.expedicao@cargavia.example';
update public.perfis set papel = 'gestor', deve_trocar_senha = false, setor_ids = array[pg_temp.setor('Separação (Picking)', 'CD Guarulhos')] where email = 'gestora.picking@cargavia.example';
update public.perfis set papel = 'gestor', deve_trocar_senha = false, setor_ids = array[pg_temp.setor('Frota Própria', 'CD Guarulhos')] where email = 'gestor.frota@cargavia.example';
update public.perfis set papel = 'gestor', deve_trocar_senha = false, setor_ids = array[pg_temp.setor('Manutenção', 'CD Contagem')] where email = 'gestor.manutencao@cargavia.example';
update public.perfis set papel = 'gestor', deve_trocar_senha = false, setor_ids = array[pg_temp.setor('Recebimento', 'CD Contagem')] where email = 'gestor.recebimento@cargavia.example';
update public.perfis set papel = 'gestor', deve_trocar_senha = false, setor_ids = array[pg_temp.setor('Separação (Picking)', 'CD Recife')] where email = 'gestora.recife@cargavia.example';
update public.perfis set papel = 'gestor', deve_trocar_senha = true,  setor_ids = array[pg_temp.setor('Expedição', 'CD Guarulhos')] where email = 'novo@cargavia.example';

select email, nome, papel, is_admin, deve_trocar_senha, setor_ids from public.perfis where email like '%@cargavia.example' order by papel, email;
