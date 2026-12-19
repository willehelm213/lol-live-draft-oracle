# LoL Live Draft Oracle & Matchup HUD

> Documentação completa migrada do Notion (`Habilidades, capacidades e estratégias. → Habilidades → League of Legends. → Extras → Simulador`).

---

## 1. Objetivo do Projeto

- Construir um assistente tático de draft, combate e análise de League of Legends onde **toda decisão de quem vence lutas (1v1, 2v2 e 5v5), melhores builds, runas, feitiços e bans é calculada matematicamente a partir dos dados oficiais da API**.
  - **Princípio Central:** Tudo baseado em dados da API (CommunityDragon + Data Dragon) e simulação física tick-a-tick (`dt = 0.05s`), sem tabelas manuais de dano, passivas ou overrides por campeão/item.
  - **Operação 100% Offline-First:** Após o pré-cálculo inicial, o HUD, os 173 kits `.bin`, catálogos, ícones, splashes e o Tailwind CSS rodam localmente via `lol_bridge.js`, sem depender de internet.
  - **Honestidade do modelo:** "Derivado da API" vale para dano, escalas, cooldowns, CC e itens. As **constantes de calibração** (seção 2) e os **traços táticos** (engage, anti-tank, healer, poke) são escolhas de modelagem e estão listados como tal.

---

## 2. Infraestrutura e Arquitetura

### Visão Geral do Ecossistema

- **Servidor Local (`lol_bridge.js`, porta `3007`):** Servidor HTTP zero-dependências que serve o HUD, faz proxy seguro para a **LCU API** (Champion Select e exportação de runas em 1 clique), proxy para a **Live Client Data API** (porta `2999`, contornando SSL local), proxy para **Riot Account-V1 / Match-V5** (via header `X-Riot-Token`) e entrega o pacote offline do CDragon `16.24`.
- **Motor Compartilhado (HUD + Node VM):** Os mesmos arquivos `js/*.js` que rodam no navegador são executados em paralelo dentro de `worker_threads` via `vm` pelo `precalcular_offline.js`, garantindo 100% de paridade entre o pré-cálculo offline e o cálculo em tempo real no HUD.
- **Cache Pré-Calculado (`cache/oracle_precalc.json`):** Armazena a matriz completa `173 × 173` (`14.878` pares únicos em 5 fases de 1v1 + 4 fases de duelo até a morte + pontos de virada), builds coerentes, 5 cenários situacionais, impacto 5v5, `935` duplas 2v2 da Bot Lane, Equilíbrio de Nash e Off-Meta.
- **Estado do cache:** Regerado na `v4.1.10` (gate atingido: `12/14` matchups clássicos e `0` campeões sem dano). Reexecutar após decidir as pendências P3/P4 (Warmog/Rengar/Spike) e P5 (Hwei/Ivern/Nash).

### Contrato da API (CommunityDragon 16.24) & Regras do Parser

Regras de engenharia reversa extraídas diretamente dos arquivos locais (`cache/offline_16.24/`):

- **Enum `mStat` no `.bin.json`:** `0` ou `undefined` = AP | `1` = Armadura | `2` = AD | `6` (ou `5`) = MR | `12` = HP.
- **`mStatFormula: 2`:** Indica atributo **bônus** (`bAD`, `bHP`, `bArmor`, `bMR`); ausente/outro = atributo **total**.
- **Escalas por nível no `.bin`:**
  - `ByCharLevelInterpolationCalculationPart` com `mScaleByStatProgressionMultiplier: true` usa a curva oficial de crescimento (`0.7025 + 0.0175 * (lvl - 1)`), não interpolação linear.
  - `ByCharLevelBreakpointsCalculationPart` usa `mLevel1Value` + `mInitialBonusPerLevel` + `mBreakpoints`.
  - `ByCharLevelFormulaCalculationPart` fornece um array `values[lvl]` direto.
