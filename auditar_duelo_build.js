/**
 * ============================================================================
 * ORACLE — DUELO COM A BUILD DE PRODUÇÃO (100% OFFLINE)  [v4.1.16]
 * Uso:   node auditar_duelo_build.js Jax:Darius Jax:Garen 16
 *        (formato A:B[:ROTA], nível por último; padrão 16)
 * Usa as builds de cache/oracle_precalc.json (itens do slot do nível: >=14 3 itens, >=9 2, >=5 1)
 * e mostra HP/resistências/DPS e a origem do dano em 8s (AAs, kit, item-passivas, runa, verdadeiro).
 * Saída: console + cache/auditoria_build.txt
 * Observação: kit e item-passivas são flags posicionais de addDamage, não somas de todo o dano do kit/itens.
 * ============================================================================
 */
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const CDRAGON_PATCH = '16.24';
const ROOT = __dirname;
const CACHE_DIR = path.join(ROOT, 'cache');
const OFFLINE_DIR = path.join(CACHE_DIR, `offline_${CDRAGON_PATCH}`);
const BUNDLE_FILE = path.join(OFFLINE_DIR, 'catalog', 'bundle_pt_BR.json');
const BINS_DIR = path.join(OFFLINE_DIR, 'bins');
const CHAMPS_DIR = path.join(OFFLINE_DIR, 'champions');
const PRECALC_FILE = path.join(CACHE_DIR, 'oracle_precalc.json');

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

function createVm() {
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
    fetch: () => Promise.reject(new Error('offline-validator')),
    URLSearchParams, Promise, Math, JSON, Set, Map, WeakMap,
    Object, Array, Date, Number, String, Boolean, RegExp, Error
  };
  ctx.window = ctx;
  ctx.globalThis = ctx;
  ctx.window.location = { search: '', protocol: 'http:', hostname: '127.0.0.1', origin: 'http://127.0.0.1:3007' };

  vm.createContext(ctx);
  for (const file of ENGINE_FILES) {
    vm.runInContext(fs.readFileSync(file, 'utf8'), ctx, { filename: file });
  }
  return ctx;
}

