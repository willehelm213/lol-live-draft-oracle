# ROADMAP — estado atual e pendências

> Arquivo curto de propósito: é ele que se atualiza a cada rodada (barato de ler e de enviar). O histórico detalhado fica em [CHANGELOG.md](./CHANGELOG.md). As seções "Estado Atual", "Próximos Alvos" e "Checklist Ativo" do [README.md](./README.md) ficam **supersedidas por este arquivo** a partir da `v4.1.17`.

## Estado (v4.1.17 — 19/12/2026)

| Métrica | Status |
| --- | --- |
| Campeões sem dano no `.bin` | `0 / 173` |
| `teste_passivas.js` | `17 / 17` |
| Matchups clássicos | `11 / 14` (alertas: Darius x Vayne `71%`, Darius x Caitlyn `53%`, Singed x Darius `20%`) |
| Cache `oracle_precalc.json` | gerado na `v4.1.15`; **precisa ser regerado** com o patch `patches/v4.1.17.patch` |

**Aplicar o patch (uma vez):** `git pull` → `git apply patches/v4.1.17.patch` → `git rm patches/v4.1.17.patch` → `node precalcular_offline.js` (completo) → enviar `cache/relatorio_patch.md`.

## Resolvido na v4.1.17 (ver CHANGELOG)

- **Pistola Laminar Hextec nos spikes:** o item do spike agora é o de maior **ganho absoluto** (antes: maior ganho por 1.000g, que premiava o item completo mais barato). Mesmo assim ela segue a melhor escolha de MissFortune, Shyvana e TwistedFate: **não é só artefato de normalização** (ver análise no CHANGELOG).
- **Build 100% tanque de lutadores (Garen):** lutadores passam a ponderar DPS (`win1v1 × 0.72 + ganho de DPS × 0.14`). Garen: `Quebrapassos + Rancor de Serylda + Sedenta por Sangue` (antes `Warmog + Jak'Sho + Coração de Aço`).
- **Ferramenta nova:** `node precalcular_offline.js --builds Garen,Jax,Darius` (otimiza só esses campeões em ~30s, imprime builds e spike, não grava cache).

## Próximos alvos (por impacto)

1. **Medir o efeito no Nash/ranking** com o pré-cálculo completo (Jax `96,64%` TOP, Akali `81%` MID, Karthus+Fiddlesticks `87%` JNG, Morgana+Soraka `87%` SUP). Jax não tem bug de parse (AS: `5% + 1,5%` por faixa → `12,5%`/acúmulo no Nv.16, `~100%` com 8 acúmulos, teto `120%`); a vantagem vinha em parte do Garen/tanques sem dano.
2. **Valor do omnivamp e do AP para campeões de AD** (`parseExtendedItemStats`, `omnivampPct * 40`): a Pistola entrega `90 AP + 45 AD + 15% vampirismo universal` por `2500g` na API; verificar se MissFortune/Shyvana recebem crédito de AP além do que o kit escala.
3. **Passiva do R do Jax** (`todo 3º ataque em 2,5s`, `nthHit=0`): não modelada (subestima o Jax).
4. **Mordekaiser (AP) com itens AD** (`Gume do Infinito + Faca de Statikk`): classificação por `primary = Fighter` ignora o dano AP do kit; revisar `isPureAp`/`isApPrimary`.
5. **Bot Lane 2v2:** colunas `vs Engage / Poke / Peel` iguais (`65/65/65`); revisar pesos em `08_simulador_team_fight.js` e definir faixa esperada por linha.
6. **Passivas de dano ainda sem destino (135 campeões):** Talon, Vex, Volibear, Gwen, Nocturne, Kaisa, Orianna, Sylas, Mordekaiser, Seraphine — por texto/estrutura, nunca por nome.
7. **Manutenção:** `isEngage` (61), `Gnar HP 917`, tetos `0.25`/`0.28`, `{9e9e2e5c}` (Elise R), limiar `Menor DPS < 105`, consolidar `inspecionar_api.js` em `validar_simulador.js`.

## Checklist

- [ ] Aplicar `patches/v4.1.17.patch` e regerar `oracle_precalc.json` / `relatorio_patch.md`
- [ ] Comparar Nash/Top Bans/Spikes antes × depois do patch
- [ ] Itens 2 a 5 acima
- [ ] Considerar ignorar no git `cache/oracle_precalc.json` e `cache/offline_16.24/` (56 MB versionados; cada regeração gera diff enorme)
