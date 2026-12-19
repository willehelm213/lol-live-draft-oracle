# CHANGELOG & Registro Consolidado de Bugs (`v4.0` → `v4.1.16`)

> Histórico técnico detalhado migrado integralmente da página **Simulador** no Notion (19/12/2026). Para arquitetura, contrato da API e estado atual, veja [README.md](./README.md).

---

## Registro Consolidado de Bugs Resolvidos (`#1` a `#16`)

| # | Bug | Causa Real | Correção Aplicada | Estado |
| --- | --- | --- | --- | --- |
| **#1** | HP do Kled (`807.3` vs `~1439`) | Regex `/skaarlhealth\|mounthealth/i` casava `SkaarlRemountHealth` (`0.5`). | Adicionado `&& !/remount/i.test(low)` em `01`. | Confirmado (`1439.2`) |
| **#2** | Recasts Aatrox Q / Ahri R (`Aatrox x Darius 29%`) | Regex `[^.<]` parava na tag `</recast>`. | Regex aplicada sobre `dynPlain` (sem tags XML) em `01`. | Confirmado (`42%`) |
| **#3** | N-ésimo ataque em slots Q/W/E (Vayne W) | Detecção exigia `cd = 0`, mas `.bin` traz `cd = 9/8/7` mesmo em passivas (`TotalDamage` nunca esteve zerado — era arredondamento do raio-X). | Detectar `nthHitEvery` por texto (`Passivo:` sem `Ativo:`) em `01`. | Confirmado (`nthHit=3`) |
| **#4** | AS do Jax inflado (`1636` dmg / `16 AAs` em 8s) | `evalApiFormula` recebia `def` em fórmula não-ofensiva com `isPercent: true`, multiplicando `%AS` pelo HP do defensor. | Passar `def = null` para buffs próprios + teto `120%` em `06`. | Confirmado (`Jax x Darius 49%`) |
| **#5** | Crítico/Suporte vazando em builds | Filtro só bloqueava crítico para `aaUptime < 0.55` e só barrava itens sem crit/AS/AP em ADCs se `<= 2600g` (Glaive `2800g` passava). | `precalcular_offline.js`: `aaUptime < 0.80` para crítico puro; bloqueio estrutural em `isMarksman` sem limite de ouro (`v4.1.10`); `isPureTankItem` restrito a `Tank` (`v4.1.11`). | Fechado p/ ADCs e Warmog em duelistas |
| **#6** | Syndra R multiplicada por 4 (`80%` vs Yone) | `DamageCalc` já é o total das esferas, mas `recastCount = MinSpheres + 1` multiplicava de novo. | Removido o ramo de esferas de `recastCount` em `01`. | Confirmado (`recast=1`, `58%`) |
| **#7** | Dano de tooltip contado como real (Syndra W) | `TOOLTIPONLYPassiveBonusPercent` (12% HP verdadeiro) entrava no Nv.6. | Descarte de chaves `^TOOLTIPONLY` nas 3 extrações de dano em `01`. | Confirmado |
| **#8** | `isEngage` largo demais (`AOE_ENGAGE_CHAMPS`) | `02`, `08:827` e `precalcular_offline.js` usavam conjunto AoE (incluía Lux, Nami, Sona, Soraka, Caitlyn, Jinx). | Migrado para `isEngage` (`Tank` ou `INITIATOR_CHAMPS`) e separado `aoeEngage` vs `isEngage` na seção 6. | Parcial (`Tank` da Riot ainda alarga para 61) |
| **#9** | `TRINKET_IDS` com IDs fixos | Violava o guardrail de zero IDs hardcoded no motor. | Derivado por tags da API (`Trinket`/`Vision`/`Consumable` barato) em `01`. | Confirmado |
| **#10** | Acentos e nomes no `auditoria.bat` | Console Windows sem UTF-8 (`Hidra TitÃ¢nica`) e nomes desalinhados. | Adicionado `chcp 65001` e alinhados `validacao_stdout.txt`, `diagnostico_stdout.txt`, `auditoria_duelos.txt`. | Confirmado |
| **#11** | Dr. Mundo Q lido como dano fixo (`30`) | `CurrentHealthDamage` (17,5–32,5%) não casava com `/currenthp/`. | Leitura direta do texto da API (`@X@% da Vida (atual\|máxima\|perdida)`) em `01`. | Confirmado (limite: teto `0.25` corta ranques 5–7) |
| **#12** | Escala por atributo aninhada valia `0` | `evalScalarArr` ignorava `StatBy*` dentro de Soma/Produto e o nó `{ee18a47b}`. | Criado `evalPartFormula` + leitura estrutural `StartDataValue/EndDataValue` em `01`. | Confirmado (Udyr/Mundo saíram do Top 10 menor DPS) |
| **#13** | Nome do campo vencia `mStat` explícito | `MaxHPADRatio` (`mStat: 2`) casava com regex `maxhp` e perdia escala de AD; conversor perdia atributos e `isPercent`. | `applyStatPart` respeita `mStat` explícito; conversor `% vida` preserva todos os `tgt*` e unidade percentual (`v4.1.5`). | Confirmado (Kayn voltou ao `antiTank`) |
| **#14** | `mDisplayAsPercent` fora de contexto de vida | Sett W ("% de Ousadia consumida") era tratado como % da vida do alvo. | Restrito `mDisplayAsPercent` a contexto de vida em `01` (`v4.1.5`). | Confirmado |
| **#15** | Passiva on-hit em modo `cooldown` indevido (Senna com DPS baixo) | O modo era decidido procurando "periodicamente" etc. no texto inteiro da passiva; a Senna tem a palavra em outra frase, e o dano do Canhão Relicário (vale em todo ataque) disparava 1× a cada 14 s. | Palavras de recarga só valem na frase do dano e na seguinte (`derivePassiveOnHit`, `v4.1.14`). | Confirmado (Senna `always`, DPS `43,7 → 44,8`) |
| **#16** | Sona mapeada como on-hit `always` | "Depois de algumas Habilidades conjuradas, o próximo Ataque…": a ordem das palavras escapava dos bloqueios de "após/depois de conjurar". | Bloqueio de "após/depois de [algumas] habilidades" na frase do dano (`v4.1.15`). | Confirmado (`teste_passivas.js` 17/17; 9 mapeadas) |