- **Regra de ouro de dano:** Se `dynDesc` em `champions/*.json` não contém `<physicalDamage>`, `<magicDamage>` ou `<trueDamage>`, o slot **não** causa dano (elimina falsos positivos de escudos/dashes como Braum W e Rakan E).
- **Regras estruturais do parser (v4.1.3+):**
  - Ler sempre a **estrutura** do nó (`__type`, `mStat`, `mStatFormula`, `StartDataValue`/`EndDataValue`, `mSpellCalculationKey`), nunca o **hash** do tipo. Nome de campo só como último recurso e nunca contra um `mStat` explícito.
  - `mDisplayAsPercent: true` só vira fração da vida do alvo em contexto de vida (evita converter tooltips como Sett W "% de Ousadia" em dano). `flat` e coeficientes por atributo ficam na mesma unidade percentual (`evalApiFormula` converte em `% × vida`).
  - Nomes `TOOLTIPONLY*` são só texto de tooltip (bônus condicionado a melhoria de ranque), não dano real no Nv.6.
  - O `.bin` traz **cooldown mesmo em habilidades passivas** (Vayne W: `cd = 9/8/7`). Nunca assumir "passiva = cd 0"; ler o texto (`Passivo:` sem `Ativo:`).
  - `DamageCalc` de Syndra R **já é o total das esferas**; multiplicar por nº de esferas conta 4×.
  - **Diagnóstico rigoroso:** nunca concluir "fórmula zerada" por `flat=0` arredondado; usar sempre `dump_calc.js` (JSON bruto) ou `validar_simulador.js --kit` (imprime 4 casas decimais e `[%]`). Todo scanner de tipos deve incluir nós hasheados (`{...}`).
