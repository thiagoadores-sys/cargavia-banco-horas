# Dicionário de KPIs — Painel de Banco de Horas (Cargavia, fictícia)

**Usuário:** diretoria e gestores de uma operação logística com 8 unidades.
**Decisões apoiadas:** onde compensar folgas, onde contratar, se a meta de redução do mês será atingida e quanto o banco custa.

| KPI | Definição | Fórmula | Fonte (função) | Atualização | Responsável |
|---|---|---|---|---|---|
| Saldo do banco | Horas acumuladas ao fim da semana | `Σ horas` | `f_resumo` | semanal | Gestores |
| Variação semanal | Mudança vs semana anterior | `(saldo − saldo_ant) ÷ saldo_ant` | `f_resumo` | semanal | Gestores |
| Passivo do banco | Custo se todo o saldo fosse pago hoje | `Σ horas × R$/hora × 1,5` | `f_resumo` | semanal | Financeiro |
| Meta de redução | % de redução do saldo no mês | base = fechamento do mês anterior; meta = média das unidades ponderada pela base | `metas` | mensal | Diretoria |
| Ritmo para a meta | Redução semanal necessária até o fim do mês | `(saldo − base × (1 − meta)) ÷ semanas restantes` | `lib/regras.ts` | semanal | Diretoria |
| IBH | Índice de banco de horas | `saldo no fechamento ÷ horas possíveis` (teto por unidade) | `f_ibh_mensal` | mensal | Pessoas e Cultura |
| Concentração (Pareto) | Peso dos 100 maiores bancos | `Σ horas Top 100 ÷ saldo` | `f_resumo` | semanal | Gestores |
| Faixas de risco | Pessoas por saldo individual | >180 compulsória · 100–180 crítico · 60–100 alto · 30–60 médio | `f_resumo` | semanal | Gestores |
| Dias de folga | Banco convertido em jornadas | `horas ÷ 8` | `lib/regras.ts` | semanal | Gestores |
| Horas extras pagas | HE de folha + rescisão no mês anterior | `Σ valor` | `horas_extras` | mensal | Financeiro |
| Turnover | Rotatividade do mês anterior | `((adm + desl) − (aumento + redução de quadro)) ÷ 2 ÷ HC` | `turnover` | mensal | Pessoas e Cultura |
| Defasagem do quadro | Vagas abertas | `limite − ocupado` e `÷ limite` | `quadro` | semanal | Pessoas e Cultura |
| Matriz contratar × compensar | Classifica setores | eixo X = defasagem (> 8% = falta gente); eixo Y = banco por pessoa (> média = alto) | `f_matriz` | semanal | Diretoria |

## Layout

1. **Topo:** 4 KPIs principais (saldo, passivo, meta/ritmo, IBH) e 4 de apoio (HE paga, turnover, defasagem, férias).
2. **Meio:** evolução semanal do saldo e faixas de risco com Pareto.
3. **Onde agir:** ranking por unidade/diretoria/setor e matriz contratar × compensar com listas de prioridade.
4. **Abas de detalhe:** índice (IBH) mensal e itens acima do teto; movimentação semanal (setores, entradas e saídas do Top 100, variações individuais); Top 100 nominal com busca e filtro de risco.

## Segurança por perfil

| Perfil | Enxerga |
|---|---|
| Mestre | Tudo |
| Diretor | Diretorias marcadas |
| Consultor | Unidades marcadas |
| Gestor | Setores marcados |

O filtro é aplicado **no banco de dados** (RLS), não na tela. Usuário com senha provisória não recebe nenhum dado até criar a própria senha.
