/**
 * ============================================================================
 * ORACLE — PRÉ-CÁLCULO OFFLINE MULTI-CORE v4 (100% DIRIGIDO PELA API)
 * ZERO nomes de campeões chumbados | ZERO IDs de itens chumbados
 * ============================================================================
 * Uso:
 *   node precalcular_offline.js           -> calcula tudo e salva cache/oracle_precalc.json + cache/relatorio_patch.md
 *   node precalcular_offline.js --auto    -> pula se o cache v4 do patch atual já existir
 *   ORACLE_WORKERS=6 node precalcular_offline.js -> limita nº de núcleos usados
 */
'use strict';

const dns = require('dns');
try { dns.setDefaultResultOrder('ipv4first'); } catch (_) {}

const https = require('https');
const fs = require('fs');
const path = require('path');
const os = require('os');
const vm = require('vm');
const { Worker, isMainThread, parentPort, workerData } = require('worker_threads');

const FORMAT_VERSION = 2; // Mantém compatibilidade total com js/10_precalculo.js
const ENGINE_VERSION = 4; // Motor 100% API
const CDRAGON_PATCH = '16.24';
const CDRAGON_RAW_BASE = `https://raw.communitydragon.org/${CDRAGON_PATCH}`;
const ROOT = __dirname;
const CACHE_DIR = path.join(ROOT, 'cache');
const OFFLINE_DIR = path.join(CACHE_DIR, `offline_${CDRAGON_PATCH}`);
const OFFLINE_CATALOG_DIR = path.join(OFFLINE_DIR, 'catalog');
const OFFLINE_BINS_DIR = path.join(OFFLINE_DIR, 'bins');
const OFFLINE_CHAMPS_DIR = path.join(OFFLINE_DIR, 'champions');
const OFFLINE_ASSETS_DIR = path.join(OFFLINE_DIR, 'assets');
const OFFLINE_VENDOR_DIR = path.join(OFFLINE_DIR, 'vendor');
const KITS_CACHE_DIR = path.join(CACHE_DIR, 'kits');
const OUT_FILE = path.join(CACHE_DIR, 'oracle_precalc.json');
const REPORT_FILE = path.join(CACHE_DIR, 'relatorio_patch.md');

function binHasDamage(bin) {
  return !!bin && Array.isArray(bin.spells) && bin.spells.some((sp) =>
    sp && (
      sp.hasDamage ||
      (Array.isArray(sp.damageInstances) && sp.damageInstances.length > 0) ||
      [sp.baseDmg, sp.adRatio, sp.bonusAdRatio, sp.apRatio, sp.targetHpPct]
        .some((a) => Array.isArray(a) && a.some((v) => v > 0))
    )
  );
}
function cdragonHasDamage(cd) {
  return !!cd && Array.isArray(cd.parsedSpells) && cd.parsedSpells.some((sp) =>
    sp && (sp.hasDamageTag || [sp.baseDmg, sp.adRatio, sp.bonusAdRatio, sp.apRatio, sp.targetHpPct]
      .some((a) => Array.isArray(a) && a.some((v) => v > 0)))
  );
}
function kitHasDamage(bin, cd) {
  return binHasDamage(bin) || cdragonHasDamage(cd) || Boolean(bin?.passiveMeta?.onHitFormula);
}

const ENGINE_FILES = [
  '01_estado_e_dados',
  '02_conexao_bridge_e_draft',
  '03_motor_de_recomendacao',
  '05_modais_e_selecao',
  '06_calculo_de_atributos',
  '07_otimizador_de_runas',
  '08_simulador_team_fight',
  '09_edicao_modos_analise_picks'
].map((n) => path.join(ROOT, 'js', `${n}.js`));

const BENCH_LEVELS = [1, 3, 4, 6, 9, 10, 11, 12, 13, 16, 18, 20];
const CURVE_LEVELS = [
  { lvl: 1, items: 0 },
  { lvl: 3, items: 0 },
  { lvl: 6, items: 0 },
  { lvl: 9, items: 0 },
  { lvl: 11, items: 1 },
  { lvl: 13, items: 2 },
  { lvl: 16, items: 3 },
  { lvl: 18, items: 3 }
];
const LANE_PHASES = [
  { key: 'lv3', lvl: 3, items: 0 },
  { key: 'lv4', lvl: 4, items: 0 },
  { key: 'lv6', lvl: 6, items: 0 },
  { key: 'lv11', lvl: 11, items: 1 },
  { key: 'lv16', lvl: 16, items: 3 }
];
const DUEL_PHASES = [
  { key: 'early', lvl: 3, items: 0 },
  { key: 'spike', lvl: 6, items: 0 },
  { key: 'mid', lvl: 11, items: 1 },
  { key: 'late', lvl: 18, items: 3 }
];

// ---------- VM isolada com o motor 100% API do HUD ----------
function createEngineVm(state) {
  const noop = () => {};
  const dummyEl = new Proxy(noop, {
    get(_, k) {
      if (k === Symbol.toPrimitive) return () => '';
      if (k === 'classList') return { add: noop, remove: noop, toggle: noop, contains: () => false };
      if (k === 'style' || k === 'dataset') return {};
      if (k === 'value') return 'ALL';
      if (k === 'children' || k === 'childNodes') return [];
      if (k === 'querySelectorAll') return () => [];
      if (k === 'then') return undefined;
      return dummyEl;
    },
    set: () => true,
    apply: () => dummyEl
  });

  const ctx = {
    console: { log: noop, warn: noop, error: console.error, info: noop },
    document: new Proxy(
      {
        getElementById: () => dummyEl,
        querySelector: () => dummyEl,
        querySelectorAll: () => [],
        createElement: () => dummyEl,
        body: dummyEl,
        hidden: false,
        addEventListener: noop
      },
      { get: (t, k) => (k in t ? t[k] : dummyEl) }
    ),
    localStorage: { getItem: () => null, setItem: noop, removeItem: noop },
    performance,
    setTimeout: () => 0,
    clearTimeout: noop,
    setInterval: () => 0,
    clearInterval: noop,
    addEventListener: noop,
    fetch: () => Promise.reject(new Error('offline-vm')),
    URLSearchParams,
    Promise,
    Math,
    JSON,
    Set,
    Map,
    WeakMap,
    Object,
    Array,
    Date,
    Number,
    String,
    Boolean,
    RegExp,
    Error
  };
  ctx.window = ctx;
  ctx.globalThis = ctx;
  ctx.window.location = { search: '', protocol: 'http:', hostname: '127.0.0.1', origin: 'http://127.0.0.1:3007' };

  vm.createContext(ctx);
  for (const file of ENGINE_FILES) {
    vm.runInContext(fs.readFileSync(file, 'utf8'), ctx, { filename: file });
  }

  if (state) {
    ctx.__INIT_STATE__ = state;
    vm.runInContext(
      `(() => {
        const S = __INIT_STATE__;
        HUD_STATE.ddVersion = S.ddVersion;
        HUD_STATE.championsByKey = S.championsByKey;
        HUD_STATE.championsById = S.championsById;
        HUD_STATE.runesById = S.runesById;
        HUD_STATE.summonersById = S.summonersById;
        HUD_STATE.itemsById = S.itemsById;
        HUD_STATE.champBinsByKey = S.binsByKey || {};
        HUD_STATE.cdragonChampsByKey = S.cdragonChampsByKey || {};

        // Parseia todos os itens e popula GRIEVOUS_WOUNDS_ITEMS direto do XML da API
        Object.entries(HUD_STATE.itemsById).forEach(([id, it]) => {
          it._parsedStats = parseExtendedItemStats(it);
          if (it._parsedStats.hasGrievous) GRIEVOUS_WOUNDS_ITEMS.add(String(id));
        });

        // Reconcilia todos os campeões na VM do worker para popular AOE_CC_PROFILES, ENCHANTER_CHAMPS, etc. 100% da API
        if (typeof reconcileChampionApiKit === 'function') {
          Object.keys(HUD_STATE.championsByKey).forEach(k => {
            if (HUD_STATE.champBinsByKey[k] && HUD_STATE.cdragonChampsByKey[k]) {
              HUD_STATE.champBinsByKey[k].reconciled = false;
              reconcileChampionApiKit(k);
            }
          });
        }

        if (S.benchmarks) {
          const _origBench = createBenchmarkTarget;
          createBenchmarkTarget = function (lvl) {
            return S.benchmarks[lvl] || _origBench(lvl);
          };
        }
      })();`,
      ctx
    );
    delete ctx.__INIT_STATE__;
  }

  return ctx;
}

