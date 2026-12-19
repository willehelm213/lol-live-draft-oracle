/**
 * Lista, por campeao/habilidade, os calculos de dano cujo NOME indica VARIANTE ou ALTERNATIVA do mesmo golpe
 * (que o motor hoje soma como se fossem acertos separados). Serve para dimensionar o estrago antes de mexer no motor.
 * Uso: node listar_variantes.js   |   Saida: cache/variantes_dano.txt
 *
 * Grupos:
 *  A) EMPOWERED  : emp / empowered / enhanced / upgraded / zona (versao fortalecida do mesmo golpe)  -> alternativa
 *  B) SECONDARY  : secondary / second / splash / cleave / bounce / outer                              -> so alvos extras (1v1 nao conta)
 *  C) MODO       : tap / hold / charged / min / full                                                  -> modos alternativos
 *  D) SUBVARIANTE: nome no formato [Tooltip_]<slot><sub>... (ex.: Hwei QQ/QW/QE, EQ/EW/EE)            -> 3 variantes por slot
 * Mostra so habilidades com >= 2 calculos de dano (a soma so e problema com 2 ou mais).
 */
'use strict';
const fs = require('fs');
const path = require('path');
const BINS = path.join(__dirname, 'cache', 'offline_16.24', 'bins');
const OUT = path.join(__dirname, 'cache', 'variantes_dano.txt');
const G = {
  A_EMPOWERED: /\b(emp|empowered|enhanced|upgraded)\b/i,
  B_SECONDARY: /\b(secondary|second|splash|cleave|bounce|outer)\b/i,
  C_MODO: /\b(tap|hold|charged|min|full)\b/i,
  D_SUBVARIANTE: /^(tooltip_)?[qwer][qwer][a-z]/i,
};
const isDmgName = (n) => /(damage|dmg|dano)/i.test(n) && !/(heal|shield|cooldown|monster|minion|structure|tooltip_?only)/i.test(n.replace(/^tooltip_/i, ''));
const CHAMPS = path.join(__dirname, 'cache', 'offline_16.24', 'champions');
const dynCache = new Map();
const spellTexts = (champ) => {
  if (dynCache.has(champ)) return dynCache.get(champ);
  let arr = [];
  try { arr = (JSON.parse(fs.readFileSync(path.join(CHAMPS, `${champ}.json`), 'utf8')).spells || []).map((sp) => String(sp.dynamicDescription || sp.description || '')); } catch { /* sem CDragon */ }
  dynCache.set(champ, arr);
  return arr;
};
// janela de texto (sem tags) logo antes do placeholder @calc@
const ctxOf = (champ, calc) => {
  for (const t of spellTexts(champ)) {
    const i = t.toLowerCase().indexOf('@' + calc.toLowerCase() + '@');
    if (i < 0) continue;
    const before = t.slice(Math.max(0, i - 110), i).replace(/<[^>]+>/g, '').replace(/\s+/g, ' ');
    return before;
  }
  return null;
};
const res = Object.fromEntries(Object.keys(G).map((k) => [k, new Map()]));
const files = fs.existsSync(BINS) ? fs.readdirSync(BINS).filter((f) => f.endsWith('.bin.json')) : [];
for (const f of files) {
  const champ = f.replace('.bin.json', '');
  let bin; try { bin = JSON.parse(fs.readFileSync(path.join(BINS, f), 'utf8')); } catch { continue; }
  for (const key of Object.keys(bin)) {
    const calcs = bin[key]?.mSpell?.mSpellCalculations;
    if (!calcs) continue;
    const names = Object.keys(calcs).filter(isDmgName);
    if (names.length < 2) continue;
    const spell = key.split('/').pop();
    for (const [g, re] of Object.entries(G)) {
      const tokens = (n) => n.replace(/per\s*second/ig, 'PS').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_\d]+/g, ' ');
      const hit = names.filter((n) => (g === 'D_SUBVARIANTE' ? re.test(n) : re.test(tokens(n))));
      if (!hit.length) continue;
      const id = `${champ} / ${spell}`;
      if (!res[g].has(id)) res[g].set(id, { hit: new Set(), all: names });
      hit.forEach((h) => { res[g].get(id).hit.add(h); (res[g].get(id).ctx = res[g].get(id).ctx || {})[h] = ctxOf(champ, h); });
    }
  }
}
const out = [`=== Calculos de dano que o motor pode estar SOMANDO como acertos separados (${files.length} campeoes) ===`];
for (const [g, m] of Object.entries(res)) {
  const champs = new Set([...m.keys()].map((k) => k.split(' / ')[0]));
  out.push(`\n### ${g} | ${m.size} habilidades | ${champs.size} campeoes`);
  for (const [id, v] of [...m.entries()].sort()) {
    out.push(`  - ${id}: [${[...v.hit].join(', ')}]  (todos os calculos de dano: ${v.all.join(', ')})`);
    for (const h of v.hit) out.push(`       texto antes de @${h}@: "...${(v.ctx && v.ctx[h]) || '(placeholder nao aparece na descricao)'}"`);
  }
}
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, out.join('\n'), 'utf8');
const resumo = Object.entries(res).map(([g, m]) => `${g}: ${m.size} habilidades, ${new Set([...m.keys()].map((k) => k.split(' / ')[0])).size} campeoes`);
console.log(resumo.join('\n') + `\n\nLista completa (com o texto de cada habilidade) em ${OUT}\nMande ESTE ARQUIVO.`);