(function main() {
  const args = process.argv.slice(2);
  const specs = args.filter(a => a.includes(':'));
  const lvArg = Number(args.find(a => /^\d+$/.test(a)) || 16);
  if (!specs.length) {
    console.log('Uso: node auditar_duelo_build.js Jax:Darius Jax:Garen 16');
    process.exit(1);
  }
  if (!fs.existsSync(BUNDLE_FILE)) {
    console.error('ERRO: bundle_pt_BR.json nao encontrado em ' + BUNDLE_FILE);
    process.exit(1);
  }
  if (!fs.existsSync(PRECALC_FILE)) {
    console.error('ERRO: oracle_precalc.json nao encontrado em ' + PRECALC_FILE);
    process.exit(1);
  }

  const bundle = JSON.parse(fs.readFileSync(BUNDLE_FILE, 'utf8'));
  const precalc = JSON.parse(fs.readFileSync(PRECALC_FILE, 'utf8'));

  const championsByKey = {};
  const championsById = {};
  Object.values(bundle.champion.data || {}).forEach((c) => {
    championsById[Number(c.key)] = c;
    championsByKey[c.id] = c;
  });

  const runesById = {};
  (bundle.runesReforged || []).forEach((tree) => {
    runesById[tree.id] = { id: tree.id, name: tree.name, icon: tree.icon };
    (tree.slots || []).forEach((slot) => {
      (slot.runes || []).forEach((r) => {
        runesById[r.id] = { id: r.id, name: r.name, icon: r.icon, treeName: tree.name };
      });
    });
  });

  const summonersById = {};
  Object.values(bundle.summoner.data || {}).forEach((sp) => {
    summonersById[Number(sp.key)] = sp;
  });

  const itemsById = {};
  Object.entries(bundle.item.data || {}).forEach(([id, it]) => {
    if (it.gold && it.gold.purchasable && it.maps && it.maps['11']) {
      itemsById[id] = it;
    }
  });

  const ctx = createVm();
  ctx.__INIT__ = { ddVersion: bundle.ddVersion || '16.24.1', championsByKey, championsById, runesById, summonersById, itemsById };
  vm.runInContext(`(() => {
    const S = __INIT__;
    HUD_STATE.ddVersion = S.ddVersion;
    HUD_STATE.championsByKey = S.championsByKey;
    HUD_STATE.championsById = S.championsById;
    HUD_STATE.runesById = S.runesById;
    HUD_STATE.summonersById = S.summonersById;
    HUD_STATE.itemsById = S.itemsById;
    Object.values(HUD_STATE.itemsById).forEach(it => { it._parsedStats = parseExtendedItemStats(it); });
  })();`, ctx);
  delete ctx.__INIT__;

  // Carrega apenas os campeões envolvidos nos duelos (rápido e 100% fiel ao parser atual)
  const needed = new Set();
  specs.forEach(s => {
    const [a, b] = s.split(':');
    if (a) needed.add(a);
    if (b) needed.add(b);
  });
  for (const k of needed) {
    const bf = path.join(BINS_DIR, `${k}.bin.json`);
    if (fs.existsSync(bf)) {
      ctx.__T__ = { k, bj: JSON.parse(fs.readFileSync(bf, 'utf8')) };
      vm.runInContext('{ const p = parseChampBin(__T__.k, __T__.bj); if (p) { HUD_STATE.champBinsByKey[__T__.k] = p; if (p.adPerLevel > 0) HUD_STATE.championsByKey[__T__.k].stats.attackdamageperlevel = p.adPerLevel; } }', ctx);
    }
    const cf = path.join(CHAMPS_DIR, `${k}.json`);
    if (fs.existsSync(cf)) {
      ctx.__T__ = { k, cj: JSON.parse(fs.readFileSync(cf, 'utf8')) };
      vm.runInContext('{ const p = parseCDragonChamp(__T__.k, __T__.cj); if (p) HUD_STATE.cdragonChampsByKey[__T__.k] = p; }', ctx);
    }
  }
  delete ctx.__T__;

  ctx.__B__ = { specs, lvl: lvArg, builds: precalc.builds || {} };
  const txt = vm.runInContext(`(() => {
    const { specs, lvl, builds } = __B__;
    const roleOf = (k) => ROLES.find(r => (ROLE_POOLS[r] || []).includes(k)) || 'TOP';
    const itemsForLvl = (b, lv) => {
      if (!b) return [];
      if (lv >= 14) return (b.items3 || []).slice();
      if (lv >= 9) return (b.items2 || []).slice();
      if (lv >= 5) return (b.items1 || []).slice();
      return [];
    };
    const mkBuildPlayer = (k, role) => {
      const c = HUD_STATE.championsByKey[k];
      if (!c) throw new Error('Campeao nao existe: ' + k);
      const b = builds[k] || {};
      const items = itemsForLvl(b, lvl);
      const ksMap = b.ks || {};
      const ksKey = [3, 4, 6, 11, 16, 18].reduce((best, cur) => (Math.abs(cur - lvl) < Math.abs(best - lvl) ? cur : best), 6);
      const prof = getChampTacticalProfile(c);
      const rec = ARCHETYPE_RECOMMENDATIONS[prof.primaryTag] || ARCHETYPE_RECOMMENDATIONS.Fighter;
      const spell2Id = role === 'JNG' ? 11 : rec.spell2;
      const p = {
        champKey: k, level: lvl, spell1Id: 4, spell2Id,
        keystoneId: ksMap[String(lvl)] || ksMap[String(ksKey)] || rec.keystoneId,
        items, kills: 0, deaths: 0, assists: 0, assignedRole: role
      };
      const ev0 = evaluatePlayerPower(p, lvl);
      const bestK = rankAllKeystonesForMatchup(ev0, createBenchmarkTarget(lvl), 'mixed').results[0]?.keystoneId;
      if (bestK) p.keystoneId = bestK;
      return { p, ev: evaluatePlayerPower(p, lvl) };
    };

    const out = [];
    for (const sp of specs) {
      const [aKey, bKey, rArg] = sp.split(':');
      const role = rArg || roleOf(aKey);
      const A = mkBuildPlayer(aKey, role);
      const B = mkBuildPlayer(bKey, role);
      const res = evaluateLaneMatchup1v1(A.p, B.p, A.ev, B.ev);
      const simA = simulateCombatWindow(A.ev, { ...B.ev, incomingDpsEst: A.ev.dps }, A.p.keystoneId, 8.0);
      const simB = simulateCombatWindow(B.ev, { ...A.ev, incomingDpsEst: B.ev.dps }, B.p.keystoneId, 8.0);
      const itNames = (p) => (p.items || []).map(id => HUD_STATE.itemsById[id]?.name || id).join(' + ') || 'sem itens';
      const ksName = (id) => KEYSTONE_DATA[id]?.name || String(id);
      const f1 = (v) => Number(v || 0).toFixed(1);

      out.push(\`=== \${aKey} x \${bKey} | Nv.\${lvl} | build de producao | chance de \${aKey} = \${res.blueLaneProb}% (3s:\${res.shortBluePct}% 8s:\${res.longBluePct}%) ===\`);
      [[aKey, A, simA, res.kiteFactorA], [bKey, B, simB, res.kiteFactorB]].forEach(([nm, U, sim, kite]) => {
        out.push(\`  \${nm}: HP \${f1(U.ev.totalHp)} Arm \${f1(U.ev.totalArmor)} RM \${f1(U.ev.totalMr)} | DPS \${f1(U.ev.dps)} | dano 8s \${f1(sim.totalDmg)} [AAs \${sim.aaCount} | kit \${f1(sim.kitBonusDmg)} | item-passivas \${f1(sim.itemPassiveDmg)} | runa \${f1(sim.runeBonusDmg)} | verdadeiro \${f1(sim.trueDmgDealt)}] | kiting \${kite ?? 1}\`);
        out.push(\`      itens: \${itNames(U.p)} | runa \${ksName(U.p.keystoneId)}\`);
      });
      out.push('');
    }
    return out.join('\\n');
  })()`, ctx);

  console.log(txt);
  fs.mkdirSync(CACHE_DIR, { recursive: true });
  fs.writeFileSync(path.join(CACHE_DIR, 'auditoria_build.txt'), txt, 'utf8');
  process.exit(0);
})();