// ============================================================================
// WORKER THREADS
// ============================================================================
if (!isMainThread) {
  const { task, state } = workerData;
  const ctx = createEngineVm(state);

  // --- TASK 1: Otimizar builds coerentes 100% pela API + botas + ouro/poder + runas + feitiços + curva 1->18 ---
  if (task === 'optimize_builds') {
    ctx.__JOB__ = {
      champs: workerData.champs,
      shopItems: workerData.shopItems,
      bootItems: workerData.bootItems,
      classOpps: workerData.classOpps,
      curveLevels: CURVE_LEVELS
    };
    const result = vm.runInContext(
      `(() => {
        const { champs, shopItems, bootItems, classOpps, curveLevels } = __JOB__;
        const roleOf = k => ROLES.find(r => (ROLE_POOLS[r] || []).includes(k)) || 'MID';

        const getRoleSpellPool = (role) => {
          if (role === 'JNG') return [11];
          if (role === 'TOP') return [12, 14, 6, 3];
          if (role === 'MID') return [12, 14, 21, 6, 3];
          if (role === 'ADC') return [21, 7, 1, 6];
          if (role === 'SUP') return [14, 3, 7];
          return [12, 14, 21, 3];
        };

        const mkPlayer = (k, role, lvl, ksId, items, spell2Override = null) => {
          const c = HUD_STATE.championsByKey[k];
          const prof = getChampTacticalProfile(c);
          const rec = ARCHETYPE_RECOMMENDATIONS[prof.primaryTag] || ARCHETYPE_RECOMMENDATIONS.Fighter;
          return {
            champKey: k, level: lvl, spell1Id: 4,
            spell2Id: spell2Override != null ? spell2Override : (role === 'JNG' ? 11 : rec.spell2),
            keystoneId: ksId || rec.keystoneId,
            items: items.slice(), kills: 0, deaths: 0, assists: 0, assignedRole: role
          };
        };

        const itemHasParsedPassive = (ext) => Boolean(
          ext && (
            ext.hasSpellblade || ext.hasOnHitCurrentHp || ext.hasOnHitThirdAttack || ext.hasOnHitGeneric ||
            ext.burnMaxHpPctSec > 0 || ext.combatDmgAmpMax > 0 || ext.armorShredPct > 0 || ext.hasSpellBurst ||
            ext.hasTwoHitShield || ext.hasFirstHitCritHeal || ext.hasLifeline || ext.hasImmolate ||
            ext.hasThorns || ext.hasActiveAoE || ext.hasAllyShieldOrHeal || ext.hasStasis ||
            ext.hasSpellShield || ext.apMultPct > 0 || ext.hasExecuteLowHp ||
            ext.enemyAsSlowPct > 0 || ext.critDmgRedPct > 0
          )
        );

        // Classificação 100% derivada da AST do .bin e stats da API (ZERO nomes de campeões ou IDs de itens!)
        const analyzeChampItemAffinity = (k, role) => {
          const c = HUD_STATE.championsByKey[k];
          const tags = c.tags || ['Fighter'];
          const primary = tags[0] || 'Fighter';
          const prof = getChampTacticalProfile(c);
          const bin = HUD_STATE.champBinsByKey[k];
          const cd = HUD_STATE.cdragonChampsByKey[k];
          const cp = getChampionCombatProfile(c, bin, cd);

          let maxApRatio = 0, maxAdRatio = 0;
          const inspectFormula = (f) => {
            if (!f) return;
            for (const v of (f.ap || [])) if (v > maxApRatio) maxApRatio = v;
            for (const v of (f.tAd || [])) if (v > maxAdRatio) maxAdRatio = v;
            for (const v of (f.bAd || [])) if (v > maxAdRatio) maxAdRatio = v;
          };
          (bin?.spells || []).forEach(sp => {
            (sp?.damageInstances || []).forEach(di => inspectFormula(di.formula));
            (sp?.healFormulas || []).forEach(hf => inspectFormula(hf.formula));
            (sp?.shieldFormulas || []).forEach(sf => inspectFormula(sf.formula));
          });
          if (bin?.passiveMeta) {
            inspectFormula(bin.passiveMeta.onHitFormula);
            inspectFormula(bin.passiveMeta.shieldFormula);
            inspectFormula(bin.passiveMeta.healFormula);
            inspectFormula(bin.passiveMeta.bleedPerStackFormula);
          }

          const isEnch = Boolean(cp.isEnchanter);
          const isMarksman = tags.includes('Marksman');
          const isMage = primary === 'Mage' || (tags.includes('Mage') && !isMarksman && primary !== 'Tank');
          const isTank = primary === 'Tank';
          const isAssassin = primary === 'Assassin' && !isTank;
          const isFighter = primary === 'Fighter';
          const usesMana = (c.stats?.mp || 0) > 10 && String(c.partype || '').toLowerCase().includes('mana');

          const hasApScale = maxApRatio >= 0.25 || isMage || isEnch;
          const hasAdScale = maxAdRatio >= 0.25 || isMarksman || isFighter || (isAssassin && !prof.dmgType.includes('AP'));
          const isApPrimary = (prof.dmgType.includes('AP') || isMage || isEnch || (maxApRatio >= 0.45 && maxAdRatio < 0.25)) && !isMarksman;
          const isPureAp = isApPrimary && maxAdRatio < 0.30 && cp.aaUptime < 0.65;
          const isPureAd = !isApPrimary && maxApRatio < 0.35 && !isTank && !isEnch;
          const isHybrid = hasApScale && hasAdScale && (maxApRatio >= 0.35 && maxAdRatio >= 0.35);

          return {
            c, tags, primary, cp, role, usesMana,
            isEnch, isMarksman, isMage, isTank, isAssassin, isFighter,
            isApPrimary, isPureAp, isPureAd, isHybrid
          };
        };

        // Filtra itens coerentes usando SOMENTE stats, tags, XML e preço da API
        const getCoherentShopItems = (aff) => {
          const { role, usesMana, isEnch, isMarksman, isMage, isTank, isAssassin, isPureAp, isPureAd, isHybrid, cp, tags } = aff;

          const filtered = shopItems.filter(id => {
            const it = HUD_STATE.itemsById[id];
            if (!it) return false;
            const st = it.stats || {};
            const ext = it._parsedStats || {};
            const gold = it.gold?.total || 3000;
            const ad = st.FlatPhysicalDamageMod || 0;
            const ap = st.FlatMagicDamageMod || 0;
            const crit = (st.FlatCritChanceMod || 0) * 100;
            const as = (st.PercentAttackSpeedMod || 0) * 100;
            const hp = st.FlatHPPoolMod || 0;
            const arm = st.FlatArmorMod || 0;
            const mr = st.FlatSpellBlockMod || 0;
            const mana = st.FlatMPPoolMod || 0;
            const res = arm + mr;
            const hsPow = ext.healShieldPowerPct || 0;
            const isPureTankItem = ad === 0 && ap === 0 && as === 0 && crit === 0 && hsPow === 0 && (res >= 30 || hp >= 350);
            const isOnHitAaItem = ext.hasOnHitCurrentHp || ext.hasOnHitThirdAttack;

            // Sem mana: evita comprar itens caros cujo orçamento está preso em Mana
            if (!usesMana && mana >= 400 && !isTank) return false;

            // Economia de suporte (encantadores / suportes tanques jogam com itens de custo reduzido)
            if (role === 'SUP' && (isEnch || isTank || tags[0] === 'Support') && !isMage) {
              if (gold > 2750) return false;
            }

            // Encantadores: apenas itens de suporte/AP/cura&escudo (nunca Espinhos, AD, Crítico ou On-Hit)
            if (isEnch) {
              if (isPureTankItem || ad > 0 || crit > 0 || ext.lethality > 0 || isOnHitAaItem || ext.hasThorns || ext.hasImmolate) return false;
              if (ap === 0 && hsPow === 0 && !ext.hasAllyShieldOrHeal) return false;
            }

            // Crítico puro (sem HP/Resistência/AS) só para quem usa AA em alta taxa: bloqueia Nasus/Rengar de crítico puro
            if (!isMarksman && !isMage && !isEnch && crit > 0 && hp === 0 && res === 0 && as === 0 && cp.aaUptime < 0.80) return false;
            // Atiradores: item sem crítico/AS/AP/on-hit (itens de assassino, visão ou utilidade) não entra, de qualquer preço (v4.1.10: antes só <= 2600g e a Glaive Sombria de 2800g passava)
            if (isMarksman && crit === 0 && as === 0 && ap === 0 && !isOnHitAaItem) return false;

            // Magos / Atiradores / Assassinos nunca fazem 1º item puro de Tanque (resolve Ahri de Espinhos!)
            if (isMage || isMarksman || isAssassin) {
              if (isPureTankItem || ext.hasThorns || ext.hasImmolate) return false;
            }

            // v4.1.11: item de tanque puro (vida/resistência sem dano, ex.: Warmog) só para quem tem a tag Tank (antes passava para duelistas: Fiora, Irelia, Gwen)
            if (isPureTankItem && !tags.includes('Tank')) return false;

            // Atiradores: priorizam dano/crit/AS/pen (evita itens de bruiser de armadura/HP alto sem crit/AS, ex: Jhin de Dança da Morte)
            if (isMarksman) {
              if ((arm >= 35 || mr >= 35) && crit === 0 && as === 0) return false;
              if (hp >= 300 && crit === 0 && as === 0 && ap === 0) return false;
            }

            // AP puros nunca compram AD, Crítico, Letalidade, Pen. Armadura ou On-Hit físico
            if (isPureAp) {
              if (ad > 0 || crit > 0 || ext.lethality > 0 || ext.armorPenPct > 0 || isOnHitAaItem) return false;
              if (as >= 25 && ap < 40) return false;
            }

            // AD puros nunca compram AP, Pen. Mágica ou Poder de Cura/Escudo
            if (isPureAd) {
              if (ap >= 30 || ext.magicPenFlat > 0 || ext.magicPenPct > 0 || hsPow > 0) return false;
            }

            // Assassinos AD puros (baixo aaUptime): evita itens de tanque/crítico puro sem AD/letalidade
            if (isAssassin && isPureAd && cp.aaUptime < 0.72) {
              if (ad === 0 && ext.lethality === 0) return false;
              if (crit > 0 && ext.lethality === 0 && !ext.hasExecuteLowHp) return false;
            }

            // Casters de baixo AA (< 0.55) não-atiradores não compram Crítico nem On-Hit de AA
            if (cp.aaUptime < 0.55 && !isMarksman) {
              if (crit > 0 || isOnHitAaItem) return false;
              if (as >= 25 && ap === 0 && hp === 0 && res === 0) return false;
            }

            // Tanques puros priorizam HP/Resistências/Imolar/Utilidade — não glass-cannon de AD/Crit/Lethality
            if (isTank && !isHybrid) {
              if (crit > 0 || ext.lethality > 0 || isOnHitAaItem) return false;
              if (hp === 0 && res === 0 && (ad >= 40 || ap >= 80)) return false;
            }

            return true;
          });

          return filtered.length >= 5 ? filtered : shopItems;
        };

        const oppByLvl = {};
        [1, 3, 6, 9, 11, 13, 16, 18].forEach(lvl => {
          oppByLvl[lvl] = classOpps.map(o => {
            const p = {
              champKey: o.key, level: lvl, spell1Id: 4, spell2Id: o.spell2Id,
              keystoneId: o.ks6, items: (o.itemsByLvl && o.itemsByLvl[lvl]) ? o.itemsByLvl[lvl].slice() : [],
              kills: 0, deaths: 0, assists: 0, assignedRole: o.role
            };
            return { p, ev: evaluatePlayerPower(p, lvl) };
          });
        });

        const bestKs = (k, role, lvl, items) => {
          const baseP = mkPlayer(k, role, lvl, 8010, items);
          const baseEv = evaluatePlayerPower(baseP, lvl);
          const ranked = rankAllKeystonesForMatchup(baseEv, createBenchmarkTarget(lvl), 'mixed');
          return {
            best: ranked.results[0]?.keystoneId || 8010,
            top3: ranked.results.slice(0, 3).map(r => [r.keystoneId, Number(r.score.toFixed(1))])
          };
        };

        const avgWinVsOpps = (p, ev, opps) => {
          let sum = 0;
          for (let j = 0; j < opps.length; j++) {
            sum += evaluateLaneMatchup1v1(p, opps[j].p, ev, opps[j].ev).blueLaneProb;
          }
          return sum / opps.length;
        };

        const pickBestNextItem = (aff, lvl, ksId, currentItems, coherentPool, computeGoldSpike = false) => {
          const { c, role, isMarksman, isMage, isAssassin, isEnch, isTank } = aff;
          const k = c.id;
          const used = new Set(currentItems);
          const opps = oppByLvl[lvl];
          const bp = mkPlayer(k, role, lvl, ksId, currentItems);
          const bpEv = evaluatePlayerPower(bp, lvl);
          const baseWin = avgWinVsOpps(bp, bpEv, opps);
          const baseDps = Math.max(1, bpEv.dps);
          const baseBurst = Math.max(1, bpEv.burst);

          const scored = [];
          for (let i = 0; i < coherentPool.length; i++) {
            const id = coherentPool[i];
            if (used.has(id)) continue;
            const p = mkPlayer(k, role, lvl, ksId, [...currentItems, id]);
            const ev = evaluatePlayerPower(p, lvl);
            const it = HUD_STATE.itemsById[id];
            const ext = it?._parsedStats || {};
            const gold = it?.gold?.total || 3000;
            const hasPassive = itemHasParsedPassive(ext);
            const utilVal = (ext.healShieldPowerPct || 0) * 18 + (ext.hasAllyShieldOrHeal ? 180 : 0) + (ext.abilityHaste || 0) * 4;
            scored.push({
              id, p, ev, ext, hasPassive, utilVal,
              dps: ev.dps, burst: ev.burst, ehp: ev.ehp, prod: ev.dps * ev.ehp,
              gold, goldEff: (ev.dps * ev.ehp) / gold
            });
          }

          const finalistIds = new Set();
          scored.slice().sort((a, b) => b.dps - a.dps).slice(0, 6).forEach(x => finalistIds.add(x.id));
          scored.slice().sort((a, b) => b.burst - a.burst).slice(0, 5).forEach(x => finalistIds.add(x.id));
          scored.slice().sort((a, b) => b.ehp - a.ehp).slice(0, 5).forEach(x => finalistIds.add(x.id));
          scored.slice().sort((a, b) => b.prod - a.prod).slice(0, 6).forEach(x => finalistIds.add(x.id));
          scored.filter(x => x.hasPassive).sort((a, b) => b.prod - a.prod).slice(0, 10).forEach(x => finalistIds.add(x.id));
          if (isEnch) {
            scored.slice().sort((a, b) => b.utilVal - a.utilVal).slice(0, 8).forEach(x => finalistIds.add(x.id));
          }
          if (computeGoldSpike) {
            scored.slice().sort((a, b) => b.goldEff - a.goldEff).slice(0, 5).forEach(x => finalistIds.add(x.id));
          }

          // Função objetivo coerente com o papel em partida real (carries valorizam DPS/Burst; encantadores valorizam utilidade/escudos; bruisers/tanks valorizam 1v1+EHP)
          const evalItemObjective = (item, win1v1) => {
            const dpsGainPct = ((item.dps - baseDps) / baseDps) * 100;
            const burstGainPct = ((item.burst - baseBurst) / baseBurst) * 100;
            if (isEnch) {
              return win1v1 * 0.55 + (item.utilVal / 15) * 0.45;
            }
            if (isMarksman) {
              return win1v1 * 0.62 + dpsGainPct * 0.24 + burstGainPct * 0.06;
            }
            if (isMage || isAssassin) {
              return win1v1 * 0.62 + burstGainPct * 0.16 + dpsGainPct * 0.14;
            }
            if (isTank) {
              const ehpGainPct = ((item.ehp - Math.max(1, bpEv.ehp)) / Math.max(1, bpEv.ehp)) * 100;
              return win1v1 * 0.72 + ehpGainPct * 0.14;
            }
            return win1v1;
          };

          let bestId = null, bestObj = -Infinity, bestWin = 50;
          let bestGoldSpike = null;
          for (const item of scored) {
            if (!finalistIds.has(item.id)) continue;
            const avg = avgWinVsOpps(item.p, item.ev, opps);
            const obj = evalItemObjective(item, avg);
            if (obj > bestObj) { bestObj = obj; bestWin = avg; bestId = item.id; }
            if (computeGoldSpike) {
              const gain = avg - baseWin;
              const per1k = (gain / Math.max(1, item.gold)) * 1000;
              if (!bestGoldSpike || per1k > bestGoldSpike.per1k) {
                bestGoldSpike = { id: item.id, gold: item.gold, gain: Number(gain.toFixed(1)), per1k: Number(per1k.toFixed(2)) };
              }
            }
          }
          return { bestId, bestWin, bestGoldSpike };
        };

        const pickBestBoot = (k, role, lvl, ksId, baseItems) => {
          const opps = oppByLvl[lvl];
          let bestId = null, bestWin = -1;
          for (const bid of bootItems) {
            const p = mkPlayer(k, role, lvl, ksId, [...baseItems, bid]);
            const ev = evaluatePlayerPower(p, lvl);
            const avg = avgWinVsOpps(p, ev, opps);
            if (avg > bestWin) { bestWin = avg; bestId = bid; }
          }
          return bestId;
        };

        const out = {};
        for (const k of champs) {
          const role = roleOf(k);
          const aff = analyzeChampItemAffinity(k, role);
          const coherentPool = getCoherentShopItems(aff);
          const k3 = bestKs(k, role, 3, []);
          const k4 = bestKs(k, role, 4, []);
          const k6 = bestKs(k, role, 6, []);

          const r1 = pickBestNextItem(aff, 11, k6.best, [], coherentPool, true);
          const build1 = r1.bestId ? [r1.bestId] : [];
          const k11 = bestKs(k, role, 11, build1);

          const r2 = pickBestNextItem(aff, 13, k11.best, build1, coherentPool, false);
          const build2 = r2.bestId ? [...build1, r2.bestId] : build1.slice();

          const r3 = pickBestNextItem(aff, 16, k11.best, build2, coherentPool, false);
          const build3 = r3.bestId ? [...build2, r3.bestId] : build2.slice();
          const k16 = bestKs(k, role, 16, build3);
          const k18 = bestKs(k, role, 18, build3);

          const bestBoot = pickBestBoot(k, role, 11, k11.best, build1);

          const baseTpP = mkPlayer(k, role, 6, k6.best, [], 12);
          const baseTpEv = evaluatePlayerPower(baseTpP, 6);
          const tpWin = avgWinVsOpps(baseTpP, baseTpEv, oppByLvl[6]);
          const spellPool = getRoleSpellPool(role);
          const spellRanking = spellPool.map(spId => {
            const spP = mkPlayer(k, role, 6, k6.best, [], spId);
            const spEv = evaluatePlayerPower(spP, 6);
            const w = avgWinVsOpps(spP, spEv, oppByLvl[6]);
            return { id: spId, win: Number(w.toFixed(1)), deltaVsTp: Number((w - tpWin).toFixed(1)) };
          }).sort((a, b) => b.win - a.win);

          const curve18 = curveLevels.map(st => {
            const items = st.items === 1 ? build1 : st.items === 2 ? build2 : st.items === 3 ? build3 : [];
            const ks = st.lvl <= 3 ? k3.best : st.lvl <= 6 ? k6.best : st.lvl <= 13 ? k11.best : k16.best;
            const p = mkPlayer(k, role, st.lvl, ks, items, spellRanking[0]?.id);
            const ev = evaluatePlayerPower(p, st.lvl);
            return [st.lvl, Number(avgWinVsOpps(p, ev, oppByLvl[st.lvl]).toFixed(1))];
          });

          out[k] = {
            role,
            items1: build1,
            items2: build2,
            items3: build3,
            bestBoot,
            goldSpike: r1.bestGoldSpike,
            ks: { 3: k3.best, 4: k4.best, 6: k6.best, 11: k11.best, 16: k16.best, 18: k18.best },
            top3Ks6: k6.top3,
            bestSpell2: spellRanking[0],
            spellDeltas: spellRanking,
            curve18
          };
        }
        return out;
      })();`,
      ctx
    );
    parentPort.postMessage(result);
    process.exit(0);
  }

  // --- TASK 2: Builds Situacionais (5 cenários) + Impacto Real 5v5 Team Fight ---
  if (task === 'situational_and_tf') {
    ctx.__JOB__ = {
      champs: workerData.champs,
      builds: workerData.builds,
      shopItems: workerData.shopItems,
      bootItems: workerData.bootItems,
      sitOpps: workerData.sitOpps,
      medianTeam: workerData.medianTeam
    };
    const result = vm.runInContext(
      `(() => {
        const { champs, builds, shopItems, bootItems, sitOpps, medianTeam } = __JOB__;
        const roleEco = (typeof ROLE_ECONOMY_CURVES !== 'undefined') ? ROLE_ECONOMY_CURVES : {};
        const tfLvlForRole = (r) => Math.max(9, Math.min(13, 11 + (roleEco[r]?.lvlDelta?.mid || 0)));

        const mkPlayer = (k, role, lvl, ksId, items) => {
          const c = HUD_STATE.championsByKey[k];
          const prof = getChampTacticalProfile(c);
          const rec = ARCHETYPE_RECOMMENDATIONS[prof.primaryTag] || ARCHETYPE_RECOMMENDATIONS.Fighter;
          const b = builds[k];
          return {
            champKey: k, level: lvl, spell1Id: 4,
            spell2Id: role === 'JNG' ? 11 : (b?.bestSpell2?.id || rec.spell2),
            keystoneId: ksId || rec.keystoneId,
            items: items.slice(), kills: 0, deaths: 0, assists: 0, assignedRole: role
          };
        };

        const sitReady = {};
        for (const [sKey, cfg] of Object.entries(sitOpps)) {
          const p = mkPlayer(cfg.champKey, cfg.role, cfg.lvl, cfg.ksId, cfg.items);
          sitReady[sKey] = { ...cfg, p, ev: evaluatePlayerPower(p, cfg.lvl) };
        }

        // Flags situacionais 100% extraídas de stats + XML da API (ZERO IDs de itens chumbados!)
        const itemFlags = {};
        for (const id of [...shopItems, ...bootItems]) {
          const it = HUD_STATE.itemsById[id];
          const st = it?.stats || {};
          const ext = it?._parsedStats || parseExtendedItemStats(it);
          itemFlags[id] = {
            armor: (st.FlatArmorMod || 0) >= 20 || ext.aaDmgRedPct > 0 || ext.critDmgRedPct > 0,
            mr: (st.FlatSpellBlockMod || 0) >= 20,
            pen: ext.armorPenPct > 0 || ext.magicPenPct > 0 || ext.armorShredPct > 0 || ext.burnMaxHpPctSec > 0 || ext.hasOnHitCurrentHp,
            gw: Boolean(ext.hasGrievous),
            surv: (st.FlatHPPoolMod || 0) >= 300 || ext.hasLifeline || ext.hasStasis || ext.hasSpellShield || ext.tenacityPct > 0 || ext.aaDmgRedPct > 0
          };
        }

        const baseTeamPlayers = ROLES.map(r => {
          const mk = medianTeam[r];
          const b = builds[mk];
          const rLvl = tfLvlForRole(r);
          return mkPlayer(mk, r, rLvl, b.ks[11], b.items1);
        });
        const baseTeamEvals = baseTeamPlayers.map((p, i) => evaluatePlayerPower(p, tfLvlForRole(ROLES[i])));

        const evalTf = (blueT, redT, blueE, redE) => {
          HUD_STATE.tfScenario = { initiator: 'neutral', targetsHit: 3, targetFocus: 'carries', manualTargets: [], ccDurationSec: null, followUp: 'full' };
          const neu = evaluateTeamFightScenario(blueT, redT, blueE, redE, 50).tfBluePct;
          HUD_STATE.tfScenario = { initiator: 'blue', targetsHit: 3, targetFocus: 'carries', manualTargets: [], ccDurationSec: null, followUp: 'full' };
          const eng = evaluateTeamFightScenario(blueT, redT, blueE, redE, 50).tfBluePct;
          HUD_STATE.tfScenario = { initiator: 'red', targetsHit: 3, targetFocus: 'carries', manualTargets: [], ccDurationSec: null, followUp: 'full' };
          const vsEng = evaluateTeamFightScenario(blueT, redT, blueE, redE, 50).tfBluePct;
          const score = Number((neu * 0.44 + eng * 0.31 + vsEng * 0.25).toFixed(1));
          return { neutral: neu, engage: eng, vsEngage: vsEng, score };
        };

        const out = {};
        for (const k of champs) {
          const b = builds[k];
          const role = b.role;
          const ks11 = b.ks[11];
          const std1 = b.items1;
          const baseIt1 = std1[0] || null;
          const cObj = HUD_STATE.championsByKey[k];
          const tags = cObj.tags || [];
          const prof = getChampTacticalProfile(cObj);
          const isAp = prof.dmgType.includes('AP') && !tags.includes('Marksman');
          const isCarry = tags.includes('Marksman') || tags[0] === 'Mage' || tags[0] === 'Assassin';

          const situational = {};
          for (const [sKey, opp] of Object.entries(sitReady)) {
            const lvl = opp.lvl;
            const ks = b.ks[lvl] || ks11;
            const stdItems = lvl >= 16 ? b.items3 : lvl >= 13 ? b.items2 : b.items1;
            const prevItems = lvl >= 16 ? b.items2 : lvl >= 13 ? b.items1 : [];
            const used = new Set(prevItems);

            const stdP = mkPlayer(k, role, lvl, ks, stdItems);
            const stdEv = evaluatePlayerPower(stdP, lvl);
            const stdM = evaluateLaneMatchup1v1(stdP, opp.p, stdEv, opp.ev);
            const metric = (m) => (sKey === 'antiBurst' ? m.shortBluePct * 0.65 + m.longBluePct * 0.35 : m.blueLaneProb);
            const stdWin = metric(stdM);

            const pool = [];
            for (const id of shopItems) {
              if (used.has(id)) continue;
              const fl = itemFlags[id];
              const it = HUD_STATE.itemsById[id];
              const st = it?.stats || {};
              const ext = it?._parsedStats || {};
              const ad = st.FlatPhysicalDamageMod || 0;
              const ap = st.FlatMagicDamageMod || 0;
              if (isAp && ad > 0) continue;
              if (!isAp && ap >= 40 && !tags.includes('Tank')) continue;
              if (isCarry && ad === 0 && ap === 0 && (st.PercentAttackSpeedMod || 0) === 0 && !ext.hasStasis && !ext.hasSpellShield && !ext.hasLifeline) continue;

              const isCounter =
                (sKey === 'fullAD' && fl.armor) ||
                (sKey === 'fullAP' && fl.mr) ||
                (sKey === 'antiTank' && fl.pen) ||
                (sKey === 'antiHeal' && fl.gw) ||
                (sKey === 'antiBurst' && fl.surv);
              if (isCounter || id === baseIt1) {
                const p = mkPlayer(k, role, lvl, ks, [...prevItems, id]);
                pool.push({ id, p, ev: evaluatePlayerPower(p, lvl) });
              }
            }

            let bestId = stdItems[stdItems.length - 1] || null;
            let bestWin = stdWin;
            for (const cand of pool) {
              const w = metric(evaluateLaneMatchup1v1(cand.p, opp.p, cand.ev, opp.ev));
              if (w > bestWin) { bestWin = w; bestId = cand.id; }
            }

            let bestBoot = b.bestBoot;
            if (sKey === 'fullAD' || sKey === 'fullAP') {
              let bWin = -1;
              for (const bid of bootItems) {
                const bp = mkPlayer(k, role, lvl, ks, [...stdItems, bid]);
                const w = metric(evaluateLaneMatchup1v1(bp, opp.p, evaluatePlayerPower(bp, lvl), opp.ev));
                if (w > bWin) { bWin = w; bestBoot = bid; }
              }
            }

            situational[sKey] = {
              item: bestId,
              boot: (sKey === 'fullAD' || sKey === 'fullAP') ? bestBoot : undefined,
              win: Number(bestWin.toFixed(1)),
              stdWin: Number(stdWin.toFixed(1)),
              gain: Number((bestWin - stdWin).toFixed(1))
            };
          }

          const rIdx = Math.max(0, ROLES.indexOf(role));
          const rLvl = tfLvlForRole(role);
          const myBlueT = baseTeamPlayers.slice();
          const myBlueE = baseTeamEvals.slice();
          const myP = mkPlayer(k, role, rLvl, ks11, std1);
          myBlueT[rIdx] = myP;
          myBlueE[rIdx] = evaluatePlayerPower(myP, rLvl);
          const tfImpact = evalTf(myBlueT, baseTeamPlayers, myBlueE, baseTeamEvals);

          out[k] = { situational, tfImpact };
        }
        return out;
      })();`,
      ctx
    );
    parentPort.postMessage(result);
    process.exit(0);
  }

  // --- TASK 3: Matriz 2v2 da Bot Lane (ADC Nv.6 + SUP Nv.5) ---
  if (task === 'bot_2v2_slice') {
    ctx.__JOB__ = {
      duos: workerData.duos,
      builds: workerData.builds,
      enemyDuos: workerData.enemyDuos
    };
    const result = vm.runInContext(
      `(() => {
        const { duos, builds, enemyDuos } = __JOB__;
        const enchanterSet = (typeof ENCHANTER_CHAMPS !== 'undefined') ? ENCHANTER_CHAMPS : new Set();
        const mk = (k, role, spell2) => {
          const b = builds[k];
          const lvl = role === 'SUP' ? 5 : 6;
          const ks = b?.ks?.[6] || 8010;
          const p = { champKey: k, level: lvl, spell1Id: 4, spell2Id: spell2, keystoneId: ks, items: [], kills: 0, deaths: 0, assists: 0, assignedRole: role };
          return { p, ev: evaluatePlayerPower(p, lvl) };
        };

        const unitCache = {};
        const getU = (k, role, sp2) => {
          const key = k + '|' + role + '|' + sp2;
          if (!unitCache[key]) unitCache[key] = mk(k, role, sp2);
          return unitCache[key];
        };

        const refEnemies = enemyDuos.map(e => ({
          type: e.type,
          adc: getU(e.adc, 'ADC', 21),
          sup: getU(e.sup, 'SUP', e.supSpell2)
        }));

        const out = [];
        for (const [adc, sup] of duos) {
          const supIsPeel = DISENGAGE_PEEL_CHAMPS.has(sup) || enchanterSet.has(sup);
          const uAdc = getU(adc, 'ADC', 21);
          const uSup = getU(sup, 'SUP', supIsPeel ? 3 : 14);
          let sumWin = 0, sumTtk = 0, ccSec = 0;
          const vs = {};
          for (const en of refEnemies) {
            const res = evaluateBotLane2v2(uAdc.p, uSup.p, en.adc.p, en.sup.p, uAdc.ev, uSup.ev, en.adc.ev, en.sup.ev);
            sumWin += res.blue2v2Pct;
            sumTtk += res.b.ttkAdc;
            ccSec = res.b.ccChainSec;
            vs[en.type] = res.blue2v2Pct;
          }
          out.push({
            adc, sup,
            win: Number((sumWin / refEnemies.length).toFixed(1)),
            ttk: Number((sumTtk / refEnemies.length).toFixed(1)),
            cc: Number(ccSec.toFixed(1)),
            vs
          });
        }
        return out;
      })();`,
      ctx
    );
    parentPort.postMessage(result);
    process.exit(0);
  }

  // --- TASK 4: Matriz completa 173×173 (5 fases 1v1 + 4 fases duelo + crossover) ---
  if (task === 'matrix_slice') {
    ctx.__JOB__ = {
      champs: workerData.champs,
      builds: workerData.builds,
      startPair: workerData.startPair,
      endPair: workerData.endPair,
      lanePhases: LANE_PHASES,
      duelPhases: DUEL_PHASES
    };

    const buffers = vm.runInContext(
      `(() => {
        const { champs, builds, startPair, endPair, lanePhases, duelPhases } = __JOB__;
        const N = champs.length;
        const count = endPair - startPair;

        const mkUnit = (k, lvl, itemCount) => {
          const b = builds[k];
          const c = HUD_STATE.championsByKey[k];
          const prof = getChampTacticalProfile(c);
          const rec = ARCHETYPE_RECOMMENDATIONS[prof.primaryTag] || ARCHETYPE_RECOMMENDATIONS.Fighter;
          const items = itemCount === 1 ? b.items1 : itemCount === 3 ? b.items3 : [];
          const ks = b.ks[lvl] || b.ks[6] || 8010;
          const p = {
            champKey: k, level: lvl, spell1Id: 4,
            spell2Id: b.role === 'JNG' ? 11 : (b.bestSpell2?.id || rec.spell2),
            keystoneId: ks, items: items.slice(),
            kills: 0, deaths: 0, assists: 0, assignedRole: b.role
          };
          return { p, ev: evaluatePlayerPower(p, lvl), ks };
        };

        const unitsBySig = {};
        const getUnit = (idx, lvl, itemCount) => {
          const sig = lvl + ':' + itemCount;
          if (!unitsBySig[sig]) unitsBySig[sig] = champs.map(k => mkUnit(k, lvl, itemCount));
          return unitsBySig[sig][idx];
        };

        const laneOut = {};
        lanePhases.forEach(ph => { laneOut[ph.key] = new Uint8Array(count * 3); });
        const duelOut = {};
        duelPhases.forEach(ph => { duelOut[ph.key] = new Uint8Array(count * 3); });
        const crossOut = new Uint8Array(count * 2);

        const pairCoords = (p) => {
          const b = 2 * N - 1;
          let i = Math.floor((b - Math.sqrt(b * b - 8 * p)) / 2);
          let rowStart = i * N - (i * (i + 1)) / 2;
          while (rowStart > p) { i--; rowStart = i * N - (i * (i + 1)) / 2; }
          while (rowStart + (N - 1 - i) <= p) { rowStart += (N - 1 - i); i++; }
          return [i, i + 1 + (p - rowStart)];
        };

        for (let idx = 0; idx < count; idx++) {
          const [i, j] = pairCoords(startPair + idx);
          const off = idx * 3;
          const probs = [];

          for (let pi = 0; pi < lanePhases.length; pi++) {
            const ph = lanePhases[pi];
            const uA = getUnit(i, ph.lvl, ph.items);
            const uB = getUnit(j, ph.lvl, ph.items);
            const m = evaluateLaneMatchup1v1(uA.p, uB.p, uA.ev, uB.ev);
            const arr = laneOut[ph.key];
            arr[off] = m.blueLaneProb;
            arr[off + 1] = m.shortBluePct;
            arr[off + 2] = m.longBluePct;
            probs.push([ph.lvl, m.blueLaneProb]);
          }

          const pEarly = probs[0][1], pLate = probs[probs.length - 1][1];
          let cType = 0, cLvl = 0;
          if (pEarly >= 52 && pLate <= 48) {
            cType = 3;
            const flip = probs.find(x => x[1] < 50);
            cLvl = flip ? flip[0] : 16;
          } else if (pEarly <= 48 && pLate >= 52) {
            cType = 4;
            const flip = probs.find(x => x[1] > 50);
            cLvl = flip ? flip[0] : 16;
          } else if (pEarly >= 52 && pLate >= 52) {
            cType = 1;
          } else if (pEarly <= 48 && pLate <= 48) {
            cType = 2;
          }
          crossOut[idx * 2] = cType;
          crossOut[idx * 2 + 1] = cLvl;

          for (let di = 0; di < duelPhases.length; di++) {
            const ph = duelPhases[di];
            const uA = getUnit(i, ph.lvl, ph.items);
            const uB = getUnit(j, ph.lvl, ph.items);
            const d = duelOutcome(uA, uB, 20);
            const arr = duelOut[ph.key];
            arr[off] = d.draw ? 0 : (d.aWins ? 1 : 2);
            arr[off + 1] = Math.min(255, d.t | 0);
            arr[off + 2] = Math.min(100, Math.round((d.m || 0) * 100));
          }
        }

        return { laneOut, duelOut, crossOut };
      })();`,
      ctx
    );

    parentPort.postMessage(buffers);
    process.exit(0);
  }

  process.exit(0);
}

