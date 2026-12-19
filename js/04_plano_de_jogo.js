    /**
     * ============================================================================
     * PLANO DE JOGO MATEMÁTICO & POR QUÊ (POWER-SPIKES, WIN CONDITION, PATHING/LANE, FARM & COOLDOWNS)
     * ============================================================================
     */
    function extractChampionSpellSummary(champKey, lvl = 6, abilityHaste = 0) {
      const bin = HUD_STATE.champBinsByKey[champKey];
      const cdragon = HUD_STATE.cdragonChampsByKey[champKey];
      const hook = KIT_MECHANICS_HOOKS[champKey];
      const labels = ['Q', 'W', 'E', 'R'];
      const ahMult = 100 / (100 + Math.max(0, abilityHaste));

      const getRankIdx = (slotIdx) => {
        if (slotIdx === 3) return lvl >= 16 ? 2 : lvl >= 11 ? 1 : 0;
        if (slotIdx === 0) return Math.min(4, Math.floor((lvl - 1) / 2));
        if (slotIdx === 2) return lvl >= 13 ? 4 : lvl >= 12 ? 3 : lvl >= 10 ? 2 : lvl >= 8 ? 1 : 0;
        return lvl >= 18 ? 4 : lvl >= 17 ? 3 : lvl >= 15 ? 2 : lvl >= 14 ? 1 : 0;
      };

      return labels.map((slotKey, idx) => {
        const bSp = bin?.spells?.[idx] || null;
        const cSp = cdragon?.parsedSpells?.[idx] || null;
        const rIdx = getRankIdx(idx);
        const rawCd = (bSp?.hasExplicitCd && bSp.cds?.[rIdx] > 1)
          ? bSp.cds[rIdx]
          : ((cSp?.cds?.[rIdx] && cSp.cds[rIdx] > 1) ? cSp.cds[rIdx] : (bSp?.cds?.[rIdx] || (idx === 3 ? 90 : 8)));
        const effCd = Number((rawCd * ahMult).toFixed(1));
        const baseDmg = Math.round(Math.max(bSp?.baseDmg?.[rIdx] || 0, cSp?.baseDmg?.[rIdx] || 0));
        const ccSec = Math.max(bSp?.hardCcSec?.[rIdx] || 0, cSp?.hardCcSec?.[rIdx] || 0);
        const silenceSec = Math.max(bSp?.silenceSec?.[rIdx] || 0, cSp?.silenceSec?.[rIdx] || 0);
        const isKnockup = Boolean(bSp?.isKnockup || cSp?.isKnockup);
        const dmgTypeRaw = cSp?.damageType || cdragon?.spellDmgTypes?.[idx] || '';
        const dmgType = dmgTypeRaw === 'TRUE_DAMAGE' ? 'Verdadeiro' : dmgTypeRaw === 'MAGIC_DAMAGE' ? 'Mágico' : dmgTypeRaw === 'PHYSICAL_DAMAGE' ? 'Físico' : dmgTypeRaw === 'MIXED_DAMAGE' ? 'Misto' : '';
        const name = cSp?.name || bSp?.key || slotKey;
        return { slotKey, name, rawCd, effCd, baseDmg, ccSec, silenceSec, isKnockup, dmgType, unlocked: idx < 3 || lvl >= 6 };
      });
    }

    function inspectSpikeLevel(idx) {
      const curve = HUD_STATE._lastSpikeCurve;
      const el = document.getElementById('spike-level-inspector');
      if (!curve || !curve[idx] || !el) return;
      const st = curve[idx];
      const myName = HUD_STATE._lastSpikeMyName || 'Você';
      const enName = HUD_STATE._lastSpikeEnName || 'Oponente';
      document.querySelectorAll('[data-spike-col]').forEach((btn, i) => {
        btn.classList.toggle('ring-1', i === idx);
        btn.classList.toggle('ring-sky-400/70', i === idx);
      });
      const edgeCls = st.myWinPct >= 52 ? 'text-emerald-400' : st.myWinPct <= 48 ? 'text-rose-400' : 'text-zinc-200';
      el.innerHTML = `
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="flex items-center gap-2">
            <span class="px-1.5 py-0.5 rounded bg-white/[0.06] font-mono font-bold text-zinc-100">${st.label}</span>
            <span class="font-mono font-bold ${edgeCls}">${st.myWinPct}% vs ${st.enWinPct}%</span>
            <span class="text-zinc-500">•</span>
            <span class="font-mono text-zinc-300">Curta 3s: <strong>${st.shortPct}%</strong></span>
            <span class="font-mono text-zinc-300">All-In 8s: <strong>${st.longPct}%</strong></span>
          </div>
          <div class="font-mono text-zinc-400">
            Dano 8s: <strong class="text-zinc-200">${Math.round(st.simMy8.totalDmg)}</strong> (${myName}) vs <strong class="text-zinc-200">${Math.round(st.simEn8.totalDmg)}</strong> (${enName}) • Burst 3s: <strong class="text-zinc-200">${Math.round(st.simMy8.burst3s)}</strong> vs <strong class="text-zinc-200">${Math.round(st.simEn8.burst3s)}</strong>
          </div>
        </div>
      `;
    }

    function renderLiveGamePlan(scoredCandidates, enemyLaner) {
      const container = document.getElementById('live-game-plan-container');
      const badgeEl = document.getElementById('gameplan-active-champ-badge');
      if (!container) return;

      const d = HUD_STATE.draft;
      const myRole = d.userRole;
      const mySide = d.userSide;
      const myRoleIdx = ROLES.indexOf(myRole);
      const myPicks = mySide === 'blue' ? d.bluePicks : d.redPicks;
      const theirPicks = mySide === 'blue' ? d.redPicks : d.bluePicks;

      const lockedMyKey = myPicks[myRoleIdx];
      const previewKey = HUD_STATE.previewGamePlanChampKey && HUD_STATE.championsByKey[HUD_STATE.previewGamePlanChampKey] ? HUD_STATE.previewGamePlanChampKey : null;
      const activeMyKey = previewKey || lockedMyKey || scoredCandidates?.[0]?.champ?.id || 'Camille';
      const myChamp = HUD_STATE.championsByKey[activeMyKey];
      if (!myChamp) return;

      // Sem pick inimigo na SUA rota não existe plano: nada de campeão "de referência" falso.
      if (!theirPicks[myRoleIdx]) {
        if (badgeEl) badgeEl.innerHTML = `Aguardando oponente de <strong>${myRole}</strong>`;
        container.innerHTML = `
          <div class="oracle-card border border-amber-500/25 rounded-2xl p-8 text-center space-y-3 max-w-xl mx-auto my-6">
            <div class="w-10 h-10 rounded-xl bg-amber-500/15 border border-amber-400/30 text-amber-300 flex items-center justify-center mx-auto font-mono font-bold text-sm">VS</div>
            <div class="text-sm font-bold text-zinc-100">Aguardando o Pick Inimigo de ${myRole}</div>
            <p class="text-xs text-zinc-400 leading-relaxed">
              O Plano de Jogo calcula power-spikes nível a nível (Nv.1–18), janelas de punição de cooldown em segundos e wave/pathing diretamente contra o adversário real da rota <strong>${myRole}</strong>.
            </p>
            <div class="pt-1 flex items-center justify-center gap-2">
              <button type="button" onclick="setAoVivoSubMode('pick', true)" class="px-3 py-1.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-xs font-semibold text-zinc-200 transition">Ver Recomendações</button>
              <button type="button" onclick="setAppMode('sandbox')" class="px-3 py-1.5 rounded-lg bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/40 text-xs font-semibold text-sky-300 transition">Testar Matchup no Sandbox →</button>
            </div>
          </div>`;
        return;
      }

      const enemyDirectKey = theirPicks[myRoleIdx] || neutralReferenceChamp(myRole, 1);
      const enemyChamp = HUD_STATE.championsByKey[enemyDirectKey] || enemyLaner || Object.values(HUD_STATE.championsByKey)[0];
      const isEnemyPlaceholder = !theirPicks[myRoleIdx];

      ensureChampBinsLoaded([myChamp.id, enemyChamp.id], () => {
        if (HUD_STATE.activePhase === 'draft') recalculateDraftOracle();
      });

      const myProf = getChampTacticalProfile(myChamp);
      const enProf = getChampTacticalProfile(enemyChamp);
      const myRec = ARCHETYPE_RECOMMENDATIONS[myProf.primaryTag] || ARCHETYPE_RECOMMENDATIONS.Fighter;
      const enRec = ARCHETYPE_RECOMMENDATIONS[enProf.primaryTag] || ARCHETYPE_RECOMMENDATIONS.Fighter;

      if (badgeEl) {
        const modePrefix = previewKey && previewKey !== lockedMyKey ? 'Prévia' : lockedMyKey ? 'Seu Pick' : 'Simulando #1';
        badgeEl.innerHTML = `${modePrefix}: <strong>${myChamp.name}</strong> (${myRole}) vs <strong>${enemyChamp.name}</strong>${isEnemyPlaceholder ? ' (Ref)' : ''}`;
      }

      // 1) Simula Curva de Power-Spike em 9 marcos do Nv.1 ao Nv.18
      const spikeLevels = [
        { lvl: 1, shortLbl: 'Nv.1', label: 'Nv.1 (Wave 1)', itemScale: 0 },
        { lvl: 2, shortLbl: 'Nv.2', label: 'Nv.2 (Prioridade)', itemScale: 0 },
        { lvl: 3, shortLbl: 'Nv.3', label: 'Nv.3 (Kit Base)', itemScale: 0 },
        { lvl: 6, shortLbl: 'Nv.6', label: 'Nv.6 (Ultimate)', itemScale: 0.15 },
        { lvl: 9, shortLbl: 'Nv.9', label: 'Nv.9 (Skill Max)', itemScale: 0.35 },
        { lvl: 11, shortLbl: 'Nv.11', label: 'Nv.11 (Ult Nv.2)', itemScale: 0.50 },
        { lvl: 13, shortLbl: 'Nv.13', label: 'Nv.13 (2 Itens)', itemScale: 0.68 },
        { lvl: 16, shortLbl: 'Nv.16', label: 'Nv.16 (Ult Nv.3)', itemScale: 0.85 },
        { lvl: 18, shortLbl: 'Nv.18', label: 'Nv.18 (Full Build)', itemScale: 1.00 }
      ];

      const buildScaledPlayerAtLvl = (cObj, role, lvl, itemScale, kId) => {
        const prof = getChampTacticalProfile(cObj);
        const rec = ARCHETYPE_RECOMMENDATIONS[prof.primaryTag] || ARCHETYPE_RECOMMENDATIONS.Fighter;
        const items = [];
        if (itemScale >= 0.45 && rec.coreItem) items.push(rec.coreItem);
        if (itemScale >= 0.85) {
          if (prof.dmgType.includes('AP')) items.push('3089', '3135');
          else if (cObj.tags.includes('Tank')) items.push('3075', '3065');
          else if (cObj.tags.includes('Marksman')) items.push('3046', '3036');
          else items.push('3053', '3071');
        }
        return {
          champKey: cObj.id,
          level: lvl,
          spell1Id: 4,
          spell2Id: role === 'JNG' ? 11 : rec.spell2,
          keystoneId: kId || rec.keystoneId,
          items,
          kills: 0,
          deaths: 0,
          assists: 0,
          assignedRole: role
        };
      };

      const tempMy6 = evaluatePlayerPower(buildScaledPlayerAtLvl(myChamp, myRole, 6, 0, myRec.keystoneId), 6);
      const tempEn6 = evaluatePlayerPower(buildScaledPlayerAtLvl(enemyChamp, myRole, 6, 0, enRec.keystoneId), 6);
      const optMyKeystone = rankAllKeystonesForMatchup(tempMy6, tempEn6, 'mixed').results[0]?.keystoneId || myRec.keystoneId;
      const optEnKeystone = rankAllKeystonesForMatchup(tempEn6, tempMy6, 'mixed').results[0]?.keystoneId || enRec.keystoneId;

      const levelCurve = spikeLevels.map(st => {
        const myP = buildScaledPlayerAtLvl(myChamp, myRole, st.lvl, st.itemScale, optMyKeystone);
        const enP = buildScaledPlayerAtLvl(enemyChamp, myRole, st.lvl, st.itemScale, optEnKeystone);
        const myEv = evaluatePlayerPower(myP, st.lvl);
        const enEv = evaluatePlayerPower(enP, st.lvl);
        const m1v1 = evaluateLaneMatchup1v1(myP, enP, myEv, enEv);
        const simMy8 = simulateCombatWindow(myEv, { ...enEv, incomingDpsEst: myEv.dps }, optMyKeystone, 8.0);
        const simEn8 = simulateCombatWindow(enEv, { ...myEv, incomingDpsEst: enEv.dps }, optEnKeystone, 8.0);
        return {
          ...st,
          myWinPct: m1v1.blueLaneProb,
          enWinPct: m1v1.redLaneProb,
          shortPct: m1v1.shortBluePct,
          longPct: m1v1.longBluePct,
          myEv,
          enEv,
          simMy8,
          simEn8,
          m1v1
        };
      });

      HUD_STATE._lastSpikeCurve = levelCurve;
      HUD_STATE._lastSpikeMyName = myChamp.name;
      HUD_STATE._lastSpikeEnName = enemyChamp.name;

      const bestMySpike = [...levelCurve].sort((a, b) => b.myWinPct - a.myWinPct)[0];
      const worstMySpike = [...levelCurve].sort((a, b) => a.myWinPct - b.myWinPct)[0];
      const lv3Data = levelCurve.find(x => x.lvl === 3) || levelCurve[2];
      const lv6Data = levelCurve.find(x => x.lvl === 6) || levelCurve[3];

      // 2) Calcula Strong Side Aliada vs Maior Ameaça Inimiga
      const allyAnalysis = [];
      const enemyAnalysis = [];
      ROLES.forEach((rName, idx) => {
        const aKey = idx === myRoleIdx ? myChamp.id : myPicks[idx];
        const eKey = idx === myRoleIdx ? enemyChamp.id : theirPicks[idx];
        const aChamp = aKey ? HUD_STATE.championsByKey[aKey] : null;
        const eChamp = eKey ? HUD_STATE.championsByKey[eKey] : null;

        if (aChamp && idx !== myRoleIdx) {
          const aP11 = buildScaledPlayerAtLvl(aChamp, rName, 11, 0.5);
          const aEv11 = evaluatePlayerPower(aP11, 11);
          const aEv16 = evaluatePlayerPower(buildScaledPlayerAtLvl(aChamp, rName, 16, 0.9), 16);
          let laneWin = 50;
          if (eChamp) {
            const eP11 = buildScaledPlayerAtLvl(eChamp, rName, 11, 0.5);
            const eEv11 = evaluatePlayerPower(eP11, 11);
            laneWin = evaluateLaneMatchup1v1(aP11, eP11, aEv11, eEv11).blueLaneProb;
          }
          const carryScore = (aEv16.dps * 2.1) + (aEv16.burst * 0.6) + (laneWin * 8) + (aEv11.kitCcSec * 90);
          allyAnalysis.push({ role: rName, champ: aChamp, ev11: aEv11, ev16: aEv16, laneWin, carryScore });
        }
        if (eChamp) {
          const eP11 = buildScaledPlayerAtLvl(eChamp, rName, 11, 0.5);
          const eEv11 = evaluatePlayerPower(eP11, 11);
          const eEv16 = evaluatePlayerPower(buildScaledPlayerAtLvl(eChamp, rName, 16, 0.9), 16);
          const threatScore = (eEv16.dps * 2.2) + (eEv16.burst * 0.7) + (eEv16.ehp * 0.22) + (eEv11.kitCcSec * 85);
          enemyAnalysis.push({ role: rName, champ: eChamp, ev11: eEv11, ev16: eEv16, threatScore, prof: getChampTacticalProfile(eChamp) });
        }
      });

      allyAnalysis.sort((a, b) => b.carryScore - a.carryScore);
      enemyAnalysis.sort((a, b) => b.threatScore - a.threatScore);
      const strongAlly = allyAnalysis[0] || null;
      const weakAlly = allyAnalysis.length > 1 ? [...allyAnalysis].sort((a, b) => a.laneWin - b.laneWin)[0] : null;
      const topThreat = enemyAnalysis[0] || null;

      // 3) Cooldowns Reais Q/W/E/R (Nv.6) & Janela de Punição
      const mySpells = extractChampionSpellSummary(myChamp.id, 6, 0);
      const enSpells = extractChampionSpellSummary(enemyChamp.id, 6, 0);
      const enBasicSpells = enSpells.slice(0, 3);
      const enKeySpell = [...enBasicSpells].sort((a, b) => (b.ccSec * 12 + b.silenceSec * 10 + b.effCd) - (a.ccSec * 12 + a.silenceSec * 10 + a.effCd))[0] || enBasicSpells[0];
      const myFastSpell = [...mySpells.slice(0, 3)].sort((a, b) => a.effCd - b.effCd)[0] || mySpells[0];
      const punishWindowSec = Math.max(2.5, Number((enKeySpell.effCd - 1.2).toFixed(1)));

      // 4) Diretrizes da Rota / Pathing (Visual-First + Razão sob demanda)
      const tacticalDirectives = [];
      if (myRole === 'JNG') {
        const topAlly = allyAnalysis.find(a => a.role === 'TOP');
        const botAllies = allyAnalysis.filter(a => a.role === 'ADC' || a.role === 'SUP');
        const topGankScore = (topAlly ? (topAlly.ev11.kitCcSec * 35 + topAlly.laneWin) : 55) + (lv3Data.myEv.kitCcSec * 25);
        const botCcSum = botAllies.reduce((s, a) => s + a.ev11.kitCcSec, 0);
        const botGankScore = (botAllies.length ? (botCcSum * 30 + botAllies[0].laneWin) : 65) + 12;
        const pathTopToBot = botGankScore >= topGankScore;
        const scuttleWin = lv3Data.myWinPct >= 52;

        tacticalDirectives.push({
          tag: 'PATHING',
          tagCls: 'bg-sky-500/15 text-sky-300 border-sky-400/30',
          headline: pathTopToBot ? 'Top → Bot (Full Clear p/ Bot Nv.4)' : 'Bot → Top (Clear p/ Top & Vastilarvas)',
          why: pathTopToBot
            ? `Score de setup Bot: ${Math.round(botGankScore)} vs Top: ${Math.round(topGankScore)}${botCcSum > 0 ? ` (~${botCcSum.toFixed(1)}s CC aliado)` : ''}. Limpe de cima para baixo.`
            : `Score de setup Top: ${Math.round(topGankScore)} vs Bot: ${Math.round(botGankScore)}. Suba limpando para impactar Top Nv.3/4 e Vastilarvas.`
        });
        tacticalDirectives.push({
          tag: 'RIO NV.3',
          tagCls: scuttleWin ? 'bg-emerald-500/15 text-emerald-300 border-emerald-400/30' : 'bg-amber-500/15 text-amber-300 border-amber-400/30',
          headline: scuttleWin ? `Disputar Aronguejo (${lv3Data.myWinPct}% vs ${enemyChamp.name})` : `Cross-Map / Evitar 1v1 Rio (${lv3Data.myWinPct}%)`,
          why: `Nv.3: ${Math.round(lv3Data.simMy8.totalDmg)} dano seu em 8s (${Math.round(lv3Data.simMy8.burst3s)} em 3s) vs ${Math.round(lv3Data.simEn8.totalDmg)} de ${enemyChamp.name}.`
        });
        tacticalDirectives.push({
          tag: 'SPIKE NV.6',
          tagCls: 'bg-white/[0.06] text-zinc-200 border-white/[0.12]',
          headline: `Nv.6: ${lv6Data.myWinPct}% 1v1 (${lv6Data.myWinPct >= 52 ? 'Reset 5:15 & Forçar Objetivo' : 'Lutar só c/ Vantagem Numérica'})`,
          why: `Curta 3s: ${lv6Data.shortPct}% • All-In 8s: ${lv6Data.longPct}% (${Math.round(lv6Data.simMy8.totalDmg)} dano pós-mitigação).`
        });
      } else {
        const winsShort = lv6Data.shortPct > lv6Data.longPct + 3;
        const winsLong = lv6Data.longPct > lv6Data.shortPct + 3;
        const rangeDiff = lv6Data.myEv.range - lv6Data.enEv.range;
        const msDiff = lv6Data.myEv.moveSpeed - lv6Data.enEv.moveSpeed;
        const hasEarlyPrio = ((levelCurve[0].myWinPct + levelCurve[1].myWinPct + lv3Data.myWinPct) / 3) >= 51;
        const enemyLethalThreshold = Math.round(lv6Data.simEn8.burst3s + 150);

        tacticalDirectives.push({
          tag: 'TROCA',
          tagCls: 'bg-sky-500/15 text-sky-300 border-sky-400/30',
          headline: winsShort ? `Trocas Curtas 2–3s (${lv6Data.shortPct}%)` : winsLong ? `All-In Estendido 6–8s+ (${lv6Data.longPct}%)` : `Padrão Neutro (${lv6Data.shortPct}% 3s / ${lv6Data.longPct}% 8s)`,
          why: `Burst 3s: ${Math.round(lv6Data.simMy8.burst3s)} vs ${Math.round(lv6Data.simEn8.burst3s)} (${enemyChamp.name}). Dano 8s: ${Math.round(lv6Data.simMy8.totalDmg)} vs ${Math.round(lv6Data.simEn8.totalDmg)} c/ ${KEYSTONE_DATA[optMyKeystone]?.name}.`
        });
        tacticalDirectives.push({
          tag: 'WAVE',
          tagCls: hasEarlyPrio ? 'bg-emerald-500/15 text-emerald-300 border-emerald-400/30' : 'bg-amber-500/15 text-amber-300 border-amber-400/30',
          headline: hasEarlyPrio ? 'Prioridade Nv.1–3 → Slow Push & Crash 3ª Wave' : 'Respeitar Nv.1–3 → Deixar Puxar & Freeze',
          why: `Força Nv.1→3: ${levelCurve[0].myWinPct}% → ${lv3Data.myWinPct}%. ${hasEarlyPrio ? 'Pegue Nv.2 primeiro e bata a wave do canhão na torre.' : `Farme seguro com ${myFastSpell.slotKey} (${myFastSpell.effCd}s) e trave a wave perto da sua torre.`}`
        });
        tacticalDirectives.push({
          tag: 'LIMIAR',
          tagCls: 'bg-rose-500/15 text-rose-300 border-rose-400/30',
          headline: `Zona Letal Inimiga: < ${enemyLethalThreshold} HP • Range ${lv6Data.myEv.range} vs ${lv6Data.enEv.range}`,
          why: `${Math.abs(rangeDiff) >= 150 ? (rangeDiff > 0 ? `Você tem +${rangeDiff} range: puna last-hits.` : `Inimigo tem +${Math.abs(rangeDiff)} range: use arbustos e entre no gap-close.`) : `Move Speed ${lv6Data.myEv.moveSpeed} vs ${lv6Data.enEv.moveSpeed} (${msDiff >= 0 ? '+' + msDiff : msDiff}).`} Seu burst 3s tira ${Math.round((lv6Data.simMy8.burst3s / lv6Data.enEv.totalHp) * 100)}% do HP dele.`
        });
      }

      // 5) Tempo de Jogo
      const _avgPct = arr => arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 50;
      const earlyPct = _avgPct(levelCurve.filter(x => x.lvl <= 6).map(x => x.myWinPct));
      const midPct = _avgPct(levelCurve.filter(x => x.lvl >= 9 && x.lvl <= 13).map(x => x.myWinPct));
      const latePct = _avgPct(levelCurve.filter(x => x.lvl >= 16).map(x => x.myWinPct));
      const _scaleRatio = list => { const a = list.reduce((s, x) => s + x.ev11.dps, 0), b = list.reduce((s, x) => s + x.ev16.dps, 0); return a > 0 ? b / a : 1; };
      const teamScaleEdge = _scaleRatio(allyAnalysis) - _scaleRatio(enemyAnalysis);
      let tempo = 'MID';
      if (earlyPct >= 53.5 && earlyPct >= latePct - 1) tempo = 'EARLY';
      else if (latePct >= earlyPct + 4 && earlyPct < 52) tempo = 'LATE';

      const tempoMeta = {
        EARLY: { badge: 'ACELERAR / SNOWBALL EARLY', cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-400/35', summary: `Early ${earlyPct.toFixed(0)}% vs Late ${latePct.toFixed(0)}%${teamScaleEdge < -0.1 ? ' • Feche antes dos 25m' : ' • Converta pressão em objetivos'}` },
        LATE:  { badge: 'ESCALAR P/ LATE GAME', cls: 'bg-amber-500/15 text-amber-300 border-amber-400/35', summary: `Early ${earlyPct.toFixed(0)}% → Late ${latePct.toFixed(0)}% • Priorize farm, XP e 2+ itens` },
        MID:   { badge: 'DECISÃO NO MID GAME (NV.9–13)', cls: 'bg-sky-500/15 text-sky-300 border-sky-400/35', summary: `Early ${earlyPct.toFixed(0)}% • Mid ${midPct.toFixed(0)}% • Late ${latePct.toFixed(0)}%` }
      }[tempo];

      // 6) Neutralização & Itenização Adaptativa
      const neutralizeSteps = (() => {
        if (!topThreat) return [];
        const t = topThreat, tg = t.champ.tags || [], st = [];
        const isMagic = /AP/.test(t.prof.dmgType || '');
        if (t.role === myRole) st.push(`Na sua rota: force em ${bestMySpike.shortLbl} (${bestMySpike.myWinPct}%) e respeite ${worstMySpike.shortLbl} (${worstMySpike.enWinPct}% p/ ele).`);
        else st.push(`Rota ${t.role}: apoie com visão/roam cedo antes do spike de 2 itens dele.`);
        if (tg.includes('Assassin')) st.push(`Assassino: guarde CC/Exaustão pós-dash e considere ${isMagic ? 'Banshee/Zhonya' : 'Armadura/Zhonya'}.`);
        else if (tg.includes('Marksman')) st.push(`Atirador (~${Math.round(t.ev16.ehp).toLocaleString('pt-BR')} EHP): flanqueie com CC quando gastar mobilidade.`);
        else if (tg.includes('Mage')) st.push(`Mago: entre na recarga da skill principal e itemize ${isMagic ? 'MR/Mercúrio' : 'defesa'}.`);
        else if (t.prof.isFrontline) st.push(`Frontline (${Math.round(t.ev16.totalArmor)} ARM): não gaste burst nele; faça %Pen/%HP.`);
        if (t.ev11.kitCcSec > 0) st.push(`Possui ${t.ev11.kitCcSec.toFixed(1)}s de CC no kit — atenção a Tenacidade.`);
        return st;
      })();

      const buildChips = (() => {
        const enPhys = enemyAnalysis.reduce((a, x) => a + x.ev16.dps * (x.ev16.physShare ?? 0.5), 0);
        const enMag = enemyAnalysis.reduce((a, x) => a + x.ev16.dps * (x.ev16.magicShare ?? 0.5), 0);
        const magPct = Math.round(100 * enMag / Math.max(1, enPhys + enMag));
        const healers = enemyAnalysis.filter(x => HEALER_CHAMPS.has(x.champ.id));
        const ccCount = enemyAnalysis.filter(x => x.ev11.kitCcSec >= 1.0 || AOE_CC_PROFILES[x.champ.id]).length;
        const assassins = enemyAnalysis.filter(x => (x.champ.tags || []).includes('Assassin'));
        const chips = [];
        chips.push({ k: 'SPIKE', v: tempo === 'EARLY' ? 'Rush 1º item ofensivo (Nv.6–9)' : tempo === 'LATE' ? 'Sobrevivência/Farm → Pico 2–3 itens' : 'Fechar 2 itens p/ lutas Nv.9–13' });
        chips.push({ k: 'DEFESA', v: magPct >= 60 ? `Priorizar MR (${magPct}% AP inimigo)` : magPct <= 40 ? `Priorizar Armadura (${100 - magPct}% AD inimigo)` : `Dano Misto (${100 - magPct}% AD / ${magPct}% AP)` });
        if (healers.length) chips.push({ k: 'CORTA-CURA', v: `-40% cura vs ${healers.slice(0, 2).map(x => x.champ.name).join(', ')}` });
        if (ccCount >= 2) chips.push({ k: 'TENACIDADE', v: `Mercúrio/Purificar (${ccCount} CCs inimigos)` });
        if (assassins.length) chips.push({ k: 'ANTI-BURST', v: `Proteção vs ${assassins.map(x => x.champ.name).join(', ')}` });
        return chips;
      })();

      const myImg = `${HUD_STATE.baseUrl}/img/champion/${myChamp.image.full}`;
      const enImg = `${HUD_STATE.baseUrl}/img/champion/${enemyChamp.image.full}`;
      const mySplash = getOracleSplashUrl(myChamp.id);
      const enSplash = getOracleSplashUrl(enemyChamp.id);
      const runeObj = HUD_STATE.runesById[optMyKeystone];
      const runeImg = runeObj ? getOracleRuneIconUrl(runeObj.icon) : '';
      const safeMyName = myChamp.name.replace(/'/g, "\\'");
      const liveMe = HUD_STATE.currentMatch?.source === 'LIVE CLIENT 2999'
        ? (mySide === 'blue' ? HUD_STATE.currentMatch.blueTeam : HUD_STATE.currentMatch.redTeam)?.[myRoleIdx]
        : null;
      const defaultInspectIdx = liveMe && liveMe.level
        ? levelCurve.reduce((bestIdx, st, i) => Math.abs(st.lvl - liveMe.level) < Math.abs(levelCurve[bestIdx].lvl - liveMe.level) ? i : bestIdx, 0)
        : 3; // Nv.6

      container.innerHTML = `
        <!-- 1. FAIXA DE CABEÇALHO DUAL-SPLASH DA MATCHUP & RUNA 1-CLICK -->
        <div class="oracle-card rounded-2xl p-4 relative overflow-hidden flex flex-wrap items-center justify-between gap-3">
          <div class="pointer-events-none absolute inset-y-0 left-0 w-2/5 opacity-[0.20]" style="background-image:url('${mySplash}'); background-size:cover; background-position:center 20%; -webkit-mask-image:linear-gradient(90deg, rgba(0,0,0,1) 0%, rgba(0,0,0,0) 90%); mask-image:linear-gradient(90deg, rgba(0,0,0,1) 0%, rgba(0,0,0,0) 90%);"></div>
          <div class="pointer-events-none absolute inset-y-0 right-0 w-2/5 opacity-[0.20]" style="background-image:url('${enSplash}'); background-size:cover; background-position:center 20%; -webkit-mask-image:linear-gradient(270deg, rgba(0,0,0,1) 0%, rgba(0,0,0,0) 90%); mask-image:linear-gradient(270deg, rgba(0,0,0,1) 0%, rgba(0,0,0,0) 90%);"></div>

          <div class="relative flex flex-wrap items-center gap-3.5">
            <div class="flex items-center gap-3">
              <img src="${myImg}" alt="${myChamp.name}" class="w-13 h-13 w-[52px] h-[52px] rounded-xl border-2 border-sky-400/60 object-cover shadow-lg" />
              <div>
                <div class="text-[10px] font-mono font-bold uppercase tracking-wider text-sky-400">Você • ${myRole}${liveMe ? ` • Nv.${liveMe.level}` : ''}</div>
                <div class="text-base font-extrabold text-zinc-100">${myChamp.name}</div>
              </div>
            </div>

            <span class="px-2.5 py-1 rounded-lg bg-[#090b10]/90 border border-white/[0.10] font-mono text-[10px] font-extrabold text-zinc-400">VS</span>

            <div class="flex items-center gap-3">
              <img src="${enImg}" alt="${enemyChamp.name}" class="w-[52px] h-[52px] rounded-xl border-2 border-rose-400/60 object-cover shadow-lg" />
              <div>
                <div class="text-[10px] font-mono font-bold uppercase tracking-wider text-rose-400">${isEnemyPlaceholder ? 'Ref. da Rota' : 'Oponente Direto'}</div>
                <div class="text-base font-extrabold text-zinc-100">${enemyChamp.name}</div>
              </div>
            </div>

            <div class="hidden md:block h-8 w-px bg-white/[0.08] mx-1"></div>

            <div>
              <span class="inline-block px-2 py-0.5 rounded-md border text-[10px] font-mono font-bold ${tempoMeta.cls}">${tempoMeta.badge}</span>
              <div class="text-xs text-zinc-300 mt-0.5">${tempoMeta.summary}</div>
            </div>
          </div>

          <div class="relative flex items-center gap-2">
            ${runeObj ? `
              <div class="flex items-center gap-1.5 bg-[#090b10]/90 px-2.5 py-1.5 rounded-lg border border-white/[0.09] text-xs backdrop-blur-sm">
                <img src="${runeImg}" class="w-4 h-4" />
                <span class="text-zinc-200 font-medium">${runeObj.name}</span>
              </div>
            ` : ''}
            <button onclick="exportRunePageToLcu(${optMyKeystone}, '${safeMyName}')" class="h-8 px-3.5 rounded-lg bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/45 text-sky-200 font-semibold text-xs transition shadow-sm">
              Enviar Runa p/ LoL
            </button>
          </div>
        </div>

        <!-- 2. LINHA DO TEMPO VISUAL DE POWER-SPIKES (NV.1 AO NV.18) -->
        <div class="bg-[#12141c] border border-white/[0.08] rounded-xl p-3.5 space-y-2.5">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div class="flex items-center gap-2">
              <span class="text-[11px] font-mono font-bold uppercase tracking-wider text-zinc-300">Curva de Vantagem 1v1 por Nível</span>
              <span class="text-[10px] font-mono text-zinc-500">(Passe o mouse ou clique em qualquer nível)</span>
            </div>
            <div class="flex items-center gap-3 text-[11px] font-mono">
              <span class="text-emerald-400">Seu Pico: <strong>${bestMySpike.shortLbl} (${bestMySpike.myWinPct}%)</strong></span>
              <span class="text-rose-400">Pico Inimigo: <strong>${worstMySpike.shortLbl} (${worstMySpike.enWinPct}% dele)</strong></span>
            </div>
          </div>

          <div class="grid grid-cols-9 gap-1.5">
            ${levelCurve.map((st, idx) => {
              const isPeak = st.lvl === bestMySpike.lvl;
              const isDanger = st.lvl === worstMySpike.lvl && worstMySpike.myWinPct < 50;
              const barColor = st.myWinPct >= 53 ? 'bg-emerald-400/85' : st.myWinPct <= 47 ? 'bg-rose-500/80' : 'bg-sky-400/70';
              const txtColor = st.myWinPct >= 53 ? 'text-emerald-400' : st.myWinPct <= 47 ? 'text-rose-400' : 'text-zinc-200';
              const visualHeight = Math.max(16, Math.min(100, Math.round((st.myWinPct - 25) * 1.8)));
              return `
                <button type="button" data-spike-col="${idx}" onmouseenter="inspectSpikeLevel(${idx})" onclick="inspectSpikeLevel(${idx})" class="bg-[#0c0d12] hover:bg-[#161923] border ${isPeak ? 'border-emerald-400/50' : isDanger ? 'border-rose-500/40' : 'border-white/[0.06]'} ${idx === defaultInspectIdx ? 'ring-1 ring-sky-400/70' : ''} rounded-lg p-1.5 flex flex-col items-center gap-1 transition">
                  <div class="h-3.5 flex items-center">
                    ${isPeak ? '<span class="px-1 rounded bg-emerald-500/20 text-emerald-300 font-mono font-bold text-[8px]">PICO</span>' : isDanger ? '<span class="px-1 rounded bg-rose-500/20 text-rose-300 font-mono font-bold text-[8px]">RISCO</span>' : '<span class="text-[9px] text-zinc-600 font-mono">—</span>'}
                  </div>
                  <span class="font-mono text-xs font-extrabold ${txtColor}">${st.myWinPct}%</span>
                  <div class="w-full h-11 bg-[#141720] rounded relative overflow-hidden flex items-end">
                    <div class="absolute inset-x-0 bottom-1/2 border-t border-dashed border-white/[0.12]"></div>
                    <div style="height:${visualHeight}%" class="w-full ${barColor} transition-all"></div>
                  </div>
                  <span class="font-mono text-[10px] font-bold text-zinc-400">${st.shortLbl}</span>
                </button>
              `;
            }).join('')}
          </div>

          <!-- Inspetor Matemático de Nível Selecionado -->
          <div id="spike-level-inspector" class="bg-[#0c0d12] border border-white/[0.06] rounded-lg px-3 py-2 text-[11px]"></div>
        </div>

        <!-- 3. BENTO TÁTICO 4 QUADRANTES (VISUAL-FIRST + MATEMÁTICA SOB DEMANDA) -->
        <div class="grid grid-cols-1 xl:grid-cols-12 gap-3">

          <!-- QUADRANTE 1: EXECUÇÃO DE ROTA / PATHING -->
          <div class="xl:col-span-6 bg-[#12141c] border border-white/[0.08] rounded-xl p-3.5 space-y-2.5">
            <div class="flex items-center justify-between">
              <span class="text-[11px] font-mono font-bold uppercase tracking-wider text-zinc-300">
                ${myRole === 'JNG' ? 'Plano de Pathing, Rio & Objetivos' : 'Execução de Rota, Wave & Troca'}
              </span>
              <span class="text-[10px] font-mono text-zinc-500">Clique p/ ver cálculo</span>
            </div>
            <div class="space-y-2">
              ${tacticalDirectives.map(dir => `
                <details class="group bg-[#0c0d12] border border-white/[0.06] rounded-lg px-3 py-2">
                  <summary class="cursor-pointer flex items-center justify-between gap-2 select-none">
                    <div class="flex items-center gap-2 min-w-0">
                      <span class="px-1.5 py-0.5 rounded border text-[9px] font-mono font-bold shrink-0 ${dir.tagCls}">${dir.tag}</span>
                      <span class="text-xs font-bold text-zinc-100 truncate">${dir.headline}</span>
                    </div>
                    <span class="text-[10px] font-mono text-zinc-500 group-open:rotate-180 transition-transform shrink-0">▾</span>
                  </summary>
                  <p class="mt-2 pt-2 border-t border-white/[0.06] text-[11px] text-zinc-400 leading-relaxed">${dir.why}</p>
                </details>
              `).join('')}
            </div>
          </div>

          <!-- QUADRANTE 2: JANELAS DE COOLDOWN (Q / W / E / R EM SEGUNDOS) -->
          <div class="xl:col-span-6 bg-[#12141c] border border-white/[0.08] rounded-xl p-3.5 space-y-2.5">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <span class="text-[11px] font-mono font-bold uppercase tracking-wider text-zinc-300">Janelas de Cooldown (Nv.6)</span>
              <span class="px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/35 text-[10px] font-mono font-bold text-emerald-300">
                Punir ${enKeySpell.slotKey} Inimigo → ${punishWindowSec}s Livres
              </span>
            </div>

            <div class="space-y-2">
              <!-- Cooldowns Inimigo -->
              <div class="bg-[#0c0d12] border border-white/[0.06] rounded-lg p-2.5 space-y-1.5">
                <div class="flex items-center justify-between text-[10px] font-mono">
                  <span class="text-rose-400 font-bold uppercase">Inimigo • ${enemyChamp.name}</span>
                  <span class="text-zinc-500">Passe o mouse p/ dano & CC</span>
                </div>
                <div class="grid grid-cols-4 gap-1.5">
                  ${enSpells.map(sp => {
                    const isKey = sp.slotKey === enKeySpell.slotKey;
                    const tip = `${sp.name} • Recarga: ${sp.effCd}s${sp.baseDmg > 0 ? ' • Base: ' + sp.baseDmg : ''}${sp.ccSec > 0 ? ' • CC: ' + sp.ccSec + 's' : ''}${sp.silenceSec > 0 ? ' • Silêncio: ' + sp.silenceSec + 's' : ''}`;
                    return `
                      <div title="${escAttr(tip)}" class="rounded-md px-2 py-1.5 border ${isKey ? 'border-rose-500/50 bg-rose-500/10' : 'border-white/[0.06] bg-[#141720]'} text-center">
                        <div class="flex items-center justify-center gap-1 font-mono text-[10px] font-bold ${isKey ? 'text-rose-300' : 'text-zinc-400'}">
                          <span>${sp.slotKey}</span>
                          ${isKey ? '<span class="text-[8px] px-1 rounded bg-rose-500/30 text-rose-200">ALVO</span>' : ''}
                        </div>
                        <div class="font-mono text-sm font-extrabold text-zinc-100">${sp.effCd}s</div>
                        <div class="text-[9px] font-mono text-zinc-500 truncate">${sp.ccSec > 0 ? `${sp.ccSec}s CC` : sp.silenceSec > 0 ? `${sp.silenceSec}s Sil` : sp.baseDmg > 0 ? `${sp.baseDmg} dmg` : 'Util'}</div>
                      </div>
                    `;
                  }).join('')}
                </div>
              </div>

              <!-- Seus Cooldowns -->
              <div class="bg-[#0c0d12] border border-white/[0.06] rounded-lg p-2.5 space-y-1.5">
                <div class="text-[10px] font-mono text-sky-400 font-bold uppercase">Você • ${myChamp.name}</div>
                <div class="grid grid-cols-4 gap-1.5">
                  ${mySpells.map(sp => {
                    const tip = `${sp.name} • Recarga: ${sp.effCd}s${sp.baseDmg > 0 ? ' • Base: ' + sp.baseDmg : ''}${sp.ccSec > 0 ? ' • CC: ' + sp.ccSec + 's' : ''}`;
                    return `
                      <div title="${escAttr(tip)}" class="rounded-md px-2 py-1.5 border border-white/[0.06] bg-[#141720] text-center">
                        <div class="font-mono text-[10px] font-bold text-zinc-400">${sp.slotKey}</div>
                        <div class="font-mono text-sm font-extrabold text-zinc-100">${sp.effCd}s</div>
                        <div class="text-[9px] font-mono text-zinc-500 truncate">${sp.ccSec > 0 ? `${sp.ccSec}s CC` : sp.baseDmg > 0 ? `${sp.baseDmg} dmg` : 'Util'}</div>
                      </div>
                    `;
                  }).join('')}
                </div>
              </div>
            </div>
          </div>

          <!-- QUADRANTE 3: WIN-CONDITION ALIADA vs AMEAÇA INIMIGA -->
          <div class="xl:col-span-6 bg-[#12141c] border border-white/[0.08] rounded-xl p-3.5 space-y-2.5">
            <div class="text-[11px] font-mono font-bold uppercase tracking-wider text-zinc-300">Mapa de Prioridade 5v5 (Para Quem Jogar vs Neutralizar)</div>
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <!-- Strong Side Aliada -->
              <div class="bg-[#0c0d12] border border-white/[0.06] rounded-lg p-2.5 space-y-1.5">
                <div class="text-[10px] font-mono font-bold uppercase text-sky-400">Strong Side (Jogar Para)</div>
                ${strongAlly ? `
                  <div class="flex items-center gap-2.5">
                    <img src="${HUD_STATE.baseUrl}/img/champion/${strongAlly.champ.image.full}" class="w-9 h-9 rounded-md border border-sky-400/40 object-cover shrink-0" />
                    <div class="min-w-0">
                      <div class="text-xs font-bold text-zinc-100 truncate">${strongAlly.champ.name} <span class="text-[10px] font-mono text-zinc-500">${strongAlly.role}</span></div>
                      <div class="text-[10px] font-mono text-zinc-400">${Math.round(strongAlly.ev16.dps)} DPS Late • ${strongAlly.laneWin}% Rota</div>
                    </div>
                  </div>
                  ${weakAlly && weakAlly.champ.id !== strongAlly.champ.id ? `<div class="text-[10px] text-zinc-500 pt-1 border-t border-white/[0.05]">Weak Side: ${weakAlly.champ.name} (${weakAlly.role}, ${weakAlly.laneWin}%)</div>` : ''}
                ` : `
                  <div class="text-xs font-semibold text-zinc-200">${myChamp.name} (${myRole})</div>
                  <div class="text-[10px] text-zinc-500">Você é a referência até aliados confirmarem picks.</div>
                `}
              </div>

              <!-- Maior Ameaça Inimiga -->
              <div class="bg-[#0c0d12] border border-white/[0.06] rounded-lg p-2.5 space-y-1.5">
                <div class="text-[10px] font-mono font-bold uppercase text-rose-400">Ameaça #1 (Neutralizar)</div>
                ${topThreat ? `
                  <div class="flex items-center gap-2.5">
                    <img src="${HUD_STATE.baseUrl}/img/champion/${topThreat.champ.image.full}" class="w-9 h-9 rounded-md border border-rose-400/40 object-cover shrink-0" />
                    <div class="min-w-0">
                      <div class="text-xs font-bold text-zinc-100 truncate">${topThreat.champ.name} <span class="text-[10px] font-mono text-zinc-500">${topThreat.role}</span></div>
                      <div class="text-[10px] font-mono text-zinc-400">${Math.round(topThreat.ev16.dps)} DPS • ${topThreat.prof.dmgType}</div>
                    </div>
                  </div>
                  ${neutralizeSteps.length ? `
                    <details class="group pt-1 border-t border-white/[0.05] text-[10px]">
                      <summary class="cursor-pointer font-mono text-zinc-400 hover:text-zinc-200 flex items-center justify-between select-none">
                        <span>Como neutralizar (${neutralizeSteps.length})</span>
                        <span class="group-open:rotate-180 transition-transform">▾</span>
                      </summary>
                      <ul class="space-y-1 mt-1.5 text-zinc-400 leading-snug">
                        ${neutralizeSteps.map(s => `<li>• ${s}</li>`).join('')}
                      </ul>
                    </details>
                  ` : ''}
                ` : '<div class="text-[11px] text-zinc-500">Aguardando picks inimigos.</div>'}
              </div>
            </div>
          </div>

          <!-- QUADRANTE 4: ADAPTAÇÃO DE BUILD & RITMO -->
          <div class="xl:col-span-6 bg-[#12141c] border border-white/[0.08] rounded-xl p-3.5 space-y-2.5">
            <div class="text-[11px] font-mono font-bold uppercase tracking-wider text-zinc-300">Adaptação de Build p/ Esta Partida</div>
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
              ${buildChips.map(ch => `
                <div class="bg-[#0c0d12] border border-white/[0.06] rounded-lg px-2.5 py-2">
                  <div class="text-[9px] font-mono font-bold uppercase tracking-wider text-zinc-500">${ch.k}</div>
                  <div class="text-xs font-semibold text-zinc-200 mt-0.5 leading-snug">${ch.v}</div>
                </div>
              `).join('')}
            </div>
          </div>

        </div>
      `;

      inspectSpikeLevel(defaultInspectIdx);
    }

