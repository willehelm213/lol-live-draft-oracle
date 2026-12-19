    /**
     * ============================================================================
     * CONEXÃO ÚNICA E AUTOMÁTICA COM LOL_BRIDGE.JS (LCU + PORTA 2999 + CDRAGON 16.24 OFFLINE)
     * ============================================================================
     */
    async function probeLocalBridge(manualClick = false) {
      const dot = document.getElementById('bridge-status-dot');
      const lbl = document.getElementById('bridge-status-label');
      const sub = document.getElementById('bridge-sub-label');
      const pill = document.getElementById('bridge-status-pill');

      try {
        const res = await fetch(`${BRIDGE_BASE_URL}/api/status`);
        if (!res.ok) throw new Error('offline');
        const st = await res.json();
        handleBridgePhaseTransitions(st); // reinício automático de painel (antes era um wrapper que repetia o GET /api/status)
        const wasOffline = !HUD_STATE.bridgeOnline;
        HUD_STATE.bridgeOnline = true;
        HUD_STATE.lcuConnected = Boolean(st.lcuConnected);

        if (dot && lbl && pill) {
          const activeLive = Boolean(st.lcuConnected || st.live2999Active);
          dot.className = `w-2 h-2 rounded-full shrink-0 ${st.live2999Active ? 'bg-emerald-400 animate-pulse' : st.lcuConnected ? 'bg-emerald-400' : 'bg-sky-400'}`;
          pill.className = `h-[26px] flex items-center gap-1.5 px-2.5 rounded-md ${activeLive ? 'bg-emerald-500/10 text-emerald-300' : 'hover:bg-white/[0.06] text-zinc-200'} text-[11px] transition`;
          lbl.className = `font-medium whitespace-nowrap ${activeLive ? 'text-emerald-300' : 'text-zinc-200'}`;
          lbl.textContent = st.live2999Active
            ? 'Em Partida (2999)'
            : (st.lcuConnected ? `LoL • ${st.gameflowPhase || 'Conectado'}` : 'Bridge Ativo');
          if (sub) sub.textContent = st.gameflowPhase || '';
        }

        if (wasOffline) {
          HUD_STATE.cdragonFailed.clear();
          HUD_STATE.champBinsFailed.clear();
          if (HUD_STATE.activePhase === 'live') recalculateLiveMatch();
          else recalculateDraftOracle();
        }

        if (HUD_STATE.appMode !== 'live') {
          /* Sandbox/Análise são isolados do LoL ao vivo */
        } else if (st.gameflowPhase === 'ChampSelect') {
          await syncFromLcuBridge(!manualClick);
        } else if (st.live2999Active) {
          const now = Date.now();
          if (manualClick || (now - HUD_STATE.lastLive2999PollMs) >= 5000) {
            HUD_STATE.lastLive2999PollMs = now;
            await fetchLiveClientLocalData(!manualClick);
          }
        }
        syncChameleonMode();
        return st;
      } catch (_) {
        HUD_STATE.bridgeOnline = false;
        HUD_STATE.lcuConnected = false;
        if (dot && lbl && pill) {
          dot.className = 'w-2 h-2 rounded-full bg-amber-400 shrink-0';
          pill.className = 'h-[26px] flex items-center gap-1.5 bg-amber-500/10 hover:bg-amber-500/20 px-2.5 rounded-md text-[11px] transition';
          lbl.className = 'font-medium text-amber-300 whitespace-nowrap';
          lbl.textContent = 'Bridge Offline';
          if (sub) sub.textContent = 'iniciar_oracle.bat';
        }
        if (manualClick) {
          setDraftSyncStatus('warning', `<span>Script local offline em <code class="text-zinc-100">${BRIDGE_BASE_URL}</code>. Execute <code class="text-zinc-100">iniciar_oracle.bat</code>.</span>`);
        }
        return null;
      }
    }

    function toggleLcuAutoSync(forceOn = null) {
      const btn = document.getElementById('btn-lcu-autosync');
      const nextState = forceOn !== null ? forceOn : !HUD_STATE.lcuAutoSync;
      HUD_STATE.lcuAutoSync = nextState;

      if (HUD_STATE.lcuAutoTimer) {
        clearInterval(HUD_STATE.lcuAutoTimer);
        HUD_STATE.lcuAutoTimer = null;
      }

      if (nextState) {
        if (btn) btn.className = 'h-[26px] px-2 rounded-md bg-emerald-500/15 border border-emerald-500/35 text-emerald-300 text-[10px] font-mono font-bold tracking-wider transition';
        syncDraftFromLocalClient(true);
        HUD_STATE.lcuAutoTimer = setInterval(() => {
          probeLocalBridge(false);
        }, 2000);
      } else {
        if (btn) btn.className = 'h-[26px] px-2 rounded-md bg-transparent border border-transparent text-zinc-500 hover:text-zinc-200 text-[10px] font-mono font-bold tracking-wider transition';
      }
    }

    // Pick escolhido manualmente no HUD (botão "Pick" / modal): o sync do LCU não pode apagá-lo
    // enquanto o cliente ainda não tiver um pick TRAVADO de verdade nesse slot.
    function rememberManualPick(side, idx, key) {
      const d = HUD_STATE.draft;
      if (side === d.userSide && idx === ROLES.indexOf(d.userRole)) {
        HUD_STATE.manualMyPick = key ? { side, role: d.userRole, key } : null;
      }
    }
    function reapplyManualPick() {
      const m = HUD_STATE.manualMyPick, d = HUD_STATE.draft;
      if (!m) return;
      if (m.side !== d.userSide || m.role !== d.userRole) { HUD_STATE.manualMyPick = null; return; }
      const idx = ROLES.indexOf(m.role);
      const picks = d.userSide === 'blue' ? d.bluePicks : d.redPicks;
      const hovers = d.userSide === 'blue' ? d.blueHover : d.redHover;
      const lockedByClient = picks[idx] && !hovers[idx];
      const takenElsewhere = new Set([...d.blueBans, ...d.redBans, ...d.bluePicks.filter((k, i) => !(d.userSide === 'blue' && i === idx)), ...d.redPicks.filter((k, i) => !(d.userSide === 'red' && i === idx))].filter(Boolean));
      if (lockedByClient || takenElsewhere.has(m.key)) { HUD_STATE.manualMyPick = null; return; } // cliente travou outro pick / campeão ficou indisponível
      picks[idx] = m.key; hovers[idx] = false;
    }

    async function syncFromLcuBridge(silent = false) {
      const res = await fetch(`${BRIDGE_BASE_URL}/api/lcu/champ-select`);
      if (!res.ok) return false;
      const cs = await res.json();
      if (!cs.active) return false;

      const snapshot = JSON.stringify({
        mySide: cs.mySide,
        myPos: cs.myAssignedPosition,
        mySlotCode: cs.mySlotCode,
        myTeamPickOrder: cs.myTeamPickOrder,
        myTurnInProgress: cs.myTurnInProgress,
        enemiesAfterMyTurn: cs.enemiesAfterMyTurn,
        blueBans: cs.blueBans,
        redBans: cs.redBans,
        blueTeam: (cs.blueTeam || []).map(p => [p.championId, p.isHover, p.assignedPosition, p.slotCode, p.turnInProgress]),
        redTeam: (cs.redTeam || []).map(p => [p.championId, p.isHover, p.assignedPosition, p.slotCode, p.turnInProgress])
      });

      if (silent && snapshot === HUD_STATE.lastLcuSnapshot) {
        return true;
      }
      HUD_STATE.lastLcuSnapshot = snapshot;

      const mappedMyRole = mapPositionLabel(cs.myAssignedPosition);
      if (cs.mySide) HUD_STATE.draft.lcuDetectedSide = cs.mySide;
      if (mappedMyRole) HUD_STATE.draft.lcuDetectedRole = mappedMyRole;
      if (!HUD_STATE.draft.sideManualOverride && cs.mySide) HUD_STATE.draft.userSide = cs.mySide;
      if (!HUD_STATE.draft.roleManualOverride && mappedMyRole) HUD_STATE.draft.userRole = mappedMyRole;

      HUD_STATE.draft.lcuHasDraftOrder = Boolean(cs.hasDraftOrder);
      HUD_STATE.draft.lcuSlotCode = cs.mySlotCode || null;
      HUD_STATE.draft.lcuTeamPickOrder = cs.myTeamPickOrder || null;
      HUD_STATE.draft.lcuGlobalPickOrder = cs.myGlobalPickOrder || null;
      HUD_STATE.draft.lcuTurnInProgress = Boolean(cs.myTurnInProgress);
      HUD_STATE.draft.lcuEnemiesAfterMe = cs.enemiesAfterMyTurn != null ? Number(cs.enemiesAfterMyTurn) : null;

      const mapBanIds = (ids) => {
        const out = [null, null, null, null, null];
        (ids || []).slice(0, 5).forEach((cid, i) => {
          const cObj = HUD_STATE.championsById[Number(cid)];
          if (cObj) out[i] = cObj.id;
        });
        return out;
      };

      const mapTeamSlots = (slots) => {
        const picks = [null, null, null, null, null];
        const hovers = [false, false, false, false, false];
        const meta = [null, null, null, null, null];
        const unplaced = [];
        (slots || []).forEach(sl => {
          const r = mapPositionLabel(sl.assignedPosition);
          const rIdx = ROLES.indexOf(r);
          const slotMeta = {
            slotCode: sl.slotCode || null,
            teamOrder: sl.teamOrder || null,
            turnInProgress: Boolean(sl.turnInProgress),
            isMe: Boolean(sl.isMe)
          };
          if (rIdx !== -1 && !meta[rIdx]) {
            meta[rIdx] = slotMeta;
          }
          if (!sl.championId) return;
          const cObj = HUD_STATE.championsById[Number(sl.championId)];
          if (!cObj) return;
          if (rIdx !== -1 && !picks[rIdx]) {
            picks[rIdx] = cObj.id;
            hovers[rIdx] = Boolean(sl.isHover);
            meta[rIdx] = slotMeta;
          } else {
            unplaced.push({ id: cObj.id, isHover: Boolean(sl.isHover), spells: [sl.spell1Id, sl.spell2Id].filter(Boolean), meta: slotMeta });
          }
        });
        // Sem posição atribuída (time inimigo): infere a role pelo campeão, NÃO pela ordem do pick
        const freeIdxs = picks.map((v, i) => v ? -1 : i).filter(i => i !== -1);
        const roleMap = assignChampsToRoles(unplaced, freeIdxs);
        unplaced.forEach((item, k) => {
          const slot = roleMap[k];
          if (slot !== undefined) {
            picks[slot] = item.id;
            hovers[slot] = item.isHover;
            if (!meta[slot]) meta[slot] = item.meta;
          }
        });
        return { picks, hovers, meta };
      };

      const blueMapped = mapTeamSlots(cs.blueTeam);
      const redMapped = mapTeamSlots(cs.redTeam);

      HUD_STATE.draft.blueBans = mapBanIds(cs.blueBans);
      HUD_STATE.draft.redBans = mapBanIds(cs.redBans);
      HUD_STATE.draft.bluePicks = blueMapped.picks;
      HUD_STATE.draft.blueHover = blueMapped.hovers;
      HUD_STATE.draft.blueSlotMeta = blueMapped.meta;
      HUD_STATE.draft.redPicks = redMapped.picks;
      HUD_STATE.draft.redHover = redMapped.hovers;
      HUD_STATE.draft.redSlotMeta = redMapped.meta;

      reapplyManualPick();
      setUserRole(HUD_STATE.draft.userRole, true, true);
      setUserSide(HUD_STATE.draft.userSide, true, true);
      renderDraftBoard();
      recalculateDraftOracle();

      if (!silent) {
        const orderTxt = cs.mySlotCode ? ` • Ordem ${cs.mySlotCode}` : '';
        setDraftSyncStatus('success', `<span><strong>Champion Select (LCU) sincronizado</strong> • ${HUD_STATE.draft.userRole} (${cs.mySide === 'blue' ? 'Azul' : 'Vermelho'})${orderTxt}</span>`);
      }
      syncChameleonMode();
      return true;
    }

    async function exportRunePageToLcu(keystoneId, champName = 'Oracle', hasBonePlating = false) {
      if (!HUD_STATE.bridgeOnline) {
        await probeLocalBridge(false);
      }
      if (!HUD_STATE.bridgeOnline) {
        alert(`Inicie o script local (iniciar_oracle.bat) e abra o painel por ${BRIDGE_BASE_URL} (ou, abrindo o arquivo direto/outro servidor local, inicie o bridge com ORACLE_ALLOW_FILE_ORIGIN=1 / ORACLE_EXTRA_ORIGINS e use ?port=) para exportar páginas de runas para o Cliente do LoL.`);
        return;
      }
      try {
        const res = await fetch(`${BRIDGE_BASE_URL}/api/lcu/push-runes`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ keystoneId, champName, hasBonePlating })
        });
        const data = await res.json();
        if (res.ok && data.ok) {
          const replacedTxt = (data.replacedPage ? ` Atenção: sua página "${data.replacedPage}" foi substituída (limite de páginas do cliente).` : '')
            + (Array.isArray(data.adjusted) && data.adjusted.length ? ` Aviso: ${data.adjusted.length} runa(s) do preset não existem neste patch e foram trocadas automaticamente (slots ${data.adjusted.map(a => a.slot + 1).join(', ')}) — atualize FULL_RUNE_PAGES no lol_bridge.js.` : '');
          setDraftSyncStatus('success', `<span>Página de runas <strong>${data.pageName}</strong> (${KEYSTONE_DATA[keystoneId]?.name || keystoneId}) ativada no LoL.${replacedTxt}</span>`);
          setConnectionStatus('success', `Página "${data.pageName}" ativada no LoL`);
        } else {
          const msg = data.error || 'Falha ao salvar página de runas no LoL.';
          setDraftSyncStatus('error', `<span>${msg}</span>`);
          setConnectionStatus('error', msg);
        }
      } catch (e) {
        setConnectionStatus('error', `Erro ao comunicar com lol_bridge.js em ${BRIDGE_BASE_URL.replace('http://', '')}.`);
      }
    }

    /**
     * ============================================================================
     * 1. INICIALIZAÇÃO DE DADOS (PACOTE OFFLINE CDRAGON 16.24 EM DISCO -> FALLBACK ONLINE)
     * ============================================================================
     */
    async function initDataDragon() {
      const patchEl = document.getElementById('dd-patch-label');
      const verEl = document.getElementById('dd-version-label');
      const dotEl = document.getElementById('dd-status-dot');

      let champJson = null, runeJson = null, summJson = null, itemJson = null;

      // 1) Tenta carregar 100% offline do disco via lol_bridge.js (/api/offline-bundle)
      try {
        const offRes = await fetch(`${BRIDGE_BASE_URL}/api/offline-bundle`, { cache: 'no-store' });
        if (offRes.ok) {
          const bundle = await offRes.json();
          if (bundle && bundle.champion && bundle.item) {
            HUD_STATE.offlineMode = true;
            HUD_STATE.bridgeOnline = true;
            HUD_STATE.cdragonPatch = bundle.cdragonPatch || CDRAGON_PATCH;
            HUD_STATE.ddVersion = bundle.ddVersion || '16.24.1';
            const parts = String(HUD_STATE.cdragonPatch).split('.');
            const major = parseInt(parts[0], 10);
            const displayMajor = major >= 15 ? major + 10 : major;
            HUD_STATE.displayPatch = `Patch ${displayMajor}.${parts[1] || '24'}`;
            HUD_STATE.baseUrl = `${BRIDGE_BASE_URL}/offline-cdn`;
            HUD_STATE.cdnImgBase = `${BRIDGE_BASE_URL}/offline-cdn/img`;
            champJson = bundle.champion;
            runeJson = bundle.runesReforged;
            summJson = bundle.summoner;
            itemJson = bundle.item;
          }
        }
      } catch (_) {}

      // 2) Fallback online apenas se o bridge local não estiver rodando (ex.: aberto via file:// sem bridge)
      if (!champJson) {
        try {
          const verRes = await fetch('https://ddragon.leagueoflegends.com/api/versions.json');
          if (verRes.ok) {
            const versions = await verRes.json();
            if (Array.isArray(versions) && versions.length > 0) {
              const target = versions.find(v => v.startsWith(`${CDRAGON_PATCH}.`)) || versions[0];
              HUD_STATE.ddVersion = target;
              const parts = HUD_STATE.ddVersion.split('.');
              const major = parseInt(parts[0], 10);
              const displayMajor = major >= 15 ? major + 10 : major;
              HUD_STATE.displayPatch = `Patch ${displayMajor}.${parts[1]}`;
            }
          }
        } catch (e) {
          console.warn('Fallback versão online:', e);
        }
        HUD_STATE.baseUrl = `https://ddragon.leagueoflegends.com/cdn/${HUD_STATE.ddVersion}`;
        HUD_STATE.cdnImgBase = 'https://ddragon.leagueoflegends.com/cdn/img';
      }

      if (patchEl) patchEl.textContent = HUD_STATE.displayPatch;
      const engineEl = document.getElementById('engine-patch-label');
      if (engineEl) engineEl.textContent = HUD_STATE.displayPatch;
      if (verEl) {
        verEl.textContent = HUD_STATE.offlineMode
          ? `CDragon ${HUD_STATE.cdragonPatch} (Offline)`
          : `CDragon ${CDRAGON_PATCH}`;
      }

      try {
        if (!champJson) {
          const [champRes, runeRes, summRes, itemRes] = await Promise.all([
            fetch(`${HUD_STATE.baseUrl}/data/pt_BR/champion.json`),
            fetch(`${HUD_STATE.baseUrl}/data/pt_BR/runesReforged.json`),
            fetch(`${HUD_STATE.baseUrl}/data/pt_BR/summoner.json`),
            fetch(`${HUD_STATE.baseUrl}/data/pt_BR/item.json`)
          ]);

          champJson = await champRes.json();
          runeJson = await runeRes.json();
          summJson = await summRes.json();
          itemJson = await itemRes.json();
        }

        Object.values(champJson.data || {}).forEach(c => {
          HUD_STATE.championsById[Number(c.key)] = c;
          HUD_STATE.championsByKey[c.id] = c;
        });

        (runeJson || []).forEach(tree => {
          HUD_STATE.runesById[tree.id] = { id: tree.id, name: tree.name, icon: tree.icon };
          (tree.slots || []).forEach(slot => {
            (slot.runes || []).forEach(rune => {
              HUD_STATE.runesById[rune.id] = { id: rune.id, name: rune.name, icon: rune.icon, treeName: tree.name };
              if (KEYSTONE_DATA[rune.id]) {
                KEYSTONE_DATA[rune.id].name = rune.name;
              }
            });
          });
        });

        Object.values(summJson.data || {}).forEach(sp => {
          HUD_STATE.summonersById[Number(sp.key)] = sp;
          if (SPELL_DATA[Number(sp.key)]) {
            SPELL_DATA[Number(sp.key)].name = sp.name;
          }
        });

        Object.entries(itemJson.data || {}).forEach(([id, item]) => {
          if (item.gold && item.gold.purchasable && item.maps && item.maps['11']) {
            item._parsedStats = parseExtendedItemStats(item);
            HUD_STATE.itemsById[id] = item;
          }
        });

        dotEl.classList.remove('bg-amber-400', 'animate-pulse');
        dotEl.classList.add('bg-emerald-400');

      } catch (err) {
        console.error('Erro ao carregar Data Dragon:', err);
        dotEl.classList.remove('bg-amber-400');
        dotEl.classList.add('bg-red-500');
      }

      // Carrega imediatamente o cache offline (173 kits CDragon 16.24 + matriz 173×173) antes da 1ª renderização
      try { await Precalc.start(); } catch (e) { console.warn('Pré-cálculo não iniciou:', e); }
      // Inicializa Aba 1 (Ao Vivo) limpa e pronta para capturar o LoL via lol_bridge.js
      renderDraftBoard();
      recalculateDraftOracle();
      // Inicializa Aba 2 (Sandbox) com cenário padrão editável
      initModeStates();
      // Liga captura automática contínua via lol_bridge.js
      await probeLocalBridge(false);
      toggleLcuAutoSync(true);
    }

    /**
     * ============================================================================
     * 2. CONTROLE DE NAVEGAÇÃO (2 ABAS PRINCIPAIS + CAMALEÃO AUTOMÁTICO AO VIVO)
     * ============================================================================
     */
    function setAoVivoSubMode(mode, manual = false) {
      const next = (mode === 'plan' || mode === 'goals') ? mode : 'pick';
      HUD_STATE.aoVivoSubMode = next;
      if (manual) HUD_STATE.aoVivoManualOverride = true;

      const pickPane = document.getElementById('aovivo-pane-pick');
      const goalsPane = document.getElementById('aovivo-pane-goals');
      const planPane = document.getElementById('aovivo-pane-plan');
      const btnPick = document.getElementById('aovivo-btn-pick');
      const btnGoals = document.getElementById('aovivo-btn-goals');
      const btnPlan = document.getElementById('aovivo-btn-plan');
      const ctxBadge = document.getElementById('oracle-context-badge');
      const planBadge = document.getElementById('gameplan-active-champ-badge');

      if (pickPane) pickPane.classList.toggle('hidden', next !== 'pick');
      if (goalsPane) goalsPane.classList.toggle('hidden', next !== 'goals');
      if (planPane) planPane.classList.toggle('hidden', next !== 'plan');

      const tabCls = (active) => `px-3 py-1 rounded-md text-xs font-semibold transition ${active ? 'bg-zinc-100 text-zinc-950 shadow-sm' : 'text-zinc-400 hover:text-zinc-100'}`;
      if (btnPick) btnPick.className = tabCls(next === 'pick');
      if (btnGoals) btnGoals.className = tabCls(next === 'goals');
      if (btnPlan) btnPlan.className = tabCls(next === 'plan');
      if (ctxBadge) ctxBadge.classList.toggle('hidden', next === 'plan');
      if (planBadge) planBadge.classList.toggle('hidden', next !== 'plan');

      if (next === 'goals' && typeof computePickRecs === 'function') {
        computePickRecs(HUD_STATE._activePickGoal || 'spike');
      }
    }

    function syncChameleonMode() {
      const d = HUD_STATE.draft;
      const myIdx = ROLES.indexOf(d.userRole);
      const myPicks = d.userSide === 'blue' ? d.bluePicks : d.redPicks;
      const myHovers = d.userSide === 'blue' ? d.blueHover : d.redHover;
      const isLive2999 = HUD_STATE.currentMatch?.source === 'LIVE CLIENT 2999' && HUD_STATE.currentMatch.blueTeam.length > 0;
      const myLocked = Boolean(myPicks[myIdx] && !(myHovers && myHovers[myIdx]));

      const detectedPhase = isLive2999 ? 'live' : (myLocked ? 'locked' : 'select');
      const dot = document.getElementById('chameleon-phase-dot');
      const txt = document.getElementById('chameleon-phase-text');
      if (dot && txt) {
        if (detectedPhase === 'live') {
          dot.className = 'w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse';
          txt.textContent = 'Partida Ao Vivo';
        } else if (detectedPhase === 'locked') {
          dot.className = 'w-1.5 h-1.5 rounded-full bg-sky-400';
          txt.textContent = 'Pick Definido';
        } else {
          dot.className = 'w-1.5 h-1.5 rounded-full bg-amber-400';
          txt.textContent = 'Champ Select';
        }
      }

      if (HUD_STATE._lastChameleonPhase !== detectedPhase) {
        HUD_STATE._lastChameleonPhase = detectedPhase;
        HUD_STATE.aoVivoManualOverride = false;
      }

      if (!HUD_STATE.aoVivoManualOverride) {
        if (HUD_STATE.customPickKey) {
          setAoVivoSubMode('pick', false);
        } else if (detectedPhase === 'live' || detectedPhase === 'locked') {
          setAoVivoSubMode('plan', false);
        } else {
          setAoVivoSubMode('pick', false);
        }
      }
    }

    function setLivePane(pane) {
      if (pane === 'plan') {
        switchAppPhase('draft', true);
        setAoVivoSubMode('plan', true);
        return;
      }
      if (pane === 'draft_edit') {
        switchAppPhase('draft', true);
        return;
      }
      const targetPane = ['sandbox', 'tf', 'runes'].includes(pane) ? pane : 'sandbox';
      HUD_STATE.livePane = targetPane;
      if (HUD_STATE.activePhase !== 'live') {
        switchAppPhase('live', true);
      }
      document.querySelectorAll('#phase-live-container [data-pane]').forEach(el => el.classList.toggle('hidden', el.dataset.pane !== targetPane));
      document.querySelectorAll('#live-subtabs [data-tab]').forEach(b => {
        const on = b.dataset.tab === targetPane;
        b.className = 'px-3 py-1 rounded-md text-xs font-semibold transition ' + (on ? 'bg-zinc-100 text-zinc-950 shadow-sm' : 'text-zinc-400 hover:text-zinc-100');
      });
    }

    function openDraftInSandboxWorkbench() {
      if (HUD_STATE.appMode === 'live' && typeof setAppMode === 'function') {
        const snapDraft = JSON.parse(JSON.stringify(HUD_STATE.draft));
        const live2999 = HUD_STATE.currentMatch?.source === 'LIVE CLIENT 2999' && HUD_STATE.currentMatch.blueTeam?.length;
        const snapMatch = live2999 ? JSON.parse(JSON.stringify(HUD_STATE.currentMatch)) : null;
        setAppMode('sandbox');
        HUD_STATE.draft = snapDraft;
        if (HUD_STATE.modeState?.sandbox) HUD_STATE.modeState.sandbox.draft = snapDraft;
        if (snapMatch) {
          snapMatch.source = 'SANDBOX (2999)';
          HUD_STATE.currentMatch = snapMatch;
          if (HUD_STATE.modeState?.sandbox) HUD_STATE.modeState.sandbox.match = snapMatch;
          switchAppPhase('live', true);
          return;
        }
        lockDraftAndGoLive(true);
        return;
      }

      // Já no Sandbox: sincroniza picks alterados no quadro de Draft preservando Nível e Itens existentes
      const m = HUD_STATE.currentMatch;
      const d = HUD_STATE.draft;
      if (m && m.blueTeam?.length === 5 && m.redTeam?.length === 5) {
        const syncSlot = (p, newKey) => {
          if (!p || !newKey || p.champKey === newKey || !HUD_STATE.championsByKey[newKey]) return;
          const cObj = HUD_STATE.championsByKey[newKey];
          const prof = getChampTacticalProfile(cObj);
          const rec = ARCHETYPE_RECOMMENDATIONS[prof.primaryTag] || ARCHETYPE_RECOMMENDATIONS.Fighter;
          p.champKey = cObj.id;
          p.champId = Number(cObj.key);
          p.customStacks = null;
          p.keystoneId = rec.keystoneId;
        };
        d.bluePicks.forEach((k, i) => syncSlot(m.blueTeam[i], k));
        d.redPicks.forEach((k, i) => syncSlot(m.redTeam[i], k));
        switchAppPhase('live', true);
        return;
      }
      lockDraftAndGoLive(true);
    }

    function switchAppPhase(phase, skipImport = false) {
      if (HUD_STATE.appMode === 'live' && phase === 'live' && !skipImport && HUD_STATE.currentMatch.source !== 'LIVE CLIENT 2999') {
        try { lockDraftAndGoLive(); return; }
        catch (e) { console.error('Falha ao importar o draft para o Sandbox:', e); skipImport = true; }
      }
      HUD_STATE.activePhase = phase;
      document.getElementById('phase-picks-container').classList.add('hidden');
      const isDraft = phase === 'draft';

      document.getElementById('phase-draft-container').classList.toggle('hidden', !isDraft);
      document.getElementById('phase-live-container').classList.toggle('hidden', isDraft);
      const poolSel = document.getElementById('pool-filter-select');
      if (poolSel) poolSel.classList.toggle('hidden', !isDraft);
      const varSel = document.getElementById('variety-select');
      if (varSel) varSel.classList.toggle('hidden', !isDraft);

      const btnDraft = document.getElementById('main-phase-btn-draft');
      const btnLive = document.getElementById('main-phase-btn-live');
      const badge = document.getElementById('live-mode-badge');

      const activeBtnCls = 'px-3 py-1 rounded-md text-xs font-semibold transition bg-zinc-100 text-zinc-950 flex items-center gap-1.5';
      const idleBtnCls = 'px-3 py-1 rounded-md text-xs font-semibold transition text-zinc-400 hover:text-zinc-100 flex items-center gap-1.5';

      if (isDraft) {
        /*nav por modo*/
        /*nav por modo*/
        if (badge) badge.textContent = 'AO VIVO';
        recalculateDraftOracle();
        syncChameleonMode();
      } else {
        /*nav por modo*/
        /*nav por modo*/
        if (badge) badge.textContent = `SANDBOX (${HUD_STATE.currentMatch.source})`;
        setLivePane(HUD_STATE.livePane && HUD_STATE.livePane !== 'plan' ? HUD_STATE.livePane : 'sandbox');
        try { recalculateDraftOracle(); } catch (e) { console.error('Oráculo:', e); }
        try { recalculateLiveMatch(); } catch (e) { console.error('Sandbox:', e); }
      }
    }

    /**
     * ============================================================================
     * 3. ABA 1 — AO VIVO (ROLE, LADO, BANS, PICKS, MELHOR PICK & PLANO DE JOGO)
     * ============================================================================
     */
    const DRAFT_TURN_ENEMIES_AFTER = {
      blue: { 1: 5, 2: 3, 3: 3, 4: 1, 5: 1 },
      red:  { 1: 4, 2: 4, 3: 2, 4: 2, 5: 0 }
    };

    function resolveDraftPickOrderContext() {
      const d = HUD_STATE.draft;
      const side = d.userSide === 'red' ? 'red' : 'blue';
      const prefix = side === 'blue' ? 'B' : 'R';
      const myIdx = ROLES.indexOf(d.userRole);
      const enemyPicks = (side === 'blue' ? d.redPicks : d.bluePicks);
      const revealedEnemies = enemyPicks.filter(Boolean).length;
      const unrevealedOnBoard = Math.max(0, 5 - revealedEnemies);
      const hasEnemyLaner = Boolean(enemyPicks[myIdx]);

      let teamOrder = null;
      let slotCode = null;
      let enemiesAfterTurn = unrevealedOnBoard;
      let source = 'BOARD';
      let turnInProgress = false;

      if (d.pickOrderManual >= 1 && d.pickOrderManual <= 5) {
        teamOrder = d.pickOrderManual;
        slotCode = prefix + teamOrder;
        const tableAfter = DRAFT_TURN_ENEMIES_AFTER[side][teamOrder];
        enemiesAfterTurn = revealedEnemies > 0 ? Math.min(unrevealedOnBoard, tableAfter) : tableAfter;
        source = 'MANUAL';
      } else if (d.lcuHasDraftOrder && d.lcuTeamPickOrder) {
        teamOrder = d.lcuTeamPickOrder;
        slotCode = d.lcuSlotCode || (prefix + teamOrder);
        const tableAfter = d.lcuEnemiesAfterMe != null ? d.lcuEnemiesAfterMe : DRAFT_TURN_ENEMIES_AFTER[side][teamOrder];
        enemiesAfterTurn = revealedEnemies === 0 ? tableAfter : Math.min(unrevealedOnBoard, tableAfter);
        source = 'LCU';
        turnInProgress = Boolean(d.lcuTurnInProgress);
      } else {
        teamOrder = revealedEnemies === 0 ? 1 : revealedEnemies <= 2 ? 2 : revealedEnemies === 3 ? 4 : 5;
        slotCode = prefix + teamOrder;
        enemiesAfterTurn = unrevealedOnBoard;
        source = 'BOARD';
      }

      let posture = 'MID_BLIND';
      let shortLabel = `${teamOrder}º Pick`;
      let badgeLabel = `${slotCode} • ${teamOrder}º PICK`;

      if (enemiesAfterTurn >= 4 && !hasEnemyLaner) {
        posture = 'FIRST_BLIND';
        shortLabel = teamOrder === 1 ? 'First Pick / Blind' : `${teamOrder}º Pick / Blind`;
        badgeLabel = `${slotCode} • BLIND`;
      } else if (enemiesAfterTurn === 0 || (teamOrder === 5 && revealedEnemies === 0) || (enemiesAfterTurn <= 1 && hasEnemyLaner)) {
        posture = 'LAST_COUNTER';
        shortLabel = teamOrder === 5 ? 'Last Pick / Counter' : `${teamOrder}º Pick / Counter`;
        badgeLabel = `${slotCode} • ${teamOrder === 5 ? 'LAST PICK' : 'COUNTER'}`;
      } else if (!hasEnemyLaner && enemiesAfterTurn === 1) {
        posture = 'LATE_BLIND_LANE';
        shortLabel = `${teamOrder}º Pick (Último Pick Inimigo Aberto)`;
        badgeLabel = `${slotCode} • ${teamOrder}º PICK`;
      } else if (hasEnemyLaner) {
        posture = 'KNOWN_LANE';
        shortLabel = `${teamOrder}º Pick (Rota Revelada)`;
        badgeLabel = `${slotCode} • ${teamOrder}º PICK`;
      } else {
        posture = 'MID_BLIND';
        shortLabel = `${teamOrder}º Pick (${enemiesAfterTurn} Inim. Abertos)`;
        badgeLabel = `${slotCode} • ${teamOrder}º PICK`;
      }

      return {
        side,
        teamOrder,
        slotCode,
        enemiesAfterTurn,
        revealedEnemies,
        unrevealedOnBoard,
        hasEnemyLaner,
        posture,
        shortLabel,
        badgeLabel,
        source,
        turnInProgress
      };
    }

    function toggleContextPopover(e) {
      if (e) e.stopPropagation();
      const pop = document.getElementById('context-override-popover');
      if (pop) pop.classList.toggle('hidden');
    }

    document.addEventListener('click', () => {
      const pop = document.getElementById('context-override-popover');
      if (pop && !pop.classList.contains('hidden')) pop.classList.add('hidden');
    });

    document.addEventListener('keydown', (ev) => {
      if (ev.key === 'Escape') {
        const pop = document.getElementById('context-override-popover');
        if (pop) pop.classList.add('hidden');
      }
    });

    function updateContextChipUI() {
      const d = HUD_STATE.draft;
      const modeEl = document.getElementById('ctx-chip-mode');
      const sideEl = document.getElementById('ctx-chip-side');
      const roleEl = document.getElementById('ctx-chip-role');
      const pickEl = document.getElementById('ctx-chip-pick');
      const resetBtn = document.getElementById('btn-reset-auto-ctx');
      const isLive2999 = HUD_STATE.currentMatch?.source === 'LIVE CLIENT 2999' && HUD_STATE.currentMatch.blueTeam.length > 0;
      const isManual = Boolean(d.roleManualOverride || d.sideManualOverride || d.pickOrderManual > 0);
      const pickCtx = resolveDraftPickOrderContext();

      if (modeEl) {
        if (isManual) {
          modeEl.textContent = 'MANUAL';
          modeEl.className = 'px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 font-mono text-[9px] font-bold tracking-wider';
        } else if (isLive2999 || d.lcuHasDraftOrder || d.lcuDetectedRole) {
          modeEl.textContent = 'AUTO LoL';
          modeEl.className = 'px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 font-mono text-[9px] font-bold tracking-wider';
        } else {
          modeEl.textContent = 'AUTO';
          modeEl.className = 'px-1.5 py-0.5 rounded bg-white/[0.07] text-zinc-300 font-mono text-[9px] font-bold tracking-wider';
        }
      }
      if (sideEl) {
        sideEl.textContent = d.userSide === 'blue' ? 'AZUL' : 'VERM';
        sideEl.className = `font-mono font-bold ${d.userSide === 'blue' ? 'text-sky-400' : 'text-rose-400'}`;
      }
      if (roleEl) roleEl.textContent = d.userRole;
      if (pickEl) {
        if (isLive2999) {
          pickEl.textContent = 'EM JOGO';
          pickEl.className = 'font-mono text-[10px] text-emerald-400 font-semibold';
        } else {
          pickEl.textContent = pickCtx.turnInProgress ? `${pickCtx.slotCode} • SUA VEZ` : pickCtx.badgeLabel;
          pickEl.className = `font-mono text-[10px] ${pickCtx.turnInProgress ? 'text-amber-300 font-bold' : pickCtx.posture === 'LAST_COUNTER' ? 'text-emerald-300' : pickCtx.posture === 'FIRST_BLIND' ? 'text-sky-300' : 'text-zinc-300'}`;
        }
      }
      if (resetBtn) resetBtn.classList.toggle('hidden', !isManual);

      document.querySelectorAll('.pick-order-btn').forEach(btn => {
        const val = Number(btn.dataset.pickOrder || 0);
        btn.className = val === d.pickOrderManual
          ? 'pick-order-btn py-1 rounded text-[10px] font-mono font-bold transition bg-zinc-100 text-zinc-950'
          : 'pick-order-btn py-1 rounded text-[10px] font-mono font-bold transition text-zinc-400 hover:text-zinc-100';
      });
    }

    function setManualPickOrder(orderNum) {
      HUD_STATE.draft.pickOrderManual = Number(orderNum) || 0;
      updateContextChipUI();
      renderDraftBoard();
      recalculateDraftOracle();
    }

    function resetContextToAuto() {
      const d = HUD_STATE.draft;
      d.roleManualOverride = false;
      d.sideManualOverride = false;
      d.pickOrderManual = 0;
      if (d.lcuDetectedSide) setUserSide(d.lcuDetectedSide, true, true);
      if (d.lcuDetectedRole) setUserRole(d.lcuDetectedRole, true, true);
      updateContextChipUI();
      renderDraftBoard();
      recalculateDraftOracle();
      syncChameleonMode();
    }

    function setUserRole(role, skipRecalc = false, isAutoSync = skipRecalc) {
      if (HUD_STATE.draft.userRole !== role) {
        HUD_STATE.previewGamePlanChampKey = null;
        HUD_STATE.manualMyPick = null;
      }
      if (!isAutoSync) HUD_STATE.draft.roleManualOverride = true;
      HUD_STATE.draft.userRole = role;
      document.querySelectorAll('.role-btn').forEach(btn => {
        if (btn.dataset.role === role) {
          btn.className = 'role-btn py-1 rounded text-[11px] font-mono font-bold transition bg-zinc-100 text-zinc-950';
        } else {
          btn.className = 'role-btn py-1 rounded text-[11px] font-mono font-bold transition text-zinc-400 hover:text-zinc-100';
        }
      });
      updateContextChipUI();
      if (!skipRecalc) {
        renderDraftBoard();
        recalculateDraftOracle();
        syncChameleonMode();
      }
    }

    function setUserSide(side, skipRecalc = false, isAutoSync = skipRecalc) {
      if (HUD_STATE.draft.userSide !== side) HUD_STATE.manualMyPick = null;
      if (!isAutoSync) HUD_STATE.draft.sideManualOverride = true;
      HUD_STATE.draft.userSide = side;
      const btnBlue = document.getElementById('side-btn-blue');
      const btnRed = document.getElementById('side-btn-red');
      if (btnBlue && btnRed) {
        if (side === 'blue') {
          btnBlue.className = 'py-1 rounded text-[11px] font-mono font-bold transition bg-sky-500/20 text-sky-300 border border-sky-400/40';
          btnRed.className = 'py-1 rounded text-[11px] font-mono font-bold transition text-zinc-400 hover:text-zinc-100 border border-transparent';
        } else {
          btnRed.className = 'py-1 rounded text-[11px] font-mono font-bold transition bg-rose-500/20 text-rose-300 border border-rose-400/40';
          btnBlue.className = 'py-1 rounded text-[11px] font-mono font-bold transition text-zinc-400 hover:text-zinc-100 border border-transparent';
        }
      }
      updateContextChipUI();
      if (!skipRecalc) {
        renderDraftBoard();
        recalculateDraftOracle();
        syncChameleonMode();
      }
    }

    function resetDraftBoard() {
      runOracleHooks('resetDraftBoard', 'before');
      const _r = _resetDraftBoardCore.apply(this, arguments);
      runOracleHooks('resetDraftBoard', 'after');
      return _r;
    }
    function _resetDraftBoardCore() {
      HUD_STATE.draft.blueBans = [null, null, null, null, null];
      HUD_STATE.draft.redBans = [null, null, null, null, null];
      HUD_STATE.draft.bluePicks = [null, null, null, null, null];
      HUD_STATE.draft.redPicks = [null, null, null, null, null];
      HUD_STATE.draft.blueHover = [false, false, false, false, false];
      HUD_STATE.draft.redHover = [false, false, false, false, false];
      HUD_STATE.draft.blueSlotMeta = [null, null, null, null, null];
      HUD_STATE.draft.redSlotMeta = [null, null, null, null, null];
      HUD_STATE.lastLcuSnapshot = '';
      HUD_STATE.previewGamePlanChampKey = null;
      HUD_STATE.manualMyPick = null;
      HUD_STATE.aoVivoManualOverride = false;
      updateContextChipUI();
      renderDraftBoard();
      recalculateDraftOracle();
      syncChameleonMode();
    }
    function escAttr(s) {
      return String(s ?? '').replace(/<[^>]+>/g, '').replace(/&/g, '&amp;').replace(/"/g, '&quot;');
    }

    /**
     * Busca campeão de forma tolerante a maiúsculas/minúsculas (evita falhas tipo LeBlanc vs Leblanc)
     */
    function findChampByKey(key) {
      if (!key) return null;
      if (HUD_STATE.championsByKey[key]) return HUD_STATE.championsByKey[key];
      const lower = String(key).toLowerCase();
      return Object.values(HUD_STATE.championsByKey).find(
        c => c.id.toLowerCase() === lower || c.name.toLowerCase() === lower
      ) || null;
    }

    /**
     * Extrai atributos não presentes em item.stats do Data Dragon (Penetração, Letalidade, Aceleração, Dano Crítico, etc.)
     */
    function parseExtendedItemStats(item) {
      const parsed = {
        abilityHaste: 0,
        lethality: 0,
        armorPenPct: 0,
        magicPenFlat: 0,
        magicPenPct: 0,
        critDmgPct: 0,
        lifestealPct: 0,
        omnivampPct: 0,
        tenacityPct: 0
      };
      const desc = item?.description || '';
      const statsMatch = desc.match(/<stats>([\s\S]*?)<\/stats>/i);
      if (!statsMatch) return parsed;

      const entries = statsMatch[1].split(/<br\s*\/?>/i);
      entries.forEach(raw => {
        const clean = raw.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
        const numMatch = clean.match(/(\d+(?:[.,]\d+)?)\s*(%?)/);
        if (!numMatch) return;
        const val = parseFloat(numMatch[1].replace(',', '.'));
        const isPct = numMatch[2] === '%';

        if (clean.includes('aceleração de habilidade') || clean.includes('ability haste')) parsed.abilityHaste += val;
        else if (clean.includes('letalidade') || clean.includes('lethality')) parsed.lethality += val;
        else if (clean.includes('penetração de armadura') || clean.includes('armor penetration')) parsed.armorPenPct += val;
        else if (clean.includes('penetração mágica') || clean.includes('magic penetration')) {
          if (isPct) parsed.magicPenPct += val;
          else parsed.magicPenFlat += val;
        }
        else if (clean.includes('dano de acerto crítico') || clean.includes('critical strike damage')) parsed.critDmgPct += val;
        else if (clean.includes('roubo de vida') || clean.includes('life steal')) parsed.lifestealPct += val;
        else if (clean.includes('vampirismo universal') || clean.includes('omnivamp')) parsed.omnivampPct += val;
        else if (clean.includes('tenacidade') || clean.includes('tenacity')) parsed.tenacityPct += val;
      });
      return parsed;
    }

    /**
     * Classifica perfil de dano e papel tático de um campeão
     */
    function getChampTacticalProfile(champ) {
      if (!champ) return { dmgType: 'AD', isFrontline: false, isEngage: false, isPoke: false, isAntiTank: false, primaryTag: 'Fighter' };
      const tags = champ.tags || ['Fighter'];
      const info = champ.info || { attack: 5, defense: 5, magic: 5 };
      const primaryTag = tags[0] || 'Fighter';

      let dmgType = 'AD';
      if (info.magic >= 7 && info.magic > info.attack) dmgType = 'AP';
      else if (tags.includes('Tank') && info.magic >= 5) dmgType = 'AP/Tank';
      else if (tags.includes('Support') && !tags.includes('Tank')) dmgType = 'AP';

      const isFrontline = tags.includes('Tank') || (tags.includes('Fighter') && info.defense >= 6) || (tags.includes('Fighter') && AOE_ENGAGE_CHAMPS.has(champ.id));
      const isEngage = tags.includes('Tank') || INITIATOR_CHAMPS.has(champ.id); // v4.1.1: AOE_ENGAGE_CHAMPS é largo demais (Jinx, Caitlyn, Soraka, Nami)
      const isPoke = tags.includes('Mage') || POKE_CHAMPS.has(champ.id);
      const isAntiTank = ANTI_TANK_CHAMPS.has(champ.id);

      return { dmgType, isFrontline, isEngage, isPoke, isAntiTank, primaryTag, tags };
    }

    /**
     * Analisa a composição de um time (5 slots)
     */
    function analyzeTeamComposition(pickKeys) {
      let adCount = 0, apCount = 0, frontlineCount = 0, engageCount = 0;
      pickKeys.forEach(k => {
        if (!k || !HUD_STATE.championsByKey[k]) return;
        const prof = getChampTacticalProfile(HUD_STATE.championsByKey[k]);
        if (prof.dmgType.includes('AP')) apCount++;
        else adCount++;
        if (prof.isFrontline) frontlineCount++;
        if (prof.isEngage) engageCount++;
      });
      return { adCount, apCount, frontlineCount, engageCount };
    }

    /**
     * Renderiza o Draft Board 5v5 em Layout Esports Face-Off (Azul <-> Rota/1v1% <-> Vermelho)
     */
    function renderDraftBoard() {
      const d = HUD_STATE.draft;
      const myRoleIdx = ROLES.indexOf(d.userRole);
      const isLive2999 = HUD_STATE.currentMatch?.source === 'LIVE CLIENT 2999';
      const isSandbox = HUD_STATE.appMode === 'sandbox';

      const bannerEl = document.getElementById('draft-board-mode-banner');
      if (bannerEl) {
        if (isSandbox) {
          bannerEl.innerHTML = `
            <div class="flex items-center gap-1.5 text-amber-300">
              <span class="w-1.5 h-1.5 rounded-full bg-amber-400"></span>
              <span class="font-semibold">Sandbox Livre — Clique nos slots p/ editar</span>
            </div>
            <button onclick="openDraftInSandboxWorkbench()" class="px-2 py-0.5 rounded bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/35 text-sky-300 font-semibold transition">Ir p/ Bancada 5v5 →</button>
          `;
        } else {
          bannerEl.innerHTML = `
            <div class="flex items-center gap-1.5 text-zinc-400">
              <span class="w-1.5 h-1.5 rounded-full ${isLive2999 || HUD_STATE.lcuConnected ? 'bg-emerald-400 animate-pulse' : 'bg-sky-400'}"></span>
              <span>${isLive2999 ? 'Partida 2999 Ao Vivo' : HUD_STATE.lcuConnected ? 'Sincronizado com LCU' : 'Espelho Ao Vivo (LCU)'}</span>
            </div>
            <button onclick="setAppMode('sandbox')" class="text-sky-400 hover:text-sky-300 font-semibold transition">Simular no Sandbox →</button>
          `;
        }
      }

      const renderBanSlot = (champKey, team, idx) => {
        const champ = champKey ? HUD_STATE.championsByKey[champKey] : null;
        if (champ) {
          return `
            <button data-board-slot="ban" onclick="openDraftChampModal('ban', '${team}', ${idx})" title="Banido: ${champ.name}${isSandbox ? ' (Clique para alterar)' : ''}" class="relative w-7 h-7 rounded-md border border-white/[0.12] overflow-hidden group shrink-0 shadow-sm">
              <img src="${HUD_STATE.baseUrl}/img/champion/${champ.image.full}" alt="${champ.name}" class="w-full h-full object-cover grayscale opacity-70 group-hover:opacity-100 transition" />
              <div class="absolute inset-0 flex items-center justify-center bg-black/40">
                <span class="w-full h-[1.5px] bg-rose-500/90 rotate-45 block"></span>
              </div>
            </button>
          `;
        }
        return `
          <button data-board-slot="ban" onclick="openDraftChampModal('ban', '${team}', ${idx})" title="Ban ${idx + 1}" class="w-7 h-7 rounded-md border border-dashed border-white/[0.09] hover:border-white/[0.24] bg-[#0e111a] text-zinc-600 hover:text-zinc-300 text-[10px] font-mono flex items-center justify-center transition shrink-0">
            ${isSandbox ? '+' : '·'}
          </button>
        `;
      };

      document.getElementById('blue-bans-container').innerHTML = d.blueBans.map((k, i) => renderBanSlot(k, 'blue', i)).join('');
      document.getElementById('red-bans-container').innerHTML = d.redBans.map((k, i) => renderBanSlot(k, 'red', i)).join('');

      const pickCtx = resolveDraftPickOrderContext();

      const renderSideSlot = (champKey, team, idx) => {
        const roleLabel = ROLES[idx];
        const isBlue = team === 'blue';
        const isMySlot = (d.userSide === team && idx === myRoleIdx);
        const isHover = Boolean((isBlue ? d.blueHover : d.redHover)?.[idx]);
        const slotMeta = (isBlue ? d.blueSlotMeta : d.redSlotMeta)?.[idx] || null;
        const orderCode = slotMeta?.slotCode || (isMySlot && !isLive2999 ? pickCtx.slotCode : '');
        const isTurnNow = Boolean(slotMeta?.turnInProgress);
        const champ = champKey ? HUD_STATE.championsByKey[champKey] : null;
        const prof = champ ? getChampTacticalProfile(champ) : null;
        const liveP = isLive2999 ? (isBlue ? HUD_STATE.currentMatch.blueTeam[idx] : HUD_STATE.currentMatch.redTeam[idx]) : null;

        const highlightClass = isMySlot
          ? (isBlue ? 'my-slot-pulse border-sky-400/50' : 'my-slot-red border-rose-400/50')
          : isTurnNow
            ? 'bg-[#171b28] border-amber-400/60 shadow-[0_0_12px_-4px_rgba(251,191,36,0.4)]'
            : isHover
              ? 'bg-[#121622] border-dashed border-amber-400/50 hover:border-amber-300'
              : 'bg-[#10131d] border-white/[0.065] hover:bg-[#161a28] hover:border-white/[0.15]';

        const statePill = isTurnNow
          ? `<span class="px-1 py-0.5 rounded bg-amber-400 text-zinc-950 text-[8px] font-mono font-extrabold shrink-0">${isMySlot ? 'VEZ' : 'PICK'}</span>`
          : isHover
            ? '<span class="px-1 py-0.5 rounded bg-amber-500/15 text-amber-300 text-[8px] font-mono font-bold shrink-0">HOV</span>'
            : isMySlot
              ? `<span class="px-1 py-0.5 rounded ${isBlue ? 'bg-sky-500/20 text-sky-300' : 'bg-rose-500/20 text-rose-300'} text-[8px] font-mono font-bold shrink-0">EU</span>`
              : '';

        if (champ) {
          return `
            <div data-board-slot="pick" onclick="openDraftChampModal('pick', '${team}', ${idx})" class="cursor-pointer rounded-xl px-2 py-1.5 border ${highlightClass} flex items-center ${isBlue ? '' : 'flex-row-reverse text-right'} gap-2 transition h-[52px] min-w-0">
              <img src="${HUD_STATE.baseUrl}/img/champion/${champ.image.full}" alt="${champ.name}" class="w-9 h-9 rounded-lg border ${isBlue ? 'border-sky-400/50' : 'border-rose-400/50'} object-cover shrink-0 shadow-sm" />
              <div class="min-w-0 flex-1">
                <div class="flex items-center ${isBlue ? 'justify-between' : 'flex-row-reverse justify-between'} gap-1">
                  <span class="font-bold text-xs text-zinc-100 truncate">${champ.name}</span>
                  ${statePill}
                </div>
                <div class="flex items-center ${isBlue ? '' : 'justify-end'} gap-1.5 mt-0.5 text-[10px] font-mono">
                  ${orderCode ? `<span class="text-zinc-400 font-semibold">${orderCode}</span>` : ''}
                  <span class="${prof.dmgType.includes('AP') ? 'text-indigo-300' : 'text-amber-300/90'}">${prof.dmgType}</span>
                  ${liveP ? `<span class="text-zinc-400 truncate">Nv.${liveP.level} ${liveP.kills}/${liveP.deaths}</span>` : ''}
                </div>
              </div>
            </div>
          `;
        }

        return `
          <div data-board-slot="pick" onclick="openDraftChampModal('pick', '${team}', ${idx})" class="cursor-pointer rounded-xl px-2 py-1.5 border ${highlightClass} flex items-center ${isBlue ? '' : 'flex-row-reverse text-right'} gap-2 transition h-[52px] min-w-0">
            <div class="w-9 h-9 rounded-lg border border-dashed ${isMySlot ? (isBlue ? 'border-sky-400/50 text-sky-300 bg-sky-500/10' : 'border-rose-400/50 text-rose-300 bg-rose-500/10') : 'border-white/[0.10] bg-[#0a0c12] text-zinc-600'} flex flex-col items-center justify-center leading-none shrink-0">
              <span class="text-[9px] font-mono font-bold">${orderCode || roleLabel}</span>
            </div>
            <div class="min-w-0 flex-1">
              <div class="flex items-center ${isBlue ? 'justify-between' : 'flex-row-reverse justify-between'} gap-1">
                <span class="text-[11px] font-semibold ${isMySlot ? 'text-zinc-100' : 'text-zinc-500'} truncate">
                  ${isMySlot ? 'Seu Pick' : (isSandbox ? 'Escolher' : 'Aguardando')}
                </span>
                ${statePill}
              </div>
              <div class="text-[9px] font-mono text-zinc-500 truncate">${isMySlot && !isLive2999 ? pickCtx.shortLabel : roleLabel}</div>
            </div>
          </div>
        `;
      };

      const faceoffContainer = document.getElementById('draft-faceoff-rows');
      if (faceoffContainer) {
        faceoffContainer.innerHTML = ROLES.map((roleLabel, idx) => {
          const bKey = d.bluePicks[idx];
          const rKey = d.redPicks[idx];
          const isMyRow = idx === myRoleIdx;
          let edgeHtml = '<span class="text-[9px] font-mono text-zinc-600">VS</span>';
          if (bKey && rKey && typeof _getCachedRole1v1Win === 'function') {
            try {
              const bWin = Math.round(_getCachedRole1v1Win(bKey, rKey, roleLabel));
              const rWin = 100 - bWin;
              if (bWin >= 52) {
                edgeHtml = `<span title="Vantagem Azul no 1v1 Nv.6 (${bWin}% vs ${rWin}%)" class="px-1 py-0.5 rounded bg-sky-500/15 text-sky-300 font-mono font-bold text-[9px] leading-none">${bWin}%</span>`;
              } else if (rWin >= 52) {
                edgeHtml = `<span title="Vantagem Vermelha no 1v1 Nv.6 (${rWin}% vs ${bWin}%)" class="px-1 py-0.5 rounded bg-rose-500/15 text-rose-300 font-mono font-bold text-[9px] leading-none">${rWin}%</span>`;
              } else {
                edgeHtml = `<span title="Rota equilibrada no 1v1 Nv.6 (50/50)" class="px-1 py-0.5 rounded bg-white/[0.05] text-zinc-300 font-mono font-bold text-[9px] leading-none">50%</span>`;
              }
            } catch (_) {}
          }

          return `
            <div class="grid grid-cols-[1fr_44px_1fr] items-center gap-1.5">
              ${renderSideSlot(bKey, 'blue', idx)}
              <div class="flex flex-col items-center justify-center gap-1 py-1 rounded-lg ${isMyRow ? 'bg-white/[0.05] border border-white/[0.10]' : 'bg-white/[0.015]'}">
                <span class="text-[9px] font-mono font-extrabold tracking-wider ${isMyRow ? 'text-zinc-100' : 'text-zinc-500'}">${roleLabel}</span>
                ${edgeHtml}
              </div>
              ${renderSideSlot(rKey, 'red', idx)}
            </div>
          `;
        }).join('');
      }

      const blueComp = analyzeTeamComposition(d.bluePicks);
      const redComp = analyzeTeamComposition(d.redPicks);

      document.getElementById('blue-draft-profile').textContent = `${blueComp.adCount} AD · ${blueComp.apCount} AP · ${blueComp.frontlineCount} Front`;
      document.getElementById('red-draft-profile').textContent = `${redComp.adCount} AD · ${redComp.apCount} AP · ${redComp.frontlineCount} Front`;

      const myComp = d.userSide === 'blue' ? blueComp : redComp;
      const enemyComp = d.userSide === 'blue' ? redComp : blueComp;
      const needs = [];

      if (myComp.apCount === 0) needs.push({ label: 'Falta Dano AP', cls: 'bg-amber-500/10 border-amber-500/30 text-amber-300' });
      if (myComp.adCount === 0) needs.push({ label: 'Falta Dano AD', cls: 'bg-amber-500/10 border-amber-500/30 text-amber-300' });
      if (myComp.frontlineCount === 0) needs.push({ label: 'Sem Frontline', cls: 'bg-rose-500/10 border-rose-500/30 text-rose-300' });
      if (myComp.engageCount === 0) needs.push({ label: 'Sem Engage', cls: 'bg-white/[0.04] border-white/[0.10] text-zinc-300' });
      if (enemyComp.frontlineCount >= 2) needs.push({ label: 'Pede Anti-Tank', cls: 'bg-sky-500/10 border-sky-500/30 text-sky-300' });
      if (needs.length === 0) needs.push({ label: 'Comp Equilibrada', cls: 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300' });

      document.getElementById('team-needs-list').innerHTML = needs.map(n =>
        `<li class="px-2 py-0.5 rounded-md border text-[10px] font-mono font-medium ${n.cls}">${n.label}</li>`
      ).join('');
    }