// ============================================================================
// FUNÇÕES AUXILIARES DE DOWNLOAD IPv4 + KEEP-ALIVE (MAIN THREAD)
// ============================================================================
const ipv4Agent = new https.Agent({ keepAlive: true, family: 4, maxSockets: 24 });

function httpsGetBuffer(urlStr, timeoutMs = 20000, redirectsLeft = 4) {
  return new Promise((resolve, reject) => {
    const u = new URL(urlStr);
    const req = https.request(
      {
        hostname: u.hostname,
        port: u.port || 443,
        path: u.pathname + u.search,
        method: 'GET',
        family: 4,
        agent: ipv4Agent,
        timeout: timeoutMs,
        headers: { 'User-Agent': 'LoL-Oracle-Precalc/16.24' }
      },
      (res) => {
        if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location && redirectsLeft > 0) {
          res.resume();
          const nextUrl = new URL(res.headers.location, urlStr).toString();
          return resolve(httpsGetBuffer(nextUrl, timeoutMs, redirectsLeft - 1));
        }
        if (res.statusCode < 200 || res.statusCode >= 300) {
          res.resume();
          return reject(new Error(`HTTP ${res.statusCode} em ${urlStr}`));
        }
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => resolve(Buffer.concat(chunks)));
      }
    );
    req.on('error', reject);
    req.on('timeout', () => req.destroy(new Error(`Timeout (${timeoutMs}ms) em ${urlStr}`)));
    req.end();
  });
}

