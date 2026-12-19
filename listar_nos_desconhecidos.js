/**
 * v3 — (v4.1.5) cada tipo não tratado agora lista TODOS os campeões/habilidades/cálculos onde aparece (P2),
 *        e a seção 4 lista os cálculos com fator de ricochete "1 + (N-1) x penalidade" (P4).
 * v2 — Varre os .bin e lista:
 *  (1) tipos de nó de fórmula NÃO tratados pelo parser, INCLUINDO tipos hasheados ({ee18a47b});
 *      o nó hasheado com StartDataValue+EndDataValue conta como tratado (v4.1.3, leitura estrutural);
 *  (2) campeões afetados pelo Bug #13: StatBy* com mStat explícito (AD/Armadura/RM) e nome de campo tipo "MaxHP…";
 *  (3) campeões afetados pelo Bug #12: Soma/Produto com StatBy* aninhado dentro de mFormulaParts.
 * Uso: node listar_nos_desconhecidos.js   |   Saída: cache/nos_desconhecidos.txt
 */
'use strict';
const fs = require('fs');
const path = require('path');
const BINS = path.join(__dirname, 'cache', 'offline_16.24', 'bins');
const OUT = path.join(__dirname, 'cache', 'nos_desconhecidos.txt');

const HANDLED = new Set([
  'NumberCalculationPart', 'NamedDataValueCalculationPart', 'EffectValueCalculationPart',
  'ByCharLevelInterpolationCalculationPart', 'ByCharLevelBreakpointsCalculationPart', 'ByCharLevelFormulaCalculationPart',
  'SumOfSubPartsCalculationPart', 'ProductOfSubPartsCalculationPart', 'ClampSubPartsCalculationPart',
  'StatByCoefficientCalculationPart', 'StatByNamedDataValueCalculationPart', 'StatBySubPartCalculationPart',
  'AbilityResourceByCoefficientCalculationPart', 'BuffCounterByNamedDataValueCalculationPart',
  'BuffCounterByCoefficientCalculationPart', 'GameCalculationModified', 'GameCalculationConditional', 'GameCalculation'
]);
const brief = (v, m = 420) => { const s = JSON.stringify(v); return s && s.length > m ? s.slice(0, m) + '...' : s; };
const isCalcNode = (n) => typeof n.__type === 'string' && (/Calculation/.test(n.__type) || /^\{[0-9a-f]+\}$/i.test(n.__type));
const hasStat = (n, d = 0) => !!n && typeof n === 'object' && d < 10 && (/^StatBy/.test(n.__type || '') || Object.keys(n).some((k) => typeof n[k] === 'object' && hasStat(n[k], d + 1)));

const unknown = new Map(), bug13 = new Map(), bug12 = new Map(), bounce = new Map();
const isBounceFactor = (n) => {
  if (!n || n.__type !== 'SumOfSubPartsCalculationPart' || !Array.isArray(n.mSubparts) || n.mSubparts.length !== 2) return false;
  const isOne = (x) => x && x.__type === 'NumberCalculationPart' && Number(x.mNumber) === 1;
  const isNm1Times = (x) => {
    if (!x || x.__type !== 'ProductOfSubPartsCalculationPart') return false;
    const a = x.mPart1;
    if (!a || a.__type !== 'SumOfSubPartsCalculationPart' || !Array.isArray(a.mSubparts) || a.mSubparts.length !== 2) return false;
    return a.mSubparts.some((y) => y && y.__type === 'NamedDataValueCalculationPart')
      && a.mSubparts.some((y) => y && y.__type === 'NumberCalculationPart' && Number(y.mNumber) === -1)
      && !!x.mPart2 && x.mPart2.__type === 'NamedDataValueCalculationPart';
  };
  const [a, b] = n.mSubparts;
  return (isOne(a) && isNm1Times(b)) || (isOne(b) && isNm1Times(a));
};
const addTo = (map, champ, line) => { if (!map.has(champ)) map.set(champ, new Set()); map.get(champ).add(line); };

