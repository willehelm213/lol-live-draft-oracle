/**
     * ============================================================================
     * 10. PRÉ-CÁLCULO (CACHE OFFLINE EM DISCO + FILA COM PRIORIDADE + MEMÓRIA)
     * ============================================================================
     * Fluxo:
     *  1) Ao abrir o Oracle, tenta carregar /api/precalc (cache/oracle_precalc.json gerado
     *     por precalcular_offline.js): injeta na hora os 173 kits reais (CDragon 16.24 .bin + GameData),
     *     benchmarks reais, builds calculadas da loja, matriz 173×173 (5 fases 1v1 + 4 duelos
     *     + ponto de virada), impacto 5v5, Nash, Off-Meta e duplas 2v2 Bot Lane.
     *  2) Se o cache offline não existir (ou o bridge estiver fechado), cai automaticamente
     *     no pré-cálculo em segundo plano no navegador com fila de 6 prioridades.
     *  3) Toda função pura de cálculo continua memorizada (LRU) para respostas instantâneas.
     */
    const Precalc = (() => {
      'use strict';

      const CFG = {
        sliceMsVisible: 10, restMsVisible: 6, sliceMsHidden: 250,
        parallelKitLoads: 6, settleTimeoutMs: 60000, uiRefreshMs: 350,
        maxEval: 9000, maxRank: 7000, maxLane: 4000, maxDuel: 120000, maxGeneric: 60000,
        derivedBenchmark: true,
        precomputeKnownGridAllRoles: false
      };

      // ---------- memória de resultados (LRU) ----------
      class Lru {
        constructor(n) { this.n = n; this.m = new Map(); this.hit = 0; this.miss = 0; }
        get(k) { const m = this.m; if (!m.has(k)) { this.miss++; return undefined; } const v = m.get(k); m.delete(k); m.set(k, v); this.hit++; return v; }
        set(k, v) { const m = this.m; if (m.has(k)) m.delete(k); else if (m.size >= this.n) m.delete(m.keys().next().value); m.set(k, v); }
        clear() { this.m.clear(); }
        get size() { return this.m.size; }
      }
      const evalCache = new Lru(CFG.maxEval), rankCache = new Lru(CFG.maxRank), laneCache = new Lru(CFG.maxLane),
        duelCache = new Lru(CFG.maxDuel), genericCache = new Lru(CFG.maxGeneric);
      const ids = new WeakMap(); let idSeq = 0;
      const reg = o => { if (o && typeof o === 'object' && !ids.has(o)) ids.set(o, ++idSeq); return o; };
      let memoOn = true;

      const kit = k => (HUD_STATE.champBinsByKey[k] ? 2 : 0) + (HUD_STATE.cdragonChampsByKey[k] ? 1 : 0);
      const itemsEpoch = () => Object.keys(HUD_STATE.itemsById).length;
      function playerSig(p, ov) {
        const noOv = ov == null;
        return [
          p.champKey, noOv ? 'n' : ov, p.level, p.spell1Id, p.spell2Id, p.keystoneId, (p.items || []).join(','),
          p.kills | 0, p.deaths | 0, p.assists | 0, p.assignedRole, p.hasBonePlating ? 1 : 0, String(p.lavender), (p.perkIds || []).join(','),
          p.customStacks, p.autoStacks, kit(p.champKey), noOv ? (HUD_STATE.currentMatch?.gameLengthSec || 0) : '',
          (p.items && p.items.length) ? itemsEpoch() : 0
        ].join('|');
      }

      // ---------- envoltórios memorizados ----------
      const orig = { eval: evaluatePlayerPower, rank: rankAllKeystonesForMatchup, lane: evaluateLaneMatchup1v1, duel: duelOutcome, bench: createBenchmarkTarget };
      let bypassLane = false;

      evaluatePlayerPower = function (player, overrideLevel = null) {
        if (!memoOn || !player || !HUD_STATE.championsByKey[player.champKey]) return orig.eval(player, overrideLevel);
        const key = playerSig(player, overrideLevel);
        const hit = evalCache.get(key);
        if (hit) return hit;
        const v = orig.eval(player, overrideLevel);
        if (v && typeof v === 'object') { reg(v); evalCache.set(key, v); }
        return v;
      };
      rankAllKeystonesForMatchup = function (attEval, defEval, windowMode = 'mixed') {
        const a = ids.get(attEval), d = ids.get(defEval);
        if (!memoOn || !a || !d) return orig.rank(attEval, defEval, windowMode);
        const key = a + '|' + d + '|' + windowMode;
        const hit = rankCache.get(key);
        if (hit) return hit;
        const v = orig.rank(attEval, defEval, windowMode);
        rankCache.set(key, v);
        return v;
      };
      evaluateLaneMatchup1v1 = function (blueP, redP, bEval, rEval) {
        const a = ids.get(bEval), d = ids.get(rEval);
        if (!memoOn || !a || !d || bypassLane) return orig.lane(blueP, redP, bEval, rEval);
        const key = [a, d, blueP.keystoneId, redP.keystoneId, blueP.spell1Id, blueP.spell2Id, redP.spell1Id, redP.spell2Id,
          blueP.kills | 0, blueP.deaths | 0, redP.kills | 0, redP.deaths | 0].join('|');
        const hit = laneCache.get(key);
        if (hit) return hit;
        const v = orig.lane(blueP, redP, bEval, rEval);
        laneCache.set(key, v);
        return v;
      };
      duelOutcome = function (a, b, maxT = 20) {
        const x = ids.get(a?.ev), y = ids.get(b?.ev);
        if (!memoOn || !x || !y) return orig.duel(a, b, maxT);
        const key = x + '|' + y + '|' + a.ks + '|' + b.ks + '|' + maxT;
        const hit = duelCache.get(key);
        if (hit) return hit;
        const v = orig.duel(a, b, maxT);
        duelCache.set(key, v);
        return v;
      };

      // ---------- leitor do cache offline em disco (cache/oracle_precalc.json) ----------
      let offlineData = null;
      let offlineReady = false;
      let offlineRebuilding = false;

      function decodeB64(b64) {
        if (!b64) return null;
        if (typeof Buffer !== 'undefined') return new Uint8Array(Buffer.from(b64, 'base64'));
        const bin = atob(b64);
        const out = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
        return out;
      }

      function pairIndex(i, j, N) {
        if (i > j) { const t = i; i = j; j = t; }
        return i * N - (i * (i + 1)) / 2 + (j - i - 1);
      }

      function applyOfflinePayload(raw) {
        if (!raw || raw.formatVersion !== 2 || !Array.isArray(raw.champs) || !raw.builds) return false;
        const champToIdx = Object.create(null);
        raw.champs.forEach((k, i) => { champToIdx[k] = i; });

        const laneBufs = {};
        Object.entries(raw.lane1v1 || {}).forEach(([k, v]) => { laneBufs[k] = decodeB64(v); });
        const duelBufs = {};
        Object.entries(raw.duels || {}).forEach(([k, v]) => { duelBufs[k] = decodeB64(v); });
        const crossBuf = decodeB64(raw.crossovers);

        offlineData = {
          cdragonPatch: raw.cdragonPatch || CDRAGON_PATCH,
          ddVersion: raw.ddVersion,
          generatedAt: raw.generatedAt,
          champs: raw.champs,
          N: raw.champs.length,
          totalPairs: (raw.champs.length * (raw.champs.length - 1)) / 2,
          champToIdx,
          benchmarks: raw.benchmarks || {},
          classOpps: raw.classOpps || [],
          sitOpps: raw.sitOpps || {},
          medianTeam: raw.medianTeam || null,
          builds: raw.builds,
          laneBufs,
          duelBufs,
          crossBuf,
          nashMeta: raw.nashMeta || {},
          offMeta: raw.offMeta || {},
          botDuos: raw.botDuos || null
        };

        // Injeta os 173 kits reais (CDragon 16.24 .bin + GameData) direto na memória do HUD
        if (raw.kits?.binsByKey) Object.assign(HUD_STATE.champBinsByKey, raw.kits.binsByKey);
        if (raw.kits?.cdragonChampsByKey) Object.assign(HUD_STATE.cdragonChampsByKey, raw.kits.cdragonChampsByKey);
        HUD_STATE.champBinsFailed.clear();
        HUD_STATE.cdragonFailed.clear();
        try { updateBinStatusBadge(); } catch (_) {}

        // Limpa caches provisórios e carrega os benchmarks reais calculados
        evalCache.clear(); rankCache.clear(); laneCache.clear(); duelCache.clear(); genericCache.clear(); benchFinal.clear();
        try { clearObj(_roleLv6SimCache); clearObj(_rolePair1v1Cache); clearObj(_phaseEvalCache); clearObj(_banCache); } catch (_) {}
        Object.entries(offlineData.benchmarks).forEach(([lvlStr, obj]) => {
          reg(obj);
          benchFinal.set(Number(lvlStr), obj);
        });

        offlineReady = true;
        settledFlag = true;
        HUD_STATE.offlinePrecalc = offlineData;
        return true;
      }

      async function tryLoadOfflineCache() {
        if (typeof fetch !== 'function' || typeof BRIDGE_BASE_URL === 'undefined') return false;
        try {
          const res = await fetch(`${BRIDGE_BASE_URL}/api/precalc`, { cache: 'no-store' });
          if (!res.ok) return false;
          const data = await res.json();
          return applyOfflinePayload(data);
        } catch (_) {
          return false;
        }
      }

      function getBuild(champKey) {
        return offlineData?.builds?.[champKey] || null;
      }

      function getItemsForPhase(champKey, itemScale) {
        const b = getBuild(champKey);
        if (!b) return null;
        if (itemScale >= 0.85) return (b.items3 || []).slice();
        if (itemScale >= 0.65) return (b.items2 || b.items1 || []).slice();
        if (itemScale >= 0.45) return (b.items1 || []).slice();
        return [];
      }

      function getOffline1v1(champA, champB, phaseKey = 'lv6') {
        if (!offlineData) return null;
        if (champA === champB) return { prob: 50, short: 50, long: 50 };
        const buf = offlineData.laneBufs[phaseKey];
        if (!buf) return null;
        const idxA = offlineData.champToIdx[champA];
        const idxB = offlineData.champToIdx[champB];
        if (idxA === undefined || idxB === undefined) return null;
        const aFirst = idxA < idxB;
        const off = pairIndex(idxA, idxB, offlineData.N) * 3;
        const w = buf[off], s = buf[off + 1], l = buf[off + 2];
        return aFirst
          ? { prob: w, short: s, long: l }
          : { prob: 100 - w, short: 100 - s, long: 100 - l };
      }

      function getOfflineDuel(champA, champB, goalKey) {
        if (!offlineData) return null;
        const gKey = goalKey === 'safe' ? 'spike' : goalKey;
        const buf = offlineData.duelBufs[gKey];
        if (!buf) return null;
        if (champA === champB) return { aWins: false, draw: true, t: 20, m: 0, v: 0 };
        const idxA = offlineData.champToIdx[champA];
        const idxB = offlineData.champToIdx[champB];
        if (idxA === undefined || idxB === undefined) return null;
        const aFirst = idxA < idxB;
        const off = pairIndex(idxA, idxB, offlineData.N) * 3;
        const code = buf[off], t = buf[off + 1], m = buf[off + 2] / 100;
        if (code === 0) return { aWins: false, draw: true, t, m: 0, v: 0 };
        const aWins = aFirst ? (code === 1) : (code === 2);
        return { aWins, draw: false, t, m, v: aWins ? m : -m };
      }

      function getOfflineCrossover(champA, champB) {
        if (!offlineData || !offlineData.crossBuf || champA === champB) return null;
        const idxA = offlineData.champToIdx[champA];
        const idxB = offlineData.champToIdx[champB];
        if (idxA === undefined || idxB === undefined) return null;
        const aFirst = idxA < idxB;
        const off = pairIndex(idxA, idxB, offlineData.N) * 2;
        const rawType = offlineData.crossBuf[off];
        const lvl = offlineData.crossBuf[off + 1];
        const type = aFirst
          ? rawType
          : (rawType === 1 ? 2 : rawType === 2 ? 1 : rawType === 3 ? 4 : rawType === 4 ? 3 : 0);
        return { type, lvl };
      }

      async function triggerOfflineRebuild() {
        if (offlineRebuilding) return;
        offlineRebuilding = true;
        paintUi();
        try {
          const res = await fetch(`${BRIDGE_BASE_URL}/api/precalc/run`, { method: 'POST' });
          if (!res.ok) throw new Error('HTTP ' + res.status);
          const poll = async () => {
            try {
              const stRes = await fetch(`${BRIDGE_BASE_URL}/api/status`);
              const st = stRes.ok ? await stRes.json() : null;
              if (st && st.precalcRunning) {
                setTimeout(poll, 2000);
                return;
              }
            } catch (_) {}
            offlineRebuilding = false;
            const ok = await tryLoadOfflineCache();
            if (ok) { enqueueLive(); refreshScreens(); }
            paintUi();
          };
          setTimeout(poll, 2500);
        } catch (e) {
          offlineRebuilding = false;
          console.warn('Falha ao disparar recálculo offline:', e);
          paintUi();
        }
      }

      // ---------- alvo de referência ("campeão médio") calculado dos dados reais ----------
      const benchFinal = new Map();
      let benchBusy = false;
      const poolKeys = () => { const s = new Set(); ROLES.forEach(r => (ROLE_POOLS[r] || []).forEach(k => { if (HUD_STATE.championsByKey[k]) s.add(k); })); return [...s]; };
      const roleOf = k => ROLES.find(r => (ROLE_POOLS[r] || []).includes(k)) || 'MID';
      function staticBench(keys, lvl) {
        const mean = f => keys.reduce((sum, k) => sum + f(HUD_STATE.championsByKey[k].stats), 0) / keys.length;
        const aa = keys.reduce((sum, k) => {
          const s = HUD_STATE.championsByKey[k].stats, bin = HUD_STATE.champBinsByKey[k], cd = HUD_STATE.cdragonChampsByKey[k];
          const adpl = bin ? bin.adPerLevel : (cd && cd.adPerLevel != null ? cd.adPerLevel : (s.attackdamageperlevel > 0 ? s.attackdamageperlevel : 0));
          const ad = calcStatAtLevel(s.attackdamage, adpl, lvl);
          const as = s.attackspeed * (1 + (s.attackspeedperlevel * (lvl - 1) * (0.7025 + 0.0175 * (lvl - 1))) / 100);
          return sum + ad * as;
        }, 0) / keys.length;
        return {
          totalHp: mean(s => calcStatAtLevel(s.hp, s.hpperlevel, lvl)),
          totalArmor: mean(s => calcStatAtLevel(s.armor, s.armorperlevel, lvl)),
          totalMr: mean(s => calcStatAtLevel(s.spellblock, s.spellblockperlevel, lvl)),
          range: mean(s => s.attackrange), moveSpeed: mean(s => s.movespeed),
          incomingDpsEst: aa, isMultiTargetContext: false
        };
      }
      createBenchmarkTarget = function (lvl) {
        if (!CFG.derivedBenchmark) return orig.bench(lvl);
        const fin = benchFinal.get(lvl); if (fin) return fin;
        const keys = poolKeys();
        if (!keys.length) return orig.bench(lvl);
        const st = staticBench(keys, lvl);
        if (benchBusy || !settledFlag) return st;
        benchBusy = true;
        let dps = 0;
        try {
          const vals = [];
          keys.forEach(k => { try { vals.push(orig.eval(_mkSim(k, roleOf(k), lvl), lvl).dps); } catch (_) {} });
          dps = vals.length ? vals.reduce((x, y) => x + y, 0) / vals.length : 0;
        } finally { benchBusy = false; }
        const obj = { ...st, dps, incomingDpsEst: dps };
        reg(obj); benchFinal.set(lvl, obj);
        return obj;
      };

      // ---------- carregamento dos kits (CDragon 16.24 .bin + GameData) — fallback se não houver cache offline ----------
      const isSettled = k => {
        const binOk = HUD_STATE.champBinsByKey[k] || HUD_STATE.champBinsFailed.has(k);
        const cdOk = HUD_STATE.cdragonChampsByKey[k] || HUD_STATE.cdragonFailed.has(k);
        return !!(binOk && cdOk);
      };
      let forcedSettled = false, startedAt = 0, settledFlag = false;
      const loadQueue = []; const loadSeen = new Set(); let loading = 0;
      function requestKits(keys, front) {
        if (offlineReady) return;
        const add = [];
        keys.forEach(k => { if (!isSettled(k) && !loadSeen.has(k)) { loadSeen.add(k); add.push(k); } });
        if (front) loadQueue.unshift(...add); else loadQueue.push(...add);
        pumpLoads();
      }
      function pumpLoads() {
        while (loading < CFG.parallelKitLoads && loadQueue.length) {
          const k = loadQueue.shift(); loading++;
          Promise.resolve().then(() => ensureChampBinsLoaded([k])).catch(() => {}).finally(() => { loading--; pumpLoads(); touchUi(); });
        }
      }
      function pollSettle() {
        if (settledFlag) return;
        const pend = poolKeys().filter(k => !isSettled(k));
        if (!pend.length || (performance.now() - startedAt) > CFG.settleTimeoutMs) {
          if (pend.length) forcedSettled = true;
          onSettled(); return;
        }
        pend.forEach(k => { if (!HUD_STATE.champBinsPending.has(k) && !HUD_STATE.cdragonPending.has(k) && !loadQueue.includes(k)) loadSeen.delete(k); });
        requestKits(pend, false);
        touchUi();
        setTimeout(pollSettle, 800);
      }
      function clearObj(o) { for (const k in o) delete o[k]; }
      function onSettled() {
        if (settledFlag) return;
        settledFlag = true;
        benchFinal.clear(); evalCache.clear(); rankCache.clear(); laneCache.clear(); duelCache.clear(); genericCache.clear();
        try { clearObj(_roleLv6SimCache); clearObj(_rolePair1v1Cache); clearObj(_phaseEvalCache); clearObj(_banCache); } catch (_) {}
        genJobs();
        refreshScreens();
      }

      // ---------- fila com prioridade ----------
      const T_NOW = 0, T_FOCUS = 1, T_CTX = 2, T_BAN = 3, T_OTHER = 4, T_PICKS = 5, TIERS = 6;
      const tiers = Array.from({ length: TIERS }, () => []); const heads = new Array(TIERS).fill(0);
      const queued = new Map(); const finished = new Set();
      let total = 0, doneCount = 0, errors = 0, running = false, paused = false, busyMs = 0, lastLabel = '';
      function enqueue(id, tier, run, label) {
        if (finished.has(id)) return;
        const ex = queued.get(id);
        if (ex) { if (tier < ex.tier) { ex.tier = tier; tiers[tier].push(ex); } return; }
        const job = { id, tier, run, label: label || '', state: 0 };
        queued.set(id, job); tiers[tier].push(job); total++;
        wake();
      }
      const maxTier = () => settledFlag ? TIERS - 1 : T_NOW;
      function nextJob() {
        for (let t = 0, mt = maxTier(); t <= mt; t++) {
          const arr = tiers[t];
          while (heads[t] < arr.length) { const j = arr[heads[t]++]; if (j.state === 0 && j.tier === t) return j; }
          if (arr.length) { arr.length = 0; heads[t] = 0; }
        }
        return null;
      }
      function wake() { if (!running && !paused) { running = true; setTimeout(pump, 0); } }
      function pump() {
        if (paused) { running = false; return; }
        const hidden = typeof document !== 'undefined' && document.hidden === true;
        const slice = hidden ? CFG.sliceMsHidden : CFG.sliceMsVisible;
        const t0 = performance.now(); let did = false;
        bypassLane = true;
        try {
          while (performance.now() - t0 < slice) {
            const j = nextJob(); if (!j) break;
            did = true; j.state = 1; lastLabel = j.label;
            try { j.run(); } catch (e) { errors++; if (errors <= 3) console.warn('Pré-cálculo falhou em', j.id, e); }
            j.state = 2; queued.delete(j.id); finished.add(j.id); doneCount++;
          }
        } finally { bypassLane = false; }
        busyMs += performance.now() - t0;
        touchUi();
        if (did || nextJobPeek()) setTimeout(pump, hidden ? 0 : CFG.restMsVisible);
        else { running = false; onIdle(); }
      }
      function nextJobPeek() { for (let t = 0, mt = maxTier(); t <= mt; t++) for (let i = heads[t]; i < tiers[t].length; i++) { const j = tiers[t][i]; if (j.state === 0 && j.tier === t) return true; } return false; }
      function onIdle() { if (settledFlag && !offlineReady) refreshScreens(); touchUi(); }
      function promote(prefix, tier = T_NOW) {
        queued.forEach(j => { if (j.state === 0 && j.id.startsWith(prefix) && tier < j.tier) { j.tier = tier; tiers[tier].push(j); } });
        wake();
      }

      // ---------- conjuntos de trabalho ----------
      const poolOf = role => (ROLE_POOLS[role] || []).filter(k => HUD_STATE.championsByKey[k]);
      const ctx = () => {
        const d = HUD_STATE.draft, ri = ROLES.indexOf(d.userRole);
        return { role: d.userRole, enemy: (d.userSide === 'red' ? d.bluePicks : d.redPicks)[ri] || null };
      };
      function jobCand(c, role) {
        const cv = _candVsTarget(c, role, null);
        evaluatePlayerPower(_draftSimPlayer(c, 'MID'), 11);
        evaluatePlayerPower(cv.player, 11);
        _computePhases(c, role, cv.bestRune.keystoneId, null, null);
        _getRoleLv6Unit(c, role);
        _banThreat(c, role);
      }
      function jobKnown(c, e, role) {
        const eo = _enemyOptFor(e, role), cv = _candVsTarget(c, role, eo.eval);
        evaluateLaneMatchup1v1(cv.player, eo.player, cv.optEval, eo.eval);
        _computePhases(c, role, cv.bestRune.keystoneId, e, eo.player.keystoneId);
      }
      const goalKeys = () => Object.keys(PICK_GOALS);
      function genRole(role, base, withKnown) {
        const pool = poolOf(role);
        pool.forEach(c => enqueue(`cand|${c}|${role}`, base, () => jobCand(c, role), `${c} (${role})`));
        pool.forEach(c => enqueue(`eopt|${c}|${role}`, base, () => _enemyOptFor(c, role), `${c} (${role})`));
        for (let i = 0; i < pool.length; i++) for (let j = i + 1; j < pool.length; j++) {
          const a = pool[i], b = pool[j];
          enqueue(`duel|${a}|${b}|${role}`, base, () => _getCachedRole1v1Win(a, b, role), `${a} × ${b}`);
        }
        if (withKnown) pool.forEach(c => pool.forEach(e => { if (c !== e) enqueue(`known|${c}|${e}|${role}|`, base, () => jobKnown(c, e, role), `${c} × ${e}`); }));
      }
      function genBans(role, tier) {
        const pool = poolOf(role);
        pool.forEach(my => pool.forEach(k => { if (my !== k) enqueue(`banpair|${my}|${k}|${role}`, tier, () => _banPairVal(my, k, role), `ban ${my} × ${k}`); }));
      }
      function genPicks(role, tier) {
        const pool = poolOf(role);
        goalKeys().forEach(g => {
          const G = PICK_GOALS[g];
          pool.forEach(k => enqueue(`pkget|${g}|${k}|${role}`, tier, () => _pkGet(k, role, G), `pick ${g}: ${k}`));
          pool.forEach(a => pool.forEach(b => { if (a !== b) enqueue(`pkduel|${g}|${a}|${b}|${role}`, tier, () => _pkDuel(_pkGet(a, role, G), _pkGet(b, role, G)), `duelo ${g}: ${a} × ${b}`); }));
        });
      }
      let lastCtxSig = '';
      function genJobs() {
        if (!settledFlag || offlineReady) return;
        const { role, enemy } = ctx();
        lastCtxSig = role + '|' + enemy;
        const order = [role, ...ROLES.filter(r => r !== role)];
        order.forEach((r, i) => genRole(r, i === 0 ? T_CTX : T_OTHER, i === 0 || CFG.precomputeKnownGridAllRoles));
        ROLES.forEach(r => poolOf(r).forEach(k => enqueue(`bant|${k}|${r}`, T_BAN, () => _banThreat(k, r), `ameaça ${k}`)));
        genBans(role, T_BAN);
        order.forEach((r, i) => genPicks(r, T_PICKS));
        if (enemy) poolOf(role).forEach(c => { if (c !== enemy) enqueue(`known|${c}|${enemy}|${role}|`, T_FOCUS, () => jobKnown(c, enemy, role), `${c} × ${enemy}`); });
        enqueueLive();
      }
      function focus() {
        if (!settledFlag) { const { role } = ctx(); requestKits(poolOf(role), true); return; }
        const { role, enemy } = ctx(), sig = role + '|' + enemy;
        if (sig === lastCtxSig) return;
        lastCtxSig = sig;
        const pool = poolOf(role);
        if (offlineReady) {
          // Com cache offline, a matriz 173×173 já está pronta: só pré-aquece a runa exata contra o inimigo revelado
          if (enemy) {
            pool.forEach(c => { if (c !== enemy) enqueue(`known|${c}|${enemy}|${role}|`, T_FOCUS, () => jobKnown(c, enemy, role), `${c} × ${enemy}`); });
          }
          return;
        }
        genRole(role, T_CTX, true); genBans(role, T_BAN); genPicks(role, T_PICKS);
        pool.forEach(c => { enqueue(`cand|${c}|${role}`, T_CTX, () => jobCand(c, role)); });
        if (enemy) {
          requestKits([enemy], true);
          pool.forEach(c => { if (c !== enemy) enqueue(`known|${c}|${enemy}|${role}|`, T_FOCUS, () => jobKnown(c, enemy, role), `${c} × ${enemy}`); });
        }
      }

      // ---------- partida ao vivo / sandbox ----------
      const STAGES = [null, 3, 6, 18];
      const stageLvl = (p, st) => st === 18 ? (p.assignedRole === 'TOP' ? 20 : 18) : st;
      function enqueueLive() {
        if (!settledFlag) return;
        const m = HUD_STATE.currentMatch; if (!m || !m.blueTeam || !m.redTeam) return;
        const cur = (typeof document !== 'undefined' && document.getElementById('lane-eval-stage')?.value) || 'current';
        const curSt = cur === 'lvl3' ? 3 : cur === 'lvl6' ? 6 : cur === 'lvl18' ? 18 : null;
        STAGES.forEach(st => {
          const tier = st === curSt ? T_CTX : T_BAN;
          for (let i = 0; i < 5; i++) {
            const b = m.blueTeam[i], r = m.redTeam[i]; if (!b || !r) continue;
            const sig = playerSig(b, stageLvl(b, st)) + '#' + playerSig(r, stageLvl(r, st)) + '#' + b.keystoneId + '#' + r.keystoneId;
            enqueue(`live|${i}|${st}|${sig}`, tier, () => {
              const be = evaluatePlayerPower(b, stageLvl(b, st)), re = evaluatePlayerPower(r, stageLvl(r, st));
              ['short', 'mixed', 'long'].forEach(w => { rankAllKeystonesForMatchup(be, re, w); rankAllKeystonesForMatchup(re, be, w); });
              evaluateLaneMatchup1v1(b, r, be, re);
            }, `partida: rota ${ROLES[i]}`);
          }
        });
      }

      // ---------- memória genérica ----------
      function memo(key, fn) {
        const hit = genericCache.get(key); if (hit !== undefined) return hit;
        const v = fn(); genericCache.set(key, v); return v;
      }

      // ---------- tela: barra de progresso + controles (integrada ao rodapé #precalc-status-slot) ----------
      let uiEl = null, uiTimer = null, refreshTimer = null, lastUi = 0;
      function ensureUi() {
        if (uiEl || typeof document === 'undefined' || !document.body || !document.createElement) return;
        const slot = document.getElementById('precalc-status-slot');
        uiEl = document.createElement('div');
        if (!uiEl.style) return;
        uiEl.id = 'precalc-badge';
        if (slot) {
          slot.innerHTML = '';
          uiEl.style.cssText = 'display:flex;gap:8px;align-items:center;color:#a1a1aa;font:10px "JetBrains Mono",ui-monospace,monospace';
          slot.appendChild(uiEl);
        } else {
          uiEl.style.cssText = 'position:fixed;left:12px;bottom:12px;z-index:9998;display:flex;gap:8px;align-items:center;padding:6px 10px;border-radius:10px;background:#12141c;border:1px solid rgba(255,255,255,.12);color:#d4d4d8;font:11px ui-monospace,monospace;box-shadow:0 6px 20px rgba(0,0,0,.45)';
          document.body.appendChild(uiEl);
        }
        uiEl.addEventListener && uiEl.addEventListener('click', e => {
          const a = e.target && e.target.getAttribute && e.target.getAttribute('data-act');
          if (a === 'pause') { paused = !paused; if (!paused) wake(); touchUi(); }
          if (a === 'reset') restart();
          if (a === 'rebuild') triggerOfflineRebuild();
          if (a === 'report' && typeof window !== 'undefined' && window.open) window.open(`${BRIDGE_BASE_URL}/api/precalc/report`, '_blank');
        });
      }
      function touchUi() {
        if (uiTimer) return;
        const wait = Math.max(0, CFG.uiRefreshMs - (performance.now() - lastUi));
        uiTimer = setTimeout(() => { uiTimer = null; paintUi(); }, wait);
      }
      function paintUi() {
        lastUi = performance.now(); ensureUi(); if (!uiEl) return;
        const btnStyle = 'padding:1px 7px;border-radius:5px;background:rgba(255,255,255,0.06);border:1px solid rgba(255,255,255,0.08);color:#d4d4d8;cursor:pointer';
        if (offlineRebuilding) {
          uiEl.innerHTML = `<span style="color:#fbbf24">●</span><span>Recalculando matriz offline no PC (multi-core)...</span>`;
          return;
        }
        if (offlineReady && offlineData) {
          const patchTag = offlineData.cdragonPatch ? `CDragon ${offlineData.cdragonPatch}` : (offlineData.ddVersion || '');
          const patchWarn = (HUD_STATE.cdragonPatch && offlineData.cdragonPatch && HUD_STATE.cdragonPatch !== offlineData.cdragonPatch) ? ' (patch novo!)' : '';
          uiEl.innerHTML = `<span style="color:#34d399">●</span><span style="color:#d4d4d8">Matriz Offline ${patchTag}${patchWarn}</span><span style="color:#52525b">·</span><span>${offlineData.N} campeões · ${offlineData.totalPairs.toLocaleString('pt-BR')} pares</span>` +
            `<button data-act="report" title="Abrir relatório matemático do patch" style="${btnStyle}">Relatório</button>` +
            `<button data-act="rebuild" title="Rodar precalcular_offline.js novamente no PC" style="${btnStyle}">Recalcular</button>`;
          return;
        }
        const pool = poolKeys(), settledN = pool.filter(isSettled).length;
        let txt, color = '#a1a1aa';
        if (!settledFlag) { txt = `Carregando kits reais ${settledN}/${pool.length}`; color = '#fbbf24'; }
        else if (doneCount < total) {
          const rate = doneCount / Math.max(1, busyMs / 1000), eta = Math.round((total - doneCount) / Math.max(1, rate));
          txt = `${paused ? 'Pausado' : 'Calculando'} ${doneCount.toLocaleString('pt-BR')}/${total.toLocaleString('pt-BR')} (${Math.round(100 * doneCount / total)}%) · ~${eta}s${lastLabel ? ' · ' + lastLabel : ''}`;
          color = '#38bdf8';
        } else { txt = `Tudo pré-calculado (${doneCount.toLocaleString('pt-BR')} cálculos)`; color = '#34d399'; }
        uiEl.innerHTML = `<span style="color:${color}">●</span><span>${txt}</span>` +
          (settledFlag ? `<button data-act="pause" style="${btnStyle}">${paused ? 'Continuar' : 'Pausar'}</button>` : '') +
          `<button data-act="reset" title="Descarta tudo e recalcula do zero" style="${btnStyle}">Reset</button>`;
      }
      function refreshScreens() {
        if (refreshTimer) return;
        refreshTimer = setTimeout(() => {
          refreshTimer = null;
          try {
            if (HUD_STATE.activePhase === 'draft') { recalculateDraftOracle(); }
            else if (HUD_STATE.activePhase === 'live') { recalculateLiveMatch(); }
          } catch (e) { console.warn('Atualização pós-cálculo:', e); }
        }, 120);
      }
      let refreshUiTimer = null;
      function refreshBansUi() {
        if (refreshUiTimer) return;
        refreshUiTimer = setTimeout(() => { refreshUiTimer = null; try { renderPickAdvisor(HUD_STATE._lastScored, HUD_STATE._lastEnemy); renderBanRecommendations(); } catch (_) {} }, CFG.uiRefreshMs);
      }

      // ---------- ciclo de vida ----------
      function reset() {
        evalCache.clear(); rankCache.clear(); laneCache.clear(); duelCache.clear(); genericCache.clear(); benchFinal.clear();
        tiers.forEach(a => { a.length = 0; }); heads.fill(0); queued.clear(); finished.clear(); total = 0; doneCount = 0; errors = 0; busyMs = 0;
        try { clearObj(_roleLv6SimCache); clearObj(_rolePair1v1Cache); clearObj(_phaseEvalCache); clearObj(_banCache); } catch (_) {}
        loadSeen.clear(); loadQueue.length = 0; settledFlag = false; forcedSettled = false; lastCtxSig = '';
        offlineData = null; offlineReady = false;
      }
      async function start() {
        reset(); startedAt = performance.now();
        registerHooksOnce();
        paintUi();

        // 1) Tenta carregar instantaneamente do cache offline em disco (via lol_bridge.js)
        const loadedOffline = await tryLoadOfflineCache();
        if (loadedOffline) {
          enqueueLive();
          refreshScreens();
          paintUi();
          return;
        }

        // 2) Fallback: sem cache offline, carrega kits e pré-calcula no navegador
        const { role } = ctx();
        const order = [role, ...ROLES.filter(r => r !== role)];
        order.forEach(r => requestKits(poolOf(r), false));
        setTimeout(pollSettle, 300);
        paintUi();
      }
      function restart() { start(); }
      let hooked = false;
      function registerHooksOnce() {
        if (hooked) return; hooked = true;
        registerOracleHook('recalculateDraftOracle', 'before', focus);
        registerOracleHook('recalculateLiveMatch', 'after', () => { try { enqueueLive(); } catch (_) {} });
        if (typeof document !== 'undefined' && document.addEventListener) document.addEventListener('visibilitychange', () => wake());
      }

      return {
        CFG, T_NOW, start, restart, focus, promote, enqueue, memo, kit, wake,
        refreshBansUi, setMemo(on) { memoOn = !!on; },
        hasOffline: () => offlineReady,
        offline: () => offlineData,
        getBuild,
        getItemsForPhase,
        getOffline1v1,
        getOfflineDuel,
        getOfflineCrossover,
        getMedianTeam: () => offlineData?.medianTeam || null,
        getNash: (role) => offlineData?.nashMeta?.[role] || null,
        getOffMeta: (role) => offlineData?.offMeta?.[role] || null,
        getBotDuos: () => offlineData?.botDuos || null,
        triggerOfflineRebuild,
        stats() { return { offline: offlineReady, settled: settledFlag, total, done: doneCount, errors, busyMs: Math.round(busyMs), caches: { eval: evalCache.size, rank: rankCache.size, lane: laneCache.size, duel: duelCache.size, generic: genericCache.size }, hitRates: { eval: [evalCache.hit, evalCache.miss], rank: [rankCache.hit, rankCache.miss], lane: [laneCache.hit, laneCache.miss], duel: [duelCache.hit, duelCache.miss] } }; },
        _forceSettle() { forcedSettled = true; onSettled(); },
        _nextForTest() { const j = nextJob(); if (!j) return null; j.state = 1; return { id: j.id, run: () => { bypassLane = true; try { j.run(); } finally { bypassLane = false; j.state = 2; queued.delete(j.id); finished.add(j.id); doneCount++; } } }; },
        _idle() { return settledFlag && !nextJobPeek(); }
      };
    })();