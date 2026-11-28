# Cargavia · Banco de Horas — Passo a passo para publicar

Tempo estimado: **30 a 40 minutos**. Não precisa instalar nada no computador: tudo é feito pelo navegador.

Ordem: **1. Supabase → 2. GitHub → 3. Vercel → 4. Ajustes finais → 5. Testar**

> Empresa, pessoas e números são **fictícios** (projeto de portfólio). As senhas abaixo são públicas de propósito: não use dados reais neste projeto.

---

## 1. Supabase (banco de dados e login)

### 1.1 Criar o projeto
1. Entre em **supabase.com** → **New project**.
2. Nome: `cargavia` · Região: **South America (São Paulo)** · crie uma senha forte para o banco e guarde-a.
3. Espere o projeto ficar pronto (1 a 2 minutos).

### 1.2 Criar as tabelas, as funções, os dados e os usuários
1. No menu da esquerda: **SQL Editor** → **New query**.
2. Abra o arquivo **`supabase/TUDO_EM_UM.sql`** no seu computador (Bloco de Notas serve), copie **tudo** e cole no editor.
3. Clique em **Run**. Leva uns 20 segundos. No fim aparece uma tabelinha com a contagem de decisões por status.

> **Desligue o tradutor do navegador** nesta página (ícone de tradução na barra de endereço → "Nunca traduzir este site"). Ele troca palavras do SQL na tela, como `select` por "selecione".
> Pode rodar o `TUDO_EM_UM.sql` de novo quantas vezes precisar: ele começa pelo `00_limpar.sql`, que apaga o que existir e recria tudo.
> Se preferir rodar em partes: `00` → `01` → `02` → `03` → `04` → `05` → `06`, um de cada vez, nessa ordem.

### 1.3 Pegar as chaves
**Project Settings → API Keys** (ou **API**):
- **Project URL** → vai em `NEXT_PUBLIC_SUPABASE_URL`
- **Publishable key** (ou *anon public*) → vai em `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`
- **Secret key** (ou *service_role*) → vai em `SUPABASE_SECRET_KEY` ⚠ **nunca** compartilhe nem coloque no código

Deixe essa aba aberta; você vai usar as chaves no passo 3.

---

## 2. GitHub (guardar o código)

1. Entre em **github.com** → botão **+** (canto superior direito) → **New repository**.
2. Nome: `cargavia-banco-horas` · **Public** (para o portfólio) · **não** marque "Add a README" → **Create repository**.
3. Na página do repositório vazio, clique em **uploading an existing file**.
4. Descompacte o `cargavia-banco-horas.zip` no computador. Abra a pasta e **arraste todo o conteúdo de dentro dela** (as pastas `app`, `components`, `lib`, `supabase`, `docs`, `.github` e os arquivos soltos) para a área de upload.
   - A pasta **`.github`** começa com ponto e pode estar oculta. No Windows: Explorador → **Exibir → Itens ocultos**. No Mac: **Cmd + Shift + .** na pasta.
   - **Não** envie `node_modules` nem `.env.local` (eles não vêm no zip).
5. Em "Commit changes", escreva `Primeira versão` → **Commit changes**.
6. Confira se aparecem as pastas `app`, `components`, `lib`, `supabase` e o arquivo `package.json` na raiz do repositório (e **não** uma pasta `cargavia-banco-horas` dentro dele). Se apareceu a pasta, você arrastou a pasta e não o conteúdo: apague e envie de novo.

---

## 3. Vercel (colocar no ar)

1. Entre em **vercel.com** com a conta do GitHub → **Add New… → Project**.
2. Ache `cargavia-banco-horas` → **Import**.
3. **Project Name:** `cargavia` (é ele que define o link: `cargavia.vercel.app`; se estiver ocupado, use `cargavia-portfolio`).
4. Framework: **Next.js** (vem automático). Root Directory: deixe como está.
5. Abra **Environment Variables** e cadastre as 4:

| Nome | Valor |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Project URL do Supabase |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Publishable / anon key |
| `SUPABASE_SECRET_KEY` | Secret / service_role key |
| `NEXT_PUBLIC_SITE_URL` | `https://cargavia.vercel.app` (o link do seu projeto) |