function walk(node, ctx) {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) { node.forEach((x) => walk(x, ctx)); return; }
  const t = node.__type;
  if (typeof t === 'string' && isCalcNode(node)) {
    const structuralOk = (typeof node.StartDataValue === 'string' && typeof node.EndDataValue === 'string') || typeof node.mSpellCalculationKey === 'string'; // v4.1.6: referência a outro cálculo
    if (!HANDLED.has(t) && !structuralOk) {
      let s = unknown.get(t);
      if (!s) { s = { n: 0, champs: new Set(), exemplo: null }; unknown.set(t, s); }
      s.n++; s.champs.add(ctx.champ);
      if (!s.exemplo) s.exemplo = { champ: ctx.champ, spell: ctx.spell, calc: ctx.calc, json: brief(node) };
      (s.todos = s.todos || new Set()).add(`${ctx.champ} / ${ctx.spell} / ${ctx.calc}`);
    }
    if (/^StatBy/.test(t) && [1, 2, 5, 6].includes(node.mStat) && /target|maxhp|maxhealth|currenthp|missinghp/i.test(String(node.mDataValue || '')))
      addTo(bug13, ctx.champ, `${ctx.spell}.${ctx.calc} -> ${node.mDataValue} (mStat=${node.mStat})`);
  }
  if (t === 'ProductOfSubPartsCalculationPart' && (isBounceFactor(node.mPart1) || isBounceFactor(node.mPart2)))
    addTo(bounce, ctx.champ, `${ctx.spell}.${ctx.calc}`);
  for (const k of Object.keys(node)) walk(node[k], ctx);
}

const files = fs.readdirSync(BINS).filter((f) => f.endsWith('.bin.json'));
for (const f of files) {
  const champ = f.replace('.bin.json', '');
  let bin; try { bin = JSON.parse(fs.readFileSync(path.join(BINS, f), 'utf8')); } catch { continue; }
  for (const key of Object.keys(bin)) {
    const calcs = bin[key]?.mSpell?.mSpellCalculations;
    if (!calcs) continue;
    for (const [calc, node] of Object.entries(calcs)) {
      const ctx = { champ, spell: key.split('/').pop(), calc };
      walk(node, ctx);
      for (const p of (node?.mFormulaParts || [])) {
        if ((p?.__type === 'SumOfSubPartsCalculationPart' || p?.__type === 'ProductOfSubPartsCalculationPart') && hasStat(p))
          addTo(bug12, champ, `${ctx.spell}.${calc}`);
      }
    }
  }
}

const out = [`=== 1. Tipos de nó NÃO tratados (${unknown.size}) em ${files.length} campeões (inclui hasheados) ===\n`];
[...unknown.entries()].sort((a, b) => b[1].n - a[1].n).forEach(([t, s]) => {
  out.push(`### ${t} | ocorrências=${s.n} | campeões=${s.champs.size}`, `  ex: ${s.exemplo.champ} / ${s.exemplo.spell} / ${s.exemplo.calc}`, `  ${s.exemplo.json}`, `  TODOS (campeão / habilidade / cálculo):`, ...[...(s.todos || [])].sort().map((x) => `    - ${x}`), '');
});
const sec = (title, map) => {
  out.push(`\n=== ${title} (${map.size} campeões) ===`);
  [...map.entries()].sort().forEach(([c, set]) => out.push(`- ${c}: ${[...set].join('; ')}`));
};
sec('2. Bug #13 — mStat explícito + nome tipo MaxHP… (comportamento muda na v4.1.3)', bug13);
sec('3. Bug #12 — Soma/Produto com atributo aninhado (comportamento muda na v4.1.3)', bug12);
sec('4. P4 — fator de ricochete 1+(N-1)xpenalidade (v4.1.5: vale 1 em 1v1)', bounce);
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, out.join('\n'), 'utf8');
console.log(out.join('\n') + `\n\nSalvo em ${OUT}`);
