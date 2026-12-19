/**
     * ============================================================================
     * OTIMIZADOR MATEMÁTICO: RANQUEIA TODAS AS 17 KEYSTONES PARA A MATCHUP ATUAL
     * v4.0 — 100% Dirigido pela API (ZERO nomes de campeões ou IDs de itens chumbados)
     * ============================================================================
     */
    function rankAllKeystonesForMatchup(attEval, defEval, windowMode = 'mixed') {
      const defSimObj = {
        ...defEval,
        incomingDpsEst: Math.max(60, defEval.dps || 120)
      };

      const incCcShort = Math.min(1.2, (defEval.kitCcSec || 0) * 0.45);
      const incCcLong = Math.min(1.9, (defEval.kitCcSec || 0) * 0.70);

      const baseShort = simulateCombatWindow(attEval, defSimObj, null, 3.0, { incomingCcSec: incCcShort });
      const baseLong = simulateCombatWindow(attEval, defSimObj, null, 8.0, { incomingCcSec: incCcLong });

      const calcNetScore = (sim, baseSim) => {
        const dmgGain = sim.totalDmg - baseSim.totalDmg;
        const ehpGain = (sim.ehpGained - baseSim.ehpGained) + ((sim.allyEhpGained || 0) - (baseSim.allyEhpGained || 0)) * 0.65;
        const dmgVal = dmgGain / Math.max(1, defEval.totalHp);
        const ehpVal = (ehpGain / Math.max(1, attEval.totalHp)) * 0.85;
        const goldVal = (sim.goldGained / 350) * 0.025;
        return {
          dmgGain,
          ehpGain,
          totalGainPct: (dmgVal + ehpVal + goldVal) * 100
        };
      };

      const allIds = Object.keys(KEYSTONE_DATA).map(Number);
      const results = allIds.map(kid => {
        const s3 = simulateCombatWindow(attEval, defSimObj, kid, 3.0, { incomingCcSec: incCcShort });
        const s8 = simulateCombatWindow(attEval, defSimObj, kid, 8.0, { incomingCcSec: incCcLong });
        const g3 = calcNetScore(s3, baseShort);
        const g8 = calcNetScore(s8, baseLong);

        const score = windowMode === 'short'
          ? g3.totalGainPct
          : windowMode === 'long'
            ? g8.totalGainPct
            : (g3.totalGainPct * 0.45 + g8.totalGainPct * 0.55);

        const activeSim = windowMode === 'short' ? s3 : s8;
        const activeGain = windowMode === 'short' ? g3 : g8;

        let shineNote = '';
        if (kid === 8010) {
          shineNote = s8.timeToMaxStacks !== null
            ? `Atinge 12 stacks em ${s8.timeToMaxStacks.toFixed(1)}s (+${Math.round(g8.dmgGain)} dano / +${Math.round(g8.ehpGain)} cura em 8s).`
            : `Não chega a 12 stacks na janela (${s8.maxStacksReached}/12 em 8s).`;
        } else if (kid === 8008) {
          shineNote = s8.timeToMaxStacks !== null
            ? `6 stacks em ${s8.timeToMaxStacks.toFixed(1)}s (${s8.aaCount} AAs em 8s vs ${baseLong.aaCount} sem runa).`
            : `Atinge ${s8.maxStacksReached}/6 stacks (${s8.aaCount} AAs em 8s).`;
        } else if (kid === 9923) {
          shineNote = `${s3.aaCount} AAs em 3s (vs ${baseShort.aaCount} sem runa) + Dano Verdadeiro; brilha em janela curta (${g3.totalGainPct.toFixed(1)}%).`;
        } else if (kid === 8112) {
          shineNote = s3.timeToMaxStacks !== null
            ? `Ativa em ${s3.timeToMaxStacks.toFixed(1)}s (+${Math.round(g3.dmgGain)} dano pós-mitigação); cai se a troca passar de 3s.`
            : 'Não completou 3 acertos em 3s.';
        } else if (kid === 8005) {
          shineNote = s8.timeToMaxStacks !== null
            ? `3º AA em ${s8.timeToMaxStacks.toFixed(1)}s → +8% dano em todo o resto da luta.`
            : 'Precisa encaixar 3 AAs para ativar +8% dano.';
        } else if (kid === 8128) {
          shineNote = s8.runeBonusDmg > 0
            ? `Alvo caiu <50% HP na janela (+${Math.round(g8.dmgGain)} dano); reseta em abates na TF.`
            : `Alvo NÃO caiu abaixo de 50% HP nesta janela (0 dano ativado).`;
        } else if (kid === 8439) {
          shineNote = attEval.hasHardCc
            ? `Mitiga +${Math.round(g3.ehpGain)} HP nos 2.5s de engage + explosão aos 2.5s.`
            : `${attEval.champ.name} não tem CC duro confiável → Pós-choque não ativa (0 ganho).`;
        } else if (kid === 8351) {
          shineNote = attEval.hasHardCc
            ? 'No 1v1 não reduz dano recebido por você (apenas aliados em 2v2/TF: -15%).'
            : 'Sem CC duro para ativar zonas glaciais.';
        } else if (kid === 8437) {
          shineNote = `${activeSim.maxStacksReached} proc(s) de Aperto (+${Math.round(activeGain.dmgGain)} mágico / +${Math.round(activeGain.ehpGain)} cura${attEval.isRanged ? ' — penalizado 40% por ser Ranged' : ''}).`;
        } else if (kid === 8229) {
          shineNote = `Amplificação por alcance (${attEval.range} rng → +${Math.round(Math.min(100, (attEval.range / 750) * 100))}% dano do Cometa).`;
        } else if (kid === 8992) {
          shineNote = s8.timeToMaxStacks !== null
            ? `Queimadura contínua sobe +75% após 3.0s (+${Math.round(g8.dmgGain)} dano mágico em 8s).`
            : `Dano contínuo de ${Math.round(g3.dmgGain)} mágico em 3s.`;
        } else if (kid === 8369) {
          shineNote = g3.dmgGain > 0
            ? `+7% Dano Verdadeiro em 3s (+${Math.round(s3.goldGained)}g gerados se acertar primeiro).`
            : 'Desvantagem de alcance dificulta acertar primeiro (runa entra em recarga).';
        } else if (kid === 8230) {
          shineNote = s3.extraMobilityUptime > 0
            ? `Ativou ≥25% HP em 3s → +${Math.round(s3.extraMobilityUptime * 100)}% MS por 4s para caitar/sair.`
            : 'Não causou 25% do HP do alvo em 3s (não ativou).';
        } else if (kid === 8465) {
          shineNote = g3.ehpGain > 0
            ? `Escudo de +${Math.round(g3.ehpGain)} HP efetivo com aliado próximo (2v2 Bot/TF).`
            : 'Exige aliado a até 350 unidades — não ativa em 1v1 isolado (só em 2v2/TF).';
        } else if (kid === 8360) {
          shineNote = '0 dano direto em 1v1; ganho exclusivo de macro (Golpear/TP/Exaustão extras).';
        } else {
          shineNote = `+${Math.round(activeGain.dmgGain)} dano / +${Math.round(activeGain.ehpGain)} HP ef. na janela.`;
        }

        return {
          keystoneId: kid,
          meta: KEYSTONE_DATA[kid],
          score,
          g3,
          g8,
          s3,
          s8,
          activeSim,
          activeGain,
          shineNote
        };
      }).sort((a, b) => b.score - a.score);

      return { results, baseShort, baseLong };
    }

    function setRuneOptWindow(mode) {
      HUD_STATE.runeOptimizer.windowMode = mode;
      document.querySelectorAll('.ro-win-btn').forEach(btn => {
        const active = btn.dataset.roWin === mode;
        btn.className = `ro-win-btn px-2.5 py-1 rounded-md text-[11px] font-semibold transition ${active ? 'bg-zinc-100 text-zinc-950' : 'text-zinc-400 hover:text-white'}`;
      });
      renderRuneOptimizer();
    }

    function applyKeystoneToPlayer(team, idx, keystoneId) {
      const list = team === 'blue' ? HUD_STATE.currentMatch.blueTeam : HUD_STATE.currentMatch.redTeam;
      if (list[idx]) {
        list[idx].keystoneId = keystoneId;
        recalculateLiveMatch();
      }
    }

    function renderRuneOptimizer(blueEvalsCache = null, redEvalsCache = null) {
      const selectEl = document.getElementById('rune-opt-target');
      const outputEl = document.getElementById('rune-optimizer-output');
      if (!selectEl || !outputEl) return;

      const match = HUD_STATE.currentMatch;
      if (!match.blueTeam.length || !match.redTeam.length) return;

      const prevVal = selectEl.value || HUD_STATE.runeOptimizer.selectedKey;
      const options = [];
      let defaultKey = 'blue:0';
      match.blueTeam.forEach((p, idx) => {
        if (!p) return;
        const k = `blue:${idx}`;
        if (p.isMe) defaultKey = k;
        const c = HUD_STATE.championsByKey[p.champKey];
        options.push(`<option value="${k}">[AZUL] ${p.assignedRole} — ${c ? c.name : p.champKey}${p.isMe ? ' (VOCÊ)' : ''}</option>`);
      });
      match.redTeam.forEach((p, idx) => {
        if (!p) return;
        const k = `red:${idx}`;
        if (p.isMe) defaultKey = k;
        const c = HUD_STATE.championsByKey[p.champKey];
        options.push(`<option value="${k}">[VERM] ${p.assignedRole} — ${c ? c.name : p.champKey}${p.isMe ? ' (VOCÊ)' : ''}</option>`);
      });

      selectEl.innerHTML = options.join('');
      const validVal = prevVal && options.some(o => o.includes(`value="${prevVal}"`)) ? prevVal : defaultKey;
      selectEl.value = validVal;
      HUD_STATE.runeOptimizer.selectedKey = validVal;

      const [team, idxStr] = validVal.split(':');
      const idx = Number(idxStr);
      const stageOverride = document.getElementById('lane-eval-stage')?.value || 'current';
      const resolveLvl = (p) => stageOverride === 'lvl3' ? 3 : stageOverride === 'lvl6' ? 6 : stageOverride === 'lvl18' ? (p.assignedRole === 'TOP' ? 20 : 18) : null;

      const attP = team === 'blue' ? match.blueTeam[idx] : match.redTeam[idx];
      const defP = team === 'blue' ? match.redTeam[idx] : match.blueTeam[idx];
      if (!attP || !defP) return;

      const attEval = (team === 'blue' ? blueEvalsCache?.[idx] : redEvalsCache?.[idx]) || evaluatePlayerPower(attP, resolveLvl(attP));
      const defEval = (team === 'blue' ? redEvalsCache?.[idx] : blueEvalsCache?.[idx]) || evaluatePlayerPower(defP, resolveLvl(defP));

      const winMode = HUD_STATE.runeOptimizer.windowMode;
      const { results, baseShort, baseLong } = rankAllKeystonesForMatchup(attEval, defEval, winMode);
      const top5 = results.slice(0, 5);
      const currentRankIdx = results.findIndex(r => r.keystoneId === attP.keystoneId);
      const currentEntry = results[currentRankIdx];

      const winLabel = winMode === 'short' ? 'Troca Curta (3s)' : winMode === 'long' ? 'All-In Estendido (8s)' : 'Misto (45% 3s + 55% 8s)';
      const wasAll17Open = Boolean(document.getElementById('rune-all17-details')?.open);

      outputEl.innerHTML = `
        <div class="bg-[#13151c] border border-white/[0.07] rounded-xl px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div>
            <strong class="text-zinc-100">${attEval.champ.name}</strong> <span class="text-zinc-400 font-mono">(Nv.${attEval.lvl} • ${Math.round(attEval.totalAd)} AD • ${Math.round(attEval.totalAp)} AP • ${attEval.realAs.toFixed(2)} AS • Rng ${attEval.range}${attEval.kitHook?.type === 'infiniteStack' ? ` • ${attEval.stacksCount} ${attEval.kitHook.unit}` : ''})</span>
            <span class="text-zinc-600 mx-1.5">vs</span>
            <strong class="text-zinc-100">${defEval.champ.name}</strong> <span class="text-zinc-400 font-mono">(Nv.${defEval.lvl} • ${Math.round(defEval.totalHp)} HP • ${Math.round(defEval.totalArmor)} ARM • ${Math.round(defEval.totalMr)} MR)</span>
          </div>
          <div class="font-mono text-[11px] text-sky-400">
            Equipada: ${currentEntry ? `#${currentRankIdx + 1} ${currentEntry.meta.name} (+${currentEntry.score.toFixed(1)}%)` : '—'} • ${winLabel}
          </div>
        </div>

        <div class="grid grid-cols-1 md:grid-cols-5 gap-2.5">
          ${top5.map((r, rank) => {
            const runeObj = HUD_STATE.runesById[r.keystoneId];
            const runeImg = runeObj ? getOracleRuneIconUrl(runeObj.icon) : '';
            const isEquipped = r.keystoneId === attP.keystoneId;
            const safeChampName = attEval.champ.name.replace(/'/g, "\\'");
            return `
              <div class="bg-[#13151c] rounded-xl p-3 border ${rank === 0 ? 'border-emerald-400/50' : isEquipped ? 'border-sky-400/50' : 'border-white/[0.07]'} flex flex-col justify-between space-y-2.5">
                <div class="flex items-start justify-between gap-2">
                  <div class="flex items-center gap-2 min-w-0">
                    ${runeImg ? `<img src="${runeImg}" class="w-7 h-7 shrink-0" />` : ''}
                    <div class="min-w-0">
                      <div class="text-[10px] font-mono ${rank === 0 ? 'text-emerald-400 font-bold' : 'text-zinc-500'}">#${rank + 1}${isEquipped ? ' • ATIVA' : ''}</div>
                      <div class="text-xs font-bold text-zinc-100 truncate">${r.meta.name}</div>
                    </div>
                  </div>
                  <span class="font-mono text-xs font-extrabold ${r.score > 0 ? 'text-emerald-400' : 'text-zinc-500'}">+${r.score.toFixed(1)}%</span>
                </div>

                <div class="grid grid-cols-2 gap-1 text-[10px] font-mono bg-[#0c0d12] rounded-lg p-1.5 border border-white/[0.06]">
                  <div><span class="text-zinc-500">3s:</span> <strong class="text-sky-400">+${r.g3.totalGainPct.toFixed(1)}%</strong></div>
                  <div><span class="text-zinc-500">8s:</span> <strong class="text-zinc-200">+${r.g8.totalGainPct.toFixed(1)}%</strong></div>
                  <div><span class="text-zinc-500">+Dano:</span> <strong class="text-zinc-100">${Math.round(r.activeGain.dmgGain)}</strong></div>
                  <div><span class="text-zinc-500">+EHP:</span> <strong class="text-emerald-400">${Math.round(r.activeGain.ehpGain)}</strong></div>
                </div>

                <p class="text-[11px] text-zinc-400 leading-snug">${r.shineNote}</p>

                <div class="flex items-center gap-1.5">
                  <button onclick="applyKeystoneToPlayer('${team}', ${idx}, ${r.keystoneId})" class="flex-1 py-1.5 rounded-lg text-[11px] font-semibold transition ${isEquipped ? 'bg-sky-500/20 text-sky-300 border border-sky-400/40' : 'bg-[#0c0d12] hover:bg-zinc-100 hover:text-zinc-950 text-zinc-200 border border-white/[0.10]'}">
                    ${isEquipped ? 'Em Uso' : 'Testar 1v1'}
                  </button>
                  <button onclick="exportRunePageToLcu(${r.keystoneId}, '${safeChampName}', ${Boolean(attEval.hasBonePlating)})" title="Exportar página completa para o Cliente do LoL" class="px-2.5 py-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 text-emerald-300 text-[10px] font-mono font-bold transition">
                    LoL
                  </button>
                </div>
              </div>
            `;
          }).join('')}
        </div>

        <details id="rune-all17-details" ${wasAll17Open ? 'open' : ''} class="group bg-[#13151c] border border-white/[0.07] rounded-xl p-3 text-xs">
          <summary class="cursor-pointer font-mono text-[11px] text-zinc-300 hover:text-white flex items-center justify-between select-none">
            <span>Tabela comparativa das 17 Keystones (Base sem runa: ${Math.round(baseShort.totalDmg)} dmg em 3s / ${baseShort.aaCount} AAs • ${Math.round(baseLong.totalDmg)} dmg em 8s / ${baseLong.aaCount} AAs)</span>
            <span class="text-zinc-500 group-open:rotate-180 transition-transform">▾</span>
          </summary>
          <div class="mt-3 overflow-x-auto">
            <table class="w-full text-left border-collapse text-[11px]">
              <thead>
                <tr class="border-b border-white/[0.08] text-zinc-500 font-mono">
                  <th class="py-1.5 pr-2">#</th>
                  <th class="py-1.5 pr-2">Keystone</th>
                  <th class="py-1.5 pr-2">3s</th>
                  <th class="py-1.5 pr-2">8s</th>
                  <th class="py-1.5 pr-2">+Dano</th>
                  <th class="py-1.5 pr-2">+EHP</th>
                  <th class="py-1.5 pr-2">AAs</th>
                  <th class="py-1.5">Diagnóstico Matemático</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-white/[0.05]">
                ${results.map((r, i) => `
                  <tr class="${r.keystoneId === attP.keystoneId ? 'bg-sky-500/10' : 'hover:bg-white/[0.03]'}">
                    <td class="py-1.5 pr-2 font-mono text-zinc-500">${i + 1}</td>
                    <td class="py-1.5 pr-2 font-semibold text-zinc-100 whitespace-nowrap">${r.meta.name}</td>
                    <td class="py-1.5 pr-2 font-mono text-sky-400">+${r.g3.totalGainPct.toFixed(1)}%</td>
                    <td class="py-1.5 pr-2 font-mono text-zinc-200">+${r.g8.totalGainPct.toFixed(1)}%</td>
                    <td class="py-1.5 pr-2 font-mono text-zinc-100">+${Math.round(r.activeGain.dmgGain)}</td>
                    <td class="py-1.5 pr-2 font-mono text-emerald-400">+${Math.round(r.activeGain.ehpGain)}</td>
                    <td class="py-1.5 pr-2 font-mono text-zinc-400">${r.activeSim.aaCount}</td>
                    <td class="py-1.5 text-zinc-400">${r.shineNote}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        </details>
      `;
    }

    function toggleMathNotesModal() {
      const el = document.getElementById('math-notes-panel');
      if (el) el.classList.toggle('hidden');
    }

    // ===== TEAM FIGHT AUTOMÁTICO =====
    let _tfAutoKey = null, _tfAutoRes = null;
    function applyAutoTeamFight(match, blueEvals, redEvals) {
      const real = HUD_STATE.tfScenario;
      const mySide = HUD_STATE.draft.userSide || 'blue';
      const enSide = mySide === 'blue' ? 'red' : 'blue';
      const key = mySide + JSON.stringify([...match.blueTeam, ...match.redTeam].map(p => p ? [p.champKey, p.level, (p.items || []).join(','), p.keystoneId] : null));
      if (key !== _tfAutoKey) {
        const out = {};
        try {
          [['mine', mySide], ['enemy', enSide]].forEach(([who, init]) => {
            const cands = [];
            ['carries', 'frontline'].forEach(f => ['partial', 'full'].forEach(fu => {
              let prev = null;
              for (let n = 1; n <= 5; n++) {
                HUD_STATE.tfScenario = { ...real, initiator: init, targetsHit: n, targetFocus: f, followUp: fu, ccDurationSec: null, manualTargets: [], mode: 'auto' };
                const r = evaluateTeamFightScenario(match.blueTeam, match.redTeam, blueEvals, redEvals, 50);
                const pct = init === 'blue' ? r.tfBluePct : 100 - r.tfBluePct;
                if (prev !== null && Math.abs(prev - pct) < 0.05) break;
                cands.push({ n, f, fu, pct }); prev = pct;
              }
            }));
            out[who] = cands;
          });
        } finally { HUD_STATE.tfScenario = real; }
        _tfAutoKey = key; _tfAutoRes = out;
      }
      const best = [..._tfAutoRes.mine].sort((a, b) => b.pct - a.pct)[0];
      const worst = [..._tfAutoRes.enemy].sort((a, b) => b.pct - a.pct)[0];
      if (real.mode !== 'manual' && best) {
        Object.assign(real, { initiator: mySide, targetsHit: best.n, targetFocus: best.f, followUp: best.fu, ccDurationSec: null, manualTargets: [] });
        syncTfScenarioButtons();
      }
      const panel = document.getElementById('tf-auto-panel');
      if (!panel || !best) return;
      const myEv = mySide === 'blue' ? blueEvals : redEvals;
      const src = evs => evs.filter(Boolean).map(ev => AOE_CC_PROFILES[ev.champ.id] ? `${ev.champ.name} (AoE ${AOE_CC_PROFILES[ev.champ.id].dur}s)` : (ev.kitCcSec >= 0.45 ? `${ev.champ.name} (${ev.kitCcSec.toFixed(1)}s)` : null)).filter(Boolean);
      const fol = evs => evs.filter(ev => ev && AOE_FOLLOWUP_CHAMPS.has(ev.champ.id)).map(ev => ev.champ.name);
      const fl = { carries: 'carries', frontline: 'frontline' };
      const cell = (list, n, fu) => { const c = list.filter(x => x.n === n && x.fu === fu).sort((a, b) => b.pct - a.pct)[0]; return c ? `<span class="${c.pct >= 55 ? 'text-emerald-400' : c.pct <= 45 ? 'text-rose-400' : 'text-zinc-200'} font-mono font-bold">${c.pct.toFixed(0)}%</span> <span class="text-[9px] text-zinc-500">${c.f === 'carries' ? 'carries' : 'front'}</span>` : '<span class="text-zinc-600">—</span>'; };
      const maxN = Math.max(..._tfAutoRes.mine.map(x => x.n));
      const rows = Array.from({ length: maxN }, (_, i) => i + 1).map(n => `<tr><td class="py-0.5 pr-3 font-mono text-zinc-500">CC ×${n}</td><td class="pr-3">${cell(_tfAutoRes.mine, n, 'partial')}</td><td>${cell(_tfAutoRes.mine, n, 'full')}</td></tr>`).join('');
      panel.innerHTML = `<div class="bg-[#13151c] border border-white/[0.07] rounded-xl p-3 h-full flex flex-col justify-between space-y-2">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <span class="text-[10px] font-mono font-bold uppercase tracking-wider text-emerald-400">Otimizador Automático de Engage 5v5</span>
          ${real.mode === 'manual' ? '<button onclick="HUD_STATE.tfScenario.mode=\'auto\';recalculateLiveMatch()" class="px-2 py-0.5 rounded bg-zinc-100 text-zinc-950 text-[10px] font-mono font-bold">Reset Auto</button>' : '<span class="px-1.5 py-0.5 rounded bg-emerald-500/15 text-[9px] font-mono font-bold text-emerald-300">AUTO</span>'}
        </div>
        <div class="text-xs font-bold text-zinc-100">Melhor Abertura Aliada: <span class="text-emerald-400 font-mono">${best.pct.toFixed(0)}%</span> — CC em <strong>${best.n}</strong> (${fl[best.f]}) + Follow-up <strong>${best.fu === 'full' ? '100%' : '50%'}</strong></div>
        <div class="grid grid-cols-1 md:grid-cols-2 gap-3 text-[11px] text-zinc-400">
          <div><table class="text-[10px]"><tr class="text-zinc-500 font-mono"><td></td><td class="pr-3">50% Follow</td><td>100% Follow</td></tr>${rows}</table></div>
          <div class="space-y-1 leading-snug">
            <div><strong class="text-zinc-200">Iniciadores:</strong> ${src(myEv).join(', ') || 'Sem CC duro'}</div>
            <div><strong class="text-zinc-200">Follow-up:</strong> ${fol(myEv).join(', ') || 'Dano single-target'}</div>
            <div class="text-rose-400/90"><strong>Risco Inimigo:</strong> ${worst ? `${worst.pct.toFixed(0)}% p/ eles c/ CC em ${worst.n}` : '—'}</div>
          </div>
        </div>
      </div>`;
    }

    function setTfScenario(key, val) {
      const sc = HUD_STATE.tfScenario;
      sc.mode = 'manual';
      if (key !== 'initiator' && sc.initiator === 'neutral') {
        sc.initiator = HUD_STATE.draft.userSide || 'blue';
      }
      sc[key] = val;

      if (key === 'targetFocus' && val !== 'manual') {
        sc.manualTargets = [];
      }
      if (key === 'targetsHit' && sc.targetFocus === 'manual') {
        sc.targetFocus = 'carries';
        sc.manualTargets = [];
      }

      syncTfScenarioButtons();
      recalculateLiveMatch();
    }

    function toggleTfManualTarget(defIdx) {
      const sc = HUD_STATE.tfScenario;
      sc.mode = 'manual';
      if (sc.initiator === 'neutral') {
        sc.initiator = HUD_STATE.draft.userSide || 'blue';
      }
      const cur = Array.isArray(sc.manualTargets) && sc.manualTargets.length > 0
        ? [...sc.manualTargets]
        : (sc._lastResolvedIndices ? [...sc._lastResolvedIndices] : [0]);

      const pos = cur.indexOf(defIdx);
      if (pos !== -1) {
        if (cur.length > 1) cur.splice(pos, 1);
      } else {
        cur.push(defIdx);
      }
      sc.targetFocus = 'manual';
      sc.manualTargets = cur;
      sc.targetsHit = cur.length;

      syncTfScenarioButtons();
      recalculateLiveMatch();
    }

    function syncTfScenarioButtons() {
      const sc = HUD_STATE.tfScenario;
      document.querySelectorAll('.tf-init-btn').forEach(btn => {
        const active = btn.dataset.tfInit === sc.initiator;
        btn.className = `tf-init-btn py-1 rounded text-[10px] font-semibold transition ${active ? 'bg-zinc-100 text-zinc-950' : 'text-zinc-400 hover:text-white'}`;
      });
      document.querySelectorAll('.tf-tgt-btn').forEach(btn => {
        const active = Number(btn.dataset.tfTargets) === Number(sc.targetsHit);
        btn.className = `tf-tgt-btn py-1 rounded text-[10px] font-mono font-bold transition ${active ? 'bg-zinc-100 text-zinc-950' : 'text-zinc-400 hover:text-white'}`;
      });
      document.querySelectorAll('.tf-focus-btn').forEach(btn => {
        const active = btn.dataset.tfFocus === sc.targetFocus;
        btn.className = `tf-focus-btn py-1 rounded text-[10px] font-semibold transition ${active ? 'bg-zinc-100 text-zinc-950' : 'text-zinc-400 hover:text-white'}`;
      });
      document.querySelectorAll('.tf-follow-btn').forEach(btn => {
        const active = btn.dataset.tfFollow === sc.followUp;
        btn.className = `tf-follow-btn py-1 rounded text-[10px] font-mono font-semibold transition ${active ? 'bg-zinc-100 text-zinc-950' : 'text-zinc-400 hover:text-white'}`;
      });
    }

    function cyclePlayerLevel(team, idx) {
      const list = team === 'blue' ? HUD_STATE.currentMatch.blueTeam : HUD_STATE.currentMatch.redTeam;
      const p = list[idx];
      if (!p) return;
      const maxLvl = p.assignedRole === 'TOP' ? 20 : 18;
      const steps = p.assignedRole === 'TOP' ? [1, 3, 6, 9, 11, 13, 16, 18, 20] : [1, 3, 6, 9, 11, 13, 16, 18];
      const next = steps.find(s => s > (p.level || 1)) || 1;
      p.level = Math.min(maxLvl, next);
      document.getElementById('lane-eval-stage').value = 'current';
      recalculateLiveMatch();
    }

    function promptPlayerLevel(team, idx) {
      const list = team === 'blue' ? HUD_STATE.currentMatch.blueTeam : HUD_STATE.currentMatch.redTeam;
      const p = list[idx];
      if (!p) return;
      const maxLvl = p.assignedRole === 'TOP' ? 20 : 18;
      const raw = prompt(`Digite o Nível exato (1 a ${maxLvl}) para ${p.champKey}:`, String(p.level || 1));
      if (raw === null) return;
      const val = Math.max(1, Math.min(maxLvl, Math.round(Number(raw))));
      if (!Number.isNaN(val)) {
        p.level = val;
        document.getElementById('lane-eval-stage').value = 'current';
        recalculateLiveMatch();
      }
    }

    function cyclePlayerSpell(team, idx, slotNum) {
      const list = team === 'blue' ? HUD_STATE.currentMatch.blueTeam : HUD_STATE.currentMatch.redTeam;
      const p = list[idx];
      if (!p) return;
      const order = [4, 14, 12, 3, 21, 1, 7, 6, 11];
      const prop = slotNum === 1 ? 'spell1Id' : 'spell2Id';
      const other = slotNum === 1 ? p.spell2Id : p.spell1Id;
      let curIdx = order.indexOf(p[prop]);
      for (let i = 1; i <= order.length; i++) {
        const cand = order[(curIdx + i) % order.length];
        if (cand !== other) {
          p[prop] = cand;
          break;
        }
      }
      recalculateLiveMatch();
    }

    function togglePlayerBonePlating(team, idx) {
      const list = team === 'blue' ? HUD_STATE.currentMatch.blueTeam : HUD_STATE.currentMatch.redTeam;
      const p = list[idx];
      if (!p) return;
      p.hasBonePlating = !p.hasBonePlating;
      recalculateLiveMatch();
    }

    function cyclePlayerStacks(team, idx) {
      const list = team === 'blue' ? HUD_STATE.currentMatch.blueTeam : HUD_STATE.currentMatch.redTeam;
      const p = list[idx];
      if (!p) return;
      const hook = KIT_MECHANICS_HOOKS[p.champKey];
      if (!hook || hook.type !== 'infiniteStack') return;
      const st = hook.step || 25;
      const presets = [0, st, st * 2, st * 4, st * 6, st * 9, st * 12, null];
      if (p.customStacks == null) {
        p.customStacks = presets[2];
      } else {
        const nextIdx = presets.findIndex(v => v !== null && v > p.customStacks);
        p.customStacks = nextIdx !== -1 ? presets[nextIdx] : null;
      }
      recalculateLiveMatch();
    }

    function promptPlayerStacks(team, idx) {
      const list = team === 'blue' ? HUD_STATE.currentMatch.blueTeam : HUD_STATE.currentMatch.redTeam;
      const p = list[idx];
      if (!p) return;
      const hook = KIT_MECHANICS_HOOKS[p.champKey];
      if (!hook || hook.type !== 'infiniteStack') return;
      const raw = prompt(`Digite os ${hook.unit} exatos de ${p.champKey} (deixe vazio p/ estimativa automática por tempo/nível):`, p.customStacks != null ? String(p.customStacks) : '');
      if (raw === null) return;
      if (raw.trim() === '') p.customStacks = null;
      else {
        const val = Math.max(0, Math.round(Number(raw)));
        if (!Number.isNaN(val)) p.customStacks = val;
      }
      recalculateLiveMatch();
    }

    /**
     * ============================================================================
     * MOTOR REAL DE MATCHUP 1v1 v4.0 (100% API)
     * - CC no relógio real (incomingCcSec) + Dodge/Esquiva lido do .bin
     * - Espaçamento/Poke pré-luta derivado de alcance, peelKite e gapClose da API
     * - Valor de tempo/reset de rota do Teleporte (12) separado do TTK de abate
     * - Curva logística calibrada (matchups iguais ~40%–60%, snowball real ~85%–92%)
     * ============================================================================
     */
    function evaluateLaneMatchup1v1(blueP, redP, bEval, rEval) {
      const bDefObj = { ...bEval, incomingDpsEst: rEval.dps };
      const rDefObj = { ...rEval, incomingDpsEst: bEval.dps };

      const bProf = bEval.combatProfile || { gapClose: 4.5, peelKite: 4.5, effectiveCombatRange: bEval.range || 175, waveclear: 5.5 };
      const rProf = rEval.combatProfile || { gapClose: 4.5, peelKite: 4.5, effectiveCombatRange: rEval.range || 175, waveclear: 5.5 };

      // 1) Stun/CC entra direto no relógio da simulação (ajustado por Tenacidade dentro de simulateCombatWindow)
      const rCcForB3 = Math.min(1.25, (rEval.kitCcSec || 0) * 0.52);
      const bCcForR3 = Math.min(1.25, (bEval.kitCcSec || 0) * 0.52);
      const rCcForB8 = Math.min(1.95, (rEval.kitCcSec || 0) * 0.80);
      const bCcForR8 = Math.min(1.95, (bEval.kitCcSec || 0) * 0.80);

      const bShortSim = simulateCombatWindow(bEval, rDefObj, blueP.keystoneId, 3.0, { incomingCcSec: rCcForB3 });
      const rShortSim = simulateCombatWindow(rEval, bDefObj, redP.keystoneId, 3.0, { incomingCcSec: bCcForR3 });
      const bLongSim = simulateCombatWindow(bEval, rDefObj, blueP.keystoneId, 8.0, { incomingCcSec: rCcForB8 });
      const rLongSim = simulateCombatWindow(rEval, bDefObj, redP.keystoneId, 8.0, { incomingCcSec: bCcForR8 });

      // 2) Feitiços de Invocador: Combate direto + Valor de Macro/Reset de Rota do Teleporte (12)
      const roleEco = (typeof ROLE_ECONOMY_CURVES !== 'undefined') ? ROLE_ECONOMY_CURVES : {};
      const spellExtra = (p, ev, oppEv, dur) => {
        const ids = [p.spell1Id, p.spell2Id];
        const frac = Math.min(1, ((ev.lvl || 1) - 1) / 17);
        const oppDps = oppEv.dps || 120;
        let dmg = 0, ehp = 0, laneTempoEhp = 0;
        if (ids.includes(14)) dmg += (70 + 340 * frac) * Math.min(1, dur / 5.0);
        if (ids.includes(21)) ehp += 120 + 360 * frac;
        if (ids.includes(7))  ehp += (80 + 238 * frac) * (oppEv.hasGrievousWounds ? 0.6 : 1.0);
        if (ids.includes(3))  ehp += Math.min(oppDps * 3.0 * 0.35, 150 + 320 * frac);
        if (ids.includes(6))  ehp += (ev.totalHp || 1000) * 0.055;
        if (ids.includes(12)) {
          // Teleporte: 0 dano no all-in, mas garante reset de HP/onda + pressão lateral em TOP/MID
          const tpFactor = roleEco[p.assignedRole || 'TOP']?.tpMacroValue ?? 0.85;
          laneTempoEhp += (ev.totalHp || 1000) * 0.17 * tpFactor;
        }
        return { dmg, ehp, laneTempoEhp };
      };

      const bSp3 = spellExtra(blueP, bEval, rEval, 3.0);
      const rSp3 = spellExtra(redP, rEval, bEval, 3.0);
      const bSp8 = spellExtra(blueP, bEval, rEval, 8.0);
      const rSp8 = spellExtra(redP, rEval, bEval, 8.0);

      const bKda = Math.max(0.84, Math.min(1.22, 1 + (((blueP.kills || 0) - (blueP.deaths || 0)) * 0.016)));
      const rKda = Math.max(0.84, Math.min(1.22, 1 + (((redP.kills || 0) - (redP.deaths || 0)) * 0.016)));

      // 3) Imposto de Poke / Espaçamento pré-luta (100% derivado do alcance/peel/gapClose da API)
      const rangeDiff = (bEval.range || 175) - (rEval.range || 175);
      const msDiff = (bEval.moveSpeed || 335) - (rEval.moveSpeed || 335);

      const calcPokeChip = (attEv, attPr, defEv, defPr, attShortDmg) => {
        const rAdv = (attEv.range || 175) - (defEv.range || 175);
        const eAdv = (attPr.effectiveCombatRange || attEv.range || 175) - (defPr.effectiveCombatRange || defEv.range || 175);
        if (rAdv < 175 && eAdv < 260) return 0;
        const kiteEdge = Math.max(0, (attPr.peelKite || 4.5) - (defPr.gapClose || 4.5));
        const chipFrac = Math.min(0.24, Math.max(0.03, (Math.max(rAdv, eAdv * 0.7) / 2200) + kiteEdge * 0.022));
        return attShortDmg * chipFrac;
      };

      const bPrePoke = calcPokeChip(bEval, bProf, rEval, rProf, bShortSim.totalDmg);
      const rPrePoke = calcPokeChip(rEval, rProf, bEval, bProf, rShortSim.totalDmg);

      // 4) Pools Efetivos (com tempo de rota) vs Pools de Combate (para TTK puro de abate)
      const bPool3 = Math.max(1, bEval.totalHp + bShortSim.ehpGained + bSp3.ehp * 0.55 + bSp3.laneTempoEhp * 0.55);
      const rPool3 = Math.max(1, rEval.totalHp + rShortSim.ehpGained + rSp3.ehp * 0.55 + rSp3.laneTempoEhp * 0.55);
      const bPool8 = Math.max(1, bEval.totalHp + bLongSim.ehpGained + bSp8.ehp + bSp8.laneTempoEhp * 0.75);
      const rPool8 = Math.max(1, rEval.totalHp + rLongSim.ehpGained + rSp8.ehp + rSp8.laneTempoEhp * 0.75);

      const bCombatPool8 = Math.max(1, bEval.totalHp + bLongSim.ehpGained + bSp8.ehp);
      const rCombatPool8 = Math.max(1, rEval.totalHp + rLongSim.ehpGained + rSp8.ehp);

      const bDmg3 = (bShortSim.totalDmg + bPrePoke * 0.65 + bSp3.dmg * 0.50) * bKda;
      const rDmg3 = (rShortSim.totalDmg + rPrePoke * 0.65 + rSp3.dmg * 0.50) * rKda;
      const bDmg8Raw = (bLongSim.totalDmg + bPrePoke * 0.85 + bSp8.dmg) * bKda;
      const rDmg8Raw = (rLongSim.totalDmg + rPrePoke * 0.85 + rSp8.dmg) * rKda;

      const calcPiecewiseTtk = (dmg3, dmg8, enemyPool) => {
        if (dmg3 >= enemyPool) return Math.max(0.55, 3.0 * (enemyPool / Math.max(1, dmg3)));
        if (dmg8 >= enemyPool) return 3.0 + 5.0 * ((enemyPool - dmg3) / Math.max(1, dmg8 - dmg3));
        return Infinity;
      };
      const calcDmgAtTime = (dmg3, dmg8, tCutoff) => {
        if (tCutoff >= 8.0) return dmg8;
        if (tCutoff <= 3.0) return dmg3 * (tCutoff / 3.0);
        return dmg3 + (dmg8 - dmg3) * ((tCutoff - 3.0) / 5.0);
      };

      const bTtk = calcPiecewiseTtk(bDmg3, bDmg8Raw, rCombatPool8);
      const rTtk = calcPiecewiseTtk(rDmg3, rDmg8Raw, bCombatPool8);

      let killSummaryNote = null;
      let ttkBonusLogit = 0;

      if (rTtk < 8.0 && rTtk < bTtk - 0.25) {
        const cutoff = Math.min(8.0, rTtk + 0.30);
        const bDmgAtDeath = calcDmgAtTime(bDmg3, bDmg8Raw, cutoff);
        const rHpLeftPct = Math.max(4, Math.round((1 - (bDmgAtDeath / rCombatPool8)) * 100));
        const rHpLeftFlat = Math.round(rEval.totalHp * (rHpLeftPct / 100));
        ttkBonusLogit = -Math.min(0.42, (rHpLeftPct / 100) * 0.55);
        killSummaryNote = `<span class="text-rose-400 font-mono font-bold">[TTK ${rTtk.toFixed(1)}s]</span> <strong>${rEval.champ.name}</strong> (Nv.${rEval.lvl}, ${Math.round(rEval.totalHp)} HP) elimina <strong>${bEval.champ.name}</strong> (Nv.${bEval.lvl}, ${Math.round(bEval.totalHp)} HP) e sobrevive com <strong>${rHpLeftPct}% HP (~${rHpLeftFlat})</strong>.`;
      } else if (bTtk < 8.0 && bTtk < rTtk - 0.25) {
        const cutoff = Math.min(8.0, bTtk + 0.30);
        const rDmgAtDeath = calcDmgAtTime(rDmg3, rDmg8Raw, cutoff);
        const bHpLeftPct = Math.max(4, Math.round((1 - (rDmgAtDeath / bCombatPool8)) * 100));
        const bHpLeftFlat = Math.round(bEval.totalHp * (bHpLeftPct / 100));
        ttkBonusLogit = Math.min(0.42, (bHpLeftPct / 100) * 0.55);
        killSummaryNote = `<span class="text-sky-400 font-mono font-bold">[TTK ${bTtk.toFixed(1)}s]</span> <strong>${bEval.champ.name}</strong> (Nv.${bEval.lvl}, ${Math.round(bEval.totalHp)} HP) elimina <strong>${rEval.champ.name}</strong> (Nv.${rEval.lvl}, ${Math.round(rEval.totalHp)} HP) e sobrevive com <strong>${bHpLeftPct}% HP (~${bHpLeftFlat})</strong>.`;
      }

      // 5) Curva Logística Calibrada para SoloQ
      const ratioToPct = (rA, rB, extraLogit = 0, k = 1.05) => {
        const logRatio = Math.log(Math.max(0.05, rA) / Math.max(0.05, rB));
        const z = logRatio * k + extraLogit;
        const p = 100 / (1 + Math.exp(-z));
        return Math.min(92, Math.max(8, Math.round(p)));
      };

      const bShortRatio = bDmg3 / rPool3;
      const rShortRatio = rDmg3 / bPool3;
      const bLongRatio = bDmg8Raw / rPool8;
      const rLongRatio = rDmg8Raw / bPool8;

      const shortBluePct = ratioToPct(bShortRatio, rShortRatio, 0, 1.02);
      const longBluePct = ratioToPct(bLongRatio, rLongRatio, ttkBonusLogit, 1.08);

      const rangedVsMelee = (bEval.isRanged !== rEval.isRanged);
      const bothRanged = (bEval.isRanged && rEval.isRanged);
      const waveEdgeLogit = ((bProf.waveclear || 5.5) - (rProf.waveclear || 5.5)) * 0.025;
      const shortWeight = rangedVsMelee ? 0.56 : (bothRanged ? 0.58 : 0.44);
      const longWeight = 1 - shortWeight;

      const rawCombined = shortBluePct * shortWeight + longBluePct * longWeight + waveEdgeLogit * 14;
      const blueLaneProb = Math.min(92, Math.max(8, Math.round(rawCombined)));
      const redLaneProb = 100 - blueLaneProb;
      const isDisputed = Math.abs(blueLaneProb - 50) <= 4 || ((shortBluePct >= 53 && longBluePct <= 47) || (shortBluePct <= 47 && longBluePct >= 53));

      const notes = [];
      if (killSummaryNote) notes.push(killSummaryNote);

      if ((shortBluePct >= 53 && longBluePct <= 47) || (shortBluePct <= 47 && longBluePct >= 53)) {
        const shortW = shortBluePct > 50 ? bEval : rEval;
        const longW = longBluePct > 50 ? bEval : rEval;
        notes.push(`<span class="text-amber-300 font-mono font-bold">[JANELA]</span> <strong>${shortW.champ.name}</strong> vence trocas de 3s (${shortBluePct}/${100 - shortBluePct}), mas <strong>${longW.champ.name}</strong> vira em 8s (${longBluePct}/${100 - longBluePct}).`);
      }

      const describeRuneImpact = (ev, sim3, sim8) => {
        const stackTxt = sim8.timeToMaxStacks !== null ? `ativa em <strong>${sim8.timeToMaxStacks.toFixed(1)}s</strong>` : (sim8.maxStacksReached > 0 ? `${sim8.maxStacksReached} stacks em 8s` : 'ativa na troca');
        return `<span class="text-zinc-400 font-mono font-bold">[RUNA]</span> <strong>${ev.champ.name} (${ev.keystone.name}):</strong> ${stackTxt} → <strong>+${Math.round(sim8.runeBonusDmg)}</strong> dmg${sim8.ehpGained >= 15 ? ` / <strong>+${Math.round(sim8.ehpGained)}</strong> EHP` : ''} (${sim3.aaCount} AAs 3s, ${sim8.aaCount} AAs 8s).`;
      };
      notes.push(describeRuneImpact(bEval, bShortSim, bLongSim));
      notes.push(describeRuneImpact(rEval, rShortSim, rLongSim));

      // Notas de kit 100% derivadas da API (.bin passiveMeta, dodgeSec, stacks infinitos e dano verdadeiro real)
      const describeKitMechanic = (ev, sim8) => {
        const pm = ev.passiveMeta;
        const parts = [];
        if (ev.kitHook?.type === 'infiniteStack') {
          parts.push(`<strong>${ev.stacksCount} ${ev.kitHook.unit}</strong>`);
        }
        if (ev.dodgeSec > 0) {
          parts.push(`esquiva de ataques por <strong>${ev.dodgeSec}s</strong>`);
        }
        if (pm?.extraHpFormula) {
          parts.push(`Vida extra de montaria/forma incluída`);
        }
        if (sim8.trueDmgDealt >= 25) {
          parts.push(`<strong>${Math.round(sim8.trueDmgDealt)} Dano Verdadeiro</strong>`);
        } else if (sim8.kitBonusDmg >= 25) {
          parts.push(`<strong>+${Math.round(sim8.kitBonusDmg)}</strong> dano de passiva/efeitos`);
        }
        if (sim8.executeTriggered) {
          parts.push(`<strong class="text-rose-400">[EXECUTA]</strong>`);
        }
        if (!parts.length) return null;
        const pName = ev.cdragonKit?.passiveName ? ` (${ev.cdragonKit.passiveName})` : '';
        return `<span class="text-emerald-400 font-mono font-bold">[KIT API]</span> <strong>${ev.champ.name}${pName}:</strong> ${parts.join(' · ')}.`;
      };
      const bKitNote = describeKitMechanic(bEval, bLongSim);
      const rKitNote = describeKitMechanic(rEval, rLongSim);
      if (bKitNote) notes.push(bKitNote);
      if (rKitNote) notes.push(rKitNote);

      if (Math.abs(rangeDiff) >= 175) {
        const ranged = rangeDiff > 0 ? bEval : rEval;
        const melee = rangeDiff > 0 ? rEval : bEval;
        const meleeUptime = Math.round(((rangeDiff > 0 ? rLongSim.kitingUptime : bLongSim.kitingUptime) || 1) * 100);
        notes.push(`<span class="text-sky-400 font-mono font-bold">[RANGE/KITE]</span> ${ranged.champ.name} tem <strong>+${Math.abs(rangeDiff)} Range</strong> (${ranged.range} vs ${melee.range}) → uptime de contato de ${melee.champ.name}: <strong>${meleeUptime}%</strong>.`);
      } else if (Math.abs(msDiff) >= 18) {
        const faster = msDiff > 0 ? bEval : rEval;
        const slower = msDiff > 0 ? rEval : bEval;
        notes.push(`<span class="text-sky-400 font-mono font-bold">[MS]</span> ${faster.champ.name} dita o espaçamento (<strong>${faster.moveSpeed} vs ${slower.moveSpeed} MS</strong>).`);
      }

      const bArmorCut = Math.round(rEval.totalArmor - bShortSim.effArmor);
      const rArmorCut = Math.round(bEval.totalArmor - rShortSim.effArmor);
      if (!bEval.isMagicUser && bArmorCut >= 15) {
        notes.push(`<span class="text-amber-300 font-mono font-bold">[PEN]</span> ${bEval.champ.name} reduz Armadura de ${rEval.champ.name}: <strong>${Math.round(rEval.totalArmor)} → ${Math.round(bShortSim.effArmor)}</strong>.`);
      } else if (!rEval.isMagicUser && rArmorCut >= 15) {
        notes.push(`<span class="text-amber-300 font-mono font-bold">[PEN]</span> ${rEval.champ.name} reduz Armadura de ${bEval.champ.name}: <strong>${Math.round(bEval.totalArmor)} → ${Math.round(rShortSim.effArmor)}</strong>.`);
      }

      {
        const _heals = P => [P.keystoneId === 8010 ? 'Conquistador' : null, P.keystoneId === 8437 ? 'Aperto' : null, P.keystoneId === 8021 ? 'Agilidade nos Pés' : null, [P.spell1Id, P.spell2Id].includes(7) ? 'Curar' : null].filter(Boolean);
        [[bEval, rEval, redP], [rEval, bEval, blueP]].forEach(([app, tgt, tgtP]) => {
          if (!app.hasGrievousWounds) return;
          const src = app.hasGrievousItem ? 'item' : app.hasIgnite ? 'Incendiar' : 'kit';
          const h = _heals(tgtP);
          notes.push(`<span class="text-rose-400 font-mono font-bold">[CURA -40%]</span> ${app.champ.name} aplica via ${src}. ${h.length ? `Corta cura de ${tgt.champ.name} (${h.join(', ')}).` : `${tgt.champ.name} sem cura relevante.`}`);
        });
      }
      if (bEval.hasBonePlating || rEval.hasBonePlating) {
        const bpNames = [bEval.hasBonePlating ? bEval.champ.name : null, rEval.hasBonePlating ? rEval.champ.name : null].filter(Boolean).join(' e ');
        notes.push(`<span class="text-emerald-400 font-mono font-bold">[BP]</span> Osso Revestido (${bpNames}): bloqueia 30–60 em 3 hits — tire com 1 poke antes do all-in.`);
      }
      if (bEval.asCapped || rEval.asCapped) {
        const capEv = bEval.asCapped ? bEval : rEval;
        notes.push(`<span class="text-amber-300 font-mono font-bold">[AS CAP]</span> ${capEv.champ.name} atingiu o teto 3.00 AS (${capEv.rawAs.toFixed(2)} bruto).`);
      }
      if (bEval.itemCrit >= 50 || rEval.itemCrit >= 50) {
        const cEv = bEval.itemCrit >= rEval.itemCrit ? bEval : rEval;
        notes.push(`<span class="text-amber-300 font-mono font-bold">[CRIT]</span> ${cEv.champ.name}: ${Math.round(cEv.itemCrit)}% Crit (${Math.round((1 + cEv.critBonusMult) * 100)}% mult).`);
      }
      if (bEval.lvl > 18 || rEval.lvl > 18) {
        notes.push(`<span class="text-sky-400 font-mono font-bold">[NV.20]</span> Quest Top Lane ativa (atributos escalados acima do Nv.18).`);
      }

      return {
        blueLaneProb,
        redLaneProb,
        shortBluePct,
        longBluePct,
        isDisputed,
        killSummaryNote,
        effArmorBlue: Math.round(rShortSim.effArmor),
        effArmorRed: Math.round(bShortSim.effArmor),
        effMrBlue: Math.round(rShortSim.effMr),
        effMrRed: Math.round(bShortSim.effMr),
        notes: notes.slice(0, 8)
      };
    }