async function fetchBufferWithRetry(urlStr, timeoutMs = 20000, retries = 2) {
  let lastErr;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      return await httpsGetBuffer(urlStr, timeoutMs);
    } catch (e) {
      lastErr = e;
      if (attempt < retries) await new Promise((r) => setTimeout(r, 350 * (attempt + 1)));
    }
  }
  throw lastErr;
}

async function fetchJson(url, timeoutMs = 20000) {
  const buf = await fetchBufferWithRetry(url, timeoutMs, 2);
  return JSON.parse(buf.toString('utf8'));
}

function cdragonAssetUrl(iconPath) {
  if (!iconPath) return null;
  const rel = String(iconPath).replace(/^\/lol-game-data\/assets\//i, '').replace(/^\/+/, '').toLowerCase();
  return `${CDRAGON_RAW_BASE}/plugins/rcp-be-lol-game-data/global/default/${rel}`;
}

async function runPool(items, concurrency, fn) {
  let pos = 0;
  const workers = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (pos < items.length) {
      const idx = pos++;
      await fn(items[idx], idx);
    }
  });
  await Promise.all(workers);
}

function runWorker(data) {
  return new Promise((resolve, reject) => {
    const w = new Worker(__filename, { workerData: data });
    w.on('message', resolve);
    w.on('error', reject);
    w.on('exit', (code) => {
      if (code !== 0) reject(new Error(`Worker saiu com código ${code}`));
    });
  });
}

function pairIndex(i, j, N) {
  if (i > j) { const t = i; i = j; j = t; }
  return i * N - (i * (i + 1)) / 2 + (j - i - 1);
}

function getWinFromBuf(buf, idxA, idxB, N) {
  if (idxA === idxB) return 50;
  const aFirst = idxA < idxB;
  const p = pairIndex(idxA, idxB, N);
  const w = buf[p * 3];
  return aFirst ? w : 100 - w;
}

function computeNashFromWinMatrix(W, iterations = 2000) {
  const M = W.length;
  if (M === 0) return { weights: [], exploitability: 0 };

  const A = Array.from({ length: M }, (_, i) =>
    Float64Array.from({ length: M }, (_, j) => (W[i][j] - 50) / 50)
  );

  const p = new Float64Array(M).fill(1 / M);
  const avg = new Float64Array(M);
  const eta = 0.25;

  for (let t = 0; t < iterations; t++) {
    let sum = 0;
    for (let i = 0; i < M; i++) {
      let u = 0;
      const row = A[i];
      for (let j = 0; j < M; j++) u += row[j] * p[j];
      p[i] *= Math.exp(eta * u);
      sum += p[i];
    }
    for (let i = 0; i < M; i++) {
      p[i] /= sum;
      avg[i] += p[i];
    }
  }
  for (let i = 0; i < M; i++) avg[i] /= iterations;

  let maxExp = 0;
  for (let i = 0; i < M; i++) {
    let ev = 0;
    for (let j = 0; j < M; j++) ev += W[i][j] * avg[j];
    if (ev - 50 > maxExp) maxExp = ev - 50;
  }

  return { weights: Array.from(avg), exploitability: Number(maxExp.toFixed(2)) };
}

