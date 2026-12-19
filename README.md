# LoL Live Draft Oracle & Matchup HUD

> Documentação oficial sincronizada do Notion (`v4.1.15`, 19/12/2026). O histórico completo de versões (`v4.0 → v4.1.15`) e o registro consolidado de bugs (`#1–#16`) estão em [CHANGELOG.md](./CHANGELOG.md).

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
- **Estado do cache:** Regerado na `v4.1.15` (`173` campeões, `14.878` pares, `935` duplas; `teste_passivas.js` `17/17`, placar `11/14`, `0` campeões sem dano).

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
| `01_estado_e_dados.js` | Estado global (`HUD_STATE`), avaliador AST do `.bin.json`, reconciliador `reconcileChampionApiKit` (`.bin` × `dynDesc`), `classifyDamageContext`, `derivePassiveOnHit`, parser de itens por XML/ouro (`parseExtendedItemStats`) e perfil de combate 100% derivado (`getChampionCombatProfile`). |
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
| `validar_simulador.js` | Suíte de regressão automática (173 campeões + 14 matchups clássicos + 2v2 + 5v5 + traços táticos). Modos extras: `--kit <Campeao...>` (raio-X com 4 casas decimais, `[%]`, `L6`, `bArm`, `bMR`, `tgt*` e cálculos `[P]`) e `--passivas` (começa com a lista das passivas mapeadas como on-hit e gera `cache/passivas_nao_mapeadas.txt`). |
| `auditar_builds.js` | Inspeciona builds de produção geradas em `oracle_precalc.json` por campeão, `--item <id>` ou `--info <id>`. |
| `dump_calc.js` | Imprime o JSON **bruto** de um `mSpellCalculations` e dos `DataValues` em `cache/dump_calc.txt`. Usar **antes** de ajustar qualquer campeão. |
| `listar_nos_desconhecidos.js` (v3) | Varre os 173 `.bin`: (1) nós não tratados (inclusive hasheados) listando campeões/habilidades/cálculos; (2) afetados pelo Bug #13; (3) afetados pelo Bug #12; (4) afetados por `ONE_V_ONE_BOUNCE_FACTOR`. Saída em `cache/nos_desconhecidos.txt`. |
| `listar_variantes.js` | Lista cálculos de dano alternativos/secundários/sub-variantes nos 173 `.bin` (`cache/variantes_dano.txt`). |
| `test_onhit.js` | Teste isolado da regra `derivePassiveOnHit` sobre `cache/passivas_nao_mapeadas.txt`. |
| `teste_passivas.js` | Regressão da `derivePassiveOnHit` com 17 textos reais (9 positivos, 8 negativos). Rodar na raiz: `node teste_passivas.js`. |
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

## 5. Estado Atual — v4.1.15 (19/12/2026)

### Veredito

- **Reteste da v4.1.15 concluído:** `node teste_passivas.js` **`17/17`**; placar de matchups clássicos **`11/14`** (`0` campeões sem dano; paridade 100% validador × `--duelos` mantida).
- **Passivas on-hit mapeadas pela regra (`9`):** Diana (`every/3`, `CleaveDamage`), Ekko (`every/3`), Irelia (`always`, `OnHitBonus`), Locke (`always`, `MinOnHitDamage`), Nautilus (`cooldown`, `BonusDamage`), Qiyana (`cooldown`, `FinalDamage` + `ICD 14s`), Quinn (`cooldown`, `BonusDamage`), Senna (`always`, `BonusOnHitDamage` — DPS `42,7 → 44,8`), Warwick (`always`). Orianna e Taric entram pela regra antiga; Sona foi bloqueada na `v4.1.15` (`"depois de algumas habilidades"`).
- **Decisão sobre tipo de dano das passivas (conferida na wiki oficial):** o motor lê o tipo no texto e, sem tipo, assume físico. Certo para **Qiyana** (`15–83 + 25% bAD + 30% AP`, físico) e **Senna** (`20% AD`, físico); **Irelia** é mágico (`10–61 + 20% bAD`, bate com `{b22609db}`), ficando como limitação conhecida (~25 de dano/ataque no Nv.6 mitigado por Armadura em vez de RM) para não criar lista por nome de campeão.
- **Riscos conhecidos:** Irelia entra com modo `always` desde o 1º ataque (no jogo exige 4 acúmulos de AS); Locke usa só `MinOnHitDamage`; Senna não modela exigência de Névoa; modo `cooldown` sem recarga explícita na API assume `14s` (Nautilus, Quinn).

### Pós-pré-cálculo da v4.1.15 — Sinais de modelo degenerado (investigar nesta ordem)

O `precalcular_offline.js` completo rodou (`173` campeões, `14.878` pares, `935` duplas):

