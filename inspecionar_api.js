/**
 * ============================================================================
 * INSPETOR DA API OFFLINE (CDragon 16.24 .bin + champions/*.json + items + perks)
 * Uso: node inspecionar_api.js
 * Saída: cache/inspecao_api.txt (mande este arquivo para construirmos o parser 100% API)
 * ============================================================================
 */
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = __dirname;
const OFFLINE = path.join(ROOT, 'cache', 'offline_16.24');
const BINS_DIR = path.join(OFFLINE, 'bins');
const CHAMPS_DIR = path.join(OFFLINE, 'champions');
const CAT_DIR = path.join(OFFLINE, 'catalog');
const OUT_FILE = path.join(ROOT, 'cache', 'inspecao_api.txt');

const SAMPLE_CHAMPS = ['Aatrox', 'Kled', 'Braum', 'Rakan', 'Ahri', 'Syndra', 'Darius', 'Chogath', 'Jax', 'Singed'];
const SAMPLE_ITEMS = ['3078', '3153', '6672', '6653', '6655', '6692', '6610', '3071', '3068', '3075', '3047', '3110'];
const SAMPLE_PERKS = [8010, 8008, 8112];

const brief = (v, max = 260) => {
  const s = JSON.stringify(v);
  return s === undefined ? '(vazio)' : (s.length > max ? s.slice(0, max) + '...' : s);
};

const out = [];
const add = (line = '') => out.push(line);

add('================ 1. CAMPEOES (.bin.json + champions/*.json) ================');

for (const k of SAMPLE_CHAMPS) {
  add(`\n==================== ${k} ====================`);
  const binPath = path.join(BINS_DIR, `${k}.bin.json`);
  const cdPath = path.join(CHAMPS_DIR, `${k}.json`);

  if (fs.existsSync(binPath)) {
    const bin = JSON.parse(fs.readFileSync(binPath, 'utf8'));
    const allKeys = Object.keys(bin);

    // 1) Todos os CharacterRecord (ex: Kled + KledRider/Skaarl, Gnar + GnarBig)
    const charRecs = allKeys.filter((x) => bin[x]?.__type === 'CharacterRecord' || x.toLowerCase().includes('characterrecords/'));
    add(`[CharacterRecords] (${charRecs.length}):`);
    for (const rk of charRecs) {
      const r = bin[rk];
      if (!r || typeof r !== 'object') continue;
      add(`  * ${rk}`);
      add(`    baseHP=${brief(r.baseHP ?? r.healthBarHeight)} hpPerLvl=${brief(r.hpPerLevel)} baseAD=${brief(r.baseDamage)} adPerLvl=${brief(r.damagePerLevelModifiable)} range=${brief(r.attackRange)} ms=${brief(r.baseMoveSpeed)}`);
      add(`    spellNames=${brief(r.spellNames, 300)}`);
      if (r.extraSpells) add(`    extraSpells=${brief(r.extraSpells, 300)}`);
      if (r.mCharacterPassiveSpell) add(`    passiveSpell=${brief(r.mCharacterPassiveSpell)} passiveBuffs=${brief(r.mCharacterPassiveBuffs, 200)}`);
      if (r.mAbilities) add(`    mAbilities=${brief(r.mAbilities, 300)}`);
    }

    // 2) Passiva + Q/W/E/R + Sub-spells relevantes no .bin
    const rootKey = allKeys.find((x) => x.toLowerCase().endsWith('characterrecords/root'));
    const root = rootKey ? bin[rootKey] : null;
    const inspectSpells = [];
    if (root?.mCharacterPassiveSpell) inspectSpells.push(['PASSIVE', root.mCharacterPassiveSpell]);
    (root?.spellNames || []).slice(0, 4).forEach((sn, i) => inspectSpells.push(['QWER'[i], sn]));
    (root?.extraSpells || []).slice(0, 6).forEach((sn, i) => {
      if (sn && !/basicattack|critattack/i.test(sn)) inspectSpells.push([`EXTRA${i}`, sn]);
    });

    for (const [slotLbl, sn] of inspectSpells) {
      const short = String(sn).split('/').pop();
      const spKey = allKeys.find((x) => x.toLowerCase().endsWith('/' + String(sn).toLowerCase()) && bin[x]?.mSpell)
                 || allKeys.find((x) => x.toLowerCase().endsWith('/' + short.toLowerCase()) && bin[x]?.mSpell);
      add(`  [${slotLbl}] ${sn} -> ${spKey || 'NAO ENCONTRADO'}`);
      const ms = spKey && bin[spKey]?.mSpell;
      if (!ms) continue;
      add(`    cd=${brief(ms.cooldownTime)} ammoCd=${brief(ms.mAmmoRechargeTime)} castTime=${brief(ms.mCastTime ?? ms.castTime)} chan=${brief(ms.mChannelDuration)} range=${brief(ms.castRange)} target=${brief(ms.mTargetingTypeData?.__type)}`);
      if (Array.isArray(ms.DataValues) && ms.DataValues.length) {
        add(`    DataValues (${ms.DataValues.length}):`);
        ms.DataValues.forEach((dv) => add(`      - ${dv.name}: ${brief(dv.values, 120)}`));
      }
      const calcs = ms.mSpellCalculations || {};
      const cKeys = Object.keys(calcs);
      if (cKeys.length) {
        add(`    mSpellCalculations (${cKeys.length}):`);
        cKeys.forEach((ck) => add(`      - ${ck}: ${brief(calcs[ck], 320)}`));
      }
      if (Array.isArray(ms.mEffectAmount) && ms.mEffectAmount.some((e) => e?.value?.some((v) => v > 0))) {
        const effs = ms.mEffectAmount.map((e, idx) => `e${idx + 1}=${brief(e?.value, 70)}`).filter((s) => !s.includes('[0,0,0'));
        add(`    mEffectAmount: ${effs.slice(0, 6).join(' | ')}`);
      }
    }
  } else {
    add(`  ERRO: .bin nao encontrado em ${binPath}`);
  }

  if (fs.existsSync(cdPath)) {
    const cd = JSON.parse(fs.readFileSync(cdPath, 'utf8'));
    add(`  [CDragon pt_br] passive="${cd.passive?.name}": ${brief(cd.passive?.description, 260)}`);
    (cd.spells || []).slice(0, 4).forEach((sp, i) => {
      add(`  [CD ${'QWER'[i]}] "${sp.name}" cd=${brief(sp.cooldownCoefficients)} ammo=${brief(sp.ammo)} range=${brief(sp.range)} dmgType=${brief(sp.damageType)}`);
      add(`    dynDesc: ${brief(sp.dynamicDescription || sp.description, 360)}`);
    });
  }
}

