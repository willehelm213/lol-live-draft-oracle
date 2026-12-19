    /**
     * ============================================================================
     * MODAL DE SELEÇÃO DE CAMPEÃO (PICK, BAN OU EDIÇÃO DIRETA NO SANDBOX)
     * ============================================================================
     */
    function openDraftChampModal(type, team, index) {
      HUD_STATE.editingDraftTarget = { type, team, index };
      const label = type === 'ban'
        ? `Banir Campeão — Time ${team === 'blue' ? 'Azul' : 'Vermelho'} (Ban #${index + 1})`
        : type === 'sandbox'
          ? `Trocar Campeão no Sandbox — Time ${team === 'blue' ? 'Azul' : 'Vermelho'} (${ROLES[index]})`
          : `Escolher Campeão — Time ${team === 'blue' ? 'Azul' : 'Vermelho'} (${ROLES[index]})`;

      document.getElementById('draft-modal-title').textContent = type === 'analyze' ? `Analisar Campeão — ${HUD_STATE.draft.userRole}` : label;
      const clr = document.getElementById('draft-modal-clear-btn');
      if (clr) clr.textContent = type === 'analyze' ? 'Limpar Análise' : 'Limpar Slot';
      document.getElementById('draft-champ-search').value = '';
      renderDraftSuggestions();
      renderDraftChampGrid();
      document.getElementById('draft-champ-modal').classList.remove('hidden');
      document.getElementById('draft-champ-search').focus();
    }

    function renderDraftSuggestions() {
      const box = document.getElementById('draft-champ-suggest'); if (!box) return;
      const t = HUD_STATE.editingDraftTarget, d = HUD_STATE.draft;
      const isMine = t && t.type === 'pick' && t.team === d.userSide && t.index === ROLES.indexOf(d.userRole);
      const sc = HUD_STATE._lastScored;
      if (!(isMine || (t && t.type === 'analyze')) || !sc || !sc.length) { box.classList.add('hidden'); box.innerHTML = ''; return; }
      box.classList.remove('hidden');
      box.innerHTML = `<div class="text-[10px] font-mono font-bold uppercase tracking-wider text-zinc-400 mb-1.5">Top Sugestões Calculadas (${d.userRole})</div>
        <div class="flex flex-wrap gap-1.5">${sc.slice(0, 8).map((x, i) => `
          <button onclick="selectChampInDraftModal('${x.champ.id}')" class="flex items-center gap-1.5 bg-[#181b24] hover:bg-[#202430] border ${i === 0 ? 'border-sky-400/50' : 'border-white/[0.08]'} rounded-lg pl-1 pr-2 py-1 transition">
            <img src="${HUD_STATE.baseUrl}/img/champion/${x.champ.image.full}" class="w-6 h-6 rounded object-cover" alt="${x.champ.name}" />
            <span class="text-[11px] font-semibold text-zinc-100">${x.champ.name}</span>
            <span class="text-[10px] font-mono font-bold text-sky-400">${x.fitScore}%</span>
          </button>`).join('')}</div>`;
    }

    function closeDraftChampModal() {
      document.getElementById('draft-champ-modal').classList.add('hidden');
    }

    function renderDraftChampGrid() {
      const q = document.getElementById('draft-champ-search').value.toLowerCase().trim();
      const d = HUD_STATE.draft;
      const usedSet = new Set([
        ...d.blueBans.filter(Boolean),
        ...d.redBans.filter(Boolean),
        ...d.bluePicks.filter(Boolean),
        ...d.redPicks.filter(Boolean)
      ]);

      const champs = Object.values(HUD_STATE.championsByKey)
        .filter(c => c.name.toLowerCase().includes(q) || c.tags.some(t => t.toLowerCase().includes(q)))
        .sort((a, b) => a.name.localeCompare(b.name));

      const _t = HUD_STATE.editingDraftTarget;
      const _showFit = _t && (_t.type === 'analyze' || (_t.type === 'pick' && _t.team === d.userSide && _t.index === ROLES.indexOf(d.userRole)));
      const fitOf = {}; if (_showFit) (HUD_STATE._lastScored || []).forEach(x => { fitOf[x.champ.id] = x.fitScore; });
      document.getElementById('draft-champ-grid').innerHTML = champs.map(c => {
        const isUsed = usedSet.has(c.id) && _t?.type !== 'sandbox' && !(_t?.type === 'pick' && (_t.team === 'blue' ? d.bluePicks : d.redPicks)[_t.index] === c.id);
        const fit = fitOf[c.id];
        return `
          <button onclick="selectChampInDraftModal('${c.id}')" class="bg-[#15171e] hover:bg-[#1c1f29] border ${isUsed ? 'border-rose-900/40 opacity-45' : 'border-white/[0.06] hover:border-sky-400/50'} rounded-lg p-1.5 flex flex-col items-center text-center transition">
            <img src="${HUD_STATE.baseUrl}/img/champion/${c.image.full}" alt="${c.name}" loading="lazy" class="w-10 h-10 rounded-md object-cover mb-1" />
            <span class="text-[11px] font-medium text-zinc-100 truncate w-full">${c.name}</span>
            <span class="text-[9px] font-mono ${fit !== undefined && !isUsed ? 'text-sky-400 font-bold' : 'text-zinc-500'}">${isUsed ? 'Indisp.' : fit !== undefined ? fit + '%' : c.tags[0]}</span>
          </button>
        `;
      }).join('');
    }

    function selectChampInDraftModal(champKey) {
      const target = HUD_STATE.editingDraftTarget;
      closeDraftChampModal();
      if (!target) return;

      if (target.type === 'analyze') {
        if (!champKey) { setCustomPick(''); return; }
        const cObj = HUD_STATE.championsByKey[champKey];
        if (cObj) setCustomPick(cObj.id);
        return;
      }

      if (target.type === 'sandbox') {
        if (!champKey || !HUD_STATE.championsByKey[champKey]) return;
        const list = target.team === 'blue' ? HUD_STATE.currentMatch.blueTeam : HUD_STATE.currentMatch.redTeam;
        const p = list[target.index];
        if (p) {
          const cObj = HUD_STATE.championsByKey[champKey];
          const prof = getChampTacticalProfile(cObj);
          const rec = ARCHETYPE_RECOMMENDATIONS[prof.primaryTag] || ARCHETYPE_RECOMMENDATIONS.Fighter;
          p.champKey = cObj.id;
          p.champId = Number(cObj.key);
          p.customStacks = null;
          p.keystoneId = rec.keystoneId;
          recalculateLiveMatch();
        }
        return;
      }

      const d = HUD_STATE.draft;
      if (target.type === 'ban') {
        if (target.team === 'blue') d.blueBans[target.index] = champKey;
        else d.redBans[target.index] = champKey;
      } else {
        if (target.team === 'blue') {
          d.bluePicks[target.index] = champKey;
          d.blueHover[target.index] = false;
        } else {
          d.redPicks[target.index] = champKey;
          d.redHover[target.index] = false;
        }
        rememberManualPick(target.team, target.index, champKey);
        if (target.team === d.userSide && target.index === ROLES.indexOf(d.userRole)) {
          HUD_STATE.previewGamePlanChampKey = null; HUD_STATE.customPickKey = null; HUD_STATE.aoVivoManualOverride = false;
        }
      }

      renderDraftBoard();
      recalculateDraftOracle();
    }

    /**
     * ============================================================================
     * 5. ABA 2 — SANDBOX & SINCRONIZAÇÃO DIRETA COM O CLIENTE LOCAL (PORTA 2999 / DRAFT)
     * ============================================================================
     */
    function setConnectionStatus(type, message) {
      const box = document.getElementById('connection-status-text');
      const timeEl = document.getElementById('last-sync-time');
      if (!box) return;
      const dotColors = {
        loading: 'bg-amber-400 animate-ping',
        success: 'bg-emerald-400',
        error: 'bg-red-500',
        info: 'bg-hud-blue'
      };
      box.innerHTML = `
        <span class="w-2.5 h-2.5 rounded-full ${dotColors[type] || dotColors.info} shrink-0"></span>
        <span class="${type === 'error' ? 'text-rose-300' : 'text-zinc-200'}">${message}</span>
      `;
      if (timeEl) timeEl.textContent = `Atualizado às ${new Date().toLocaleTimeString('pt-BR')}`;
    }

    async function syncSandboxFromLiveClientOrDraft() {
      // Tenta primeiro puxar partida ativa (porta 2999 via lol_bridge.js), senão puxa os picks da Aba 1 (Draft)
      try {
        const bRes = await fetch(`${BRIDGE_BASE_URL}/api/liveclient`);
        if (bRes.ok) {
          const bJson = await bRes.json();
          if (bJson.active && bJson.data) {
            await fetchLiveClientLocalData();
            return;
          }
        }
      } catch (_) {}
      lockDraftAndGoLive();
    }


    async function fetchLiveClientLocalData(silent = false) {
      if (!silent) {
        setConnectionStatus('loading', 'Consultando Cliente Local do LoL (via Bridge / porta 2999)...');
      }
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
        const gameTimeRounded = Math.round(data.gameData?.gameTime || 0);

        // Evita re-renderizar tudo se níveis, itens, KDA e campeões não mudaram
        const liveSig = JSON.stringify({
          t: Math.floor(gameTimeRounded / 5),
          p: allPlayers.map(p => [
            p.rawChampionName,
            p.level,
            p.scores?.kills,
            p.scores?.deaths,
            p.scores?.assists,
            (p.items || []).map(i => i.itemID)
          ])
        });
        if (silent && liveSig === HUD_STATE.lastLive2999Snapshot) {
          HUD_STATE.currentMatch.gameLengthSec = gameTimeRounded;
          updateTopHudMeta();
          return;
        }
        HUD_STATE.lastLive2999Snapshot = liveSig;

        const rawBlue = allPlayers.filter(p => p.team === 'ORDER');
        const rawRed = allPlayers.filter(p => p.team === 'CHAOS');

        const mapLocalPlayer = (p, idx) => {
          const rawName = (p.rawChampionName || '').replace('game_character_displayname_', '');
          const champObj = findChampByKey(rawName) || findChampByKey(p.championName) || Object.values(HUD_STATE.championsByKey)[0];
          const explicitRole = mapPositionLabel(p.position);
          const isAdc = explicitRole === 'ADC';
          const items = isAdc ? [null, null, null, null, null, null, null] : [null, null, null, null, null, null];

          (p.items || []).forEach(it => {
            const idStr = String(it.itemID);
            if (TRINKET_IDS.has(idStr) || !HUD_STATE.itemsById[idStr]) return;
            if (it.slot >= 0 && it.slot <= 5) {
              items[it.slot] = idStr;
            } else if (isAdc && it.slot >= 6) {
              const isBoot = (HUD_STATE.itemsById[idStr].tags || []).includes('Boots');
              if (isBoot || !items[6]) items[6] = idStr;
            }
          });

          const isMe = activeName && (p.riotId === activeName || p.summonerName === activeName);
          return {
            summonerName: p.riotId || p.summonerName || `Player ${idx + 1}`,
            isMe,
            champKey: champObj ? champObj.id : neutralReferenceChamp('TOP'),
            champId: champObj ? Number(champObj.key) : 122,
            level: p.level || 1,
            spell1Id: matchSpellNameToId(p.summonerSpells?.summonerSpellOne?.rawDisplayName),
            spell2Id: matchSpellNameToId(p.summonerSpells?.summonerSpellTwo?.rawDisplayName),
            keystoneId: p.runes?.keystone?.id || 8010,
            items,
            kills: p.scores?.kills || 0,
            deaths: p.scores?.deaths || 0,
            assists: p.scores?.assists || 0,
            explicitRole,
            assignedRole: explicitRole || ROLES[idx]
          };
        };

        const blueTeam = assignRolesAutomatically(rawBlue.map(mapLocalPlayer));
        const redTeam = assignRolesAutomatically(rawRed.map(mapLocalPlayer));

        const meBlue = blueTeam.find(p => p.isMe);
        const meRed = redTeam.find(p => p.isMe);
        if (meBlue) {
          HUD_STATE.draft.lcuDetectedSide = 'blue';
          HUD_STATE.draft.lcuDetectedRole = meBlue.assignedRole;
          if (!HUD_STATE.draft.sideManualOverride) setUserSide('blue', true, true);
          if (!HUD_STATE.draft.roleManualOverride) setUserRole(meBlue.assignedRole, true, true);
        }
        if (meRed) {
          HUD_STATE.draft.lcuDetectedSide = 'red';
          HUD_STATE.draft.lcuDetectedRole = meRed.assignedRole;
          if (!HUD_STATE.draft.sideManualOverride) setUserSide('red', true, true);
          if (!HUD_STATE.draft.roleManualOverride) setUserRole(meRed.assignedRole, true, true);
        }

        // Sincroniza também os picks da Aba 1 caso o jogo já esteja rolando
        const nextBluePicks = ROLES.map((_, i) => blueTeam[i]?.champKey || null);
        const nextRedPicks = ROLES.map((_, i) => redTeam[i]?.champKey || null);
        const draftChanged =
          JSON.stringify(nextBluePicks) !== JSON.stringify(HUD_STATE.draft.bluePicks) ||
          JSON.stringify(nextRedPicks) !== JSON.stringify(HUD_STATE.draft.redPicks);

        if (draftChanged) {
          HUD_STATE.draft.bluePicks = nextBluePicks;
          HUD_STATE.draft.redPicks = nextRedPicks;
          HUD_STATE.draft.blueHover = [false, false, false, false, false];
          HUD_STATE.draft.redHover = [false, false, false, false, false];
        }

        const _wasLive = HUD_STATE.currentMatch.source === 'LIVE CLIENT 2999';
        const _prevMeLvl = (HUD_STATE.currentMatch?.blueTeam || []).concat(HUD_STATE.currentMatch?.redTeam || []).find(p => p?.isMe)?.level || 0;
        const _nextMeLvl = (meBlue || meRed)?.level || 0;
        HUD_STATE.currentMatch = {
          source: 'LIVE CLIENT 2999',
          gameMode: 'Partida Local Ao Vivo',
          gameLengthSec: gameTimeRounded,
          blueTeam,
          redTeam
        };

        updateTopHudMeta();
        if (HUD_STATE.activePhase === 'live') {
          recalculateLiveMatch();
        } else if (draftChanged || !_wasLive || _prevMeLvl !== _nextMeLvl) {
          renderDraftBoard();
          recalculateDraftOracle();
        } else {
          renderDraftBoard();
        }
        try { renderLiveHome(); } catch (e) { console.warn('Live home:', e); }
        syncChameleonMode();
        setConnectionStatus('success', 'Porta 2999 sincronizada ao vivo');
      } catch (err) {
        if (!silent) {
          setConnectionStatus('error', 'Porta 2999 indisponível (sem partida em andamento)');
        }
      }
    }

    function matchSpellNameToId(rawName = '') {
      const lower = rawName.toLowerCase();
      if (lower.includes('boost') || lower.includes('cleanse') || lower.includes('purificar')) return 1;
      if (lower.includes('flash')) return 4;
      if (lower.includes('dot') || lower.includes('ignite')) return 14;
      if (lower.includes('exhaust')) return 3;
      if (lower.includes('barrier')) return 21;
      if (lower.includes('heal')) return 7;
      if (lower.includes('teleport')) return 12;
      if (lower.includes('smite')) return 11;
      if (lower.includes('haste') || lower.includes('ghost')) return 6;
      return 4;
    }

    // ===== BANS PRIORITÁRIOS CALCULADOS (VISUAL-FIRST + TOOLTIP MATEMÁTICO) =====
    const _banCache = {};
    function _mkSim(champKey, role, lvl) {
      const c = HUD_STATE.championsByKey[champKey];
      const pr = getChampTacticalProfile(c);
      const rec = ARCHETYPE_RECOMMENDATIONS[pr.primaryTag] || ARCHETYPE_RECOMMENDATIONS.Fighter;
      return { champKey, level: lvl, spell1Id: 4, spell2Id: role === 'JNG' ? 11 : rec.spell2, keystoneId: rec.keystoneId, items: [], kills: 0, deaths: 0, assists: 0, assignedRole: role };
    }
    function _banThreat(champKey, role) {
      const hasOff = typeof Precalc !== 'undefined' && Precalc.hasOffline();
      const k = champKey + '|' + role + (hasOff ? '|off' : '');
      if (!_banCache[k]) {
        const offB = hasOff ? Precalc.getBuild(champKey) : null;
        if (offB && offB.trueBanScore != null) {
          _banCache[k] = {
            ev: null,
            isTrue: true,
            threat: offB.trueBanScore,
            lv6: offB.globalAvg1v1?.lv6 ?? 50,
            lv16: offB.globalAvg1v1?.lv16 ?? 50,
            tf: offB.tfImpact?.score ?? 50
          };
        } else {
          const ev = evaluatePlayerPower(_mkSim(champKey, role, 11), 11);
          _banCache[k] = { ev, isTrue: false, threat: ev.dps * 2.2 + ev.burst * 0.7 + ev.ehp * 0.22 + (ev.kitCcSec || 0) * 85 };
        }
      }
      return _banCache[k];
    }
    function quickAddMyBan(champKey) {
      const d = HUD_STATE.draft;
      const arr = d.userSide === 'blue' ? d.blueBans : d.redBans;
      const emptyIdx = arr.findIndex(x => !x);
      if (emptyIdx !== -1) {
        arr[emptyIdx] = champKey;
        renderDraftBoard();
        recalculateDraftOracle();
      }
    }
    function renderBanRecommendations() {
      const el = document.getElementById('ban-reco-section');
      if (!el || !HUD_STATE.championsByKey) return;
      const d = HUD_STATE.draft, myRole = d.userRole, myIdx = ROLES.indexOf(myRole);
      const myPicks = d.userSide === 'blue' ? d.bluePicks : d.redPicks;
      const taken = new Set([...d.blueBans, ...d.redBans, ...d.bluePicks, ...d.redPicks].filter(Boolean));

      // Qual campeão serve de referência para "quem counteia o meu pick"
      let refKey = null, refSrc = '';
      if (HUD_STATE.customPickKey) { refKey = HUD_STATE.customPickKey; refSrc = 'o campeão que você está analisando'; }
      else if (myPicks[myIdx]) { refKey = myPicks[myIdx]; refSrc = 'o seu pick no slot'; }
      else if (HUD_STATE.previewGamePlanChampKey) { refKey = HUD_STATE.previewGamePlanChampKey; refSrc = 'o campeão em prévia no plano'; }
      else if (HUD_STATE.lastBestPickKey) { refKey = HUD_STATE.lastBestPickKey; refSrc = 'a sugestão #1 do Oracle (assumida: você ainda não escolheu)'; }
      const lockedMine = refKey && HUD_STATE.championsByKey[refKey] ? refKey : null;
      const myChamp = lockedMine ? HUD_STATE.championsByKey[lockedMine] : null;

      // NUNCA sugerir banir o que o próprio Oracle está recomendando para você (pick de referência, #1, alternativas e picks por fase)
      const protectedKeys = new Set([lockedMine, HUD_STATE.customPickKey, myPicks[myIdx], HUD_STATE.previewGamePlanChampKey, HUD_STATE.lastBestPickKey, ...(HUD_STATE._shownKeys || [])].filter(Boolean));
      const canBan = k => HUD_STATE.championsByKey[k] && !taken.has(k) && !protectedKeys.has(k);

      const pickCtx = resolveDraftPickOrderContext();
      const isLastPick = pickCtx.enemiesAfterTurn === 0 || pickCtx.posture === 'LAST_COUNTER';
      const laneQuota = isLastPick ? 2 : 3;
      const globQuota = isLastPick ? 2 : 1;

      const lane = [];
      (ROLE_POOLS[myRole] || []).filter(canBan).forEach(k => {
        const info = _banThreat(k, myRole);
        let enemyWin = null;
        if (myChamp) enemyWin = 100 - _getCachedRole1v1Win(lockedMine, k, myRole);
        const tieBreak = info.isTrue ? (info.threat * 0.001) : (info.threat / 4000);
        lane.push({ k, role: myRole, info, enemyWin, isLane: true, score: enemyWin !== null ? (enemyWin + tieBreak) : info.threat });
      });
      lane.sort((a, b) => b.score - a.score);
      const laneTop = lane.slice(0, laneQuota);

      const seen = new Set(laneTop.map(x => x.k));
      const glob = [];
      ROLES.forEach(r => (ROLE_POOLS[r] || []).forEach(k => {
        if (!canBan(k) || seen.has(k) || r === myRole) return;
        glob.push({ k, role: r, info: _banThreat(k, r), enemyWin: null, isLane: false });
      }));
      const best = {};
      glob.forEach(g => { if (!best[g.k] || g.info.threat > best[g.k].info.threat) best[g.k] = g; });
      const globSorted = Object.values(best).sort((a, b) => b.info.threat - a.info.threat);
      const globTop = globSorted.slice(0, globQuota);

      const allBans = [...laneTop, ...globTop];
      const f = n => Math.round(n);
      const usingTrue = allBans.some(x => x.info.isTrue);
      const isSandbox = HUD_STATE.appMode === 'sandbox';

      const cardsHtml = allBans.map((x, idx) => {
        const c = HUD_STATE.championsByKey[x.k];
        let contaLabel = '';
        if (x.info.isTrue) {
          contaLabel = `1v1 Nv.6: ${x.info.lv6}% · Nv.16: ${x.info.lv16}% · TF 5v5: ${x.info.tf}% → Ameaça ${x.info.threat}%`;
        } else {
          contaLabel = `Score de ameaça combinada Nv.11: ${f(x.info.threat)}`;
        }

        let headlineMetric = '';
        let conciseWhy = '';
        let detailWhy = '';

        if (x.isLane && x.enemyWin !== null) {
          const offM = (typeof Precalc !== 'undefined' && Precalc.hasOffline()) ? Precalc.getOffline1v1(lockedMine, x.k, 'lv6') : null;
          const duelShort = offM ? (100 - offM.short) : null;
          const duelLong = offM ? (100 - offM.long) : null;
          headlineMetric = `${x.enemyWin}% vs ${myChamp.name}`;
          conciseWhy = `${idx + 1}º maior counter direto na rota ${myRole}${duelShort != null ? ` (3s ${duelShort}% · 8s ${duelLong}%)` : ''}.`;
          detailWhy = `${isLastPick ? 'Mesmo no last pick, é o confronto mais punitivo da pool.' : 'Como você pica antes, o inimigo pode responder com ele.'} ${contaLabel}`;
        } else if (x.isLane) {
          headlineMetric = x.info.isTrue ? `Ameaça ${x.info.threat}%` : `Score ${f(x.info.threat)}`;
          conciseWhy = `Dominante na rota ${myRole} (1v1 + TF 5v5).`;
          detailWhy = contaLabel;
        } else {
          headlineMetric = x.info.isTrue ? `Global ${x.info.threat}%` : `Global ${f(x.info.threat)}`;
          conciseWhy = `Maior impacto fora da sua rota (${x.role}) em 1v1 e Team Fight.`;
          detailWhy = contaLabel;
        }

        return `
          <div title="${escAttr(detailWhy)}" class="oracle-subcard hover:border-rose-400/35 rounded-xl p-2.5 flex flex-col justify-between gap-2 transition">
            <div class="flex items-start justify-between gap-2">
              <div class="flex items-center gap-2 min-w-0">
                <img src="${HUD_STATE.baseUrl}/img/champion/${c.image.full}" class="w-9 h-9 rounded-lg border border-rose-500/45 object-cover shrink-0" alt="${c.name}">
                <div class="min-w-0">
                  <div class="flex items-center gap-1.5">
                    <span class="text-xs font-bold text-zinc-100 truncate">${c.name}</span>
                  </div>
                  <div class="flex items-center gap-1 mt-0.5">
                    <span class="text-[9px] font-mono font-bold px-1.5 py-0.5 rounded ${x.isLane ? 'bg-rose-500/15 text-rose-300' : 'bg-amber-500/15 text-amber-300'}">${x.isLane ? myRole : x.role}</span>
                    <span class="text-[10px] font-mono font-semibold text-rose-300 truncate">${headlineMetric}</span>
                  </div>
                </div>
              </div>
              ${isSandbox ? `
                <button type="button" onclick="quickAddMyBan('${c.id}')" class="shrink-0 px-2 py-1 rounded-md bg-rose-500/15 hover:bg-rose-500/30 border border-rose-500/40 text-[10px] font-semibold text-rose-200 transition">Banir</button>
              ` : ''}
            </div>
            <div class="text-[10px] text-zinc-400 leading-snug line-clamp-2">${conciseWhy}</div>
          </div>`;
      }).join('');

      const excl = [...protectedKeys].filter(k => HUD_STATE.championsByKey[k]).map(k => _nm2(k));

      el.innerHTML = `
        <div class="oracle-card rounded-xl p-3.5 space-y-2.5">
          <div class="flex items-center justify-between gap-2">
            <div class="flex items-center gap-2">
              <span class="text-[11px] font-mono font-bold uppercase tracking-wider text-rose-300">Bans Prioritários (${pickCtx.slotCode})</span>
            </div>
            <span class="text-[10px] font-mono text-zinc-500">${laneTop.length} rota + ${globTop.length} global</span>
          </div>
          ${myChamp ? `<div class="text-[11px] text-zinc-400">Protegendo <strong class="text-zinc-200">${myChamp.name}</strong> (${isLastPick ? 'postura Last Pick' : 'postura Blind Pick'}).</div>` : ''}
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
            ${cardsHtml || '<div class="text-xs text-zinc-500 col-span-full">Sem candidatos disponíveis.</div>'}
          </div>
          <details class="text-[10px] text-zinc-400 bg-black/25 border border-white/[0.05] rounded-lg px-2.5 py-1.5">
            <summary class="cursor-pointer select-none text-zinc-400 hover:text-zinc-200 flex items-center justify-between">
              <span>Critério matemático dos bans</span>
              <span class="font-mono text-zinc-500">▾</span>
            </summary>
            <ul class="mt-1.5 space-y-1 leading-snug list-disc pl-4 text-zinc-400">
              <li><strong>Rota:</strong> maior winrate 1v1 Nv.6 contra ${myChamp ? myChamp.name : 'a rota'} na matriz simulada.</li>
              <li><strong>Global:</strong> ${usingTrue ? 'média real entre 1v1 (Nv.6/16) vs 172 rivais e impacto em Team Fight 5v5.' : 'score combinado de DPS, Burst, EHP e CC.'}</li>
              <li><strong>Protegidos (nunca banidos):</strong> ${excl.length ? excl.slice(0, 6).join(', ') : 'nenhum'}.</li>
            </ul>
          </details>
        </div>
      `;
    }

    registerOracleHook('recalculateDraftOracle', 'after', function () {
      try { renderBanRecommendations(); } catch (e) { console.warn('Ban reco:', e); }
      const dd = HUD_STATE.draft;
      const full = dd.bluePicks.every(Boolean) && dd.redPicks.every(Boolean) && !(dd.blueHover || []).some(Boolean) && !(dd.redHover || []).some(Boolean);
      const was = HUD_STATE._draftWasFull;
      HUD_STATE._draftWasFull = full;
      if (full && !was) {
        if (HUD_STATE.currentMatch.source !== 'LIVE CLIENT 2999' && !HUD_STATE.currentMatch.blueTeam?.length) {
          try { lockDraftAndGoLive(false); } catch (_) {}
        }
        HUD_STATE.aoVivoManualOverride = false;
        syncChameleonMode();
      }
    });

    // ===== TELEMETRIA COMPACTA DA PARTIDA 2999 NA COLUNA ESQUERDA =====
    function renderLiveHome() {
      const el = document.getElementById('live-home-section');
      if (!el) return;
      const m = HUD_STATE.currentMatch;
      const live = m && m.source === 'LIVE CLIENT 2999' && m.blueTeam.length && m.redTeam.length;
      el.classList.toggle('hidden', !live);
      if (!live) return;

      if (typeof applyTrackedStacks === 'function') {
        try { applyTrackedStacks(); } catch (_) {}
      }

      const evs = t => t.map(p => p ? evaluatePlayerPower(p, p.level || 1) : null);
      const bE = evs(m.blueTeam), rE = evs(m.redTeam);
      const mySide = HUD_STATE.draft.userSide || 'blue';
      const pw = ev => ev ? ev.dps * 0.6 + ev.ehp * 0.04 : 0;
      const side = (t, e) => ({
        kills: t.reduce((a, p) => a + (p?.kills || 0), 0),
        power: e.reduce((a, x) => a + pw(x), 0),
        top: [...t.keys()].filter(i => t[i]).sort((a, b) => pw(e[b]) - pw(e[a])).slice(0, 1).map(i => t[i].champKey)
      });
      const B = side(m.blueTeam, bE), R = side(m.redTeam, rE);
      const mine = mySide === 'blue' ? B : R, enemy = mySide === 'blue' ? R : B;
      const lead = mine.power / Math.max(1, mine.power + enemy.power) * 100;
      const secs = Math.round(m.gameLengthSec || 0);
      const clock = `${String(Math.floor(secs / 60)).padStart(2, '0')}:${String(secs % 60).padStart(2, '0')}`;
      const nm = k => HUD_STATE.championsByKey[k]?.name || k;

      const stackRows = typeof buildLiveStackRowsHtml === 'function' ? buildLiveStackRowsHtml() : [];

      el.innerHTML = `
        <div class="bg-[#13151c] border border-emerald-500/25 rounded-lg p-2.5 space-y-1.5 text-[11px]">
          <div class="flex items-center justify-between font-mono">
            <span class="text-emerald-400 font-bold uppercase text-[10px]">Telemetria Ao Vivo • ${clock}</span>
            <span><strong class="text-sky-400">${B.kills}</strong> <span class="text-zinc-600">x</span> <strong class="text-rose-400">${R.kills}</strong></span>
          </div>
          <div class="flex items-center justify-between text-[10px] font-mono text-zinc-400">
            <span>Força Atual: <strong class="${lead >= 52 ? 'text-emerald-400' : lead <= 48 ? 'text-rose-400' : 'text-zinc-200'}">${lead.toFixed(0)}%</strong></span>
            <span class="truncate">Carry: <strong class="text-zinc-200">${mine.top.map(nm).join('') || '—'}</strong></span>
          </div>
          ${stackRows.length ? `<div class="pt-1.5 border-t border-white/[0.06] space-y-1">${stackRows.join('')}</div>` : ''}
        </div>
      `;
    }

    // ===== Inferência de roles: usada quando a posição do jogador NÃO é conhecida (ex: picks inimigos no Champion Select) =====
    function roleFitScore(champId, roleName, spells) {
      const c = HUD_STATE.championsByKey[champId];
      const tags = (c && c.tags) || [];
      const pools = ROLES.filter(r => (ROLE_POOLS[r] || []).includes(champId));
      const inPool = pools.includes(roleName);
      let sc = inPool ? 10 / pools.length : 0;           // quanto mais exclusivo da rota, mais peso
      if (inPool && pools.length === 1) sc += 4;          // ex: Caitlyn só existe em ADC -> prioridade absoluta
      if (!pools.length) {                                // campeão fora do pool: usa as tags
        if (roleName === 'ADC' && tags.includes('Marksman')) sc += 6;
        if (roleName === 'SUP' && tags.includes('Support')) sc += 6;
        if (roleName === 'MID' && (tags.includes('Mage') || tags.includes('Assassin'))) sc += 4;
        if (roleName === 'TOP' && (tags.includes('Fighter') || tags.includes('Tank'))) sc += 4;
        if (roleName === 'JNG' && (tags.includes('Fighter') || tags.includes('Assassin') || tags.includes('Tank'))) sc += 3;
      }
      const hasSmite = Array.isArray(spells) && spells.includes(11);
      if (hasSmite) sc += (roleName === 'JNG') ? 14 : -8;  // Golpear => jungle
      else if (roleName === 'JNG') sc -= 2;
      return sc;
    }

    // Distribui campeões sem posição conhecida nas posições livres maximizando o encaixe total (testa todas as combinações)
    function assignChampsToRoles(champs, freeRoleIdxs) {
      let best = { score: -Infinity, map: [] };
      const used = new Set();
      const cur = [];
      (function dfs(i, score) {
        if (i === champs.length) { if (score > best.score) best = { score, map: [...cur] }; return; }
        for (const r of freeRoleIdxs) {
          if (used.has(r)) continue;
          used.add(r); cur[i] = r;
          dfs(i + 1, score + roleFitScore(champs[i].id, ROLES[r], champs[i].spells));
          used.delete(r);
        }
      })(0, 0);
      return best.map;
    }

    function mapPositionLabel(pos) {
      const map = { TOP: 'TOP', JUNGLE: 'JNG', MIDDLE: 'MID', BOTTOM: 'ADC', UTILITY: 'SUP' };
      return map[pos] || null;
    }

    function ensureRoleItemSlots(player, role) {
      const targetLen = role === 'ADC' ? 7 : 6;
      const items = Array.isArray(player.items) ? [...player.items] : [];
      while (items.length < targetLen) items.push(null);
      return items.slice(0, targetLen);
    }

    function assignRolesAutomatically(players) {
      if (!players || players.length === 0) return [];
      const assigned = new Array(5).fill(null);
      const remaining = [];

      // 1) Preserva posições reais vindas da Live Client Data API antes de qualquer heurística
      players.forEach(p => {
        const expIdx = p.explicitRole ? ROLES.indexOf(p.explicitRole) : -1;
        if (expIdx !== -1 && !assigned[expIdx]) {
          assigned[expIdx] = { ...p, assignedRole: ROLES[expIdx], items: ensureRoleItemSlots(p, ROLES[expIdx]) };
        } else {
          remaining.push(p);
        }
      });

      // 2) Heurística apenas para slots ainda sem posição explícita (ex: dados sem posição atribuída)
      if (!assigned[1]) {
        const jngIdx = remaining.findIndex(p => p.spell1Id === 11 || p.spell2Id === 11);
        if (jngIdx !== -1) {
          assigned[1] = { ...remaining[jngIdx], assignedRole: 'JNG', items: ensureRoleItemSlots(remaining[jngIdx], 'JNG') };
          remaining.splice(jngIdx, 1);
        }
      }

      if (!assigned[3]) {
        const adcIdx = remaining.findIndex(p => HUD_STATE.championsByKey[p.champKey]?.tags?.includes('Marksman'));
        if (adcIdx !== -1) {
          assigned[3] = { ...remaining[adcIdx], assignedRole: 'ADC', items: ensureRoleItemSlots(remaining[adcIdx], 'ADC') };
          remaining.splice(adcIdx, 1);
        }
      }

      if (!assigned[4]) {
        const supIdx = remaining.findIndex(p => HUD_STATE.championsByKey[p.champKey]?.tags?.includes('Support'));
        if (supIdx !== -1) {
          assigned[4] = { ...remaining[supIdx], assignedRole: 'SUP', items: ensureRoleItemSlots(remaining[supIdx], 'SUP') };
          remaining.splice(supIdx, 1);
        }
      }

      for (let i = 0; i < 5; i++) {
        if (!assigned[i] && remaining.length > 0) {
          const nextP = remaining.shift();
          assigned[i] = { ...nextP, assignedRole: ROLES[i], items: ensureRoleItemSlots(nextP, ROLES[i]) };
        }
      }
      return assigned.filter(Boolean);
    }

    function loadSimulatedMatch(presetType, shouldRender = true) {
      if (presetType === 'loading_ranked') {
        HUD_STATE.currentMatch = {
          source: 'SIMULATED LOADING',
          gameMode: 'Ranked Solo/Duo (5v5)',
          gameLengthSec: 0,
          blueTeam: [
            { summonerName: 'VOCÊ (Top)', isMe: true, champKey: 'Camille', level: 1, spell1Id: 4, spell2Id: 12, keystoneId: 8010, items: [null,null,null,null,null,null], kills: 0, deaths: 0, assists: 0, assignedRole: 'TOP' },
            { summonerName: 'CacadorBR#BR1', champKey: 'LeeSin', level: 1, spell1Id: 4, spell2Id: 11, keystoneId: 8010, items: [null,null,null,null,null,null], kills: 0, deaths: 0, assists: 0, assignedRole: 'JNG' },
            { summonerName: 'MagoArcano#BR1', champKey: 'Ahri', level: 1, spell1Id: 4, spell2Id: 14, keystoneId: 8112, items: [null,null,null,null,null,null], kills: 0, deaths: 0, assists: 0, assignedRole: 'MID' },
            { summonerName: 'AtiradorFrio#BR1', champKey: 'Jinx', level: 1, spell1Id: 4, spell2Id: 21, keystoneId: 8008, items: [null,null,null,null,null,null,null], kills: 0, deaths: 0, assists: 0, assignedRole: 'ADC' },
            { summonerName: 'EscudoSolar#BR1', champKey: 'Leona', level: 1, spell1Id: 4, spell2Id: 14, keystoneId: 8439, items: [null,null,null,null,null,null], kills: 0, deaths: 0, assists: 0, assignedRole: 'SUP' }
          ],
          redTeam: [
            { summonerName: 'DemaciaPrime#BR1', champKey: 'Darius', level: 1, spell1Id: 4, spell2Id: 6, keystoneId: 8010, items: [null,null,null,null,null,null], kills: 0, deaths: 0, assists: 0, assignedRole: 'TOP' },
            { summonerName: 'SombraViego#BR1', champKey: 'Viego', level: 1, spell1Id: 4, spell2Id: 11, keystoneId: 8010, items: [null,null,null,null,null,null], kills: 0, deaths: 0, assists: 0, assignedRole: 'JNG' },
            { summonerName: 'LaminaOculta#BR1', champKey: 'Zed', level: 1, spell1Id: 4, spell2Id: 14, keystoneId: 8112, items: [null,null,null,null,null,null], kills: 0, deaths: 0, assists: 0, assignedRole: 'MID' },
            { summonerName: 'VazioKaisa#BR1', champKey: 'Kaisa', level: 1, spell1Id: 4, spell2Id: 7, keystoneId: 9923, items: [null,null,null,null,null,null,null], kills: 0, deaths: 0, assists: 0, assignedRole: 'ADC' },
            { summonerName: 'AncoraAbissal#BR1', champKey: 'Nautilus', level: 1, spell1Id: 4, spell2Id: 3, keystoneId: 8439, items: [null,null,null,null,null,null], kills: 0, deaths: 0, assists: 0, assignedRole: 'SUP' }
          ]
        };
      } else if (presetType === 'midgame_items') {
        HUD_STATE.currentMatch = {
          source: 'SIMULATED MID-GAME',
          gameMode: 'Ranked Solo/Duo (22:15)',
          gameLengthSec: 1335,
          blueTeam: [
            { summonerName: 'VOCÊ (Top)', isMe: true, champKey: 'Camille', level: 13, spell1Id: 4, spell2Id: 12, keystoneId: 8010, items: ['3078', '3074', '3047', null, null, null], kills: 4, deaths: 2, assists: 3, assignedRole: 'TOP' },
            { summonerName: 'CacadorBR#BR1', champKey: 'LeeSin', level: 12, spell1Id: 4, spell2Id: 11, keystoneId: 8010, items: ['6692', '3071', '3047', null, null, null], kills: 5, deaths: 3, assists: 7, assignedRole: 'JNG' },
            { summonerName: 'MagoArcano#BR1', champKey: 'Ahri', level: 13, spell1Id: 4, spell2Id: 14, keystoneId: 8112, items: ['6655', '4645', '3020', null, null, null], kills: 6, deaths: 2, assists: 5, assignedRole: 'MID' },
            { summonerName: 'AtiradorFrio#BR1', champKey: 'Jinx', level: 11, spell1Id: 4, spell2Id: 21, keystoneId: 8008, items: ['3031', '3046', null, null, null, null, '3006'], kills: 3, deaths: 3, assists: 6, assignedRole: 'ADC' },
            { summonerName: 'EscudoSolar#BR1', champKey: 'Leona', level: 10, spell1Id: 4, spell2Id: 14, keystoneId: 8439, items: ['3190', '3047', null, null, null, null], kills: 1, deaths: 4, assists: 11, assignedRole: 'SUP' }
          ],
          redTeam: [
            { summonerName: 'DemaciaPrime#BR1', champKey: 'Darius', level: 13, spell1Id: 4, spell2Id: 6, keystoneId: 8010, items: ['3078', '3742', '3047', null, null, null], kills: 2, deaths: 4, assists: 2, assignedRole: 'TOP' },
            { summonerName: 'SombraViego#BR1', champKey: 'Viego', level: 12, spell1Id: 4, spell2Id: 11, keystoneId: 8010, items: ['3153', '3078', '3047', null, null, null], kills: 4, deaths: 4, assists: 4, assignedRole: 'JNG' },
            { summonerName: 'LaminaOculta#BR1', champKey: 'Zed', level: 14, spell1Id: 4, spell2Id: 14, keystoneId: 8112, items: ['6692', '3142', '3158', '3134', null, null], kills: 7, deaths: 3, assists: 3, assignedRole: 'MID' },
            { summonerName: 'VazioKaisa#BR1', champKey: 'Kaisa', level: 12, spell1Id: 4, spell2Id: 7, keystoneId: 9923, items: ['3124', '1043', null, null, null, null, '3006'], kills: 3, deaths: 4, assists: 4, assignedRole: 'ADC' },
            { summonerName: 'AncoraAbissal#BR1', champKey: 'Nautilus', level: 10, spell1Id: 4, spell2Id: 3, keystoneId: 8439, items: ['3190', '3111', null, null, null, null], kills: 0, deaths: 4, assists: 9, assignedRole: 'SUP' }
          ]
        };
      } else if (presetType === 'lategame_baron') {
        HUD_STATE.currentMatch = {
          source: 'SIMULATED LATE-GAME',
          gameMode: 'Ranked Solo/Duo (34:40 • Quests)',
          gameLengthSec: 2080,
          blueTeam: [
            { summonerName: 'VOCÊ (Ornn)', isMe: true, champKey: 'Ornn', level: 20, spell1Id: 4, spell2Id: 12, keystoneId: 8437, items: ['3068', '3075', '3065', '3143', '3047', '3083'], kills: 3, deaths: 3, assists: 16, assignedRole: 'TOP' },
            { summonerName: 'SejuaniIce#BR1', champKey: 'Sejuani', level: 17, spell1Id: 4, spell2Id: 11, keystoneId: 8439, items: ['3068', '3083', '3075', '3111', '3109', null], kills: 4, deaths: 4, assists: 18, assignedRole: 'JNG' },
            { summonerName: 'OriannaBall#BR1', champKey: 'Orianna', level: 18, spell1Id: 4, spell2Id: 12, keystoneId: 8214, items: ['6655', '3089', '3135', '3157', '3020', '4645'], kills: 8, deaths: 3, assists: 12, assignedRole: 'MID' },
            { summonerName: 'JinxHyper#BR1', champKey: 'Jinx', level: 18, spell1Id: 4, spell2Id: 21, keystoneId: 8008, items: ['3031', '3046', '3036', '3072', '3026', '6676', '3006'], kills: 11, deaths: 4, assists: 9, assignedRole: 'ADC' },
            { summonerName: 'LuluPix#BR1', champKey: 'Lulu', level: 16, spell1Id: 4, spell2Id: 3, keystoneId: 8214, items: ['3504', '3107', '3190', '3158', null, null], kills: 1, deaths: 4, assists: 22, assignedRole: 'SUP' }
          ],
          redTeam: [
            { summonerName: 'RenektonCroc#BR1', champKey: 'Renekton', level: 20, spell1Id: 4, spell2Id: 14, keystoneId: 8010, items: ['6692', '3071', '3053', '6333', '3047', '3026'], kills: 7, deaths: 6, assists: 5, assignedRole: 'TOP' },
            { summonerName: 'EliseSpider#BR1', champKey: 'Elise', level: 16, spell1Id: 4, spell2Id: 11, keystoneId: 8112, items: ['4645', '3157', '3089', '3135', '3020', null], kills: 6, deaths: 6, assists: 7, assignedRole: 'JNG' },
            { summonerName: 'TalonBlade#BR1', champKey: 'Talon', level: 18, spell1Id: 4, spell2Id: 14, keystoneId: 8112, items: ['6692', '3142', '6694', '3814', '6676', '3158'], kills: 9, deaths: 6, assists: 4, assignedRole: 'MID' },
            { summonerName: 'DravenAxe#BR1', champKey: 'Draven', level: 17, spell1Id: 4, spell2Id: 7, keystoneId: 9923, items: ['3031', '3072', '3036', '6676', '3026', null, '3006'], kills: 6, deaths: 6, assists: 5, assignedRole: 'ADC' },
            { summonerName: 'PykeHook#BR1', champKey: 'Pyke', level: 15, spell1Id: 4, spell2Id: 14, keystoneId: 9923, items: ['3142', '3814', '3158', '3026', null, null], kills: 4, deaths: 7, assists: 8, assignedRole: 'SUP' }
          ]
        };
      }

      if (shouldRender) {
        updateTopHudMeta();
        setConnectionStatus('info', `Cenário "${HUD_STATE.currentMatch.gameMode}" carregado.`);
        recalculateLiveMatch();
      }
    }

    function updateTopHudMeta() {
      const m = HUD_STATE.currentMatch;
      const badge = document.getElementById('live-mode-badge');
      if (badge && HUD_STATE.activePhase === 'live') {
        badge.textContent = `SANDBOX (${m.source})`;
      }
      const gt = document.getElementById('hud-gametime');
      if (!gt) return;
      if (m.gameLengthSec <= 0) {
        gt.textContent = '00:00';
      } else {
        const mins = String(Math.floor(m.gameLengthSec / 60)).padStart(2, '0');
        const secs = String(m.gameLengthSec % 60).padStart(2, '0');
        gt.textContent = `${mins}:${secs}`;
      }
    }

