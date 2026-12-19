/**
     * ============================================================================
     * SIMULADOR TÁTICO DE TEAM FIGHT 5v5 & BOT LANE 2v2 — 100% API (v4.0)
     * ZERO nomes de campeões chumbados | ZERO IDs de itens chumbados
     * - Lê ferramentas de engage, AoE, peel e escudos/curas direto do .bin + XML
     * - Calibrado sem saturação 88%/12% para diferenciar iniciadores, magos AoE e peel
     * ============================================================================
     */
    function evaluateTeamFightScenario(blueTeam, redTeam, blueEvals, redEvals, baseBlueWinPct) {
      let sc = HUD_STATE.tfScenario;
      const enchanterSet = (typeof ENCHANTER_CHAMPS !== 'undefined') ? ENCHANTER_CHAMPS : new Set();

      const analyzeTfTools = (team, evals) => {
        const engagers = [];
        const followUps = [];
        const disengagers = [];
        const enchanters = [];
        let bestInitiator = null;
        let avgTenacity = 0;
        let cleanseCount = 0;
        let singleCcCount = 0;
        let bestSingleCcSec = 0;
        let teamAllyEhp = 0;
        let carryBuffMult = 1.0;
        let totalAoeSpellCount = 0;

        team.forEach((p, i) => {
          const ev = evals[i];
          if (!ev) return;
          const id = ev.champ.id;
          const _ccSec = ev.kitCcSec >= 0.45 ? ev.kitCcSec : (ev.hasHardCc ? 0.65 : 0);
          if (_ccSec > 0) { singleCcCount++; bestSingleCcSec = Math.max(bestSingleCcSec, _ccSec); }

          totalAoeSpellCount += (ev.binKit?.aoeDamageSpells || 0);

          if (AOE_CC_PROFILES[id]) {
            const prof = AOE_CC_PROFILES[id];
            engagers.push(ev.champ.name);
            const scoreThis = prof.dur * ((prof.reach || 850) / 850);
            const scoreBest = bestInitiator ? bestInitiator.dur * ((bestInitiator.reach || 850) / 850) : -1;
            if (scoreThis > scoreBest) {
              bestInitiator = { name: ev.champ.name, ...prof };
            }
          }
          if (AOE_FOLLOWUP_CHAMPS.has(id)) followUps.push(ev.champ.name);
          if (DISENGAGE_PEEL_CHAMPS.has(id)) disengagers.push(ev.champ.name);

          const isEnch = enchanterSet.has(id) || Boolean(ev.combatProfile?.isEnchanter);
          const hasSupportUtilityItem = (ev.healShieldPowerPct || 0) >= 8 || (ev.itemExts || []).some(x => x.ext?.hasAllyShieldOrHeal);

          if (isEnch) {
            enchanters.push(ev.champ.name);
            const hsMult = 1 + (ev.healShieldPowerPct || 0) / 100;
            teamAllyEhp += (170 + (ev.lvl || 11) * 24 + (ev.totalAp || 0) * 0.80) * hsMult;
            carryBuffMult += 0.08 * hsMult;
          } else if (ev.binKit?.hasAnyAllyBuff) {
            teamAllyEhp += (85 + (ev.lvl || 11) * 12);
            carryBuffMult += 0.03;
          }

          teamAllyEhp += (ev.simNow?.allyEhpGained || 0);
          if (hasSupportUtilityItem) {
            carryBuffMult += 0.06;
          }

          avgTenacity += ev.itemTenacityPct || 0;
          if (p.spell1Id === 1 || p.spell2Id === 1) cleanseCount++;
        });

        const engageReach = bestInitiator
          ? (bestInitiator.reach || 900)
          : (singleCcCount > 0 ? 550 : 320);

        return {
          engagers,
          bestInitiator,
          followUps,
          disengagers,
          enchanters,
          engageReach,
          totalAoeSpellCount,
          teamAllyEhp,
          carryBuffMult: Math.min(1.24, carryBuffMult),
          peelStrength: disengagers.length * 0.95 + enchanters.length * 0.75,
          avgTenacity: team.length ? avgTenacity / team.length : 0,
          cleanseCount,
          singleCcCount,
          bestSingleCcSec,
          anyCc: engagers.length > 0 || singleCcCount > 0
        };
      };

      const blueTools = analyzeTfTools(blueTeam, blueEvals);
      const redTools = analyzeTfTools(redTeam, redEvals);

      // Fator de dano AoE derivado 100% do .bin (isAoe) e XML dos itens (hasActiveAoE / hasImmolate)
      const getAttackerAoeFactor = (ev) => {
        const id = ev.champ.id;
        const aoeSpells = ev.binKit?.aoeDamageSpells || (ev.binKit?.spells || []).filter(sp => sp && sp.isAoe && sp.hasDamage).length;
        let frac = 0.10 + Math.min(0.14, aoeSpells * 0.04);
        if (AOE_FOLLOWUP_CHAMPS.has(id)) frac += 0.07;
        if (AOE_CC_PROFILES[id]) frac += 0.04;
        if (Array.isArray(ev.itemExts) && ev.itemExts.some(x => x.ext?.hasActiveAoE || x.ext?.hasImmolate)) frac += 0.04;
        return Math.min(0.32, frac);
      };

      // Acesso físico real ao alvo em 5v5 (alcance efetivo + gapClose vs peelKite e peel inimigo)
      const calcTfAccessMult = (attEv, targetEv, defTools, targetIsFrontline, targetIsStunned) => {
        const aProf = attEv.combatProfile || { gapClose: 4.5, peelKite: 4.5, effectiveCombatRange: attEv.range || 175 };
        const tProf = targetEv.combatProfile || { peelKite: 5.0 };
        const effRng = aProf.effectiveCombatRange || attEv.range || 175;
        const peelTax = Math.min(0.24, (defTools.peelStrength || 0) * 0.065);

        if (attEv.isRanged || effRng >= 620) {
          const backPen = targetIsFrontline ? 0 : Math.max(0, (720 - effRng) / 1450);
          return Math.max(0.74, 1.0 - backPen - (targetIsStunned ? 0 : peelTax * 0.25));
        }

        if (targetIsFrontline) {
          const juggMob = Math.min(1.0, 0.76 + (aProf.gapClose || 4.5) * 0.028);
          return Math.max(0.68, juggMob - (targetIsStunned ? 0 : peelTax * 0.35));
        }

        // Melee tentando acessar backline inimiga
        const diveAbility = (aProf.gapClose || 4.0) / 10;
        const targetKite = (tProf.peelKite || 5.0) / 10;
        if (targetIsStunned) {
          return Math.max(0.58, Math.min(0.98, 0.66 + diveAbility * 0.34 - peelTax * 0.35));
        }
        const openAccess = 0.50 + diveAbility * 0.44 - targetKite * 0.16 - peelTax;
        return Math.max(0.42, Math.min(0.96, openAccess));
      };

      const calcDamageAgainstSingleTarget = (attList, targetEv, durSec, participation = 1.0, isBurstWindow = false, attTools = null, defTools = null, targetIsFrontline = true, targetIsStunned = false) => {
        if (!attList.length || !targetEv || durSec <= 0) return { dmg: 0, freeAAs: 0, perAlly: [], avgAoeFrac: 0.16 };
        let totalDmg = 0;
        let totalFreeAAs = 0;
        let aoeWeightedSum = 0;
        const perAlly = [];

        attList.forEach(ev => {
          const simWindow = Math.max(3.0, durSec);
          const sim = simulateCombatWindow(ev, targetEv, ev.keystoneId, simWindow, { ignoreRange: true, isMultiTarget: true });
          const accessMult = defTools ? calcTfAccessMult(ev, targetEv, defTools, targetIsFrontline, targetIsStunned) : 1.0;
          const isCarryAtt = ev.assignedRole === 'ADC' || ev.tags?.includes('Marksman') || ev.tags?.includes('Mage');
          const buffMult = (attTools && isCarryAtt) ? (attTools.carryBuffMult || 1.0) : 1.0;

          let rawDmgInDur = isBurstWindow
            ? (durSec <= 3.0 ? sim.burst3s * Math.min(1.0, 0.42 + (durSec / 3.0) * 0.48) : sim.totalDmg)
            : (sim.totalDmg * (durSec / simWindow));

          const allyDmg = rawDmgInDur * participation * accessMult * buffMult;
          const exactAAs = Number((durSec * ev.realAs * participation * accessMult * (ev.combatProfile?.aaUptime ?? 0.68)).toFixed(1));
          totalDmg += allyDmg;
          totalFreeAAs += exactAAs;
          aoeWeightedSum += allyDmg * getAttackerAoeFactor(ev);
          perAlly.push({ name: ev.champ.name, as: ev.realAs, exactAAs, dmg: Math.round(allyDmg) });
        });

        const avgAoeFrac = totalDmg > 0 ? Math.min(0.30, Math.max(0.10, aoeWeightedSum / totalDmg)) : 0.16;
        return { dmg: totalDmg, freeAAs: Math.round(totalFreeAAs), perAlly, avgAoeFrac };
      };

      const logisticWinPct = (attIdx, defIdx, k = 1.25) => {
        const ratio = Math.log(Math.max(0.05, attIdx) / Math.max(0.05, defIdx));
        const p = 100 / (1 + Math.exp(-ratio * k));
        return Number(Math.min(86, Math.max(14, p)).toFixed(1));
      };

      const totalFightSec = 8.0;
      const blueHpPool = blueEvals.reduce((s, e) => s + e.totalHp + e.simNow.ehpGained, 0) + blueTools.teamAllyEhp;
      const redHpPool = redEvals.reduce((s, e) => s + e.totalHp + e.simNow.ehpGained, 0) + redTools.teamAllyEhp;

      // Base neutra Front-to-Back (8.0s): 62% dano na frontline + 38% pressão/AoE nos carries (com acesso real!)
      const pickFrontAndCarry = (evs) => {
        const byEhp = [...evs].sort((a, b) => b.ehp - a.ehp);
        const byCarry = [...evs].sort((a, b) => (b.dps * 2 - b.ehp * 0.15) - (a.dps * 2 - a.ehp * 0.15));
        return { front: byEhp[0] || evs[0], carry: byCarry[0] || evs[evs.length - 1] || evs[0] };
      };
      const blueRef = pickFrontAndCarry(blueEvals);
      const redRef = pickFrontAndCarry(redEvals);

      const nBlueFront = calcDamageAgainstSingleTarget(blueEvals, redRef.front, totalFightSec, 0.62, false, blueTools, redTools, true, false);
      const nBlueCarry = calcDamageAgainstSingleTarget(blueEvals, redRef.carry, totalFightSec, 0.38, false, blueTools, redTools, false, false);
      const nRedFront = calcDamageAgainstSingleTarget(redEvals, blueRef.front, totalFightSec, 0.62, false, redTools, blueTools, true, false);
      const nRedCarry = calcDamageAgainstSingleTarget(redEvals, blueRef.carry, totalFightSec, 0.38, false, redTools, blueTools, false, false);

      // Valor de luta agrupada derivado do .bin (spells AoE + iniciadores AoE + alcance de abertura)
      const blueTfMult = 1 + Math.min(0.26, blueTools.totalAoeSpellCount * 0.018 + blueTools.engagers.length * 0.055 + Math.max(0, (blueTools.engageReach - 800) / 4000));
      const redTfMult = 1 + Math.min(0.26, redTools.totalAoeSpellCount * 0.018 + redTools.engagers.length * 0.055 + Math.max(0, (redTools.engageReach - 800) / 4000));

      const neutralBlueDmg = (nBlueFront.dmg + nBlueCarry.dmg * 1.15) * blueTfMult;
      const neutralRedDmg = (nRedFront.dmg + nRedCarry.dmg * 1.15) * redTfMult;

      const neutralBlueKillFrac = neutralBlueDmg / Math.max(1, redHpPool);
      const neutralRedKillFrac = neutralRedDmg / Math.max(1, blueHpPool);
      const neutralBluePct = logisticWinPct(neutralBlueKillFrac, neutralRedKillFrac, 1.40);

      let tfBluePct = neutralBluePct;
      const explanations = [];
      let targetBreakdown = [];

      const activeInitSide = sc.initiator === 'red' ? 'red' : 'blue';
      const activeInitTools = activeInitSide === 'red' ? redTools : blueTools;
      const autoCcDur = activeInitTools.bestInitiator
        ? activeInitTools.bestInitiator.dur
        : (activeInitTools.bestSingleCcSec > 0 ? Math.min(1.65, Math.max(0.75, activeInitTools.bestSingleCcSec)) : 0.75);

      if (sc.initiator !== 'neutral' && !activeInitTools.anyCc) {
        sc = { ...sc, initiator: 'neutral' };
        explanations.push(`<span class="text-amber-300 font-mono font-bold">[SEM CC]</span> <strong>${activeInitSide === 'red' ? 'Time Vermelho' : 'Time Azul'} não possui CC duro confiável:</strong> simulado como luta Front-to-Back neutra.`);
      }
      const chosenCcDur = sc.ccDurationSec !== null ? sc.ccDurationSec : autoCcDur;
      const ccLabelEl = document.getElementById('tf-cc-dur-label');
      const ccSliderEl = document.getElementById('tf-cc-slider');
      if (ccLabelEl) {
        ccLabelEl.textContent = (sc.ccDurationSec !== null ? `Manual (${chosenCcDur.toFixed(2)}s)` : `Auto (${chosenCcDur.toFixed(2)}s)`) + (activeInitTools.engagers.length ? '' : (activeInitTools.anyCc ? ` • sem CC em área: máx ${Math.min(3, activeInitTools.singleCcCount)} alvo(s)` : ' • sem CC'));
      }
      if (ccSliderEl && sc.ccDurationSec === null) {
        ccSliderEl.value = chosenCcDur;
      }

      const attIsBlue = sc.initiator !== 'red';
      const attEvals = attIsBlue ? blueEvals : redEvals;
      const defEvals = attIsBlue ? redEvals : blueEvals;
      const defTeam = attIsBlue ? redTeam : blueTeam;
      const attTools = attIsBlue ? blueTools : redTools;
      const defTools = attIsBlue ? redTools : blueTools;
      const attHpPool = attIsBlue ? blueHpPool : redHpPool;
      const defHpPool = attIsBlue ? redHpPool : blueHpPool;
      const attName = attIsBlue ? 'Time Azul' : 'Time Vermelho';
      const defName = attIsBlue ? 'Time Vermelho' : 'Time Azul';
      const attTfTeamMult = attIsBlue ? blueTfMult : redTfMult;
      const defTfTeamMult = attIsBlue ? redTfMult : blueTfMult;

      const indexedDefs = defEvals.map((ev, idx) => {
        const p = defTeam[idx];
        const role = p?.assignedRole || ROLES[idx] || 'MID';
        const prof = getChampTacticalProfile(ev.champ);
        const isTrueCarry = role === 'ADC' || role === 'MID' || (!prof.isFrontline && role !== 'SUP');
        const carryPriority = (isTrueCarry ? 2000 : -1500) + (role === 'ADC' ? 750 : role === 'MID' ? 600 : 0) + (ev.dps * 3.0) + (ev.burst * 0.8) - (ev.ehp * 0.25);
        const frontPriority = (prof.isFrontline ? 2000 : -1000) + (role === 'TOP' ? 650 : role === 'SUP' ? 500 : role === 'JNG' ? 350 : -800) + (ev.ehp * 1.2) + (ev.totalArmor * 10) - (ev.dps * 1.5);
        return { idx, ev, p, role, prof, isTrueCarry, carryPriority, frontPriority };
      });

      let stunnedIndicesSet = new Set();
      if (sc.initiator !== 'neutral') {
        const ccTargetCap = attTools.engagers.length ? 5 : Math.max(1, Math.min(3, attTools.singleCcCount));
        if (sc.targetFocus === 'manual' && Array.isArray(sc.manualTargets) && sc.manualTargets.length > 0) {
          sc.manualTargets.slice(0, ccTargetCap).forEach(i => { if (i >= 0 && i < indexedDefs.length) stunnedIndicesSet.add(i); });
        } else {
          const sorted = [...indexedDefs].sort((a, b) =>
            sc.targetFocus === 'carries' ? (b.carryPriority - a.carryPriority) : (b.frontPriority - a.frontPriority)
          );
          const count = Math.max(1, Math.min(indexedDefs.length, ccTargetCap, Number(sc.targetsHit) || 3));
          sorted.slice(0, count).forEach(item => stunnedIndicesSet.add(item.idx));
        }
      }
      sc._lastResolvedIndices = [...stunnedIndicesSet];

      if (sc.initiator === 'neutral') {
        targetBreakdown = indexedDefs.map(d => ({
          idx: d.idx,
          name: d.ev.champ.name,
          champId: d.ev.champ.id,
          img: `${HUD_STATE.baseUrl}/img/champion/${d.ev.champ.image.full}`,
          role: d.role,
          isStunned: false,
          effCcSec: 0,
          maxHp: Math.round(d.ev.totalHp),
          armor: Math.round(d.ev.totalArmor),
          mr: Math.round(d.ev.totalMr),
          dps: Math.round(d.ev.dps),
          dmgTakenInStun: 0,
          hpRemainingPct: Math.max(15, Math.round((1 - (neutralBlueDmg / (defHpPool * 1.35))) * 100)),
          killedInStun: false,
          deathTimeSec: null,
          dmgDealt: Math.round(d.ev.dps * 5.0)
        }));

        explanations.push(`<span class="text-zinc-300 font-mono font-bold">[NEUTRA 8s]</span> Front-to-Back com acesso real e AoE: Azul projeta <strong>${Math.round(neutralBlueDmg).toLocaleString('pt-BR')}</strong> dmg pós-mitigação vs <strong>${Math.round(neutralRedDmg).toLocaleString('pt-BR')}</strong> do Vermelho${(blueTools.teamAllyEhp + redTools.teamAllyEhp) >= 200 ? ` (Escudos/Curas de time: Azul +${Math.round(blueTools.teamAllyEhp)} / Verm +${Math.round(redTools.teamAllyEhp)})` : ''}.`);
        explanations.push(`<span class="text-sky-400 font-mono font-bold">[SELEÇÃO]</span> Clique em qualquer campeão acima para marcar/desmarcar quem foi atingido pelo CC e recalcular abates no stun.`);
      } else {
        const isKnockup = Boolean(attTools.bestInitiator?.knockup && sc.ccDurationSec === null);
        const stunnedItems = indexedDefs.filter(d => stunnedIndicesSet.has(d.idx));
        const freeItems = indexedDefs.filter(d => !stunnedIndicesSet.has(d.idx));
        const stunnedCount = Math.max(1, stunnedItems.length);

        // Qualidade real do engage: depende do alcance do iniciador (Ornn/Malphite/Amumu vs melee curto) e do peel inimigo!
        const reachQuality = Math.min(1.08, Math.max(0.68, (attTools.engageReach || 800) / 1000));
        const freeDisengagers = freeItems.filter(d => DISENGAGE_PEEL_CHAMPS.has(d.ev.champ.id)).length;
        const freeEnchanters = freeItems.filter(d => enchanterSet.has(d.ev.champ.id) || d.ev.combatProfile?.isEnchanter).length;
        const peelMitigation = Math.max(0.62, 1 - freeDisengagers * 0.13 - freeEnchanters * 0.10);

        // Participação realista na janela curta de CC (evita 5 jogadores despejando 100% do burst simultaneamente num único carry!)
        const followPart = (sc.followUp === 'full' ? 0.64 : 0.38) * reachQuality * peelMitigation;
        const carrySaveShield = (freeEnchanters > 0 || defTools.teamAllyEhp > 100)
          ? (defTools.teamAllyEhp / Math.max(1, stunnedCount)) * (freeEnchanters > 0 ? 1.05 : 0.55)
          : 0;

        const focusOrderedStunned = [...stunnedItems].sort((a, b) => (a.ev.ehp / Math.max(50, a.ev.dps)) - (b.ev.ehp / Math.max(50, b.ev.dps)));

        let singleFocusPool = 0.68;
        let totalPhaseAAttDmg = 0;
        let totalFreeAAs = 0;
        let totalNullifiedDmg = 0;
        let totalFreeDefCounterDmg = 0;
        let totalPhaseBDefDmg = 0;
        const casualtiesInStun = [];
        const casualtiesPostStun = [];
        const perTargetResults = new Map();

        focusOrderedStunned.forEach((stItem, orderIdx) => {
          const hasCleanse = !isKnockup && (stItem.p?.spell1Id === 1 || stItem.p?.spell2Id === 1);
          const tenRed = isKnockup ? 0 : Math.min(0.45, (stItem.ev.itemTenacityPct || 0) / 100);
          const effCc = Number(Math.max(0.35, chosenCcDur * (1 - tenRed) * (hasCleanse ? 0.35 : 1.0)).toFixed(2));

          const burstWindowSec = Math.min(2.4, effCc + 0.30);
          const vsThisTarget = calcDamageAgainstSingleTarget(
            attEvals, stItem.ev, burstWindowSec, followPart, true,
            attTools, defTools, stItem.prof.isFrontline, true
          );
          if (orderIdx === 0) totalFreeAAs = vsThisTarget.freeAAs;

          const tankMitBonus = stItem.prof.isFrontline ? (stItem.ev.totalHp * 0.30 + stItem.ev.totalArmor * 3.8) : 0;
          const allySaveForThis = stItem.isTrueCarry ? carrySaveShield : carrySaveShield * 0.35;
          const targetEffHp = stItem.ev.totalHp + stItem.ev.simNow.ehpGained * 0.85 + tankMitBonus + allySaveForThis;

          const aoeSplashFrac = stunnedCount === 1 ? 0.10 : vsThisTarget.avgAoeFrac;
          const aoeDmgOnThis = vsThisTarget.dmg * aoeSplashFrac;
          const hpLeftAfterAoe = Math.max(0, targetEffHp - aoeDmgOnThis);
          const singleBudgetNeededToKill = vsThisTarget.dmg > 0 ? (hpLeftAfterAoe / vsThisTarget.dmg) : 99;
          const singleBudgetSpent = Math.min(singleFocusPool, singleBudgetNeededToKill);
          singleFocusPool = Math.max(0, singleFocusPool - singleBudgetSpent);

          const dmgTakenInStun = aoeDmgOnThis + (singleBudgetSpent * vsThisTarget.dmg);
          totalPhaseAAttDmg += Math.min(targetEffHp, dmgTakenInStun);

          const nullified = stItem.ev.dps * (effCc + 0.35);
          totalNullifiedDmg += nullified;

          let killedInStun = false;
          let deathTimeSec = null;
          let hpAfterStun = Math.max(0, targetEffHp - dmgTakenInStun);
          if (dmgTakenInStun >= targetEffHp * 0.995) {
            killedInStun = true;
            const totalFracAvail = aoeSplashFrac + singleBudgetSpent;
            const fracUsed = vsThisTarget.dmg > 0 ? (targetEffHp / vsThisTarget.dmg) : totalFracAvail;
            deathTimeSec = Number(Math.max(0.45, Math.min(effCc, burstWindowSec * (fracUsed / Math.max(0.1, totalFracAvail)))).toFixed(1));
            hpAfterStun = 0;
            casualtiesInStun.push(`${stItem.ev.champ.name} (${stItem.role}, ${deathTimeSec}s)`);
          }

          perTargetResults.set(stItem.idx, {
            idx: stItem.idx,
            name: stItem.ev.champ.name,
            champId: stItem.ev.champ.id,
            img: `${HUD_STATE.baseUrl}/img/champion/${stItem.ev.champ.image.full}`,
            role: stItem.role,
            isStunned: true,
            hasCleanse,
            effCcSec: effCc,
            maxHp: Math.round(stItem.ev.totalHp),
            targetEffHp,
            armor: Math.round(stItem.ev.totalArmor),
            mr: Math.round(stItem.ev.totalMr),
            dps: Math.round(stItem.ev.dps),
            dmgTakenInStun: Math.round(Math.min(targetEffHp, dmgTakenInStun)),
            hpAfterStun,
            hpRemainingPct: Math.round((hpAfterStun / targetEffHp) * 100),
            killedInStun,
            killedPostStun: false,
            deathTimeSec,
            dmgDealt: 0,
            nullifiedDmg: Math.round(nullified)
          });
        });

        const avgCcDur = focusOrderedStunned.length
          ? (focusOrderedStunned.reduce((s, x) => s + (perTargetResults.get(x.idx)?.effCcSec || chosenCcDur), 0) / focusOrderedStunned.length)
          : chosenCcDur;
        const attFrontTarget = [...attEvals].sort((a, b) => b.ehp - a.ehp)[0] || attEvals[0];

        freeItems.forEach(frItem => {
          const isFreeCarry = frItem.isTrueCarry;
          const freeHitMult = isFreeCarry ? 1.15 : 0.90;
          const freeSim = calcDamageAgainstSingleTarget(
            [frItem.ev], attFrontTarget, avgCcDur + 0.5, freeHitMult, true,
            defTools, attTools, true, false
          );
          totalFreeDefCounterDmg += freeSim.dmg;
          const targetEffHp = frItem.ev.totalHp + frItem.ev.simNow.ehpGained * 0.85 + (frItem.prof.isFrontline ? frItem.ev.totalHp * 0.25 : 0);
          perTargetResults.set(frItem.idx, {
            idx: frItem.idx,
            name: frItem.ev.champ.name,
            champId: frItem.ev.champ.id,
            img: `${HUD_STATE.baseUrl}/img/champion/${frItem.ev.champ.image.full}`,
            role: frItem.role,
            isStunned: false,
            hasCleanse: false,
            effCcSec: 0,
            maxHp: Math.round(frItem.ev.totalHp),
            targetEffHp,
            armor: Math.round(frItem.ev.totalArmor),
            mr: Math.round(frItem.ev.totalMr),
            dps: Math.round(frItem.ev.dps),
            dmgTakenInStun: 0,
            hpAfterStun: targetEffHp,
            hpRemainingPct: 100,
            killedInStun: false,
            killedPostStun: false,
            deathTimeSec: null,
            dmgDealt: Math.round(freeSim.dmg),
            nullifiedDmg: 0
          });
        });

        // Fase B (Pós-Stun): sobreviventes devolvem dano enquanto os atacantes ficam em recarga parcial de burst
        const remSec = Math.max(1.5, totalFightSec - avgCcDur);
        const carriesKilledInStun = focusOrderedStunned.filter(x => perTargetResults.get(x.idx)?.killedInStun && x.isTrueCarry).length;
        const attCooldownFactor = carriesKilledInStun > 0 ? 0.86 : (casualtiesInStun.length > 0 ? 0.74 : 0.62);
        const attSurvivalMult = Math.max(0.28, 1 - ((totalFreeDefCounterDmg * 0.95) / Math.max(1, attHpPool)));

        let totalPhaseBAttDmg = 0;
        const survivingDefItems = indexedDefs.filter(d => !perTargetResults.get(d.idx)?.killedInStun);

        survivingDefItems.forEach(svItem => {
          const rec = perTargetResults.get(svItem.idx);
          const hpFrac = rec.hpAfterStun / Math.max(1, rec.targetEffHp);
          const activeRatio = (!rec.isStunned && svItem.isTrueCarry) ? 1.15 : (rec.isStunned ? (0.52 + 0.40 * hpFrac) : 0.95);
          const svOut = calcDamageAgainstSingleTarget(
            [svItem.ev], attFrontTarget, remSec, activeRatio, false,
            defTools, attTools, true, false
          );
          rec.dmgDealt += Math.round(svOut.dmg);
          totalPhaseBDefDmg += svOut.dmg;
        });

        const orderedSurvivors = [...survivingDefItems].sort((a, b) =>
          perTargetResults.get(a.idx).hpAfterStun - perTargetResults.get(b.idx).hpAfterStun
        );

        let phaseBBudgetLeft = 0.92 + singleFocusPool * 0.40;
        orderedSurvivors.forEach((svItem) => {
          if (phaseBBudgetLeft <= 0.02) return;
          const rec = perTargetResults.get(svItem.idx);
          const vsSurv = calcDamageAgainstSingleTarget(
            attEvals, svItem.ev, remSec, attSurvivalMult * attCooldownFactor, false,
            attTools, defTools, svItem.prof.isFrontline, false
          );
          const neededToKill = vsSurv.dmg > 0 ? (rec.hpAfterStun / vsSurv.dmg) : 99;
          const spent = Math.min(phaseBBudgetLeft, neededToKill);
          phaseBBudgetLeft = Math.max(0, phaseBBudgetLeft - spent);

          const bDmgOnThis = spent * vsSurv.dmg;
          totalPhaseBAttDmg += Math.min(rec.hpAfterStun, bDmgOnThis);
          const finalHp = Math.max(0, rec.hpAfterStun - bDmgOnThis);
          rec.hpRemainingPct = Math.round((finalHp / Math.max(1, rec.targetEffHp)) * 100);
          if (finalHp <= rec.targetEffHp * 0.01) {
            rec.hpRemainingPct = 0;
            rec.killedPostStun = true;
            rec.deathTimeSec = Number((avgCcDur + remSec * (spent / Math.max(0.1, spent + phaseBBudgetLeft))).toFixed(1));
            rec.dmgDealt = Math.round(rec.dmgDealt * 0.55);
            casualtiesPostStun.push(`${rec.name} (${rec.role}, ${rec.deathTimeSec}s)`);
          }
        });

        targetBreakdown = indexedDefs.map(d => perTargetResults.get(d.idx));

        const totalDefBaseDps = Math.max(1, defEvals.reduce((s, e) => s + e.dps, 0));
        const eliminatedDefDps = targetBreakdown
          .filter(t => t.killedInStun || t.killedPostStun)
          .reduce((s, t) => s + t.dps * (t.killedInStun ? 0.72 : 0.45), 0);
        const crippledDefDps = targetBreakdown
          .filter(t => !t.killedInStun && !t.killedPostStun && t.isStunned)
          .reduce((s, t) => s + t.dps * (1 - t.hpRemainingPct / 100) * 0.28, 0);
        const dpsEliminatedFrac = (eliminatedDefDps + crippledDefDps) / totalDefBaseDps;

        const totalAttDmg = (totalPhaseAAttDmg + totalPhaseBAttDmg) * (0.90 + (attTfTeamMult - 1) * 0.55);
        const totalDefDmg = (totalFreeDefCounterDmg + totalPhaseBDefDmg) * (0.90 + (defTfTeamMult - 1) * 0.55);

        const attPowerIndex = (totalAttDmg / Math.max(1, defHpPool)) * 0.68 + (dpsEliminatedFrac * 0.34) + (reachQuality - 0.85) * 0.18;
        const defPowerIndex = (totalDefDmg / Math.max(1, attHpPool)) * 0.82 + (defTools.peelStrength * 0.075) + 0.14;

        // Curva logística sem saturação: engage bom ~60–75%, contra-ataque/peel ~25–42%!
        const attWinPct = logisticWinPct(attPowerIndex, defPowerIndex, 1.15);
        tfBluePct = attIsBlue ? attWinPct : Number((100 - attWinPct).toFixed(1));

        const stunnedNamesWithRoles = stunnedItems.map(d => `${d.ev.champ.name} (${d.role}: ${Math.round(d.ev.totalHp)} HP, ${Math.round(d.ev.totalArmor)} ARM)`).join(', ');
        const freeNamesWithRoles = freeItems.map(d => `${d.ev.champ.name} (${d.role}: ${Math.round(d.ev.dps)} DPS)`).join(', ');
        const initName = attTools.bestInitiator ? `${attTools.bestInitiator.name} — ${attTools.bestInitiator.skill}` : `Iniciador do ${attName}`;

        explanations.push(`<span class="text-amber-300 font-mono font-bold">[ALVOS NO CC • ${stunnedCount}x / ~${avgCcDur.toFixed(2)}s]</span> <strong>${stunnedNamesWithRoles}</strong> via ${initName}${isKnockup ? ' (Knockup ignora Tenacidade)' : ''}.`);
        explanations.push(`<span class="text-sky-400 font-mono font-bold">[DANO NO CC]</span> ${attName} encaixa <strong>+${totalFreeAAs} AAs livres</strong> + burst causando <strong>${Math.round(totalPhaseAAttDmg).toLocaleString('pt-BR')}</strong> dmg pós-mitigação e anulando <strong>${Math.round(totalNullifiedDmg).toLocaleString('pt-BR')}</strong> de resposta.`);

        if (casualtiesInStun.length > 0) {
          explanations.push(`<span class="text-rose-400 font-mono font-bold">[ABATE NO STUN]</span> <strong>${casualtiesInStun.join(', ')}</strong> eliminado(s) antes de sair do CC (<strong>0 DPS no resto da luta</strong>).${casualtiesPostStun.length > 0 ? ` Sequência pós-CC abate: <strong>${casualtiesPostStun.join(', ')}</strong>.` : ''}`);
        } else {
          explanations.push(`<span class="text-zinc-300 font-mono font-bold">[SOBREVIVÊNCIA]</span> Resistências/HP${freeEnchanters > 0 ? ' + peel/escudos' : ''} de <strong>${stunnedItems.map(x => x.ev.champ.name).join(', ')}</strong> absorveram o burst inicial.${casualtiesPostStun.length > 0 ? ` Pós-CC cai: <strong>${casualtiesPostStun.join(', ')}</strong>.` : ''}`);
        }

        if (freeItems.length > 0) {
          explanations.push(`<span class="text-emerald-400 font-mono font-bold">[LIVRES DO CC • ${freeItems.length}x]</span> <strong>${freeNamesWithRoles}</strong> devolveram <strong>${Math.round(totalFreeDefCounterDmg + totalPhaseBDefDmg).toLocaleString('pt-BR')}</strong> de dano livre.`);
        }
      }

      const tfRedPct = Number((100 - tfBluePct).toFixed(1));
      const deltaBlue = Number((tfBluePct - neutralBluePct).toFixed(1));

      return {
        tfBluePct,
        tfRedPct,
        neutralBluePct,
        deltaBlue,
        blueTools,
        redTools,
        attIsBlue,
        attName,
        defName,
        targetBreakdown,
        explanations
      };
    }

    function renderTeamFightSimulator(tfRes) {
      const container = document.getElementById('tf-simulator-output');
      const stripEl = document.getElementById('tf-targets-strip');
      if (!container) return;

      if (stripEl && tfRes.targetBreakdown?.length) {
        const sc = HUD_STATE.tfScenario;
        stripEl.innerHTML = `
          <div class="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span class="text-[11px] font-mono font-bold text-zinc-200 uppercase tracking-wider">
              Alvos Defensores (${tfRes.defName}) — Clique para Alternar Quem Tomou o CC
            </span>
            <span class="font-mono text-[10px] text-zinc-400">
              Modo: <strong class="text-zinc-200">${sc.initiator === 'neutral' ? 'Neutra (Sem CC)' : sc.targetFocus === 'carries' ? 'Foco Carries' : sc.targetFocus === 'frontline' ? 'Foco Frontline' : 'Manual'}</strong>
            </span>
          </div>
          <div class="grid grid-cols-1 sm:grid-cols-5 gap-2">
            ${tfRes.targetBreakdown.map(t => {
              const isDead = t.killedInStun || t.killedPostStun;
              const borderCls = t.isStunned
                ? (t.killedInStun ? 'border-rose-500/60 bg-rose-500/10' : 'border-amber-400/50 bg-amber-500/10')
                : 'border-white/[0.07] bg-[#0c0d12] hover:border-white/[0.18]';
              const statusBadge = t.isStunned
                ? `<span class="px-1.5 py-0.5 rounded bg-amber-400 text-zinc-950 font-mono font-extrabold text-[9px] uppercase">STUN ${t.effCcSec}s</span>`
                : `<span class="px-1.5 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 font-mono font-bold text-[9px] uppercase">LIVRE</span>`;

              const outcomeLabel = t.killedInStun
                ? `<span class="text-rose-400 font-bold">Abatido no CC (${t.deathTimeSec}s)</span>`
                : t.killedPostStun
                  ? `<span class="text-amber-300 font-bold">Abatido pós-CC (${t.deathTimeSec}s)</span>`
                  : `<span class="text-emerald-400 font-semibold">Vivo (${t.hpRemainingPct}% HP)</span>`;

              return `
                <button onclick="toggleTfManualTarget(${t.idx})" class="text-left rounded-xl p-2.5 border ${borderCls} transition flex flex-col justify-between space-y-2">
                  <div class="flex items-center justify-between gap-1">
                    <span class="font-mono text-[10px] font-bold text-zinc-500">${t.role}</span>
                    ${statusBadge}
                  </div>
                  <div class="flex items-center gap-2">
                    <img src="${t.img}" alt="${t.name}" class="w-10 h-10 rounded-lg border ${t.isStunned ? 'border-amber-400/60' : 'border-white/[0.10]'} object-cover shrink-0 ${isDead ? 'grayscale opacity-70' : ''}" />
                    <div class="min-w-0">
                      <div class="font-bold text-xs text-zinc-100 truncate">${t.name}</div>
                      <div class="text-[10px] font-mono text-zinc-400">${t.maxHp} HP • ${t.armor} ARM</div>
                      <div class="text-[10px] font-mono text-sky-400">${t.dps} DPS</div>
                    </div>
                  </div>
                  <div class="space-y-1 pt-1.5 border-t border-white/[0.06] text-[10px] font-mono">
                    <div class="w-full h-1.5 bg-zinc-800 rounded-full overflow-hidden">
                      <div style="width:${t.hpRemainingPct}%" class="h-full ${isDead ? 'bg-rose-500' : t.hpRemainingPct < 40 ? 'bg-amber-400' : 'bg-emerald-400'}"></div>
                    </div>
                    <div class="flex items-center justify-between">
                      ${outcomeLabel}
                    </div>
                    <div class="text-[9px] text-zinc-500">
                      ${t.isStunned ? `Recebeu ${t.dmgTakenInStun} dmg no CC` : `Devolveu ${t.dmgDealt} dmg livre`}
                    </div>
                  </div>
                </button>
              `;
            }).join('')}
          </div>
        `;
      }

      const deltaStr = tfRes.deltaBlue === 0
        ? '0.0% (Neutra 8s)'
        : (tfRes.deltaBlue > 0 ? `+${tfRes.deltaBlue.toFixed(1)}% Azul` : `+${Math.abs(tfRes.deltaBlue).toFixed(1)}% Verm`);
      const deltaColor = tfRes.deltaBlue > 0 ? 'text-sky-400' : tfRes.deltaBlue < 0 ? 'text-rose-400' : 'text-zinc-400';

      container.innerHTML = `
        <div class="lg:col-span-5 bg-[#13151c] rounded-xl p-4 border border-white/[0.07] flex flex-col justify-between space-y-3">
          <div class="flex items-center justify-between text-xs">
            <span class="text-[11px] font-mono font-bold uppercase tracking-wider text-zinc-300">Resultado desta Team Fight</span>
            <span class="font-mono font-bold ${deltaColor}">${deltaStr}</span>
          </div>

          <div class="space-y-1.5">
            <div class="flex items-end justify-between font-mono">
              <div>
                <div class="text-[10px] text-zinc-500">AZUL</div>
                <div class="text-2xl font-extrabold text-sky-400">${tfRes.tfBluePct.toFixed(1)}%</div>
              </div>
              <div class="text-center text-[10px] text-zinc-500 pb-1">
                Base Neutra: ${tfRes.neutralBluePct.toFixed(1)}% / ${(100 - tfRes.neutralBluePct).toFixed(1)}%
              </div>
              <div class="text-right">
                <div class="text-[10px] text-zinc-500">VERM</div>
                <div class="text-2xl font-extrabold text-rose-400">${tfRes.tfRedPct.toFixed(1)}%</div>
              </div>
            </div>
            <div class="w-full h-2.5 bg-rose-500/80 rounded-full overflow-hidden flex">
              <div style="width:${tfRes.tfBluePct}%" class="bg-sky-400 transition-all duration-300"></div>
            </div>
          </div>

          <div class="grid grid-cols-2 gap-2 pt-2 border-t border-white/[0.06] text-[11px]">
            <div class="bg-[#0c0d12] rounded-lg p-2.5 border border-white/[0.06] space-y-0.5">
              <div class="font-mono text-[10px] font-bold text-sky-400 uppercase mb-1">Time Azul</div>
              <div class="text-zinc-300"><strong>Engage:</strong> ${tfRes.blueTools.engagers.length ? tfRes.blueTools.engagers.join(', ') : 'Nenhum AoE'}</div>
              <div class="text-zinc-400"><strong>Follow:</strong> ${tfRes.blueTools.followUps.length ? tfRes.blueTools.followUps.join(', ') : 'Single'}</div>
              <div class="text-zinc-500"><strong>Peel:</strong> ${tfRes.blueTools.disengagers.length ? tfRes.blueTools.disengagers.join(', ') : 'Nenhum'}</div>
            </div>
            <div class="bg-[#0c0d12] rounded-lg p-2.5 border border-white/[0.06] space-y-0.5">
              <div class="font-mono text-[10px] font-bold text-rose-400 uppercase mb-1">Time Vermelho</div>
              <div class="text-zinc-300"><strong>Engage:</strong> ${tfRes.redTools.engagers.length ? tfRes.redTools.engagers.join(', ') : 'Nenhum AoE'}</div>
              <div class="text-zinc-400"><strong>Follow:</strong> ${tfRes.redTools.followUps.length ? tfRes.redTools.followUps.join(', ') : 'Single'}</div>
              <div class="text-zinc-500"><strong>Peel:</strong> ${tfRes.redTools.disengagers.length ? tfRes.redTools.disengagers.join(', ') : 'Nenhum'}</div>
            </div>
          </div>
        </div>

        <div class="lg:col-span-7 bg-[#13151c] rounded-xl p-4 border border-white/[0.07] space-y-2">
          <div class="text-[11px] font-mono font-bold uppercase tracking-wider text-zinc-300">Log Físico por Alvo (CC, Mitigação & Abates)</div>
          <ul class="space-y-1.5 text-xs text-zinc-300 leading-relaxed">
            ${tfRes.explanations.map(ex => `<li class="bg-[#0c0d12] rounded-lg px-3 py-2 border border-white/[0.06]">${ex}</li>`).join('')}
          </ul>
        </div>
      `;
    }

    function recalculateLiveMatch() {
      runOracleHooks('recalculateLiveMatch', 'before');
      const _r = _recalculateLiveMatchCore.apply(this, arguments);
      runOracleHooks('recalculateLiveMatch', 'after');
      return _r;
    }
    function _recalculateLiveMatchCore() {
      const match = HUD_STATE.currentMatch;
      const allMatchKeys = [...(match.blueTeam || []).map(p => p?.champKey), ...(match.redTeam || []).map(p => p?.champKey)].filter(Boolean);
      ensureChampBinsLoaded(allMatchKeys, () => {
        if (HUD_STATE.activePhase === 'live') recalculateLiveMatch();
      });

      try { renderLiveHome(); } catch (e) { console.warn('Live home:', e); }
      const stageOverride = document.getElementById('lane-eval-stage').value;
      const resolveStageLvl = (p) => {
        if (stageOverride === 'lvl3') return 3;
        if (stageOverride === 'lvl6') return 6;
        if (stageOverride === 'lvl18') return p.assignedRole === 'TOP' ? 20 : 18;
        return null;
      };

      const blueEvals = match.blueTeam.map(p => p ? evaluatePlayerPower(p, resolveStageLvl(p)) : null);
      const redEvals = match.redTeam.map(p => p ? evaluatePlayerPower(p, resolveStageLvl(p)) : null);
      const bTeamClean = match.blueTeam.filter(Boolean);
      const rTeamClean = match.redTeam.filter(Boolean);
      const bEvalsClean = blueEvals.filter(Boolean);
      const rEvalsClean = redEvals.filter(Boolean);
      const sumMetric = (arr, key) => arr.reduce((acc, item) => acc + (item ? item[key] : 0), 0);

      const blueEarly = sumMetric(blueEvals, 'earlyScore');
      const redEarly = sumMetric(redEvals, 'earlyScore');
      const blueMid = sumMetric(blueEvals, 'midScore');
      const redMid = sumMetric(redEvals, 'midScore');
      const blueLate = sumMetric(blueEvals, 'lateScore');
      const redLate = sumMetric(redEvals, 'lateScore');

      if (bTeamClean.length && rTeamClean.length) {
        try { applyAutoTeamFight({ ...match, blueTeam: bTeamClean, redTeam: rTeamClean }, bEvalsClean, rEvalsClean); } catch (e) { console.warn('TF auto:', e); }
      }
      const tfRes = (bTeamClean.length && rTeamClean.length)
        ? evaluateTeamFightScenario(bTeamClean, rTeamClean, bEvalsClean, rEvalsClean, 50)
        : { tfBluePct: 50, tfRedPct: 50, neutralBluePct: 50, deltaBlue: 0, blueTools: { engagers: [], followUps: [], disengagers: [] }, redTools: { engagers: [], followUps: [], disengagers: [] }, attIsBlue: true, attName: 'Time Azul', defName: 'Time Vermelho', targetBreakdown: [], explanations: ['Aguardando jogadores em ambos os lados (ex.: Modo Treino 1v0).'] };
      const laneProbs = [];
      match.blueTeam.forEach((bp, i) => {
        if (bp && match.redTeam[i] && blueEvals[i] && redEvals[i]) {
          laneProbs.push(evaluateLaneMatchup1v1(bp, match.redTeam[i], blueEvals[i], redEvals[i]).blueLaneProb);
        }
      });
      const avgLaneBluePct = laneProbs.length ? (laneProbs.reduce((s, v) => s + v, 0) / laneProbs.length) : 50;
      const blueWinPct = Math.min(89, Math.max(11, Number((tfRes.neutralBluePct * 0.60 + avgLaneBluePct * 0.40).toFixed(1))));
      const redWinPct = Number((100 - blueWinPct).toFixed(1));

      document.getElementById('blue-win-pct').textContent = `${blueWinPct.toFixed(1)}%`;
      document.getElementById('red-win-pct').textContent = `${redWinPct.toFixed(1)}%`;
      document.getElementById('main-win-bar').style.width = `${blueWinPct}%`;

      const blueFavored = blueWinPct >= redWinPct;
      const diffPct = Math.abs(blueWinPct - 50);
      document.getElementById('overall-verdict-title').textContent = blueFavored
        ? `Time Azul Favorecido (${blueWinPct.toFixed(1)}%)`
        : `Time Vermelho Favorecido (${redWinPct.toFixed(1)}%)`;

      document.getElementById('win-margin-tag').textContent =
        diffPct < 3 ? 'Partida Equilibrada (50/50)' :
        diffPct < 8 ? 'Vantagem Moderada' : 'Forte Vantagem Matemática';

      const blueGold = sumMetric(blueEvals, 'itemGold') + 2500;
      const redGold = sumMetric(redEvals, 'itemGold') + 2500;
      document.getElementById('blue-gold-est').textContent = `${blueGold.toLocaleString('pt-BR')}g`;
      document.getElementById('red-gold-est').textContent = `${redGold.toLocaleString('pt-BR')}g`;

      const blueEhp = sumMetric(blueEvals, 'ehp');
      const redEhp = sumMetric(redEvals, 'ehp');
      const blueDps = sumMetric(blueEvals, 'dps');
      const redDps = sumMetric(redEvals, 'dps');
      const blueCc = sumMetric(blueEvals, 'ccScore');
      const redCc = sumMetric(redEvals, 'ccScore');

      const insights = [
        {
          title: 'Frontline & EHP Total',
          text: blueEhp >= redEhp
            ? `Azul tem +${Math.round(blueEhp - redEhp).toLocaleString('pt-BR')} EHP p/ sustentar frente.`
            : `Vermelho tem +${Math.round(redEhp - blueEhp).toLocaleString('pt-BR')} EHP na frente.`
        },
        {
          title: 'DPS Sustentado',
          text: blueDps >= redDps
            ? `Azul projeta ${Math.round(blueDps)} DPS vs ${Math.round(redDps)} do Vermelho.`
            : `Vermelho projeta ${Math.round(redDps)} DPS vs ${Math.round(blueDps)} do Azul.`
        },
        {
          title: 'Controle de Grupo (CC)',
          text: blueCc >= redCc
            ? `Maior controle/engage Azul (${blueCc.toFixed(1)} vs ${redCc.toFixed(1)}).`
            : `Maior controle/engage Vermelho (${redCc.toFixed(1)} vs ${blueCc.toFixed(1)}).`
        },
        {
          title: 'Escalonamento Temporal',
          text: (blueLate / (blueLate + redLate)) > (blueEarly / (blueEarly + redEarly))
            ? 'Azul escala superior no Late; Vermelho precisa acelerar.'
            : 'Vermelho escala superior no Late; Azul tem janela inicial.'
        }
      ];

      document.getElementById('match-key-insights').innerHTML = insights.map(ins => `
        <div class="bg-[#13151c] border border-white/[0.07] rounded-lg px-3 py-2">
          <div class="text-[10px] font-mono font-bold uppercase text-zinc-300">${ins.title}</div>
          <p class="text-[11px] text-zinc-400 mt-0.5 leading-snug">${ins.text}</p>
        </div>
      `).join('');

      const renderPhaseCard = (label, timeStr, bVal, rVal) => {
        const bPct = Math.round(50 + ((bVal / Math.max(1, bVal + rVal)) - 0.5) * 140);
        const clampedB = Math.min(85, Math.max(15, bPct));
        const clampedR = 100 - clampedB;
        const winBlue = clampedB >= clampedR;
        return `
          <div class="bg-[#0c0d12] rounded-lg p-2 border border-white/[0.06] space-y-1">
            <div class="text-[10px] font-bold text-zinc-200">${label}</div>
            <div class="text-[9px] text-zinc-500 font-mono">${timeStr}</div>
            <div class="font-mono text-xs font-extrabold ${winBlue ? 'text-sky-400' : 'text-rose-400'}">
              ${winBlue ? `Azul ${clampedB}%` : `Verm ${clampedR}%`}
            </div>
            <div class="w-full h-1 bg-rose-500/80 rounded-full overflow-hidden flex">
              <div style="width:${clampedB}%" class="bg-sky-400"></div>
            </div>
          </div>
        `;
      };

      document.getElementById('game-phases-cards').innerHTML =
        renderPhaseCard('Early', '0–15m', blueEarly, redEarly) +
        renderPhaseCard('Mid', '15–25m', blueMid, redMid) +
        renderPhaseCard('Late', '25m+', blueLate, redLate);

      const blueBurst = sumMetric(blueEvals, 'burst');
      const redBurst = sumMetric(redEvals, 'burst');
      const radarMetrics = [
        { label: 'EHP', b: blueEhp, r: redEhp },
        { label: 'DPS', b: blueDps, r: redDps },
        { label: 'Burst', b: blueBurst, r: redBurst },
        { label: 'CC', b: blueCc, r: redCc }
      ];

      document.getElementById('team-radar-bars').innerHTML = radarMetrics.map(rm => {
        const pctB = Math.round((rm.b / Math.max(1, rm.b + rm.r)) * 100);
        return `
          <div class="text-xs">
            <div class="flex justify-between text-[10px] font-mono mb-0.5">
              <span class="text-sky-400 font-semibold">${Math.round(rm.b).toLocaleString('pt-BR')}</span>
              <span class="text-zinc-500">${rm.label}</span>
              <span class="text-rose-400 font-semibold">${Math.round(rm.r).toLocaleString('pt-BR')}</span>
            </div>
            <div class="w-full h-1.5 bg-rose-500/75 rounded-full overflow-hidden flex">
              <div style="width:${pctB}%" class="bg-sky-400 transition-all duration-300"></div>
            </div>
          </div>
        `;
      }).join('');

      renderTeamFightSimulator(tfRes);
      renderRuneOptimizer(blueEvals, redEvals);
      renderLaneMatchups(blueEvals, redEvals);
    }

    /**
     * ============================================================================
     * BOT LANE 2v2 REALISTA — 100% API (v4.0)
     * - Encantadores e itens de suporte (lidos do XML) protegem o ADC e amplificam DPS
     * - Suportes magos frágeis são puníveis por duplas de Engage
     * ============================================================================
     */
    function evaluateBotLane2v2(bAdcP, bSupP, rAdcP, rSupP, bAdcEv, bSupEv, rAdcEv, rSupEv) {
      if (!bAdcEv || !bSupEv || !rAdcEv || !rSupEv) return null;
      const enchanterSet = (typeof ENCHANTER_CHAMPS !== 'undefined') ? ENCHANTER_CHAMPS : new Set();

      const classifySup = (supEv) => {
        const id = supEv.champ.id;
        const prof = getChampTacticalProfile(supEv.champ);
        if (enchanterSet.has(id) || supEv.combatProfile?.isEnchanter || DISENGAGE_PEEL_CHAMPS.has(id)) return 'Peel/Proteção';
        if (prof.isEngage || supEv.tags?.includes('Tank')) return 'Engage'; // v4.1.6 (P8): AOE_ENGAGE_CHAMPS é largo demais (Lux, Nami, Sona, Soraka...)
        if (prof.isPoke || supEv.tags?.includes('Mage')) return 'Poke';
        return 'Utilidade';
      };

      const calcDuoOutput = (adcP, supP, adcEv, supEv, enemyAdcEv, enemySupEv) => {
        const myStyle = classifySup(supEv);
        const enemyStyle = classifySup(enemySupEv);
        const isEnchanter = enchanterSet.has(supEv.champ.id) || Boolean(supEv.combatProfile?.isEnchanter);
        const isPeel = DISENGAGE_PEEL_CHAMPS.has(supEv.champ.id);
        const isEngage = myStyle === 'Engage';

        const hasCleanse = adcP.spell1Id === 1 || adcP.spell2Id === 1;
        const peelCcMit = (isPeel ? 0.68 : isEnchanter ? 0.80 : 1.0) * (hasCleanse ? 0.45 : 1.0);
        const incCcOnMyAdc = Math.min(1.85, ((enemySupEv.kitCcSec || 0) * 0.72 + (enemyAdcEv.kitCcSec || 0) * 0.28) * peelCcMit);

        const enemySupIsSquishyMage = enemyStyle === 'Poke' && (enemySupEv.ehp < enemyAdcEv.ehp * 1.15);
        const focusTarget = (isEngage && enemySupIsSquishyMage) ? enemySupEv : enemyAdcEv;

        const adcSim = simulateCombatWindow(adcEv, focusTarget, adcP.keystoneId, 5.0, { isMultiTarget: true, incomingCcSec: incCcOnMyAdc });
        const supSim = simulateCombatWindow(supEv, focusTarget, supP.keystoneId, 5.0, { isMultiTarget: true });

        const hasSupportBuffItem = (supEv.healShieldPowerPct || 0) >= 8 || (supEv.itemExts || []).some(x => x.ext?.hasAllyShieldOrHeal);
        const enchanterDpsBoost = isEnchanter ? (1.13 + (hasSupportBuffItem ? 0.08 : 0)) : (hasSupportBuffItem ? 1.05 : 1.0);

        const ccChainSec = Math.min(2.6, (supEv.kitCcSec || 0) * 0.72 + (adcEv.kitCcSec || 0) * 0.35);
        const engageWindowBonus = (isEngage ? 1.12 : 1.0) * (enemySupIsSquishyMage && isEngage ? 1.12 : 1.0);

        const duoSpells = [adcP.spell1Id, adcP.spell2Id, supP.spell1Id, supP.spell2Id];
        const hasExh = duoSpells.includes(3);
        const hasIgn = duoSpells.includes(14);
        const hasHeal = duoSpells.includes(7);
        const hasBar = duoSpells.includes(21);
        const avgLvl = (adcEv.lvl + supEv.lvl) / 2;
        const frac = Math.min(1, (avgLvl - 1) / 17);
        const ignDmg = hasIgn ? (70 + 340 * frac) : 0;

        const hsMult = 1 + (supEv.healShieldPowerPct || 0) / 100;
        const enchanterProtection = isEnchanter ? (175 + avgLvl * 26 + (supEv.totalAp || 0) * 0.75) * hsMult : 0;
        const peelProtection = isPeel ? (95 + avgLvl * 14) : 0;
        const spellProtection = (hasHeal ? (145 + 410 * frac) : 0) + (hasBar ? (115 + 310 * frac) : 0) + (hasExh ? enemyAdcEv.dps * 3.0 * 0.32 : 0);
        const duoShield = spellProtection + enchanterProtection + peelProtection + (supSim.allyEhpGained || 0);

        const myRange = (adcEv.range || 550) + (myStyle === 'Poke' ? 90 : 0);
        const enRange = (enemyAdcEv.range || 550) + (enemyStyle === 'Poke' ? 90 : 0);
        const pokeLead = Math.max(0, myRange - enRange);
        const pokeSustainTax = (enemyStyle === 'Peel/Proteção') ? 0.45 : 1.0;
        const prePokeDmg = pokeLead >= 50 ? Math.min(190, pokeLead * 0.65) * pokeSustainTax : 0;

        const totalOffense = (adcSim.totalDmg * enchanterDpsBoost + supSim.totalDmg * 0.92) * engageWindowBonus + ignDmg + prePokeDmg;
        const targetPool = focusTarget.totalHp + (focusTarget.simNow?.ehpGained || 0);
        const dps5 = totalOffense / 5.0;

        return {
          totalOffense,
          ccChainSec,
          duoShield,
          targetPool,
          focusTargetHp: focusTarget.totalHp,
          hasExh,
          hasIgn,
          hasHeal,
          burst3: Math.round(adcSim.burst3s * enchanterDpsBoost + supSim.burst3s * 0.92),
          ttkAdc: ((enemyAdcEv.totalHp + (enemyAdcEv.simNow?.ehpGained || 0)) / Math.max(1, dps5)),
          ttkSup: ((enemySupEv.totalHp + (enemySupEv.simNow?.ehpGained || 0)) / Math.max(1, dps5)),
          adcRange: adcEv.range,
          hp: Math.round(adcEv.totalHp + supEv.totalHp),
          style: myStyle,
          spells: duoSpells
        };
      };

      const bDuo = calcDuoOutput(bAdcP, bSupP, bAdcEv, bSupEv, rAdcEv, rSupEv);
      const rDuo = calcDuoOutput(rAdcP, rSupP, rAdcEv, rSupEv, bAdcEv, bSupEv);

      const bScore = bDuo.totalOffense / Math.max(1, bDuo.focusTargetHp + rDuo.duoShield);
      const rScore = rDuo.totalOffense / Math.max(1, rDuo.focusTargetHp + bDuo.duoShield);

      const z = Math.log(Math.max(0.05, bScore) / Math.max(0.05, rScore)) * 1.15;
      const blue2v2Pct = Math.min(82, Math.max(18, Math.round(100 / (1 + Math.exp(-z)))));

      return {
        blue2v2Pct,
        red2v2Pct: 100 - blue2v2Pct,
        bCc: bDuo.ccChainSec.toFixed(1),
        rCc: rDuo.ccChainSec.toFixed(1),
        bDmg: Math.round(bDuo.totalOffense),
        rDmg: Math.round(rDuo.totalOffense),
        b: bDuo,
        r: rDuo
      };
    }

    function renderLaneMatchups(blueEvals, redEvals) {
      const container = document.getElementById('lane-matchups-container');
      const match = HUD_STATE.currentMatch;
      const myRole = HUD_STATE.draft.userRole;

      const laneRows = match.blueTeam.map((blueP, idx) => {
        const redP = match.redTeam[idx];
        const bEval = blueEvals[idx];
        const rEval = redEvals[idx];
        if (!blueP || !redP || !bEval || !rEval) return '';

        const isMyLane = blueP.assignedRole === myRole || blueP.isMe || redP.isMe;
        const m1v1 = evaluateLaneMatchup1v1(blueP, redP, bEval, rEval);
        const blueLaneProb = m1v1.blueLaneProb;
        const redLaneProb = m1v1.redLaneProb;
        const blueWinsLane = blueLaneProb >= redLaneProb;

        const statusBadge = m1v1.isDisputed
          ? '<span class="px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-500/35 text-amber-300 text-[9px] font-mono font-bold uppercase">Disputada</span>'
          : (blueWinsLane
            ? '<span class="px-1.5 py-0.5 rounded bg-sky-500/15 border border-sky-400/35 text-sky-300 text-[9px] font-mono font-bold uppercase">Azul</span>'
            : '<span class="px-1.5 py-0.5 rounded bg-rose-500/15 border border-rose-400/35 text-rose-300 text-[9px] font-mono font-bold uppercase">Verm</span>');

        const renderPlayerSide = (p, ev, team, isBlue) => {
          const champImg = `${HUD_STATE.baseUrl}/img/champion/${ev.champ.image.full}`;
          const sp1Obj = HUD_STATE.summonersById[p.spell1Id];
          const sp2Obj = HUD_STATE.summonersById[p.spell2Id];
          const sp1Img = sp1Obj ? `${HUD_STATE.baseUrl}/img/spell/${sp1Obj.image.full}` : '';
          const sp2Img = sp2Obj ? `${HUD_STATE.baseUrl}/img/spell/${sp2Obj.image.full}` : '';

          const runeObj = HUD_STATE.runesById[p.keystoneId];
          const runeImg = runeObj ? getOracleRuneIconUrl(runeObj.icon) : '';

          const itemsHtml = (p.items || []).map((itemId, slotIdx) => {
            const it = itemId ? HUD_STATE.itemsById[itemId] : null;
            const isQuestBootSlot = p.assignedRole === 'ADC' && slotIdx === 6;
            if (it) {
              return `
                <button onclick="openLiveItemModal('${team}', ${idx}, ${slotIdx})" title="${it.name}${isQuestBootSlot ? ' • Slot 7 Botas ADC' : ''} (Clique para alterar)" class="w-6 h-6 rounded border ${isQuestBootSlot ? 'border-sky-400/60' : 'border-white/[0.14]'} overflow-hidden bg-[#0c0d12] hover:scale-105 transition">
                  <img src="${HUD_STATE.baseUrl}/img/item/${it.image.full}" alt="${it.name}" class="w-full h-full object-cover" />
                </button>
              `;
            }
            return `
              <button onclick="openLiveItemModal('${team}', ${idx}, ${slotIdx})" title="${isQuestBootSlot ? 'Slot 7 Botas ADC (S16)' : 'Equipar Item'}" class="w-6 h-6 rounded border border-dashed ${isQuestBootSlot ? 'border-sky-400/40 text-sky-400' : 'border-white/[0.10] text-zinc-600'} hover:border-zinc-300 bg-[#0c0d12] hover:text-zinc-200 text-[9px] font-mono flex items-center justify-center transition">
                ${isQuestBootSlot ? 'B7' : '+'}
              </button>
            `;
          }).join('');

          return `
            <div class="flex flex-col gap-2 flex-1 min-w-0">
              <div class="flex items-center ${isBlue ? '' : 'sm:flex-row-reverse sm:text-right'} gap-2.5 min-w-0">
                <div class="relative shrink-0">
                  <img onclick="openDraftChampModal('sandbox', '${team}', ${idx})" title="Trocar campeão (${ev.champ.name})" src="${champImg}" alt="${ev.champ.name}" class="w-11 h-11 rounded-xl border ${isBlue ? 'border-sky-400/60' : 'border-rose-400/60'} hover:border-zinc-100 cursor-pointer object-cover transition shadow-sm" />
                  <button onclick="cyclePlayerLevel('${team}', ${idx})" oncontextmenu="event.preventDefault(); promptPlayerLevel('${team}', ${idx})" title="Clique p/ alternar Nível | Botão Direito p/ digitar" class="absolute -bottom-1 ${isBlue ? '-right-1' : '-left-1'} px-1.5 py-0.5 rounded bg-[#090b10] hover:bg-zinc-100 hover:text-zinc-950 border border-white/[0.20] text-[9px] font-mono font-bold text-zinc-200 transition">
                    Nv.${ev.lvl}
                  </button>
                </div>

                <div class="min-w-0 flex-1">
                  <div class="flex items-center flex-wrap gap-1.5 ${isBlue ? '' : 'sm:justify-end'}">
                    <span class="font-extrabold text-sm text-zinc-100 truncate">${ev.champ.name}</span>
                    ${p.isMe ? `<span class="px-1.5 py-0.5 rounded ${isBlue ? 'bg-sky-500/20 text-sky-300' : 'bg-rose-500/20 text-rose-300'} text-[8px] font-mono font-bold uppercase">VOCÊ</span>` : ''}
                    ${ev.kitHook?.type === 'infiniteStack' ? `
                      <button onclick="cyclePlayerStacks('${team}', ${idx})" oncontextmenu="event.preventDefault(); promptPlayerStacks('${team}', ${idx})" title="Clique p/ alternar | Botão Direito p/ digitar (${ev.kitHook.label})" class="px-1.5 py-0.5 rounded bg-amber-500/15 hover:bg-amber-500/25 border border-amber-400/40 text-amber-300 text-[9px] font-mono font-bold transition">
                        ${ev.stacksCount} ${ev.kitHook.unit}${p.customStacks == null ? '*' : ''}
                      </button>
                    ` : ''}
                  </div>
                  <div class="flex flex-wrap items-center ${isBlue ? '' : 'sm:justify-end'} gap-x-1.5 gap-y-0.5 text-[10px] font-mono text-zinc-400 mt-0.5 leading-tight">
                    <span>${Math.round(ev.totalHp)} HP</span>
                    <span class="text-zinc-600">·</span>
                    <span>${Math.round(ev.totalArmor)} ARM</span>
                    <span class="text-zinc-600">·</span>
                    <span>${Math.round(ev.totalMr)} MR</span>
                    <span class="text-zinc-600">·</span>
                    <span class="text-zinc-200 font-semibold">${Math.round(ev.dps)} DPS</span>
                    <span class="text-zinc-600">·</span>
                    <span>AS <span class="${ev.asCapped ? 'text-amber-300 font-bold' : 'text-zinc-300'}">${ev.realAs.toFixed(2)}</span></span>
                    <span class="text-zinc-600">·</span>
                    <span>Rng ${ev.range}</span>
                  </div>
                </div>
              </div>

              <div class="flex flex-wrap items-center ${isBlue ? 'justify-between' : 'sm:flex-row-reverse justify-between'} gap-2 bg-[#090b10]/70 rounded-lg px-2 py-1 border border-white/[0.05]">
                <div class="flex items-center gap-1.5 min-w-0">
                  <button onclick="cyclePlayerSpell('${team}', ${idx}, 1)" title="${ev.sp1.name} (Clique para trocar)" class="rounded hover:brightness-110 transition shrink-0">
                    ${sp1Img ? `<img src="${sp1Img}" class="w-5 h-5 rounded border border-white/[0.14]" />` : '<span class="w-5 h-5 rounded bg-zinc-800 block"></span>'}
                  </button>
                  <button onclick="cyclePlayerSpell('${team}', ${idx}, 2)" title="${ev.sp2.name} (Clique para trocar)" class="rounded hover:brightness-110 transition shrink-0">
                    ${sp2Img ? `<img src="${sp2Img}" class="w-5 h-5 rounded border border-white/[0.14]" />` : '<span class="w-5 h-5 rounded bg-zinc-800 block"></span>'}
                  </button>
                  <button onclick="togglePlayerBonePlating('${team}', ${idx})" title="Alternar sub-runa Osso Revestido (bloqueia 30–60 em 3 hits)" class="px-1.5 py-0.5 rounded border text-[9px] font-mono font-bold transition shrink-0 ${ev.hasBonePlating ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-300' : 'bg-[#0c0d12] border-white/[0.08] text-zinc-500 hover:text-zinc-300'}">
                    BP
                  </button>
                  <div class="flex items-center gap-1 bg-[#121622] px-1.5 py-0.5 rounded border border-white/[0.07] min-w-0" title="${escAttr(`${ev.keystone.name}: ${ev.keystone.stackRule}`)}">
                    ${runeImg ? `<img src="${runeImg}" alt="${ev.keystone.name}" class="w-3.5 h-3.5 shrink-0" />` : ''}
                    <span class="text-[10px] text-zinc-300 font-medium truncate max-w-[105px]">${ev.keystone.name}</span>
                  </div>
                </div>

                <div class="flex items-center gap-1 shrink-0">
                  ${itemsHtml}
                </div>
              </div>
            </div>
          `;
        };

        let duo2v2Banner = '';
        if (idx === 3 && match.blueTeam[4] && match.redTeam[4] && blueEvals[4] && redEvals[4]) {
          const b2v2 = evaluateBotLane2v2(blueP, match.blueTeam[4], redP, match.redTeam[4], bEval, blueEvals[4], rEval, redEvals[4]);
          if (b2v2) {
            duo2v2Banner = `
              <details class="group bg-[#13151c] border border-white/[0.07] rounded-xl px-3.5 py-2 text-xs">
                <summary class="cursor-pointer flex flex-wrap items-center justify-between gap-2 select-none">
                  <div class="flex items-center gap-2">
                    <span class="px-1.5 py-0.5 rounded bg-white/[0.06] text-zinc-200 font-mono text-[9px] font-bold uppercase">Bot 2v2</span>
                    <span class="text-zinc-300 text-xs">
                      <strong class="text-sky-400">${bEval.champ.name} + ${blueEvals[4].champ.name}</strong>
                      <span class="text-zinc-600 mx-1">vs</span>
                      <strong class="text-rose-400">${rEval.champ.name} + ${redEvals[4].champ.name}</strong>
                    </span>
                    <span class="hidden sm:inline text-[10px] font-mono text-zinc-500">• TTK ADC: ${b2v2.b.ttkAdc.toFixed(1)}s vs ${b2v2.r.ttkAdc.toFixed(1)}s</span>
                  </div>
                  <div class="flex items-center gap-2 font-mono font-bold text-xs">
                    <span class="text-sky-400">${b2v2.blue2v2Pct}%</span>
                    <div class="w-20 h-1.5 bg-rose-500/80 rounded-full overflow-hidden flex">
                      <div style="width:${b2v2.blue2v2Pct}%" class="bg-sky-400"></div>
                    </div>
                    <span class="text-rose-400">${b2v2.red2v2Pct}%</span>
                    <span class="text-[10px] text-zinc-500 group-open:rotate-180 transition-transform">▾</span>
                  </div>
                </summary>
                <div class="mt-2.5 pt-2.5 border-t border-white/[0.06] grid grid-cols-1 md:grid-cols-2 gap-2 text-[11px] text-zinc-300">
                  ${[['Azul', 'text-sky-400', b2v2.b, b2v2.r], ['Vermelho', 'text-rose-400', b2v2.r, b2v2.b]].map(([nm, cl, me, en]) => `<div class="bg-[#0c0d12] border border-white/[0.06] rounded-lg p-2.5 space-y-0.5">
                    <div class="font-bold ${cl}">Dupla ${nm} (${me.style})</div>
                    <div>Burst 3s: <strong>${me.burst3}</strong> • Dano 5s: <strong>${Math.round(me.totalOffense)}</strong> • CC: <strong>${me.ccChainSec.toFixed(1)}s</strong></div>
                    <div>TTK no ADC rival: <strong>${me.ttkAdc.toFixed(1)}s</strong> • no SUP: <strong>${me.ttkSup.toFixed(1)}s</strong></div>
                    <div class="text-zinc-500">${me.ttkAdc < en.ttkAdc - 0.5 ? 'Vence all-in 2v2: mata primeiro no CC.' : me.ttkAdc > en.ttkAdc + 0.5 ? 'Perde all-in puro: jogue curto/peça jungle.' : 'All-in 2v2 equilibrado: decide execução do CC.'}</div>
                  </div>`).join('')}
                </div>
              </details>
            `;
          }
        }

        const primaryNote = m1v1.notes[0] || '';

        return `
          <div class="bg-[#13151c] border ${isMyLane ? 'border-sky-400/45' : 'border-white/[0.07]'} rounded-xl p-3 space-y-2 transition">
            <div class="flex flex-col xl:flex-row items-stretch xl:items-center justify-between gap-3">
              ${renderPlayerSide(blueP, bEval, 'blue', true)}

              <div class="xl:w-44 shrink-0 bg-[#0c0d12] rounded-lg px-2.5 py-2 border border-white/[0.07] flex flex-col items-center justify-center text-center space-y-1">
                <div class="flex items-center justify-center gap-1.5">
                  <span class="text-[10px] font-mono font-bold uppercase text-zinc-300 tracking-wider">${blueP.assignedRole}</span>
                  ${statusBadge}
                  ${isMyLane ? '<span class="px-1 py-0.5 rounded bg-white/[0.08] text-zinc-100 text-[8px] font-mono font-bold">SUA</span>' : ''}
                </div>
                <div class="flex items-center justify-between w-full text-xs font-mono font-extrabold">
                  <span class="text-sky-400">${blueLaneProb}%</span>
                  <div class="flex-1 mx-2 h-1.5 bg-rose-500/80 rounded-full overflow-hidden flex">
                    <div style="width:${blueLaneProb}%" class="bg-sky-400 transition-all duration-300"></div>
                  </div>
                  <span class="text-rose-400">${redLaneProb}%</span>
                </div>
                <div class="grid grid-cols-2 gap-1 w-full text-[9px] font-mono">
                  <div class="bg-[#141720] rounded px-1.5 py-0.5 text-zinc-400">
                    3s: <strong class="${m1v1.shortBluePct >= 50 ? 'text-sky-400' : 'text-rose-400'}">${m1v1.shortBluePct}/${100 - m1v1.shortBluePct}</strong>
                  </div>
                  <div class="bg-[#141720] rounded px-1.5 py-0.5 text-zinc-400">
                    8s: <strong class="${m1v1.longBluePct >= 50 ? 'text-sky-400' : 'text-rose-400'}">${m1v1.longBluePct}/${100 - m1v1.longBluePct}</strong>
                  </div>
                </div>
              </div>

              ${renderPlayerSide(redP, rEval, 'red', false)}
            </div>

            <details ${isMyLane ? 'open' : ''} class="group pt-1.5 border-t border-white/[0.05] text-[11px]">
              <summary class="cursor-pointer flex flex-wrap items-center justify-between gap-2 text-zinc-400 hover:text-zinc-200 select-none">
                <span class="truncate max-w-2xl">${primaryNote}</span>
                <span class="font-mono text-[10px] text-zinc-500 shrink-0">ARM ef: ${m1v1.effArmorBlue}/${m1v1.effArmorRed} • Detalhes (${m1v1.notes.length}) <span class="inline-block group-open:rotate-180 transition-transform">▾</span></span>
              </summary>
              <ul class="mt-2 grid grid-cols-1 md:grid-cols-2 gap-1.5 text-[11px] text-zinc-300 leading-snug">
                ${m1v1.notes.map(n => `<li class="bg-[#0c0d12] border border-white/[0.06] rounded-lg px-2.5 py-1.5">${n}</li>`).join('')}
              </ul>
            </details>
          </div>
          ${duo2v2Banner}
        `;
      }).join('');

      container.innerHTML = laneRows;
    }