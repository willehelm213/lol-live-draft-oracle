/**
 * Audita as builds do cache/oracle_precalc.json (sem precisar enviar o arquivo inteiro).
 * Uso: node auditar_builds.js [Campeao ...]      (padrao: Jinx Nasus Rengar Jhin Jax Vi Hwei Ivern)
 *      node auditar_builds.js --item <trecho do nome>   (lista quem compra o item e em que slot; ex.: --item Warmog)
 *      node auditar_builds.js --info <id>                (dados brutos do item no bundle; ex.: --info 663146)
 * Saida: console + cache/auditoria_builds.txt
 *  (1) build completa (item1/2/3 + botas + 1o spike + feitico) dos campeoes pedidos
 *  (2) ranking dos itens mais usados no 1o item e nas 3 builds, entre os 173 campeoes (detecta item "coringa")
 */
'use strict';
const fs = require('fs');
const path = require('path');
const CACHE = path.join(__dirname, 'cache');
const pre = JSON.parse(fs.readFileSync(path.join(CACHE, 'oracle_precalc.json'), 'utf8'));
let names = {};
try {
  const b = JSON.parse(fs.readFileSync(path.join(CACHE, 'offline_16.24', 'catalog', 'bundle_pt_BR.json'), 'utf8'));
  for (const [id, it] of Object.entries(b.item?.data || {})) names[id] = `${it.name} (${it.gold?.total ?? '?'}g)`;
} catch (e) { /* sem catalogo: imprime so os ids */ }
const nm = (x) => {
  if (x == null) return '-';
  const id = typeof x === 'object' ? (x.id ?? x.itemId ?? x.item) : x;
  return names[String(id)] || String(id);
};
const list = (a) => (Array.isArray(a) ? a.map(nm).join(' + ') : nm(a));
const argv = process.argv.slice(2);
if (argv[0] === '--info') {
  const b = JSON.parse(fs.readFileSync(path.join(CACHE, 'offline_16.24', 'catalog', 'bundle_pt_BR.json'), 'utf8'));
  const it = b.item?.data?.[argv[1]];
  console.log(it ? JSON.stringify({ id: argv[1], name: it.name, gold: it.gold, maps: it.maps, requiredChampion: it.requiredChampion, requiredAlly: it.requiredAlly, from: it.from, into: it.into, tags: it.tags, inStore: it.inStore, hideFromAll: it.hideFromAll, specialRecipe: it.specialRecipe }, null, 1) : 'Item ' + argv[1] + ' nao esta no bundle');
  process.exit(0);
}
if (argv[0] === '--item') {
  const q = String(argv.slice(1).join(' ')).toLowerCase();
  const rows = [];
  for (const [k, b] of Object.entries(pre.builds || {})) {
    ['items1', 'items2', 'items3'].forEach((slot, i) => {
      (Array.isArray(b[slot]) ? b[slot] : []).forEach((x, pos) => {
        if (nm(x).toLowerCase().includes(q)) rows.push(`${k.padEnd(14)} ${String(b.role).padEnd(4)} build${i + 1} posicao ${pos + 1}`);
      });
    });
  }
  console.log(`${rows.length} usos de "${q}"\n` + rows.join('\n'));
  process.exit(0);
}
const want = argv;
const picks = want.length ? want : ['Jinx', 'Nasus', 'Rengar', 'Jhin', 'Jax', 'Vi', 'Hwei', 'Ivern'];
const out = [];
out.push('=== 1. BUILDS DOS CAMPEOES PEDIDOS ===');
for (const k of picks) {
  const b = pre.builds?.[k];
  if (!b) { out.push(`${k}: NAO ENCONTRADO`); continue; }
  out.push(`\n${k} (${b.role})`);
  out.push(`  Build 1: ${list(b.items1)}`);
  out.push(`  Build 2: ${list(b.items2)}`);
  out.push(`  Build 3: ${list(b.items3)}`);
  out.push(`  Botas: ${nm(b.bestBoot)} | Spike: ${b.goldSpike ? JSON.stringify(b.goldSpike).slice(0, 160) : '-'} | Feitico: ${b.bestSpell2?.id ?? b.bestSpell2?.name ?? '-'}`);
}
const freq1 = new Map(), freqAll = new Map();
const bump = (m, id) => m.set(id, (m.get(id) || 0) + 1);
const keys = Object.keys(pre.builds || {});
for (const k of keys) {
  const b = pre.builds[k];
  const f1 = Array.isArray(b.items1) ? b.items1[0] : null;
  if (f1 != null) bump(freq1, nm(f1));
  for (const arr of [b.items1, b.items2, b.items3]) (Array.isArray(arr) ? arr : []).forEach((x) => bump(freqAll, nm(x)));
}
const top = (m, n) => [...m.entries()].sort((a, c) => c[1] - a[1]).slice(0, n).map(([n2, c]) => `  ${String(c).padStart(3)}x  ${n2}`);
out.push(`\n=== 2. ITENS MAIS USADOS (${keys.length} campeoes) ===`);
out.push('Como 1o item:'); out.push(...top(freq1, 12));
out.push('Em qualquer das 3 builds:'); out.push(...top(freqAll, 12));
fs.mkdirSync(CACHE, { recursive: true });
fs.writeFileSync(path.join(CACHE, 'auditoria_builds.txt'), out.join('\n'), 'utf8');
console.log(out.join('\n') + `\n\nSalvo em ${path.join(CACHE, 'auditoria_builds.txt')}`);