---

## Histórico Detalhado de Versões (`v4.0` → `v4.1.16`)

### v4.1.16 (19/12/2026) — Auditoria do repositório e `auditar_duelo_build.js` (sem mudança no motor)
- **Ferramenta (`auditar_duelo_build.js`, novo):** duela com a **build de produção** lida de `cache/oracle_precalc.json` (`node auditar_duelo_build.js Jax:Darius Jax:Garen 16`) e imprime HP/resistências/DPS e a origem do dano em 8s (`AAs`, `kit`, `item-passivas`, runa, verdadeiro). Saída em `cache/auditoria_build.txt`.
- **Achados:**
  - **Jax (Nv.16, `Gume do Infinito + Quebrapassos + Lembranças do Lorde Dominik`)** vence todo o pool: vs Darius `59%`, Kled `62%`, Garen `67%`, Rumble `70%` (Nv.6 sem itens: `49%` vs Darius). Explica o Nash TOP `96,64%`; o excesso cresce com nível e itens. Contra Darius faz `12 AAs` em 8s contra `6`.
  - **Garen de produção** sai `Warmog + Jak'Sho + Coração de Aço` (`DPS 245`): o otimizador monta lutador 100% tanque.
  - **`kit` e `item-passivas` são flags posicionais de `addDamage`** (5º e 6º argumentos), não somas de todo o dano do kit/itens. `item-passivas = 0` em todos os 10 duelos de build testados (Hidra, Quebrapassos, Dominik, Sedenta, Pistola): só Fulgor, on-hit %vida/3º ataque/genérico e execução entram. O **ativo da Pistola provavelmente não é contado**.
  - **Pistola nos spikes por 1.000g:** hipótese mais provável é artefato da normalização (`2500g` é o item completo mais barato; dividir por `gold/1000` favorece item barato).
- **Verificações:** `teste_passivas.js` `17/17`, validador `11/14`; nenhum nome de campeão/ID de item no motor fora das exceções documentadas (`ROLE_POOLS`, `STACK_RULES`, demos do `05`); nenhuma chave Riot versionada (só o `placeholder` `RGAPI-...` no HUD).

