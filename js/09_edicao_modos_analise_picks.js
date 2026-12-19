    /**
     * ============================================================================
     * MODAL DE EDIÇÃO RÁPIDA DE ITENS AO VIVO (FASE 2)
     * ============================================================================
     */
    function openLiveItemModal(team, playerIndex, itemSlot) {
      HUD_STATE.editingItemTarget = { team, playerIndex, itemSlot };
      const player = team === 'blue'
        ? HUD_STATE.currentMatch.blueTeam[playerIndex]
        : HUD_STATE.currentMatch.redTeam[playerIndex];

      const champ = HUD_STATE.championsByKey[player.champKey];
      const isQuestBootSlot = player.assignedRole === 'ADC' && itemSlot === 6;
      document.getElementById('item-modal-player-title').textContent = isQuestBootSlot
        ? `Slot 7 (Quest Botas ADC) • ${champ ? champ.name : player.champKey}`
        : `Equipar Item em ${champ ? champ.name : player.champKey} (Slot ${itemSlot + 1})`;
      document.getElementById('live-item-search').value = '';
      renderLiveItemGrid();
      document.getElementById('live-item-modal').classList.remove('hidden');
      document.getElementById('live-item-search').focus();
    }

    function closeLiveItemModal() {
      document.getElementById('live-item-modal').classList.add('hidden');
    }

    function renderLiveItemGrid() {
      const q = document.getElementById('live-item-search').value.toLowerCase().trim();
      const grid = document.getElementById('live-item-grid');
      const target = HUD_STATE.editingItemTarget;
      const player = target
        ? (target.team === 'blue' ? HUD_STATE.currentMatch.blueTeam[target.playerIndex] : HUD_STATE.currentMatch.redTeam[target.playerIndex])
        : null;
      const isQuestBootSlot = player && player.assignedRole === 'ADC' && target.itemSlot === 6;

      const items = Object.entries(HUD_STATE.itemsById)
        .filter(([id, it]) => {
          if (TRINKET_IDS.has(id) || it.gold.total < 300) return false;
          if (isQuestBootSlot && !q) return (it.tags || []).includes('Boots');
          return it.name.toLowerCase().includes(q);
        })
        .sort((a, b) => b[1].gold.total - a[1].gold.total)
        .slice(0, 60);

      grid.innerHTML = items.map(([id, it]) => `
        <button onclick="assignItemToPlayer('${id}')" class="bg-[#15171e] hover:bg-[#1c1f29] border border-white/[0.07] hover:border-sky-400/50 rounded-lg p-2 flex items-center gap-2.5 text-left transition">
          <img src="${HUD_STATE.baseUrl}/img/item/${it.image.full}" alt="${it.name}" loading="lazy" class="w-8 h-8 rounded border border-white/[0.12] shrink-0" />
          <div class="min-w-0">
            <div class="text-xs font-semibold text-zinc-100 truncate">${it.name}</div>
            <div class="text-[10px] font-mono text-zinc-400">${it.gold.total}g</div>
          </div>
        </button>
      `).join('');
    }

    function assignItemToPlayer(itemId) {
      const target = HUD_STATE.editingItemTarget;
      closeLiveItemModal();
      if (!target) return;

      const list = target.team === 'blue' ? HUD_STATE.currentMatch.blueTeam : HUD_STATE.currentMatch.redTeam;
      if (list[target.playerIndex]) {
        list[target.playerIndex].items[target.itemSlot] = itemId;
        recalculateLiveMatch();
      }
    }

    /* ===================== PATCH v2 ===================== */
    const _HEALERS = HEALER_CHAMPS; // derivado do kit (.bin): cura própria/aliada, vampirismo de habilidade, cura de passiva
    const _nm2 = k => HUD_STATE.championsByKey[k]?.name || k;
    const _img2 = k => { const c = HUD_STATE.championsByKey[k]; return c ? `<img src="${HUD_STATE.baseUrl}/img/champion/${c.image.full}" class="w-9 h-9 rounded-lg border border-white/[0.10] shrink-0" alt="${c.name}">` : ''; };

    // --- Personalização por composição (aliada + inimiga) ---
    function compPersonalize(champ, prof, ev, allyPicks, enemyPicks) {
      const A = analyzeTeamComposition(allyPicks), E = analyzeTeamComposition(enemyPicks);
      const eTags = enemyPicks.flatMap(k => HUD_STATE.championsByKey[k]?.tags || []);
      const aN = allyPicks.length, eN = enemyPicks.length, isAP = prof.dmgType.includes('AP');
      let d = 0; const r = [], b = [];
      if (aN >= 2 && A.apCount === 0) { if (isAP) { d += 9; r.push('Seu time <strong>não tem dano mágico</strong>: este pick equilibra o dano (AP) e impede o inimigo de stackar só armadura.'); } else { d -= 5; r.push('Seu time já não tem AP e este pick também é físico: o inimigo vai stackar armadura.'); } }
      if (aN >= 2 && A.adCount === 0) { if (!isAP) { d += 9; r.push('Seu time <strong>não tem dano físico</strong>: este pick equilibra o dano (AD).'); } else { d -= 5; r.push('Seu time já é todo mágico e este pick também: o inimigo vai stackar RM.'); } }
      if (aN >= 3 && A.adCount >= 3 && !isAP) { d -= 6; r.push(`Seu time já tem ${A.adCount} campeões físicos: mais um AD facilita a vida do inimigo com armadura.`); }
      if (aN >= 3 && A.apCount >= 3 && isAP) { d -= 6; r.push(`Seu time já tem ${A.apCount} campeões AP: mais um mago facilita o inimigo com RM.`); }
      if (aN >= 3 && A.frontlineCount === 0) { if (prof.isFrontline) { d += 8; r.push('Seu time <strong>não tem linha de frente</strong>: este pick resolve.'); } else { d -= 4; r.push('Seu time está sem frontline e este pick não ajuda nisso.'); } }
      if (aN >= 3 && A.engageCount === 0 && prof.isEngage) { d += 6; r.push('Seu time <strong>não tem engage</strong>: este pick abre as lutas.'); }
      const squishy = eTags.filter(t => t === 'Marksman' || t === 'Mage').length, assassins = eTags.filter(t => t === 'Assassin').length;
      if (squishy >= 3 && (prof.isEngage || champ.tags.includes('Assassin'))) { d += 5; r.push(`Inimigo com ${squishy} alvos frágeis: pick de dive/engage pune.`); }
      if (assassins >= 2 && (prof.isFrontline || DISENGAGE_PEEL_CHAMPS.has(champ.id))) { d += 4; r.push(`Inimigo com ${assassins} assassinos: pick resistente/peel protege seu time.`); }
      if (E.engageCount >= 2 && DISENGAGE_PEEL_CHAMPS.has(champ.id)) { d += 5; r.push('Inimigo com muito engage: seu peel/disengage vale muito.'); }
      if (E.frontlineCount >= 3 && prof.isAntiTank) { d += 5; r.push('Inimigo com 3+ tanques: dano %HP/anti-tank é prioridade.'); }
      if (eN >= 3) {
        const tot = E.adCount + E.apCount, adPct = Math.round(E.adCount / Math.max(1, tot) * 100);
        if (adPct >= 70) b.push(`inimigo ${adPct}% físico → <strong>Armadura</strong> primeiro`);
        else if (adPct <= 40) b.push(`inimigo ${100 - adPct}% mágico → <strong>Resistência Mágica</strong> primeiro`);
        const heal = enemyPicks.filter(k => _HEALERS.has(k));
        if (heal.length >= 2) b.push(`cura/sustain inimigo (${heal.map(_nm2).join(', ')}) → <strong>Feridas Dolorosas</strong>`);
        if (assassins >= 2 && !isAP) b.push('assassinos inimigos → item de proteção (Ampulheta/Mantícora conforme o dano)');
      }
      if (b.length) r.push('Build para esta composição: ' + b.join('; ') + '.');
      return { delta: d, reasons: r, build: b };
    }

    // --- Bans ideais por pick (calculados em lotes para não travar a tela) ---
    const _wk = (m, k, role) => 'm|' + m + '|' + k + '|' + role;
    function _banPool(my, role) {
      const d = HUD_STATE.draft, taken = new Set([...d.blueBans, ...d.redBans, ...d.bluePicks, ...d.redPicks].filter(Boolean));
      return (ROLE_POOLS[role] || []).filter(k => HUD_STATE.championsByKey[k] && k !== my && !taken.has(k));
    }
    // Vitória do inimigo `k` contra o seu `my` no Nv.6 (runas padrão do arquétipo). Calculado uma vez e guardado.
    function _banPairVal(my, k, role) {
      const key = _wk(my, k, role);
      if (_banCache[key] === undefined) {
        try { const a = _mkSim(my, role, 6), e = _mkSim(k, role, 6); _banCache[key] = evaluateLaneMatchup1v1(a, e, evaluatePlayerPower(a, 6), evaluatePlayerPower(e, 6)).redLaneProb; }
        catch (_) { _banCache[key] = 0; }
      }
      return _banCache[key];
    }
    function counterBansFor(my, role) {
      const pool = _banPool(my, role), missing = pool.filter(k => _banCache[_wk(my, k, role)] === undefined);
      if (missing.length) {
        // Você pediu: sobe para a frente da fila (prioridade 0) e a tela é redesenhada quando terminar.
        missing.forEach(k => Precalc.enqueue('banpair|' + my + '|' + k + '|' + role, Precalc.T_NOW, () => { _banPairVal(my, k, role); Precalc.refreshBansUi(); }, 'ban ' + my + ' × ' + k));
      }
      const list = pool.filter(k => _banCache[_wk(my, k, role)] !== undefined).map(k => ({ k, win: _banCache[_wk(my, k, role)] })).sort((a, b) => b.win - a.win).slice(0, 3);
      return { list, done: !missing.length };
    }

    function setCustomPick(v) {
      const q = String(v || '').trim().toLowerCase();
      if (!q) {
        HUD_STATE.customPickKey = null;
        HUD_STATE.previewGamePlanChampKey = null;
      } else {
        const c = Object.values(HUD_STATE.championsByKey).find(c => c.name.toLowerCase() === q || c.id.toLowerCase() === q);
        if (!c) return;
        ensureChampBinsLoaded([c.id]);
        HUD_STATE.customPickKey = c.id;
        HUD_STATE.previewGamePlanChampKey = c.id;
        setAoVivoSubMode('pick', true);
      }
      recalculateDraftOracle();
    }

    function renderPickAdvisor(scored, enemyLaner) {
      HUD_STATE._lastScored = scored; HUD_STATE._lastEnemy = enemyLaner;
      const host = document.getElementById('pick-advisor-body'); if (!host || !scored || !scored.length) return;
      const clr = document.getElementById('btn-clear-analysis'); if (clr) clr.classList.toggle('hidden', !HUD_STATE.customPickKey);
      const d = HUD_STATE.draft, role = d.userRole, mine = (d.userSide === 'blue' ? d.bluePicks : d.redPicks)[ROLES.indexOf(role)];
      const custom = HUD_STATE.customPickKey;
      const ref = (custom && scored.find(x => x.champ.id === custom))
        || (mine && scored.find(x => x.champ.id === mine))
        || scored[0];

      let warnBanner = '';
      if (custom && !scored.find(x => x.champ.id === custom)) {
        warnBanner = `<div class="bg-amber-500/10 border border-amber-500/30 rounded-lg px-3 py-2 text-xs text-amber-300">${_nm2(custom)} já foi banido ou escolhido no draft.</div>`;
      }

      const safeName = ref.champ.name.replace(/'/g, "\\'");
      const spells = [ref.recPreset.spell1, ref.recPreset.spell2].map(s => SPELL_DATA[s]?.name || s).join(' + ');
      const runesRows = (ref.topRunes || []).map((r, i) => {
        const rObj = HUD_STATE.runesById[r.keystoneId];
        const rIcon = rObj ? getOracleRuneIconUrl(rObj.icon) : '';
        return `
          <div title="${escAttr(r.shineNote || '')}" class="oracle-subcard border ${i === 0 ? 'border-emerald-400/40 bg-emerald-500/[0.04]' : 'border-white/[0.06]'} rounded-xl px-3 py-2 flex items-center justify-between gap-2.5">
            <div class="flex items-center gap-2.5 min-w-0">
              ${rIcon ? `<img src="${rIcon}" class="w-7 h-7 shrink-0" />` : ''}
              <div class="min-w-0">
                <div class="flex items-center gap-1.5">
                  ${i === 0 ? '<span class="px-1 py-0.5 rounded bg-emerald-500/20 text-emerald-300 font-mono font-bold text-[9px]">#1</span>' : `<span class="font-mono text-[10px] text-zinc-500">#${i + 1}</span>`}
                  <span class="text-xs font-bold text-zinc-100 truncate">${r.meta.name}</span>
                  <span class="text-[11px] font-mono font-bold text-emerald-400">+${r.score.toFixed(1)}%</span>
                </div>
                <div class="text-[10px] text-zinc-400 truncate mt-0.5">${r.shineNote || ''}</div>
              </div>
            </div>
            <button onclick="exportRunePageToLcu(${r.keystoneId}, '${safeName}')" class="px-2.5 py-1.5 rounded-lg ${i === 0 ? 'bg-sky-500/20 hover:bg-sky-500/30 border-sky-400/45 text-sky-200' : 'bg-white/[0.04] hover:bg-white/[0.10] border-white/[0.08] text-zinc-300'} border text-[10px] font-semibold shrink-0 transition">
              Enviar
            </button>
          </div>
        `;
      }).join('');

      const buildRow = (ref.compBuild && ref.compBuild.length)
        ? `<div class="pt-2 border-t border-white/[0.06] flex flex-wrap gap-1.5">${ref.compBuild.map(b => `<span class="px-2 py-0.5 rounded-md bg-[#090b10] border border-white/[0.07] text-[10px] text-zinc-300">${b}</span>`).join('')}</div>`
        : '';

      host.innerHTML = `
        ${warnBanner}
        <div class="oracle-card rounded-xl p-3.5 space-y-2.5">
          <div class="flex items-center justify-between gap-2">
            <div>
              <span class="text-[11px] font-mono font-bold uppercase tracking-wider text-zinc-200">Runas Calculadas • ${ref.champ.name}</span>
              <div class="text-[10px] font-mono text-zinc-500">Feitiços sugeridos: ${spells}</div>
            </div>
            <span class="px-2 py-0.5 rounded-md bg-sky-500/10 border border-sky-400/25 text-[10px] font-mono font-semibold text-sky-300">1-Click LoL</span>
          </div>
          <div class="space-y-1.5">
            ${runesRows}
          </div>
          ${buildRow}
        </div>
        ${buildDeepAnalysisHtml(ref, scored)}
      `;
    }

    // ===== ANÁLISE DETALHADA DO CAMPEÃO (fases, matchups, inimigos conhecidos, quando pegar/evitar) =====
    function buildDeepAnalysisHtml(ref, scored) {
      try {
        const d = HUD_STATE.draft, role = d.userRole, key = ref.champ.id;
        const taken = new Set([...d.blueBans, ...d.redBans, ...d.bluePicks, ...d.redPicks].filter(Boolean));
        const bannedSet = new Set([...d.blueBans, ...d.redBans].filter(Boolean));
        const enemyPicks = (d.userSide === 'blue' ? d.redPicks : d.bluePicks);
        const icon = k => `<img src="${HUD_STATE.baseUrl}/img/champion/${HUD_STATE.championsByKey[k].image.full}" class="w-4 h-4 rounded object-cover shrink-0" alt="">`;
        const chip = (k, win, good) => `<button type="button" onclick="setCustomPick('${k}')" title="Clique para inspecionar ${_nm2(k)}" class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-[#090b10] hover:border-sky-400/40 border border-white/[0.07] text-[10px] transition">${icon(k)}<span class="text-zinc-200 font-medium">${_nm2(k)}</span><span class="font-mono font-bold ${good ? 'text-emerald-400' : 'text-rose-400'}">${Math.round(win)}%</span></button>`;

        // 1) Fases do jogo compactas
        const phNames = Object.keys(PHASE_DEFS), mode = ref.phaseMode;
        const phCols = ref.phases ? `<div class="grid grid-cols-3 gap-1.5">${phNames.map(ph => {
          const p = ref.phases[ph], r = ref.phaseRating ? ref.phaseRating[ph] : null, peak = ref.bestPhase === ph;
          const col = r >= 58 ? 'bg-emerald-400' : r >= 48 ? 'bg-sky-400' : 'bg-rose-400';
          return `<div class="oracle-subcard rounded-lg p-2 space-y-1">
            <div class="flex items-center justify-between text-[10px] font-mono">
              <span class="${peak ? 'text-amber-300 font-bold' : 'text-zinc-400'}">${PHASE_DEFS[ph].short}${peak ? ' ★' : ''}</span>
              <span class="font-bold text-zinc-100">${r}${mode === 'duel' ? '%' : ''}</span>
            </div>
            <div class="w-full h-1 bg-zinc-800 rounded-full overflow-hidden"><div style="width:${Math.min(100, r)}%" class="h-full ${col}"></div></div>
            <div class="text-[9px] font-mono text-zinc-500 truncate">${Math.round(p.dps)} DPS · ${Math.round(p.ehp)} EHP</div>
          </div>`;
        }).join('')}</div>` : '';

        // 2) Matchups da rota contra a pool aberta
        const openPool = (ROLE_POOLS[role] || []).filter(k => HUD_STATE.championsByKey[k] && k !== key && !taken.has(k));
        const duels = openPool.map(k => ({ k, win: _getCachedRole1v1Win(key, k, role) })).sort((a, b) => b.win - a.win);
        const wins = duels.slice(0, 5), losses = duels.slice().reverse().slice(0, 5).filter(x => x.win < 50);
        const removed = (ROLE_POOLS[role] || []).filter(k => bannedSet.has(k) && k !== key).map(k => ({ k, win: _getCachedRole1v1Win(key, k, role) })).filter(x => x.win <= 46).sort((a, b) => a.win - b.win).slice(0, 4);

        // 3) Contra os inimigos que já apareceram
        const knownEnemies = enemyPicks.map((k, i) => ({ k, i })).filter(x => x.k && HUD_STATE.championsByKey[x.k]);
        const vsEnemies = knownEnemies.map(x => ({ k: x.k, role: ROLES[x.i], win: _getCachedRole1v1Win(key, x.k, role) }));

        // 4) Quando pegar / quando evitar (sob demanda em gaveta limpa)
        const ex = ref.explain || {}, L = ex.lane, F = ref.facts || {};
        const pegar = [], evitar = [];
        if (ref.phases && ref.bestPhase) pegar.push(`seu plano é ${ref.bestPhase === 'late' ? 'escalar p/ o late' : ref.bestPhase === 'early' ? 'pressionar cedo' : 'dominar o mid game'} (pico: ${PHASE_DEFS[ref.bestPhase].short})`);
        if (wins.length && wins[0].win >= 58) pegar.push(`a rota inimiga mostrar ${wins.slice(0, 3).map(x => _nm2(x.k)).join(', ')} (${Math.round(wins[0].win)}%+ win)`);
        if (F.ccSec >= 1.2) pegar.push(`seu time precisa de CC (${F.ccSec}s no kit)`);
        if (F.front) pegar.push('faltar linha de frente na comp');
        if (F.flexRoles && F.flexRoles.length >= 2) pegar.push(`flex pick (${F.flexRoles.join('/')})`);
        if (losses.length && losses[0].win <= 42) evitar.push(`o inimigo puder responder com ${losses.slice(0, 3).map(x => _nm2(x.k)).join(', ')} (${Math.round(losses[0].win)}% win)`);
        if (L && L.mode === 'blind' && L.exp >= 3) evitar.push(`blind cedo com ${L.exp} picks inimigos abertos (pior cenário: ${L.worst3Avg}%)`);
        if (ref.phases && ref.bestPhase === 'late' && ref.phaseRating.early < 45) evitar.push('time precisa de pressão early imediata');
        if (ref.phases && ref.bestPhase === 'early' && ref.phaseRating.late < 45) evitar.push('partida tende a estender p/ 3+ itens');
        if (F.ehp && F.ehp < 1420 && !F.front && !F.peel && F.ccSec < 0.8) evitar.push('inimigo com hard engage e seu time sem peel');
        const li = arr => arr.length ? `<ul class="space-y-1 list-disc pl-4">${arr.map(t => `<li>${t}</li>`).join('')}</ul>` : '<div class="text-zinc-500">Sem restrições críticas</div>';

        return `
        <div class="oracle-card rounded-xl p-3.5 space-y-2.5">
          <div class="flex items-center justify-between gap-2">
            <span class="text-[11px] font-mono font-bold uppercase tracking-wider text-zinc-200">Radar de Matchups • ${ref.champ.name}</span>
            <span class="text-[10px] font-mono text-zinc-500">${F.range ? `Rng ${F.range} · MS ${F.ms}` : ''}</span>
          </div>
          ${phCols}
          <div class="space-y-1.5 pt-0.5">
            <div class="text-[10px] font-mono font-bold uppercase tracking-wider text-emerald-400">Vantagem na Rota (${role})</div>
            <div class="flex flex-wrap gap-1">${wins.map(x => chip(x.k, x.win, true)).join('') || '<span class="text-[11px] text-zinc-500">—</span>'}</div>
            <div class="text-[10px] font-mono font-bold uppercase tracking-wider text-rose-400 pt-1">Counters Abertos</div>
            <div class="flex flex-wrap gap-1">${losses.map(x => chip(x.k, x.win, false)).join('') || '<span class="text-[11px] text-zinc-500">Sem counter direto aberto</span>'}</div>
            ${removed.length ? `<div class="text-[10px] text-zinc-500">Counters já banidos: ${removed.map(x => `${_nm2(x.k)} (${Math.round(x.win)}%)`).join(', ')}</div>` : ''}
          </div>
          ${vsEnemies.length ? `<div class="space-y-1 pt-1 border-t border-white/[0.06]"><div class="text-[10px] font-mono font-bold uppercase tracking-wider text-zinc-400">1v1 vs Inimigos Revelados</div><div class="flex flex-wrap gap-1">${vsEnemies.map(x => chip(x.k, x.win, x.win >= 50)).join('')}</div></div>` : ''}
          <details class="group bg-black/25 border border-white/[0.05] rounded-lg px-2.5 py-1.5 text-[11px]">
            <summary class="cursor-pointer select-none text-zinc-300 hover:text-white flex items-center justify-between text-[10px] font-mono font-semibold">
              <span>Quando escolher vs Quando evitar</span>
              <span class="text-zinc-500 group-open:rotate-180 transition-transform">▾</span>
            </summary>
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2 mt-1.5 border-t border-white/[0.05] text-[11px] text-zinc-300 leading-snug">
              <div><div class="font-semibold text-emerald-300 mb-1">Pegue quando</div>${li(pegar)}</div>
              <div><div class="font-semibold text-rose-300 mb-1">Evite quando</div>${li(evitar)}</div>
            </div>
          </details>
        </div>`;
      } catch (e) {
        console.warn('Análise detalhada falhou:', e);
        return '';
      }
    }

    // --- Rastreio automático de stacks (Cho'Gath R / Bel'Veth Lavender) via eventos da partida ---
    HUD_STATE.stackStore = {}; HUD_STATE.liveTrack = null;
    // EXCEÇÃO DOCUMENTADA: estimativas de stacks ao vivo por campeão. A Live Client API não expõe stacks de outros jogadores nem a taxa de ganho por evento, então isto é heurística de telemetria, não cálculo de combate.
    // Regras de stack por campeão (kit atual, Patch 26.x). Entradas vêm da API 2999: CS, abates, assistências, épicos, tempo, nível.
    // A API não expõe stacks de outros jogadores, então o resultado é estimativa (ex.: parte do CS que foi last-hit com a habilidade).
    const STACK_RULES = {
      Chogath:     { conf: 'média', f: x => { const casts = x.lvl >= 6 ? Math.max(0, Math.floor((x.t - 360) / 110)) : 0, r = Math.round(x.k * 0.55); return r + Math.min(6, Math.max(0, casts - r)); }, eff: (n, l) => `${n} stacks de Feast = +${n * (l >= 16 ? 160 : l >= 11 ? 120 : 80)} de vida` },
      Nasus:       { conf: 'média', f: x => 0.55 * x.cs * 4.4 + x.k * 5, eff: n => `${n} stacks de Q = +${n} de dano no Q` },
      Veigar:      { conf: 'média', f: x => 0.65 * x.cs * 1.25 + (x.k + x.a) * 6 + x.min * 0.5, eff: n => `${n} stacks = +${n} AP permanente` },
      Smolder:     { conf: 'média', f: x => 0.6 * x.cs + (x.k + x.a) * 5 + x.min * 1.2, eff: n => `${n} stacks de Dragão${n >= 225 ? ' (execução liberada)' : ''}` },
      Sion:        { conf: 'média', f: x => 0.85 * x.cs * 4.5 + (x.k + x.a + x.epics) * 15, eff: n => `+${n} de vida máxima permanente` },
      Senna:       { conf: 'baixa', f: x => x.min * 3.2 + (x.k + x.a) * 1.5, eff: n => `${n} almas = +${Math.round(n * 0.75)} AD, +${Math.floor(n / 20) * 20} de alcance` },
      Swain:       { conf: 'baixa', f: x => x.min * 1.4 + (x.k + x.a) * 2, eff: n => `${n} fragmentos = +${n * 12} de vida` },
      AurelionSol: { conf: 'baixa', f: x => x.min * 7 + (x.k + x.a) * 5, eff: n => `${n} de poeira estelar` },
      Kindred:     { conf: 'baixa', f: x => x.min * 0.22 + (x.k + x.a) * 0.35, eff: n => `${n} marcas${n >= 4 ? ` (+${75 + Math.floor((n - 4) / 3) * 25} de alcance)` : ''}` }
    };
    function _computeTracks(data) {
      const t = data.gameData?.gameTime || 0, ev = data.events?.Events || [], out = {};
      (data.allPlayers || []).forEach(p => {
        const raw = (p.rawChampionName || '').replace('game_character_displayname_', '');
        const ck = (findChampByKey(raw) || findChampByKey(p.championName) || {}).id;
        if (ck !== 'Belveth' && !STACK_RULES[ck]) return;
        const names = [p.riotId, p.summonerName, p.riotIdGameName].filter(Boolean), me = n => names.includes(n);
        const k = ev.filter(e => e.EventName === 'ChampionKill' && me(e.KillerName)).length;
        const a = ev.filter(e => e.EventName === 'ChampionKill' && (e.Assisters || []).some(me)).length;
        const epics = ev.filter(e => ['DragonKill', 'BaronKill', 'HeraldKill'].includes(e.EventName) && me(e.KillerName)).length;
        const cs = p.scores?.creepScore || 0, key = p.riotId || p.summonerName;
        const x = { t, min: t / 60, k, a, epics, cs, lvl: p.level || 1 };
        const base = `${k} abates, ${a} assist., ${cs} CS, ${Math.floor(x.min)} min`;
        if (ck === 'Belveth') {
          const jg = mapPositionLabel(p.position) === 'JNG', large = Math.round(cs * (jg ? 0.30 : 0.02));
          out[key] = { champ: ck, lavender: (k + a) * 2 + epics * 2 + large, conf: 'média', detail: `${k + a} abates/assist ×2 + ${epics} épicos ×2 + ~${large} monstros grandes` };
        } else out[key] = { champ: ck, stacks: Math.max(0, Math.round(STACK_RULES[ck].f(x))), conf: STACK_RULES[ck].conf, detail: base };
      });
      return out;
    }
    const _origFetch = window.fetch.bind(window);
    window.fetch = async function (...a) {
      const res = await _origFetch(...a);
      try {
        const u = String((a[0] && a[0].url) || a[0]);
        if (u.includes('liveclientdata/allgamedata') || u.includes('/api/liveclient')) {
          res.clone().json().then(j => {
            const data = j && j.data && j.data.allPlayers ? j.data : j;
            if (!data || !data.allPlayers) return;
            const sg = () => JSON.stringify([HUD_STATE.liveTrack, HUD_STATE.selfStats && [HUD_STATE.selfStats.stats.maxHealth, HUD_STATE.selfStats.stats.abilityPower, HUD_STATE.selfStats.stats.attackDamage].map(Math.round)]);
            const sig0 = sg();
            HUD_STATE.liveTrack = _computeTracks(data);
            if (data.activePlayer && data.activePlayer.championStats) HUD_STATE.selfStats = { stats: data.activePlayer.championStats };
            if (sg() !== sig0) {
              if (HUD_STATE.activePhase === 'live') recalculateLiveMatch();
              else { try { renderLiveHome(); renderDraftBoard(); } catch (_) {} }
            }
          }).catch(() => {});
        }
      } catch (_) {}
      return res;
    };
    // Stacks EXATOS: derivados de um stat real (vida/AP/AD). Seu campeão: lido da API 2999 automaticamente.
    // Outros jogadores: você lê o stat no jogo (clique no campeão) e o programa calibra; depois só soma o crescimento estimado.
    HUD_STATE.calib = {}; HUD_STATE.selfStats = null;
    const STAT_STACKS = {
      Chogath: { k: 'hp', per: l => l >= 16 ? 160 : l >= 11 ? 120 : 80, lbl: 'Vida máxima' },
      Sion:    { k: 'hp', per: () => 1, lbl: 'Vida máxima' },
      Swain:   { k: 'hp', per: () => 12, lbl: 'Vida máxima' },
      Veigar:  { k: 'ap', per: () => 1, lbl: 'AP total' },
      Senna:   { k: 'ad', per: () => 0.75, lbl: 'AD total' }
    };
    function statStacks(p, value) {
      const d = STAT_STACKS[p.champKey]; if (!d || !(value > 0)) return null;
      const ev0 = evaluatePlayerPower({ ...p, customStacks: 0, autoStacks: null, lavender: null });
      const exp = d.k === 'hp' ? ev0.totalHp : d.k === 'ap' ? ev0.totalAp : ev0.totalAd;
      let diff = value - exp; if (d.k === 'ap' && (p.items || []).includes('3089')) diff /= 1.3;
      return Math.max(0, Math.round(diff / d.per(p.level || 1)));
    }
    function applyTrackedStacks() {
      const m = HUD_STATE.currentMatch; if (!m || m.source !== 'LIVE CLIENT 2999') return;
      const tr = HUD_STATE.liveTrack || {}, cal = HUD_STATE.calib || (HUD_STATE.calib = {}), self = HUD_STATE.selfStats;
      [...m.blueTeam, ...m.redTeam].forEach(p => {
        if (!p) return;
        const t = tr[p.summonerName], saved = HUD_STATE.stackStore[p.summonerName];
        if (!p._tracked) { if (p.customStacks == null && saved != null) p.customStacks = saved; p._tracked = true; }
        p.autoStacks = t && t.stacks != null ? t.stacks : null;
        p.lavender = t && t.lavender != null ? t.lavender : null;
        p.trackDetail = t ? t.detail : null; p.exactSrc = null;
        const c = cal[p.summonerName];
        if (c && t) {
          const cur = t.stacks != null ? t.stacks : t.lavender, add = Math.max(0, (cur || 0) - c.est0);
          if (c.kind === 'lav') p.lavender = c.n + add; else p.autoStacks = c.n + add;
          p.exactSrc = 'calibrado';
        }
        const d = STAT_STACKS[p.champKey];
        if (p.isMe && self && d && p.customStacks == null) {
          const st = self.stats, n = statStacks(p, d.k === 'hp' ? st.maxHealth : d.k === 'ap' ? st.abilityPower : st.attackDamage);
          if (n != null) { p.autoStacks = n; p.exactSrc = 'exato'; }
        }
      });
    }
    function calibrateStacks(side, idx) {
      const m = HUD_STATE.currentMatch, p = (side === 'blue' ? m.blueTeam : m.redTeam)[idx]; if (!p) return;
      const tr = (HUD_STATE.liveTrack || {})[p.summonerName] || {}, d = STAT_STACKS[p.champKey]; let n = null, kind = 'st', r;
      if (p.champKey === 'Belveth') { r = prompt("Stacks de Lavender do Bel'Veth (número mostrado abaixo da barra de vida dele):"); if (r === null) return; n = Math.round(Number(r)); kind = 'lav'; }
      else if (d) { r = prompt(`${d.lbl} atual de ${_nm2(p.champKey)} — clique nele no jogo e leia no painel de stats:`); if (r === null) return; n = statStacks(p, Number(r)); }
      else { r = prompt(`Stacks exatos de ${_nm2(p.champKey)}:`); if (r === null) return; n = Math.round(Number(r)); }
      if (n == null || isNaN(n)) return;
      HUD_STATE.calib[p.summonerName] = { n, kind, est0: kind === 'lav' ? (tr.lavender || 0) : (tr.stacks || 0) };
      if (HUD_STATE.activePhase === 'live') recalculateLiveMatch();
      else { try { applyTrackedStacks(); renderLiveHome(); renderDraftBoard(); recalculateDraftOracle(); } catch (_) {} }
    }
    ['cyclePlayerStacks', 'promptPlayerStacks'].forEach(fn => {
      const o = window[fn];
      window[fn] = function (team, idx) {
        const p = (team === 'blue' ? HUD_STATE.currentMatch.blueTeam : HUD_STATE.currentMatch.redTeam)[idx];
        const r = o.apply(this, arguments);
        if (p) { if (p.customStacks == null) delete HUD_STATE.stackStore[p.summonerName]; else HUD_STATE.stackStore[p.summonerName] = p.customStacks; }
        return r;
      };
    });
    function buildLiveStackRowsHtml() {
      const m = HUD_STATE.currentMatch, rows = [];
      if (m && m.source === 'LIVE CLIENT 2999') [['blue', m.blueTeam], ['red', m.redTeam]].forEach(([side, team]) => team.forEach((p, i) => {
        if (!p || (p.autoStacks == null && p.lavender == null)) return;
        const ch = p.champKey, manual = p.customStacks != null, tr = (HUD_STATE.liveTrack || {})[p.summonerName] || {};
        const n = manual ? p.customStacks : p.autoStacks;
        const eff = ch === 'Belveth'
          ? `${p.lavender} Lavender (+${(p.lavender * (0.28 + 0.82 * Math.min(1, (p.level - 1) / 17))).toFixed(0)}% AS)`
          : STACK_RULES[ch].eff(n, p.level);
        const src = manual ? ['Manual', 'text-amber-300'] : p.exactSrc === 'exato' ? ['Exato (2999)', 'text-emerald-400'] : p.exactSrc === 'calibrado' ? ['Calibrado', 'text-emerald-400'] : [`Est. (${tr.conf || '—'})`, 'text-zinc-500'];
        const btn = p.isMe && p.exactSrc === 'exato' ? '' : `<button onclick="calibrateStacks('${side}',${i})" class="px-1.5 py-0.5 rounded bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.10] text-zinc-200 text-[9px] font-mono font-bold ml-auto">Calibrar</button>`;
        rows.push(`<div class="flex items-center gap-2 bg-[#0c0d12] border ${side === 'blue' ? 'border-sky-400/25' : 'border-rose-400/25'} rounded-lg px-2 py-1 text-[10px]">${_img2(ch).replace('w-9 h-9', 'w-6 h-6')}<div class="min-w-0"><div class="font-bold ${side === 'blue' ? 'text-sky-400' : 'text-rose-400'}">${_nm2(ch)} <span class="font-mono ${src[1]}">• ${src[0]}</span></div><div class="text-zinc-300 truncate">${eff}</div></div>${btn}</div>`);
      }));
      return rows;
    }
    function renderStackTracker() {
      const el = document.getElementById('stack-tracker-section'); if (!el) return;
      const rows = buildLiveStackRowsHtml();
      el.classList.toggle('hidden', !rows.length);
      if (rows.length) el.innerHTML = `<div class="text-[10px] font-mono font-bold uppercase tracking-wider text-zinc-400">Stacks Ao Vivo</div><div class="space-y-1.5">${rows.join('')}</div>`;
    }
    registerOracleHook('recalculateLiveMatch', 'before', applyTrackedStacks);
    registerOracleHook('recalculateLiveMatch', 'after', renderStackTracker);

    // --- Reset automático: fim de partida / novo Champion Select ---
    function resetOracleForNewMatch(msg) {
      const d = HUD_STATE.draft, e5 = () => [null, null, null, null, null];
      Object.assign(d, {
        roleManualOverride: false,
        sideManualOverride: false,
        pickOrderManual: 0,
        lcuDetectedRole: null,
        lcuDetectedSide: null,
        lcuHasDraftOrder: false,
        lcuSlotCode: null,
        lcuTeamPickOrder: null,
        lcuGlobalPickOrder: null,
        lcuTurnInProgress: false,
        lcuEnemiesAfterMe: null,
        blueSlotMeta: e5(),
        redSlotMeta: e5(),
        blueBans: e5(),
        redBans: e5(),
        bluePicks: e5(),
        redPicks: e5(),
        blueHover: [false, false, false, false, false],
        redHover: [false, false, false, false, false]
      });
      HUD_STATE.currentMatch = { source: 'SANDBOX', gameMode: 'Simulação Tática 5v5', gameLengthSec: 0, blueTeam: [], redTeam: [] };
      Object.assign(HUD_STATE, { lastLcuSnapshot: '', lastLive2999Snapshot: '', previewGamePlanChampKey: null, manualMyPick: null, customPickKey: null, liveTrack: null, stackStore: {}, calib: {}, selfStats: null, _draftWasFull: false, lastBestPickKey: null, aoVivoManualOverride: false, _lastChameleonPhase: null });
      _tfAutoKey = null; _tfAutoRes = null;
      switchAppPhase('draft', true);
      updateContextChipUI();
      renderDraftBoard(); recalculateDraftOracle(); renderLiveHome(); updateTopHudMeta(); renderStackTracker(); syncChameleonMode();
      setDraftSyncStatus('success', `<span>${msg}</span>`);
    }
    function handleBridgePhaseTransitions(st) {
      try {
        if (HUD_STATE.appMode !== 'live') return;
        const ph = st.gameflowPhase || 'None', live = !!st.live2999Active;
        const prev = HUD_STATE._gfPhase, wasLive = HUD_STATE._wasLive2999;
        const idle = ['Lobby', 'None', 'Matchmaking', 'ReadyCheck', 'EndOfGame', 'PreEndOfGame', 'WaitingForStats'].includes(ph);
        const ended = (wasLive && !live) || (HUD_STATE.currentMatch.source === 'LIVE CLIENT 2999' && !live && idle);
        const newDraft = ph === 'ChampSelect' && prev !== undefined && prev !== 'ChampSelect';
        HUD_STATE._gfPhase = ph; HUD_STATE._wasLive2999 = live;
        if (ended) resetOracleForNewMatch('Partida encerrada — painel reiniciado e pronto para o próximo draft.');
        else if (newDraft) resetOracleForNewMatch('Novo Champion Select detectado — painel reiniciado.');
      } catch (_) {}
    }
    registerOracleHook('resetDraftBoard', 'before', function () { HUD_STATE.customPickKey = null; });


    // ===== MODOS ISOLADOS: Ao Vivo | Sandbox | Pós-Jogo =====
    const _emptyMatch = (src, mode) => ({ source: src, gameMode: mode, gameLengthSec: 0, blueTeam: [], redTeam: [] });
    function initModeStates() {
      const clone = o => JSON.parse(JSON.stringify(o));
      const sbDraft = clone(HUD_STATE.draft);
      sbDraft.bluePicks = ['Camille', 'LeeSin', 'Ahri', 'Jinx', 'Leona'];
      sbDraft.redPicks = ['Darius', 'Viego', 'Zed', 'Kaisa', 'Nautilus'];

      // Inicializa o Sandbox já populado com um cenário 5v5 completo para uso imediato
      const prevMatch = HUD_STATE.currentMatch;
      loadSimulatedMatch('midgame_items', false);
      const sbMatch = clone(HUD_STATE.currentMatch);
      HUD_STATE.currentMatch = prevMatch;

      HUD_STATE.modeState = {
        live: { draft: HUD_STATE.draft, match: _emptyMatch('AO VIVO', 'Aguardando partida') },
        sandbox: { draft: sbDraft, match: sbMatch }
      };
      HUD_STATE.appMode = 'live';
      HUD_STATE.currentMatch = HUD_STATE.modeState.live.match;
      paintModeNav();
    }
    function paintModeNav() {
      const on = 'px-3 py-1 rounded-md text-xs font-semibold transition bg-zinc-100 text-zinc-950 flex items-center gap-1.5 shadow-sm';
      const off = 'px-3 py-1 rounded-md text-xs font-semibold transition text-zinc-400 hover:text-zinc-100 flex items-center gap-1.5';
      const m = HUD_STATE.appMode;
      document.getElementById('main-phase-btn-draft').className = m === 'live' ? on : off;
      document.getElementById('main-phase-btn-live').className = m === 'sandbox' ? on : off;
      document.getElementById('main-phase-btn-analysis').className = m === 'analysis' ? on : off;
      const ctxControls = document.getElementById('topbar-context-controls');
      if (ctxControls) ctxControls.classList.toggle('hidden', m === 'analysis');
      const resetTopBtn = document.getElementById('btn-reset-board-top');
      if (resetTopBtn) {
        resetTopBtn.classList.toggle('hidden', m !== 'sandbox');
        resetTopBtn.classList.toggle('flex', m === 'sandbox');
      }
    }
    function setAppMode(mode) {
      const st = HUD_STATE.modeState, cur = HUD_STATE.appMode;
      if (!st) return;
      if (cur === mode) {
        if (mode === 'live' && HUD_STATE.activePhase !== 'draft') switchAppPhase('draft', true);
        if (mode === 'sandbox' && HUD_STATE.activePhase !== 'live') openDraftInSandboxWorkbench();
        return;
      }
      if (st[cur]) { st[cur].draft = HUD_STATE.draft; st[cur].match = HUD_STATE.currentMatch; }
      HUD_STATE.appMode = mode;
      paintModeNav();
      document.getElementById('phase-analysis-container').classList.toggle('hidden', mode !== 'analysis');
      if (mode === 'analysis') {
        document.getElementById('phase-draft-container').classList.add('hidden');
        document.getElementById('phase-live-container').classList.add('hidden');
        document.getElementById('phase-picks-container').classList.add('hidden');
        return;
      }
      HUD_STATE.draft = st[mode].draft;
      HUD_STATE.currentMatch = st[mode].match;
      HUD_STATE.manualMyPick = null;
      HUD_STATE.lastLcuSnapshot = '';
      if (mode === 'sandbox') {
        HUD_STATE._draftWasFull = HUD_STATE.draft.bluePicks.every(Boolean) && HUD_STATE.draft.redPicks.every(Boolean);
        if (!HUD_STATE.currentMatch.blueTeam.length) lockDraftAndGoLive(false);
        updateTopHudMeta();
        renderDraftBoard();
        switchAppPhase('live', true);
      } else {
        HUD_STATE._draftWasFull = HUD_STATE.draft.bluePicks.every(Boolean) && HUD_STATE.draft.redPicks.every(Boolean);
        updateTopHudMeta();
        switchAppPhase('draft', true);
        renderDraftBoard();
        probeLocalBridge(false);
      }
    }
    // No modo Ao Vivo, apenas os slots do quadro 5v5 à esquerda são espelho somente-leitura do LCU
    document.addEventListener('click', (ev) => {
      if (HUD_STATE.appMode !== 'live') return;
      const slotEl = ev.target.closest('[data-board-slot]');
      if (!slotEl) return;
      ev.stopPropagation();
      ev.preventDefault();
      oracleToast('O quadro Ao Vivo espelha seu LoL automaticamente. Clique na aba "Sandbox" no topo para montar ou editar drafts manualmente.');
    }, true);
    // Sandbox: traz bans + ordem + picks do Champion Select real para o board do Sandbox
    async function importLiveToSandbox() {
      if (HUD_STATE.appMode !== 'sandbox') return syncSandboxFromLiveClientOrDraft();
      let ok = false;
      try { ok = await syncFromLcuBridge(false); } catch (_) {}
      switchAppPhase('draft', true);
      setDraftSyncStatus(ok ? 'success' : 'error', ok ? '<span>Draft ao vivo importado (bans, ordem e picks) para o Sandbox.</span>' : '<span>Nenhum Champion Select ativo no LoL.</span>');
    }
    // Estágio muda só nível/itens; NÃO troca a composição montada
    function applySandboxStage(lvl) {
      const m = HUD_STATE.currentMatch, all = [...m.blueTeam, ...m.redTeam];
      if (!all.length) { setConnectionStatus('info', 'Monte a composição no Draft do Sandbox e use "Montar matchup".'); return; }
      all.forEach(p => { p.level = lvl; if (lvl === 1) p.items = ensureRoleItemSlots({ items: [] }, p.assignedRole || 'MID'); });
      recalculateLiveMatch();
    }

    let _anPlat = 'BR1';
    async function searchMyMatches() {
      const g = id => document.getElementById(id).value.trim();
      const list = document.getElementById('an-list'), out = document.getElementById('an-out');
      _anPlat = g('an-plat');
      if (!g('an-name') || !g('an-tag') || !g('an-key')) { out.textContent = 'Preencha nome, tag e RGAPI Key.'; return; }
      try { localStorage.setItem('oracle_riotid', JSON.stringify({ n: g('an-name'), t: g('an-tag'), p: _anPlat })); } catch (_) {}
      list.textContent = 'Buscando partidas...';
      try {
        const q = new URLSearchParams({ platform: _anPlat, gameName: g('an-name'), tagLine: g('an-tag') });
        const r = await fetch(`${BRIDGE_BASE_URL}/api/riot-matches?${q}`, { headers: { 'X-Riot-Token': g('an-key') } });
        const j = await r.json();
        if (!r.ok) { list.textContent = ''; out.textContent = j.error || 'Falha na busca.'; return; }
        window._anMatches = j.matches; list.innerHTML = '';
        const cnt = document.getElementById('an-count'); if (cnt) cnt.textContent = `${j.matches.length} partidas`;
        if (!j.matches.length) list.innerHTML = '<p class="col-span-full text-zinc-500">Nenhuma partida encontrada para esse Riot ID.</p>';
        j.matches.forEach(m => {
          const b = document.createElement('button');
          b.type = 'button'; b.dataset.mid = m.matchId;
          b.className = `flex items-center gap-2.5 rounded-lg border border-white/[0.07] border-l-2 ${m.win ? 'border-l-emerald-400/70' : 'border-l-rose-400/70'} bg-[#0e1015] p-2 text-left transition hover:bg-white/[0.04] focus:outline-none focus-visible:ring-1 focus-visible:ring-sky-400/70`;
          b.innerHTML = `<img src="${HUD_STATE.baseUrl}/img/champion/${m.champion}.png" alt="" class="w-9 h-9 rounded-md bg-black/30 shrink-0" onerror="this.style.visibility='hidden'">` +
            `<div class="min-w-0"><div class="font-semibold text-zinc-100 truncate">${m.champion} <span class="font-normal ${m.win ? 'text-emerald-400' : 'text-rose-400'}">${m.win ? 'Vitória' : 'Derrota'}</span></div>` +
            `<div class="font-mono text-zinc-400">${m.kills}/${m.deaths}/${m.assists} · ${Math.round(m.durationSec / 60)} min${m.role ? ' · ' + m.role : ''}</div></div>`;
          b.onclick = () => openMatchAnalysis(m);
          list.appendChild(b);
        });
        out.textContent = j.matches.length ? 'Escolha uma partida.' : 'Nenhuma partida encontrada.';
      } catch (e) { list.textContent = ''; out.textContent = 'Bridge offline? ' + e.message; }
    }
    async function openMatchAnalysis(m) {
      const out = document.getElementById('an-out');
      out.textContent = 'Carregando timeline...';
      document.querySelectorAll('#an-list [data-mid]').forEach(el => ['ring-1', 'ring-sky-400/60', 'bg-sky-500/10'].forEach(c => el.classList.toggle(c, el.dataset.mid === m.matchId)));
      try {
        const r = await fetch(`${BRIDGE_BASE_URL}/api/riot-timeline?platform=${_anPlat}&matchId=${encodeURIComponent(m.matchId)}`, { headers: { 'X-Riot-Token': document.getElementById('an-key').value.trim() } });
        const j = await r.json();
        if (!r.ok) { out.textContent = j.error || 'Falha ao carregar timeline.'; return; }
        _anFrames = (j.info || j).frames;
        document.getElementById('an-side').value = m.side;
        renderAnalysis();
      } catch (e) { out.textContent = e.message; }
    }
    try { const s0 = JSON.parse(localStorage.getItem('oracle_riotid') || 'null'); if (s0) { document.getElementById('an-name').value = s0.n; document.getElementById('an-tag').value = s0.t; document.getElementById('an-plat').value = s0.p; } } catch (_) {}


    // ===== DUELO ATÉ A MORTE (desfecho calculado) =====
    function duelOutcome(a, b, maxT = 20) {
      for (let t = 1; t <= maxT; t++) {
        const sa = simulateCombatWindow(a.ev, { ...b.ev, incomingDpsEst: a.ev.dps }, a.ks, t);
        const sb = simulateCombatWindow(b.ev, { ...a.ev, incomingDpsEst: b.ev.dps }, b.ks, t);
        const poolA = a.ev.totalHp + sa.ehpGained, poolB = b.ev.totalHp + sb.ehpGained;
        const killB = sa.totalDmg >= poolB, killA = sb.totalDmg >= poolA;
        if (killA || killB) {
          const aWins = killB && (!killA || sa.totalDmg / poolB >= sb.totalDmg / poolA);
          const m = Math.max(0, Math.min(1, aWins ? 1 - sb.totalDmg / poolA : 1 - sa.totalDmg / poolB));
          return { aWins, t, m, v: aWins ? m : -m };
        }
      }
      return { aWins: false, draw: true, t: maxT, m: 0, v: 0 };
    }
    // ===== ASSISTENTE DA PARTIDA AO VIVO (dados reais da porta 2999) =====
    function renderLiveAdvisor() {
      const box = document.getElementById('live-advisor'); if (!box) return;
      const m = HUD_STATE.currentMatch;
      if (HUD_STATE.appMode !== 'live' || m.source !== 'LIVE CLIENT 2999') { box.innerHTML = ''; return; }
      const all = [...m.blueTeam.map(p => ({ p, side: 'blue' })), ...m.redTeam.map(p => ({ p, side: 'red' }))];
      const meX = all.find(x => x.p.isMe);
      if (!meX) { box.textContent = 'Jogador ativo não identificado na partida.'; return; }
      const mk = p => { const lv = p.level || 1, ev = evaluatePlayerPower(p, lv);
        return { p, ev, ks: p.keystoneId || rankAllKeystonesForMatchup(ev, createBenchmarkTarget(lv), 'mixed').results[0]?.keystoneId || 8010 }; };
      const mine = mk(meX.p), foes = all.filter(x => x.side !== meX.side).map(x => mk(x.p)), team = all.filter(x => x.side === meX.side).map(x => mk(x.p));
      const nm = x => HUD_STATE.championsByKey[x.p.champKey]?.name || x.p.champKey;
      const rows = foes.map(f => { const o = duelOutcome(mine, f);
        const txt = o.draw ? 'ninguém morre em 20s' : o.aWins ? `<span class="text-emerald-400">você vence em ${o.t}s (sobra ${Math.round(o.m * 100)}%)</span>` : `<span class="text-rose-400">você perde (ele sobra ${Math.round(o.m * 100)}%)</span>`;
        return `<div>${nm(f)} Nv.${f.p.level}: ${txt}</div>`; }).join('');
      const dps = l => l.reduce((s, x) => s + x.ev.dps, 0), ehp = l => l.reduce((s, x) => s + x.ev.ehp, 0);
      const tUs = ehp(foes) / Math.max(1, dps(team)), tThem = ehp(team) / Math.max(1, dps(foes));
      box.innerHTML = `<div class="font-semibold mb-1">Decisão agora • ${Math.floor((m.gameLengthSec || 0) / 60)}min • você: ${nm(mine)} Nv.${mine.p.level}</div>
        <div class="grid md:grid-cols-2 gap-2"><div><div class="text-zinc-500">Duelo 1v1 com níveis e itens reais:</div>${rows}</div>
        <div><div class="text-zinc-500">Luta de equipe (dano sustentado vs vida efetiva, sem CC/posição):</div>
        <div>Seu time elimina o inimigo em ~${tUs.toFixed(1)}s • o inimigo elimina o seu em ~${tThem.toFixed(1)}s → <b class="${tUs < tThem ? 'text-emerald-400' : 'text-rose-400'}">${tUs < tThem ? 'vantagem para lutar' : 'evite lutar em campo aberto'}</b></div></div></div>`;
    }
    registerOracleHook('recalculateLiveMatch', 'after', renderLiveAdvisor);
    // ===== PICKS POR OBJETIVO: sem pesos manuais =====
    // Métrica única e física: em 8s de combate simulado (stats, runas, itens, passivas/kit), compara a FRAÇÃO da vida
    // efetiva do rival removida pelo seu dano com a FRAÇÃO da sua removida pelo dano dele: ln(fração_causada / fração_sofrida).
    // O objetivo só define o cenário (nível/itens). Rival desconhecido: média (a priori uniforme) ou pior caso (modo seguro).
    const PICK_GOALS = {
      early: { l: 3, sc: 0, t: 'Early game (Nv.3, sem itens)' }, spike: { l: 6, sc: 0, t: 'Pico de ultimate (Nv.6)' },
      mid: { l: 11, sc: 0.5, t: 'Mid game (Nv.11, 1 item core)' }, late: { l: 18, sc: 1, t: 'Late game (Nv.18, 3 itens)' },
      safe: { l: 6, sc: 0, t: 'Pick seguro (pior caso, Nv.6)', worst: true }
    };
    function showPicksView() {
      if (HUD_STATE.activePhase !== 'draft') switchAppPhase('draft', true);
      setAoVivoSubMode('goals', true);
    }
    function _pickPlayer(c, role, lvl, sc, kId) {
      const prof = getChampTacticalProfile(c), rec = ARCHETYPE_RECOMMENDATIONS[prof.primaryTag] || ARCHETYPE_RECOMMENDATIONS.Fighter;
      const hasOff = typeof Precalc !== 'undefined' && Precalc.hasOffline();
      const offItems = hasOff ? Precalc.getItemsForPhase(c.id, sc) : null;
      const offBuild = hasOff ? Precalc.getBuild(c.id) : null;
      let items;
      if (offItems !== null) {
        items = offItems;
      } else {
        items = [];
        if (sc >= 0.45 && rec.coreItem) items.push(rec.coreItem);
        if (sc >= 0.85) { if (prof.dmgType.includes('AP')) items.push('3089', '3135'); else if (c.tags.includes('Tank')) items.push('3075', '3065'); else if (c.tags.includes('Marksman')) items.push('3046', '3036'); else items.push('3053', '3071'); }
      }
      const spell2Id = role === 'JNG' ? 11 : (offBuild?.bestSpell2?.id || rec.spell2);
      return { champKey: c.id, level: lvl, spell1Id: 4, spell2Id, keystoneId: kId, items, kills: 0, deaths: 0, assists: 0, assignedRole: role };
    }
    // Jogador/avaliação/runa ideal de cada campeão para o objetivo (early/Nv.6/mid/late) — guardado para reuso.
    function _pkGet(k, role, G) {
      const hasOff = typeof Precalc !== 'undefined' && Precalc.hasOffline();
      return Precalc.memo(`pkget|${role}|${G.l}|${G.sc}|${k}|${Precalc.kit(k)}|${hasOff ? 1 : 0}`, () => {
        const c = HUD_STATE.championsByKey[k];
        const offKs = hasOff ? Precalc.getBuild(k)?.ks?.[G.l] : null;
        let ks = offKs;
        if (!ks) {
          const ev = evaluatePlayerPower(_pickPlayer(c, role, G.l, G.sc, 8010), G.l);
          ks = rankAllKeystonesForMatchup(ev, createBenchmarkTarget(G.l), 'mixed').results[0]?.keystoneId || 8010;
        }
        const p = _pickPlayer(c, role, G.l, G.sc, ks); return { p, ev: evaluatePlayerPower(p, G.l), ks };
      });
    }
    const _pkDuel = (a, b) => duelOutcome(a, b);
    async function computePickRecs(goal) {
      const activeGoal = PICK_GOALS[goal] ? goal : 'spike';
      HUD_STATE._activePickGoal = activeGoal;
      document.querySelectorAll('#pick-goals-bar [data-goal]').forEach(btn => {
        const on = btn.dataset.goal === activeGoal;
        btn.className = `px-2.5 py-1 rounded-md font-semibold transition ${on ? 'bg-zinc-100 text-zinc-950 shadow-sm' : 'text-zinc-400 hover:text-zinc-100'}`;
      });

      const out = document.getElementById('pk-out'), G = PICK_GOALS[activeGoal], d = HUD_STATE.draft;
      if (!out) return;
      const role = d.userRole, ri = ROLES.indexOf(role), blue = d.userSide !== 'red';
      const hasOff = typeof Precalc !== 'undefined' && Precalc.hasOffline();
      if (!hasOff) { Precalc.promote(`pkget|${activeGoal}|`); Precalc.promote(`pkduel|${activeGoal}|`); }
      const taken = new Set([...d.blueBans, ...d.redBans, ...d.bluePicks, ...d.redPicks].filter(Boolean));
      const mine = (blue ? d.bluePicks : d.redPicks)[ri]; if (mine) taken.delete(mine);
      const enemyKey = (blue ? d.redPicks : d.bluePicks)[ri];
      const pool = (ROLE_POOLS[role] || []).filter(k => HUD_STATE.championsByKey[k] && !taken.has(k));
      const opps = enemyKey ? [enemyKey] : pool.slice();
      if (!pool.length) { out.innerHTML = '<div class="oracle-card rounded-xl p-6 text-center text-zinc-400 text-xs">Nenhum campeão disponível na rota selecionada.</div>'; return; }
      if (!hasOff) {
        out.innerHTML = `<div class="oracle-card rounded-xl p-6 text-center text-zinc-400 text-xs font-mono">Simulando ${pool.length}×${opps.length} duelos TTK...</div>`;
        await Promise.race([new Promise(r => ensureChampBinsLoaded([...new Set([...pool, ...opps])], r)), new Promise(r => setTimeout(r, 8000))]);
      }
      const get = k => _pkGet(k, role, G);
      const res = [];
      for (const k of pool) {
        const a = hasOff ? { ks: Precalc.getBuild(k)?.ks?.[G.l] || 8010 } : get(k);
        const rows = opps.filter(o => o !== k).map(o => {
          const dOff = hasOff ? Precalc.getOfflineDuel(k, o, activeGoal) : null;
          return { o, ...(dOff || _pkDuel(get(k), get(o))) };
        });
        if (!rows.length) continue;
        const v = G.worst ? Math.min(...rows.map(r => r.v)) : rows.reduce((s, r) => s + r.v, 0) / rows.length;
        res.push({ k, a, rows, v });
        if (!hasOff && res.length % 6 === 0) await new Promise(r => setTimeout(r));
      }
      res.sort((x, y) => y.v - x.v);

      const cardsHtml = res.slice(0, 6).map((r, i) => {
        const c = HUD_STATE.championsByKey[r.k];
        const rObj = HUD_STATE.runesById[r.a.ks];
        const rImg = rObj ? getOracleRuneIconUrl(rObj.icon) : '';
        const ksName = KEYSTONE_DATA[r.a.ks]?.name || rObj?.name || r.a.ks;
        const safeName = c.name.replace(/'/g, "\\'");
        const srt = [...r.rows].sort((x, y) => y.v - x.v);
        const nmo = o => HUD_STATE.championsByKey[o]?.name || o;
        const wins = r.rows.filter(x => x.aWins).length;
        const winPct = Math.round((wins / Math.max(1, r.rows.length)) * 100);
        const r0 = r.rows[0];

        let kpiTop = '', kpiSub = '', barPct = 50, barCls = 'bg-sky-400', summaryTxt = '';
        if (enemyKey) {
          if (r0.draw) {
            kpiTop = 'Empate 20s';
            kpiSub = 'Sem abate';
            barPct = 50;
            summaryTxt = `Nenhum dos dois abate em 20s contra <strong>${nmo(enemyKey)}</strong>.`;
          } else if (r0.aWins) {
            kpiTop = `TTK ${r0.t}s`;
            kpiSub = `+${Math.round(r0.m * 100)}% HP sobra`;
            barPct = Math.min(100, Math.max(18, Math.round(50 + r0.m * 50)));
            barCls = 'bg-emerald-400';
            summaryTxt = `Abate <strong>${nmo(enemyKey)}</strong> em <strong>${r0.t}s</strong> sobrando <strong>${Math.round(r0.m * 100)}%</strong> de vida.`;
          } else {
            kpiTop = `Cai em ${r0.t}s`;
            kpiSub = `-${Math.round(r0.m * 100)}% HP rival`;
            barPct = Math.max(12, Math.round(50 - r0.m * 45));
            barCls = 'bg-rose-400';
            summaryTxt = `${nmo(enemyKey)} venceria em ${r0.t}s sobrando ${Math.round(r0.m * 100)}% de vida.`;
          }
        } else {
          kpiTop = `${wins}/${r.rows.length} vitórias`;
          kpiSub = `Margem ${r.v >= 0 ? '+' : ''}${Math.round(r.v * 100)}% HP`;
          barPct = winPct;
          barCls = winPct >= 55 ? 'bg-emerald-400' : winPct >= 48 ? 'bg-sky-400' : 'bg-rose-400';
          summaryTxt = `Melhor alvo: <strong class="text-emerald-300">${nmo(srt[0].o)}</strong> · Pior counter: <strong class="text-rose-300">${nmo(srt.at(-1).o)}</strong>.`;
        }

        return `
          <div class="oracle-card border ${i === 0 ? 'border-emerald-400/45' : 'border-white/[0.075]'} rounded-xl p-3.5 flex flex-col justify-between gap-2.5">
            <div class="flex items-start justify-between gap-2.5">
              <div class="flex items-center gap-3 min-w-0">
                <img src="${HUD_STATE.baseUrl}/img/champion/${c.image.full}" alt="${c.name}" class="w-12 h-12 rounded-xl border ${i === 0 ? 'border-emerald-400/60' : 'border-white/[0.14]'} object-cover shrink-0 shadow-md" />
                <div class="min-w-0">
                  <div class="flex items-center gap-1.5">
                    <span class="px-1.5 py-0.5 rounded font-mono text-[10px] font-extrabold ${i === 0 ? 'bg-emerald-500/20 text-emerald-300' : 'bg-white/[0.06] text-zinc-400'}">#${i + 1}</span>
                    <span class="text-sm font-extrabold text-zinc-100 truncate">${c.name}</span>
                  </div>
                  <div class="flex items-center gap-1.5 mt-1 text-[11px] text-zinc-400">
                    ${rImg ? `<img src="${rImg}" class="w-4 h-4 shrink-0" />` : ''}
                    <span class="truncate">${ksName}</span>
                  </div>
                </div>
              </div>
              <div class="text-right shrink-0 font-mono">
                <div class="text-xs font-extrabold text-zinc-100">${kpiTop}</div>
                <div class="text-[10px] ${r.v >= 0 ? 'text-emerald-400' : 'text-rose-400'}">${kpiSub}</div>
              </div>
            </div>

            <div class="w-full h-1.5 bg-zinc-800 rounded-full overflow-hidden">
              <div style="width:${barPct}%" class="h-full ${barCls}"></div>
            </div>

            <div class="text-[11px] text-zinc-300 leading-snug">${summaryTxt}</div>

            <div class="flex items-center gap-1.5 pt-1 border-t border-white/[0.06]">
              <button type="button" onclick="setCustomPick('${c.id}')" class="flex-1 py-1.5 rounded-lg bg-white/[0.05] hover:bg-white/[0.11] text-[11px] font-semibold text-zinc-200 transition">
                Inspecionar no Cockpit
              </button>
              <button type="button" onclick="exportRunePageToLcu(${r.a.ks}, '${safeName}')" class="px-3 py-1.5 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/40 text-[11px] font-semibold text-sky-300 transition">
                Enviar Runa
              </button>
            </div>
          </div>
        `;
      }).join('');

      out.innerHTML = `
        <div class="flex flex-wrap items-center justify-between gap-2 px-1 text-[11px] font-mono text-zinc-400">
          <span>Cenário: <strong class="text-zinc-200">${G.t}</strong> · Rota <strong class="text-sky-400">${role}</strong></span>
          <span>Oponente: <strong class="text-zinc-200">${enemyKey ? HUD_STATE.championsByKey[enemyKey].name : `Pool aberta (${opps.length} campeões)`}</strong></span>
        </div>
        <div class="grid grid-cols-1 md:grid-cols-2 gap-3">${cardsHtml}</div>
      `;
    }
    // ===== ANÁLISE de partida terminada (Match-V5 timeline), minuto a minuto =====
    let _anFrames = null;
    function loadAnalysisFile(f) {
      if (!f) return;
      f.text().then(t => { try { const j = JSON.parse(t); _anFrames = (j.info || j).frames; renderAnalysis(); }
        catch (e) { document.getElementById('an-out').textContent = 'JSON inválido: ' + e.message; } });
    }
    let _anKeyOnly = false;
    function anToggleKey(v) { _anKeyOnly = !!v; renderAnalysis(); }
    function anFocusRow(i) {
      const el = document.getElementById('an-row-' + i); if (!el) return;
      el.scrollIntoView({ block: 'center', behavior: 'smooth' });
      el.classList.add('outline', 'outline-1', 'outline-sky-400/70'); setTimeout(() => el.classList.remove('outline', 'outline-1', 'outline-sky-400/70'), 1600);
    }
    function renderAnalysis() {
      const out = document.getElementById('an-out');
      if (!_anFrames || !_anFrames.length) return;
      const me = document.getElementById('an-side').value, sg = me === 'blue' ? 1 : -1;
      const rows = _anFrames.map((fr, i) => {
        const pf = Object.entries(fr.participantFrames || {});
        const sum = (team, k) => pf.filter(([id]) => (Number(id) <= 5) === (team === 'blue')).reduce((a, [, v]) => a + (v[k] || 0), 0);
        const cs = t => sum(t, 'minionsKilled') + sum(t, 'jungleMinionsKilled');
        const ev = fr.events || [];
        const kills = ev.filter(e => e.type === 'CHAMPION_KILL');
        const kb = kills.filter(e => e.killerId >= 1 && e.killerId <= 5).length, kr = kills.filter(e => e.killerId > 5).length;
        const objs = ev.filter(e => e.type === 'ELITE_MONSTER_KILL').map(e => `${e.monsterType}${e.monsterSubType ? '/' + e.monsterSubType : ''} (${e.killerTeamId === 100 ? 'azul' : 'verm.'})`);
        const bld = ev.filter(e => e.type === 'BUILDING_KILL').length;
        return { i, gd: sg * (sum('blue', 'totalGold') - sum('red', 'totalGold')), xd: sg * (sum('blue', 'xp') - sum('red', 'xp')),
                 csd: sg * (cs('blue') - cs('red')), k: sg > 0 ? [kb, kr] : [kr, kb], objs, bld };
      });
      const tip = (r, prev) => {
        const t = [];
        if (r.i >= 3 && Math.abs(r.gd - rows[r.i - 3].gd) >= 1500) t.push(r.gd > rows[r.i - 3].gd ? `ouro +${Math.round(r.gd - rows[r.i - 3].gd)} em 3min: converter em objetivo/torre` : `ouro ${Math.round(r.gd - rows[r.i - 3].gd)} em 3min: recuar, defender objetivo e evitar lutas sem vantagem`);
        if (r.gd > 2000 && !r.objs.length && r.bld === 0 && r.i > 8) t.push('vantagem sem conversão neste minuto');
        if (r.gd < -2000 && r.objs.length) t.push('atrás e objetivo cedido: priorizar wave/visão');
        if (r.xd < -800 && r.i <= 15) t.push('atraso de XP: lane/rota');
        return t.join(' • ');
      };
      const tips = rows.map((r, i) => tip(r, rows[i - 1]));
      const n = rows.length, last = rows[n - 1];
      const fmt = v => (v > 0 ? '+' : '') + Math.round(v).toLocaleString('pt-BR');
      const col = v => v >= 0 ? 'text-emerald-400' : 'text-rose-400';
      const maxAbs = Math.max(500, ...rows.map(r => Math.abs(r.gd)));
      const peak = rows.reduce((a, r) => r.gd > a.gd ? r : a, rows[0]), low = rows.reduce((a, r) => r.gd < a.gd ? r : a, rows[0]);
      const flips = rows.filter((r, i) => i > 0 && Math.abs(r.gd) > 300 && Math.abs(rows[i - 1].gd) > 300 && Math.sign(r.gd) !== Math.sign(rows[i - 1].gd)).length;
      const kTot = rows.reduce((a, r) => [a[0] + r.k[0], a[1] + r.k[1]], [0, 0]);
      const stat = (label, val, cls, sub) => `<div class="rounded-lg bg-[#0e1015] border border-white/[0.06] px-3 py-2"><div class="text-zinc-500">${label}</div><div class="font-mono text-base font-semibold ${cls}">${val}</div><div class="text-zinc-500">${sub}</div></div>`;
      // gráfico de vantagem de ouro
      const W = 720, H = 170, mid = H / 2;
      const X = i => n > 1 ? i / (n - 1) * W : W / 2, Y = v => mid - v / maxAbs * (mid - 12);
      const line = rows.map((r, i) => `${i ? 'L' : 'M'}${X(i).toFixed(1)},${Y(r.gd).toFixed(1)}`).join(' ');
      const area = `${line} L${X(n - 1).toFixed(1)},${mid} L${X(0).toFixed(1)},${mid} Z`;
      const colW = W / Math.max(n, 1);
      const svg = `<svg viewBox="0 0 ${W} ${H + 16}" class="w-full h-auto" role="img" aria-label="Vantagem de ouro minuto a minuto">` +
        `<defs><clipPath id="an-up"><rect x="0" y="0" width="${W}" height="${mid}"/></clipPath><clipPath id="an-dn"><rect x="0" y="${mid}" width="${W}" height="${mid}"/></clipPath></defs>` +
        `<path d="${area}" fill="#34d399" fill-opacity=".22" clip-path="url(#an-up)"/><path d="${area}" fill="#fb7185" fill-opacity=".22" clip-path="url(#an-dn)"/>` +
        `<line x1="0" y1="${mid}" x2="${W}" y2="${mid}" stroke="#52525b" stroke-dasharray="4 4"/>` +
        `<path d="${line}" fill="none" stroke="#e4e4e7" stroke-width="1.6" stroke-linejoin="round"/>` +
        rows.map((r, i) => (tips[i] ? `<circle cx="${X(i).toFixed(1)}" cy="${Y(r.gd).toFixed(1)}" r="3" fill="#fbbf24"/>` : '') + (r.objs.length ? `<path d="M${X(i).toFixed(1)},${H - 9} l4,4 l-4,4 l-4,-4 Z" fill="#38bdf8"/>` : '')).join('') +
        rows.filter((r, i) => i % 5 === 0).map(r => `<text x="${Math.min(Math.max(X(r.i), 8), W - 8).toFixed(1)}" y="${H + 12}" text-anchor="middle" font-size="10" fill="#71717a">${r.i}</text>`).join('') +
        rows.map((r, i) => `<rect x="${(X(i) - colW / 2).toFixed(1)}" y="0" width="${colW.toFixed(1)}" height="${H}" fill="transparent" style="cursor:pointer" onclick="anFocusRow(${i})"><title>Min ${i}: ouro ${fmt(r.gd)} · XP ${fmt(r.xd)} · CS ${fmt(r.csd)}</title></rect>`).join('') + '</svg>';
      const shown = rows.filter((r, i) => !_anKeyOnly || tips[i] || r.objs.length || r.bld);
      const body = shown.map(r => {
        const pct = Math.min(50, Math.abs(r.gd) / maxAbs * 50), t = tips[r.i];
        return `<tr id="an-row-${r.i}" class="border-t border-white/5 ${t ? 'bg-amber-500/[0.06]' : ''}"><td class="py-1.5 pl-3 font-mono text-zinc-400">${r.i}</td>` +
          `<td class="py-1.5"><div class="flex items-center gap-2"><span class="w-14 text-right font-mono ${col(r.gd)}">${fmt(r.gd)}</span><div class="relative h-1.5 w-24 rounded bg-white/5"><div class="absolute inset-y-0 rounded ${r.gd >= 0 ? 'bg-emerald-400/70' : 'bg-rose-400/70'}" style="left:${r.gd >= 0 ? 50 : 50 - pct}%;width:${pct}%"></div></div></div></td>` +
          `<td class="py-1.5 font-mono ${col(r.xd)}">${fmt(r.xd)}</td><td class="py-1.5 font-mono ${col(r.csd)}">${fmt(r.csd)}</td><td class="py-1.5 font-mono">${r.k[0]}–${r.k[1]}</td>` +
          `<td class="py-1.5 text-sky-300">${r.objs.join(', ') || (r.bld ? r.bld + ' estrutura(s)' : '<span class="text-zinc-700">—</span>')}</td><td class="py-1.5 pr-3 text-amber-200/90">${t}</td></tr>`;
      }).join('') || '<tr><td colspan="7" class="py-4 text-center text-zinc-500">Nenhum momento-chave nesta partida.</td></tr>';
      const card = 'bg-[#13151c] border border-white/[0.07] rounded-xl';
      out.innerHTML =
        `<div class="grid grid-cols-2 lg:grid-cols-4 gap-2">` +
          stat('Ouro no fim', fmt(last.gd), col(last.gd), `${n - 1} min de partida`) +
          stat('Maior vantagem', fmt(peak.gd), col(peak.gd), `no min ${peak.i}`) +
          stat('Maior desvantagem', fmt(low.gd), col(low.gd), `no min ${low.i}`) +
          stat('Abates', `${kTot[0]}–${kTot[1]}`, 'text-zinc-100', `${flips} virada(s) de ouro`) + `</div>` +
        `<div class="${card} p-3"><div class="flex flex-wrap items-center justify-between gap-2 mb-1"><h3 class="text-sm font-semibold text-zinc-100">Vantagem de ouro por minuto</h3>` +
          `<span class="text-zinc-500"><span class="text-amber-300">●</span> momento-chave <span class="text-sky-400 ml-2">◆</span> objetivo épico</span></div>${svg}</div>` +
        `<div class="${card} overflow-hidden"><div class="flex items-center justify-between px-3 py-2 border-b border-white/[0.06]"><h3 class="text-sm font-semibold text-zinc-100">Minuto a minuto</h3>` +
          `<label class="flex items-center gap-1.5 text-zinc-400 cursor-pointer"><input type="checkbox" ${_anKeyOnly ? 'checked' : ''} onchange="anToggleKey(this.checked)" class="accent-sky-400">Só momentos-chave</label></div>` +
          `<div class="max-h-[460px] overflow-auto"><table class="w-full text-left"><thead class="sticky top-0 bg-[#13151c] text-zinc-500"><tr><th class="py-1.5 pl-3 font-normal">Min</th><th class="font-normal">Ouro Δ</th><th class="font-normal">XP Δ</th><th class="font-normal">CS Δ</th><th class="font-normal">Abates (eu–ini)</th><th class="font-normal">Objetivos</th><th class="font-normal pr-3">Leitura</th></tr></thead><tbody>${body}</tbody></table></div></div>`;
    }

    window.addEventListener('DOMContentLoaded', initDataDragon);
  