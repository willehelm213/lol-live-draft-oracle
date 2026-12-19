/**
 * ============================================================================
 * ORACLE — AUDITORIA AUTOMÁTICA DE REALISMO DO MOTOR v4 (100% OFFLINE)
 * Uso: node validar_simulador.js
 * Saída: imprime resumo no console e salva relatório completo em cache/validacao_simulador.txt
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
const OUT_FILE = path.join(CACHE_DIR, 'validacao_simulador.txt');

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

function pad(str, len) {
  const s = String(str);
  return s.length >= len ? s.slice(0, len) : s + ' '.repeat(len - s.length);
}

(function main() {
  const t0 = Date.now();
  if (!fs.existsSync(BUNDLE_FILE)) {
    console.error('ERRO: bundle_pt_BR.json nao encontrado em ' + BUNDLE_FILE);
    process.exit(1);
  }

  const bundle = JSON.parse(fs.readFileSync(BUNDLE_FILE, 'utf8'));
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

  // Re-parseia TODOS os .bin e champions pt_br do disco com o parser ATUAL (js/01_estado_e_dados.js)
  const champs = Object.keys(championsByKey).sort();
  let binOk = 0, cdOk = 0;
  for (const k of champs) {
    const bf = path.join(BINS_DIR, `${k}.bin.json`);
    if (fs.existsSync(bf)) {
      ctx.__T__ = { k, bj: JSON.parse(fs.readFileSync(bf, 'utf8')) };
      vm.runInContext('{ const p = parseChampBin(__T__.k, __T__.bj); if (p) { HUD_STATE.champBinsByKey[__T__.k] = p; if (p.adPerLevel > 0) HUD_STATE.championsByKey[__T__.k].stats.attackdamageperlevel = p.adPerLevel; } }', ctx);
      binOk++;
    }
    const cf = path.join(CHAMPS_DIR, `${k}.json`);
    if (fs.existsSync(cf)) {
      ctx.__T__ = { k, cj: JSON.parse(fs.readFileSync(cf, 'utf8')) };
      vm.runInContext('{ const p = parseCDragonChamp(__T__.k, __T__.cj); if (p) HUD_STATE.cdragonChampsByKey[__T__.k] = p; }', ctx);
      cdOk++;
    }
  }
  delete ctx.__T__;

  // Modo diagnóstico de kit: node validar_simulador.js --kit Vayne Syndra Yone  (substitui diagnosticar_kit.js)
  const kitIdx = process.argv.indexOf('--kit');
  if (kitIdx !== -1) {
    ctx.__KITS__ = process.argv.slice(kitIdx + 1).filter(a => !a.startsWith('--'));
    const kitText = vm.runInContext(`(() => {
      const out = [];
      const L = (s = '') => out.push(s);
      const last = a => (Array.isArray(a) && a.length ? a[a.length - 1] : a);
      const fmtF = f => f ? ('flat=' + +(last(f.flat) || 0).toFixed(4) + (f.isPercent ? ' [%]' : '') + ' tAD=' + (last(f.tAd) || 0) + ' bAD=' + (last(f.bAd) || 0) + ' AP=' + (last(f.ap) || 0) + ' %HP=' + (last(f.targetHpPct) || 0) + (['tgtTAd','tgtBAd','tgtAp','tgtHp','tgtBHp','tgtArmor','tgtBArmor','tgtMr','tgtBMr'].map(k => (last(f[k]) ? ' ' + k + '=' + +last(f[k]).toFixed(6) : '')).join('')) + ((f.bArmor && last(f.bArmor)) ? ' bArm=' + last(f.bArmor) : '') + ((f.bMr && last(f.bMr)) ? ' bMR=' + last(f.bMr) : '') + (f.byLevel ? ' L6=' + +(f.byLevel[6] || 0).toFixed(4) : '')) : 'null';
      for (const k of __KITS__) {
        const bin = HUD_STATE.champBinsByKey[k], cd = HUD_STATE.cdragonChampsByKey[k];
        L('==================== ' + k + ' ====================');
        if (!bin || !cd) { L('  SEM .bin ou SEM champions/*.json'); continue; }
        const pm = bin.passiveMeta || {};
        L('PASSIVA: maxStacks=' + pm.maxStacks + ' extraHp=' + Boolean(pm.extraHpFormula) + ' bonusAdMax=' + Boolean(pm.bonusAdAtMaxFormula) + ' asPorStack=' + Boolean(pm.asPerStackFormula) + ' bleed=' + Boolean(pm.bleedPerStackFormula) + ' onHit=' + Boolean(pm.onHitFormula) + ' heal=' + Boolean(pm.healFormula) + ' shield=' + Boolean(pm.shieldFormula));
        const _pSlot = (cf) => { for (const [n, v] of Object.entries(pm)) if (v && v === cf) return n; return null; };
        Object.entries((bin.passive && bin.passive.calcsMap) || {}).forEach(([cn, cf]) => L('  [P] calc ' + cn + ' ' + fmtF(cf) + ' -> ' + (_pSlot(cf) || 'NAO MAPEADO')));
        L('  [P] texto: ' + String(cd.passiveDesc || '').replace(/<[^>]+>/g, '').replace(/ +/g, ' ').slice(0, 420));
        L('TRACOS: aoeEngage=' + AOE_ENGAGE_CHAMPS.has(k) + ' isEngage=' + getChampTacticalProfile(HUD_STATE.championsByKey[k]).isEngage + ' initiator=' + INITIATOR_CHAMPS.has(k) + ' antiTank=' + ANTI_TANK_CHAMPS.has(k) + ' healer=' + HEALER_CHAMPS.has(k) + ' poke=' + POKE_CHAMPS.has(k) + ' enchanter=' + ENCHANTER_CHAMPS.has(k));
        (bin.spells || []).forEach((sp, i) => {
          const cs = (cd.parsedSpells || [])[i] || {};
          if (!sp) { L('  [slot ' + i + '] (vazio)'); return; }
          L('  [' + (cs.slotKey || i) + '] ' + (cs.name || '?') + ' | cd=' + JSON.stringify((sp.cds || []).slice(0, 3)) + ' | tagDano=' + Boolean(cs.hasDamageTag) + ' hasDamage=' + sp.hasDamage + ' | nthHit=' + sp.nthHitEvery + ' recast=' + sp.recastCount + ' empAA=' + sp.empoweredAttackCount + ' toggle=' + Boolean(sp.isToggleDot) + ' dash=' + Boolean(sp.hasDash) + ' aoe=' + Boolean(sp.isAoe) + ' cc=' + JSON.stringify(sp.hardCcSec));
          (sp.damageInstances || []).forEach(di => L('       dano ' + di.dmgKind + ' [' + di.rawName + '] ' + fmtF(di.formula) + (di.isSecondaryHit ? ' (secundario)' : '')));
          L('       dvObj: ' + Object.entries(sp.dvObj || {}).slice(0, 30).map(([a, b]) => a + '=' + (Array.isArray(b) ? b[0] : b)).join(', '));
          L('       texto: ' + String(cs.dynDesc || '').replace(/<[^>]+>/g, '').replace(/\\s+/g, ' ').slice(0, 420));
        });
        L('');
      }
      return out.join('\\n');
    })()`, ctx);
    fs.mkdirSync(CACHE_DIR, { recursive: true });
    fs.writeFileSync(path.join(CACHE_DIR, 'diagnostico_kit.txt'), kitText, 'utf8');
    console.log(kitText);
    console.log('\nSalvo em: ' + path.join(CACHE_DIR, 'diagnostico_kit.txt'));
    process.exit(0);
  }

  // Modo: node validar_simulador.js --passivas  -> lista, para os 173 campeoes, calculos de PASSIVA sem destino no motor (pMeta), com o texto da passiva.
  if (process.argv.includes('--passivas')) {
    const txt = vm.runInContext(`(() => {
      const out = [];
      const NL = String.fromCharCode(10);
      const last = a => (Array.isArray(a) ? (a.length ? a[a.length - 1] : 0) : a);
      let nDano = 0, nTotal = 0;
      for (const k of Object.keys(HUD_STATE.champBinsByKey).sort()) {
        const bin = HUD_STATE.champBinsByKey[k], cd = HUD_STATE.cdragonChampsByKey[k];
        if (!bin || !bin.passive || !cd) continue;
        const pm = bin.passiveMeta || {};
        const mapped = new Set(Object.values(pm).filter(v => v && typeof v === 'object'));
        const un = Object.entries(bin.passive.calcsMap || {}).filter(([cn, cf]) => !mapped.has(cf));
        if (!un.length) continue;
        const raw = String(cd.passiveDesc || '');
        const causaDano = /<physicalDamage>|<magicDamage>|<trueDamage>/i.test(raw);
        nTotal++; if (causaDano) nDano++;
        const fm = cf => 'flat=' + +(last(cf.flat) || 0).toFixed(4) + (cf.isPercent ? '[%]' : '') + (last(cf.bAd) ? ' bAD=' + last(cf.bAd) : '') + (last(cf.tAd) ? ' tAD=' + last(cf.tAd) : '') + (last(cf.ap) ? ' AP=' + last(cf.ap) : '') + (cf.byLevel ? ' L6=' + +(cf.byLevel[6] || 0).toFixed(3) : '');
        out.push(k + (causaDano ? '  [passiva causa dano]' : '') + ' :: ' + un.map(([cn, cf]) => cn + '(' + fm(cf) + ')').join(' | '));
        out.push('    ' + raw.replace(/<[^>]+>/g, '').replace(/ +/g, ' ').slice(0, 300));
      }
      out.unshift('=== PASSIVAS COM CALCULO SEM DESTINO NO MOTOR: ' + nTotal + ' campeoes (' + nDano + ' com dano no texto) ===');
      // v4.1.14: cabecalho com o que a regra de passiva on-hit MAPEOU (texto completo da API), para auditar quem entrou
      const mapeadas = [];
      for (const k of Object.keys(HUD_STATE.champBinsByKey).sort()) {
        const pm = (HUD_STATE.champBinsByKey[k] || {}).passiveMeta;
        if (!pm || !pm.onHitFormula || !pm.onHitMode) continue;
        const calcsMap = (HUD_STATE.champBinsByKey[k].passive || {}).calcsMap || {};
        const calcKey = Object.keys(calcsMap).find(n => calcsMap[n] === pm.onHitFormula) || '?';
        const cdKey = pm.onHitCooldownFormula ? (Object.keys(calcsMap).find(n => calcsMap[n] === pm.onHitCooldownFormula) || '?') : '-';
        mapeadas.push('  ' + k.padEnd(12) + pm.onHitMode.padEnd(9) + (pm.onHitStackCap ? '/' + pm.onHitStackCap : '').padEnd(3) + ' ' + calcKey + '  recarga=' + cdKey);
      }
      const cab = ['=== PASSIVAS MAPEADAS COMO ON-HIT: ' + mapeadas.length + ' campeoes (campeao | modo | calculo | recarga) ==='].concat(mapeadas, ['']);
      return cab.concat(out).join(NL);
    })()`, ctx);
    fs.mkdirSync(CACHE_DIR, { recursive: true });
    fs.writeFileSync(path.join(CACHE_DIR, 'passivas_nao_mapeadas.txt'), txt, 'utf8');
    console.log(txt);
    console.log('\nSalvo em: ' + path.join(CACHE_DIR, 'passivas_nao_mapeadas.txt'));
    process.exit(0);
  }

  const report = vm.runInContext(`(() => {
    const allKeys = Object.keys(HUD_STATE.championsByKey).sort();
    const roleOf = k => ROLES.find(r => (ROLE_POOLS[r] || []).includes(k)) || 'MID';
    const r1 = v => Math.round(v * 10) / 10;

    const mk = (k, role, lvl, items = [], spell2 = null, ksId = null) => {
      const c = HUD_STATE.championsByKey[k];
      const prof = getChampTacticalProfile(c);
      const rec = ARCHETYPE_RECOMMENDATIONS[prof.primaryTag] || ARCHETYPE_RECOMMENDATIONS.Fighter;
      return {
        champKey: k, level: lvl, spell1Id: 4,
        spell2Id: spell2 != null ? spell2 : (role === 'JNG' ? 11 : rec.spell2),
        keystoneId: ksId || rec.keystoneId,
        items: items.slice(), kills: 0, deaths: 0, assists: 0, assignedRole: role
      };
    };

    const mkOpt = (k, role, lvl, items = [], spell2 = null) => {
      const p0 = mk(k, role, lvl, items, spell2);
      const ev0 = evaluatePlayerPower(p0, lvl);
      const bestKs = rankAllKeystonesForMatchup(ev0, createBenchmarkTarget(lvl), 'mixed').results[0]?.keystoneId || p0.keystoneId;
      p0.keystoneId = bestKs;
      return { p: p0, ev: evaluatePlayerPower(p0, lvl) };
    };

    // 1) VARREDURA DOS 173 CAMPEÕES NO NV.6 (sem itens)
    const champStats = allKeys.map(k => {
      const role = roleOf(k);
      const u = mkOpt(k, role, 6);
      const ev = u.ev;
      const bin = HUD_STATE.champBinsByKey[k];
      const cd = HUD_STATE.cdragonChampsByKey[k];
      const dmgSlotsBin = (bin?.spells || []).filter(sp => sp && sp.hasDamage).length;
      const dmgSlotsCd = (cd?.parsedSpells || []).filter(sp => sp && sp.hasDamageTag).length;
      const hasHook = Boolean(KIT_MECHANICS_HOOKS[k]);
      return {
        k, role, tag: (ev.tags || [])[0] || '?',
        hp: r1(ev.totalHp), armor: r1(ev.totalArmor), mr: r1(ev.totalMr),
        dps: r1(ev.dps), burst3s: r1(ev.burst), ehp: Math.round(ev.ehp),
        cc: ev.kitCcSec, aaUptime: ev.combatProfile?.aaUptime ?? 0.68,
        dmgSlotsBin, dmgSlotsCd, hasHook,
        ks: KEYSTONE_DATA[u.p.keystoneId]?.name || u.p.keystoneId
      };
    });

    const zeroBinNoHook = champStats.filter(x => x.dmgSlotsBin === 0 && !x.hasHook);
    const lowDpsOutliers = champStats.filter(x => !ENCHANTER_CHAMPS.has(x.k) && x.dps < 105).sort((a, b) => a.dps - b.dps).slice(0, 15);
    const highDpsOutliers = champStats.slice().sort((a, b) => b.dps - a.dps).slice(0, 15);
    const lowHpFightersTanks = champStats.filter(x => (x.tag === 'Fighter' || x.tag === 'Tank') && x.hp < 980).sort((a, b) => a.hp - b.hp);
    const highCcOutliers = champStats.slice().sort((a, b) => b.cc - a.cc).slice(0, 10);

    // 2) BATERIA DE MATCHUPS CLÁSSICOS DO LOL REAL (Nv.6 sem itens)
    // Faixas esperadas [min, max] representam o que é plausível em partidas reais com nível/ouro iguais
    const classicTests = [
      { a: 'Darius',   b: 'Garen',    role: 'TOP', expect: [50, 62], note: 'Darius levemente favorito em all-in' },
      { a: 'Darius',   b: 'Chogath',  role: 'TOP', expect: [52, 65], note: 'Darius pune Cho no all-in longo' },
      { a: 'Darius',   b: 'Vayne',    role: 'TOP', expect: [34, 50], note: 'Vayne caita Darius (nao pode dar 70% Darius)' },
      { a: 'Darius',   b: 'Caitlyn',  role: 'TOP', expect: [34, 52], note: 'Caitlyn tem 650 range + E (nao pode dar 65% Darius)' },
      { a: 'Kled',     b: 'Darius',   role: 'TOP', expect: [38, 54], note: 'Skill/Darius leve; Kled nao pode ter 20%!' },
      { a: 'Jax',      b: 'Darius',   role: 'TOP', expect: [42, 56], note: 'Skill matchup (Jax E bloqueia W/stacks)' },
      { a: 'Aatrox',   b: 'Darius',   role: 'TOP', expect: [42, 58], note: 'Skill matchup no Top' },
      { a: 'Chogath',  b: 'Garen',    role: 'TOP', expect: [44, 58], note: 'Equilibrado / sustentabilidade' },
      { a: 'Ahri',     b: 'Zed',      role: 'MID', expect: [44, 58], note: 'Skill matchup Mid' },
      { a: 'Orianna',  b: 'Yasuo',    role: 'MID', expect: [42, 58], note: 'Poke/controle vs mobilidade' },
      { a: 'Syndra',   b: 'Yone',     role: 'MID', expect: [44, 58], note: 'Mago de burst vs Yone' },
      { a: 'LeeSin',   b: 'Sejuani',  role: 'JNG', expect: [48, 62], note: 'Lee Sin vence 1v1 cedo contra tanque' },
      { a: 'Viego',    b: 'Amumu',    role: 'JNG', expect: [48, 62], note: 'Duelista vence tanque no 1v1' },
      { a: 'Singed',   b: 'Darius',   role: 'TOP', expect: [36, 52], note: 'Darius pune Singed direto, mas Singed da dano de Q' }
    ];

    const matchupResults = classicTests.filter(t => HUD_STATE.championsByKey[t.a] && HUD_STATE.championsByKey[t.b]).map(t => {
      const uA = mkOpt(t.a, t.role, 6);
      const uB = mkOpt(t.b, t.role, 6);
      const m = evaluateLaneMatchup1v1(uA.p, uB.p, uA.ev, uB.ev);
      const sA = simulateCombatWindow(uA.ev, { ...uB.ev, incomingDpsEst: uA.ev.dps }, uA.p.keystoneId, 8.0);
      const sB = simulateCombatWindow(uB.ev, { ...uA.ev, incomingDpsEst: uB.ev.dps }, uB.p.keystoneId, 8.0);
      const ok = m.blueLaneProb >= t.expect[0] && m.blueLaneProb <= t.expect[1];
      return {
        duel: t.a + ' x ' + t.b,
        role: t.role,
        prob: m.blueLaneProb,
        s3: m.shortBluePct,
        s8: m.longBluePct,
        hpA: Math.round(uA.ev.totalHp),
        hpB: Math.round(uB.ev.totalHp),
        dmg8A: Math.round(sA.totalDmg),
        dmg8B: Math.round(sB.totalDmg),
        kiteA: sA.kitingUptime,
        expect: t.expect[0] + '-' + t.expect[1] + '%',
        status: ok ? 'OK' : 'ALERTA',
        note: t.note
      };
    });

    // 3) BOT LANE 2v2 (Engage vs Poke vs Encantador)
    const botTests = [
      { bA: 'Jinx',    bS: 'Lulu',     rA: 'Jhin',    rS: 'Velkoz',   note: 'Hyper+Encantador vs Poke (nao pode ser stomp de Velkoz)' },
      { bA: 'Draven',  bS: 'Nautilus', rA: 'Jhin',    rS: 'Velkoz',   note: 'Engage forte deve punir Velkoz fragil' },
      { bA: 'Caitlyn', bS: 'Lux',      rA: 'Kaisa',   rS: 'Leona',    note: 'Poke vs Engage equilibrado' },
      { bA: 'Vayne',   bS: 'Milio',    rA: 'Caitlyn', rS: 'Morgana',  note: 'Cait+Morg pressiona cedo mas Milio segura' }
    ];
    const botResults = botTests.map(bt => {
      const mkB = (k, r, sp2) => mkOpt(k, r, r === 'SUP' ? 5 : 6, [], sp2);
      const bA = mkB(bt.bA, 'ADC', 21), bS = mkB(bt.bS, 'SUP', ENCHANTER_CHAMPS.has(bt.bS) ? 3 : 14);
      const rA = mkB(bt.rA, 'ADC', 21), rS = mkB(bt.rS, 'SUP', ENCHANTER_CHAMPS.has(bt.rS) ? 3 : 14);
      const res = evaluateBotLane2v2(bA.p, bS.p, rA.p, rS.p, bA.ev, bS.ev, rA.ev, rS.ev);
      return {
        matchup: bt.bA + '+' + bt.bS + ' vs ' + bt.rA + '+' + bt.rS,
        bluePct: res.blue2v2Pct,
        ttkB: r1(res.b.ttkAdc),
        ttkR: r1(res.r.ttkAdc),
        shieldB: Math.round(res.b.duoShield),
        shieldR: Math.round(res.r.duoShield),
        note: bt.note
      };
    });

    // 4) TESTE DE 1º ITEM & FEITIÇO EM 15 ARQUÉTIPOS (verifica se acabaram Singed BotRK / Aatrox BotRK / Incendiar 100%)
    const shopItems = Object.entries(HUD_STATE.itemsById)
      .filter(([id, it]) => !TRINKET_IDS.has(id) && it.gold && it.gold.total >= 2000 && (!it.into || !it.into.length) && !it.requiredChampion && !it.requiredAlly && !(it.tags || []).includes('Consumable') && !(it.tags || []).includes('Boots'))
      .map(([id]) => id);
    // Híbrido e on-hit derivados do .bin / XML dos itens (sem listas por nome ou ID)
    const kitRatios = k => { const b = HUD_STATE.champBinsByKey[k]; let ap = 0, ad = 0; (b?.spells || []).forEach(sp => { if (!sp) return; ap = Math.max(ap, ...(sp.apRatio || [0])); ad = Math.max(ad, ...(sp.adRatio || [0]), ...(sp.bonusAdRatio || [0])); }); return { ap, ad }; };
    const isOnHitItem = ext => Boolean(ext && (ext.hasOnHitCurrentHp || ext.hasOnHitThirdAttack || ext.hasOnHitGeneric));

    const opps11 = ['Ornn', 'Darius', 'Zed', 'Ahri', 'Jinx'].map(k => {
      const r = roleOf(k);
      const rec = ARCHETYPE_RECOMMENDATIONS[getChampTacticalProfile(HUD_STATE.championsByKey[k]).primaryTag] || ARCHETYPE_RECOMMENDATIONS.Fighter;
      return mkOpt(k, r, 11, rec.coreItem ? [rec.coreItem] : []);
    });
    const opps6 = ['Ornn', 'Darius', 'Zed', 'Ahri', 'Jinx'].map(k => mkOpt(k, roleOf(k), 6));

    const sampleChamps = ['Singed', 'Aatrox', 'Camille', 'Darius', 'Ornn', 'Chogath', 'Kled', 'Jax', 'Ahri', 'Orianna', 'Zed', 'Jinx', 'Jhin', 'Lulu', 'Nautilus'];
    const spNames = { 1: 'Purificar', 3: 'Exaustao', 6: 'Fantasma', 7: 'Curar', 11: 'Golpear', 12: 'Teleporte', 14: 'Incendiar', 21: 'Barreira' };

    const buildAudit = sampleChamps.filter(k => HUD_STATE.championsByKey[k]).map(k => {
      const role = roleOf(k);
      const c = HUD_STATE.championsByKey[k];
      const tags = c.tags || ['Fighter'];
      const prof = getChampTacticalProfile(c);
      const cp = getChampionCombatProfile(c, HUD_STATE.champBinsByKey[k], HUD_STATE.cdragonChampsByKey[k]);
      const _kr = kitRatios(k); const isHybrid = _kr.ap >= 0.35 && _kr.ad >= 0.35;
      const isAp = prof.dmgType.includes('AP') && !tags.includes('Marksman') && !isHybrid;
      const isPureAd = !prof.dmgType.includes('AP') && !isHybrid && !tags.includes('Tank') && !tags.includes('Support');
      const isTank = tags[0] === 'Tank';
      const isEnch = ENCHANTER_CHAMPS.has(k);
      const isLowAa = cp.aaUptime < 0.50;
      const isCrit = tags.includes('Marksman') || cp.aaUptime >= 0.80;

      const pool = shopItems.filter(id => {
        const it = HUD_STATE.itemsById[id]; const st = it.stats || {}; const ext = it._parsedStats || {};
        const ad = st.FlatPhysicalDamageMod || 0, ap = st.FlatMagicDamageMod || 0, crit = (st.FlatCritChanceMod || 0) * 100;
        const as = (st.PercentAttackSpeedMod || 0) * 100, hp = st.FlatHPPoolMod || 0, res = (st.FlatArmorMod || 0) + (st.FlatSpellBlockMod || 0);
        if (role === 'SUP' && (isEnch || isTank || tags[0] === 'Support') && !tags.includes('Mage') && (it.gold?.total || 3000) > 2750) return false;
        if (isEnch && (ad > 0 || crit > 0 || ext.lethality > 0 || isOnHitItem(ext))) return false;
        const _gold = it.gold?.total || 3000;
        if (!tags.includes('Marksman') && !tags.includes('Mage') && !isEnch && crit > 0 && hp === 0 && res === 0 && as === 0 && cp.aaUptime < 0.80) return false;
        if (tags.includes('Marksman') && _gold <= 2600 && crit === 0 && as === 0 && ap === 0) return false;
        if (isAp && (ad > 0 || crit > 0 || ext.lethality > 0 || ext.armorPenPct > 0 || isOnHitItem(ext) || (as >= 25 && ap < 40))) return false;
        if (isPureAd && (ap >= 35 || ext.magicPenFlat > 0 || ext.magicPenPct > 0)) return false;
        if (isLowAa && !isCrit && (crit > 0 || isOnHitItem(ext) || (as >= 30 && hp === 0 && res === 0 && ap < 40))) return false;
        if (isTank && !isHybrid && (crit > 0 || ext.lethality > 0 || isOnHitItem(ext) || (hp === 0 && res === 0 && ad >= 40))) return false;
        return true;
      });

      const baseKs = mkOpt(k, role, 11).p.keystoneId;
      const scored = pool.map(id => {
        const p = mk(k, role, 11, [id], null, baseKs);
        const ev = evaluatePlayerPower(p, 11);
        return { id, p, ev, prod: ev.dps * ev.ehp, hasP: Boolean(((e) => e && (e.hasSpellblade || e.hasOnHitCurrentHp || e.hasOnHitThirdAttack || e.hasOnHitGeneric || e.burnMaxHpPctSec > 0 || e.combatDmgAmpMax > 0 || e.armorShredPct > 0 || e.hasSpellBurst || e.hasTwoHitShield || e.hasFirstHitCritHeal || e.hasLifeline || e.hasImmolate || e.hasThorns || e.hasActiveAoE || e.hasAllyShieldOrHeal || e.hasStasis || e.hasSpellShield || e.apMultPct > 0 || e.hasExecuteLowHp))(HUD_STATE.itemsById[id]?._parsedStats)) };
      });
      const fin = new Set();
      scored.slice().sort((a, b) => b.prod - a.prod).slice(0, 8).forEach(x => fin.add(x.id));
      scored.filter(x => x.hasP).sort((a, b) => b.prod - a.prod).slice(0, 12).forEach(x => fin.add(x.id));

      let bestItem = null, bestWin = -1;
      for (const s of scored) {
        if (!fin.has(s.id)) continue;
        const w = opps11.reduce((acc, o) => acc + evaluateLaneMatchup1v1(s.p, o.p, s.ev, o.ev).blueLaneProb, 0) / opps11.length;
        if (w > bestWin) { bestWin = w; bestItem = s.id; }
      }

      const spPool = role === 'TOP' ? [12, 14, 6] : role === 'MID' ? [12, 14, 21] : role === 'ADC' ? [21, 7] : role === 'SUP' ? [14, 3] : [11];
      const ks6 = mkOpt(k, role, 6).p.keystoneId;
      const spRank = spPool.map(spId => {
        const p = mk(k, role, 6, [], spId, ks6);
        const ev = evaluatePlayerPower(p, 6);
        const w = opps6.reduce((acc, o) => acc + evaluateLaneMatchup1v1(p, o.p, ev, o.ev).blueLaneProb, 0) / opps6.length;
        return { spId, w: r1(w) };
      }).sort((a, b) => b.w - a.w);

      return {
        champ: k,
        role,
        aaUptime: cp.aaUptime,
        keystone: KEYSTONE_DATA[ks6]?.name || ks6,
        bestItem1: HUD_STATE.itemsById[bestItem]?.name || bestItem,
        win11: r1(bestWin),
        bestSpell: spNames[spRank[0].spId] + ' (' + spRank[0].w + '%)',
        secondSpell: spRank[1] ? (spNames[spRank[1].spId] + ' (' + spRank[1].w + '%)') : '-'
      };
    });

    // 5) TESTE DE TEAM FIGHT 5v5 (Colosso sem engage vs Iniciador AoE vs Encantador)
    const mkTfTeam = (keys) => keys.map((k, i) => {
      const r = ROLES[i];
      const lvl = Math.max(9, Math.min(13, 11 + (ROLE_ECONOMY_CURVES[r]?.lvlDelta?.mid || 0)));
      const rec = ARCHETYPE_RECOMMENDATIONS[getChampTacticalProfile(HUD_STATE.championsByKey[k]).primaryTag] || ARCHETYPE_RECOMMENDATIONS.Fighter;
      return mkOpt(k, r, lvl, rec.coreItem ? [rec.coreItem] : []);
    });
    const baseTeam = mkTfTeam(['Renekton', 'LeeSin', 'Ahri', 'Jinx', 'Nautilus']);
    const evalTfSwap = (idx, champKey) => {
      const t = baseTeam.slice();
      const r = ROLES[idx];
      const lvl = Math.max(9, Math.min(13, 11 + (ROLE_ECONOMY_CURVES[r]?.lvlDelta?.mid || 0)));
      const rec = ARCHETYPE_RECOMMENDATIONS[getChampTacticalProfile(HUD_STATE.championsByKey[champKey]).primaryTag] || ARCHETYPE_RECOMMENDATIONS.Fighter;
      t[idx] = mkOpt(champKey, r, lvl, rec.coreItem ? [rec.coreItem] : []);
      const bP = t.map(x => x.p), bE = t.map(x => x.ev);
      const rP = baseTeam.map(x => x.p), rE = baseTeam.map(x => x.ev);
      HUD_STATE.tfScenario = { initiator: 'neutral', targetsHit: 3, targetFocus: 'carries', manualTargets: [], ccDurationSec: null, followUp: 'full' };
      const neu = evaluateTeamFightScenario(bP, rP, bE, rE, 50).tfBluePct;
      HUD_STATE.tfScenario = { initiator: 'blue', targetsHit: 3, targetFocus: 'carries', manualTargets: [], ccDurationSec: null, followUp: 'full' };
      const eng = evaluateTeamFightScenario(bP, rP, bE, rE, 50).tfBluePct;
      HUD_STATE.tfScenario = { initiator: 'red', targetsHit: 3, targetFocus: 'carries', manualTargets: [], ccDurationSec: null, followUp: 'full' };
      const vsE = evaluateTeamFightScenario(bP, rP, bE, rE, 50).tfBluePct;
      return { champ: champKey, role: r, score: r1(neu * 0.44 + eng * 0.31 + vsE * 0.25), neutral: neu, engage: eng, vsEngage: vsE };
    };
    const tfCompare = [
      evalTfSwap(0, 'Ornn'),
      evalTfSwap(0, 'Darius'),
      evalTfSwap(0, 'Chogath'),
      evalTfSwap(0, 'Malphite'),
      evalTfSwap(2, 'Orianna'),
      evalTfSwap(2, 'Zed'),
      evalTfSwap(4, 'Lulu'),
      evalTfSwap(4, 'Milio'),
      evalTfSwap(4, 'Velkoz')
    ];

    return {
      totalChamps: allKeys.length,
      zeroBinNoHook,
      lowDpsOutliers,
      highDpsOutliers,
      lowHpFightersTanks,
      highCcOutliers,
      matchupResults,
      botResults,
      buildAudit,
      tfCompare
    };
  })();`, ctx);

  const lines = [];
  const add = (s = '') => lines.push(s);

  add(`=== AUDITORIA AUTOMATICA DO MOTOR v4 (${((Date.now() - t0) / 1000).toFixed(1)}s) ===`);
  add(`Campeoes carregados: ${report.totalChamps} | .bin lidos: ${binOk} | CDragon pt_br lidos: ${cdOk}`);
  add('');

  add('--- 1. ANOMALIAS DE PARSE & STATS (NV.6 SEM ITENS) ---');
  add(`Sem dano no .bin e sem hook dedicado (${report.zeroBinNoHook.length}): ${report.zeroBinNoHook.map(x => x.k).join(', ') || 'NENHUM'}`);
  add(`Lutadores/Tanques com HP Nv.6 < 980 (${report.lowHpFightersTanks.length}): ` +
    (report.lowHpFightersTanks.map(x => `${x.k} (${x.hp} HP)`).join(', ') || 'NENHUM'));
  add('');
  add('Top 10 MAIOR DPS Nv.6 (checar se ha algum valor absurdo > 230):');
  report.highDpsOutliers.slice(0, 10).forEach((x, i) => {
    add(`  ${pad(i + 1 + '.', 4)}${pad(x.k, 14)} ${pad(x.role, 5)} DPS=${pad(x.dps, 7)} Burst3s=${pad(x.burst3s, 7)} HP=${pad(x.hp, 7)} CC=${x.cc}s`);
  });
  add('');
  add('Top 10 MENOR DPS Nv.6 (nao-encantadores, checar kits sub-parseados < 105):');
  report.lowDpsOutliers.slice(0, 10).forEach((x, i) => {
    add(`  ${pad(i + 1 + '.', 4)}${pad(x.k, 14)} ${pad(x.role, 5)} DPS=${pad(x.dps, 7)} Burst3s=${pad(x.burst3s, 7)} binSlots=${x.dmgSlotsBin}/${x.dmgSlotsCd} hook=${x.hasHook}`);
  });
  add('');
  add('Top 10 MAIOR CC (kitCcSec):');
  report.highCcOutliers.forEach((x, i) => {
    add(`  ${pad(i + 1 + '.', 4)}${pad(x.k, 14)} ${pad(x.role, 5)} CC=${x.cc}s`);
  });
  add('');

  add('--- 2. BATERIA DE MATCHUPS CLASSICOS (NV.6 SEM ITENS) ---');
  let okCount = 0;
  report.matchupResults.forEach((m) => {
    if (m.status === 'OK') okCount++;
    add(`  [${pad(m.status, 6)}] ${pad(m.duel, 19)} ${pad(m.prob + '%', 5)} (3s:${pad(m.s3 + '%', 4)} 8s:${pad(m.s8 + '%', 4)}) | esp:${pad(m.expect, 8)} | HP:${m.hpA}/${m.hpB} | D8s:${m.dmg8A}/${m.dmg8B} | kiteA:${m.kiteA}`);
  });
  add(`  >> Placar Matchups Classicos: ${okCount}/${report.matchupResults.length} dentro da faixa realista`);
  add('');

  add('--- 3. BOT LANE 2v2 (ADC Nv.6 + SUP Nv.5) ---');
  report.botResults.forEach((b) => {
    add(`  ${pad(b.matchup, 34)} Azul=${pad(b.bluePct + '%', 5)} | TTK=${b.ttkB}s vs ${b.ttkR}s | Escudo=${b.shieldB} vs ${b.shieldR} | ${b.note}`);
  });
  add('');

  add('--- 4. AUDITORIA DE 1o ITEM (NV.11) & FEITICO (NV.6) ---');
  report.buildAudit.forEach((b) => {
    add(`  ${pad(b.champ, 11)} ${pad(b.role, 4)} aaUp=${pad(b.aaUptime, 5)} | Item1: ${pad(b.bestItem1, 28)} (${b.win11}%) | Spell: ${pad(b.bestSpell, 18)} vs ${b.secondSpell}`);
  });
  add('');

  add('--- 5. COMPARATIVO DE TEAM FIGHT 5v5 (TROCA ISOLADA NO TIME BASE) ---');
  report.tfCompare.forEach((t) => {
    add(`  ${pad(t.champ, 11)} (${t.role}) Score=${pad(t.score + '%', 6)} (Neutra ${t.neutral}% | Engage ${t.engage}% | vs Engage ${t.vsEngage}%)`);
  });

  const derived = vm.runInContext('({ aoeEngage: [...AOE_ENGAGE_CHAMPS], isEngage: Object.keys(HUD_STATE.championsByKey).filter(k => getChampTacticalProfile(HUD_STATE.championsByKey[k]).isEngage), initiator: [...INITIATOR_CHAMPS], antiTank: [...ANTI_TANK_CHAMPS], antiTankWhy: ANTI_TANK_WHY, healers: [...HEALER_CHAMPS], poke: [...POKE_CHAMPS], enchanter: [...ENCHANTER_CHAMPS] })', ctx);
  add('');
  add('--- 6. TRACOS TATICOS DERIVADOS DO .BIN (conferir se a lista faz sentido) ---');
  Object.entries(derived).filter(([nome]) => nome !== 'antiTankWhy').forEach(([nome, lista]) => add(`  ${pad(nome, 11)} (${lista.length}): ${lista.sort().join(', ')}`));
  add('  antiTank por causa (fixo = %vida fixo | attr = %vida escalado por atributo | pct = fórmula percentual | verd = dano verdadeiro):');
  derived.antiTank.slice().sort().forEach((c) => { const w = derived.antiTankWhy[c] || {}; add(`    ${pad(c, 12)} fixo=${w.fixo || 0} attr=${w.attr || 0} pct=${w.pct || 0} verd=${w.verd || 0}`); });

  fs.mkdirSync(CACHE_DIR, { recursive: true });
  fs.writeFileSync(OUT_FILE, lines.join('\n'), 'utf8');
  console.log(lines.join('\n'));
  console.log('\nRelatorio salvo em: ' + OUT_FILE);
})();