add('\n================ 2. ITENS (bundle_pt_BR.json + catalog/items.json) ================');
const bundlePath = path.join(CAT_DIR, 'bundle_pt_BR.json');
const cdItemsPath = path.join(CAT_DIR, 'items.json');
const ddItems = fs.existsSync(bundlePath) ? (JSON.parse(fs.readFileSync(bundlePath, 'utf8')).item?.data || {}) : {};
const cdItemsList = fs.existsSync(cdItemsPath) ? JSON.parse(fs.readFileSync(cdItemsPath, 'utf8')) : [];
const cdItemsById = new Map(cdItemsList.map((x) => [String(x.id), x]));

for (const id of SAMPLE_ITEMS) {
  const dd = ddItems[id];
  const cd = cdItemsById.get(id);
  add(`\n--- ITEM ${id}: ${dd?.name || cd?.name || '?'} (gold=${dd?.gold?.total ?? cd?.priceTotal}) ---`);
  if (dd) {
    add(`  DD stats=${brief(dd.stats, 220)} tags=${brief(dd.tags)}`);
    add(`  DD desc=${brief(dd.description, 520)}`);
  }
  if (cd) {
    add(`  CD cats=${brief(cd.categories)} desc=${brief(cd.description, 520)}`);
  }
}

add('\n================ 3. RUNAS (catalog/perks.json) ================');
const perksPath = path.join(CAT_DIR, 'perks.json');
if (fs.existsSync(perksPath)) {
  const perks = JSON.parse(fs.readFileSync(perksPath, 'utf8'));
  for (const pid of SAMPLE_PERKS) {
    const pk = perks.find((x) => Number(x.id) === pid);
    if (pk) add(`\n--- PERK ${pid}: ${pk.name} ---\n  longDesc=${brief(pk.longDesc, 600)}`);
  }
}

fs.mkdirSync(path.dirname(OUT_FILE), { recursive: true });
fs.writeFileSync(OUT_FILE, out.join('\n'), 'utf8');
const kb = (fs.statSync(OUT_FILE).size / 1024).toFixed(1);
console.log(`Inspecao concluida! Salvo em ${OUT_FILE} (${kb} KB).`);