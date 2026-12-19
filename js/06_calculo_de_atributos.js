/**
     * ============================================================================
     * 6. CÁLCULO MATEMÁTICO DE ATRIBUTOS E SIMULADOR TICK-A-TICK — 100% API (v4.0)
     * ZERO nomes de campeões chumbados | ZERO IDs de itens chumbados
     * Executa diretamente as fórmulas AST do .bin.json + dynDesc + XML dos itens.
     * ============================================================================
     */
    function calcStatAtLevel(base, perLevel, level) {
      if (level <= 1) return base;
      return base + perLevel * (level - 1) * (0.7025 + 0.0175 * (level - 1));
    }

    function evaluatePlayerPower(player, overrideLevel = null) {
      const champ = HUD_STATE.championsByKey[player.champKey] || Object.values(HUD_STATE.championsByKey)[0];
      if (!champ) return { totalScore: 100, ehp: 1000, dps: 100, burst: 150, ccScore: 2, itemGold: 0 };

      const s = champ.stats;
      const lvl = overrideLevel || player.level || 1;
      const tags = champ.tags || ['Fighter'];

      let binKit = HUD_STATE.champBinsByKey[champ.id] || null;
      const cdragonKit = HUD_STATE.cdragonChampsByKey[champ.id] || null;
      if (binKit && cdragonKit && !binKit.reconciled && typeof reconcileChampionApiKit === 'function') {
        binKit = reconcileChampionApiKit(champ.id);
      }
      const kitHook = KIT_MECHANICS_HOOKS[champ.id] || null;
      const passiveMeta = binKit?.passiveMeta || null;
      const combatProfile = (typeof getChampionCombatProfile === 'function')
        ? getChampionCombatProfile(champ, binKit, cdragonKit)
        : { aaUptime: 0.68, gapClose: 4.5, peelKite: 4.5, effectiveCombatRange: s.attackrange || 175, clearSpeed: 5, waveclear: 5, lowEconUtility: 4, isEnchanter: false };

      // Crescimento de AD real lido do .bin (damagePerLevelModifiable) -> fallback DDragon
      const effAdPerLvl = (binKit && typeof binKit.adPerLevel === 'number')
        ? binKit.adPerLevel
        : (s.attackdamageperlevel || 0);

      const baseHp = calcStatAtLevel(s.hp, s.hpperlevel, lvl);
      const baseArmor = calcStatAtLevel(s.armor, s.armorperlevel, lvl);
      const baseMr = calcStatAtLevel(s.spellblock, s.spellblockperlevel, lvl);
      const baseAd = calcStatAtLevel(s.attackdamage, effAdPerLvl, lvl);
      const baseMana = calcStatAtLevel(s.mp || 0, s.mpperlevel || 0, lvl);
      const bonusAsLvl = s.attackspeedperlevel * (lvl - 1) * (0.7025 + 0.0175 * (lvl - 1));

      let itemHp = 0, itemArmor = 0, itemMr = 0, itemAd = 0, itemAp = 0, itemAs = 0, itemCrit = 0, itemMana = 0, itemGold = 0;
      let itemFlatMs = 0, itemPctMs = 0;
      let itemAh = 0, itemLethality = 0, itemArmorPenPct = 0, itemMagicPenFlat = 0, itemMagicPenPct = 0;
      let itemCritDmgPct = 0, itemSustainPct = 0, itemTenacityPct = 0, healShieldPowerPct = 0;
      let apMultPct = 0;
      let hasGrievousItem = false;
      let enemyAsSlowMult = 1.0, enemyCritDmgMult = 1.0, enemyAaDmgMult = 1.0;
      let hasSpellShield = false, hasZhonya = false;

      const itemExts = [];
      const itemIdSet = new Set();

      (player.items || []).forEach(id => {
        if (!id || !HUD_STATE.itemsById[id]) return;
        const idStr = String(id);
        itemIdSet.add(idStr);
        const it = HUD_STATE.itemsById[idStr];
        const st = it.stats || {};
        const ext = it._parsedStats || (it._parsedStats = parseExtendedItemStats(it));

        itemGold += it.gold?.total || 0;
        itemHp += st.FlatHPPoolMod || 0;
        itemArmor += st.FlatArmorMod || 0;
        itemMr += st.FlatSpellBlockMod || 0;
        itemAd += st.FlatPhysicalDamageMod || 0;
        itemAp += st.FlatMagicDamageMod || 0;
        itemMana += st.FlatMPPoolMod || 0;
        itemAs += (st.PercentAttackSpeedMod || 0) * 100;
        itemCrit += (st.FlatCritChanceMod || 0) * 100;
        itemFlatMs = Math.max(itemFlatMs, st.FlatMovementSpeedMod || 0);
        itemPctMs += st.PercentMovementSpeedMod || 0;

        itemAh += ext.abilityHaste || 0;
        itemLethality += ext.lethality || 0;
        itemArmorPenPct = Math.max(itemArmorPenPct, ext.armorPenPct || 0);
        itemMagicPenFlat += ext.magicPenFlat || 0;
        itemMagicPenPct = Math.max(itemMagicPenPct, ext.magicPenPct || 0);
        itemCritDmgPct = Math.max(itemCritDmgPct, ext.critDmgPct || 0);
        itemSustainPct += Math.max((st.PercentLifeStealMod || 0) * 100, ext.lifestealPct || 0) + (ext.omnivampPct || 0);
        itemTenacityPct = Math.max(itemTenacityPct, ext.tenacityPct || 0);
        healShieldPowerPct += ext.healShieldPowerPct || 0;
        apMultPct = Math.max(apMultPct, ext.apMultPct || 0);

        if (ext.hasGrievous) {
          hasGrievousItem = true;
          GRIEVOUS_WOUNDS_ITEMS.add(idStr);
        }
        if (ext.enemyAsSlowPct > 0) enemyAsSlowMult = Math.min(enemyAsSlowMult, 1 - ext.enemyAsSlowPct / 100);
        if (ext.critDmgRedPct > 0) enemyCritDmgMult = Math.min(enemyCritDmgMult, 1 - ext.critDmgRedPct / 100);
        if (ext.aaDmgRedPct > 0) enemyAaDmgMult = Math.min(enemyAaDmgMult, 1 - ext.aaDmgRedPct / 100);
        if (ext.hasSpellShield) hasSpellShield = true;
        if (ext.hasStasis) hasZhonya = true;

        itemExts.push({ id: idStr, gold: it.gold?.total || 0, stats: st, ext });
      });

      // Sub-runas & Fragmentos de Atributo reais
      const perkIds = Array.isArray(player.perkIds) ? player.perkIds : [];
      const hasBonePlating = Boolean(player.hasBonePlating || perkIds.includes(8473));
      const hasCoupDeGrace = perkIds.includes(8014);
      const hasCutDown = perkIds.includes(8017);
      let shardHp = 65;
      if (perkIds.length > 1) {
        shardHp = 0;
        perkIds.forEach(pid => {
          if (pid === 5001) shardHp += 65;
          else if (pid === 5011) shardHp += 10 + ((Math.min(18, lvl) - 1) / 17) * 170;
          else if (pid === 5005) itemAs += 10;
          else if (pid === 5007) itemAh += 8;
          else if (pid === 5010) itemPctMs += 0.02;
          else if (pid === 5008) {
            if (itemAp > itemAd) itemAp += 9;
            else itemAd += 5.4;
          }
          else if (pid === 9104) itemAs += 3 + Math.min(1, (lvl - 1) / 11) * 15;
          else if (pid === 9105) itemAh += Math.min(1, (lvl - 1) / 11) * 15;
        });
        if (shardHp === 0) shardHp = 65;
      }

      // Penetração de Armadura passiva lida do .bin (ex: Darius E, Pantheon R)
      if (binKit?.passiveArmorPenRanks) {
        const secRankIdx = lvl >= 13 ? 4 : lvl >= 12 ? 3 : lvl >= 10 ? 2 : lvl >= 8 ? 1 : 0;
        const innatePen = binKit.passiveArmorPenRanks[secRankIdx] || 0;
        itemArmorPenPct = (1 - (1 - itemArmorPenPct / 100) * (1 - innatePen / 100)) * 100;
      }

      // Stacks infinitos detectados dinamicamente pela API (ex: RHealthPerStack no .bin)
      const resolveStacksForLevel = (targetLvl, allowManual = false) => {
        if (!kitHook || kitHook.type !== 'infiniteStack') return 0;
        if (allowManual && player.customStacks != null) return Math.max(0, Number(player.customStacks));
        if (allowManual && player.autoStacks != null) return Math.max(0, Number(player.autoStacks));
        const minL = kitHook.minStackLvl || 1;
        if (targetLvl < minL) return 0;
        const gameMin = (HUD_STATE.currentMatch?.gameLengthSec || 0) / 60;
        if (allowManual && gameMin >= 1.5) {
          const effMin = minL >= 6 ? Math.max(0, gameMin - 6.0) : gameMin;
          return Math.round(effMin * kitHook.perMin);
        }
        return Math.round(Math.max(0, targetLvl - minL) * kitHook.perLvlFallback);
      };
      const stacksCount = resolveStacksForLevel(lvl, !overrideLevel);

      // HP extra de passiva (ex: SkaarlHealth no .bin do Kled) + HP por stack infinito lido do .bin
      let passiveExtraHp = 0;
      if (passiveMeta?.extraHpFormula) {
        passiveExtraHp += evalApiFormula(passiveMeta.extraHpFormula, 0, { lvl }, null, 0);
      }
      if (kitHook?.hpPerStackRanks && stacksCount > 0) {
        const uIdx = lvl >= 16 ? 2 : lvl >= 11 ? 1 : 0;
        passiveExtraHp += stacksCount * (kitHook.hpPerStackRanks[uIdx] || kitHook.hpPerStackRanks[0] || 0);
      }

      // Bônus de AD base em itens de Salva-Vidas baseados em AD Base (detectado via XML de passiva sem ID)
      const totalAp = itemAp * (1 + apMultPct / 100);
      const bonusHp = itemHp + shardHp + passiveExtraHp;
      const bonusArmor = itemArmor;
      const bonusMr = itemMr;
      const bonusAd = itemAd;
      const totalHp = baseHp + bonusHp;
      const totalArmor = baseArmor + bonusArmor;
      const totalMr = baseMr + bonusMr;
      const totalAd = baseAd + bonusAd;
      const totalMana = baseMana + itemMana;

      const range = s.attackrange || 175;
      const isRanged = range >= 300;
      const moveSpeed = Math.round(((s.movespeed || 335) + itemFlatMs) * (1 + itemPctMs));

      // Fórmula oficial de Attack Speed usando attackSpeedRatioModifiable real do .bin (0 p/ Jhin, 0.40 p/ Senna, etc.!)
      const baseAs = s.attackspeed || 0.625;
      let totalBonusAsPct = bonusAsLvl + itemAs;
      if (player.lavender != null && !overrideLevel) {
        totalBonusAsPct += player.lavender * (0.28 + 0.82 * Math.min(1, Math.max(0, (lvl - 1) / 17)));
      }
      const asRatio = (binKit && typeof binKit.asRatio === 'number') ? binKit.asRatio : baseAs;
      const rawAs = baseAs + asRatio * (totalBonusAsPct / 100);
      const realAs = Math.min(3.0, Math.max(0.4, rawAs));
      const asCapped = rawAs > 3.0;

      // Dano Crítico base Temporada 16 = 200% (+1.0x) + bônus de itens (lido do XML)
      const critBonusMult = 1.0 + (itemCritDmgPct / 100);

      const sustainEhpMult = 1 + Math.min(0.24, (itemSustainPct / 100) * 0.60) + Math.min(0.08, (itemTenacityPct / 100) * 0.25);
      const avgEhp = (((totalHp * (1 + totalArmor / 100)) + (totalHp * (1 + totalMr / 100))) / 2) * sustainEhpMult;

      const keystone = KEYSTONE_DATA[player.keystoneId] || KEYSTONE_DATA[8010];
      const sp1 = SPELL_DATA[player.spell1Id] || SPELL_DATA[4];
      const sp2 = SPELL_DATA[player.spell2Id] || SPELL_DATA[14];
      const hasIgnite = player.spell1Id === 14 || player.spell2Id === 14;
      const hasKitGrievous = (binKit?.spells || []).some((sp, idx) => sp?.appliesGrievous && (idx < 3 || lvl >= 6));
      const hasGrievousWounds = hasGrievousItem || hasIgnite || hasKitGrievous;

      // Perfil de dano derivado das tags + fórmulas reais de dano no .bin
      const prof = getChampTacticalProfile(champ);
      let magicSlots = 0, physSlots = 0;
      (binKit?.spells || []).forEach(sp => {
        (sp?.damageInstances || []).forEach(di => {
          if (di.dmgKind === 'magic') magicSlots++;
          else if (di.dmgKind === 'phys') physSlots++;
        });
      });
      const isMagicUser = totalAp > bonusAd + 15 || (magicSlots > physSlots && !tags.includes('Marksman')) || prof.dmgType.includes('AP');
      const magicShare = (magicSlots + physSlots) > 0
        ? Math.min(0.92, Math.max(0.08, (magicSlots / (magicSlots + physSlots)) * (isMagicUser ? 1.0 : 0.65)))
        : (isMagicUser ? (tags.includes('Mage') ? 0.85 : 0.68) : (totalAp >= 40 ? 0.28 : 0.12));
      const physShare = 1 - magicShare;

      // CC Realista derivado do .bin + CDragon (ponderado por hitReliability e sobreposição decrescente)
      const ccPieces = [];
      let dodgeSec = 0;
      let aoeDrPct = 0;
      let shieldFacingDrPct = 0;
      for (let i = 0; i < 4; i++) {
        const bSp = binKit?.spells?.[i];
        const cSp = cdragonKit?.parsedSpells?.[i];
        const isUlt = i === 3;
        if (isUlt && lvl < 6) continue;
        const rIdx = isUlt ? (lvl >= 16 ? 2 : lvl >= 11 ? 1 : 0) : Math.min(4, Math.max(0, Math.floor((lvl - 1) / 2)));
        const rawSec = Math.max(bSp?.hardCcSec?.[rIdx] || 0, cSp?.hardCcSec?.[rIdx] || 0);
        if (rawSec > 0) {
          const rel = bSp?.hitReliability ?? 0.82;
          ccPieces.push(rawSec * rel);
        }
        if (bSp?.dodgeSec > 0) dodgeSec = Math.max(dodgeSec, bSp.dodgeSec);
        if (bSp?.aoeDrPct > 0) aoeDrPct = Math.max(aoeDrPct, bSp.aoeDrPct);
        if (bSp?.shieldFacingDrPct) shieldFacingDrPct = Math.max(shieldFacingDrPct, bSp.shieldFacingDrPct[rIdx] || 0);
      }
      ccPieces.sort((a, b) => b - a);
      const kitCcSec = Number(Math.min(2.35, (ccPieces[0] || 0) + (ccPieces[1] || 0) * 0.50 + (ccPieces[2] || 0) * 0.25).toFixed(2));
      const hasHardCc = kitCcSec >= 0.40 || tags.includes('Tank') || AOE_ENGAGE_CHAMPS.has(champ.id);

      const skillBaseDmg = (50 + lvl * 24) * (tags.includes('Mage') || tags.includes('Assassin') ? 1.25 : 1.0);
      const baseSpellCd = Math.max(1.8, 4.4 * (100 / (100 + itemAh)));

      const baseProfile = {
        champ,
        binKit,
        cdragonKit,
        kitHook,
        passiveMeta,
        combatProfile,
        stacksCount,
        lvl,
        tags,
        assignedRole: player.assignedRole || 'MID',
        range,
        isRanged,
        moveSpeed,
        baseAs,
        asRatio,
        totalBonusAsPct,
        rawAs,
        realAs,
        asCapped,
        baseHp,
        bonusHp,
        totalHp,
        baseArmor,
        bonusArmor,
        totalArmor,
        baseMr,
        bonusMr,
        totalMr,
        baseAd,
        bonusAd,
        totalAd,
        totalAp,
        totalMana,
        itemCrit,
        critBonusMult,
        itemAh,
        itemLethality,
        itemArmorPenPct,
        itemMagicPenFlat,
        itemMagicPenPct,
        itemSustainPct,
        itemTenacityPct,
        healShieldPowerPct,
        sustainEhpMult,
        skillBaseDmg,
        baseSpellCd,
        isMagicUser,
        physShare,
        magicShare,
        hasHardCc,
        kitCcSec,
        dodgeSec,
        aoeDrPct,
        shieldFacingDrPct,
        hasGrievousWounds,
        hasGrievousItem,
        hasIgnite,
        itemIds: [...itemIdSet],
        itemExts,
        enemyAsSlowMult,
        enemyCritDmgMult,
        enemyAaDmgMult,
        hasSpellShield,
        hasZhonya,
        hasBonePlating,
        hasCoupDeGrace,
        hasCutDown,
        itemGold,
        keystoneId: player.keystoneId || 8010,
        keystone,
        sp1,
        sp2,
        kills: player.kills || 0,
        deaths: player.deaths || 0,
        assists: player.assists || 0
      };

      const refTarget = createBenchmarkTarget(lvl);
      const simNow = simulateCombatWindow(baseProfile, refTarget, baseProfile.keystoneId, 6.0);
      const dps = simNow.totalDmg / 6.0;
      const burst = simNow.burst3s;
      const ehp = avgEhp + simNow.ehpGained;

      const ccScore = Number((Math.max(0.5, kitCcSec > 0 ? kitCcSec * 2.8 : (hasHardCc ? 2.6 : 0.8)) + (AOE_ENGAGE_CHAMPS.has(champ.id) ? 2.0 : 0)).toFixed(2));
      const utilityBonus = combatProfile.isEnchanter ? (110 + lvl * 16 + totalAp * 0.45 + simNow.allyEhpGained * 0.4) : (simNow.allyEhpGained * 0.35);

      const kdaBonus = 1 + ((baseProfile.kills - baseProfile.deaths) * 0.025) + (baseProfile.assists * 0.008);
      const currentCombatScore = ((ehp * 0.34) + (dps * 2.4) + (burst * 0.72) + (ccScore * 42) + utilityBonus) * Math.max(0.75, kdaBonus);

      // Curva temporal Early/Mid/Late derivada das mesmas fórmulas AST da API
      const evalPhasePower = (phaseLvl, itemScale) => {
        const pStacks = resolveStacksForLevel(phaseLvl, false);
        let pExtraHp = 0;
        if (passiveMeta?.extraHpFormula) pExtraHp += evalApiFormula(passiveMeta.extraHpFormula, 0, { lvl: phaseLvl }, null, 0);
        if (kitHook?.hpPerStackRanks && pStacks > 0) {
          const uIdx = phaseLvl >= 16 ? 2 : phaseLvl >= 11 ? 1 : 0;
          pExtraHp += pStacks * (kitHook.hpPerStackRanks[uIdx] || kitHook.hpPerStackRanks[0] || 0);
        }
        const pBaseHp = calcStatAtLevel(s.hp, s.hpperlevel, phaseLvl);
        const pHp = pBaseHp + 65 + pExtraHp + (itemScale * (tags.includes('Tank') ? 1400 : tags.includes('Fighter') ? 800 : 220));
        const pBaseArm = calcStatAtLevel(s.armor, s.armorperlevel, phaseLvl);
        const pArmor = pBaseArm + (itemScale * (tags.includes('Tank') ? 120 : 30));
        const pBaseMr = calcStatAtLevel(s.spellblock, s.spellblockperlevel, phaseLvl);
        const pMr = pBaseMr + (itemScale * (tags.includes('Tank') ? 80 : 20));
        const pBaseAd = calcStatAtLevel(s.attackdamage, effAdPerLvl, phaseLvl);
        const pAd = pBaseAd + (itemScale * (isMagicUser ? 0 : (tags.includes('Marksman') || tags.includes('Assassin') ? 190 : 130)));
        const pAp = itemScale * (isMagicUser ? (tags.includes('Mage') ? 420 : 220) : 0);
        const pAsPct = s.attackspeedperlevel * (phaseLvl - 1) * (0.7025 + 0.0175 * (phaseLvl - 1)) + (itemScale * (tags.includes('Marksman') ? 90 : tags.includes('Fighter') ? 30 : 0));
        const pCrit = Math.min(100, itemScale * (tags.includes('Marksman') ? 75 : 0));
        const pRealAs = Math.min(3.0, Math.max(0.4, baseAs + asRatio * (pAsPct / 100)));

        const phaseProf = {
          ...baseProfile,
          lvl: phaseLvl,
          stacksCount: pStacks,
          baseHp: pBaseHp,
          totalHp: pHp,
          bonusHp: Math.max(65, pHp - pBaseHp),
          baseArmor: pBaseArm,
          totalArmor: pArmor,
          bonusArmor: Math.max(0, pArmor - pBaseArm),
          baseMr: pBaseMr,
          totalMr: pMr,
          bonusMr: Math.max(0, pMr - pBaseMr),
          baseAd: pBaseAd,
          totalAd: pAd,
          bonusAd: Math.max(0, pAd - pBaseAd),
          totalAp: pAp,
          totalBonusAsPct: pAsPct,
          realAs: pRealAs,
          itemCrit: pCrit,
          critBonusMult: pCrit >= 50 ? 1.30 : 1.0,
          itemAh: itemScale * (isMagicUser ? 45 : 28),
          baseSpellCd: Math.max(1.8, 4.4 * (100 / (100 + itemScale * (isMagicUser ? 45 : 28)))),
          skillBaseDmg: (50 + phaseLvl * 24) * (tags.includes('Mage') || tags.includes('Assassin') ? 1.25 : 1.0)
        };
        const pSim = simulateCombatWindow(phaseProf, createBenchmarkTarget(phaseLvl), baseProfile.keystoneId, 6.0);
        const pEhp = (((pHp * (1 + pArmor / 100)) + (pHp * (1 + pMr / 100))) / 2) + pSim.ehpGained;
        return (pEhp * 0.34) + ((pSim.totalDmg / 6.0) * 2.4) + (pSim.burst3s * 0.72) + (ccScore * 42) + utilityBonus;
      };

      const lateLvl = baseProfile.assignedRole === 'TOP' ? 20 : 18;

      return {
        ...baseProfile,
        ehp,
        dps,
        burst,
        ccScore,
        simNow,
        earlyScore: overrideLevel ? currentCombatScore : evalPhasePower(3, 0.08),
        midScore: overrideLevel ? currentCombatScore : evalPhasePower(11, 0.48),
        lateScore: overrideLevel ? currentCombatScore : evalPhasePower(lateLvl, 1.0),
        totalScore: currentCombatScore
      };
    }

    function createBenchmarkTarget(lvl) {
      const hp = 680 + (lvl - 1) * 115;
      const armor = 36 + (lvl - 1) * 4.8;
      const mr = 32 + (lvl - 1) * 2.1;
      return {
        totalHp: hp,
        totalArmor: armor,
        totalMr: mr,
        range: 350,
        moveSpeed: 345,
        realAs: 0.75 + (lvl - 1) * 0.025,
        incomingDpsEst: 85 + lvl * 24,
        isMultiTargetContext: false,
        combatProfile: { aaUptime: 0.65, gapClose: 4.5, peelKite: 5.0, effectiveCombatRange: 500 }
      };
    }

    /**
     * ============================================================================
     * SIMULADOR DISCRETO TICK-A-TICK (dt = 0.05s) — MOTOR 100% API (v4.0)
     * Executa:
     *  - Fórmulas AST reconciliadas (.bin × dynDesc) de Passiva + Q/W/E/R
     *  - Recasts sequenciais com ramp, empowered attacks, toggle DoTs e canalizações
     *  - Buffs reais de combate lidos do .bin (AD%, Cura%, ARM/MR, Stats R, Dodge E)
     *  - Passivas de itens lidas do XML da API (sem IDs chumbados!)
     *  - As 17 Keystones com fórmulas exatas + kiting contínuo + stun no relógio real
     * ============================================================================
     */
    function simulateCombatWindow(att, def, keystoneId, durationSec = 6.0, opts = {}) {
      const dt = 0.05;
      const lvl = Math.max(1, Math.min(20, att.lvl || 1));
      const lvlFrac = Math.min(1, (lvl - 1) / 17);
      const lerp = (minV, maxV) => minV + (maxV - minV) * lvlFrac;
      const isRanged = att.isRanged;
      const stacksCount = att.stacksCount || 0;
      const mainRankIdx = Math.min(4, Math.floor((lvl - 1) / 2));
      const ultRankIdx = lvl >= 16 ? 2 : lvl >= 11 ? 1 : 0;

      const attProfile = att.combatProfile || { aaUptime: 0.68, gapClose: 4.5, peelKite: 4.5, effectiveCombatRange: att.range || 175, isEnchanter: false };
      const defProfile = def.combatProfile || { aaUptime: 0.65, gapClose: 4.5, peelKite: 5.0, effectiveCombatRange: def.range || 350, isEnchanter: false };
      const passiveMeta = att.passiveMeta || att.binKit?.passiveMeta || null;
      const itemExts = Array.isArray(att.itemExts) ? att.itemExts : [];

      // Modificadores defensivos vindos dos itens/skills do DEFENSOR (Coração Congelado, Randuin, Galvanizadas, Escudo de Feitiço, Dodge E)
      const defAsSlowMult = def.enemyAsSlowMult || 1.0;
      const defCritDmgMult = def.enemyCritDmgMult || 1.0;
      const defAaDmgMult = def.enemyAaDmgMult || 1.0;
      const defAoeDrMult = def.aoeDrPct > 0 ? Math.max(0.65, 1 - (def.aoeDrPct / 100) * 0.45) : 1.0;
      let defSpellShieldUp = Boolean(def.hasSpellShield);

      // Esquiva de ataques básicos do defensor (lido do .bin: DodgeDuration, ex: Jax E = 2s!)
      const defDodgeSec = Math.min(2.2, Number(def.dodgeSec || 0));
      const defDodgeStart = defDodgeSec > 0 ? 0.50 : -1;
      const defDodgeEnd = defDodgeSec > 0 ? (defDodgeStart + defDodgeSec) : -1;

      // Mitigação dinâmica (suporta quebra de armadura de itens como Cutelo Negro lida do XML!)
      let cleaverStacks = 0;
      let cleaverPerStack = 0;
      let cleaverMaxStacks = 0;
      for (const it of itemExts) {
        if (it.ext.armorShredPct > 0) {
          cleaverPerStack = Math.max(cleaverPerStack, it.ext.armorShredPct / 100);
          cleaverMaxStacks = Math.max(cleaverMaxStacks, it.ext.armorShredMaxStacks || 5);
        }
      }

      let effArmor = 0, effMr = 0, physMit = 1, magicMit = 1, adaptiveMit = 1, avgSkillMit = 1;
      const recalcMitigations = () => {
        const shredMult = 1 - Math.min(0.45, cleaverStacks * cleaverPerStack);
        effArmor = Math.max(0, (def.totalArmor * shredMult) * (1 - (att.itemArmorPenPct || 0) / 100) - (att.itemLethality || 0));
        effMr = Math.max(0, def.totalMr * (1 - (att.itemMagicPenPct || 0) / 100) - (att.itemMagicPenFlat || 0));
        physMit = 100 / (100 + effArmor);
        magicMit = 100 / (100 + effMr);
        adaptiveMit = att.isMagicUser ? magicMit : physMit;
        avgSkillMit = att.physShare * physMit + att.magicShare * magicMit;
      };
      recalcMitigations();

      // Física contínua de alcance, mobilidade e kiting (100% derivada do perfil da API)
      const rangeDiff = (att.range || 175) - (def.range || 175);
      const effRangeDiff = (attProfile.effectiveCombatRange || att.range || 175) - (defProfile.effectiveCombatRange || def.range || 175);
      const msDiff = (att.moveSpeed || 335) - (def.moveSpeed || 335);
      const gapVsKite = (defProfile.peelKite || 5.0) - (attProfile.gapClose || 4.5);

      let kitingStartDelay = 0;
      let kitingUptimeMult = 1.0;
      let spellRangePenalty = 1.0;

      if (!opts.ignoreRange) {
        if (!isRanged && (def.range || 175) >= 425) {
          const rawDelay = ((Math.abs(rangeDiff) - 120) / Math.max(260, (att.moveSpeed || 335) * 1.15)) + Math.max(0, gapVsKite * 0.14) - Math.max(0, msDiff / 160);
          kitingStartDelay = Math.max(0.25, Math.min(2.25, rawDelay));
          const stickPenalty = Math.max(0, (Math.abs(rangeDiff) / 1400) + Math.max(0, gapVsKite * 0.048) - Math.max(0, (attProfile.gapClose - 6.0) * 0.045));
          kitingUptimeMult = Math.max(0.50, Math.min(1.0, 1.0 - stickPenalty));
          if (effRangeDiff <= -250 && attProfile.gapClose < 4.5) {
            spellRangePenalty = Math.max(0.76, 1.0 - Math.max(0, gapVsKite * 0.032));
          }
        } else if (rangeDiff <= -150) {
          kitingStartDelay = Math.max(0, Math.min(0.85, (Math.abs(rangeDiff) - 100) / Math.max(300, (att.moveSpeed || 335) * 1.6) + Math.max(0, gapVsKite * 0.06)));
          kitingUptimeMult = Math.max(0.74, 1.0 - Math.max(0, (Math.abs(rangeDiff) - 100) / 1600 + Math.max(0, gapVsKite * 0.02)));
        }
      }

      // Stun/CC recebido pelo atacante no relógio real de ações
      const attTenacityMult = 1 - Math.min(0.45, (att.itemTenacityPct || 0) / 100);
      const rawIncomingCc = Math.max(0, Number(opts.incomingCcSec || 0));
      const effIncomingCc = Math.min(2.1, rawIncomingCc * attTenacityMult);
      const stunStart = effIncomingCc > 0 ? Number(opts.incomingCcAt ?? Math.min(1.1, kitingStartDelay + 0.55)) : -1;
      const stunEnd = effIncomingCc > 0 ? (stunStart + effIncomingCc) : -1;
      let stunShiftApplied = false;

      const baseAaUptime = Math.max(0.16, Math.min(1.0, attProfile.aaUptime || 0.68));
      const effectiveAaUptime = Math.max(0.14, Math.min(1.0, baseAaUptime * kitingUptimeMult));

      // Estados dinâmicos da simulação
      let t = 0;
      let combatElapsed = 0;
      let nextAa = kitingStartDelay;
      let nextSpell = kitingStartDelay * 0.5;
      let aaCount = 0;
      let spellCasts = 0;
      let totalDmg = 0;
      let burst3s = 0;
      let runeBonusDmg = 0;
      let kitBonusDmg = 0;
      let itemPassiveDmg = 0;
      let trueDmgDealt = 0;
      let ehpGained = 0;
      let allyEhpGained = 0;
      let goldGained = 0;
      let executeTriggered = false;

      // Buffs dinâmicos de combate vindos das skills/passivas do próprio .bin!
      let passiveStacks = 0;
      let passiveLastStackAt = -1;
      let passiveBonusAd = 0;
      let passiveBonusAsPct = 0;
      let passiveOnHitReadyAt = 0;
      let passiveOnHitStacks = 0;
      let activeAdAmpMult = 1.0;
      let activeHealAmpMult = 1.0;
      let activeBonusAp = 0;
      let activeBonusArmor = 0;
      let activeBonusMr = 0;
      let activeSpellVampPct = 0;
      let kitSteroidAsPct = 0;
      let kitSteroidUntil = -1;

      // Estados das 17 Keystones
      let conqStacks = 0;
      let ltStacks = 0;
      let hobRemaining = keystoneId === 9923 ? 3 : 0;
      let ptaHits = 0;
      let ptaExposed = false;
      let electroHits = 0;
      let electroUsed = false;
      let dhUsed = false;
      let cometUsed = false;
      let nextAery = 0;
      let graspReadyAt = 0;
      let dftRemaining = 0;
      let dftBurnElapsed = 0;
      let fsActiveUntil = (keystoneId === 8369 && rangeDiff >= -50) ? 3.0 : -1;
      let aftershockActiveUntil = (keystoneId === 8439 && att.hasHardCc) ? 2.5 : -1;
      let aftershockExploded = false;
      let fleetUsed = false;
      let stormraiderUsed = false;
      let dmgInFirst3s = 0;
      let timeToMaxStacks = null;
      let maxStacksReached = 0;
      let extraMobilityUptime = 0;

      // Estados de Passivas de Itens (100% lidas do XML!)
      const spellbladeItem = itemExts.find(x => x.ext.hasSpellblade) || null;
      const onHitCurHpItem = itemExts.find(x => x.ext.hasOnHitCurrentHp) || null;
      const onHitThirdItem = itemExts.find(x => x.ext.hasOnHitThirdAttack) || null;
      const onHitGenericItems = itemExts.filter(x => x.ext.hasOnHitGeneric);
      const burnItems = itemExts.filter(x => x.ext.burnMaxHpPctSec > 0);
      const ampItem = itemExts.find(x => x.ext.combatDmgAmpMax > 0) || null;
      const spellBurstItem = itemExts.find(x => x.ext.hasSpellBurst) || null;
      const twoHitShieldItem = itemExts.find(x => x.ext.hasTwoHitShield) || null;
      const firstHitCritItem = itemExts.find(x => x.ext.hasFirstHitCritHeal) || null;
      const immolateItem = itemExts.find(x => x.ext.hasImmolate) || null;
      const thornsItem = itemExts.find(x => x.ext.hasThorns) || null;
      const activeAoeItem = itemExts.find(x => x.ext.hasActiveAoE) || null;
      const hasExecuteItem = itemExts.some(x => x.ext.hasExecuteLowHp);

      let spellbladePrimed = false;
      let spellbladeReadyAt = 0;
      let twoHitCount = 0;
      let twoHitReadyAt = 0;
      let firstHitCritUsed = false;
      let spellBurstReadyAt = 0;
      let activeAoeUsed = false;
      let burnRem = 0;

      // Thorns (Armadura de Espinhos) só dispara na cadência REAL de ataques básicos do defensor!
      const defAaRatePerSec = Math.max(0.15, (def.realAs || 0.85) * (defProfile.aaUptime ?? 0.65));
      const thornInterval = 1 / defAaRatePerSec;
      let nextThornAt = thornInterval;

      const healShieldMult = (1 + (att.healShieldPowerPct || 0) / 100);
      const baseHealMult = (def.hasGrievousWounds ? 0.60 : 1.0) * healShieldMult;
      const getCurHealMult = () => baseHealMult * activeHealAmpMult;
      const getCurShieldMult = () => healShieldMult;

      const defenderMaxHp = Math.max(1, def.totalHp);
      const enemyDpsEst = def.incomingDpsEst || (95 + lvl * 24);
      const estDhSouls = Math.max(0, Math.round((lvl - 1) * 0.85));
      const effCritBonusMult = (att.critBonusMult || 1.0) * defCritDmgMult;
      const critAvgMult = 1 + Math.min(1, (att.itemCrit || 0) / 100) * effCritBonusMult;

      // Escudos de passiva do campeão (lido do .bin: ex Rakan TotalShield)
      if (passiveMeta?.shieldFormula) {
        const pSh = evalApiFormula(passiveMeta.shieldFormula, 0, att, def, stacksCount) * getCurShieldMult();
        if (pSh > 5) ehpGained += pSh;
      }

      // Escudo / Sobrevivência de itens defensivos lidos do XML (Salva-Vidas, Estase, Solari/Redenção)
      for (const it of itemExts) {
        const bFactor = Math.max(0.65, Math.min(1.30, (it.ext.passiveGoldBudget || 450) / 600));
        if (it.ext.hasLifeline) {
          const scaleStat = (it.stats.FlatHPPoolMod || 0) >= 300
            ? (att.bonusHp * 0.55)
            : (it.stats.FlatMPPoolMod || 0) >= 400
              ? (att.totalMana * 0.22)
              : lerp(260, 520);
          const sh = Math.max(180, scaleStat * bFactor) * (isRanged ? 0.85 : 1.0) * getCurShieldMult();
          ehpGained += durationSec >= 4.0 ? sh * 0.80 : sh * 0.30;
        }
        if (it.ext.hasStasis) {
          ehpGained += enemyDpsEst * Math.min(1.8, durationSec * 0.22) * 0.68;
        }
        if (it.ext.hasAllyShieldOrHeal) {
          const val = lerp(180, 340) * getCurShieldMult();
          ehpGained += val * 0.70;
          if (opts.isMultiTarget) allyEhpGained += val * 2.0;
        }
      }

      // Guardião (8465) e Aprimoramento Glacial (8351)
      const hasNearbyAlly = Boolean(opts.isMultiTarget || att.assignedRole === 'SUP');
      if (keystoneId === 8465 && hasNearbyAlly) {
        const shield = (lerp(40, 150) + (0.20 * att.totalAp) + (0.06 * att.bonusHp)) * getCurShieldMult();
        ehpGained += shield;
        if (opts.isMultiTarget) allyEhpGained += shield;
      }
      if (keystoneId === 8351 && att.hasHardCc && opts.isMultiTarget) {
        allyEhpGained += (def.incomingDpsEst || (120 + lvl * 28)) * 3.5 * 0.15;
      }

      // Redução de dano direcional / escudos de skill (ex: Braum E ShieldFacingDRAmount lido do .bin)
      if (att.shieldFacingDrPct > 0) {
        const drFrac = Math.min(0.55, att.shieldFacingDrPct / 100);
        ehpGained += enemyDpsEst * Math.min(2.5, durationSec * 0.35) * drFrac * 0.65;
      }

      // Osso Revestido do defensor
      let bonePlatingTriggeredAt = -1;
      let bonePlatingCharges = def.hasBonePlating ? 3 : 0;
      const defLvlFrac = Math.min(1, ((def.lvl || lvl) - 1) / 17);
      const bonePlatingBlock = 30 + 30 * defLvlFrac;

      // Prepara os 4 slots Q/W/E/R reconciliados da API (100% genérico!)
      const activeSpells = [];
      const binSpells = att.binKit?.spells || [];
      const cdSpells = att.cdragonKit?.parsedSpells || [];
      let anyApiDamageSpell = false;
      const passiveUltOnHits = [];

      const getSkillRankIdx = (slotIdx) => {
        if (slotIdx === 3) return ultRankIdx;
        if (slotIdx === 0) return mainRankIdx;
        if (slotIdx === 2) return lvl >= 13 ? 4 : lvl >= 12 ? 3 : lvl >= 10 ? 2 : lvl >= 8 ? 1 : 0;
        return lvl >= 18 ? 4 : lvl >= 17 ? 3 : lvl >= 15 ? 2 : lvl >= 14 ? 1 : 0;
      };

      for (let idx = 0; idx < Math.min(4, binSpells.length); idx++) {
        const sp = binSpells[idx];
        const cSp = cdSpells[idx];
        if (!sp) continue;
        const isUlt = idx === 3;
        if (isUlt && lvl < 6) continue;
        if (!isUlt && lvl === 1 && idx > 0) continue;
        if (!isUlt && lvl === 2 && idx > 1) continue;

        const rIdx = getSkillRankIdx(idx);

        // Passiva permanente de spell vamp / omnivamp (ex: Aatrox E TotalEVamp lido do .bin!)
        if (sp.vampFormula) {
          const rawV = evalApiFormula(sp.vampFormula, rIdx, att, null, stacksCount);
          const vPct = rawV > 1 ? rawV : rawV * 100;
          activeSpellVampPct += Math.min(35, Math.max(0, vPct));
        }

        // Separa instâncias de dano passivo ao contato de Ultimate (ex: Jax R OnHitDamage a cada 3º AA)
        const castInstances = [];
        for (const di of (sp.damageInstances || [])) {
          if (sp.nthHitEvery >= 2) {
            // Passiva de N-ésimo ataque em slot sem CD (lido do dynDesc): dispara a cada N AAs, não por cooldown
            passiveUltOnHits.push({ formula: di.formula, dmgKind: di.dmgKind, rIdx, every: sp.nthHitEvery });
          } else if (isUlt && /onhit/i.test(di.rawName || '')) {
            passiveUltOnHits.push({ formula: di.formula, dmgKind: di.dmgKind, rIdx, every: 3 });
          } else {
            castInstances.push(di);
          }
        }

        const hasSlotEffect = castInstances.length > 0 || (sp.healFormulas?.length > 0) || (sp.shieldFormulas?.length > 0) ||
          (sp.resistBuffFormulas?.length > 0) || Boolean(sp.totalAdAmpRanks) || Boolean(sp.statBuffRanks) ||
          (sp.asSteroidPct?.some(v => v > 0)) || Boolean(cSp?.hasDamageTag);

        if (!hasSlotEffect) continue;
        if (castInstances.length > 0 || passiveUltOnHits.length > 0) anyApiDamageSpell = true;

        const rawCdVal = (sp.cds?.[rIdx] || cSp?.cds?.[rIdx] || (isUlt ? 90 : 8));
        const minCd = sp.isToggleDot ? 0.5 : (isUlt ? 20.0 : 1.2);
        const cdReal = Math.max(minCd, rawCdVal * (100 / (100 + (att.itemAh || 0))));

        // Se a habilidade tem múltiplos recasts com janela (ex: Aatrox Q1/Q2/Q3, Ahri R1/R2/R3), dispara em sequência real
        const isSequentialRecast = (sp.recastCount || 1) > 1 && Boolean(
          sp.dvObj?.qextensiontime || sp.dvObj?.rrecastwindow || sp.dvObj?.recastwindow || sp.dvObj?.rdashcooldown
        );
        const recastDelay = sp.dvObj?.rdashcooldown?.[0] || 0.95;

        activeSpells.push({
          sp,
          cSp,
          slotIdx: idx,
          isUlt,
          rIdx,
          cdReal,
          castInstances,
          needsSlotFallback: castInstances.length === 0 && passiveUltOnHits.length === 0 && Boolean(cSp?.hasDamageTag),
          isSequentialRecast,
          recastDelay: Math.max(0.55, Math.min(1.5, recastDelay)),
          recastsLeft: 0,
          recastIndex: 0,
          empCharges: 0,
          empTotal: sp.empoweredAttackCount || 0,
          nextCast: sp.isToggleDot ? kitingStartDelay : (kitingStartDelay * (isUlt ? 0.80 : 0.45) + (isUlt ? 1.05 : idx * 0.30))
        });
      }

      const useGenericSpellLoop = activeSpells.length === 0 && !anyApiDamageSpell && !passiveMeta?.onHitFormula;

      // Pós-choque (8439)
      if (keystoneId === 8439 && aftershockActiveUntil > 0) {
        const capRes = lerp(80, 150);
        const addArmor = Math.min(capRes, 45 + 0.75 * att.bonusArmor);
        const addMr = Math.min(capRes, 45 + 0.75 * att.bonusMr);
        const oldMit = ((100 / (100 + att.totalArmor)) + (100 / (100 + att.totalMr))) / 2;
        const newMit = ((100 / (100 + att.totalArmor + addArmor)) + (100 / (100 + att.totalMr + addMr))) / 2;
        const exposureSec = Math.min(2.5, durationSec) * (isRanged ? 0.35 : 0.72);
        ehpGained += enemyDpsEst * exposureSec * Math.max(0, oldMit - newMit);
      }

      const addDamage = (rawPostMit, isFromRune = false, triggersHitPlate = false, isTrueDmg = false, isKitHookDmg = false, isFromItemPassive = false, isAoeSource = false) => {
        if (rawPostMit <= 0) return 0;
        let finalDmg = rawPostMit;
        let extraRune = isFromRune ? rawPostMit : 0;

        // Redução de dano AoE do defensor (ex: Jax E AoEDamageReduction = 25%)
        if (isAoeSource && !isTrueDmg && defAoeDrMult < 1.0) {
          finalDmg *= defAoeDrMult;
        }

        // Amplificação de dano em combate lida do XML dos itens (Liandry/Criafendas)
        if (!isFromRune && !isTrueDmg && ampItem) {
          const ampFrac = Math.min(ampItem.ext.combatDmgAmpMax, combatElapsed * (ampItem.ext.combatDmgAmpPerSec || 0.02));
          finalDmg *= (1 + ampFrac);
        }

        const curEnemyHpFrac = Math.max(0, 1 - (totalDmg / defenderMaxHp));
        if (!isFromRune && !isTrueDmg && att.hasCutDown && curEnemyHpFrac > 0.60) finalDmg *= 1.08;
        if (!isFromRune && !isTrueDmg && att.hasCoupDeGrace && curEnemyHpFrac < 0.40) finalDmg *= 1.08;

        if (triggersHitPlate && def.hasBonePlating) {
          if (bonePlatingTriggeredAt < 0) {
            bonePlatingTriggeredAt = t;
          } else if (bonePlatingCharges > 0 && (t - bonePlatingTriggeredAt) <= 1.5) {
            finalDmg = Math.max(0, finalDmg - bonePlatingBlock);
            bonePlatingCharges--;
          }
        }

        if (ptaExposed && !isFromRune && !isTrueDmg) {
          const amp = finalDmg * 0.08;
          finalDmg += amp;
          extraRune += amp;
        }
        if (keystoneId === 8369 && t <= fsActiveUntil && !isFromRune) {
          const fsBonus = finalDmg * 0.07;
          finalDmg += fsBonus;
          extraRune += fsBonus;
          goldGained += fsBonus * (isRanged ? 0.35 : 0.50);
        }

        totalDmg += finalDmg;
        runeBonusDmg += extraRune;
        if (isKitHookDmg) kitBonusDmg += finalDmg;
        if (isFromItemPassive) itemPassiveDmg += finalDmg;
        if (isTrueDmg) trueDmgDealt += finalDmg;

        if (t <= 3.0) {
          burst3s += finalDmg;
          dmgInFirst3s += finalDmg;
        }

        if (keystoneId === 8010 && conqStacks >= 12) {
          ehpGained += finalDmg * (isRanged ? 0.05 : 0.08) * getCurHealMult();
        }

        // Sustain de itens + Spell Vamp passivo lido do .bin (ex: Aatrox E)
        const totSustain = (att.itemSustainPct || 0) + activeSpellVampPct;
        if (totSustain > 0 && !isFromRune) {
          ehpGained += finalDmg * Math.min(0.32, totSustain / 100) * 0.72 * getCurHealMult();
        }

        // Execução <5% HP de item (lida do XML!)
        if (hasExecuteItem && !executeTriggered && totalDmg < defenderMaxHp && (defenderMaxHp - totalDmg) <= defenderMaxHp * 0.05) {
          const execDmg = Math.max(0, defenderMaxHp - totalDmg);
          totalDmg += execDmg;
          itemPassiveDmg += execDmg;
          trueDmgDealt += execDmg;
          executeTriggered = true;
        }

        if (keystoneId === 8128 && !dhUsed && (totalDmg >= defenderMaxHp * 0.5)) {
          dhUsed = true;
          const dhRaw = 30 + (11 * estDhSouls) + (0.10 * att.bonusAd) + (0.05 * att.totalAp);
          const dhPost = dhRaw * adaptiveMit;
          totalDmg += dhPost;
          runeBonusDmg += dhPost;
          if (t <= 3.0) burst3s += dhPost;
        }

        if (keystoneId === 8230 && !stormraiderUsed && t <= 3.0 && dmgInFirst3s >= defenderMaxHp * 0.25) {
          stormraiderUsed = true;
          extraMobilityUptime = isRanged ? 0.36 : 0.48;
          ehpGained += enemyDpsEst * 0.9 * (isRanged ? 0.32 : 0.26);
        }
        return finalDmg;
      };

      if (keystoneId === 8369 && fsActiveUntil > 0) goldGained += 10;

      const triggerTwoHitShield = (curBonusAd) => {
        if (!twoHitShieldItem || t < twoHitReadyAt) return;
        twoHitCount++;
        if (twoHitCount >= 2) {
          twoHitCount = 0;
          twoHitReadyAt = t + 6.0;
          const bFactor = Math.max(0.75, Math.min(1.25, (twoHitShieldItem.ext.passiveGoldBudget || 450) / 550));
          const sh = (130 + 0.35 * curBonusAd) * bFactor * (isRanged ? 0.55 : 1.0) * getCurShieldMult();
          ehpGained += sh;
        }
      };

      const registerPassiveStack = (curAttSnap) => {
        if (!passiveMeta || passiveMeta.maxStacks <= 0) return;
        if (passiveStacks < passiveMeta.maxStacks && (t - passiveLastStackAt) >= 0.35) {
          passiveStacks++;
          passiveLastStackAt = t;
          if (passiveMeta.asPerStackFormula) {
            // Fórmula de AS (isPercent) NÃO é dano: sem defensor, senão o % é multiplicado pelo HP dele
            const per = evalApiFormula(passiveMeta.asPerStackFormula, 0, curAttSnap, null, stacksCount);
            passiveBonusAsPct = Math.min(120, passiveStacks * (per <= 1 ? per * 100 : per));
          }
          if (passiveStacks >= passiveMeta.maxStacks && passiveMeta.bonusAdAtMaxFormula) {
            passiveBonusAd = evalApiFormula(passiveMeta.bonusAdAtMaxFormula, 0, curAttSnap, def, stacksCount);
          }
        }
      };

      const mitForKind = (kind) => (kind === 'true' ? 1.0 : (kind === 'magic' ? magicMit : physMit));

      const steps = Math.round(durationSec / dt);
      for (let step = 0; step <= steps; step++) {
        t = Number((step * dt).toFixed(2));
        if (t >= kitingStartDelay) combatElapsed += dt;

        // Stun/CC recebido pelo atacante trava ações durante [stunStart, stunEnd]
        if (effIncomingCc > 0 && t >= stunStart && t < stunEnd) {
          if (!stunShiftApplied) {
            stunShiftApplied = true;
            nextAa = Math.max(nextAa, stunEnd);
            nextSpell = Math.max(nextSpell, stunEnd);
            activeSpells.forEach(s => { s.nextCast = Math.max(s.nextCast, stunEnd); });
          }
          continue;
        }

        let dynBonusAsPct = att.totalBonusAsPct + passiveBonusAsPct + (t <= kitSteroidUntil ? kitSteroidAsPct : 0);
        let allowExceedCap = false;
        if (keystoneId === 8008) dynBonusAsPct += ltStacks * (isRanged ? 4 : 6);
        if (keystoneId === 9923 && hobRemaining > 0) {
          dynBonusAsPct += isRanged ? 60 : 90;
          allowExceedCap = true;
        }

        const conqAf = keystoneId === 8010 ? conqStacks * lerp(1.8, 4.0) : 0;
        const runeAdBonus = att.isMagicUser ? 0 : conqAf * 0.6;
        const runeApBonus = att.isMagicUser ? conqAf * 1.0 : 0;

        const kitTotalAd = (att.totalAd + passiveBonusAd) * activeAdAmpMult;
        const kitBonusAd = Math.max(0, kitTotalAd - att.baseAd);
        const dynTotalAd = kitTotalAd + runeAdBonus * activeAdAmpMult;
        const dynBonusAd = Math.max(0, dynTotalAd - att.baseAd);
        const dynTotalAp = att.totalAp + activeBonusAp + runeApBonus;

        const kitSnap = {
          ...att,
          totalAd: kitTotalAd,
          bonusAd: kitBonusAd,
          totalAp: att.totalAp + activeBonusAp,
          totalArmor: att.totalArmor + activeBonusArmor,
          bonusArmor: att.bonusArmor + activeBonusArmor,
          totalMr: att.totalMr + activeBonusMr,
          bonusMr: att.bonusMr + activeBonusMr
        };
        const dynSnap = { ...kitSnap, totalAd: dynTotalAd, bonusAd: dynBonusAd, totalAp: dynTotalAp };

        const effAsRatio = att.asRatio;
        const curRawAs = att.baseAs + effAsRatio * (dynBonusAsPct / 100);
        const curAsPreSlow = allowExceedCap ? curRawAs : Math.min(3.0, curRawAs);
        const curAs = Math.max(0.35, curAsPreSlow * defAsSlowMult);
        const aaInterval = (1 / curAs) / effectiveAaUptime;

        // 1) Evento de Ataque Básico
        if (t >= nextAa) {
          const isDodged = defDodgeSec > 0 && t >= defDodgeStart && t < defDodgeEnd;
          if (!isDodged) {
            aaCount++;

            // Primeiro AA Crítico + Cura (lido do XML do item, ex: Céu Dividido)
            const useFirstCrit = Boolean(firstHitCritItem && !firstHitCritUsed);
            if (useFirstCrit) {
              firstHitCritUsed = true;
              ehpGained += (att.baseAd * 0.90 + att.totalHp * 0.04) * getCurHealMult();
            }
            const aaCritMultNow = useFirstCrit ? Math.max(critAvgMult, 1.75 * defCritDmgMult) : critAvgMult;

            const baseAaDmg = kitTotalAd * aaCritMultNow * physMit * defAaDmgMult;
            const dynAaDmg = dynTotalAd * aaCritMultNow * physMit * defAaDmgMult;
            addDamage(baseAaDmg, false, true, false, passiveBonusAd > 0 || activeAdAmpMult > 1);
            if (dynAaDmg > baseAaDmg) addDamage(dynAaDmg - baseAaDmg, true, false);

            registerPassiveStack(dynSnap);

            // Quebra de Armadura acumulável por ataque (lida do XML, ex: Cutelo Negro)
            if (cleaverPerStack > 0 && cleaverStacks < cleaverMaxStacks) {
              cleaverStacks++;
              recalcMitigations();
            }
            triggerTwoHitShield(dynBonusAd);

            // Spellblade (Lâmina Arcana lida do XML!)
            if (spellbladeItem && spellbladePrimed && t >= spellbladeReadyAt) {
              spellbladePrimed = false;
              spellbladeReadyAt = t + 1.5;
              const isApSb = (spellbladeItem.stats.FlatMagicDamageMod || 0) >= 40;
              const isTankSb = (spellbladeItem.stats.FlatArmorMod || 0) >= 35;
              const sbRaw = isApSb
                ? (att.baseAd * 0.75 + dynTotalAp * 0.40)
                : isTankSb
                  ? (att.baseAd * 1.40)
                  : (att.baseAd * 1.85);
              addDamage(sbRaw * mitForKind(spellbladeItem.ext.passiveDmgKind), false, false, false, false, true);
            }

            // On-Hit de Itens (100% lidos do XML: %HP atual, 3º ataque, genérico)
            const curRemHp = Math.max(0.12 * defenderMaxHp, defenderMaxHp - totalDmg);
            if (onHitCurHpItem) {
              const pct = isRanged ? 0.055 : 0.085;
              addDamage(curRemHp * pct * mitForKind(onHitCurHpItem.ext.passiveDmgKind), false, false, false, false, true);
            }
            if (onHitThirdItem && aaCount % 3 === 0) {
              const rMult = isRanged ? 0.82 : 1.0;
              const oh3 = lerp(115, 250) * rMult * (1 + 0.35 * (1 - curRemHp / defenderMaxHp));
              addDamage(oh3 * mitForKind(onHitThirdItem.ext.passiveDmgKind), false, false, false, false, true);
            }
            for (const ohIt of onHitGenericItems) {
              const apPart = (ohIt.stats.FlatMagicDamageMod || 0) >= 40 ? (15 + 0.15 * dynTotalAp) : 32;
              addDamage(apPart * mitForKind(ohIt.ext.passiveDmgKind), false, false, false, false, true);
            }

            // Ataques fortalecidos de habilidades do .bin (ex: Cho'Gath E 3 ataques, Kled W 4 ataques!)
            for (const slot of activeSpells) {
              if (slot.empCharges > 0) {
                slot.empCharges--;
                const fireNow = !slot.sp.isFourthHitBonus || slot.empCharges === 0;
                if (fireNow) {
                  for (const di of slot.castInstances) {
                    const dmgBase = evalApiFormula(di.formula, slot.rIdx, kitSnap, def, stacksCount) * mitForKind(di.dmgKind);
                    const dmgDyn = evalApiFormula(di.formula, slot.rIdx, dynSnap, def, stacksCount) * mitForKind(di.dmgKind);
                    addDamage(dmgBase, false, false, di.dmgKind === 'true', true);
                    if (dmgDyn > dmgBase) addDamage(dmgDyn - dmgBase, true, false, di.dmgKind === 'true');
                  }
                }
              }
            }

            // Passiva de Ultimate a cada N ataques (ex: Jax R OnHitDamage no 3º AA!)
            for (const uh of passiveUltOnHits) {
              if (aaCount % uh.every === 0) {
                const dmgBase = evalApiFormula(uh.formula, uh.rIdx, kitSnap, def, stacksCount) * mitForKind(uh.dmgKind);
                const dmgDyn = evalApiFormula(uh.formula, uh.rIdx, dynSnap, def, stacksCount) * mitForKind(uh.dmgKind);
                addDamage(dmgBase, false, false, uh.dmgKind === 'true', true);
                if (dmgDyn > dmgBase) addDamage(dmgDyn - dmgBase, true, false, uh.dmgKind === 'true');
              }
            }

            // Passiva ao contato do campeão (ex: Aatrox PDamage c/ CD e cura; Braum 4 stacks)
            if (passiveMeta?.onHitFormula) {
              const pKind = passiveMeta.isTrueOnHit ? 'true' : (passiveMeta.isMagicOnHit ? 'magic' : 'phys');
              if (passiveMeta.onHitStackCap >= 2) {
                passiveOnHitStacks++;
                if (passiveOnHitStacks >= passiveMeta.onHitStackCap) {
                  passiveOnHitStacks = 0;
                  const pDmg = evalApiFormula(passiveMeta.onHitFormula, 0, dynSnap, def, stacksCount) * mitForKind(pKind);
                  addDamage(pDmg, false, false, pKind === 'true', true);
                }
              } else if (passiveMeta.onHitMode === 'always') {
                // v4.1.9: passiva que acompanha todo ataque (sem recarga na API)
                const pDmg = evalApiFormula(passiveMeta.onHitFormula, 0, dynSnap, def, stacksCount) * mitForKind(pKind);
                addDamage(pDmg, false, false, pKind === 'true', true);
              } else if (t >= passiveOnHitReadyAt) {
                const pCd = passiveMeta.onHitCooldownFormula
                  ? Math.max(3.0, evalApiFormula(passiveMeta.onHitCooldownFormula, 0, dynSnap, null, 0))
                  : 14.0;
                passiveOnHitReadyAt = t + pCd;
                const pDmg = evalApiFormula(passiveMeta.onHitFormula, 0, dynSnap, def, stacksCount) * mitForKind(pKind);
                const dealt = addDamage(pDmg, false, false, pKind === 'true', true);
                if (passiveMeta.onHitHealRatio > 0) {
                  ehpGained += dealt * Math.min(1.0, passiveMeta.onHitHealRatio) * getCurHealMult();
                }
              }
            }

            // Keystones disparadas por AA
            if (keystoneId === 9923 && hobRemaining > 0) {
              addDamage(lerp(2, 20) + 0.12 * dynBonusAd + 0.10 * dynTotalAp, true, false, true);
              hobRemaining--;
              maxStacksReached = Math.max(maxStacksReached, 3 - hobRemaining);
              if (hobRemaining === 0 && timeToMaxStacks === null) timeToMaxStacks = t;
            }
            if (keystoneId === 8008) {
              if (ltStacks >= 6) {
                const onHitBase = isRanged ? lerp(6, 24) : lerp(9, 30);
                addDamage(onHitBase * (1 + Math.max(0, dynBonusAsPct) / 100) * adaptiveMit, true);
              }
              if (ltStacks < 6) {
                ltStacks++;
                maxStacksReached = ltStacks;
                if (ltStacks === 6 && timeToMaxStacks === null) timeToMaxStacks = t;
              }
            }
            if (keystoneId === 8010 && conqStacks < 12) {
              conqStacks = Math.min(12, conqStacks + (isRanged ? 1 : 2));
              maxStacksReached = conqStacks;
              if (conqStacks === 12 && timeToMaxStacks === null) timeToMaxStacks = t;
            }
            if (keystoneId === 8005 && !ptaExposed) {
              ptaHits++;
              maxStacksReached = ptaHits;
              if (ptaHits >= 3) {
                ptaExposed = true;
                timeToMaxStacks = t;
                addDamage(lerp(40, 160) * adaptiveMit, true);
              }
            }
            if (keystoneId === 8112 && !electroUsed && t <= 3.0) {
              electroHits++;
              if (electroHits >= 3) {
                electroUsed = true;
                timeToMaxStacks = t;
                addDamage((lerp(70, 240) + 0.10 * dynBonusAd + 0.05 * dynTotalAp) * adaptiveMit, true);
              }
            }
            if (keystoneId === 8437 && t >= graspReadyAt) {
              const effMult = isRanged ? 0.40 : 1.0;
              addDamage(att.totalHp * 0.035 * effMult * magicMit, true);
              ehpGained += att.totalHp * 0.013 * effMult * getCurHealMult();
              graspReadyAt = t + 4.0;
              maxStacksReached++;
              if (timeToMaxStacks === null) timeToMaxStacks = t;
            }
            if (keystoneId === 8021 && !fleetUsed) {
              fleetUsed = true;
              ehpGained += (lerp(15, 160) + 0.10 * dynBonusAd + 0.05 * dynTotalAp) * (isRanged ? 0.60 : 1.0) * getCurHealMult();
              timeToMaxStacks = t;
            }
            if (keystoneId === 8214 && t >= nextAery) {
              addDamage((lerp(10, 50) + 0.10 * dynBonusAd + 0.05 * dynTotalAp) * adaptiveMit, true);
              nextAery = t + (isRanged ? 3.2 : 2.4);
              maxStacksReached++;
            }
          }

          nextAa = Math.max(t + dt, t + aaInterval);
        }

        // Auxiliar de habilidades causando dano
        const onDamagingSpellHit = (basePost, dynPost, isTrueSkill = false, procsSpellRunes = true, isAoe = false) => {
          spellCasts++;
          if (spellbladeItem) spellbladePrimed = true;

          if (defSpellShieldUp && procsSpellRunes) {
            defSpellShieldUp = false;
            return;
          }

          addDamage(basePost, false, true, isTrueSkill, false, false, isAoe);
          if (dynPost > basePost) addDamage(dynPost - basePost, true, false, isTrueSkill, false, false, isAoe);

          registerPassiveStack(dynSnap);

          if (procsSpellRunes) {
            if (burnItems.length > 0) burnRem = Math.max(burnRem, burnItems[0].ext.burnDurSec || 3.0);
            if (spellBurstItem && t >= spellBurstReadyAt) {
              spellBurstReadyAt = t + 10.0;
              const bRaw = 65 + 0.12 * dynTotalAp + 0.15 * dynBonusAd;
              addDamage(bRaw * mitForKind(spellBurstItem.ext.passiveDmgKind), false, false, false, false, true);
            }
            if (cleaverPerStack > 0 && !att.isMagicUser && cleaverStacks < cleaverMaxStacks) {
              cleaverStacks++;
              recalcMitigations();
            }
            triggerTwoHitShield(dynBonusAd);
          }

          if (keystoneId === 8010 && conqStacks < 12) {
            conqStacks = Math.min(12, conqStacks + 2);
            maxStacksReached = conqStacks;
            if (conqStacks === 12 && timeToMaxStacks === null) timeToMaxStacks = t;
          }
          if (keystoneId === 8112 && !electroUsed && t <= 3.0) {
            electroHits++;
            if (electroHits >= 3) {
              electroUsed = true;
              timeToMaxStacks = t;
              addDamage((lerp(70, 240) + 0.10 * dynBonusAd + 0.05 * dynTotalAp) * adaptiveMit, true);
            }
          }
          if (procsSpellRunes && keystoneId === 8229 && !cometUsed) {
            cometUsed = true;
            timeToMaxStacks = t;
            const distAmp = 1 + Math.min(1.0, (att.range || 175) / 750);
            addDamage((lerp(15, 100) + 0.10 * dynBonusAd + 0.05 * dynTotalAp) * distAmp * adaptiveMit, true);
          }
          if (keystoneId === 8214 && t >= nextAery) {
            addDamage((lerp(10, 50) + 0.10 * dynBonusAd + 0.05 * dynTotalAp) * adaptiveMit, true);
            nextAery = t + (isRanged ? 3.2 : 2.4);
            maxStacksReached++;
          }
          if (procsSpellRunes && keystoneId === 8992) {
            dftRemaining = 4.0;
          }
        };

        // Ativa AoE de itens (ex: Hidras / Quebrapassos detectados pelo XML)
        if (activeAoeItem && !activeAoeUsed && t >= kitingStartDelay + 0.65) {
          activeAoeUsed = true;
          const actRaw = (activeAoeItem.stats.FlatHPPoolMod || 0) >= 500
            ? (att.totalHp * 0.035)
            : (dynTotalAd * 0.85);
          addDamage(actRaw * mitForKind(activeAoeItem.ext.passiveDmgKind), false, false, false, false, true, true);
        }

        // 2) Loop de Habilidades Q/W/E/R reconciliadas da API
        if (!useGenericSpellLoop) {
          for (const slot of activeSpells) {
            const { sp, rIdx } = slot;

            // 2A) Toggle DoT contínuo (ex: Singed Q, Amumu W)
            if (sp.isToggleDot) {
              if (t >= kitingStartDelay && slot.castInstances.length > 0) {
                const di = slot.castInstances[0];
                const dpsBase = evalApiFormula(di.formula, rIdx, kitSnap, def, stacksCount) * mitForKind(di.dmgKind) * 0.85;
                const dpsDyn = evalApiFormula(di.formula, rIdx, dynSnap, def, stacksCount) * mitForKind(di.dmgKind) * 0.85;
                addDamage(dpsBase * dt, false, false, di.dmgKind === 'true', false, false, sp.isAoe);
                if (dpsDyn > dpsBase) addDamage((dpsDyn - dpsBase) * dt, true, false, di.dmgKind === 'true');
                if (burnItems.length > 0) burnRem = Math.max(burnRem, burnItems[0].ext.burnDurSec || 3.0);
              }
              continue;
            }

            if (t >= slot.nextCast) {
              // Evita canalizar ultimate longa sem tempo suficiente
              if (sp.channelSec >= 1.2 && (durationSec - t) < sp.channelSec * 0.70) {
                slot.nextCast = durationSec + 1;
                continue;
              }

              // Steroid de AS lido do .bin
              if (sp.asSteroidPct && sp.asSteroidPct[rIdx] > 0) {
                kitSteroidAsPct = Math.max(kitSteroidAsPct, sp.asSteroidPct[rIdx] * 0.75);
                kitSteroidUntil = t + 3.5;
              }

              // Buffs de Ultimate / Habilidade lidos do .bin (Aatrox R, Singed R, Braum W, Jax R)
              if (slot.recastIndex === 0) {
                if (sp.totalAdAmpRanks && sp.totalAdAmpRanks[rIdx] > 0) {
                  activeAdAmpMult = Math.max(activeAdAmpMult, 1 + sp.totalAdAmpRanks[rIdx]);
                }
                if (sp.healingAmpRanks && sp.healingAmpRanks[rIdx] > 0) {
                  activeHealAmpMult = Math.max(activeHealAmpMult, 1 + sp.healingAmpRanks[rIdx]);
                }
                if (sp.statBuffRanks && sp.statBuffRanks[rIdx] > 0) {
                  const sb = sp.statBuffRanks[rIdx];
                  activeBonusAp = Math.max(activeBonusAp, sb);
                  activeBonusArmor = Math.max(activeBonusArmor, sb);
                  activeBonusMr = Math.max(activeBonusMr, sb);
                  ehpGained += att.totalHp * (sb / 100) * 0.45;
                }
                if (sp.resistBuffFormulas?.length) {
                  for (const rf of sp.resistBuffFormulas) {
                    const rv = evalApiFormula(rf.formula, rIdx, dynSnap, null, stacksCount);
                    if (rv > 0) {
                      if (rf.isMr) activeBonusMr = Math.max(activeBonusMr, rv);
                      else activeBonusArmor = Math.max(activeBonusArmor, rv);
                      ehpGained += att.totalHp * (rv / 100) * 0.25;
                    }
                  }
                }
                // Escudos e Curas reais lidos do <shield>/<healing> do dynDesc + .bin
                for (const sf of (sp.shieldFormulas || [])) {
                  const sh = evalApiFormula(sf.formula, rIdx, dynSnap, null, stacksCount) * getCurShieldMult();
                  if (sh > 5 && sh < 2500) {
                    ehpGained += sh * (sp.isAllyUtility ? 0.65 : 0.85);
                    if (opts.isMultiTarget && sp.isAllyUtility) allyEhpGained += sh * 1.15;
                  }
                }
                for (const hf of (sp.healFormulas || [])) {
                  if (/vida m[áa]xima/i.test(hf.text || '')) continue; // ignora ganho permanente de HP máx (ex: Cho'Gath R)
                  const hl = evalApiFormula(hf.formula, rIdx, dynSnap, null, stacksCount) * getCurHealMult();
                  if (hl > 5 && hl < 2000) {
                    ehpGained += hl * (sp.isAllyUtility ? 0.60 : 0.80);
                    if (opts.isMultiTarget && sp.isAllyUtility) allyEhpGained += hl * 1.15;
                  }
                }
                if (sp.missingHpHealPct && sp.missingHpHealPct[rIdx] > 0) {
                  ehpGained += (att.totalHp * 0.35) * sp.missingHpHealPct[rIdx] * (sp.hitReliability || 0.78) * getCurHealMult();
                }
              }

              // Caso especial genérico: habilidade fortalece os próximos N ataques básicos (Cho'Gath E, Kled W)
              if (slot.empTotal >= 2) {
                slot.empCharges = slot.empTotal;
                slot.nextCast = t + slot.cdReal;
                if (spellbladeItem) spellbladePrimed = true;
                continue;
              }

              // Dispara as instâncias de dano da habilidade (com recast ramp, hitReliability e multi-hit reais!)
              const effRel = (sp.hitReliability ?? 0.86) * spellRangePenalty;
              const rampMult = 1 + (slot.recastIndex * (sp.recastRampPct || 0));
              const burstMulti = (!slot.isSequentialRecast && (sp.recastCount || 1) > 1) ? sp.recastCount : 1;
              let dealtAny = false;

              if (slot.needsSlotFallback) {
                const slotMult = slot.isUlt ? 1.70 : (slot.slotIdx === 0 ? 1.0 : 0.78);
                const estBase = (38 + lvl * 13) * slotMult;
                const estScale = att.isMagicUser ? (0.52 * dynTotalAp) : (0.60 * dynBonusAd + 0.22 * att.baseAd);
                const rawB = (estBase + estScale * 0.9) * effRel;
                const rawD = (estBase + estScale) * effRel;
                onDamagingSpellHit(rawB * avgSkillMit, rawD * avgSkillMit, false, !sp.isAaModifier, sp.isAoe);
                dealtAny = true;
              } else {
                for (const di of slot.castInstances) {
                  const copies = di.copies || burstMulti;
                  const mit = mitForKind(di.dmgKind);
                  // Para Ults com dano que escala por acúmulos da passiva (ex: Darius R), aplica bônus de stack lido do .bin!
                  let stackAmp = 1.0;
                  const stackPctDv = sp.dvObj?.rdamagepercentperhemostack?.[0] || sp.dvObj?.damagepercentperstack?.[0] || 0;
                  if (stackPctDv > 0 && passiveStacks > 0) stackAmp = 1 + passiveStacks * stackPctDv;

                  const dmgBase = evalApiFormula(di.formula, rIdx, kitSnap, def, stacksCount) * copies * rampMult * stackAmp * effRel * mit;
                  const dmgDyn = evalApiFormula(di.formula, rIdx, dynSnap, def, stacksCount) * copies * rampMult * stackAmp * effRel * mit;
                  if (dmgBase > 2 || dmgDyn > 2) {
                    onDamagingSpellHit(dmgBase, dmgDyn, di.dmgKind === 'true', !sp.isAaModifier, sp.isAoe);
                    dealtAny = true;
                  }
                }
              }

              if (dealtAny) {
                const pauseSec = sp.channelSec > 0 ? sp.channelSec : (sp.isAaModifier ? 0 : (sp.castTime || 0.22));
                if (pauseSec > 0) nextAa = Math.max(nextAa, t + pauseSec);
              }

              // Avança recast sequencial (ex: Q1 -> Q2 -> Q3 ou R1 -> R2 -> R3) ou entra em recarga completa
              if (slot.isSequentialRecast && (slot.recastIndex + 1) < (sp.recastCount || 1)) {
                slot.recastIndex++;
                slot.nextCast = t + slot.recastDelay;
              } else {
                slot.recastIndex = 0;
                slot.nextCast = t + slot.cdReal + (sp.channelSec || 0);
              }
            }
          }
        } else if (t >= nextSpell) {
          const baseSkillDmg = (att.skillBaseDmg + att.totalAp * 0.60 + kitBonusAd * 0.55) * avgSkillMit * 0.85 * spellRangePenalty;
          const dynSkillDmg = (att.skillBaseDmg + dynTotalAp * 0.60 + dynBonusAd * 0.55) * avgSkillMit * 0.85 * spellRangePenalty;
          onDamagingSpellHit(baseSkillDmg, dynSkillDmg);
          nextAa = Math.max(nextAa, t + 0.25);
          nextSpell = spellCasts === 1 ? t + 1.35 : t + att.baseSpellCd;
        }

        // 3) DoTs contínuos de Passiva (ex: Sangramento Darius) e Itens (Queimadura %HP, Imolar, Espinhos)
        if (passiveMeta?.bleedPerStackFormula && passiveStacks > 0) {
          const totalBleedPerStack = evalApiFormula(passiveMeta.bleedPerStackFormula, 0, dynSnap, def, stacksCount);
          const bleedDps = (totalBleedPerStack / Math.max(1, passiveMeta.bleedDuration || 5)) * passiveStacks;
          addDamage(bleedDps * dt * physMit, false, false, false, true);
        }

        if (burnRem > 0 && burnItems.length > 0) {
          burnRem = Math.max(0, burnRem - dt);
          const burnPct = burnItems[0].ext.burnMaxHpPctSec || 0.02;
          addDamage(defenderMaxHp * burnPct * dt * magicMit, false, false, false, false, true);
        }

        if (immolateItem && t >= kitingStartDelay) {
          const imDps = 16 + (att.bonusHp || 0) * 0.01;
          addDamage(imDps * dt * magicMit, false, false, false, false, true, true);
        }

        if (thornsItem && t >= nextThornAt) {
          nextThornAt = t + thornInterval;
          const thDmg = 15 + (att.bonusArmor || 0) * 0.12;
          addDamage(thDmg * magicMit, false, false, false, false, true);
        }

        // 4) Toque Ígneo (8992)
        if (keystoneId === 8992 && dftRemaining > 0) {
          dftRemaining = Math.max(0, dftRemaining - dt);
          dftBurnElapsed += dt;
          const rampMult = dftBurnElapsed >= 3.0 ? 1.75 : 1.0;
          addDamage((lerp(3, 12) + 0.025 * dynTotalAp + 0.07 * dynBonusAd) * rampMult * dt * magicMit, true);
          if (dftBurnElapsed >= 3.0 && timeToMaxStacks === null) timeToMaxStacks = t;
        }

        // 5) Explosão de Pós-choque (8439)
        if (keystoneId === 8439 && aftershockActiveUntil > 0 && !aftershockExploded && t >= 2.5) {
          aftershockExploded = true;
          timeToMaxStacks = 2.5;
          if (!isRanged) {
            addDamage((lerp(25, 120) + 0.08 * att.bonusHp) * magicMit, true);
          }
        }
      }

      return {
        keystoneId,
        durationSec,
        totalDmg,
        burst3s,
        runeBonusDmg,
        kitBonusDmg,
        itemPassiveDmg,
        trueDmgDealt,
        executeTriggered,
        ehpGained,
        allyEhpGained,
        goldGained,
        aaCount,
        spellCasts,
        effArmor,
        effMr,
        maxStacksReached,
        timeToMaxStacks,
        extraMobilityUptime,
        kitingUptime: Number(kitingUptimeMult.toFixed(2)),
        dmgPctOfEnemyHp: (totalDmg / defenderMaxHp) * 100
      };
    }