### v4.1.15 (19/12/2026) — Sona deixa de ser on-hit & tipos de dano conferidos
- **Correção (`01_estado_e_dados.js`, `derivePassiveOnHit`):** bloqueio de `"após/depois de [algumas] habilidades"` na frase do dano — Sona (`PowerChordDamage`) deixa de entrar como on-hit `always` (ficam `9` passivas mapeadas pela regra).
- **Testes (`teste_passivas.js`):** ampliado para `17` casos (novos: Sona negativo; Warwick e Locke positivos com textos reais). Reteste: `17/17`, placar `11/14`, duelos idênticos à `v4.1.14`.
- **Tipos de dano conferidos na wiki oficial:** Irelia = mágico (`10–61 + 20% bAD`, bate com `{b22609db}` — mantido como limitação conhecida), Qiyana = físico (`15–83 + 25% bAD + 30% AP`), Senna = físico (`20% AD`).
- **Pré-cálculo completo regerado:** `173` campeões, `14.878` pares, `935` duplas. Achados registrados em [README.md](./README.md#pós-pré-cálculo-da-v4115--sinais-de-modelo-degenerado-investigar-nesta-ordem).

### v4.1.14 (19/12/2026) — Modo `cooldown` por frase (Senna) e lista de mapeadas
- **Correção (`01_estado_e_dados.js`, `derivePassiveOnHit`):** palavras de recarga (`periodicamente`, `a cada poucos segundos`, `tempo de recarga`, `primeiro ataque`) só valem na **frase do dano e na seguinte** (Bug #15). Senna passa para `always` (DPS `43,7 → 44,8`, Burst3s `231`); Quinn, Nautilus e Qiyana continuam em `cooldown`.
- **Diagnóstico (`validar_simulador.js --passivas`):** passou a imprimir no topo a lista **"PASSIVAS MAPEADAS COMO ON-HIT"** (`campeão | modo | cálculo | recarga`) usando o texto completo da API (o que revelou a Sona).
- **Testes:** `teste_passivas.js` com `14` casos (`14/14`), placar `11/14`, paridade validador × `--duelos` mantida.

### v4.1.13 (19/12/2026) — Detecção de passiva on-hit ampliada & `teste_passivas.js`
- **Auditoria:** regra da `v4.1.9` auditada em 136 passivas sem destino (mapeava `5`: Ekko, Irelia, Locke, Orianna, Warwick; Rell descartada por valor zero).
- **Fix (`01_estado_e_dados.js`):** detector passou a aceitar `"causa/causam/causando/causará dano [tipo] adicional/aumentado"`; novos bloqueios para carga armazenada (`carga`, Sylas) e `"a cada poucos ataques"` (N desconhecido, Caitlyn).
- **Resultado:** de `5` para `9` mapeadas (+ Diana `every/3` `CleaveDamage`; Nautilus `BonusDamage`, Quinn `BonusDamage` e Qiyana `FinalDamage`/`ICD 14s` em `cooldown`).
- **Efeitos observados no reteste (`13/13` em `teste_passivas.js`, placar `11/14`):** Nautilus 1º item Randuin `53% → 54,8%`, Draven+Nautilus `39% → 40%`; Senna entrou inesperadamente (`BonusOnHitDamage`, DPS `42,7 → 43,7`), levando à `v4.1.14`.

### v4.1.11 / v4.1.12 (18–19/12/2026) — Contexto do dano, variantes e Leblanc R
- **`classifyDamageContext` (`01_estado_e_dados.js`):** lê o texto antes de cada trecho de dano e classifica em `alt` (versão alternativa do mesmo golpe → pondera `45% base + 55% fortalecido` em vez de somar), `extra` (alvos adicionais → ignorado no 1v1) ou acerto próprio (soma).
- **Sub-variantes por slot (`01_estado_e_dados.js`):** padrão `[Tooltip_]<slot><sub>` (Hwei `QQ/QW/QE`, `EQ/EW/EE`) e variantes com dígito (`RQ1/RQ2/RW/RE1/RE2`, Leblanc R `[variantes:qwe]` AP `1,117`) passam a usar a média entre variantes; modo nomeado com `"causando"` (ex.: Pantheon Q `"Pressionar"`/`"Segurar"`) conta como alternativa (`v4.1.12`).
- **Builds (`precalcular_offline.js`):** `isPureTankItem` (Warmog etc.) restrito a campeões com tag `Tank`.
- **Efeito:** Hwei Q AP `2,69 → 0,68`, Rumble Q `375 → 191`, Caitlyn Q só o dano inicial, Pantheon saiu do Nash do SUP. Placar clássico `12/14 → 11/14` (Darius x Caitlyn `53%`, dano 8s dela `995 → 852`, passiva Bem na Mira sem destino). Jax Nv.16 sem itens vs Darius/Rumble/Garen: `50% / 57% / 63%`.

### v4.1.10 (18/12/2026) — Fechamento do Bug #5 em atiradores & `auditar_builds.js`
- **Fix (`precalcular_offline.js`):** removido teto de `2600g` no filtro de atiradores (`isMarksman && crit === 0 && as === 0 && ap === 0 && !isOnHitAaItem`). Jinx trocou Glaive Sombria por **A Coletora**; Jhin passou para Gume + **Colhedor de Essência** + Dominik.
- **Auditoria (`auditar_builds.js`):** confirmada legitimidade da Pistola Laminar Hextec (`663146`, mapa `11`, `2500g`). Pré-cálculo completo regerado (gate `12/14`, `0` sem dano, paridade 100%).
- **Achados da rodada:** Warmog (`3083`) em `35` campeões (`26` como 1º item, tratado na `v4.1.11`); Rengar com Ímpeto Cósmico AP; Nash degenerado (Jax `92%`, Volibear `88%`, Hwei `97%`, Caitlyn `81–91%`, Pantheon `56–61%`), Hwei SUP `75,3%`, Ivern TF `70%` vs Engage.

### v4.1.9 (18/12/2026) — Passivas on-hit derivadas do texto (`01` + `06`)
- Criada `derivePassiveOnHit(pDesc, calcNames)` (modos `every`, `cooldown` e `always` sem recarga padrão de 14s) + `test_onhit.js`.
- Ativou `onHit=true` em **Irelia, Warwick, Locke e Ekko** (Orianna/Taric já mapeadas; Rell descartada por valor zerado; exclusões intencionais: aliado, DoT/Twitch, melee/Samira, condicionado a habilidade/Lucian/Sylas).
- Duelos de referência (Nv.6, sem itens, contra Darius): Warwick `30%` (`705,5/1351`), Irelia `35%` (`786,8/1325,1`), Locke `37%` (`562,3/1362,4`).

### v4.1.8 (18/12/2026) — Diagnóstico de passivas
- Adicionados `[P] calc ... -> destino` no `--kit` e modo `--passivas` no `validar_simulador.js`, revelando 136 passivas com cálculos sem destino (e que Irelia `OnHitBonus` não entrava por depender de nome fixo).

### v4.1.7 (18/12/2026) — Paridade 100%, `isEngage` e nós hasheados (`{b22609db}`, `{4ce08984}`/`{0333530c}`)
- Resolvida a divergência de 2–3 pts entre validador e `--duelos` (montagem alinhada ao `mkOpt`, `--duelos A:B[:ROTA]`).
- `08` e `precalcular_offline.js` migrados de `AOE_ENGAGE_CHAMPS` para `isEngage` (Caitlyn+Lux x Kaisa+Leona foi de `63% → 55%`).
- Mapeados por estrutura `{b22609db}` (Irelia `OnHitBonus`) e `{4ce08984}`/`{0333530c}` (Bel'Veth, Gragas, Zaahen).

### v4.1.5 / v4.1.6 (18/12/2026) — Conversor `% vida`, ricochetes e `{f3cbe7b2}`
- Conversor `% vida` passou a copiar todos os atributos (`tgt*`) preservando unidade percentual; `ANTI_TANK_WHY` adicionado (Kayn voltou ao `antiTank`).
- Criado `ONE_V_ONE_BOUNCE_FACTOR` (ricochetes do Udyr = 1× em 1v1). Corrigido Bug #14 (Sett W).
- Tratado `{f3cbe7b2}` (`mSpellCalculationKey`, ex.: Ambessa Q). Raio-X passou a exibir `L6`, `bArm`, `bMR` e `tgt*`. Taric confirmado como não sub-parseado (só E causa dano).

### v4.1.3 / v4.1.4 (18/12/2026) — Correções estruturais do parser
- Corrigidos Bugs #12 (`evalPartFormula` + `{ee18a47b}`) e #13 (`mStat` explícito > nome). `listar_nos_desconhecidos.js` (v2) passou a incluir nós hasheados. Dr. Mundo e Udyr saíram do Top 10 de menor DPS; nenhum DPS passou de `230` (maior: Karthus `191.1`).

### v4.1.2 (18/12/2026) — Diagnóstico por JSON bruto
- Criados `dump_calc.js` e `listar_nos_desconhecidos.js` (v1). Raio-X passou a imprimir `flat` com 4 casas e flag `[%]`. Retratado erro de diagnóstico da Vayne W (e removido fallback redundante no `06`); corrigido Bug #11 (Dr. Mundo Q).

### v4.1 / v4.1.1 — Correção inicial de bugs & validador v4
- Corrigidos Bugs #1, #2, #3, #4, #6, #7, #8 (parcial), #9 e #10. `diagnosticar_kit.js` consolidado em `validar_simulador.js --kit`. Placar subiu de `11/14` para `12/14` (`0` campeões sem dano).

### v4.0 — Motor 100% API
- Remoção total das tabelas manuais de campeões/itens (`CHAMPION_COMBAT_OVERRIDES`, `SPELL_MULTI_HIT_FIX`, `ITEM_PASSIVE_SPECS`, `CHANNELED_ULT_CHAMPS`, `ENCHANTER_CHAMPS`, `KIT_MECHANICS_HOOKS`, `AOE_CC_PROFILES` fixo e IDs hardcoded). Criados `reconcileChampionApiKit`, `parseExtendedItemStats` (XML + orçamento de ouro) e `getChampionCombatProfile`.
