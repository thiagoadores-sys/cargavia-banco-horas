Atualizado em 28/11
# Cargavia · Painel de Banco de Horas da Diretoria

> **Projeto de portfólio com empresa e dados 100% fictícios.** Nenhum nome, número ou estrutura pertence a uma organização real.

Painel em preto e laranja para controlar banco de horas de uma operação logística com 8 unidades: saldo e custo semana a semana, metas de redução com **ritmo necessário**, índice de banco (IBH), matriz **contratar × compensar**, movimentação do Top 100, horas extras, turnover, quadro e férias. Tem **login com senha**, **troca obrigatória no primeiro acesso** e **4 perfis de acesso** aplicados no próprio banco de dados.

**Stack:** Next.js (App Router) · TypeScript · Tailwind CSS · Supabase (Postgres, Auth, RLS) · Vercel · GitHub Actions

## O que tem

**Diretoria** (mestre, diretor, consultor)
| Rota | Conteúdo |
|---|---|
| `/painel` | **Relógio da meta**: semanas do mês, meta cumprida, banco no início × atual, simulador “e se…?”, capacidade da semana e mapa de calor clicável |
| `/previsao` | Previsão de 5 semanas com faixa de incerteza e **vencimento das horas** (0–30, 31–60, 61–90, 91–180 dias) |
| `/painel/colaboradores` | Top 100 com seleção de pessoas → **uma decisão por setor** ao gestor |
| `/painel/matriz` | **Contratar × compensar**: gráfico, quadrantes, card do setor com vagas, pessoas e “e se contratarmos?” |
| `/painel/indice` · `/painel/movimentacao` · `/painel/visao-geral` | IBH, movimentação semanal e indicadores gerais |
| `/alertas` · `/relatorios` | Alertas calculados na hora · resumo semanal em **PowerPoint e PDF** |
| `/importacao` · `/metas` · `/custos` · `/auditoria` | Importação do CSV do sistema com prévia · metas editáveis · regras de custo versionadas · auditoria LGPD |
| `/decisoes` | **Plano de ação**: decisões por etapa, selo de eficácia, botão "Medir decisões vencidas" |
| `/decisoes/nova` | Nova decisão: setor, pessoas, meta e prazo → o gestor recebe **notificação** |
| `/decisoes/[id]` | Linha do tempo, resposta/justificativa do gestor, aceitar recusa, manter, escalar, medir |
| `/eficacia` | Ranking dos gestores com **eficácia ajustada** (sem causas externas aceitas) |

**Gestor**
| Rota | Conteúdo |
|---|---|
| `/gestor` | Minha equipe: avisos, KPIs, tabela com **escala** (corrigível) e seleção para agendar folgas |
| `/gestor/decisoes` | **Aceitar · Propor outra data · Recusar com justificativa** |
| `/gestor/decisoes/[id]/justificar` | Decisão não eficaz: dados das folgas + motivo, plano e novo prazo |
| `/gestor/folgas` | Confirmar folgas (Sim/Não/Remarcar), programadas e conferência com o banco |
| `/gestor/folgas/nova` | **Calendário**: vários dias, dia inteiro ou parcial, respeitando a escala (5x2, 6x1, 12x36, 12x72, 24x48) |

**RH** — `/rh/folgas` (aprovar/recusar) e acesso às equipes para corrigir escalas.
**Todos** — `/notificacoes` (sino no topo), `/esqueci-senha`, troca de senha no 1º acesso.
**Público** — `/` página do case com logo, prévia ao compartilhar e conta demo.

## Como publicar
Siga o **[PASSO-A-PASSO.md](PASSO-A-PASSO.md)** (Supabase → GitHub → Vercel → testes). Resumo:
1. Supabase: rode `supabase/TUDO_EM_UM.sql` no SQL Editor de um projeto novo.
2. GitHub: suba o conteúdo desta pasta.
3. Vercel: importe o repositório e cadastre `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY` e `NEXT_PUBLIC_SITE_URL`.
4. Entre com `demo@cargavia.example` / `Cargavia@2026` (lista completa de usuários de teste no passo a passo).

### Arquivos do banco (`supabase/`)
| Arquivo | O que faz |
|---|---|
| `00_limpar.sql` | Apaga tabelas e funções da Cargavia para recomeçar (mantém os logins) |
| `01_schema.sql` | Tabelas, perfis, RLS e permissões |
| `02_funcoes.sql` | Cálculos dos KPIs |
| `03_dados_ficticios.sql` | 8 unidades, 97 setores, 1.968 pessoas, 26 semanas |
| `04_fluxo.sql` | Perfil RH, escalas, decisões, notificações, folgas, medição de eficácia |
| `05_usuarios_teste.sql` | 11 usuários fictícios com senha |
| `06_dados_fluxo.sql` | Cenário de demonstração do fluxo (também serve de **reset**) |
| `07_complementos.sql` | Metas editáveis, regras de custo, vencimentos, importação e auditoria |
| `TUDO_EM_UM.sql` | Todos acima, na ordem; pode rodar de novo |

## Rodar localmente
```bash
npm install
cp .env.example .env.local   # preencha as 4 variáveis
npm run dev
```

## Decisões técnicas
- **Segurança no banco:** `setores_visiveis()` define o escopo de cada perfil e todas as tabelas de dados usam RLS com ela. A tela nunca recebe dados fora do escopo.
- **KPIs calculados no Postgres** (funções `f_*`): o navegador recebe só os totais, não dezenas de milhares de linhas.
- **Cadastros com código** (unidades, diretorias, setores, colaboradores), em vez de chaves montadas por texto.
- **Fluxo com regras no banco:** decisões, respostas, folgas, escalas e medição de eficácia são funções `security definer` que checam o perfil; o navegador nunca grava direto nas tabelas.
- **Gráficos em SVG próprio:** leves, com dica ao passar o mouse e tabela oculta para leitores de tela.
- **Dados fictícios determinísticos:** o gerador usa hash (md5), então os números são sempre os mesmos e batem com o relatório de exemplo.

## Próximas iterações
- Botão **Exportar relatório da semana** (PowerPoint/PDF) direto do painel.
- Importação semanal das bases reais (planilha → tabelas) com validação.
- Importação semanal das bases do sistema (mapeamento de colunas, de-para e validação), já desenhada no protótipo.
- Previsão de 5 semanas e vencimento das horas; regras de custo versionadas; auditoria LGPD.
- Notificação no celular (PWA/push) e e-mail de reserva quando a notificação ficar 24 h sem leitura.