- **Nós hasheados mapeados por estrutura:**
  - `{ee18a47b}` — interpolação por nível entre `StartDataValue` e `EndDataValue`.
  - `{f3cbe7b2}` — referência a outro cálculo da mesma habilidade via `mSpellCalculationKey` (ex.: Ambessa Q; guarda contra ciclos `_refDepth <= 4`).
  - `{b22609db}` — base + ganho por nível acima do 1 (`OnHitBaseDamage` + `OnHitPerLevel`, ex.: Irelia passiva `OnHitBonus`).
  - `{4ce08984}` / `{0333530c}` — `ByCharLevelBreakpoints` usando `DataValues` (ex.: Bel'Veth `AttackSpeedPerStack`, Gragas `HealCooldown`, Zaahen `RevivePercentCalc`).
- **Nós ainda não tratados:**
  - `{9e9e2e5c}` (1 ocorrência: Elise R — `DataValue` de outra habilidade via `SourceObject`).
  - `CooldownMultiplierCalculationPart` (17 ocorrências / 12 campeões — cooldown, não afeta dano).
- **Heurísticas por nome ainda presentes no parser:**
  - `applyStatPart` (`01`): regex `/target|maxhp|maxhealth|currenthp|missinghp/` decide `targetHpPct` quando `mStat` é ausente/`0`/`12`.
  - `phIsHpPct` (`01`): mesma regex, precedida pela leitura do texto (`@X@% da Vida (atual|máxima|perdida)`).
  - Escolha do cálculo em `derivePassiveOnHit` (`01`): usa nome (`damage`, `dmg` ou `onhit`, com exclusões) quando há exatamente 1 candidato.
  - Conversões de escala (`v > 0.5 ? v/100 : v`, `v > 0.35 ? v/100 : v`) e tetos `0.25` (`01`) / `0.28` (`evalApiFormula`).
- **Serialização offline:** `precalcular_offline.js` grava `binsByKey` com `reconciled: false` para que o HUD no navegador reconstrua os conjuntos derivados (`AOE_CC_PROFILES`, `ENCHANTER_CHAMPS`, etc.) ao carregar o cache.

### Guardrails de Arquitetura (Regras de Manutenção)

- **Zero nomes de campeões no motor de combate** (`01`, `06`, `07`, `08`, `precalcular_offline.js`). Desde a v4.3 isso inclui `02`, `03`, `04` e `05`.
- **Zero IDs de itens no motor** e em `validar_simulador.js`. Toda passiva vem de `parseExtendedItemStats` (XML + orçamento de ouro) e `TRINKET_IDS` é derivado por tags da API (`Trinket`/`Vision`/`Consumable` barato).
- **Sem `def` em fórmulas não-ofensivas:** Ao chamar `evalApiFormula` para buffs próprios (ex.: AS por stack, HP extra), passar sempre `null` no parâmetro `def`.
- **Nunca confiar em resultado de campeão sem olhar o raio-X:** antes de ajustar qualquer matchup, rodar `node validar_simulador.js --kit <Campeao>` (e `dump_calc.js` para JSON bruto).
- **Validação obrigatória antes de regerar `oracle_precalc.json`:** `0` campeões sem dano detectado e `>= 11/14` matchups clássicos dentro da faixa realista.

> **Exceções conhecidas (listas manuais restantes):** `ROLE_POOLS` (`01`, a API estática não informa pick-rate por rota); `STACK_RULES` (`09`, estimativa de stacks ao vivo: a Live Client API não expõe stacks de outros jogadores nem taxa de ganho); dados de demonstração do Sandbox (`05`, cenários de exemplo); campeões usados como **fixture de teste** em `validar_simulador.js`.

> **Traços táticos derivados do kit (heurísticas, não "fatos da API"):** `AOE_ENGAGE_CHAMPS` (AoE com CC e alcance), `INITIATOR_CHAMPS` (dash + CC duro ≥ 0,75s), `ANTI_TANK_CHAMPS` + `ANTI_TANK_WHY` (fontes `fixo`/`attr`/`pct` + dano verdadeiro), `HEALER_CHAMPS` (cura própria/aliada, vampirismo de habilidade, cura de passiva), `POKE_CHAMPS` (≥ 2 habilidades de dano com alcance ≥ 800). **Limitações conhecidas:** `isEngage` (61 campeões) ainda herda a tag `Tank` da Riot (inclui DrMundo, Garen, Darius, Nasus, Illaoi, Singed, Olaf, etc.); `INITIATOR_CHAMPS` perde Leona/LeeSin/Zac/Sejuani e inclui Yuumi/Yone/Yasuo; `HEALER_CHAMPS` (63) e `POKE_CHAMPS` (64) são largos demais.

> **Constantes de calibração (escolhas de modelagem — a calibrar na v5.0):** Curva logística `k = 1.05` (`07`), `1.25 / 1.40 / 1.15` (`08`); limites `8–92 / 14–86 / 18–82`; bônus de TTK de até `0.42`; fração AoE (`0.10 + 0.04/habilidade`, teto `0.32`); pesos de `aaUptime`, `gapClose`, `peelKite`, `waveclear` e `lowEconUtility` (`01`); limite de AS de passiva `120%` (`06`); limiares do filtro de loja (`aaUptime < 0.80`) em `precalcular_offline.js`; tetos `0.25`/`0.28` de %HP; e valores das 17 keystones em `06`. **Regra:** não alterar `k` nem pesos sem medir contra partidas reais (Match-V5 / Brier score).

---

## 3. Diretórios e Arquivos

### Raiz do Projeto

| Arquivo | Função |
| --- | --- |
| `iniciar_oracle.bat` | Launcher Windows: verifica Node/arquivos, encerra instância antiga na porta `3007` e inicia `lol_bridge.js`. |
| `lol_bridge.js` | Servidor local HTTP/proxy (LCU, Live Client 2999, Riot Match-V5, CDragon offline e trigger de pré-cálculo). |
| `lol_live_draft_oracle_matchup_hud.html` | Interface única do cockpit (modos **Ao Vivo**, **Sandbox 5v5** e **Pós-Jogo**). |
| `precalcular_offline.js` | Pipeline multi-core (7 etapas): baixa dados/assets 16.24, otimiza builds coerentes 100% API, calcula matriz `173 × 173`, 2v2, 5v5, Nash, Off-Meta e gera `oracle_precalc.json` + `relatorio_patch.md`. Aceita `--duelos A:B[:ROTA] 6`. |

### Pasta `js/` (Motor e Interface)

| Arquivo | Responsabilidade Principal |
| --- | --- |
| `01_estado_e_dados.js` | Estado global (`HUD_STATE`), avaliador AST do `.bin.json`, reconciliador `reconcileChampionApiKit` (`.bin` × `dynDesc`), `derivePassiveOnHit`, parser de itens por XML/ouro (`parseExtendedItemStats`) e perfil de combate 100% derivado (`getChampionCombatProfile`). |
| `02_conexao_bridge_e_draft.js` | Sincronização automática com `lol_bridge.js` (LCU Champ Select, exportação de runas 1-clique, ordem de pick `B1..R5`, renderização do Draft Board 5v5). |
| `03_motor_de_recomendacao.js` | Ranking de picks por contexto (Blind vs Last Pick), integração 50% Rota + 50% TF 5v5, variedade e explicação matemática do score. |
| `04_plano_de_jogo.js` | Curva de power-spikes Nv.1–18, janelas de punição de cooldown em segundos, diretrizes de wave/pathing, Strong Side vs Ameaça #1 e adaptação de build. |
| `05_modais_e_selecao.js` | Modais de seleção de campeões/bans, leitura da porta `2999`, inferência automática de roles, telemetria ao vivo e recomendações de ban. |
| `06_calculo_de_atributos.js` | `evaluatePlayerPower` e simulador tick-a-tick `simulateCombatWindow` (`dt = 0.05s`) 100% API: executa AST de passivas/Q/W/E/R, recasts, empowered attacks, toggle DoTs, dodge, passivas de itens por XML, kiting contínuo e stun no relógio real. |
| `07_otimizador_de_runas.js` | Ranking das 17 Keystones, `evaluateLaneMatchup1v1` com CC no relógio real, poke pré-luta, valor de tempo do Teleporte (separado do TTK de abate) e curva logística calibrada. |
| `08_simulador_team_fight.js` | Simulador 5v5 por alvo individual (acesso real à backline, AoE do `.bin`, peel/encantadores, sem saturação `88%/12%`) e simulador 2v2 da Bot Lane. |
| `09_edicao_modos_analise_picks.js` | Edição de itens no Sandbox, isolamento de modos (`Ao Vivo` / `Sandbox` / `Pós-Jogo`), rastreio/calibração de stacks ao vivo, duelos TTK até a morte e análise de timeline Match-V5. |
| `10_precalculo.js` | Carregamento instantâneo de `/api/precalc`, cache LRU de funções puras e fila de pré-cálculo em segundo plano (fallback caso não haja cache em disco). |

### Ferramentas de Auditoria e Diagnóstico

> **Tarefa pendente:** Consolidar `auditoria.bat`, `validar_simulador.js` e `inspecionar_api.js` em um único comando CLI.

| Arquivo | Papel |
| --- | --- |
| `validar_simulador.js` | Suíte de regressão automática (173 campeões + 14 matchups clássicos + 2v2 + 5v5 + traços táticos). Modos extras: `--kit <Campeao...>` (raio-X com 4 casas decimais, `[%]`, `L6`, `bArm`, `bMR`, `tgt*` e cálculos `[P]`) e `--passivas` (gera `cache/passivas_nao_mapeadas.txt`). |
| `auditar_builds.js` | Inspeciona builds de produção geradas em `oracle_precalc.json` por campeão, `--item <id>` ou `--info <id>`. |
| `dump_calc.js` | Imprime o JSON **bruto** de um `mSpellCalculations` e dos `DataValues` em `cache/dump_calc.txt`. Usar **antes** de ajustar qualquer campeão. |
| `listar_nos_desconhecidos.js` (v3) | Varre os 173 `.bin`: (1) nós não tratados (inclusive hasheados) listando campeões/habilidades/cálculos; (2) afetados pelo Bug #13; (3) afetados pelo Bug #12; (4) afetados por `ONE_V_ONE_BOUNCE_FACTOR`. Saída em `cache/nos_desconhecidos.txt`. |
| `test_onhit.js` | Teste isolado da regra `derivePassiveOnHit` sobre `cache/passivas_nao_mapeadas.txt`. |
| `inspecionar_api.js` | Raio-X bruto da API (`.bin.json`, `dynDesc`, `items.json`, `perks.json`) em `cache/inspecao_api.txt`. |
| `auditoria.bat` | Atalho Windows (`chcp 65001`) para rodar validação, diagnóstico e lote de duelos (`validacao_stdout.txt`, `diagnostico_stdout.txt`, `auditoria_duelos.txt`). |
| `diagnosticar_kit.js` | **Legado:** substituído por `validar_simulador.js --kit <Campeao>`. Não usar. |

**Limitação conhecida do validador:** a seção 4 (auditoria de 1º item) usa um filtro próprio copiado do `precalcular_offline.js`, não a build de produção. Para auditar builds reais, usar `auditar_builds.js`.

---

## 4. Funcionalidades Principais

- **Modo Ao Vivo (Camaleão Automático):** Espelha o Champion Select via LCU, sugere melhor pick/bans conforme ordem (`B1..R5`), exporta a página de runas calculada direto para o cliente do LoL e alterna automaticamente para o **Plano de Jogo** quando o pick trava ou a partida inicia na porta `2999`.
- **Modo Sandbox 5v5:** Bancada livre para testar matchups 1v1/2v2, alterar níveis (inclusive Quest Top Nv.20 e 7º slot de botas ADC), itens, stacks, simular cenários de Team Fight 5v5 (clicar em quem tomou o CC) e comparar as 17 Keystones tick-a-tick.
- **Modo Pós-Jogo (Match-V5):** Busca partidas recentes por Riot ID ou importa JSON de timeline para inspecionar curvas de ouro, XP, CS e momentos-chave minuto a minuto.
- **Relatório Matemático do Patch (`cache/relatorio_patch.md`):** Gera automaticamente Equilíbrio de Nash por função da rota, Caçador de Off-Meta viável, Top 15 duplas 2v2, Top 10 monstros de TF 5v5, Top 10 Bans e maiores spikes por 1.000 de ouro.

---

## 5. Estado Atual, Bugs e Histórico de Versões

### ▶ ESTADO ATUAL — v4.1.10 (18/12/2026)

**Veredito:** Gate de qualidade atingido (**`12/14`** matchups clássicos dentro da faixa; **`0`** campeões sem dano; paridade 100% confirmada entre `validar_simulador.js` e `precalcular_offline.js --duelos`). Bug #5 fechado para atiradores e pré-cálculo completo (`oracle_precalc.json` + `relatorio_patch.md`) regerado na `v4.1.10`.

#### Placar de Matchups Clássicos (`12/14`)

| Matchup | Resultado | Faixa Esperada | Estado |
| --- | --- | --- | --- |
| Syndra x Yone | `58%` | `44–58%` | OK (limite superior) |
| Darius x Vayne | `71%` | `34–50%` | **ALERTA** — calibração (`kiteA = 0.67`, dano Vayne 561 vs 1198 em 8s) |
| Singed x Darius | `20%` | `36–52%` | **ALERTA** — modelagem (lentidão da W e buffs da R fora do modelo) |
| Outros 11 matchups | dentro da faixa | — | OK |

#### Duelos de Referência da Passiva On-Hit (`v4.1.9`, Nv.6 sem itens)

| Duelo | Chance A | 3s / 8s | Dano 8s (A / B) | CC (A / B) |
| --- | --- | --- | --- | --- |
| Warwick x Darius | `30%` | `36 / 26` | `705,5 / 1351` | `1,28 / 0,57` |
| Irelia x Darius | `35%` | `44 / 28` | `786,8 / 1325,1` | `0,63 / 0,57` |
| Locke x Darius | `37%` | `43 / 34` | `562,3 / 1362,4` | `0 / 0,57` |

#### Achados de Builds & Relatório (`v4.1.10`)

- **Bug #5 fechado em atiradores (`auditar_builds.js`):**

| Campeão | Antes | Depois (`v4.1.10`) |
| --- | --- | --- |
| Jinx | 3º item: Glaive Sombria | 3º item: **A Coletora** |
| Jhin | 1º item: Glaive Sombria | Gume do Infinito + **Colhedor de Essência** + Lembranças do Lorde Dominik |
| Nasus | sem crítico puro | Hidra Titânica + Warmog + Dança da Morte |
| Rengar | Glaive Sombria + Ímpeto Cósmico + Rancor de Serylda | igual (Glaive coerente; Ímpeto Cósmico AP em aberto) |

- **Armadura de Warmog (`3083`):** aparece em `35` campeões distintos (`26` como 1º item; `95` usos somando as 3 builds cumulativas), incluindo duelistas e assassinos (Fiora, Irelia, Camille, Gwen, Diana, Belveth, Zaahen, Warwick, Gangplank). Causa a apurar/decidir.
- **Pistola Laminar Hextec (`663146`):** item legítimo de Summoner's Rift (mapa `11`, `2500g`, comprável). Domina a seção 6 porque o spike escolhe o **maior ganho por 1.000g entre os finalistas**, independente da build escolhida (ex.: Jinx spike `3073`, Nasus `3143`, Vi `663146`, nenhum na build).
- **Relatório (`relatorio_patch.md`):**
  - **Nash degenerado:** Jax `92%` (TOP), Volibear `88%` (JNG), Hwei `97%` (MID — pior matchup `57%`, média `66,3%`), Caitlyn `81–91%` (ADC), Pantheon `56–61%` (SUP).
  - **Hwei no SUP:** `75,3%` no 1v1 Nv.6 (incoerente com papel de mago de burst).
  - **Ivern na TF 5v5:** entra no Top 10 (`57,2–57,4%`), subindo de `52,8%` (neutro) para `70%` contra Engage enquanto faz `46,7%` no 1v1 (suspeita: peel superestimado).
  - **Viés de poke na Bot Lane:** Top 15 só traz Caitlyn, KogMaw, Ziggs e Miss Fortune com Janna, Seraphine, Nami, Soraka, Morgana e Rakan (Draven, Jinx, Vayne e Jhin não aparecem).

#### Pendências em Aberto (por impacto)

- **P1 — Medição da v4.1.9:** rodar o mesmo `--duelos` (`Warwick`, `Irelia`, `Locke` vs `Darius`, Nv.6) com os arquivos da `v4.1.8` para medir o ganho real da passiva on-hit e confirmar o tipo de dano (mágico vs físico) de `Irelia OnHitBonus` (`dump_calc.js`).
- **P2 — Reauditoria do `relatorio_patch.md`:** conferir o relatório novo pós-`v4.1.10` (Nash, Hwei, Ivern, Bot Lane).
- **P3 — Warmog/tanque em duelistas e Rengar AP:** investigar `3083` (`auditar_builds.js --info 3083`), decidir bloqueio de itens puros de tanque para duelistas/lutadores e corrigir `Ímpeto Cósmico` no Rengar.
- **P4 — Spike (Seção 6):** restringir o cálculo de spike aos itens da própria build ou renomear a seção.
- **P5 — Equilíbrio macro/relatório:** investigar Hwei (MID/SUP), Nash degenerado, Ivern na TF 5v5 e viés de poke na Bot Lane.
- **P6 — Calibração/modelagem dos 2 alertas clássicos:** `Darius x Vayne` (`71%`, calibração v5.0 + verificar Vayne Q `tAD=1.25` vs `0.85` e stun condicional da E) e `Singed x Darius` (`20%`, lentidão da W e buffs da R fora do modelo).
- **P7 — Manutenção e refinamentos:**
  - **Senna:** DPS `42,7` (2º menor) — `BonusOnHitDamage` (`tAD = 0,2`) não foi capturado por `derivePassiveOnHit`.
  - **Bot Lane:** `Draven+Nautilus` (`39%`) contradiz a nota ("Engage forte deve punir Velkoz"); `Vayne+Milio vs Caitlyn+Morgana` (`36%`); definir faixa esperada por linha.
  - **Taxonomia tática & TF:** refinar `isEngage` (61, herda tag `Tank`), `INITIATOR_CHAMPS` (falta Leona/LeeSin/Zac/Sejuani; sobra Yuumi/Yone/Yasuo), `HEALER_CHAMPS` (63), `POKE_CHAMPS` (64) e revisar valor de CC/engage do Ornn na TF (`44,2%`, abaixo de Darius `54%`).
  - **Validador & Parser:** ajustar limiar "Menor DPS < 105"; corrigir marcador cego `[passiva causa dano]` no `--passivas`; conferir `Gnar HP 917` (Mini Gnar) e `binSlots=1/1` em Aphelios, Bard e Tryndamere; tratar `{9e9e2e5c}` (Elise R) e revisar tetos `0.25`/`0.28`; consolidar `inspecionar_api.js` em `validar_simulador.js`.

#### Checklist Ativo

- [x] Bug #5 em atiradores corrigido e verificado (Jinx, Jhin)
- [x] Pré-cálculo completo regerado com a `v4.1.10`
- [x] `663146` (Pistola Laminar Hextec) investigado (item legítimo)
- [ ] Rodar `node auditar_builds.js --info 3083` e decidir sobre Warmog nos duelistas (P3)
- [ ] Reauditar o `relatorio_patch.md` novo: Nash, Hwei, Ivern (P2/P5)
- [ ] Comparar duelos `v4.1.8 × v4.1.9` e confirmar tipo de dano da Irelia (P1)
- [ ] Decidir sobre o spike na seção 6: restringir à build ou renomear (P4)
- [ ] Consolidar `inspecionar_api.js` em `validar_simulador.js` (P7)

---

### Registro Consolidado de Bugs Resolvidos (#1 a #14)

| # | Bug | Causa Real | Correção Aplicada | Estado |
| --- | --- | --- | --- | --- |
| **#1** | HP do Kled (`807.3` vs `~1439`) | Regex `/skaarlhealth\|mounthealth/i` casava `SkaarlRemountHealth` (`0.5`). | Adicionado `&& !/remount/i.test(low)` em `01`. | Confirmado (`1439.2`) |
| **#2** | Recasts Aatrox Q / Ahri R (`Aatrox x Darius 29%`) | Regex `[^.<]` parava na tag `</recast>`. | Regex aplicada sobre `dynPlain` (sem tags XML) em `01`. | Confirmado (`42%`) |
| **#3** | N-ésimo ataque em slots Q/W/E (Vayne W) | Detecção exigia `cd = 0`, mas `.bin` traz `cd = 9/8/7` mesmo em passivas (`TotalDamage` nunca esteve zerado — era arredondamento do raio-X). | Detectar `nthHitEvery` por texto (`Passivo:` sem `Ativo:`) em `01`. | Confirmado (`nthHit=3`) |
| **#4** | AS do Jax inflado (`1636` dmg / `16 AAs` em 8s) | `evalApiFormula` recebia `def` em fórmula não-ofensiva com `isPercent: true`, multiplicando `%AS` pelo HP do defensor. | Passar `def = null` para buffs próprios + teto `120%` em `06`. | Confirmado (`Jax x Darius 49%`) |
| **#5** | Crítico/Suporte vazando em builds | Filtro só bloqueava crítico para `aaUptime < 0.55` e só barrava itens sem crit/AS/AP em ADCs se `<= 2600g` (Glaive `2800g` passava). | `precalcular_offline.js`: `aaUptime < 0.80` para crítico puro; bloqueio estrutural em `isMarksman` sem limite de ouro (`v4.1.10`). | Fechado p/ ADCs (Warmog/Rengar em P3) |
| **#6** | Syndra R multiplicada por 4 (`80%` vs Yone) | `DamageCalc` já é o total das esferas, mas `recastCount = MinSpheres + 1` multiplicava de novo. | Removido o ramo de esferas de `recastCount` em `01`. | Confirmado (`recast=1`, `58%`) |
| **#7** | Dano de tooltip contado como real (Syndra W) | `TOOLTIPONLYPassiveBonusPercent` (12% HP verdadeiro) entrava no Nv.6. | Descarte de chaves `^TOOLTIPONLY` nas 3 extrações de dano em `01`. | Confirmado |
| **#8** | `isEngage` largo demais (`AOE_ENGAGE_CHAMPS`) | `02`, `08:827` e `precalcular_offline.js` usavam conjunto AoE (incluía Lux, Nami, Sona, Soraka, Caitlyn, Jinx). | Migrado para `isEngage` (`Tank` ou `INITIATOR_CHAMPS`) e separado `aoeEngage` vs `isEngage` na seção 6. | Parcial (`Tank` da Riot ainda alarga para 61 — P7) |
| **#9** | `TRINKET_IDS` com IDs fixos | Violava o guardrail de zero IDs hardcoded no motor. | Derivado por tags da API (`Trinket`/`Vision`/`Consumable` barato) em `01`. | Confirmado |
| **#10** | Acentos e nomes no `auditoria.bat` | Console Windows sem UTF-8 (`Hidra TitÃ¢nica`) e nomes desalinhados. | Adicionado `chcp 65001` e alinhados `validacao_stdout.txt`, `diagnostico_stdout.txt`, `auditoria_duelos.txt`. | Confirmado |
| **#11** | Dr. Mundo Q lido como dano fixo (`30`) | `CurrentHealthDamage` (17,5–32,5%) não casava com `/currenthp/`. | Leitura direta do texto da API (`@X@% da Vida (atual\|máxima\|perdida)`) em `01`. | Confirmado (limite: teto `0.25` corta ranques 5–7) |
| **#12** | Escala por atributo aninhada valia `0` | `evalScalarArr` ignorava `StatBy*` dentro de Soma/Produto e o nó `{ee18a47b}`. | Criado `evalPartFormula` + leitura estrutural `StartDataValue/EndDataValue` em `01`. | Confirmado (Udyr/Mundo saíram do Top 10 menor DPS) |
| **#13** | Nome do campo vencia `mStat` explícito | `MaxHPADRatio` (`mStat: 2`) casava com regex `maxhp` e perdia escala de AD; conversor perdia atributos e `isPercent`. | `applyStatPart` respeita `mStat` explícito; conversor `% vida` preserva todos os `tgt*` e unidade percentual (`v4.1.5`). | Confirmado (Kayn voltou ao `antiTank`) |
| **#14** | `mDisplayAsPercent` fora de contexto de vida | Sett W ("% de Ousadia consumida") era tratado como % da vida do alvo. | Restrito `mDisplayAsPercent` a contexto de vida em `01` (`v4.1.5`). | Confirmado |

---

### Histórico de Versões (Compacto — v4.0 a v4.1.10)

- **v4.0 — Motor 100% API:** Remoção total das tabelas manuais de campeões/itens (`CHAMPION_COMBAT_OVERRIDES`, `SPELL_MULTI_HIT_FIX`, `ITEM_PASSIVE_SPECS`, `CHANNELED_ULT_CHAMPS`, `ENCHANTER_CHAMPS`, `KIT_MECHANICS_HOOKS`, `AOE_CC_PROFILES` fixo e IDs hardcoded). Criados `reconcileChampionApiKit`, `parseExtendedItemStats` (XML + orçamento de ouro) e `getChampionCombatProfile`.
- **v4.1 / v4.1.1 — Correção inicial de bugs & validador v4:** Corrigidos Bugs #1, #2, #3, #4, #6, #7, #8 (parcial), #9 e #10. `diagnosticar_kit.js` consolidado em `validar_simulador.js --kit`. Placar subiu de `11/14` para `12/14` (`0` campeões sem dano).
- **v4.1.2 — Diagnóstico por JSON bruto:** Criados `dump_calc.js` e `listar_nos_desconhecidos.js` (v1). Raio-X passou a imprimir `flat` com 4 casas e flag `[%]`. Retratado erro de diagnóstico da Vayne W (e removido fallback redundante no `06`); corrigido Bug #11 (Dr. Mundo Q).
- **v4.1.3 / v4.1.4 — Correções estruturais do parser:** Corrigidos Bugs #12 (`evalPartFormula` + `{ee18a47b}`) e #13 (`mStat` explícito > nome). `listar_nos_desconhecidos.js` (v2) passou a incluir nós hasheados. Dr. Mundo e Udyr saíram do Top 10 de menor DPS; nenhum DPS passou de `230` (maior: Karthus `191.1`).
- **v4.1.5 / v4.1.6 — Conversor `% vida`, ricochetes e `{f3cbe7b2}`:** Conversor `% vida` passou a copiar todos os atributos (`tgt*`) preservando unidade percentual; `ANTI_TANK_WHY` adicionado (Kayn voltou ao `antiTank`). Criado `ONE_V_ONE_BOUNCE_FACTOR` (ricochetes do Udyr = 1× em 1v1). Corrigido Bug #14 (Sett W). Tratado `{f3cbe7b2}` (`mSpellCalculationKey`, ex.: Ambessa Q). Raio-X passou a exibir `L6`, `bArm`, `bMR` e `tgt*`. `Taric` confirmado como não sub-parseado (só E causa dano).
- **v4.1.7 — Paridade 100%, `isEngage` e nós hasheados (`{b22609db}`, `{4ce08984}`/`{0333530c}`):** Resolvida a divergência de 2–3 pts entre validador e `--duelos` (montagem alinhada ao `mkOpt`, `--duelos A:B[:ROTA]`). `08` e `precalcular_offline.js` migrados de `AOE_ENGAGE_CHAMPS` para `isEngage` (Caitlyn+Lux x Kaisa+Leona foi de `63% → 55%`). Mapeados por estrutura `{b22609db}` (Irelia `OnHitBonus`) e `{4ce08984}`/`{0333530c}` (Bel'Veth, Gragas, Zaahen).
- **v4.1.8 — Diagnóstico de passivas:** Adicionados `[P] calc ... -> destino` no `--kit` e modo `--passivas` no `validar_simulador.js`, revelando 136 passivas com cálculos sem destino (e que Irelia `OnHitBonus` não entrava por depender de nome fixo).
- **v4.1.9 — Passivas on-hit derivadas do texto (`01` + `06`):** Criada `derivePassiveOnHit(pDesc, calcNames)` (modos `every`, `cooldown` e `always` sem recarga padrão de 14s) + `test_onhit.js`. Ativou `onHit=true` em **Irelia, Warwick, Locke e Ekko** (Orianna/Taric já mapeadas; Rell descartada por valor zerado; exclusões intencionais: aliado, DoT/Twitch, melee/Samira, condicionado a habilidade/Lucian/Sylas; fora de escopo: Nautilus, Quinn, Jarvan, Diana, Kaisa, Senna, Qiyana). Limites conhecidos: Irelia entra com 4 stacks cheios e dano físico (tipo mágico pendente de confirmar); Locke usa `MinOnHitDamage`; `StackDamage` da Orianna fora.
- **v4.1.10 — Fechamento do Bug #5 em atiradores & `auditar_builds.js`:** Removido teto de `2600g` no filtro de atiradores em `precalcular_offline.js` (Jinx trocou Glaive por A Coletora; Jhin passou para Gume + Colhedor + Dominik). Criado `auditar_builds.js`, confirmada legitimidade da Pistola Laminar Hextec (`663146`) e regerado o pré-cálculo completo.