6. **Deploy**. Leva 1 a 2 minutos. No fim, clique em **Continue to Dashboard** e copie o domínio que aparece em **Domains**.
7. Se o domínio for diferente do que você colocou em `NEXT_PUBLIC_SITE_URL`: **Settings → Environment Variables**, corrija, e depois **Deployments → ⋯ → Redeploy**.

---

## 4. Ajustes finais no Supabase (para o "esqueci minha senha")

**Authentication → URL Configuration**:
- **Site URL:** `https://cargavia.vercel.app` (o seu link)
- **Redirect URLs** → **Add URL:** `https://cargavia.vercel.app/auth/callback`

> Os usuários de teste usam o domínio `@cargavia.example`, que **não recebe e-mail**. Para testar a recuperação de senha de verdade, crie um usuário com o seu e-mail pela tela **Usuários** (logado como `diretoria@`). O Supabase gratuito envia poucos e-mails por hora; para produção, configure um provedor (ex.: Resend) em **Authentication → SMTP Settings**.

---

## 5. Testar

### Usuários de teste (todos fictícios)

| Perfil | E-mail | Senha | O que testar |
|---|---|---|---|
| Diretoria (admin) | `diretoria@cargavia.example` | `Cargavia@2026` | Plano de ação, criar decisão, avaliar recusa/justificativa, eficácia, usuários |
| Conta demo (portfólio) | `demo@cargavia.example` | `Cargavia@2026` | Mesmo que a diretoria, sem a tela de usuários |
| Diretor de Operações | `diretor.operacoes@cargavia.example` | `Cargavia@2026` | Vê só a diretoria de Operações |
| Gestora · Expedição GRU | `gestora.expedicao@cargavia.example` | `Cargavia@2026` | **O fluxo completo do gestor** |
| Gestora · Picking GRU | `gestora.picking@cargavia.example` | `Cargavia@2026` | Propôs outra data |
| Gestora · Picking Recife | `gestora.recife@cargavia.example` | `Cargavia@2026` | Recusou (Black Friday) |
| Gestor · Frota GRU | `gestor.frota@cargavia.example` | `Cargavia@2026` | Escalas 12x36 (motoristas) |
| Gestor · Manutenção Contagem | `gestor.manutencao@cargavia.example` | `Cargavia@2026` | Escalas 12x72, decisão escalada |
| Gestor · Recebimento Contagem | `gestor.recebimento@cargavia.example` | `Cargavia@2026` | Gestor referência |
| RH | `rh@cargavia.example` | `Cargavia@2026` | Aprovar folgas, corrigir escalas |
| Primeiro acesso | `novo@cargavia.example` | `Provisoria@2026` | Troca de senha obrigatória |

### Roteiro de teste do fluxo (15 minutos)
1. **Gestora** (`gestora.expedicao@`): veja os avisos no topo de **Minha equipe**.
2. **Decisões** → na 1ª decisão, clique **Recusar** → escolha "Pico de demanda" → explique → envie.
3. Na 2ª, clique **Aceitar**.
4. **Minha equipe** → marque 2 pessoas → **Agendar folga** → escolha 3 dias, mude um para "Sair mais cedo" com 3 h → **Enviar ao RH**. Repare que os dias fora da escala ficam bloqueados.
5. **Folgas** → em "A folga aconteceu?", responda Sim, Não e Remarcar.
6. Na faixa vermelha "1 decisão não reduziu o banco" → **Justificar** → motivo, plano e prazo → envie.
7. Saia e entre como **RH** → **Folgas para aprovar** → aprove e recuse uma.
8. Saia e entre como **Diretoria** → sino de notificações → **Plano de ação**:
   - abra a decisão recusada → **Aceitar a recusa** ou **Manter**;
   - abra a justificada → **Aceitar e abrir novo prazo**;
   - abra uma "Em execução" → **Medir agora (teste)**: como a base é fictícia e parada, ela sai "Não eficaz" e volta para o gestor justificar.
   - **+ Nova decisão** → escolha o setor "Expedição · CD Guarulhos" → envie. A gestora recebe a notificação.
