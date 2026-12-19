/**
 * Mostra o JSON BRUTO de um cálculo do .bin (e os DataValues da habilidade) para descobrir por que a fórmula vira zero.
 * Uso:  node dump_calc.js <Campeao> <NomeDoCalculo> [<NomeDoCalculo2> ...]
 * Ex.:  node dump_calc.js Vayne TotalDamage
 *       node dump_calc.js Kled MinimumDamageTooltip
 *       node dump_calc.js DrMundo CurrentHealthDamage
 *       node dump_calc.js Udyr OnHitDamage
 * Saída: console + cache/dump_calc.txt (acrescenta no fim do arquivo)
 */
'use strict';
const fs = require('fs');
const path = require('path');

const [champ, ...names] = process.argv.slice(2);
if (!champ || !names.length) {
  console.log('Uso: node dump_calc.js <Campeao> <NomeDoCalculo> [...]');
  process.exit(1);
}
const BIN = path.join(__dirname, 'cache', 'offline_16.24', 'bins', `${champ}.bin.json`);
const OUT = path.join(__dirname, 'cache', 'dump_calc.txt');
if (!fs.existsSync(BIN)) { console.log(`Nao achei ${BIN}`); process.exit(1); }

const bin = JSON.parse(fs.readFileSync(BIN, 'utf8'));
const want = names.map((n) => n.toLowerCase());
const out = [`\n================ ${champ} :: ${names.join(', ')} ================`];
let achou = false;

for (const key of Object.keys(bin)) {
  const ms = bin[key]?.mSpell;
  if (!ms) continue;
  const calcs = ms.mSpellCalculations || {};
  const hits = Object.keys(calcs).filter((k) => want.includes(k.toLowerCase()));
  const dvs = (ms.DataValues || []).filter((d) => want.includes(String(d.name).toLowerCase()));
  if (!hits.length && !dvs.length) continue;
  achou = true;
  out.push(`\n--- Habilidade: ${key}`);
  out.push(`cooldownTime=${JSON.stringify(ms.cooldownTime)}`);
  for (const k of hits) {
    out.push(`\n[mSpellCalculations.${k}] (JSON COMPLETO)`);
    out.push(JSON.stringify(calcs[k], null, 1));
    // Se o cálculo referencia outro cálculo, mostra também
    const refs = new Set();
    JSON.stringify(calcs[k]).replace(/"mModifiedGameCalculation":"([^"]+)"|"mConditionalGameCalculation":"([^"]+)"|"mDefaultGameCalculation":"([^"]+)"/g, (_, a, b, c) => { refs.add(a || b || c); return ''; });
    for (const r of refs) {
      const rk = Object.keys(calcs).find((x) => x.toLowerCase() === String(r).toLowerCase());
      if (rk) { out.push(`\n[referenciado: ${rk}]`); out.push(JSON.stringify(calcs[rk], null, 1)); }
    }
  }
  for (const d of dvs) out.push(`\n[DataValue ${d.name}] values=${JSON.stringify(d.values)}`);
  out.push(`\n[Todos os DataValues]`);
  (ms.DataValues || []).forEach((d) => out.push(`  - ${d.name}: ${JSON.stringify(d.values)}`));
  out.push(`\n[Nomes de todos os mSpellCalculations]: ${Object.keys(calcs).join(', ')}`);
}
if (!achou) out.push('NENHUM calculo/DataValue com esse nome. Rode sem filtro com inspecionar_api.js ou tente outro nome.');

fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.appendFileSync(OUT, out.join('\n') + '\n', 'utf8');
console.log(out.join('\n'));
console.log(`\n(acrescentado em ${OUT})`);
