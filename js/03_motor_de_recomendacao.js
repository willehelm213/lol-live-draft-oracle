    /**
     * ============================================================================
     * 4. MOTOR DE RECOMENDAÇÃO ("MELHOR PICK NA MINHA SITUAÇÃO")
     * ============================================================================
     */
    const _roleLv6SimCache = {};

    // ===== FASES DO JOGO (early / mid / late) =====
    const PHASE_DEFS = {
      early: { lvl: 4,  itemScale: 0,    short: 'Early', label: 'Early (Nv.4, sem itens)' },
      mid:   { lvl: 11, itemScale: 0.5,  short: 'Mid',   label: 'Mid (Nv.11, 1 item core)' },
      late:  { lvl: 16, itemScale: 0.85, short: 'Late',  label: 'Late (Nv.16, 3 itens)' }
    };
    const _phaseEvalCache = {};
    function _phasePlayer(champKey, role, lvl, itemScale, keystoneId) {
      const cObj = HUD_STATE.championsByKey[champKey];
      const prof = getChampTacticalProfile(cObj);
      const rec = ARCHETYPE_RECOMMENDATIONS[prof.primaryTag] || ARCHETYPE_RECOMMENDATIONS.Fighter;
      const offItems = (typeof Precalc !== 'undefined' && Precalc.hasOffline())
        ? Precalc.getItemsForPhase(champKey, itemScale)
        : null;
      let items;
      if (offItems !== null) {
        items = offItems;
      } else {
        items = [];
        if (itemScale >= 0.45 && rec.coreItem) items.push(rec.coreItem);
        if (itemScale >= 0.85) {
          if (prof.dmgType.includes('AP')) items.push('3089', '3135');
          else if (cObj.tags.includes('Tank')) items.push('3075', '3065');
          else if (cObj.tags.includes('Marksman')) items.push('3046', '3036');
          else items.push('3053', '3071');
        }
      }
      const offBuild = (typeof Precalc !== 'undefined' && Precalc.hasOffline()) ? Precalc.getBuild(champKey) : null;
      const spell2Id = role === 'JNG' ? 11 : (offBuild?.bestSpell2?.id || rec.spell2);
      return { champKey, level: lvl, spell1Id: 4, spell2Id, keystoneId: keystoneId || offBuild?.ks?.[lvl] || rec.keystoneId, items, kills: 0, deaths: 0, assists: 0, assignedRole: role };
    }
    function _phaseEval(champKey, role, phase, keystoneId) {
      const def = PHASE_DEFS[phase];
      const bins = (HUD_STATE.champBinsByKey[champKey] ? 2 : 0) + (HUD_STATE.cdragonChampsByKey[champKey] ? 1 : 0);
      const offTag = (typeof Precalc !== 'undefined' && Precalc.hasOffline()) ? 1 : 0;
      const ck = `${champKey}|${role}|${phase}|${keystoneId}|${bins}|${offTag}`;
      if (!_phaseEvalCache[ck]) {
        const player = _phasePlayer(champKey, role, def.lvl, def.itemScale, keystoneId);
        _phaseEvalCache[ck] = { player, eval: evaluatePlayerPower(player, def.lvl) };
      }
      return _phaseEvalCache[ck];
    }
    // Poder bruto de cada fase; se a rota inimiga é conhecida, também o duelo 1v1 NAQUELA fase.
    function _computePhases(champKey, role, keystoneId, enemyKey, enemyKeystone) {
      const out = {};
      const hasOff = typeof Precalc !== 'undefined' && Precalc.hasOffline();
      const phMap = { early: 'lv4', mid: 'lv11', late: 'lv16' };
      Object.keys(PHASE_DEFS).forEach(ph => {
        const me = _phaseEval(champKey, role, ph, keystoneId);
        const r = { lvl: PHASE_DEFS[ph].lvl, power: me.eval.totalScore, dps: me.eval.dps, burst: me.eval.burst, ehp: me.eval.ehp, duel: null, short: null, long: null };
        if (enemyKey && HUD_STATE.championsByKey[enemyKey]) {
          const mOff = hasOff ? Precalc.getOffline1v1(champKey, enemyKey, phMap[ph]) : null;
          if (mOff) {
            r.duel = mOff.prob; r.short = mOff.short; r.long = mOff.long;
          } else {
            const en = _phaseEval(enemyKey, role, ph, enemyKeystone);
            const m = evaluateLaneMatchup1v1(me.player, en.player, me.eval, en.eval);
            r.duel = m.blueLaneProb; r.short = m.shortBluePct; r.long = m.longBluePct;
          }
        }
        out[ph] = r;
      });
      return out;
    }

    // ===== HISTÓRICO DE VARIEDADE (quantas vezes VOCÊ já fixou cada campeão) =====
    function _recoHistory() {
      if (!HUD_STATE.recoHistory) {
        try { HUD_STATE.recoHistory = JSON.parse(localStorage.getItem('oracle_reco_history_v1') || '{}') || {}; }
        catch (_) { HUD_STATE.recoHistory = {}; }
      }
      return HUD_STATE.recoHistory;
    }
    function _bumpRecoHistory(champKey) {
      const h = _recoHistory(); h[champKey] = (h[champKey] || 0) + 1;
      try { localStorage.setItem('oracle_reco_history_v1', JSON.stringify(h)); } catch (_) {}
    }
    function resetRecoHistory() {
      HUD_STATE.recoHistory = {};
      try { localStorage.removeItem('oracle_reco_history_v1'); } catch (_) {}
      recalculateDraftOracle();
    }
    function oracleToast(msg) {
      let el = document.getElementById('oracle-toast');
      if (!el) {
        el = document.createElement('div'); el.id = 'oracle-toast';
        el.style.cssText = 'position:fixed;left:50%;bottom:40px;transform:translateX(-50%);z-index:9999;max-width:90vw;padding:10px 16px;border-radius:10px;background:#141824;border:1px solid rgba(56,189,248,.45);color:#e0f2fe;font-size:12px;box-shadow:0 8px 30px rgba(0,0,0,.6);transition:opacity .25s';
        document.body.appendChild(el);
      }
      el.textContent = msg; el.style.opacity = '1';
      clearTimeout(HUD_STATE._oracleToastTimer);
      HUD_STATE._oracleToastTimer = setTimeout(() => { el.style.opacity = '0'; }, 4200);
    }
    const _rolePair1v1Cache = {};

    function _getRoleLv6Unit(champKey, roleName) {
      const hasBin = HUD_STATE.champBinsByKey[champKey] ? 1 : 0;
      const hasCd = HUD_STATE.cdragonChampsByKey[champKey] ? 1 : 0;
      const ck = `${champKey}|${roleName}|${hasBin}${hasCd}`;
      if (!_roleLv6SimCache[ck]) {
        const cObj = HUD_STATE.championsByKey[champKey];
        const prof = getChampTacticalProfile(cObj);
        const rec = ARCHETYPE_RECOMMENDATIONS[prof.primaryTag] || ARCHETYPE_RECOMMENDATIONS.Fighter;
        const p = {
          champKey,
          level: 6,
          spell1Id: 4,
          spell2Id: roleName === 'JNG' ? 11 : rec.spell2,
          keystoneId: rec.keystoneId,
          items: [],
          kills: 0,
          deaths: 0,
          assists: 0,
          assignedRole: roleName
        };
        const baseEv = evaluatePlayerPower(p, 6);
        const bestK = rankAllKeystonesForMatchup(baseEv, createBenchmarkTarget(6), 'mixed').results[0]?.keystoneId || rec.keystoneId;
        p.keystoneId = bestK;
        _roleLv6SimCache[ck] = { player: p, eval: evaluatePlayerPower(p, 6) };
      }
      return _roleLv6SimCache[ck];
    }

    function _getCachedRole1v1Win(champA, champB, roleName) {
      if (champA === champB) return 50;
      if (typeof Precalc !== 'undefined' && Precalc.hasOffline()) {
        const mOff = Precalc.getOffline1v1(champA, champB, 'lv6');
        if (mOff) return mOff.prob;
      }
      const [first, second] = champA < champB ? [champA, champB] : [champB, champA];
      const mA = (HUD_STATE.champBinsByKey[first] ? 2 : 0) + (HUD_STATE.cdragonChampsByKey[first] ? 1 : 0);
      const mB = (HUD_STATE.champBinsByKey[second] ? 2 : 0) + (HUD_STATE.cdragonChampsByKey[second] ? 1 : 0);
      const pk = `${first}|${second}|${roleName}|${mA}-${mB}`;
      if (_rolePair1v1Cache[pk] === undefined) {
        const u1 = _getRoleLv6Unit(first, roleName);
        const u2 = _getRoleLv6Unit(second, roleName);
        _rolePair1v1Cache[pk] = evaluateLaneMatchup1v1(u1.player, u2.player, u1.eval, u2.eval).blueLaneProb;
      }
      const firstWin = _rolePair1v1Cache[pk];
      return champA === first ? firstWin : (100 - firstWin);
    }
    // ===== PEÇAS COMPARTILHADAS ENTRE O ORACLE E O PRÉ-CÁLCULO (uma única fonte da verdade) =====
    // Jogador simulado do Draft: Nv.6, sem itens, Flash + feitiço calculado (Golpear na selva).
    function _draftSimPlayer(cKey, roleName, kId = 8010) {
      const cObj = HUD_STATE.championsByKey[cKey];
      const p = getChampTacticalProfile(cObj);
      const rec = ARCHETYPE_RECOMMENDATIONS[p.primaryTag] || ARCHETYPE_RECOMMENDATIONS.Fighter;
      const offBuild = (typeof Precalc !== 'undefined' && Precalc.hasOffline()) ? Precalc.getBuild(cKey) : null;
      return {
        champKey: cKey, level: 6, spell1Id: 4,
        spell2Id: roleName === 'JNG' ? 11 : (offBuild?.bestSpell2?.id || rec.spell2),
        keystoneId: kId,
        items: [], kills: 0, deaths: 0, assists: 0, assignedRole: roleName
      };
    }
    // Inimigo da rota com a SUA melhor keystone (calculada contra o alvo de referência).
    function _enemyOptFor(enemyKey, role) {
      const player = _draftSimPlayer(enemyKey, role);
      const offKs = (typeof Precalc !== 'undefined' && Precalc.hasOffline()) ? Precalc.getBuild(enemyKey)?.ks?.[6] : null;
      if (offKs) {
        player.keystoneId = offKs;
        return { player, eval: evaluatePlayerPower(player, 6) };
      }
      const baseEval = evaluatePlayerPower(player, 6);
      const best = rankAllKeystonesForMatchup(baseEval, createBenchmarkTarget(6), 'mixed').results[0]?.keystoneId || 8010;
      player.keystoneId = best;
      return { player, eval: evaluatePlayerPower(player, 6) };
    }
    // Candidato com a melhor das 17 keystones contra um alvo (o inimigo da rota, ou o alvo de referência).
    function _candVsTarget(champKey, role, targetEval) {
      const player = _draftSimPlayer(champKey, role);
      const baseEval = evaluatePlayerPower(player, 6);
      const runeRanking = rankAllKeystonesForMatchup(baseEval, targetEval || createBenchmarkTarget(6), 'mixed');
      const bestRune = runeRanking.results[0];
      player.keystoneId = bestRune.keystoneId;
      return { player, baseEval, runeRanking, bestRune, optEval: evaluatePlayerPower(player, 6) };
    }
    function recalculateDraftOracle() {
      runOracleHooks('recalculateDraftOracle', 'before');
      const _r = _recalculateDraftOracleCore.apply(this, arguments);
      runOracleHooks('recalculateDraftOracle', 'after');
      return _r;
    }
    function _recalculateDraftOracleCore() {
      const d = HUD_STATE.draft;
      const myRole = d.userRole;
      const mySide = d.userSide;
      const myRoleIdx = ROLES.indexOf(myRole);
      const poolFilter = document.getElementById('pool-filter-select').value;
      const pickCtx = resolveDraftPickOrderContext();
      updateContextChipUI();

      document.getElementById('oracle-context-badge').textContent =
        `${myRole} • ${mySide === 'blue' ? 'Time Azul' : 'Time Vermelho'} • ${pickCtx.slotCode} (${pickCtx.shortLabel})`;

      const bannedSet = new Set([
        ...d.blueBans.filter(Boolean),
        ...d.redBans.filter(Boolean)
      ]);

      // Coletar todos os campeões indisponíveis (banidos ou já escolhidos no draft)
      const unavailableSet = new Set([
        ...bannedSet,
        ...d.bluePicks.filter(Boolean),
        ...d.redPicks.filter(Boolean)
      ]);
      // Permitir que o próprio campeão atualmente no slot do usuário continue sendo avaliado
      const currentMyPick = mySide === 'blue' ? d.bluePicks[myRoleIdx] : d.redPicks[myRoleIdx];
      if (currentMyPick) unavailableSet.delete(currentMyPick);

      const allyPicks = (mySide === 'blue' ? d.bluePicks : d.redPicks).filter((k, idx) => k && idx !== myRoleIdx);
      const enemyPicks = (mySide === 'blue' ? d.redPicks : d.bluePicks).filter(Boolean);
      const enemyLanerKey = mySide === 'blue' ? d.redPicks[myRoleIdx] : d.bluePicks[myRoleIdx];
      const enemyLaner = enemyLanerKey ? HUD_STATE.championsByKey[enemyLanerKey] : null;

      const allyComp = analyzeTeamComposition(allyPicks);
      const enemyComp = analyzeTeamComposition(enemyPicks);

      // Pré-carrega kits .bin reais do oponente da rota e dos picks já confirmados no Draft
      ensureChampBinsLoaded([enemyLanerKey, ...allyPicks, ...enemyPicks].filter(Boolean), () => {
        if (HUD_STATE.activePhase === 'draft') recalculateDraftOracle();
      });

      // Prepara perfil simulado do oponente da rota (Nv.6 pico de fase de rotas) com sua própria melhor keystone!
      const buildDraftSimPlayer = _draftSimPlayer;

      // Oponente também usa sua keystone ótima real!
      const _enemyOpt = enemyLaner ? _enemyOptFor(enemyLaner.id, myRole) : null;
      const enemyOptPlayer = _enemyOpt ? _enemyOpt.player : null;
      const enemyOptEval = _enemyOpt ? _enemyOpt.eval : null;

      // Cálculos físicos da composição aliada vs inimiga (resistência empilhável, EHP de frontline e segundos de CC em área)
      const _hasOff = typeof Precalc !== 'undefined' && Precalc.hasOffline();
      const _medTeam = (_hasOff && Precalc.getMedianTeam()) || Object.fromEntries(ROLES.map(r => [r, neutralReferenceChamp(r)]));
      const _fallbackKey = Object.keys(HUD_STATE.championsByKey)[0];
      const _resolveMed = r => (HUD_STATE.championsByKey[_medTeam[r]] ? _medTeam[r] : _fallbackKey);

      const _mkDraftTf11 = (cKey, rName) => {
        const b = _hasOff ? Precalc.getBuild(cKey) : null;
        const p = _phasePlayer(cKey, rName, 11, 0.5, b?.ks?.[11] || null);
        return { p, ev: evaluatePlayerPower(p, 11) };
      };

      // Monta as composições reais 5v5 do Draft (preenchendo slots ainda abertos com o campeão mediano da rota)
      const myRawPicks = mySide === 'blue' ? d.bluePicks : d.redPicks;
      const enRawPicks = mySide === 'blue' ? d.redPicks : d.bluePicks;
      const baseAllyUnits11 = ROLES.map((r, i) => _mkDraftTf11((i !== myRoleIdx && myRawPicks[i] && HUD_STATE.championsByKey[myRawPicks[i]]) ? myRawPicks[i] : _resolveMed(r), r));
      const baseEnemyUnits11 = ROLES.map((r, i) => _mkDraftTf11((enRawPicks[i] && HUD_STATE.championsByKey[enRawPicks[i]]) ? enRawPicks[i] : _resolveMed(r), r));
      const baseEnemyT11 = baseEnemyUnits11.map(u => u.p);
      const baseEnemyE11 = baseEnemyUnits11.map(u => u.ev);
      const enemyBoardSig = baseEnemyT11.map(p => p.champKey).join(',');
      const allyBoardSig = baseAllyUnits11.map((u, i) => i === myRoleIdx ? '_' : u.p.champKey).join(',');

      // Simulação 5v5 real (zero peso manual): se draft vazio usa o 5v5 pré-calculado em 3 cenários; com picks, simula o 5v5 real
      const _evalDraft5v5 = (champKey) => {
        const offB = _hasOff ? Precalc.getBuild(champKey) : null;
        if (allyPicks.length === 0 && enemyPicks.length === 0 && offB?.tfImpact) {
          return {
            score: Math.round(offB.tfImpact.score),
            neutral: offB.tfImpact.neutral,
            engage: offB.tfImpact.engage,
            vsEngage: offB.tfImpact.vsEngage,
            source: 'offline_3cenarios'
          };
        }
        const run = () => {
          const candU = _mkDraftTf11(champKey, myRole);
          const allyT = baseAllyUnits11.map((u, i) => i === myRoleIdx ? candU.p : u.p);
          const allyE = baseAllyUnits11.map((u, i) => i === myRoleIdx ? candU.ev : u.ev);
          const blueT = mySide === 'blue' ? allyT : baseEnemyT11;
          const redT = mySide === 'blue' ? baseEnemyT11 : allyT;
          const blueE = mySide === 'blue' ? allyE : baseEnemyE11;
          const redE = mySide === 'blue' ? baseEnemyE11 : allyE;
          const prevSc = HUD_STATE.tfScenario;
          try {
            HUD_STATE.tfScenario = { initiator: mySide, targetsHit: 3, targetFocus: 'carries', manualTargets: [], ccDurationSec: null, followUp: 'full' };
            const res = evaluateTeamFightScenario(blueT, redT, blueE, redE, 50);
            const myNeu = Number((mySide === 'blue' ? res.neutralBluePct : 100 - res.neutralBluePct).toFixed(1));
            const myEng = Number((mySide === 'blue' ? res.tfBluePct : 100 - res.tfBluePct).toFixed(1));
            return { score: Math.round((myNeu + myEng) / 2), neutral: myNeu, engage: myEng, vsEngage: null, source: 'live_5v5' };
          } finally {
            HUD_STATE.tfScenario = prevSc;
          }
        };
        if (typeof Precalc !== 'undefined' && Precalc.memo) {
          return Precalc.memo(`tf5v5|${mySide}|${myRoleIdx}|${champKey}|${allyBoardSig}|${enemyBoardSig}|${Precalc.kit(champKey)}`, run);
        }
        return run();
      };

      // Perfil real da composição inimiga para escolher itens situacionais pré-calculados
      const enemyEvals = enemyPicks.map(k => _mkDraftTf11(k, 'MID').ev);
      const enemyFrontEhp = enemyEvals.filter(e => getChampTacticalProfile(e.champ).isFrontline).reduce((s, e) => s + e.ehp, 0);
      const enPhysTot = enemyEvals.reduce((s, e) => s + e.dps * e.physShare, 0);
      const enMagTot = enemyEvals.reduce((s, e) => s + e.dps * e.magicShare, 0);
      const enAdFrac = enPhysTot / Math.max(1, enPhysTot + enMagTot);
      const enAssassins = enemyPicks.filter(k => (HUD_STATE.championsByKey[k]?.tags || []).includes('Assassin')).length;
      const enHealers = enemyPicks.filter(k => typeof _HEALERS !== 'undefined' && _HEALERS.has(k));

      // Filtrar candidatos viáveis para a Role do usuário
      const viableKeys = (ROLE_POOLS[myRole] || Object.keys(HUD_STATE.championsByKey))
        .filter(k => HUD_STATE.championsByKey[k] && !unavailableSet.has(k));
      [HUD_STATE.customPickKey, currentMyPick].forEach(k => { if (k && HUD_STATE.championsByKey[k] && !unavailableSet.has(k) && !viableKeys.includes(k)) viableKeys.push(k); });

      const _nashRole = _hasOff ? Precalc.getNash(myRole) : null;
      const _nashMap = {};
      if (_nashRole?.all) _nashRole.all.forEach(x => { _nashMap[x.champ] = x; });

      const _scoreOne = (champKey) => {
        const champ = HUD_STATE.championsByKey[champKey];
        const prof = getChampTacticalProfile(champ);
        const offBuild = _hasOff ? Precalc.getBuild(champKey) : null;

        if (poolFilter !== 'ALL' && !champ.tags.includes(poolFilter) && champKey !== HUD_STATE.customPickKey && champKey !== currentMyPick) {
          return null;
        }

        // 1) Calcula matematicamente a MELHOR das 17 Keystones para este candidato nesta matchup específica!
        const { player: candPlayer, runeRanking, bestRune, optEval: candOptEval } = _candVsTarget(champKey, myRole, enemyOptEval);

        const ex = { lane: null, syn: null };
        const reasons = [], reasonCats = [];
        const addR = (cat, txt) => { reasons.push(txt); reasonCats.push(cat); };
        let laneCounterScore = 50;

        // A) Matchup 1v1 (100% simulado, sem bônus/penalidades inventadas à mão)
        const fullRolePool = (ROLE_POOLS[myRole] || []).filter(k => k !== champKey && HUD_STATE.championsByKey[k]);
        const openRolePool = fullRolePool.filter(k => !unavailableSet.has(k));
        const ccUtilitySec = Math.max(AOE_CC_PROFILES[champ.id]?.dur || 0, (candOptEval.kitCcSec || 0) * 0.75);
        const flexRoles = ROLES.filter(r => (ROLE_POOLS[r] || []).includes(champKey));

        if (enemyOptEval && enemyOptPlayer) {
          const m1v1 = evaluateLaneMatchup1v1(candPlayer, enemyOptPlayer, candOptEval, enemyOptEval);
          laneCounterScore = m1v1.blueLaneProb;
          ex.lane = {
            mode: 'known', base: m1v1.blueLaneProb, short: m1v1.shortBluePct, long: m1v1.longBluePct,
            enemy: enemyLaner.name, expPen: 0, exposed: pickCtx.enemiesAfterTurn,
            rangeMe: candOptEval.range, rangeEn: enemyOptEval.range, msMe: candOptEval.moveSpeed, msEn: enemyOptEval.moveSpeed
          };
          addR('lane', `Ordem <strong>${pickCtx.slotCode}</strong> vs ${enemyLaner.name}: <strong>${m1v1.blueLaneProb}%</strong> Nv.6 (Curta 3s: ${m1v1.shortBluePct}% • All-In 8s: ${m1v1.longBluePct}%).`);

          const cross = _hasOff ? Precalc.getOfflineCrossover(champKey, enemyLaner.id) : null;
          if (cross && (cross.type === 3 || cross.type === 4)) {
            addR('lane', cross.type === 4
              ? `Ponto de virada calculado: começa atrás no Early e <strong>vira o 1v1 a partir do Nv.${cross.lvl}</strong>.`
              : `Ponto de virada calculado: domina o Early, mas ${enemyLaner.name} <strong>vira o 1v1 a partir do Nv.${cross.lvl}</strong>.`);
          }

          addR('build', `Melhor Runa Calculada: <strong>${bestRune.meta.name}</strong> (+${bestRune.score.toFixed(1)}% vs sem runa — ${bestRune.shineNote})`);
          if (Math.abs(candOptEval.range - enemyOptEval.range) >= 200) {
            addR('lane', `Diferença real de alcance (${candOptEval.range} vs ${enemyOptEval.range}) e MS (${candOptEval.moveSpeed} vs ${enemyOptEval.moveSpeed}).`);
          }
        } else {
          // Oponente direto ainda oculto: lê a matriz 1v1 contra toda a pool aberta da rota
          const openMatchups = openRolePool
            .map(oppK => ({ oppK, winPct: _getCachedRole1v1Win(champKey, oppK, myRole) }))
            .sort((a, b) => a.winPct - b.winPct);
          const worst3 = openMatchups.slice(0, 3);
          const best3 = [...openMatchups].reverse().slice(0, 3);
          const worst3Avg = worst3.length ? (worst3.reduce((s, x) => s + x.winPct, 0) / worst3.length) : 50;
          const best3Avg = best3.length ? (best3.reduce((s, x) => s + x.winPct, 0) / best3.length) : 50;
          const avgOpenWin = openMatchups.length ? (openMatchups.reduce((s, x) => s + x.winPct, 0) / openMatchups.length) : 50;
          const bannedCounters = fullRolePool
            .filter(k => bannedSet.has(k))
            .map(oppK => ({ oppK, winPct: _getCachedRole1v1Win(champKey, oppK, myRole) }))
            .filter(x => x.winPct <= 46)
            .sort((a, b) => a.winPct - b.winPct);

          if (pickCtx.posture === 'LAST_COUNTER') {
            laneCounterScore = Math.round((best3Avg + avgOpenWin) / 2);
            ex.lane = { mode: 'last', best3: best3.map(w => ({ k: w.oppK, win: w.winPct })), best3Avg: Math.round(best3Avg), avg: Math.round(avgOpenWin), poolSize: openMatchups.length };
            const bestTxt = best3.map(w => `${_nm2(w.oppK)} (${w.winPct}%)`).join(', ');
            addR('lane', `Ordem <strong>${pickCtx.slotCode} (${pickCtx.shortLabel})</strong>: teto de counter <strong>${Math.round(best3Avg)}%</strong> (pune ${bestTxt}) • média da pool: ${Math.round(avgOpenWin)}%.`);
          } else {
            // Peso do pior cenário = fração exata de picks inimigos restantes (exp / 5), zero constante inventada
            const exp = pickCtx.enemiesAfterTurn;
            const counterRiskWeight = Math.min(1, Math.max(0, exp / 5));
            laneCounterScore = Math.round(worst3Avg * counterRiskWeight + avgOpenWin * (1 - counterRiskWeight));
            ex.lane = {
              mode: 'blind', worst3: worst3.map(w => ({ k: w.oppK, win: w.winPct })), worst3Avg: Math.round(worst3Avg),
              avg: Math.round(avgOpenWin), w: counterRiskWeight, exp, poolSize: openMatchups.length,
              stabMult: 0, stab: 0, parts: { cc: 0, ccSec: +ccUtilitySec.toFixed(1), flex: 0, flexRoles, peel: 0, front: 0 },
              bannedCounters: bannedCounters.slice(0, 3).map(w => ({ k: w.oppK, win: w.winPct }))
            };
            const worstTxt = worst3.map(w => `${_nm2(w.oppK)} ${w.winPct}%`).join(', ');
            addR('lane', `Ordem <strong>${pickCtx.slotCode} (${pickCtx.shortLabel})</strong>: piso Blind <strong>${Math.round(worst3Avg)}%</strong> vs counters abertos (${worstTxt}) • média da pool: ${Math.round(avgOpenWin)}%.`);
            if (_nashMap[champKey] && _nashMap[champKey].nashPct >= 1) {
              addR('lane', `Equilíbrio de Nash da rota ${myRole}: peso ótimo de <strong>${_nashMap[champKey].nashPct}%</strong> (meta inexplorável).`);
            }
            if (bannedCounters.length > 0) {
              addR('lane', `Bans removeram counter(s): <strong>${bannedCounters.slice(0, 3).map(w => _nm2(w.oppK)).join(', ')}</strong>.`);
            }
          }
          addR('build', `Melhor Runa Calculada: <strong>${bestRune.meta.name}</strong> (+${bestRune.score.toFixed(1)}%).`);
        }

        // B) Impacto 5v5 REAL via simulador de Team Fight (sem pesos manuais)
        const tf5v5 = _evalDraft5v5(champKey);
        const synergyScore = Math.min(95, Math.max(5, tf5v5.score));
        ex.syn = {
          mode: 'tf5v5',
          source: tf5v5.source,
          tfNeutral: tf5v5.neutral,
          tfEngage: tf5v5.engage,
          tfVsEngage: tf5v5.vsEngage,
          final: synergyScore
        };
        addR('team', tf5v5.vsEngage != null
          ? `Team Fight 5v5 simulada (3 cenários): <strong>${synergyScore}%</strong> (Neutra ${tf5v5.neutral}% • Engage aliado ${tf5v5.engage}% • Recebendo engage ${tf5v5.vsEngage}%).`
          : `Team Fight 5v5 simulada c/ este draft: <strong>${synergyScore}%</strong> (Neutra ${tf5v5.neutral}% • Engage aliado ${tf5v5.engage}%).`);

        // C) Build real calculada da loja + itens situacionais testados
        const compBuild = [];
        const itNm = id => HUD_STATE.itemsById[id]?.name || id;
        if (offBuild) {
          if (offBuild.items3?.length) {
            addR('build', `Build ótima calculada (loja): <strong>${offBuild.items3.map(itNm).join(' → ')}</strong>${offBuild.bestBoot ? ` + ${itNm(offBuild.bestBoot)}` : ''}.`);
          }
          if (offBuild.goldSpike) {
            compBuild.push(`Spike/ouro: <strong>${itNm(offBuild.goldSpike.id)}</strong> (${offBuild.goldSpike.gold}g, +${offBuild.goldSpike.gain}%)`);
          }
          const sit = offBuild.situational || {};
          if (enemyPicks.length >= 2) {
            if (enAdFrac >= 0.65 && sit.fullAD?.item) compBuild.push(`vs AD: <strong>${itNm(sit.fullAD.item)}</strong>${sit.fullAD.gain > 0 ? ` (+${sit.fullAD.gain}%)` : ''}`);
            else if (enAdFrac <= 0.35 && sit.fullAP?.item) compBuild.push(`vs AP: <strong>${itNm(sit.fullAP.item)}</strong>${sit.fullAP.gain > 0 ? ` (+${sit.fullAP.gain}%)` : ''}`);
            if (enemyFrontEhp >= 4800 && sit.antiTank?.item) compBuild.push(`vs Tanques: <strong>${itNm(sit.antiTank.item)}</strong>${sit.antiTank.gain > 0 ? ` (+${sit.antiTank.gain}%)` : ''}`);
            if (enAssassins >= 2 && sit.antiBurst?.item) compBuild.push(`vs Burst: <strong>${itNm(sit.antiBurst.item)}</strong>${sit.antiBurst.gain > 0 ? ` (+${sit.antiBurst.gain}%)` : ''}`);
            if (enHealers.length >= 2 && sit.antiHeal?.item) compBuild.push(`vs Cura: <strong>${itNm(sit.antiHeal.item)}</strong>${sit.antiHeal.gain > 0 ? ` (+${sit.antiHeal.gain}%)` : ''}`);
          }
          if (myRole !== 'JNG' && offBuild.bestSpell2) {
            const spNm = SPELL_DATA[offBuild.bestSpell2.id]?.name || offBuild.bestSpell2.id;
            addR('build', `Melhor Feitiço 1v1 calculado: <strong>${spNm}</strong> (${offBuild.bestSpell2.deltaVsTp >= 0 ? '+' : ''}${offBuild.bestSpell2.deltaVsTp}% vs Teleporte).`);
          }
        }
        if (candOptEval.kitHook) {
          addR('build', `Mecânica de Kit no cálculo: <strong>${candOptEval.kitHook.label}</strong>.`);
        }

        if (ex.lane) ex.lane.rawBeforeClamp = Math.round(laneCounterScore);
        laneCounterScore = Math.min(95, Math.max(5, Math.round(laneCounterScore)));
        if (ex.lane) ex.lane.final = laneCounterScore;

        // Média exata 50% Rota (1v1) + 50% Time (5v5 TF) — zero peso arbitrário
        const laneWeight = 0.5;
        const fitScore = Math.round((laneCounterScore + synergyScore) / 2);
        const winRateDelta = (fitScore - 50).toFixed(1);

        let phases = null;
        try { phases = _computePhases(champKey, myRole, bestRune.keystoneId, enemyLaner ? enemyLaner.id : null, enemyOptPlayer ? enemyOptPlayer.keystoneId : null); }
        catch (e) { console.warn('Fases falharam p/', champKey, e); }
        const facts = {
          range: candOptEval.range, ms: candOptEval.moveSpeed, ehp: Math.round(candOptEval.ehp), dps: Math.round(candOptEval.dps), burst: Math.round(candOptEval.burst),
          ccSec: +ccUtilitySec.toFixed(1), physPct: Math.round((candOptEval.physShare || 0) * 100), flexRoles, peel: DISENGAGE_PEEL_CHAMPS.has(champKey), front: !!prof.isFrontline
        };

        const baseRec = ARCHETYPE_RECOMMENDATIONS[prof.primaryTag] || ARCHETYPE_RECOMMENDATIONS.Fighter;
        const recPreset = {
          ...baseRec,
          coreItem: offBuild?.items1?.[0] || baseRec.coreItem,
          spell2: myRole === 'JNG' ? 11 : (offBuild?.bestSpell2?.id || baseRec.spell2),
          keystoneId: bestRune.keystoneId
        };

        return {
          champ,
          prof,
          fitScore,
          laneCounterScore,
          synergyScore,
          winRateDelta: Number(winRateDelta) >= 0 ? `+${winRateDelta}%` : `${winRateDelta}%`,
          reasons,
          reasonCats,
          laneWeight,
          recPreset,
          topRunes: runeRanking.results.slice(0, 3),
          compBuild,
          pickCtx,
          explain: ex,
          phases,
          facts,
          enemyName: enemyLaner ? enemyLaner.name : null
        };
      };
      const scoredCandidates = _finalizeRanking(
        viableKeys.map(k => { try { return _scoreOne(k); } catch (e) { console.warn('Falha ao pontuar', k, e); return null; } }).filter(Boolean),
        enemyLaner
      );

      // Barra pré-jogo do Draft: probabilidade real da simulação 5v5 entre os times montados (+ projeção do #1 se seu slot estiver vazio)
      const topPick = scoredCandidates[0];
      const projKey = (!currentMyPick && topPick) ? topPick.champ.id : null;
      const buildFull5 = (picks, side) => ROLES.map((r, idx) => {
        const k = (side === mySide && idx === myRoleIdx && !picks[idx] && projKey)
          ? projKey
          : ((picks[idx] && HUD_STATE.championsByKey[picks[idx]]) ? picks[idx] : _resolveMed(r));
        return _mkDraftTf11(k, r);
      });
      const b5 = buildFull5(d.bluePicks, 'blue');
      const r5 = buildFull5(d.redPicks, 'red');
      let blueWr = 50;
      const prevTfBar = HUD_STATE.tfScenario;
      try {
        HUD_STATE.tfScenario = { initiator: 'neutral', targetsHit: 3, targetFocus: 'carries', manualTargets: [], ccDurationSec: null, followUp: 'full' };
        blueWr = evaluateTeamFightScenario(b5.map(u => u.p), r5.map(u => u.p), b5.map(u => u.ev), r5.map(u => u.ev), 50).neutralBluePct;
      } finally {
        HUD_STATE.tfScenario = prevTfBar;
      }
      const redWr = 100 - blueWr;
      document.getElementById('draft-blue-wr').textContent = `${blueWr.toFixed(1)}%`;
      document.getElementById('draft-red-wr').textContent = `${redWr.toFixed(1)}%`;
      document.getElementById('draft-wr-bar').style.width = `${blueWr}%`;

      // Pré-carrega também os kits CDragon 16.24 (.bin + GameData) do Top 6 candidatos recomendados (idempotente)
      ensureChampBinsLoaded(scoredCandidates.slice(0, 6).map(x => x.champ.id), () => {
        if (HUD_STATE.activePhase === 'draft') recalculateDraftOracle();
      });

      HUD_STATE._lastScored = scoredCandidates; HUD_STATE._lastEnemy = enemyLaner;
      renderBestPickCards(scoredCandidates, enemyLaner);
      try { renderPickAdvisor(scoredCandidates, enemyLaner); } catch (e) { console.warn('Advisor:', e); }
      try { renderLiveGamePlan(scoredCandidates, enemyLaner); } catch (e) { console.warn('Plano de Jogo:', e); }
      syncChameleonMode();
    }

    /**
     * Renderiza o Hero Card (#1 Recomendado ou Campeão em Análise) + Top 5 Alternativas
     */
    // ===== EXPLICAÇÃO DO PICK: por que este campeão, a conta do score e por que não os outros =====
    const _sgn = n => (n > 0 ? '+' : n < 0 ? '−' : '±') + Math.abs(Math.round(n));
    const _clr = n => n > 0 ? 'text-emerald-400' : n < 0 ? 'text-rose-400' : 'text-zinc-400';

    // ===== RANKING FINAL: nota de cada fase do jogo + variedade =====
    function _finalizeRanking(list, enemyLaner) {
      if (!list.length) return list;
      const mode = (document.getElementById('variety-select') || {}).value || 'balanced';
      const phNames = Object.keys(PHASE_DEFS);
      const stats = {};
      phNames.forEach(ph => {
        const vals = list.map(c => c.phases && c.phases[ph] ? c.phases[ph].power : null).filter(v => v != null);
        const mean = vals.reduce((a, b) => a + b, 0) / Math.max(1, vals.length);
        const sd = Math.sqrt(vals.reduce((a, b) => a + (b - mean) * (b - mean), 0) / Math.max(1, vals.length)) || 1;
        stats[ph] = { mean, sd };
      });
      list.forEach(c => {
        c.phaseRating = {}; c.phaseMode = enemyLaner ? 'duel' : 'pool';
        phNames.forEach(ph => {
          const p = c.phases && c.phases[ph];
          if (!p) { c.phaseRating[ph] = null; return; }
          c.phaseRating[ph] = (enemyLaner && p.duel != null)
            ? Math.round(p.duel)
            : Math.round(Math.max(25, Math.min(90, 50 + ((p.power - stats[ph].mean) / stats[ph].sd) * 10)));
        });
        c.bestPhase = phNames.slice().sort((a, b) => (c.phaseRating[b] || 0) - (c.phaseRating[a] || 0))[0];
      });
      HUD_STATE._phaseStats = stats;

      // Variedade: bônus p/ quem você quase nunca fixou + penalidade p/ quem acabou de ser #1 em outros drafts
      const hist = _recoHistory();
      const d = HUD_STATE.draft;
      const sig = JSON.stringify([d.bluePicks, d.redPicks, d.blueBans, d.redBans, d.userRole, d.userSide]);
      if (!HUD_STATE._topLog) HUD_STATE._topLog = [];
      const maxBonus = mode === 'focus' ? 0 : mode === 'explore' ? 6 : 2.5;
      const recentPenUnit = mode === 'focus' ? 0 : mode === 'explore' ? 2 : 1;
      const recent = HUD_STATE._topLog.filter(x => x.sig !== sig).map(x => x.key);
      list.forEach(c => {
        const seen = hist[c.champ.id] || 0;
        c.seen = seen;
        c.varietyBonus = +(maxBonus / (1 + seen * (mode === 'explore' ? 0.7 : 1))).toFixed(1);
        c.recentCount = recent.filter(k => k === c.champ.id).length;
        c.recentPenalty = +Math.min(maxBonus ? 4 : 0, c.recentCount * recentPenUnit).toFixed(1);
        c.varietyMode = mode;
        c.rankScore = c.fitScore + c.varietyBonus - c.recentPenalty;
      });
      list.sort((a, b) => (b.rankScore - a.rankScore) || (b.fitScore - a.fitScore));
      const last = HUD_STATE._topLog[HUD_STATE._topLog.length - 1];
      if (!last || last.sig !== sig) { HUD_STATE._topLog.push({ sig, key: list[0].champ.id }); if (HUD_STATE._topLog.length > 6) HUD_STATE._topLog.shift(); }
      else last.key = list[0].champ.id;
      return list;
    }
    // Alternativas variadas: melhores do ranking + estilos (classes) diferentes do herói
    function _pickAlts(candidates, hero, n) {
      const rest = candidates.filter(x => x.champ.id !== hero.champ.id);
      const out = [], used = new Set([hero.prof.primaryTag]);
      rest.slice(0, 3).forEach(x => { out.push(x); used.add(x.prof.primaryTag); });
      for (const x of rest.slice(3)) {
        if (out.length >= n) break;
        if (!used.has(x.prof.primaryTag) && x.fitScore >= hero.fitScore - 16) { x.altTag = 'Estilo diferente: ' + (ARCHETYPE_RECOMMENDATIONS[x.prof.primaryTag]?.label || x.prof.primaryTag); out.push(x); used.add(x.prof.primaryTag); }
      }
      for (const x of rest) { if (out.length >= n) break; if (!out.includes(x)) out.push(x); }
      return out;
    }
    function _planReady() {
      const d = HUD_STATE.draft;
      const their = d.userSide === 'blue' ? d.redPicks : d.bluePicks;
      return Boolean(their[ROLES.indexOf(d.userRole)]);
    }

    function pickVsOther(a, o) {
      const dl = a.laneCounterScore - o.laneCounterScore, ds = a.synergyScore - o.synergyScore;
      return { dl, ds, dfit: a.fitScore - o.fitScore };
    }
    // Linha da "conta": rótulo, valor e o que significa
    const _calcRow = (label, val, note) => `<li class="flex items-start justify-between gap-3 leading-snug"><span class="text-zinc-300">${label}${note ? `<span class="block text-[10px] text-zinc-500">${note}</span>` : ''}</span><span class="font-mono text-[11px] text-zinc-100 shrink-0">${val}</span></li>`;
    function buildScoreExplain(hero) {
      const ex = hero.explain || {}, L = ex.lane, S = ex.syn;
      const lw = hero.laneWeight != null ? hero.laneWeight : 0.5, lwp = Math.round(lw * 100);
      let laneHtml = '';
      if (L && L.mode === 'known') {
        laneHtml = [
          _calcRow(`Duelo 1v1 simulado contra <strong>${L.enemy}</strong> (Nv.6, runa ideal dos dois)`, `${L.base}%`, `troca curta 3s: ${L.short}% • all-in 8s: ${L.long}%`),
          Math.abs(L.rangeMe - L.rangeEn) >= 200 ? _calcRow('Alcance e velocidade', `${L.rangeMe} vs ${L.rangeEn}`, `MS ${L.msMe} vs ${L.msEn} (já entra no atraso de aproximação da simulação)`) : ''
        ].join('');
      } else if (L && L.mode === 'blind') {
        const nm = k => _nm2(k);
        laneHtml = [
          _calcRow('Pior cenário: média contra os 3 piores counters abertos', `${L.worst3Avg}%`, L.worst3.map(w => `${nm(w.k)} ${w.win}%`).join(' • ')),
          _calcRow(`Cenário médio: contra toda a rota aberta (${L.poolSize} campeões)`, `${L.avg}%`, 'matriz 1v1 simulada Nv.6 contra cada um'),
          _calcRow('Peso do pior cenário (exposição do draft)', `${Math.round(L.w * 100)}%`, `${L.exp} de 5 picks inimigos ainda podem responder depois de você (fração exata ${L.exp}/5)`),
          L.bannedCounters && L.bannedCounters.length ? _calcRow('Bans já removeram counters seus', '✓', L.bannedCounters.map(w => `${nm(w.k)} (${w.win}%)`).join(', ')) : ''
        ].join('');
      } else if (L && L.mode === 'last') {
        const nm = k => _nm2(k);
        laneHtml = [
          _calcRow('Teto: média dos 3 melhores alvos que você pune', `${L.best3Avg}%`, L.best3.map(w => `${nm(w.k)} ${w.win}%`).join(' • ')),
          _calcRow(`Média contra toda a rota aberta (${L.poolSize} campeões)`, `${L.avg}%`, 'matriz 1v1 simulada Nv.6'),
          _calcRow('Fórmula', `(${L.best3Avg} + ${L.avg}) ÷ 2`, 'média direta entre teto de counter e força média na rota')
        ].join('');
      }
      if (L) {
        laneHtml += `<li class="flex items-center justify-between pt-1.5 mt-1 border-t border-white/[0.06]"><span class="text-sky-300 font-semibold">Nota de rota (1v1)</span><span class="font-mono text-sm font-bold text-sky-300">${L.final}%</span></li>`;
      }
      let synHtml = '';
      if (S) {
        synHtml = [
          _calcRow('Team Fight 5v5 Neutra (Front-to-Back 8s)', `${S.tfNeutral}%`, 'ambos os times batem sem CC de abertura (Nv.11, 1º item calculado da loja)'),
          _calcRow('Team Fight 5v5 com Engage Aliado (CC em 3)', `${S.tfEngage}%`, 'simulação física por alvo com TTK, armadura/RM reais e dano anulado no stun'),
          S.tfVsEngage != null ? _calcRow('Team Fight 5v5 Recebendo Engage', `${S.tfVsEngage}%`, 'sobrevivência e contra-ataque quando o inimigo inicia primeiro') : ''
        ].join('');
        synHtml += `<li class="flex items-center justify-between pt-1.5 mt-1 border-t border-white/[0.06]"><span class="text-emerald-300 font-semibold">Nota de time (5v5 real)</span><span class="font-mono text-sm font-bold text-emerald-300">${S.final}%</span></li>`;
      }
      let varHtml = '';
      if (hero.varietyMode && hero.varietyMode !== 'focus') {
        varHtml = `<div class="text-[11px] text-zinc-400 leading-snug"><strong class="text-zinc-300">Variedade (${hero.varietyMode === 'explore' ? 'Explorar' : 'Equilibrado'}):</strong> ordem = encaixe ${hero.fitScore}% ${hero.varietyBonus ? `<span class="text-emerald-400">+${hero.varietyBonus}</span> (fixado ${hero.seen}×)` : ''} ${hero.recentPenalty ? `<span class="text-rose-400">−${hero.recentPenalty}</span> (#1 em ${hero.recentCount} draft(s) recente(s))` : ''}.</div>`;
      }
      const ph = hero.phaseRating || {};
      const phHtml = hero.phases ? `<div class="text-[11px] text-zinc-400 leading-snug"><strong class="text-zinc-300">Fases:</strong> ${Object.keys(PHASE_DEFS).map(k => `${PHASE_DEFS[k].short} <span class="font-mono text-zinc-100">${ph[k] ?? '–'}</span>`).join(' • ')} — pico no <strong class="text-zinc-200">${PHASE_DEFS[hero.bestPhase]?.short || '-'}</strong>.</div>` : '';
      return `
        <details class="group bg-black/25 rounded-lg border border-white/[0.06] overflow-hidden">
          <summary class="cursor-pointer select-none px-3 py-2 text-[11px] font-medium text-zinc-300 hover:text-white flex items-center justify-between transition">
            <span class="flex items-center gap-1.5">
              <span class="w-1.5 h-1.5 rounded-full bg-sky-400"></span>
              <span>Ver demonstração matemática completa (1v1 + TF 5v5)</span>
            </span>
            <span class="font-mono text-[10px] text-zinc-500 group-open:rotate-180 transition-transform">▾</span>
          </summary>
          <div class="px-3 pb-3 pt-1.5 border-t border-white/[0.05] space-y-3">
            <div>
              <div class="text-[11px] font-semibold text-sky-300 mb-1">Rota ${hero.laneCounterScore}% <span class="text-zinc-500 font-normal">— ${L && L.mode === 'known' ? 'duelo direto simulado' : L && L.mode === 'last' ? 'last pick vs pool aberta' : 'blind pick vs pool aberta'}</span></div>
              <ul class="space-y-1.5">${laneHtml}</ul>
            </div>
            <div>
              <div class="text-[11px] font-semibold text-emerald-300 mb-1">Time ${hero.synergyScore}% <span class="text-zinc-500 font-normal">— simulação real 5v5 (zero peso manual)</span></div>
              <ul class="space-y-1.5">${synHtml}</ul>
            </div>
            <div class="font-mono text-[11px] text-zinc-300 bg-black/35 rounded-md px-2.5 py-1.5 border border-white/[0.05]">Encaixe = rota ${hero.laneCounterScore}% × ${lwp}% + time ${hero.synergyScore}% × ${100 - lwp}% = <strong class="text-zinc-100">${hero.fitScore}%</strong></div>
            ${varHtml}${phHtml}
          </div>
        </details>`;
    }
    function buildPickWhy(hero, candidates, enemyLaner, heroRank) {
      const first = candidates[0], second = candidates[1];
      let verdict;
      if (heroRank === 1 && second) {
        const v = pickVsOther(hero, second);
        verdict = v.dfit >= 0
          ? `<strong>${hero.champ.name}</strong> lidera o draft: <strong>+${v.dfit} pts</strong> sobre ${second.champ.name} (Rota <span class="${_clr(v.dl)}">${_sgn(v.dl)}</span> · Time <span class="${_clr(v.ds)}">${_sgn(v.ds)}</span>).`
          : `<strong>${hero.champ.name}</strong> em #1 pelo filtro de variedade (${Math.abs(v.dfit)} pts do encaixe bruto de ${second.champ.name}, bônus +${hero.varietyBonus}).`;
      } else if (heroRank > 1) {
        const v = pickVsOther(hero, first);
        verdict = `<strong>${hero.champ.name}</strong> (#${heroRank}) está <strong>${Math.abs(v.dfit)} pts</strong> ${v.dfit < 0 ? 'atrás' : 'à frente'} do #1 ${first.champ.name} (Rota <span class="${_clr(v.dl)}">${_sgn(v.dl)}</span> · Time <span class="${_clr(v.ds)}">${_sgn(v.ds)}</span>).`;
      } else verdict = `<strong>${hero.champ.name}</strong> é o melhor candidato disponível com os filtros atuais.`;

      const groups = [['lane', 'Rota', 'text-sky-300 bg-sky-500/10 border-sky-400/25'], ['team', 'Comp', 'text-emerald-300 bg-emerald-500/10 border-emerald-400/25'], ['build', 'Kit', 'text-amber-300 bg-amber-500/10 border-amber-400/25']];
      const cats = hero.reasonCats || [];
      const highlights = [];
      groups.forEach(([cat, label, badgeCls]) => {
        const items = hero.reasons.filter((r, i) => (cats[i] || 'team') === cat);
        items.slice(0, 2).forEach(r => highlights.push({ label, badgeCls, text: r }));
      });

      const highlightsHtml = highlights.slice(0, 4).map(h => `
        <li class="flex items-start gap-2 text-[11px] text-zinc-300 leading-snug">
          <span class="px-1.5 py-0.5 rounded border font-mono text-[9px] font-bold uppercase shrink-0 mt-0.5 ${h.badgeCls}">${h.label}</span>
          <span>${h.text}</span>
        </li>
      `).join('');

      return `
        <div class="relative space-y-2.5 oracle-subcard rounded-xl p-3">
          <div class="text-xs text-zinc-100 leading-snug">${verdict}</div>
          ${highlightsHtml ? `<ul class="space-y-1.5">${highlightsHtml}</ul>` : ''}
          ${buildScoreExplain(hero)}
        </div>`;
    }

    // Bloco compacto "Especialistas por Fase do Jogo"
    function buildPhasePicksHtml(candidates, hero, enemyLaner) {
      const topFit = Math.max(...candidates.map(c => c.fitScore));
      const viable = candidates.filter(c => c.phases && c.fitScore >= topFit - 15);
      if (viable.length < 2) return '';
      const mode = hero.phaseMode;
      const cols = Object.keys(PHASE_DEFS).map(ph => {
        const ranked = viable.slice().sort((a, b) => (b.phaseRating[ph] || 0) - (a.phaseRating[ph] || 0)).slice(0, 2);
        const chip = (c, i) => `<button type="button" onclick="setCustomPick('${c.champ.id}')" title="Inspecionar ${c.champ.name} — encaixe geral ${c.fitScore}%" class="w-full flex items-center justify-between gap-2 ${i === 0 ? 'bg-[#090b11] border-white/[0.11]' : 'bg-white/[0.015] border-white/[0.05]'} border rounded-lg px-2 py-1.5 hover:border-sky-400/50 transition text-left">
            <span class="flex items-center gap-2 min-w-0">
              <img src="${HUD_STATE.baseUrl}/img/champion/${c.champ.image.full}" class="${i === 0 ? 'w-7 h-7' : 'w-6 h-6'} rounded-md object-cover shrink-0" alt="${c.champ.name}">
              <span class="min-w-0">
                <span class="block text-xs font-semibold text-zinc-100 truncate">${c.champ.name}</span>
                <span class="block text-[10px] font-mono text-zinc-500">Fit ${c.fitScore}%</span>
              </span>
            </span>
            <span class="font-mono text-xs font-extrabold ${c.phaseRating[ph] >= 55 ? 'text-emerald-400' : 'text-sky-400'} shrink-0">${c.phaseRating[ph]}${mode === 'duel' ? '%' : ''}</span>
          </button>`;
        return `<div class="space-y-1.5"><div class="flex items-center justify-between text-[10px] font-mono"><span class="font-bold uppercase tracking-wider text-zinc-300">${PHASE_DEFS[ph].short}</span><span class="text-zinc-500">Nv.${PHASE_DEFS[ph].lvl}</span></div>${ranked.map(chip).join('')}</div>`;
      }).join('');
      return `
        <div class="oracle-card rounded-xl p-3.5 space-y-2.5">
          <div class="flex items-center justify-between gap-2">
            <span class="text-[11px] font-mono font-bold uppercase tracking-wider text-zinc-300">Melhores por Janela de Tempo</span>
            <span class="text-[10px] font-mono text-zinc-500">${mode === 'duel' ? `1v1 vs ${enemyLaner.name}` : 'Poder relativo na rota'}</span>
          </div>
          <div class="grid grid-cols-1 sm:grid-cols-3 gap-2.5">${cols}</div>
        </div>`;
    }

    function renderBestPickCards(candidates, enemyLaner) {
      const area = document.getElementById('best-pick-recommendations-area');
      if (!area) return;
      if (!candidates || candidates.length === 0) {
        area.innerHTML = `<div class="bg-[#12141c] border border-white/[0.07] rounded-xl p-6 text-center text-zinc-400 text-xs">Nenhum campeão encontrado neste filtro. Selecione "Todas Classes".</div>`;
        return;
      }

      const d = HUD_STATE.draft;
      const mySlotKey = (d.userSide === 'blue' ? d.bluePicks : d.redPicks)[ROLES.indexOf(d.userRole)];
      const customEntry = HUD_STATE.customPickKey ? candidates.find(x => x.champ.id === HUD_STATE.customPickKey) : null;
      const hero = customEntry || candidates[0];
      const heroRank = candidates.indexOf(hero) + 1;
      const isCustomHero = Boolean(customEntry);
      const alts = _pickAlts(candidates, hero, 6);
      const planReady = _planReady();
      const planAttr = planReady ? '' : ' disabled title="Defina o pick inimigo da sua rota para liberar o Plano de Jogo"';
      const planCls = planReady ? '' : ' opacity-40 cursor-not-allowed';

      HUD_STATE.lastBestPickKey = candidates[0].champ.id;

      const heroPortrait = `${HUD_STATE.baseUrl}/img/champion/${hero.champ.image.full}`;
      const heroSplash = getOracleSplashUrl(hero.champ.id);
      const runeObj = HUD_STATE.runesById[hero.recPreset.keystoneId];
      const runeImg = runeObj ? getOracleRuneIconUrl(runeObj.icon) : '';
      const itemObj = HUD_STATE.itemsById[hero.recPreset.coreItem];
      const itemImg = itemObj ? `${HUD_STATE.baseUrl}/img/item/${itemObj.image.full}` : '';
      const safeHeroName = hero.champ.name.replace(/'/g, "\\'");
      const isLockedInSlot = mySlotKey === hero.champ.id;

      const isSandbox = HUD_STATE.appMode === 'sandbox';
      const heroPh = hero.phaseRating || {};
      const bestPhLbl = hero.bestPhase && PHASE_DEFS[hero.bestPhase] ? PHASE_DEFS[hero.bestPhase].short : null;

      const heroHtml = `
        <div class="oracle-card border ${isCustomHero ? 'border-sky-400/45 shadow-[0_0_25px_-8px_rgba(56,189,248,0.3)]' : 'border-white/[0.09]'} rounded-2xl p-4 relative overflow-hidden space-y-3.5">
          <!-- Splash Art com Vinheta Cinematográfica -->
          <div class="pointer-events-none absolute inset-y-0 right-0 w-2/3 opacity-[0.26]" style="background-image:url('${heroSplash}'); background-size:cover; background-position:center 18%; -webkit-mask-image:linear-gradient(270deg, rgba(0,0,0,1) 0%, rgba(0,0,0,0.4) 48%, rgba(0,0,0,0) 92%); mask-image:linear-gradient(270deg, rgba(0,0,0,1) 0%, rgba(0,0,0,0.4) 48%, rgba(0,0,0,0) 92%);"></div>

          <div class="relative flex flex-wrap items-start justify-between gap-3">
            <div class="flex items-center gap-3.5">
              <img src="${heroPortrait}" alt="${hero.champ.name}" class="w-16 h-16 rounded-xl border-2 ${isCustomHero ? 'border-sky-400/70' : 'border-white/[0.20]'} object-cover shrink-0 shadow-xl" />
              <div>
                <div class="flex flex-wrap items-center gap-1.5">
                  <span class="px-2 py-0.5 rounded-md text-[10px] font-mono font-extrabold uppercase tracking-wider ${isCustomHero ? 'bg-sky-500/25 text-sky-200 border border-sky-400/40' : 'bg-zinc-100 text-zinc-950'}">
                    ${isCustomHero ? `INSPEÇÃO • #${heroRank}` : '#1 MELHOR PICK'}
                  </span>
                  <span class="px-1.5 py-0.5 rounded-md text-[10px] font-mono font-semibold ${hero.prof.dmgType.includes('AP') ? 'bg-indigo-500/15 text-indigo-300 border border-indigo-400/25' : 'bg-amber-500/15 text-amber-300 border border-amber-400/25'}">
                    ${hero.prof.dmgType}
                  </span>
                  ${hero.pickCtx ? `
                    <span class="px-1.5 py-0.5 rounded-md border text-[10px] font-mono font-bold ${hero.pickCtx.posture === 'LAST_COUNTER' ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30' : hero.pickCtx.posture === 'FIRST_BLIND' ? 'bg-sky-500/15 text-sky-300 border-sky-400/30' : 'bg-white/[0.06] text-zinc-300 border-white/[0.12]'}">
                      ${hero.pickCtx.badgeLabel}
                    </span>
                  ` : ''}
                  ${bestPhLbl ? `<span class="px-1.5 py-0.5 rounded-md bg-amber-500/15 border border-amber-400/30 text-amber-300 text-[10px] font-mono font-semibold">★ Pico ${bestPhLbl}</span>` : ''}
                </div>
                <h3 class="text-2xl font-extrabold text-zinc-100 tracking-tight mt-1 leading-tight">${hero.champ.name}</h3>
                <div class="text-xs text-zinc-400">${hero.recPreset.label}</div>
              </div>
            </div>

            <!-- Score Tabular Destacado -->
            <div class="bg-[#080a10]/90 border border-white/[0.11] rounded-xl px-4 py-2.5 text-right backdrop-blur-md shadow-lg">
              <div class="text-[9px] font-mono uppercase tracking-[0.14em] text-zinc-500">Fit Matemático</div>
              <div class="font-mono text-3xl font-extrabold text-zinc-50 leading-none mt-1">${hero.fitScore}<span class="text-base text-zinc-400">%</span></div>
              <div class="text-[11px] font-mono font-bold text-emerald-400 mt-1">${hero.winRateDelta} WR</div>
            </div>
          </div>

          <!-- 3 Métricas Visuais Lado a Lado: Rota 1v1 • Sinergia 5v5 • Curva E/M/L -->
          <div class="relative grid grid-cols-1 sm:grid-cols-3 gap-2.5 oracle-subcard p-3 rounded-xl">
            <div>
              <div class="flex justify-between text-[11px] mb-1.5">
                <span class="text-zinc-400 font-medium truncate">Rota ${enemyLaner ? `vs ${enemyLaner.name}` : '1v1'}</span>
                <span class="font-mono font-bold text-sky-400">${hero.laneCounterScore}/100</span>
              </div>
              <div class="w-full h-1.5 bg-zinc-800/90 rounded-full overflow-hidden">
                <div style="width: ${hero.laneCounterScore}%" class="h-full bg-gradient-to-r from-sky-500 to-sky-300 rounded-full"></div>
              </div>
            </div>
            <div>
              <div class="flex justify-between text-[11px] mb-1.5">
                <span class="text-zinc-400 font-medium">Sinergia 5v5</span>
                <span class="font-mono font-bold text-emerald-400">${hero.synergyScore}/100</span>
              </div>
              <div class="w-full h-1.5 bg-zinc-800/90 rounded-full overflow-hidden">
                <div style="width: ${hero.synergyScore}%" class="h-full bg-gradient-to-r from-emerald-500 to-emerald-300 rounded-full"></div>
              </div>
            </div>
            <div class="flex flex-col justify-between">
              <div class="flex justify-between text-[11px] mb-1">
                <span class="text-zinc-400 font-medium">Curva E · M · L</span>
                <span class="font-mono text-[10px] text-zinc-500">${hero.phaseMode === 'duel' ? '1v1%' : 'Score'}</span>
              </div>
              <div class="grid grid-cols-3 gap-1 font-mono text-[10px] text-center">
                ${['early', 'mid', 'late'].map(k => {
                  const val = heroPh[k];
                  const isPk = hero.bestPhase === k;
                  return `<span class="py-0.5 rounded border ${isPk ? 'bg-emerald-500/15 border-emerald-400/35 text-emerald-300 font-bold' : 'bg-white/[0.03] border-white/[0.06] text-zinc-300'}">${k[0].toUpperCase()} ${val ?? '–'}</span>`;
                }).join('')}
              </div>
            </div>
          </div>

          ${buildPickWhy(hero, candidates, enemyLaner, heroRank)}

          <!-- Rodapé: Setup & CTAs -->
          <div class="relative pt-2.5 border-t border-white/[0.07] flex flex-wrap items-center justify-between gap-2.5">
            <div class="flex flex-wrap items-center gap-2 text-[11px]">
              ${runeObj ? `
                <div class="flex items-center gap-1.5 bg-[#090b10] px-2.5 py-1 rounded-lg border border-white/[0.08]">
                  <img src="${runeImg}" class="w-4 h-4" />
                  <span class="text-zinc-200 font-medium">${runeObj.name}</span>
                </div>
              ` : ''}
              ${itemObj ? `
                <div class="flex items-center gap-1.5 bg-[#090b10] px-2.5 py-1 rounded-lg border border-white/[0.08]">
                  <img src="${itemImg}" class="w-4 h-4 rounded-sm" />
                  <span class="text-zinc-300">${itemObj.name}</span>
                </div>
              ` : ''}
            </div>

            <div class="flex flex-wrap items-center gap-1.5">
              <button${planAttr} onclick="previewChampInGamePlan('${hero.champ.id}')" class="h-8 px-3 rounded-lg bg-[#161a28] hover:bg-[#1f2538] border border-white/[0.11] text-zinc-200 font-semibold text-xs transition${planCls}">
                Plano de Jogo
              </button>
              <button onclick="exportRunePageToLcu(${hero.recPreset.keystoneId}, '${safeHeroName}')" class="h-8 px-3.5 rounded-lg bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/45 text-sky-200 font-semibold text-xs transition shadow-sm">
                Enviar Runa p/ LoL
              </button>
              ${isSandbox ? `
                <button onclick="applyRecommendedPick('${hero.champ.id}', false)" class="h-8 px-3.5 rounded-lg ${isLockedInSlot ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40' : 'bg-zinc-100 hover:bg-white text-zinc-950'} font-bold text-xs transition">
                  ${isLockedInSlot ? 'Fixado no Slot' : `Fixar ${hero.champ.name}`}
                </button>
              ` : ''}
            </div>
          </div>
        </div>
      `;

      const altsHtml = `
        <div class="space-y-2">
          <div class="flex items-center justify-between px-0.5">
            <span class="text-[11px] font-mono font-bold uppercase tracking-wider text-zinc-300">Top Alternativas Calculadas (${d.userRole})</span>
            <span class="text-[10px] font-mono text-zinc-500">Clique em qualquer cartão para inspecionar</span>
          </div>
          <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            ${alts.map((alt) => {
              const rankNum = candidates.indexOf(alt) + 1;
              const isSlot = mySlotKey === alt.champ.id;
              const v = pickVsOther(alt, hero);
              return `
                <div onclick="setCustomPick('${alt.champ.id}')" class="cursor-pointer oracle-card hover:border-sky-400/45 border ${isSlot ? 'border-sky-400/55' : 'border-white/[0.075]'} rounded-xl p-3 flex flex-col justify-between gap-2.5 transition group">
                  <div class="flex items-start justify-between gap-2">
                    <div class="flex items-center gap-2.5 min-w-0">
                      <img src="${HUD_STATE.baseUrl}/img/champion/${alt.champ.image.full}" alt="${alt.champ.name}" class="w-10 h-10 rounded-lg border border-white/[0.12] group-hover:border-sky-400/50 object-cover shrink-0 transition" />
                      <div class="min-w-0">
                        <div class="flex items-center gap-1.5">
                          <span class="text-[10px] font-mono font-bold text-zinc-500">#${rankNum}</span>
                          <span class="font-bold text-xs text-zinc-100 truncate">${alt.champ.name}</span>
                        </div>
                        <div class="flex items-center gap-1.5 mt-0.5 text-[10px] font-mono">
                          <span class="${alt.prof.dmgType.includes('AP') ? 'text-indigo-300' : 'text-amber-300/90'}">${alt.prof.dmgType}</span>
                          <span class="text-zinc-600">·</span>
                          <span class="text-emerald-400">${alt.winRateDelta}</span>
                        </div>
                      </div>
                    </div>
                    <div class="text-right shrink-0">
                      <div class="font-mono text-base font-extrabold text-zinc-100 leading-none">${alt.fitScore}%</div>
                      <div class="font-mono text-[9px] ${_clr(v.dfit)} mt-0.5">${_sgn(v.dfit)} pt</div>
                    </div>
                  </div>

                  <div class="space-y-1 text-[10px] font-mono bg-[#090b10]/80 rounded-lg px-2 py-1.5 border border-white/[0.05]">
                    <div class="flex items-center justify-between">
                      <span class="text-zinc-500">Rota</span>
                      <span class="text-sky-300 font-semibold">${alt.laneCounterScore} <span class="${_clr(v.dl)}">(${_sgn(v.dl)})</span></span>
                    </div>
                    <div class="flex items-center justify-between">
                      <span class="text-zinc-500">Time 5v5</span>
                      <span class="text-emerald-300 font-semibold">${alt.synergyScore} <span class="${_clr(v.ds)}">(${_sgn(v.ds)})</span></span>
                    </div>
                  </div>

                  <div class="flex items-center gap-1.5" onclick="event.stopPropagation()">
                    <button type="button" onclick="setCustomPick('${alt.champ.id}')" class="flex-1 py-1 rounded-md bg-white/[0.05] hover:bg-white/[0.11] text-[10px] font-semibold text-zinc-200 transition">
                      Inspecionar
                    </button>
                    <button type="button"${planAttr} onclick="previewChampInGamePlan('${alt.champ.id}')" class="px-2 py-1 rounded-md bg-white/[0.04] hover:bg-white/[0.10] text-[10px] font-semibold text-zinc-300 transition${planCls}">
                      Plano
                    </button>
                    ${isSandbox ? `
                      <button type="button" onclick="applyRecommendedPick('${alt.champ.id}', false)" class="px-2 py-1 rounded-md ${isSlot ? 'bg-sky-500/20 text-sky-300' : 'bg-sky-500/15 hover:bg-zinc-100 hover:text-zinc-950 text-sky-300'} text-[10px] font-bold transition">
                        ${isSlot ? 'Ativo' : 'Fixar'}
                      </button>
                    ` : ''}
                  </div>
                </div>
              `;
            }).join('')}
          </div>
        </div>
      `;

      const phaseHtml = buildPhasePicksHtml(candidates, hero, enemyLaner);
      HUD_STATE._shownKeys = new Set([hero.champ.id, ...alts.map(x => x.champ.id), ...candidates.slice(0, 3).map(x => x.champ.id)]);
      area.innerHTML = heroHtml + altsHtml + phaseHtml;
    }

    /**
     * Aplica o campeão recomendado ao slot do usuário no Draft
     */
    function applyRecommendedPick(champKey, goLiveImmediately = false) {
      const d = HUD_STATE.draft;
      const roleIdx = ROLES.indexOf(d.userRole);
      if (d.userSide === 'blue') {
        d.bluePicks[roleIdx] = champKey;
        d.blueHover[roleIdx] = false;
      } else {
        d.redPicks[roleIdx] = champKey;
        d.redHover[roleIdx] = false;
      }
      rememberManualPick(d.userSide, roleIdx, champKey);
      _bumpRecoHistory(champKey);
      HUD_STATE.previewGamePlanChampKey = null;
      HUD_STATE.customPickKey = null;
      HUD_STATE.aoVivoManualOverride = false;
      renderDraftBoard();
      recalculateDraftOracle();

      if (goLiveImmediately) {
        lockDraftAndGoLive();
      }
    }

    /**
     * Converte o Draft completo para a Bancada do Sandbox (ou abre Sandbox se goToSandboxTab=true)
     */
    function lockDraftAndGoLive(goToSandboxTab = true) {
      const d = HUD_STATE.draft;
      const fallbackBlue = ROLES.map(r => neutralReferenceChamp(r, 0));
      const fallbackRed  = ROLES.map(r => neutralReferenceChamp(r, 1));

      const buildTeamFromDraft = (picks, fallbacks, side, enemyPicks, enemyFallbacks) => {
        return ROLES.map((role, idx) => {
          const _isMeEarly = (d.userSide === side && d.userRole === role);
          const champKey = (HUD_STATE.appMode === 'live' && _isMeEarly && HUD_STATE.previewGamePlanChampKey && HUD_STATE.championsByKey[HUD_STATE.previewGamePlanChampKey])
            ? HUD_STATE.previewGamePlanChampKey
            : (picks[idx] || fallbacks[idx]);
          const oppKey = enemyPicks[idx] || enemyFallbacks[idx];
          const champ = HUD_STATE.championsByKey[champKey] || Object.values(HUD_STATE.championsByKey)[0];
          const oppChamp = HUD_STATE.championsByKey[oppKey] || Object.values(HUD_STATE.championsByKey)[0];
          const prof = getChampTacticalProfile(champ);
          const rec = ARCHETYPE_RECOMMENDATIONS[prof.primaryTag] || ARCHETYPE_RECOMMENDATIONS.Fighter;
          const isMe = (d.userSide === side && d.userRole === role);

          let tempAtt = null, tempDef = null;
          try {
            tempAtt = evaluatePlayerPower({ champKey: champ.id, level: 6, spell1Id: 4, spell2Id: role === 'JNG' ? 11 : rec.spell2, keystoneId: rec.keystoneId, items: [], assignedRole: role }, 6);
            tempDef = evaluatePlayerPower({ champKey: oppChamp.id, level: 6, spell1Id: 4, spell2Id: 14, keystoneId: 8010, items: [], assignedRole: role }, 6);
          } catch (e) { console.warn('Avaliação inicial falhou:', champ.id, e); }
          let optRuneId = rec.keystoneId;
          try { if (tempAtt && tempDef) optRuneId = rankAllKeystonesForMatchup(tempAtt, tempDef, 'mixed').results[0]?.keystoneId || rec.keystoneId; } catch (e) { console.warn('Runa ótima falhou p/', champ.id, e); }

          return {
            summonerName: isMe ? 'VOCÊ' : `${role} ${side === 'blue' ? 'Azul' : 'Verm'}${picks[idx] ? '' : ' (ref)'}`,
            isMe,
            champKey: champ.id,
            champId: Number(champ.key),
            level: 1,
            spell1Id: 4,
            spell2Id: role === 'JNG' ? 11 : rec.spell2,
            keystoneId: optRuneId,
            hasBonePlating: false,
            items: role === 'ADC' ? [null, null, null, null, null, null, null] : [null, null, null, null, null, null],
            kills: 0,
            deaths: 0,
            assists: 0,
            assignedRole: role
          };
        });
      };

      HUD_STATE.currentMatch = {
        source: 'DRAFT IMPORTADO',
        gameMode: 'Draft 5v5',
        gameLengthSec: 0,
        blueTeam: buildTeamFromDraft(d.bluePicks, fallbackBlue, 'blue', d.redPicks, fallbackRed),
        redTeam: buildTeamFromDraft(d.redPicks, fallbackRed, 'red', d.bluePicks, fallbackBlue)
      };

      updateTopHudMeta();
      const emptySlots = [];
      ['blue', 'red'].forEach(sd => (sd === 'blue' ? d.bluePicks : d.redPicks).forEach((k, i) => { if (!k) emptySlots.push(`${ROLES[i]} ${sd === 'blue' ? 'Azul' : 'Verm'}`); }));
      setConnectionStatus(emptySlots.length ? 'info' : 'success', emptySlots.length
        ? `Slots vazios preenchidos c/ referência (${emptySlots.length})`
        : 'Draft 5v5 sincronizado no Sandbox');
      if (goToSandboxTab) {
        switchAppPhase('live', true);
      }
    }

    function setDraftSyncStatus(type, htmlMsg) {
      const el = document.getElementById('draft-sync-status');
      if (!el) return;
      const styles = {
        loading: 'border-amber-500/40 text-amber-200 bg-[#14161e]/95',
        success: 'border-emerald-500/40 text-emerald-200 bg-[#14161e]/95',
        warning: 'border-amber-500/40 text-amber-200 bg-[#14161e]/95',
        error: 'border-rose-500/40 text-rose-200 bg-[#14161e]/95'
      };
      el.className = `fixed bottom-3.5 right-3.5 z-50 max-w-md rounded-lg px-3.5 py-2.5 text-xs border backdrop-blur-md shadow-2xl flex items-center justify-between gap-3 ${styles[type] || styles.warning}`;
      el.innerHTML = `${htmlMsg}<button onclick="document.getElementById('draft-sync-status').classList.add('hidden')" class="text-zinc-500 hover:text-zinc-200 ml-2 shrink-0">✕</button>`;
      if (HUD_STATE._toastTimer) clearTimeout(HUD_STATE._toastTimer);
      HUD_STATE._toastTimer = setTimeout(() => {
        el.classList.add('hidden');
      }, 4500);
    }

    async function syncDraftFromLocalClient(silent = false) {
      if (!silent) {
        setDraftSyncStatus('loading', '<span>Consultando LCU Champion Select e porta 2999...</span>');
      }

      try {
        const lcuOk = await syncFromLcuBridge(silent);
        if (lcuOk) return;
      } catch (_) {}

      try {
        let data = null;
        try {
          const bRes = await fetch(`${BRIDGE_BASE_URL}/api/liveclient`);
          if (bRes.ok) {
            const bJson = await bRes.json();
            if (bJson.active && bJson.data) data = bJson.data;
          }
        } catch (_) {}

        if (!data) {
          throw new Error('Partida ativa não encontrada (o bridge não alcançou a porta 2999)');
        }

        const activeName = data.activePlayer?.riotId || data.activePlayer?.summonerName;
        const allPlayers = data.allPlayers || [];

        const me = allPlayers.find(p => (p.riotId === activeName || p.summonerName === activeName));
        if (me) {
          const mySide = me.team === 'ORDER' ? 'blue' : 'red';
          const hasSmite = [me.summonerSpells?.summonerSpellOne?.rawDisplayName, me.summonerSpells?.summonerSpellTwo?.rawDisplayName].some(n => /Smite|Golpear/i.test(n || ''));
          const myRole = mapPositionLabel(me.position) || (hasSmite ? 'JNG' : 'MID');
          HUD_STATE.draft.lcuDetectedSide = mySide;
          HUD_STATE.draft.lcuDetectedRole = myRole;
          if (!HUD_STATE.draft.sideManualOverride) setUserSide(mySide, true, true);
          if (!HUD_STATE.draft.roleManualOverride) setUserRole(myRole, true, true);
        }

        const newBlue = [null, null, null, null, null];
        const newRed = [null, null, null, null, null];

        const noPos = { blue: [], red: [] };
        allPlayers.forEach(p => {
          const side = p.team === 'ORDER' ? 'blue' : 'red';
          const role = mapPositionLabel(p.position);
          const roleIdx = ROLES.indexOf(role);
          const rawName = (p.rawChampionName || '').replace('game_character_displayname_', '');
          const champObj = findChampByKey(rawName) || findChampByKey(p.championName);
          if (champObj) {
            const targetArr = side === 'blue' ? newBlue : newRed;
            if (roleIdx !== -1 && !targetArr[roleIdx]) targetArr[roleIdx] = champObj.id;
            else noPos[side].push({ id: champObj.id, spells: [p.summonerSpells?.summonerSpellOne?.rawDisplayName, p.summonerSpells?.summonerSpellTwo?.rawDisplayName].some(n => /Smite/i.test(n || '')) ? [11] : [] });
          }
        });
        ['blue', 'red'].forEach(side => {
          const arr = side === 'blue' ? newBlue : newRed;
          const free = arr.map((v, i) => v ? -1 : i).filter(i => i !== -1);
          const m = assignChampsToRoles(noPos[side], free);
          noPos[side].forEach((c, k) => { if (m[k] !== undefined) arr[m[k]] = c.id; });
        });

        HUD_STATE.draft.bluePicks = newBlue;
        HUD_STATE.draft.redPicks = newRed;

        renderDraftBoard();
        recalculateDraftOracle();
        await fetchLiveClientLocalData(true);
        if (!silent) {
          setDraftSyncStatus('success', '<span>Partida ativa sincronizada via porta 2999.</span>');
        }
      } catch (e) {
        if (!silent) {
          const msg = HUD_STATE.bridgeOnline
            ? `<span><strong>Bridge Ativo</strong> — aguardando Champion Select ou início de partida.</span>`
            : `<span>Bridge offline. Execute <code class="text-zinc-100">iniciar_oracle.bat</code>.</span>`;
          setDraftSyncStatus('warning', msg);
        }
      }
    }

    function previewChampInGamePlan(champKey) {
      if (!_planReady()) {
        oracleToast('Plano de Jogo bloqueado: defina primeiro o pick inimigo da sua rota (' + HUD_STATE.draft.userRole + ').');
        return;
      }
      HUD_STATE.previewGamePlanChampKey = champKey;
      if (HUD_STATE.activePhase !== 'draft') {
        switchAppPhase('draft', true);
      }
      recalculateDraftOracle();
      setAoVivoSubMode('plan', true);
    }
    function backToDraftFromPlan() {
      switchAppPhase('draft', true);
      setAoVivoSubMode('pick', true);
    }