9. **Eficácia dos gestores**: ranking com eficácia ajustada.

### Outras telas para testar (diretoria)
- **Relógio da meta** (tela inicial): clique num quadrado do mapa de calor; abra o **Simular “e se…?”**.
- **Top 100**: marque pessoas de setores diferentes → **Enviar aos gestores** (uma decisão por setor).
- **Contratar × compensar**: troque o quadrante, abra um setor, use **E se contratarmos?** e **Comunicar gestor**.
- **Previsão e vencimentos**, **Alertas** e **Relatórios** (Baixar PowerPoint / Baixar PDF).
- **Metas** (dezembro editável, meses fechados travados), **Regras de custo** (conta passo a passo e versões).
- **Importar dados** (RH ou diretoria): clique em **Baixar arquivo de teste**, depois envie esse mesmo arquivo → confira a prévia → **Publicar**. Isso cria a semana seguinte com o banco 2 h menor por pessoa. Para desfazer, rode o `TUDO_EM_UM.sql` de novo.
- **Auditoria e LGPD** (só admin): veja o registro das exportações, importações e decisões.

### Voltar os dados ao início (reset da demonstração)
SQL Editor → cole o arquivo **`supabase/06_dados_fluxo.sql`** → **Run**. Ele apaga decisões, folgas e notificações e recria o cenário. Os usuários continuam.

---

## Atualizar um projeto que já está no ar

1. **Banco:** no SQL Editor, rode só o **`supabase/07_complementos.sql`** (metas editáveis, regras de custo, vencimentos, importação e auditoria). Pode rodar de novo sem problema.
2. **Código:** no GitHub, **Add file → Upload files** e arraste pelo Explorador do Windows as pastas **`app`, `components`, `lib`, `supabase`** e os arquivos **`package.json`, `next.config.ts`, `README.md`, `PASSO-A-PASSO.md`**. O GitHub substitui o que tem o mesmo nome. **Commit changes**.
3. O Vercel faz o deploy sozinho (1 a 3 minutos; desta vez ele instala o gerador de PowerPoint).

## Problemas comuns

| Sintoma | Causa provável | Como resolver |
|---|---|---|
| Build na Vercel: "Couldn't find any `pages` or `app` directory" | Os arquivos foram para dentro de uma subpasta no GitHub | Confira o passo 2.6 |
| Erro "relação t_unid não existe" | Versão antiga do script (usava tabelas temporárias) | Use o `TUDO_EM_UM.sql` deste pacote |
| "E-mail ou senha inválidos" com os usuários de teste | O `05_usuarios_teste.sql` não rodou | Rode o `05` e depois o `06` no SQL Editor |
| Tela sem dados / "Nenhum setor liberado" | Perfil sem escopo ou dados não carregados | Rode o `TUDO_EM_UM.sql` num projeto novo |
| "Não foi possível liberar o acesso" ao trocar a senha | Falta a `SUPABASE_SECRET_KEY` na Vercel | Cadastre e faça Redeploy |
| Link de "esqueci minha senha" volta para o login | Redirect URL não cadastrada | Passo 4 |

## Como funciona por dentro (resumo)
- **Gravações** passam por funções do banco (`f_decisao_*`, `f_folga*`, `f_escala_alterar`, `f_medir`) que checam o perfil. O navegador não grava direto nas tabelas.
- **RLS**: cada perfil só lê os setores do seu escopo; enquanto a senha provisória não é trocada, nada é liberado.
- **Medição**: `f_medir` compara o banco das pessoas no aceite com a semana mais recente importada. Eficaz = atingiu a meta; Parcial = caiu menos; Não eficaz = não caiu (vai para justificativa, e a 2ª falha seguida avisa a diretoria).
- **Folga sem ponto**: o gestor confirma (Sim/Não/Remarcar) e a função `f_conferencia` compara com a variação do banco na semana.
- **Escala**: define a jornada do "dia inteiro" (5x2 = 8:48 h, 6x1 = 7:20 h, 12x36/12x72 = 12 h, 24x48 = 24 h) e os dias em que a pessoa trabalha.