// ============================================================================
// MAIN THREAD
// ============================================================================
(async function main() {
  const tStart = Date.now();
  const autoMode = process.argv.includes('--auto');
  fs.mkdirSync(KITS_CACHE_DIR, { recursive: true });

  console.log(`=== ORACLE PRÉ-CÁLCULO & DOWNLOAD OFFLINE v4 — 100% API (COMMUNITYDRAGON ${CDRAGON_PATCH}) ===`);
  for (const dir of [KITS_CACHE_DIR, OFFLINE_CATALOG_DIR, OFFLINE_BINS_DIR, OFFLINE_CHAMPS_DIR, OFFLINE_ASSETS_DIR, OFFLINE_VENDOR_DIR]) {
    fs.mkdirSync(dir, { recursive: true });
  }

  const bundleFile = path.join(OFFLINE_CATALOG_DIR, 'bundle_pt_BR.json');
  let ddVersion = `${CDRAGON_PATCH}.1`;
  let champJson = null, runeJson = null, summJson = null, itemJson = null;

  if (fs.existsSync(bundleFile)) {
    try {
      const savedBundle = JSON.parse(fs.readFileSync(bundleFile, 'utf8'));
      if (savedBundle && savedBundle.cdragonPatch === CDRAGON_PATCH && savedBundle.champion && savedBundle.item) {
        ddVersion = savedBundle.ddVersion || ddVersion;
        champJson = savedBundle.champion;
        runeJson = savedBundle.runesReforged;
        summJson = savedBundle.summoner;
        itemJson = savedBundle.item;
        console.log(`[1/7] Catálogo base carregado do disco offline (${bundleFile}).`);
      }
    } catch (_) {}
  }

  if (autoMode && fs.existsSync(OUT_FILE) && fs.existsSync(bundleFile)) {
    try {
      const existing = JSON.parse(fs.readFileSync(OUT_FILE, 'utf8'));
      if (existing.cdragonPatch === CDRAGON_PATCH && existing.formatVersion === FORMAT_VERSION && existing.engineVersion === ENGINE_VERSION) {
        console.log(`Cache v${FORMAT_VERSION} (Motor v${ENGINE_VERSION}) já está atualizado para CDragon ${CDRAGON_PATCH}. Pulando (--auto).`);
        ipv4Agent.destroy();
        return;
      }
    } catch (_) {}
  }

  // 1) Catálogos CommunityDragon 16.24 + Bundle pt_BR em disco
  const cdCatalogFiles = {
    summary: { file: path.join(OFFLINE_CATALOG_DIR, 'champion-summary.json'), url: `${CDRAGON_RAW_BASE}/plugins/rcp-be-lol-game-data/global/pt_br/v1/champion-summary.json` },
    items:   { file: path.join(OFFLINE_CATALOG_DIR, 'items.json'),            url: `${CDRAGON_RAW_BASE}/plugins/rcp-be-lol-game-data/global/pt_br/v1/items.json` },
    perks:   { file: path.join(OFFLINE_CATALOG_DIR, 'perks.json'),            url: `${CDRAGON_RAW_BASE}/plugins/rcp-be-lol-game-data/global/pt_br/v1/perks.json` },
    styles:  { file: path.join(OFFLINE_CATALOG_DIR, 'perkstyles.json'),       url: `${CDRAGON_RAW_BASE}/plugins/rcp-be-lol-game-data/global/pt_br/v1/perkstyles.json` },
    summs:   { file: path.join(OFFLINE_CATALOG_DIR, 'summoner-spells.json'),  url: `${CDRAGON_RAW_BASE}/plugins/rcp-be-lol-game-data/global/pt_br/v1/summoner-spells.json` }
  };
  const cdCatalogs = {};
  console.log(`[1/7] Sincronizando catálogos CommunityDragon ${CDRAGON_PATCH} para disco offline...`);
  await Promise.all(Object.entries(cdCatalogFiles).map(async ([k, meta]) => {
    if (fs.existsSync(meta.file)) {
      try { cdCatalogs[k] = JSON.parse(fs.readFileSync(meta.file, 'utf8')); return; } catch (_) {}
    }
    const data = await fetchJson(meta.url);
    fs.writeFileSync(meta.file, JSON.stringify(data), 'utf8');
    cdCatalogs[k] = data;
  }));

  const twFile = path.join(OFFLINE_VENDOR_DIR, 'tailwindcss.js');
  if (!fs.existsSync(twFile)) {
    try {
      const twBuf = await fetchBufferWithRetry('https://cdn.tailwindcss.com', 20000, 2);
      if (twBuf.length > 10000) fs.writeFileSync(twFile, twBuf);
    } catch (e) {
      console.warn('   -> Aviso Tailwind offline:', e.message);
    }
  }

  if (!champJson) {
    try {
      const versions = await fetchJson('https://ddragon.leagueoflegends.com/api/versions.json');
      if (Array.isArray(versions) && versions.length) {
        ddVersion = versions.find((v) => v.startsWith(`${CDRAGON_PATCH}.`)) || versions[0];
      }
    } catch (_) {}
    const baseUrl = `https://ddragon.leagueoflegends.com/cdn/${ddVersion}`;
    [champJson, runeJson, summJson, itemJson] = await Promise.all([
      fetchJson(`${baseUrl}/data/pt_BR/champion.json`),
      fetchJson(`${baseUrl}/data/pt_BR/runesReforged.json`),
      fetchJson(`${baseUrl}/data/pt_BR/summoner.json`),
      fetchJson(`${baseUrl}/data/pt_BR/item.json`)
    ]);
  }

  const championsByKey = {};
  const championsById = {};
  Object.values(champJson.data || {}).forEach((c) => {
    championsById[Number(c.key)] = c;
    championsByKey[c.id] = c;
  });

  const runesById = {};
  (runeJson || []).forEach((tree) => {
    runesById[tree.id] = { id: tree.id, name: tree.name, icon: tree.icon };
    (tree.slots || []).forEach((slot) => {
      (slot.runes || []).forEach((rune) => {
        runesById[rune.id] = { id: rune.id, name: rune.name, icon: rune.icon, treeName: tree.name };
      });
    });
  });

  const summonersById = {};
  Object.values(summJson.data || {}).forEach((sp) => {
    summonersById[Number(sp.key)] = sp;
  });

  const itemsById = {};
  Object.entries(itemJson.data || {}).forEach(([id, item]) => {
    if (item.gold && item.gold.purchasable && item.maps && item.maps['11']) {
      itemsById[id] = item;
    }
  });

  const champs = Object.keys(championsByKey).sort();
  const champToIdx = Object.fromEntries(champs.map((k, i) => [k, i]));
  console.log(`   -> ${champs.length} campeões | ${Object.keys(itemsById).length} itens compráveis no SR`);

  const mainCtx = createEngineVm({ ddVersion, championsByKey, championsById, runesById, summonersById, itemsById });

  // 2) Leitura / download dos 173 .bin.json + 173 champions/{id}.json + reconciliação AST × dynDesc
  console.log(`[2/7] Lendo e reconciliando 173 .bin.json × 173 champions pt_br em cache/offline_${CDRAGON_PATCH}/...`);
  let dlBins = 0, dlChamps = 0;
  const binsByKey = {};
  const cdragonChampsByKey = {};
  const rawChampsByKey = {};

  await runPool(champs, 12, async (k) => {
    const lower = k.toLowerCase();
    const numId = Number(championsByKey[k].key);
    const binDiskFile = path.join(OFFLINE_BINS_DIR, `${k}.bin.json`);
    const champDiskFile = path.join(OFFLINE_CHAMPS_DIR, `${k}.json`);

    let bj = null;
    if (fs.existsSync(binDiskFile)) {
      try { bj = JSON.parse(fs.readFileSync(binDiskFile, 'utf8')); } catch (_) { bj = null; }
    }
    if (!bj) {
      const url = `${CDRAGON_RAW_BASE}/game/data/characters/${lower}/${lower}.bin.json`;
      const rawBuf = await fetchBufferWithRetry(url, 22000, 2);
      bj = JSON.parse(rawBuf.toString('utf8'));
      fs.writeFileSync(binDiskFile, rawBuf);
      dlBins++;
    }

    let cj = null;
    if (fs.existsSync(champDiskFile)) {
      try { cj = JSON.parse(fs.readFileSync(champDiskFile, 'utf8')); } catch (_) { cj = null; }
    }
    if (!cj) {
      const url = `${CDRAGON_RAW_BASE}/plugins/rcp-be-lol-game-data/global/pt_br/v1/champions/${numId}.json`;
      const rawBuf = await fetchBufferWithRetry(url, 22000, 2);
      cj = JSON.parse(rawBuf.toString('utf8'));
      fs.writeFileSync(champDiskFile, rawBuf);
      dlChamps++;
    }
    rawChampsByKey[k] = cj;

    mainCtx.__TMP_PAIR__ = { k, bj, cj };
    const { parsedBin, parsedCd } = vm.runInContext(
      `(() => {
        const parsedBin = parseChampBin(__TMP_PAIR__.k, __TMP_PAIR__.bj);
        const parsedCd = parseCDragonChamp(__TMP_PAIR__.k, __TMP_PAIR__.cj);
        if (parsedBin && parsedCd) reconcileChampionApiKit(__TMP_PAIR__.k);
        return { parsedBin, parsedCd };
      })()`,
      mainCtx
    );
    if (parsedBin) {
      binsByKey[k] = parsedBin;
      if (typeof parsedBin.adPerLevel === 'number' && parsedBin.adPerLevel > 0) {
        championsByKey[k].stats.attackdamageperlevel = parsedBin.adPerLevel;
      }
    }
    if (parsedCd) cdragonChampsByKey[k] = parsedCd;
  });
  delete mainCtx.__TMP_PAIR__;

  fs.writeFileSync(
    bundleFile,
    JSON.stringify({ cdragonPatch: CDRAGON_PATCH, ddVersion, champion: champJson, runesReforged: runeJson, summoner: summJson, item: itemJson }),
    'utf8'
  );
  const kitsFile = path.join(KITS_CACHE_DIR, `${CDRAGON_PATCH}.json`);
  fs.writeFileSync(kitsFile, JSON.stringify({ cdragonPatch: CDRAGON_PATCH, ddVersion, binsByKey, cdragonChampsByKey }), 'utf8');
  console.log(`   -> Kits 16.24 reconciliados: ${Object.keys(binsByKey).length} .bin (+${dlBins} baixados), ${Object.keys(cdragonChampsByKey).length} CDragon pt_br (+${dlChamps} baixados)`);

  // 2b) Download de ícones e splashes (se faltar algum em disco)
  if (!process.argv.includes('--duelo') && !process.argv.includes('--duelos')) {
    const cdItemIconMap = new Map((cdCatalogs.items || []).map((it) => [String(it.id), it.iconPath]));
    const cdSummIconMap = new Map((cdCatalogs.summs || []).map((sp) => [Number(sp.id), sp.iconPath]));
    const cdPerkIconMap = new Map((cdCatalogs.perks || []).map((pk) => [Number(pk.id), pk.iconPath]));
    const cdStyleIconMap = new Map(((cdCatalogs.styles && cdCatalogs.styles.styles) || []).map((st) => [Number(st.id), st.iconPath]));

    const assetJobs = [];
    for (const k of champs) {
      const c = championsByKey[k];
      const cj = rawChampsByKey[k];
      const sqDest = path.join(OFFLINE_ASSETS_DIR, 'img', 'champion', c.image.full);
      if (!fs.existsSync(sqDest)) {
        const u = cdragonAssetUrl(cj?.squarePortraitPath || `/lol-game-data/assets/v1/champion-icons/${c.key}.png`);
        assetJobs.push({ dest: sqDest, urls: [u, `https://ddragon.leagueoflegends.com/cdn/${ddVersion}/img/champion/${c.image.full}`] });
      }
      const spDest = path.join(OFFLINE_ASSETS_DIR, 'img', 'champion', 'splash', `${c.id}_0.jpg`);
      if (!fs.existsSync(spDest)) {
        const u = cdragonAssetUrl(cj?.skins?.[0]?.splashPath);
        assetJobs.push({ dest: spDest, urls: [u, `https://ddragon.leagueoflegends.com/cdn/img/champion/splash/${c.id}_0.jpg`].filter(Boolean) });
      }
    }
    for (const [id, item] of Object.entries(itemsById)) {
      const dest = path.join(OFFLINE_ASSETS_DIR, 'img', 'item', item.image.full);
      if (!fs.existsSync(dest)) {
        const u = cdragonAssetUrl(cdItemIconMap.get(String(id)));
        assetJobs.push({ dest, urls: [u, `https://ddragon.leagueoflegends.com/cdn/${ddVersion}/img/item/${item.image.full}`].filter(Boolean) });
      }
    }
    for (const r of Object.values(runesById)) {
      if (!r.icon) continue;
      const dest = path.join(OFFLINE_ASSETS_DIR, 'img', r.icon);
      if (!fs.existsSync(dest)) {
        const iconPath = cdPerkIconMap.get(Number(r.id)) || cdStyleIconMap.get(Number(r.id)) || `/lol-game-data/assets/v1/${r.icon}`;
        const u = cdragonAssetUrl(iconPath);
        assetJobs.push({ dest, urls: [u, `https://ddragon.leagueoflegends.com/cdn/img/${r.icon}`].filter(Boolean) });
      }
    }
    for (const sp of Object.values(summonersById)) {
      const dest = path.join(OFFLINE_ASSETS_DIR, 'img', 'spell', sp.image.full);
      if (!fs.existsSync(dest)) {
        const u = cdragonAssetUrl(cdSummIconMap.get(Number(sp.key)));
        assetJobs.push({ dest, urls: [u, `https://ddragon.leagueoflegends.com/cdn/${ddVersion}/img/spell/${sp.image.full}`].filter(Boolean) });
      }
    }

    if (assetJobs.length > 0) {
      console.log(`[2b/7] Baixando ${assetJobs.length} ícones e splash arts para disco offline...`);
      let okAssets = 0, failAssets = 0;
      await runPool(assetJobs, 16, async (job) => {
        fs.mkdirSync(path.dirname(job.dest), { recursive: true });
        for (const u of job.urls) {
          try {
            const buf = await fetchBufferWithRetry(u, 20000, 1);
            if (buf && buf.length > 64) {
              fs.writeFileSync(job.dest, buf);
              okAssets++;
              return;
            }
          } catch (_) {}
        }
        failAssets++;
      });
      console.log(`   -> Assets baixados: ${okAssets} salvos${failAssets ? ` (${failAssets} indisponíveis)` : ''}`);
    } else {
      console.log(`[2b/7] Todos os ícones e splash arts de CommunityDragon ${CDRAGON_PATCH} já estão salvos em disco!`);
    }
  }

  const emptyKitChamps = champs.filter((k) => !kitHasDamage(binsByKey[k], cdragonChampsByKey[k]));
  if (emptyKitChamps.length) {
    console.warn(`[AVISO] ${emptyKitChamps.length} campeões sem dano detectado na API: ${emptyKitChamps.join(', ')}.`);
  }

  // MODO AUDITORIA INDIVIDUAL: node precalcular_offline.js --duelo Chogath Kled 6
  if (process.argv.includes('--duelo')) {
    const di = process.argv.indexOf('--duelo');
    mainCtx.__D__ = { a: process.argv[di + 1], b: process.argv[di + 2], lv: Number(process.argv[di + 3] || 6) };
    const rep = vm.runInContext(`(() => {
      const { a, b, lv } = __D__;
      const nums = (o) => Object.fromEntries(Object.entries(o || {}).filter(([k, v]) => typeof v === 'number').map(([k, v]) => [k, Math.round(v * 100) / 100]));
      const mk = (k) => {
        const c = HUD_STATE.championsByKey[k]; if (!c) throw new Error('Campeao nao existe: ' + k);
        const rec = ARCHETYPE_RECOMMENDATIONS[getChampTacticalProfile(c).primaryTag] || ARCHETYPE_RECOMMENDATIONS.Fighter;
        return { champKey: k, level: lv, spell1Id: 4, spell2Id: rec.spell2, keystoneId: rec.keystoneId, items: [], kills: 0, deaths: 0, assists: 0, assignedRole: 'TOP' };
      };
      const run = (pa, pb, tweak) => {
        const ea = evaluatePlayerPower(pa, lv), eb = evaluatePlayerPower(pb, lv);
        if (tweak) tweak(ea, eb);
        const m = evaluateLaneMatchup1v1(pa, pb, ea, eb);
        return { ea, eb, m };
      };
      const pa = mk(a), pb = mk(b);
      const base = run(pa, pb);
      const sim = (e, d, p, sec) => nums(simulateCombatWindow(e, { ...d, incomingDpsEst: e.dps }, p.keystoneId, sec));
      const semCC = run(pa, pb, (ea, eb) => { ea.kitCcSec = 0; eb.kitCcSec = 0; });
      const semSp = run({ ...pa, spell1Id: 0, spell2Id: 0 }, { ...pb, spell1Id: 0, spell2Id: 0 });
      return {
        runas: { [a]: pa.keystoneId, [b]: pb.keystoneId }, feiticos: { [a]: pa.spell2Id, [b]: pb.spell2Id },
        atributos: { [a]: nums(base.ea), [b]: nums(base.eb) },
        sim3s: { [a]: sim(base.ea, base.eb, pa, 3), [b]: sim(base.eb, base.ea, pb, 3) },
        sim8s: { [a]: sim(base.ea, base.eb, pa, 8), [b]: sim(base.eb, base.ea, pb, 8) },
        probA: { normal: base.m.blueLaneProb, curta3s: base.m.shortBluePct, longa8s: base.m.longBluePct, semCC: semCC.m.blueLaneProb, semFeiticos: semSp.m.blueLaneProb }
      };
    })()`, mainCtx);
    console.log(`\n=== DUELO ${mainCtx.__D__.a} x ${mainCtx.__D__.b} Nv.${mainCtx.__D__.lv} (Motor v4 100% API, sem itens) ===`);
    console.log(JSON.stringify(rep, null, 1));
    ipv4Agent.destroy();
    return;
  }

  // MODO AUDITORIA EM LOTE: node precalcular_offline.js --duelos Chogath:Kled,Chogath:Darius,Kled:Darius 6
  if (process.argv.includes('--duelos')) {
    const di = process.argv.indexOf('--duelos');
    mainCtx.__B__ = { pairs: String(process.argv[di + 1] || '').split(',').filter(Boolean).map((x) => x.split(':')), lv: Number(process.argv[di + 2] || 6) }; // formato A:B[:ROTA] (v4.1.6: rota e runa como no validar_simulador.js)
    const rows = vm.runInContext(`(() => {
      const { pairs, lv } = __B__;
      const r1 = (v) => Math.round(v * 10) / 10;
      const roleOf = (k) => ROLES.find((r) => (ROLE_POOLS[r] || []).includes(k)) || 'MID';
      // v4.1.6 (P6): mesma montagem do mkOpt do validar_simulador.js (rota do duelo + melhor runa vs. alvo de referência)
      const mk = (k, role) => {
        const c = HUD_STATE.championsByKey[k]; if (!c) throw new Error('Campeao nao existe: ' + k);
        const rec = ARCHETYPE_RECOMMENDATIONS[getChampTacticalProfile(c).primaryTag] || ARCHETYPE_RECOMMENDATIONS.Fighter;
        const p0 = { champKey: k, level: lv, spell1Id: 4, spell2Id: role === 'JNG' ? 11 : rec.spell2, keystoneId: rec.keystoneId, items: [], kills: 0, deaths: 0, assists: 0, assignedRole: role };
        const ev0 = evaluatePlayerPower(p0, lv);
        p0.keystoneId = rankAllKeystonesForMatchup(ev0, createBenchmarkTarget(lv), 'mixed').results[0]?.keystoneId || p0.keystoneId;
        return p0;
      };
      return pairs.map(([a, b, rt]) => {
        const role = (rt || roleOf(a)).toUpperCase();
        const pa = mk(a, role), pb = mk(b, role), ea = evaluatePlayerPower(pa, lv), eb = evaluatePlayerPower(pb, lv);
        const m = evaluateLaneMatchup1v1(pa, pb, ea, eb);
        const s3a = simulateCombatWindow(ea, { ...eb, incomingDpsEst: ea.dps }, pa.keystoneId, 3), s3b = simulateCombatWindow(eb, { ...ea, incomingDpsEst: eb.dps }, pb.keystoneId, 3);
        const s8a = simulateCombatWindow(ea, { ...eb, incomingDpsEst: ea.dps }, pa.keystoneId, 8), s8b = simulateCombatWindow(eb, { ...ea, incomingDpsEst: eb.dps }, pb.keystoneId, 8);
        return { duelo: a + ' x ' + b, chanceA: m.blueLaneProb, curta3sA: m.shortBluePct, longa8sA: m.longBluePct,
          hpA: r1(ea.totalHp), hpB: r1(eb.totalHp), stacksA: ea.stacksCount, stacksB: eb.stacksCount,
          dano3sA: r1(s3a.totalDmg), dano3sB: r1(s3b.totalDmg), dano8sA: r1(s8a.totalDmg), dano8sB: r1(s8b.totalDmg),
          ccA: ea.kitCcSec, ccB: eb.kitCcSec };
      });
    })()`, mainCtx);
    console.log(`\n=== LOTE DE DUELOS Nv.${mainCtx.__B__.lv} (Motor v4 100% API, sem itens) ===`);
    console.table(rows);
    console.log(JSON.stringify(rows));
    ipv4Agent.destroy();
    return;
  }

  // 3) Benchmarks reais + loja + perfis de combate derivados 100% da API
  console.log('[3/7] Calculando alvos de referência reais, perfis de combate e catalogando loja...');
  mainCtx.__BENCH_LVLS__ = BENCH_LEVELS;
  let { benchmarks, shopItems, bootItems, classOpps, rolePools, combatProfiles } = vm.runInContext(
    `(() => {
      const allKeys = Object.keys(HUD_STATE.championsByKey).sort();
      const roleOf = k => ROLES.find(r => (ROLE_POOLS[r] || []).includes(k)) || 'MID';

      function staticBench(lvl) {
        const mean = f => allKeys.reduce((s, k) => s + f(HUD_STATE.championsByKey[k].stats), 0) / allKeys.length;
        const aa = allKeys.reduce((sum, k) => {
          const s = HUD_STATE.championsByKey[k].stats;
          const bin = HUD_STATE.champBinsByKey[k];
          const adpl = (bin && typeof bin.adPerLevel === 'number') ? bin.adPerLevel : (s.attackdamageperlevel || 0);
          const ad = calcStatAtLevel(s.attackdamage, adpl, lvl);
          const as = s.attackspeed * (1 + (s.attackspeedperlevel * (lvl - 1) * (0.7025 + 0.0175 * (lvl - 1))) / 100);
          return sum + ad * as;
        }, 0) / allKeys.length;
        return {
          totalHp: mean(s => calcStatAtLevel(s.hp, s.hpperlevel, lvl)),
          totalArmor: mean(s => calcStatAtLevel(s.armor, s.armorperlevel, lvl)),
          totalMr: mean(s => calcStatAtLevel(s.spellblock, s.spellblockperlevel, lvl)),
          range: mean(s => s.attackrange),
          moveSpeed: mean(s => s.movespeed),
          realAs: 0.75 + (lvl - 1) * 0.025,
          incomingDpsEst: aa,
          isMultiTargetContext: false,
          combatProfile: { aaUptime: 0.65, gapClose: 4.5, peelKite: 5.0, effectiveCombatRange: 500 }
        };
      }

      const origBench = createBenchmarkTarget;
      const benchmarks = {};
      for (const lvl of __BENCH_LVLS__) {
        const st = staticBench(lvl);
        createBenchmarkTarget = () => st;
        let sumDps = 0, cnt = 0;
        for (const k of allKeys) {
          try { sumDps += evaluatePlayerPower(_mkSim(k, roleOf(k), lvl), lvl).dps; cnt++; } catch (_) {}
        }
        const dps = cnt ? sumDps / cnt : st.incomingDpsEst;
        benchmarks[lvl] = { ...st, dps, incomingDpsEst: dps };
      }
      createBenchmarkTarget = (lvl) => benchmarks[lvl] || origBench(lvl);

      const shopItems = Object.entries(HUD_STATE.itemsById)
        .filter(([id, it]) =>
          !TRINKET_IDS.has(id) &&
          it.gold && it.gold.total >= 2000 &&
          (!it.into || it.into.length === 0) &&
          !it.requiredChampion && !it.requiredAlly &&
          !(it.tags || []).includes('Consumable') &&
          !(it.tags || []).includes('Boots')
        )
        .map(([id]) => id);

      const bootItems = Object.entries(HUD_STATE.itemsById)
        .filter(([id, it]) =>
          (it.tags || []).includes('Boots') &&
          it.gold && it.gold.total >= 900 && it.gold.total <= 1500 &&
          (!it.into || it.into.length === 0)
        )
        .map(([id]) => id);

      const classOpps = ['Tank', 'Fighter', 'Assassin', 'Mage', 'Marksman'].map(tag => {
        const group = allKeys
          .filter(k => (HUD_STATE.championsByKey[k].tags || [])[0] === tag)
          .map(k => {
            const s = HUD_STATE.championsByKey[k].stats;
            return { k, score: calcStatAtLevel(s.hp, s.hpperlevel, 11) + calcStatAtLevel(s.armor, s.armorperlevel, 11) * 10 + s.attackdamage * 5 };
          })
          .sort((a, b) => a.score - b.score);
        const med = group[Math.floor(group.length / 2)]?.k || allKeys[0];
        const role = roleOf(med);
        const rec = ARCHETYPE_RECOMMENDATIONS[tag] || ARCHETYPE_RECOMMENDATIONS.Fighter;
        const baseP = { champKey: med, level: 6, spell1Id: 4, spell2Id: role === 'JNG' ? 11 : rec.spell2, keystoneId: rec.keystoneId, items: [], kills: 0, deaths: 0, assists: 0, assignedRole: role };
        const baseEv = evaluatePlayerPower(baseP, 6);
        const ks6 = rankAllKeystonesForMatchup(baseEv, benchmarks[6], 'mixed').results[0]?.keystoneId || rec.keystoneId;
        return { tag, key: med, role, spell2Id: baseP.spell2Id, ks6 };
      });

      const combatProfiles = {};
      for (const k of allKeys) {
        const c = HUD_STATE.championsByKey[k];
        const cp = getChampionCombatProfile(c, HUD_STATE.champBinsByKey[k], HUD_STATE.cdragonChampsByKey[k]);
        const ev6 = evaluatePlayerPower(_mkSim(k, roleOf(k), 6), 6);
        combatProfiles[k] = {
          ...cp,
          range: c.stats?.attackrange || 175,
          tags: c.tags || [],
          kitCcSec: ev6.kitCcSec || 0
        };
      }

      return { benchmarks, shopItems, bootItems, classOpps, rolePools: ROLE_POOLS, combatProfiles };
    })();`,
    mainCtx
  );
  delete mainCtx.__BENCH_LVLS__;

  const numWorkers = Math.max(
    1,
    Math.min(Number(process.env.ORACLE_WORKERS) || Math.max(1, os.cpus().length - 1), os.cpus().length)
  );
  const sharedState = { ddVersion, championsByKey, championsById, runesById, summonersById, itemsById, binsByKey, cdragonChampsByKey, benchmarks };
  console.log(`   -> ${shopItems.length} itens lendários | ${bootItems.length} botas | ${numWorkers} núcleos ativos`);

  // 4) Builds coerentes + botas + eficiência/ouro + feitiços + curva 1->18
  const tBuilds = Date.now();
  console.log('[4/7] Otimizando builds coerentes (100% API), botas, spikes/ouro, feitiços e curva Nv.1→18...');
  const levelItemsOf = (b) => ({ 1: [], 3: [], 6: [], 9: [], 11: b.items1 || [], 13: b.items2 || [], 16: b.items3 || [], 18: b.items3 || [] });
  let refOpps = classOpps.map((o) => ({ ...o, itemsByLvl: null }));
  const oppKeys = [...new Set(refOpps.map((o) => o.key))];
  for (let round = 0; round < 3; round++) {
    const part = Object.assign({}, ...(await Promise.all(oppKeys.map((k) => runWorker({ task: 'optimize_builds', state: sharedState, champs: [k], shopItems, bootItems, classOpps: refOpps })))));
    refOpps = refOpps.map((o) => ({ ...o, itemsByLvl: part[o.key] ? levelItemsOf(part[o.key]) : null }));
    console.log(`   -> Oponentes de referência (rodada ${round}): ` + refOpps.map((o) => `${o.key}[${(o.itemsByLvl && o.itemsByLvl[16] || []).join(',')}]`).join(' '));
  }
  classOpps = refOpps;

  const champChunks = Array.from({ length: numWorkers }, () => []);
  champs.forEach((k, i) => champChunks[i % numWorkers].push(k));

  const buildParts = await Promise.all(
    champChunks
      .filter((c) => c.length > 0)
      .map((chunk) =>
        runWorker({ task: 'optimize_builds', state: sharedState, champs: chunk, shopItems, bootItems, classOpps })
      )
  );
  const builds = Object.assign({}, ...buildParts);
  console.log(`   -> Concluído em ${((Date.now() - tBuilds) / 1000).toFixed(1)}s`);

  // 5) Builds situacionais (oponentes 100% derivados da API) + Impacto 5v5 TF + Matriz 2v2 Bot Lane
  const tExtra = Date.now();
  console.log('[5/7] Calculando builds situacionais (5 comps), impacto 5v5 Team Fight e matriz 2v2 Bot Lane...');

  mainCtx.__BUILDS__ = builds;
  mainCtx.__SHOP__ = shopItems;
  const { sitOpps, medianTeam, botDuosPairs, enemyBotDuos } = vm.runInContext(
    `(() => {
      const B = __BUILDS__;
      const shop = __SHOP__;
      const allKeys = Object.keys(HUD_STATE.championsByKey).sort();
      const enchanterSet = (typeof ENCHANTER_CHAMPS !== 'undefined') ? ENCHANTER_CHAMPS : new Set();

      const pickTopBy = (filterFn, scoreFn) => {
        const list = allKeys.filter(filterFn).map(k => ({ k, sc: scoreFn(k) })).sort((a, b) => b.sc - a.sc);
        return list[0]?.k || allKeys[0];
      };
      const evalAt = (k, lvl, items) => evaluatePlayerPower({
        champKey: k, level: lvl, spell1Id: 4, spell2Id: 12, keystoneId: B[k].ks[lvl] || 8010, items, kills: 0, deaths: 0, assists: 0, assignedRole: B[k].role
      }, lvl);

      const adChamp = pickTopBy(k => (HUD_STATE.championsByKey[k].tags || []).includes('Fighter'), k => { const e = evalAt(k, 13, B[k].items2); return e.dps * e.physShare; });
      const apChamp = pickTopBy(k => (HUD_STATE.championsByKey[k].tags || []).includes('Mage'), k => { const e = evalAt(k, 13, B[k].items2); return e.dps * e.magicShare; });
      const tankChamp = pickTopBy(k => (HUD_STATE.championsByKey[k].tags || []).includes('Tank'), k => evalAt(k, 16, B[k].items3).ehp);
      const burstChamp = pickTopBy(k => (HUD_STATE.championsByKey[k].tags || []).includes('Assassin'), k => evalAt(k, 11, B[k].items1).burst);

      // Campeão e itens de cura derivados 100% da API (maior sustain/cura no .bin + itens de roubo de vida/vampirismo)
      const healChamp = pickTopBy(
        k => (HUD_STATE.championsByKey[k].tags || []).includes('Fighter'),
        k => {
          const bin = HUD_STATE.champBinsByKey[k];
          const hasVampOrHeal = (bin?.spells || []).some(sp => sp?.vampFormula || sp?.missingHpHealPct || sp?.healFormulas?.length > 0);
          const e = evalAt(k, 13, B[k].items2);
          return (hasVampOrHeal ? 500 : 0) + (e.simNow?.ehpGained || 0);
        }
      );
      const healItems = shop
        .map(id => {
          const it = HUD_STATE.itemsById[id];
          const st = it?.stats || {};
          const ext = it?._parsedStats || {};
          const sc = (st.PercentLifeStealMod || 0) * 100 + (ext.lifestealPct || 0) + (ext.omnivampPct || 0) + (ext.hasFirstHitCritHeal ? 12 : 0);
          return { id, sc };
        })
        .filter(x => x.sc >= 8)
        .sort((a, b) => b.sc - a.sc)
        .slice(0, 2)
        .map(x => x.id);

      const sitOpps = {
        fullAD:    { label: 'Comp Full AD',   champKey: adChamp,    role: B[adChamp].role,    lvl: 13, ksId: B[adChamp].ks[11],    items: B[adChamp].items2 },
        fullAP:    { label: 'Comp Full AP',   champKey: apChamp,    role: B[apChamp].role,    lvl: 13, ksId: B[apChamp].ks[11],    items: B[apChamp].items2 },
        antiTank:  { label: 'Comp Tanques',   champKey: tankChamp,  role: B[tankChamp].role,  lvl: 16, ksId: B[tankChamp].ks[16],  items: B[tankChamp].items3 },
        antiBurst: { label: 'Comp Burst',     champKey: burstChamp, role: B[burstChamp].role, lvl: 11, ksId: B[burstChamp].ks[11], items: B[burstChamp].items1 },
        antiHeal:  { label: 'Comp Cura',      champKey: healChamp,  role: B[healChamp].role,  lvl: 13, ksId: 8010,                 items: healItems.length ? healItems : B[healChamp].items2 }
      };

      const medianTeam = {};
      ROLES.forEach(r => {
        const pool = (ROLE_POOLS[r] || []).filter(k => HUD_STATE.championsByKey[k]);
        const sorted = pool.map(k => ({ k, sc: evalAt(k, 11, B[k].items1).totalScore })).sort((a, b) => a.sc - b.sc);
        medianTeam[r] = sorted[Math.floor(sorted.length / 2)]?.k || allKeys[0];
      });

      const adcs = (ROLE_POOLS.ADC || []).filter(k => HUD_STATE.championsByKey[k]);
      const sups = (ROLE_POOLS.SUP || []).filter(k => HUD_STATE.championsByKey[k]);
      const botDuosPairs = [];
      for (const a of adcs) for (const s of sups) if (a !== s) botDuosPairs.push([a, s]);

      const medAdc = medianTeam.ADC;
      const pickSup = (fn) => {
        const list = sups.filter(fn).map(k => ({ k, sc: evalAt(k, 6, []).totalScore })).sort((a, b) => a.sc - b.sc);
        return list[Math.floor(list.length / 2)]?.k || sups[0];
      };
      const enemyBotDuos = [
        { type: 'engage', adc: medAdc, sup: pickSup(k => getChampTacticalProfile(HUD_STATE.championsByKey[k]).isEngage && !enchanterSet.has(k)), supSpell2: 14 },
        { type: 'poke',   adc: medAdc, sup: pickSup(k => getChampTacticalProfile(HUD_STATE.championsByKey[k]).isPoke && !DISENGAGE_PEEL_CHAMPS.has(k) && !enchanterSet.has(k)), supSpell2: 14 },
        { type: 'peel',   adc: medAdc, sup: pickSup(k => enchanterSet.has(k) || DISENGAGE_PEEL_CHAMPS.has(k)), supSpell2: 3 }
      ];

      return { sitOpps, medianTeam, botDuosPairs, enemyBotDuos };
    })();`,
    mainCtx
  );
  delete mainCtx.__BUILDS__;
  delete mainCtx.__SHOP__;

  const duoChunks = Array.from({ length: numWorkers }, () => []);
  botDuosPairs.forEach((pair, i) => duoChunks[i % numWorkers].push(pair));

  const [sitTfParts, botParts] = await Promise.all([
    Promise.all(
      champChunks
        .filter((c) => c.length > 0)
        .map((chunk) =>
          runWorker({ task: 'situational_and_tf', state: sharedState, champs: chunk, builds, shopItems, bootItems, sitOpps, medianTeam })
        )
    ),
    Promise.all(
      duoChunks
        .filter((c) => c.length > 0)
        .map((chunk) => runWorker({ task: 'bot_2v2_slice', state: sharedState, duos: chunk, builds, enemyDuos: enemyBotDuos }))
    )
  ]);

  const sitTfAll = Object.assign({}, ...sitTfParts);
  for (const k of champs) {
    builds[k].situational = sitTfAll[k].situational;
    builds[k].tfImpact = sitTfAll[k].tfImpact;
  }

  const allBotDuos = botParts.flat().sort((a, b) => b.win - a.win || a.ttk - b.ttk);
  const bot2v2SumAdc = {}, bot2v2CntAdc = {};
  const bot2v2SumSup = {}, bot2v2CntSup = {};
  const bestSupForAdc = {};
  const bestAdcForSup = {};
  for (const row of allBotDuos) {
    bot2v2SumAdc[row.adc] = (bot2v2SumAdc[row.adc] || 0) + row.win;
    bot2v2CntAdc[row.adc] = (bot2v2CntAdc[row.adc] || 0) + 1;
    bot2v2SumSup[row.sup] = (bot2v2SumSup[row.sup] || 0) + row.win;
    bot2v2CntSup[row.sup] = (bot2v2CntSup[row.sup] || 0) + 1;
    if (!bestSupForAdc[row.adc]) bestSupForAdc[row.adc] = [];
    if (bestSupForAdc[row.adc].length < 3) bestSupForAdc[row.adc].push({ sup: row.sup, win: row.win, ttk: row.ttk, cc: row.cc });
    if (!bestAdcForSup[row.sup]) bestAdcForSup[row.sup] = [];
    if (bestAdcForSup[row.sup].length < 3) bestAdcForSup[row.sup].push({ adc: row.adc, win: row.win, ttk: row.ttk, cc: row.cc });
  }
  const bot2v2Avg = {};
  Object.keys(bot2v2SumAdc).forEach((k) => { bot2v2Avg[k] = bot2v2SumAdc[k] / bot2v2CntAdc[k]; });
  Object.keys(bot2v2SumSup).forEach((k) => { bot2v2Avg[k] = bot2v2SumSup[k] / bot2v2CntSup[k]; });

  const botDuos = {
    enemyRefs: enemyBotDuos,
    totalEvaluated: allBotDuos.length,
    top50: allBotDuos.slice(0, 50),
    bestSupForAdc,
    bestAdcForSup
  };
  console.log(`   -> ${champs.length}×5 builds situacionais + 5v5 TF + ${allBotDuos.length} duplas 2v2 em ${((Date.now() - tExtra) / 1000).toFixed(1)}s`);

  // 6) Matriz completa 173×173 (5 fases de 1v1 + 4 fases de duelo até a morte + crossovers)
  const N = champs.length;
  const totalPairs = (N * (N - 1)) / 2;
  const tMat = Date.now();
  console.log(`[6/7] Calculando matriz completa ${N}×${N} (${totalPairs.toLocaleString('pt-BR')} pares × ${LANE_PHASES.length + DUEL_PHASES.length} fases + viradas)...`);

  const sliceJobs = [];
  const step = Math.ceil(totalPairs / numWorkers);
  for (let w = 0; w < numWorkers; w++) {
    const startPair = w * step;
    const endPair = Math.min(totalPairs, startPair + step);
    if (startPair >= endPair) break;
    sliceJobs.push({ startPair, endPair });
  }

  const sliceResults = await Promise.all(
    sliceJobs.map(({ startPair, endPair }) =>
      runWorker({ task: 'matrix_slice', state: sharedState, champs, builds, startPair, endPair })
    )
  );

  const laneBufs = {};
  const lane1v1 = {};
  LANE_PHASES.forEach((ph) => {
    const full = new Uint8Array(totalPairs * 3);
    sliceJobs.forEach((job, idx) => full.set(sliceResults[idx].laneOut[ph.key], job.startPair * 3));
    laneBufs[ph.key] = full;
    lane1v1[ph.key] = Buffer.from(full).toString('base64');
  });

  const duels = {};
  DUEL_PHASES.forEach((ph) => {
    const full = new Uint8Array(totalPairs * 3);
    sliceJobs.forEach((job, idx) => full.set(sliceResults[idx].duelOut[ph.key], job.startPair * 3));
    duels[ph.key] = Buffer.from(full).toString('base64');
  });

  const crossFull = new Uint8Array(totalPairs * 2);
  sliceJobs.forEach((job, idx) => crossFull.set(sliceResults[idx].crossOut, job.startPair * 2));
  const crossovers = Buffer.from(crossFull).toString('base64');
  console.log(`   -> Matriz completa concluída em ${((Date.now() - tMat) / 1000).toFixed(1)}s`);

  // 7) Teoria dos Jogos (Nash composto por função da rota) + Off-Meta Viável + True Ban Score na rota
  console.log('[7/7] Calculando Equilíbrio de Nash por Rota, Off-Meta Viável e True Ban Score...');
  const lv6Buf = laneBufs.lv6;
  const lv11Buf = laneBufs.lv11;
  const lv16Buf = laneBufs.lv16;

  function roleMatchupWin(role, kA, kB) {
    if (kA === kB) return 50;
    const iA = champToIdx[kA], iB = champToIdx[kB];
    const w6 = getWinFromBuf(lv6Buf, iA, iB, N) - 50;
    const w11 = getWinFromBuf(lv11Buf, iA, iB, N) - 50;
    const w16 = getWinFromBuf(lv16Buf, iA, iB, N) - 50;
    const tfDiff = (builds[kA].tfImpact.score - builds[kB].tfImpact.score) * 1.15;
    const cpA = combatProfiles[kA] || {}, cpB = combatProfiles[kB] || {};

    let delta = 0;
    if (role === 'TOP') {
      delta = w6 * 0.42 + w16 * 0.24 + tfDiff * 0.34;
    } else if (role === 'JNG') {
      const clearDiff = ((cpA.clearSpeed || 5) - (cpB.clearSpeed || 5)) * 1.8;
      delta = w6 * 0.30 + w11 * 0.16 + clearDiff * 0.16 + tfDiff * 0.38;
    } else if (role === 'MID') {
      const waveDiff = ((cpA.waveclear || 5.5) - (cpB.waveclear || 5.5)) * 1.6;
      delta = w6 * 0.34 + w11 * 0.20 + waveDiff * 0.14 + tfDiff * 0.32;
    } else if (role === 'ADC') {
      const b2Diff = ((bot2v2Avg[kA] ?? 50) - (bot2v2Avg[kB] ?? 50)) * 1.1;
      delta = b2Diff * 0.28 + w16 * 0.30 + tfDiff * 0.42;
    } else if (role === 'SUP') {
      const b2Diff = ((bot2v2Avg[kA] ?? 50) - (bot2v2Avg[kB] ?? 50)) * 1.1;
      const utilDiff = ((cpA.lowEconUtility || 5) - (cpB.lowEconUtility || 5)) * 1.6;
      delta = b2Diff * 0.34 + utilDiff * 0.20 + tfDiff * 0.46;
    } else {
      delta = w6 * 0.5 + tfDiff * 0.5;
    }
    return Math.min(88, Math.max(12, 50 + delta));
  }

  function isViableOffMeta(role, k) {
    const cp = combatProfiles[k];
    if (!cp) return false;
    if (role === 'JNG') return cp.clearSpeed >= 6.0;
    if (role === 'MID') return cp.waveclear >= 6.5 && (cp.effectiveCombatRange >= 520 || cp.gapClose >= 5.5);
    if (role === 'ADC') return (cp.range >= 450 || cp.effectiveCombatRange >= 680) && !cp.isEnchanter;
    if (role === 'SUP') return cp.lowEconUtility >= 6.5 || cp.isEnchanter || cp.kitCcSec >= 1.15;
    if (role === 'TOP') return !cp.isEnchanter && (cp.gapClose >= 4.0 || cp.peelKite >= 5.5 || cp.tags.includes('Fighter') || cp.tags.includes('Tank'));
    return true;
  }

  for (let i = 0; i < N; i++) {
    const k = champs[i];
    const nativeRole = builds[k].role;
    const rolePool = (rolePools[nativeRole] || []).filter((x) => x !== k && champToIdx[x] !== undefined);
    const peers = rolePool.length ? rolePool : champs.filter((x) => x !== k);

    let sum6 = 0, sum16 = 0, sumRoleComposite = 0;
    for (const opp of peers) {
      const j = champToIdx[opp];
      sum6 += getWinFromBuf(lv6Buf, i, j, N);
      sum16 += getWinFromBuf(lv16Buf, i, j, N);
      sumRoleComposite += roleMatchupWin(nativeRole, k, opp);
    }
    const avg6 = sum6 / peers.length;
    const avg16 = sum16 / peers.length;
    const avgRole = sumRoleComposite / peers.length;
    const tfScore = builds[k].tfImpact.score;

    builds[k].globalAvg1v1 = { lv6: Number(avg6.toFixed(1)), lv16: Number(avg16.toFixed(1)) };
    builds[k].trueBanScore = Number((avgRole * 0.55 + tfScore * 0.45).toFixed(1));
  }

  const nashMeta = {};
  const offMeta = {};
  for (const role of Object.keys(rolePools)) {
    const pool = (rolePools[role] || []).filter((k) => champToIdx[k] !== undefined);
    const M = pool.length;
    const poolSet = new Set(pool);

    const W = Array.from({ length: M }, (_, i) =>
      Float64Array.from({ length: M }, (_, j) => roleMatchupWin(role, pool[i], pool[j]))
    );

    const nash = computeNashFromWinMatrix(W, 2000);
    const nashRows = pool
      .map((k, idx) => {
        let sumW = 0, worstW = 100, worstChamp = null;
        for (let j = 0; j < M; j++) {
          if (idx === j) continue;
          const w = W[idx][j];
          sumW += w;
          if (w < worstW) { worstW = w; worstChamp = pool[j]; }
        }
        return {
          champ: k,
          nashPct: Number((nash.weights[idx] * 100).toFixed(2)),
          avgPoolWin: Number((sumW / Math.max(1, M - 1)).toFixed(1)),
          worstWin: Math.round(worstW),
          worstCounter: worstChamp
        };
      })
      .sort((a, b) => b.nashPct - a.nashPct || b.avgPoolWin - a.avgPoolWin);

    nashMeta[role] = {
      exploitabilityPct: nash.exploitability,
      top: nashRows.slice(0, 12),
      all: nashRows
    };

    const outsiders = champs
      .filter((k) => !poolSet.has(k) && isViableOffMeta(role, k))
      .map((k) => {
        const cIdx = champToIdx[k];
        let sumComp = 0, sum6 = 0, sum16 = 0, worstComp = 100, worstChamp = null;
        for (let j = 0; j < M; j++) {
          const opp = pool[j];
          const oIdx = champToIdx[opp];
          const wComp = roleMatchupWin(role, k, opp);
          const w6 = getWinFromBuf(lv6Buf, cIdx, oIdx, N);
          const w16 = getWinFromBuf(lv16Buf, cIdx, oIdx, N);
          sumComp += wComp;
          sum6 += w6;
          sum16 += w16;
          if (wComp < worstComp) { worstComp = wComp; worstChamp = opp; }
        }
        return {
          champ: k,
          nativeRole: builds[k].role,
          avgRoleWin: Number((sumComp / Math.max(1, M)).toFixed(1)),
          avgLv6: Number((sum6 / Math.max(1, M)).toFixed(1)),
          avgLv16: Number((sum16 / Math.max(1, M)).toFixed(1)),
          worstLv6: Math.round(worstComp),
          worstCounter: worstChamp
        };
      })
      .sort((a, b) => b.avgRoleWin - a.avgRoleWin || b.avgLv6 - a.avgLv6)
      .slice(0, 15);

    offMeta[role] = outsiders;
  }

  // Salva binsByKey com reconciled: false para o HUD no navegador reconstruir os conjuntos derivados automaticamente ao abrir
  const serializedBins = {};
  for (const [k, b] of Object.entries(binsByKey)) {
    serializedBins[k] = { ...b, reconciled: false };
  }

  const payload = {
    formatVersion: FORMAT_VERSION,
    engineVersion: ENGINE_VERSION,
    cdragonPatch: CDRAGON_PATCH,
    ddVersion,
    generatedAt: new Date().toISOString(),
    champs,
    benchmarks,
    classOpps,
    sitOpps,
    medianTeam,
    builds,
    kits: { binsByKey: serializedBins, cdragonChampsByKey },
    lane1v1,
    duels,
    crossovers,
    nashMeta,
    offMeta,
    botDuos
  };

  fs.writeFileSync(OUT_FILE, JSON.stringify(payload), 'utf8');
  const sizeKb = (fs.statSync(OUT_FILE).size / 1024).toFixed(1);

  const itName = (id) => itemsById[id]?.name || id || '—';
  const spName = { 1: 'Purificar', 3: 'Exaustão', 6: 'Fantasma', 7: 'Curar', 11: 'Golpear', 12: 'Teleporte', 14: 'Incendiar', 21: 'Barreira' };
  const rankable = champs.filter((k) => !emptyKitChamps.includes(k));
  const topTf = rankable.slice().sort((a, b) => builds[b].tfImpact.score - builds[a].tfImpact.score).slice(0, 10);
  const topBans = rankable.slice().sort((a, b) => builds[b].trueBanScore - builds[a].trueBanScore).slice(0, 10);
  const topGold = rankable
    .filter((k) => builds[k].goldSpike)
    .sort((a, b) => builds[b].goldSpike.per1k - builds[a].goldSpike.per1k)
    .slice(0, 10);

  const md = [
    `# Relatório Matemático do Patch ${ddVersion} (Motor Físico v4 — 100% API)`,
    `Gerado em: ${payload.generatedAt} | ${N} campeões | ${totalPairs.toLocaleString('pt-BR')} pares 1v1 | ${allBotDuos.length} duplas 2v2`,
    '',
    '## 1. Equilíbrio de Nash (Meta Inexplorável por Função da Rota)',
    ...Object.entries(nashMeta).map(([role, d]) =>
      `### ${role} (explorabilidade: ${d.exploitabilityPct}%)\n` +
      d.top.slice(0, 6).map((x, i) =>
        `${i + 1}. **${x.champ}** — peso Nash: **${x.nashPct}%** | média vs rota: ${x.avgPoolWin}% | pior matchup: ${x.worstCounter} (${x.worstWin}%)`
      ).join('\n')
    ),
    '',
    '## 2. Caçador de Off-Meta Viável (Top 5 de fora da rota com perfil macro compatível)',
    ...Object.entries(offMeta).map(([role, list]) =>
      `### ${role}\n` +
      list.slice(0, 5).map((x, i) =>
        `${i + 1}. **${x.champ}** (origem: ${x.nativeRole}) — **${x.avgRoleWin}%** na rota (1v1 Nv.6: ${x.avgLv6}% | Nv.16: ${x.avgLv16}%) | pior: ${x.worstCounter} (${x.worstLv6}%)`
      ).join('\n')
    ),
    '',
    '## 3. Top 15 Duplas 2v2 Bot Lane (ADC + SUP)',
    ...botDuos.top50.slice(0, 15).map((d, i) =>
      `${i + 1}. **${d.adc} + ${d.sup}** — **${d.win}%** médio (vs Engage ${d.vs.engage}% / Poke ${d.vs.poke}% / Peel ${d.vs.peel}%) | TTK ADC: ${d.ttk}s | CC: ${d.cc}s`
    ),
    '',
    '## 4. Maiores Monstros de Team Fight 5v5 (Acesso Real + AoE + Peel)',
    ...topTf.map((k, i) => {
      const t = builds[k].tfImpact;
      return `${i + 1}. **${k}** (${builds[k].role}) — Score 5v5: **${t.score}%** (Neutra ${t.neutral}% | Engage ${t.engage}% | vs Engage ${t.vsEngage}%)`;
    }),
    '',
    '## 5. Top 10 Bans Matemáticos (Domínio na Própria Rota + TF 5v5)',
    ...topBans.map((k, i) =>
      `${i + 1}. **${k}** (${builds[k].role}) — **${builds[k].trueBanScore}** (Rota Nv.6: ${builds[k].globalAvg1v1.lv6}% | Nv.16: ${builds[k].globalAvg1v1.lv16}% | TF 5v5: ${builds[k].tfImpact.score}%)`
    ),
    '',
    '## 6. Maiores Spikes por 1.000 de Ouro (Builds Coerentes 100% API)',
    ...topGold.map((k, i) => {
      const g = builds[k].goldSpike;
      const sp = builds[k].bestSpell2;
      const spLabel = spName[sp.id] || sp.id;
      const tpDeltaTxt = sp.id === 12 ? 'melhor feitiço de rota' : `${sp.deltaVsTp >= 0 ? '+' : ''}${sp.deltaVsTp}% vs TP`;
      return `${i + 1}. **${k}** + **${itName(g.id)}** (${g.gold}g) — **+${g.gain}%** winrate (**+${g.per1k}% / 1000g**) | Melhor feitiço: ${spLabel} (${tpDeltaTxt})`;
    }),
    '',
    ...(emptyKitChamps.length ? ['## Aviso: campeões sem dano detectado na API (fora dos rankings acima)', `${emptyKitChamps.length} campeões: ${emptyKitChamps.join(', ')}.`, ''] : []),
    ''
  ].join('\n');

  fs.writeFileSync(REPORT_FILE, md, 'utf8');
  ipv4Agent.destroy();

  console.log(`\nConcluído em ${((Date.now() - tStart) / 1000).toFixed(1)}s!`);
  console.log(`Dados 16.24: ${OFFLINE_DIR}`);
  console.log(`Cache JSON : ${OUT_FILE} (${sizeKb} KB)`);
  console.log(`Relatório  : ${REPORT_FILE}`);
})();