1. **Jax domina tudo:** Nash TOP `96,64%` (pior matchup: Darius `55%`), `#1` Top Bans (`62,3`), `#1` Team Fight 5v5 (`58,2%`), `#1` Off-Meta em JNG, MID e ADC, 1v1 Nv.16 `74%`. No validador Jax x Darius Nv.6 é `49%` (e sem itens no Nv.16 é `50%` vs Darius / `57%` vs Rumble / `63%` vs Garen), então o excesso vem de fases tardias/itens. Hipóteses: AS de passiva + on-hit empilhando; interação com a Pistola Laminar; R aparece com `nthHit=0` apesar de "todo terceiro ataque"; `MaxBonusAttackSpeed` sem destino. Verificar: `node validar_simulador.js --kit Jax` e duelos Jax x Darius em Nv.11 e Nv.16.
2. **Pistola Laminar Hextec é item coringa:** aparece em **9 dos 10** maiores spikes por 1.000 de ouro (TwistedFate, Vi, MissFortune, Twitch, Briar, Smolder, Katarina, Corki, Shyvana), sempre `2500g` e `+13% a +16%` de winrate. Verificar com `node auditar_builds.js --item Pistola` e `--info <id>`. Suspeita: ativo (dano + lentidão) e vampirismo contados como valor pleno em toda luta.
3. **Bot Lane (2v2) não diferencia estilos:** colunas `vs Engage / Poke / Peel` saem praticamente iguais (ex.: `65/65/65`) no Top 15. Só aparecem Ziggs, KogMaw, MissFortune e Caitlyn com Janna, Nami, Soraka, Morgana, Karma, Sona, Rakan (viés de poke persiste). Conferir pesos dos cenários em `08_simulador_team_fight.js`.
4. **Nash concentrado em outros campeões:** Leblanc saiu, mas MID tem Akali `81,36%`, JNG tem Karthus `51,53%` + Fiddlesticks `35,52%` e SUP tem Morgana `52,32%` + Soraka `34,87%`. Explorabilidade `0,26%–0,38%`.
5. **Ivern** segue no Top 5 Off-Meta de SUP (`52,3%`) com 1v1 Nv.6 de `47,1%`. **Hwei** (`52,6%`, 1v1 Nv.6 `57,7%`) ficou coerente.

### Passivas ainda sem destino no motor (`135` campeões)

Candidatos de maior valor no Nv.6: Talon `BleedDamage` (`2,1 × bAD`, ~`139`), Vex `GloomProcCalc` (`72`), Volibear `ChainLightningDamage`, Gwen (dano por `%` da vida), Nocturne `TotalDamageNoCrit` (`1,2 × AD`), Kaisa `PBaseDamage` + acúmulos, Orianna `StackDamage`, Sylas `PassiveAoEDamage`, Mordekaiser (aura por acúmulo), Seraphine `AutoDamage`. **Regra:** não mapear por nome — manter derivação por texto/estrutura e os casos negativos de `teste_passivas.js` (Sona, Sylas, Caitlyn, Akshan, Shaco, Samira, Twitch, Milio).

### Pendências em Aberto & Checklist Ativo

- [ ] **Jax** (medir com itens em Nv.11/Nv.16, verificar `nthHit=0` do R e `MaxBonusAttackSpeed`) e **Pistola Laminar Hextec** (`--item Pistola` / `--info`, restringir spike da seção 6 à build ou renomear)
- [ ] **Bot Lane 2v2:** revisar pesos dos cenários em `08_simulador_team_fight.js` e definir faixa esperada por linha (`Draven+Nautilus 40%`, `Vayne+Milio vs Caitlyn+Morgana 38%`)
- [ ] **Comparar com `cache/relatorio_patch_v4.1.10.md`** (Nash, TF 5v5, Ivern, inversão Engage/vs Engage)
- [ ] **Passivas de dano restantes** (condicionais/compostas/DoT: Talon, Vex, Volibear, Gwen, Nocturne, Kaisa, Zed, Orianna, Sylas, Mordekaiser, Seraphine) via derivação pelo texto/estrutura
- [ ] **Darius x Caitlyn `53%`** (faixa `34–52%`, passiva Bem na Mira sem N conhecido), **Darius x Vayne `71%`** (calibração v5.0 + Vayne Q `tAD=1.25` vs `0.85` e stun da E) e **Singed x Darius `20%`** (lentidão W e buffs R)
- [ ] **Manutenção:** `isEngage` (61 campeões, herda tag `Tank`), `Gnar HP 917`, tetos `0.25`/`0.28`, `{9e9e2e5c}` (Elise R), `{4ce08984}` (Gragas/Zaahen/Akali), limiar "Menor DPS < 105", marcador cego `[passiva causa dano]` no `--passivas` e consolidar `inspecionar_api.js` em `validar_simulador.js`

---

Veja o registro completo de bugs (`#1` a `#16`) e o histórico detalhado (`v4.0` a `v4.1.15`) em **[CHANGELOG.md](./CHANGELOG.md)**.
