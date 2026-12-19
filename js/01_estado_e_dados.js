/**
     * ============================================================================
     * LOL LIVE DRAFT ORACLE & MATCHUP HUD — MOTOR 100% BASEADO NA API (v4.0)
     * ZERO tabelas manuais de dano, passivas, itens ou overrides por campeão!
     * Fontes únicas da verdade: CommunityDragon 16.24 (.bin.json + champions/*.json)
     * e Data Dragon / CDragon (item.json, runesReforged.json, summoner.json).
     * ============================================================================
     */

    const ROLES = ['TOP', 'JNG', 'MID', 'ADC', 'SUP'];

    // Lista de elegibilidade de rota (a API estática da Riot não fornece pick-rate por rota)
    const ROLE_POOLS = {
      TOP: ['Aatrox', 'Ambessa', 'Aurora', 'Camille', 'Chogath', 'Darius', 'DrMundo', 'Fiora', 'Gangplank', 'Garen', 'Gnar', 'Gragas', 'Gwen', 'Illaoi', 'Jax', 'Jayce', 'Kayle', 'Kennen', 'Kled', 'KSante', 'Malphite', 'MonkeyKing', 'Mordekaiser', 'Nasus', 'Olaf', 'Ornn', 'Pantheon', 'Poppy', 'Quinn', 'Renekton', 'Riven', 'Rumble', 'Sett', 'Shen', 'Singed', 'Sion', 'Teemo', 'Trundle', 'Tryndamere', 'Urgot', 'Vayne', 'Vladimir', 'Volibear', 'Yone', 'Yorick', 'Zaahen'],
      JNG: ['Ambessa', 'Amumu', 'Belveth', 'Brand', 'Briar', 'Diana', 'Ekko', 'Elise', 'Evelynn', 'Fiddlesticks', 'Graves', 'Hecarim', 'Ivern', 'JarvanIV', 'Karthus', 'Kayn', 'Khazix', 'Kindred', 'LeeSin', 'Lillia', 'Maokai', 'MasterYi', 'MonkeyKing', 'Nidalee', 'Nocturne', 'Nunu', 'Rammus', 'RekSai', 'Sejuani', 'Shaco', 'Shyvana', 'Skarner', 'Taliyah', 'Udyr', 'Vi', 'Viego', 'Volibear', 'Warwick', 'XinZhao', 'Zaahen', 'Zac', 'Zyra'],
      MID: ['Ahri', 'Akali', 'Akshan', 'Anivia', 'Annie', 'AurelionSol', 'Aurora', 'Azir', 'Cassiopeia', 'Corki', 'Diana', 'Ekko', 'Fizz', 'Galio', 'Hwei', 'Irelia', 'Jayce', 'Kassadin', 'Katarina', 'Leblanc', 'Lissandra', 'Locke', 'Lux', 'Malzahar', 'Mel', 'Naafiri', 'Neeko', 'Orianna', 'Qiyana', 'Ryze', 'Smolder', 'Swain', 'Sylas', 'Syndra', 'Talon', 'Tristana', 'TwistedFate', 'Veigar', 'Vex', 'Viktor', 'Vladimir', 'Xerath', 'Yasuo', 'Yone', 'Zed', 'Zoe'],
      ADC: ['Aphelios', 'Ashe', 'Caitlyn', 'Corki', 'Draven', 'Ezreal', 'Jhin', 'Jinx', 'Kaisa', 'Kalista', 'KogMaw', 'Lucian', 'Mel', 'MissFortune', 'Nilah', 'Samira', 'Sivir', 'Smolder', 'Tristana', 'Twitch', 'Varus', 'Vayne', 'Xayah', 'Yunara', 'Zeri', 'Ziggs'],
      SUP: ['Alistar', 'Bard', 'Blitzcrank', 'Brand', 'Braum', 'Janna', 'Karma', 'Leona', 'Lulu', 'Lux', 'Maokai', 'Mel', 'Milio', 'Morgana', 'Nami', 'Nautilus', 'Neeko', 'Pantheon', 'Poppy', 'Pyke', 'Rakan', 'Rell', 'Renata', 'Senna', 'Seraphine', 'Sona', 'Soraka', 'Swain', 'TahmKench', 'Taric', 'Thresh', 'Velkoz', 'Xerath', 'Yuumi', 'Zilean', 'Zyra']
    };

    // Regras estruturais do mapa Summoner's Rift (XP compartilhada na bot lane, renda de suporte, cap de nível da Quest Top)
    const ROLE_ECONOMY_CURVES = {
      TOP: { lvlDelta: { early: 0, mid: 1, late: 1 }, goldMult: 1.02, itemCap: { early: 0, mid: 1, late: 3 }, maxLvl: 20, tpMacroValue: 1.00 },
      JNG: { lvlDelta: { early: 0, mid: 0, late: 0 }, goldMult: 0.96, itemCap: { early: 0, mid: 1, late: 3 }, maxLvl: 18, tpMacroValue: 0.00 },
      MID: { lvlDelta: { early: 0, mid: 1, late: 1 }, goldMult: 1.03, itemCap: { early: 0, mid: 1, late: 3 }, maxLvl: 18, tpMacroValue: 0.85 },
      ADC: { lvlDelta: { early: 0, mid: -1, late: 0 }, goldMult: 1.06, itemCap: { early: 0, mid: 1, late: 3 }, maxLvl: 18, tpMacroValue: 0.10 },
      SUP: { lvlDelta: { early: -1, mid: -2, late: -3 }, goldMult: 0.62, itemCap: { early: 0, mid: 1, late: 2 }, maxLvl: 18, tpMacroValue: 0.05 }
    };

    // Fallback de rótulos de classe (substituído por builds/runas 100% calculados)
    const ARCHETYPE_RECOMMENDATIONS = {
      Tank:     { keystoneId: 8437, spell1: 4, spell2: 12, coreItem: null, label: 'Tanque / Linha de Frente' },
      Fighter:  { keystoneId: 8010, spell1: 4, spell2: 12, coreItem: null, label: 'Lutador / Duelista' },
      Assassin: { keystoneId: 8112, spell1: 4, spell2: 14, coreItem: null, label: 'Assassino / Burst' },
      Mage:     { keystoneId: 8229, spell1: 4, spell2: 12, coreItem: null, label: 'Mago / AP' },
      Marksman: { keystoneId: 8008, spell1: 4, spell2: 21, coreItem: null, label: 'Atirador / DPS' },
      Support:  { keystoneId: 8439, spell1: 4, spell2: 14, coreItem: null, label: 'Suporte / Utilidade' }
    };

    // Metadados das 17 Keystones (nomes atualizados automaticamente por runesReforged.json da API)
    const KEYSTONE_DATA = {
      8010: { name: 'Conquistador', tradeStyle: 'extended', stackRule: '1.8–4.0 FA/stack até 12 (2/hit melee, 1/AA ranged); no 12 cura 8%/5% do dano pós-mitigação', tag: 'Trocas Longas / Sustento' },
      8008: { name: 'Ritmo Fatal', tradeStyle: 'extended', stackRule: '6%/4% AS por AA até 6 stacks; no 6 causa 9–30 (melee) / 6–24 (ranged) × (1+bAS%) on-hit', tag: 'DPS / Velocidade de Ataque' },
      8005: { name: 'Pressione o Ataque', tradeStyle: 'short', stackRule: 'No 3º AA consecutivo causa 40–160 adaptativo + amplifica todo dano em +8%', tag: 'Burst 3 Hits + Amp' },
      8021: { name: 'Agilidade nos Pés', tradeStyle: 'utility', stackRule: 'Energizado cura 15–160 (+0.10 bAD +0.05 AP) [60% ranged] + 20% MS por 1s', tag: 'Sustain / Kiting' },
      8112: { name: 'Eletrocutar', tradeStyle: 'short', stackRule: '3 acertos em 3s causam 70–240 (+0.10 bAD +0.05 AP) adaptativo (CD 20s)', tag: 'Burst Curto' },
      8128: { name: 'Colheita Sombria', tradeStyle: 'utility', stackRule: 'Só ativa quando alvo cai < 50% HP: 30 + 11/alma (+0.10 bAD +0.05 AP)', tag: 'Execução <50% HP' },
      9923: { name: 'Chuva de Lâminas', tradeStyle: 'short', stackRule: '+90% (melee) / +60% (ranged) AS nos 3 primeiros AAs (excede cap 3.0) + 2–20 (+0.12 bAD +0.10 AP) Dano Verdadeiro/hit', tag: 'Burst 3 AAs + True Dmg' },
      8214: { name: 'Invocar Aery', tradeStyle: 'short', stackRule: '10–50 (+0.10 bAD +0.05 AP) por proc cada ~3s (ou escudo 20–100 em aliados)', tag: 'Poke Recorrente / Escudo' },
      8229: { name: 'Cometa Arcano', tradeStyle: 'short', stackRule: '15–100 (+0.10 bAD +0.05 AP) amplificado até +100% conforme alcance (até 750 range)', tag: 'Poke Escalonado por Range' },
      8230: { name: 'Avanço da Tempestade', tradeStyle: 'utility', stackRule: 'Ao causar ≥ 25% do HP máx. em 3s: +48% MS (36% ranged) + 50% resist. slow por 4s', tag: 'Mobilidade / Kiting' },
      8992: { name: 'Toque Ígneo', tradeStyle: 'short', stackRule: 'Queimadura mágica 3–12 (+2.5% AP +7% bAD)/s; após 3s queimando +75% de dano', tag: 'DoT Contínuo' },
      8437: { name: 'Aperto dos Mortos-Vivos', tradeStyle: 'short', stackRule: 'A cada 4s em combate: 3.5% HP máx. dano mágico + 1.3% HP máx. cura [40% ranged]', tag: 'Troca Curta + HP Máx.' },
      8439: { name: 'Pós-choque', tradeStyle: 'engage', stackRule: 'Ao imobilizar: +45 +75% ARM/MR bônus (cap 80–150) por 2.5s + explosão 25–120 (+8% HP bônus)', tag: 'Engage + Resistências' },
      8465: { name: 'Guardião', tradeStyle: 'engage', stackRule: 'Escudo de 40–150 (+20% AP +6% HP bônus) por 1.5s em você e aliado próximo', tag: 'Peel / Escudo Duplo' },
      8351: { name: 'Aprimoramento Glacial', tradeStyle: 'engage', stackRule: 'Ao imobilizar: reduz dano inimigo em 15% contra aliados por 3s + CC (não reduz dano em você no 1v1)', tag: 'Anti-Burst p/ Aliados' },
      8360: { name: 'Livro de Feitiços Deslacrado', tradeStyle: 'utility', stackRule: 'Sem dano direto no 1v1; valor em troca de feitiços de macro a partir dos 6 min', tag: 'Versatilidade / Macro' },
      8369: { name: 'Primeiro Ataque', tradeStyle: 'short', stackRule: 'Se acertar primeiro: +7% de Dano Verdadeiro por 3s + 10g + 50%/35% do bônus em ouro', tag: 'Burst + Ouro (Iniciativa)' }
    };

    // Estruturas POPULADAS 100% DINAMICAMENTE pela API (zero nomes de campeões ou IDs de itens chumbados!)
    const AOE_CC_PROFILES = {};
    const AOE_ENGAGE_CHAMPS = new Set();
    const AOE_FOLLOWUP_CHAMPS = new Set();
    const DISENGAGE_PEEL_CHAMPS = new Set();
    const ENCHANTER_CHAMPS = new Set();
    const KIT_MECHANICS_HOOKS = {};
    const GRIEVOUS_WOUNDS_ITEMS = new Set();
    // Traços táticos derivados do kit (.bin reconciliado) — substituem listas de campeões por nome (v4.3)
    const INITIATOR_CHAMPS = new Set();   // algum slot com dash + CC duro >= 0.75s
    const ANTI_TANK_CHAMPS = new Set();   // >= 2 fontes de dano % vida máx. / dano verdadeiro no kit
    const ANTI_TANK_WHY = {};             // diagnóstico: por que cada campeão entrou (fixo / attr / pct / verd)
    const HEALER_CHAMPS = new Set();      // cura própria/aliada, roubo de vida de habilidade ou cura de passiva
    const POKE_CHAMPS = new Set();        // >= 2 habilidades de dano com alcance >= 800

    // Referência neutra por rota quando não há dado (cache offline ou draft incompleto): elemento central de ROLE_POOLS.
    // Posicional e sem nome de campeão; offset separa os dois times.
    function neutralReferenceChamp(role, offset = 0) {
      const pool = (ROLE_POOLS[role] || []).filter(k => HUD_STATE.championsByKey[k]);
      if (!pool.length) return Object.keys(HUD_STATE.championsByKey)[0];
      return pool[(Math.floor(pool.length / 2) + offset) % pool.length];
    }

    const SPELL_DATA = {
      1:  { key: 'SummonerBoost', name: 'Purificar' },
      4:  { key: 'SummonerFlash', name: 'Flash' },
      14: { key: 'SummonerDot', name: 'Incendiar' },
      3:  { key: 'SummonerExhaust', name: 'Exaustão' },
      21: { key: 'SummonerBarrier', name: 'Barreira' },
      7:  { key: 'SummonerHeal', name: 'Curar' },
      12: { key: 'SummonerTeleport', name: 'Teleporte' },
      11: { key: 'SummonerSmite', name: 'Golpear' },
      6:  { key: 'SummonerHaste', name: 'Fantasma' }
    };

    // v4.1.1: sem IDs fixos. Trinket/consumível = item de slot de visão (Trinket) ou gasto, derivado das tags/preço da API.
    const _TRINKET_CACHE = new Map();
    const TRINKET_IDS = {
      has(id) {
        const key = String(id);
        if (_TRINKET_CACHE.has(key)) return _TRINKET_CACHE.get(key);
        const it = (typeof HUD_STATE !== 'undefined' && HUD_STATE.itemsById) ? HUD_STATE.itemsById[key] : null;
        const tags = (it && it.tags) || [];
        const r = Boolean(it && (tags.includes('Trinket') || tags.includes('Vision') && (it.gold?.total || 0) <= 0 || (tags.includes('Consumable') && (it.gold?.total || 0) <= 100)));
        if (it) _TRINKET_CACHE.set(key, r);
        return r;
      }
    };

    const BRIDGE_PORT_PARAM = (() => {
      try {
        const raw = new URLSearchParams((typeof window !== 'undefined' && window.location && window.location.search) || '').get('port');
        if (raw === null) return null;
        const p = Number(raw);
        return Number.isInteger(p) && p > 0 && p < 65536 ? p : null;
      } catch (_) {
        return null;
      }
    })();
    const BRIDGE_BASE_URL = BRIDGE_PORT_PARAM
      ? `http://127.0.0.1:${BRIDGE_PORT_PARAM}`
      : ((typeof window !== 'undefined' && window.location && String(window.location.protocol || '').startsWith('http') && (window.location.hostname === '127.0.0.1' || window.location.hostname === 'localhost'))
        ? window.location.origin
        : 'http://127.0.0.1:3007');

    const CDRAGON_PATCH = '16.24';
    const CDRAGON_RAW_BASE = `https://raw.communitydragon.org/${CDRAGON_PATCH}`;

    function getOracleRuneIconUrl(iconPath) {
      if (!iconPath) return '';
      return `${HUD_STATE.cdnImgBase}/${String(iconPath).replace(/^\/+/, '')}`;
    }

    function getOracleSplashUrl(champId) {
      if (!champId) return '';
      return `${HUD_STATE.cdnImgBase}/champion/splash/${champId}_0.jpg`;
    }

    const ORACLE_HOOKS = { recalculateDraftOracle: { before: [], after: [] }, recalculateLiveMatch: { before: [], after: [] }, resetDraftBoard: { before: [], after: [] } };
    function registerOracleHook(name, phase, fn) { ORACLE_HOOKS[name][phase].push(fn); }
    function runOracleHooks(name, phase) {
      ORACLE_HOOKS[name][phase].forEach(fn => { try { fn(); } catch (e) { console.warn(`Hook ${name}/${phase}:`, e); } });
    }

    const HUD_STATE = {
      activePhase: 'draft',
      bridgeOnline: false,
      lcuConnected: false,
      lcuAutoSync: true,
      lcuAutoTimer: null,
      ddVersion: '16.24.1',
      cdragonPatch: CDRAGON_PATCH,
      displayPatch: 'Patch 26.24',
      offlineMode: false,
      baseUrl: 'https://ddragon.leagueoflegends.com/cdn/16.24.1',
      cdnImgBase: 'https://ddragon.leagueoflegends.com/cdn/img',
      championsById: {},
      championsByKey: {},
      champBinsByKey: {},
      champBinsPending: new Set(),
      champBinsFailed: new Set(),
      cdragonChampsByKey: {},
      cdragonPending: new Set(),
      cdragonFailed: new Set(),
      lastLcuSnapshot: '',
      lastLive2999Snapshot: '',
      lastLive2999PollMs: 0,
      runesById: {},
      summonersById: {},
      itemsById: {},
      editingItemTarget: null,
      editingDraftTarget: null,
      previewGamePlanChampKey: null,

      draft: {
        userRole: 'TOP',
        userSide: 'blue',
        roleManualOverride: false,
        sideManualOverride: false,
        pickOrderManual: 0,
        lcuDetectedRole: null,
        lcuDetectedSide: null,
        lcuHasDraftOrder: false,
        lcuSlotCode: null,
        lcuTeamPickOrder: null,
        lcuGlobalPickOrder: null,
        lcuTurnInProgress: false,
        lcuEnemiesAfterMe: null,
        blueSlotMeta: [null, null, null, null, null],
        redSlotMeta:  [null, null, null, null, null],
        blueBans: [null, null, null, null, null],
        redBans:  [null, null, null, null, null],
        bluePicks: [null, null, null, null, null],
        redPicks:  [null, null, null, null, null],
        blueHover: [false, false, false, false, false],
        redHover:  [false, false, false, false, false]
      },

      currentMatch: {
        source: 'SANDBOX',
        gameMode: 'Simulação Tática 5v5',
        gameLengthSec: 0,
        blueTeam: [],
        redTeam: []
      },

      tfScenario: {
        initiator: 'blue',
        targetsHit: 3,
        targetFocus: 'carries',
        manualTargets: [],
        ccDurationSec: null,
        followUp: 'full'
      },

      runeOptimizer: {
        selectedKey: 'blue:0',
        windowMode: 'mixed'
      }
    };

    /**
     * ============================================================================
     * AVALIADOR UNIVERSAL DE FÓRMULAS DO .BIN.JSON (AST COMPLETA DA RIOT)
     * Sem constantes chutadas: preserva todas as escalas reais (flat, byLevel,
     * tAD, bAD, AP, Armor, MR, HP, bHP, Mana, targetMaxHP, buffStacks) para
     * avaliação exata em qualquer nível e build!
     * ============================================================================
     */
    function _statGrowthFrac(lvl) {
      const l = Math.max(1, Math.min(20, lvl));
      if (l <= 1) return 0;
      return ((l - 1) * (0.7025 + 0.0175 * (l - 1))) / 17;
    }

    function _evalBreakpointsAtLevel(part, champLvl) {
      const lvl = Math.max(1, Math.min(20, champLvl));
      let val = Number(part.mLevel1Value || 0);
      let curPer = Number(part.mInitialBonusPerLevel || 0);
      const bps = Array.isArray(part.mBreakpoints)
        ? [...part.mBreakpoints].sort((a, b) => (a.mLevel || 0) - (b.mLevel || 0))
        : [];
      for (let l = 2; l <= lvl; l++) {
        for (const bp of bps) {
          if (Number(bp.mLevel) === l) {
            if (typeof bp.mAdditionalBonusAtThisLevel === 'number') val += bp.mAdditionalBonusAtThisLevel;
            if (typeof bp.mBonusPerLevelAtAndAfter === 'number') curPer = bp.mBonusPerLevelAtAndAfter;
          }
        }
        val += curPer;
      }
      return val;
    }

    function _emptyFormula(maxRank) {
      const z = () => new Array(maxRank).fill(0);
      return {
        flat: z(),
        byLevel: null, // array[0..20] quando depende do nível do campeão (ByCharLevel*)
        tAd: z(), bAd: z(), ap: z(),
        hp: z(), bHp: z(),
        armor: z(), bArmor: z(),
        mr: z(), bMr: z(),
        mana: z(),
        targetHpPct: z(),
        // v4.1.5: atributos do atacante que escalam um % da vida MÁXIMA do alvo (fração por ponto de atributo)
        tgtTAd: z(), tgtBAd: z(), tgtAp: z(), tgtHp: z(), tgtBHp: z(),
        tgtArmor: z(), tgtBArmor: z(), tgtMr: z(), tgtBMr: z(),
        buffStackPer: z(), // coeficiente por stack de buff (ex: Feast stacks)
        isPercent: false
      };
    }
    // v4.1.5 (P4): fator estrutural "1 + (N - 1) x penalidade" (ricochetes / multialvo, ex.: Udyr EmpoweredLightningBonusMax).
    // Em 1v1 só UM alvo é atingido: o fator vale 1. (Para multialvo no team fight, multiplicar fora do kit.)
    const ONE_V_ONE_BOUNCE_FACTOR = 1;
    function _isBounceFactor(n) {
      if (!n || n.__type !== 'SumOfSubPartsCalculationPart' || !Array.isArray(n.mSubparts) || n.mSubparts.length !== 2) return false;
      const isOne = (x) => x && x.__type === 'NumberCalculationPart' && Number(x.mNumber) === 1;
      const isNm1Times = (x) => {
        if (!x || x.__type !== 'ProductOfSubPartsCalculationPart') return false;
        const a = x.mPart1;
        if (!a || a.__type !== 'SumOfSubPartsCalculationPart' || !Array.isArray(a.mSubparts) || a.mSubparts.length !== 2) return false;
        return a.mSubparts.some(y => y && y.__type === 'NamedDataValueCalculationPart')
          && a.mSubparts.some(y => y && y.__type === 'NumberCalculationPart' && Number(y.mNumber) === -1)
          && !!x.mPart2 && x.mPart2.__type === 'NamedDataValueCalculationPart';
      };
      const [a, b] = n.mSubparts;
      return (isOne(a) && isNm1Times(b)) || (isOne(b) && isNm1Times(a));
    }
    // atributo do atacante -> campo "% da vida do alvo por ponto de atributo"
    const _TGT_KEY = { tAd: 'tgtTAd', bAd: 'tgtBAd', ap: 'tgtAp', hp: 'tgtHp', bHp: 'tgtBHp', armor: 'tgtArmor', bArmor: 'tgtBArmor', mr: 'tgtMr', bMr: 'tgtBMr' };
    const _FORMULA_KEYS = ['flat', 'tAd', 'bAd', 'ap', 'hp', 'bHp', 'armor', 'bArmor', 'mr', 'bMr', 'mana', 'targetHpPct', 'tgtTAd', 'tgtBAd', 'tgtAp', 'tgtHp', 'tgtBHp', 'tgtArmor', 'tgtBArmor', 'tgtMr', 'tgtBMr', 'buffStackPer'];

    function _addFormula(a, b, multArr = null) {
      const n = a.flat.length;
      const out = _emptyFormula(n);
      const m = (i) => (multArr ? (multArr[i] ?? 1) : 1);
      const keys = _FORMULA_KEYS;
      for (const k of keys) {
        for (let i = 0; i < n; i++) out[k][i] = ((a[k] && a[k][i]) || 0) + ((b[k] && b[k][i]) || 0) * m(i);
      }
      if (a.byLevel || b.byLevel) {
        const m0 = multArr ? (multArr[Math.min(multArr.length - 1, 0)] ?? 1) : 1;
        out.byLevel = new Array(21).fill(0);
        for (let l = 0; l <= 20; l++) {
          out.byLevel[l] = (a.byLevel ? a.byLevel[l] : 0) + (b.byLevel ? b.byLevel[l] : 0) * m0;
        }
      }
      out.isPercent = Boolean(a.isPercent || b.isPercent);
      return out;
    }

    function _scaleFormula(f, multArr) {
      const n = f.flat.length;
      const out = _emptyFormula(n);
      const keys = _FORMULA_KEYS;
      for (const k of keys) {
        for (let i = 0; i < n; i++) out[k][i] = ((f[k] && f[k][i]) || 0) * (multArr[i] ?? 1);
      }
      if (f.byLevel) {
        const mAvg = multArr[0] ?? 1;
        out.byLevel = f.byLevel.map(v => v * mAvg);
      }
      out.isPercent = f.isPercent;
      return out;
    }

    // Avalia uma fórmula AST exata para um estado concreto de atacante/defensor/rank/nível
    function evalApiFormula(formula, rankIdx, att, def = null, stacks = 0) {
      if (!formula) return 0;
      const r = Math.max(0, Math.min(formula.flat.length - 1, rankIdx || 0));
      const lvl = Math.max(1, Math.min(20, att?.lvl || 1));
      const lvlVal = formula.byLevel ? (formula.byLevel[lvl] || 0) : 0;
      const flat = (formula.flat[r] || 0) + lvlVal;
      const tAd = (formula.tAd[r] || 0) * (att?.totalAd || 0);
      const bAd = (formula.bAd[r] || 0) * (att?.bonusAd || 0);
      const ap = (formula.ap[r] || 0) * (att?.totalAp || 0);
      const hp = (formula.hp[r] || 0) * (att?.totalHp || 0);
      const bHp = (formula.bHp[r] || 0) * (att?.bonusHp || 0);
      const arm = (formula.armor[r] || 0) * (att?.totalArmor || 0);
      const bArm = (formula.bArmor[r] || 0) * (att?.bonusArmor || 0);
      const mr = (formula.mr[r] || 0) * (att?.totalMr || 0);
      const bMr = (formula.bMr[r] || 0) * (att?.bonusMr || 0);
      const mana = (formula.mana[r] || 0) * (att?.totalMana || (400 + lvl * 50));
      const stBonus = (formula.buffStackPer[r] || 0) * (stacks || 0);
      // v4.1.5: % da vida máxima do alvo = fixo + soma(atributo do atacante x fração por ponto)
      const _g = (k) => (formula[k] && formula[k][r]) || 0;
      const tgtPctAttr = _g('tgtTAd') * (att?.totalAd || 0) + _g('tgtBAd') * (att?.bonusAd || 0) + _g('tgtAp') * (att?.totalAp || 0)
        + _g('tgtHp') * (att?.totalHp || 0) + _g('tgtBHp') * (att?.bonusHp || 0)
        + _g('tgtArmor') * (att?.totalArmor || 0) + _g('tgtBArmor') * (att?.bonusArmor || 0)
        + _g('tgtMr') * (att?.totalMr || 0) + _g('tgtBMr') * (att?.bonusMr || 0);
      // trava de sanidade: a escala por atributo soma no máximo 25% da vida do alvo (protege contra erro de unidade do .bin)
      const tgtHp = def ? ((formula.targetHpPct[r] || 0) + Math.min(0.25, tgtPctAttr)) * (def.totalHp || 0) : 0;
      const raw = flat + tAd + bAd + ap + hp + bHp + arm + bArm + mr + bMr + mana + stBonus;
      if (formula.isPercent && def && tgtHp === 0) {
        const pct = Math.max(0, Math.min(0.28, raw > 0.5 ? raw / 100 : raw));
        return pct * (def.totalHp || 0);
      }
      return Math.max(0, raw + tgtHp);
    }

    function _parseSpellAllCalculations(ms, maxRank, dvMap, effectArr) {
      const zero = () => new Array(maxRank).fill(0);
      const calcs = ms?.mSpellCalculations || {};

      const evalScalarArr = (part, depth = 0) => {
        if (!part || typeof part !== 'object' || depth > 5) return { arr: zero(), byLevel: null };
        // v4.1.5 (P4): fator de ricochetes/multialvo "1 + (N-1) x penalidade" vale 1 em 1v1 (um único alvo é atingido)
        if (_isBounceFactor(part)) return { arr: new Array(maxRank).fill(ONE_V_ONE_BOUNCE_FACTOR), byLevel: null };
        const tp = part.__type || '';
        // v4.1.6 (P2): nó que referencia OUTRO cálculo da mesma habilidade (mSpellCalculationKey; tipo hasheado, ex. {f3cbe7b2}). Lê a ESTRUTURA, nunca o hash.
        if (typeof part.mSpellCalculationKey === 'string') {
          const rf = _evalCalcRef(part.mSpellCalculationKey);
          return { arr: rf.flat.slice(), byLevel: rf.byLevel ? rf.byLevel.slice() : null };
        }
        if (tp === 'NumberCalculationPart') {
          return { arr: new Array(maxRank).fill(Number(part.mNumber ?? 0)), byLevel: null };
        }
        if (tp === 'NamedDataValueCalculationPart') {
          const key = String(part.mDataValue || '').toLowerCase();
          return { arr: (dvMap.get(key) || zero()).slice(), byLevel: null };
        }
        if (tp === 'EffectValueCalculationPart') {
          const idx = Math.max(0, Number(part.mEffectIndex || 1) - 1);
          return { arr: (effectArr[idx] || zero()).slice(), byLevel: null };
        }
        if (tp === 'ByCharLevelInterpolationCalculationPart' || (part.mStartValue !== undefined && part.mEndValue !== undefined)) {
          const sV = Number(part.mStartValue || 0);
          const eV = Number(part.mEndValue || 0);
          const useGrowth = Boolean(part.mScaleByStatProgressionMultiplier);
          const byLevel = new Array(21).fill(0);
          for (let l = 1; l <= 20; l++) {
            const frac = useGrowth ? _statGrowthFrac(l) : Math.min(1, (l - 1) / 17);
            byLevel[l] = sV + (eV - sV) * frac;
          }
          return { arr: zero(), byLevel };
        }
        // v4.1.3: interpolação por nível entre dois DataValues (tipo hasheado, ex. {ee18a47b}). Lê a ESTRUTURA, nunca o hash.
        if (typeof part.StartDataValue === 'string' && typeof part.EndDataValue === 'string') {
          const pick = (n) => { const a = dvMap.get(String(n).toLowerCase()) || []; return Number(a.find(v => v) ?? 0); };
          const sV = pick(part.StartDataValue), eV = pick(part.EndDataValue);
          const byLevel = new Array(21).fill(0);
          for (let l = 1; l <= 20; l++) byLevel[l] = sV + (eV - sV) * Math.min(1, (l - 1) / 17);
          return { arr: zero(), byLevel };
        }
        if (tp === 'ByCharLevelBreakpointsCalculationPart') {
          const byLevel = new Array(21).fill(0);
          for (let l = 1; l <= 20; l++) byLevel[l] = _evalBreakpointsAtLevel(part, l);
          return { arr: zero(), byLevel };
        }
        if (tp === 'ByCharLevelFormulaCalculationPart' && Array.isArray(part.values)) {
          const byLevel = new Array(21).fill(0);
          for (let l = 1; l <= 20; l++) {
            byLevel[l] = Number(part.values[l] ?? part.values[part.values.length - 1] ?? 0);
          }
          return { arr: zero(), byLevel };
        }
        if (tp === 'SumOfSubPartsCalculationPart' && Array.isArray(part.mSubparts)) {
          let accArr = zero();
          let accLv = null;
          for (const sp of part.mSubparts) {
            const r = evalScalarArr(sp, depth + 1);
            accArr = accArr.map((v, i) => v + (r.arr[i] || 0));
            if (r.byLevel) {
              if (!accLv) accLv = new Array(21).fill(0);
              for (let l = 0; l <= 20; l++) accLv[l] += r.byLevel[l] || 0;
            }
          }
          return { arr: accArr, byLevel: accLv };
        }
        if (tp === 'ProductOfSubPartsCalculationPart') {
          const p1 = evalScalarArr(part.mPart1, depth + 1);
          const p2 = evalScalarArr(part.mPart2, depth + 1);
          const arr = p1.arr.map((v, i) => v * (p2.arr[i] ?? 1));
          let byLevel = null;
          if (p1.byLevel || p2.byLevel) {
            byLevel = new Array(21).fill(0);
            for (let l = 0; l <= 20; l++) {
              const v1 = (p1.byLevel ? p1.byLevel[l] : 0) + (p1.arr[0] || 0);
              const v2 = (p2.byLevel ? p2.byLevel[l] : 0) + (p2.arr[0] || 0);
              byLevel[l] = v1 * v2;
            }
            return { arr: zero(), byLevel };
          }
          return { arr, byLevel: null };
        }
        if (tp === 'ClampSubPartsCalculationPart' && Array.isArray(part.mSubparts)) {
          const inner = evalScalarArr({ __type: 'SumOfSubPartsCalculationPart', mSubparts: part.mSubparts }, depth + 1);
          const lo = typeof part.mFloor === 'number' ? part.mFloor : -Infinity;
          const hi = typeof part.mCeiling === 'number' ? part.mCeiling : Infinity;
          return {
            arr: inner.arr.map(v => Math.max(lo, Math.min(hi, v))),
            byLevel: inner.byLevel ? inner.byLevel.map(v => Math.max(lo, Math.min(hi, v))) : null
          };
        }
        if (typeof part.mCoefficient === 'number') {
          return { arr: new Array(maxRank).fill(part.mCoefficient), byLevel: null };
        }
        // v4.1.6 (P2c): nó hasheado com 2 nomes de DataValue + 1 lista de degraus {level, 2 nomes de DataValue} = o mesmo modelo de
        // ByCharLevelBreakpoints, mas com DataValues no lugar de números (ex.: Akali/Belveth/Gragas/Zaahen). Mapeia pela estrutura/ordem, nunca pelo hash.
        if (/^\{[0-9a-f]+\}$/i.test(tp)) {
          const ents = Object.entries(part).filter(([k]) => k !== '__type');
          const strs = ents.filter(([, v]) => typeof v === 'string');
          const arrs = ents.filter(([, v]) => Array.isArray(v));
          const dvOf = (n) => (typeof n === 'string' && dvMap.has(n.toLowerCase())) ? Number((dvMap.get(n.toLowerCase()) || []).find(v => v) ?? 0) : null;
          if (ents.length === 3 && strs.length === 2 && arrs.length === 1 && strs.every(([, v]) => dvOf(v) !== null)
              && arrs[0][1].length > 0 && arrs[0][1].every(b => b && typeof b.level === 'number'
                && Object.entries(b).filter(([k, v]) => k !== '__type' && k !== 'level' && typeof v === 'string').length === 2)) {
            const lit = { mLevel1Value: dvOf(strs[0][1]), mInitialBonusPerLevel: dvOf(strs[1][1]), mBreakpoints: arrs[0][1].map(b => {
              const bs = Object.entries(b).filter(([k, v]) => k !== '__type' && k !== 'level' && typeof v === 'string');
              return { mLevel: b.level, mAdditionalBonusAtThisLevel: dvOf(bs[0][1]) ?? 0, mBonusPerLevelAtAndAfter: dvOf(bs[1][1]) ?? 0 };
            }) };
            const byLevel = new Array(21).fill(0);
            for (let l = 1; l <= 20; l++) byLevel[l] = _evalBreakpointsAtLevel(lit, l);
            return { arr: zero(), byLevel };
          }
        }
        // v4.1.6 (P2b): nó hasheado cujos ÚNICOS campos são dois nomes de DataValue (1º = valor base, 2º = ganho por nível; ex.: Irelia passiva
        // OnHitBaseDamage + OnHitPerLevel). Lê a estrutura (tipo hasheado + 2 strings que existem em dvMap), nunca o hash. Valor = base + ganho x (nível - 1).
        if (/^\{[0-9a-f]+\}$/i.test(tp)) {
          const ent = Object.entries(part).filter(([k]) => k !== '__type');
          if (ent.length === 2 && ent.every(([, v]) => typeof v === 'string' && dvMap.has(v.toLowerCase()))) {
            const pickDv = (n) => Number((dvMap.get(String(n).toLowerCase()) || []).find(v => v) ?? 0);
            const base = pickDv(ent[0][1]), per = pickDv(ent[1][1]);
            const byLevel = new Array(21).fill(0);
            for (let l = 1; l <= 20; l++) byLevel[l] = base + per * (l - 1);
            return { arr: zero(), byLevel };
          }
        }
        return { arr: zero(), byLevel: null };
      };

      // v4.1.3: Soma/Produto com StatBy* dentro (o avaliador escalar devolvia 0 para eles)
      const _hasStat = (n, d = 0) => {
        if (!n || typeof n !== 'object' || d > 8) return false;
        if (/^StatBy/.test(n.__type || '')) return true;
        if (typeof n.mSpellCalculationKey === 'string' && _refHasStat(n.mSpellCalculationKey)) return true; // v4.1.6 (P2)
        return Object.keys(n).some(k => typeof n[k] === 'object' && _hasStat(n[k], d + 1));
      };
      const _applyStat = (res, part) => {
        const dvName = String(part.mDataValue || '').toLowerCase();
        const tp = part.__type;
        let coeff = zero();
        if (tp === 'StatByCoefficientCalculationPart') coeff = new Array(maxRank).fill(Number(part.mCoefficient ?? 0));
        else if (tp === 'StatByNamedDataValueCalculationPart') coeff = (dvMap.get(dvName) || zero()).slice();
        else coeff = evalScalarArr(part.mSubpart).arr;
        const stat = part.mStat, isBonus = part.mStatFormula === 2;
        const declared = (stat === 2 || stat === 1 || stat === 5 || stat === 6);
        // v4.1.5: atributo declarado em campo de "% da vida" de uma fórmula NÃO percentual escala a vida do alvo, não o dano fixo
        const _pctByName = declared && !res.isPercent && /target|maxhp|maxhealth|currenthp|missinghp/i.test(dvName);
        const addTo = (f) => { const d = _pctByName ? _TGT_KEY[f] : f; for (let i = 0; i < maxRank; i++) res[d][i] += (coeff[i] || 0); };
        if (part.mDataDriver === 1 || (!declared && /target|maxhp|maxhealth|currenthp|missinghp/i.test(dvName))) {
          for (let i = 0; i < maxRank; i++) { const v = coeff[i] || 0; res.targetHpPct[i] += Math.max(0, Math.min(0.25, v > 0.5 ? v / 100 : v)); }
        } else if (stat === 2) addTo(isBonus ? 'bAd' : 'tAd');
        else if (stat === undefined || stat === 0) addTo('ap');
        else if (stat === 12) addTo(isBonus ? 'bHp' : 'hp');
        else if (stat === 1) addTo(isBonus ? 'bArmor' : 'armor');
        else if (stat === 6 || stat === 5) addTo(isBonus ? 'bMr' : 'mr');
      };
      const evalPartFormula = (part, depth = 0) => {
        const res = _emptyFormula(maxRank);
        if (!part || typeof part !== 'object' || depth > 8) return res;
        const tp = part.__type || '';
        if (typeof part.mSpellCalculationKey === 'string') return _evalCalcRef(part.mSpellCalculationKey); // v4.1.6 (P2)
        if (/^StatBy/.test(tp)) { _applyStat(res, part); return res; }
        if (tp === 'SumOfSubPartsCalculationPart' && Array.isArray(part.mSubparts)) {
          let acc = res;
          for (const sp of part.mSubparts) acc = _addFormula(acc, evalPartFormula(sp, depth + 1));
          return acc;
        }
        if (tp === 'ProductOfSubPartsCalculationPart') {
          // um lado é escalar (sem atributo); ele multiplica a fórmula do outro lado
          const left = _hasStat(part.mPart1), right = _hasStat(part.mPart2);
          if (left && !right) { const m = evalScalarArr(part.mPart2, 0); return _scaleFormula(evalPartFormula(part.mPart1, depth + 1), m.arr.map(v => v || 0)); }
          if (right && !left) { const m = evalScalarArr(part.mPart1, 0); return _scaleFormula(evalPartFormula(part.mPart2, depth + 1), m.arr.map(v => v || 0)); }
          if (!left && !right) {
            const sc = evalScalarArr(part, 0);
            res.flat = sc.arr.slice(); if (sc.byLevel) res.byLevel = sc.byLevel.slice();
            return res;
          }
          return res; // atributo x atributo: não modelado
        }
        const sc = evalScalarArr(part, 0);
        res.flat = sc.arr.slice(); if (sc.byLevel) res.byLevel = sc.byLevel.slice();
        return res;
      };

      const parsedMap = {};
      // v4.1.6 (P2): resolução de referências entre cálculos (mSpellCalculationKey) com guarda contra ciclos
      let _refDepth = 0;
      const _evalCalcRef = (key) => {
        if (_refDepth >= 4) return _emptyFormula(maxRank);
        _refDepth++;
        try { return evalCalc(key, 0); } finally { _refDepth--; }
      };
      const _refHasStat = (key) => {
        const k = Object.keys(calcs).find(x => x.toLowerCase() === String(key).toLowerCase());
        return !!k && _refDepth < 4 && (() => { _refDepth++; try { return _hasStat(calcs[k]); } finally { _refDepth--; } })();
      };
      const evalCalc = (name, depth = 0) => {
        if (depth > 4) return _emptyFormula(maxRank);
        const exactKey = calcs[name] ? name : Object.keys(calcs).find(k => k.toLowerCase() === String(name).toLowerCase());
        if (!exactKey) return _emptyFormula(maxRank);
        if (parsedMap[exactKey]) return parsedMap[exactKey];

        const node = calcs[exactKey];
        if (!node || typeof node !== 'object') return _emptyFormula(maxRank);

        let res = _emptyFormula(maxRank);
        if (node.__type === 'GameCalculationModified') {
          const baseF = evalCalc(node.mModifiedGameCalculation, depth + 1);
          const mult = node.mMultiplier ? evalScalarArr(node.mMultiplier).arr : new Array(maxRank).fill(1);
          res = _scaleFormula(baseF, mult);
          if (node.mDisplayAsPercent) res.isPercent = true;
          parsedMap[exactKey] = res;
          return res;
        }
        if (node.__type === 'GameCalculationConditional') {
          res = evalCalc(node.mConditionalGameCalculation || node.mDefaultGameCalculation, depth + 1);
          parsedMap[exactKey] = res;
          return res;
        }

        const outerMult = node.mMultiplier ? evalScalarArr(node.mMultiplier).arr : null;
        if (node.mDisplayAsPercent) res.isPercent = true;

        for (const part of (node.mFormulaParts || [])) {
          if (!part || typeof part !== 'object') continue;
          const tp = part.__type || '';
          const dvName = String(part.mDataValue || '').toLowerCase();

          if (typeof part.mSpellCalculationKey === 'string') {
            // v4.1.6 (P2): referência a outro cálculo = soma da fórmula inteira dele (flat + atributos + % da vida)
            const rf = _evalCalcRef(part.mSpellCalculationKey);
            const wasPct = res.isPercent;
            res = _addFormula(res, rf);
            res.isPercent = wasPct || rf.isPercent;
          } else if (tp === 'StatByCoefficientCalculationPart' || tp === 'StatByNamedDataValueCalculationPart' || tp === 'StatBySubPartCalculationPart') {
            let coeff = zero();
            if (tp === 'StatByCoefficientCalculationPart') coeff = new Array(maxRank).fill(Number(part.mCoefficient ?? 0));
            else if (tp === 'StatByNamedDataValueCalculationPart') coeff = (dvMap.get(dvName) || zero()).slice();
            else if (tp === 'StatBySubPartCalculationPart') coeff = evalScalarArr(part.mSubpart).arr;

            // Riot mStat enum confirmado no .bin 16.24: undefined/0=AP, 1=Armor, 2=AD, 6=MR (ou 5), 12=HP; mStatFormula 2=Bonus
            const stat = part.mStat;
            const isBonus = part.mStatFormula === 2;
            // v4.1.5: atributo declarado em campo de "% da vida" de uma fórmula NÃO percentual escala a vida do alvo (tgt*)
            const _pctByName = (stat === 2 || stat === 1 || stat === 5 || stat === 6) && !res.isPercent && /target|maxhp|maxhealth|currenthp|missinghp/i.test(dvName);
            const addTo = (field) => {
              const dest = _pctByName ? _TGT_KEY[field] : field;
              for (let i = 0; i < maxRank; i++) res[dest][i] += (coeff[i] || 0);
            };
            // v4.1.3: "% da vida do alvo" por nome só vale sem mStat explícito de AD/Armadura/RM (0/12/ausente). Se o .bin declara o atributo, escala ele.
            const _statDeclared = (stat === 2 || stat === 1 || stat === 5 || stat === 6);
            if (part.mDataDriver === 1 || (!_statDeclared && /target|maxhp|maxhealth|currenthp|missinghp/i.test(dvName))) {
              for (let i = 0; i < maxRank; i++) {
                const v = coeff[i] || 0;
                res.targetHpPct[i] += Math.max(0, Math.min(0.25, v > 0.5 ? v / 100 : v));
              }
            } else if (stat === 2) addTo(isBonus ? 'bAd' : 'tAd');
            else if (stat === undefined || stat === 0) addTo('ap');
            else if (stat === 12) addTo(isBonus ? 'bHp' : 'hp');
            else if (stat === 1) addTo(isBonus ? 'bArmor' : 'armor');
            else if (stat === 6 || stat === 5) addTo(isBonus ? 'bMr' : 'mr');
          } else if (tp === 'AbilityResourceByCoefficientCalculationPart') {
            const c = Number(part.mCoefficient || 0);
            for (let i = 0; i < maxRank; i++) res.mana[i] += c;
          } else if (tp === 'BuffCounterByNamedDataValueCalculationPart' || tp === 'BuffCounterByCoefficientCalculationPart') {
            const per = tp === 'BuffCounterByCoefficientCalculationPart'
              ? new Array(maxRank).fill(Number(part.mCoefficient ?? 0))
              : (dvMap.get(dvName) || zero());
            for (let i = 0; i < maxRank; i++) res.buffStackPer[i] += (per[i] || 0);
          } else if ((tp === 'SumOfSubPartsCalculationPart' || tp === 'ProductOfSubPartsCalculationPart') && _hasStat(part)) {
            const pf = evalPartFormula(part, 0);
            const wasPct = res.isPercent;
            res = _addFormula(res, pf);
            res.isPercent = wasPct || pf.isPercent;
          } else {
            const sc = evalScalarArr(part, 0);
            for (let i = 0; i < maxRank; i++) res.flat[i] += (sc.arr[i] || 0);
            if (sc.byLevel) {
              if (!res.byLevel) res.byLevel = new Array(21).fill(0);
              for (let l = 0; l <= 20; l++) res.byLevel[l] += sc.byLevel[l] || 0;
            }
          }
        }

        if (outerMult) res = _scaleFormula(res, outerMult);
        parsedMap[exactKey] = res;
        return res;
      };

      for (const k of Object.keys(calcs)) {
        evalCalc(k, 0);
      }
      return parsedMap;
    }

    function _resolvePlaceholderExpr(expr, maxRank, calcsMap, dvMap, effectArr) {
      // Resolve expressões do dynDesc como "@TotalDamage@", "@WSlowPercentage*-100@", "@Effect5Amount@", "@MaxHPDamage@"
      const clean = String(expr || '').trim();
      const mOp = clean.match(/^([A-Za-z0-9_.]+)\s*([*\/])\s*(-?\d+(?:\.\d+)?)$/);
      const varName = mOp ? mOp[1] : clean;
      const mult = mOp ? (mOp[2] === '*' ? Number(mOp[3]) : (1 / Math.max(0.0001, Number(mOp[3])))) : 1;
      const low = varName.toLowerCase();

      // 1) mSpellCalculations
      const cKey = Object.keys(calcsMap || {}).find(k => k.toLowerCase() === low);
      if (cKey) {
        return mult === 1 ? calcsMap[cKey] : _scaleFormula(calcsMap[cKey], new Array(maxRank).fill(mult));
      }

      // 2) DataValues
      if (dvMap && dvMap.has(low)) {
        const f = _emptyFormula(maxRank);
        const vals = dvMap.get(low);
        for (let i = 0; i < maxRank; i++) f.flat[i] = (vals[i] || 0) * mult;
        return f;
      }

      // 3) EffectNAmount (e.g. Effect5Amount -> effectArr[4])
      const effM = low.match(/^effect(\d+)amount$/);
      if (effM && effectArr) {
        const idx = Math.max(0, Number(effM[1]) - 1);
        const vals = effectArr[idx];
        if (vals) {
          const f = _emptyFormula(maxRank);
          for (let i = 0; i < maxRank; i++) f.flat[i] = (vals[i] || 0) * mult;
          return f;
        }
      }

      return null;
    }

    function _extractSpellPhysicsMeta(ms, shortName, isUlt) {
      const targetType = String(ms?.mTargetingTypeData?.__type || ms?.targetingType || '');
      const isSelf = /^Self(Aoe)?$/i.test(targetType);
      const isTargeted = /^Target(OrLocation)?$/i.test(targetType);
      const isSkillshot = /Direction|Location|Area|Line|Cone/i.test(targetType) && !isSelf;

      const castRadius = Number(ms?.mCastRadius?.[0] || ms?.castRadius?.[0] || ms?.mLineWidth || ms?.mEffectRadius || 0);
      const isAoe = /Aoe|Area|Cone/i.test(targetType) || castRadius >= 150;

      const rawRange = Number(ms?.castRangeDisplayOverride?.[0] || ms?.castRange?.[0] || ms?.mCastRange?.[0] || 0);
      const castRange = (rawRange > 40 && rawRange < 20000) ? Math.round(rawRange) : 0;

      const isAaModifier = /^Self$/i.test(targetType) && /attack|strike|onh|empower|spike|axe|tumble|barrage|protocol|tactic/i.test(shortName || '');

      let castTime = 0.25;
      if (typeof ms?.mCastTime === 'number' && ms.mCastTime >= 0) castTime = ms.mCastTime;
      else if (typeof ms?.castTime === 'number' && ms.castTime >= 0) castTime = ms.castTime;
      else if (typeof ms?.castFrame === 'number' && ms.castFrame > 0) castTime = ms.castFrame / 30;
      if (isAaModifier || isSelf) castTime = Math.min(castTime, 0.12);
      castTime = Number(Math.max(0, Math.min(0.65, castTime)).toFixed(2));

      const channelSec = Number(Math.max(0, Math.min(3.0, Number(ms?.mChannelDuration?.[0] || ms?.channelDuration?.[0] || 0))).toFixed(2));

      let hitReliability = 0.94;
      if (isTargeted || isAaModifier) hitReliability = 1.00;
      else if (isSelf) hitReliability = 0.95;
      else if (isSkillshot) {
        const missileSpd = Number(ms?.missileSpeed || ms?.mMissileSpeed || 0);
        if (castTime >= 0.45) hitReliability = 0.70;
        else if (missileSpd > 0 && missileSpd < 1200) hitReliability = 0.78;
        else if (castRadius >= 200) hitReliability = 0.88;
        else hitReliability = 0.84;
      }

      return { isAoe, isSkillshot, isTargeted, isSelf, isAaModifier, castRange, castTime, channelSec, hitReliability };
    }

    /**
     * PARSER 1: Lê o .bin.json completo (Root + Passiva + Q/W/E/R + todas as fórmulas AST)
     */
    function parseChampBin(champKey, binJson) {
      if (!binJson || typeof binJson !== 'object') return null;
      const allKeys = Object.keys(binJson);
      const rootKey = allKeys.find(k => k.toLowerCase().endsWith('characterrecords/root'));
      if (!rootKey || !binJson[rootKey]?.spellNames) return null;
      const rootObj = binJson[rootKey];

      const adPerLevel = typeof rootObj.damagePerLevelModifiable?.baseValue === 'number'
        ? rootObj.damagePerLevelModifiable.baseValue
        : 0;
      const asRatio = typeof rootObj.attackSpeedRatioModifiable?.baseValue === 'number'
        ? rootObj.attackSpeedRatioModifiable.baseValue
        : null;

      const buildDvAndEffects = (ms, maxRank) => {
        const dvMap = new Map();
        for (const dv of (ms?.DataValues || [])) {
          if (!dv?.name || !Array.isArray(dv.values)) continue;
          const vals = [];
          for (let r = 1; r <= maxRank; r++) vals.push(Number(dv.values[r] ?? dv.values[1] ?? dv.values[0] ?? 0));
          dvMap.set(dv.name.toLowerCase(), vals);
        }
        const effectArr = (ms?.mEffectAmount || []).map(eff => {
          const vals = [];
          for (let r = 1; r <= maxRank; r++) vals.push(Number(eff?.value?.[r] ?? eff?.value?.[1] ?? eff?.value?.[0] ?? 0));
          return vals;
        });
        return { dvMap, effectArr };
      };

      const findSpellObj = (sn) => {
        if (!sn) return null;
        const shortName = String(sn).split('/').pop();
        const snLow = String(sn).toLowerCase();
        const shortLow = shortName.toLowerCase();
        const spKey = allKeys.find(k => k.toLowerCase().endsWith('/' + snLow) && binJson[k]?.mSpell)
                   || allKeys.find(k => k.toLowerCase().endsWith('/' + shortLow) && binJson[k]?.mSpell);
        return spKey ? { spKey, shortName, ms: binJson[spKey].mSpell } : null;
      };

      // Parseia a Passiva (mCharacterPassiveSpell) 100% da API!
      let passive = null;
      const passObj = findSpellObj(rootObj.mCharacterPassiveSpell);
      if (passObj) {
        const { dvMap, effectArr } = buildDvAndEffects(passObj.ms, 5);
        const calcsMap = _parseSpellAllCalculations(passObj.ms, 5, dvMap, effectArr);
        const dvObj = Object.fromEntries([...dvMap.entries()].map(([k, v]) => [k, v[0]]));
        passive = {
          key: passObj.shortName,
          dvObj,
          dvMapEntries: [...dvMap.entries()],
          calcsMap
        };
      }

      let passiveArmorPenRanks = null;
      const spellNames = rootObj.spellNames.slice(0, 4);

      const spells = spellNames.map((sn, slotIdx) => {
        const isUlt = slotIdx === 3;
        const maxRank = isUlt ? 3 : 5;
        const defaultCd = isUlt ? [110, 90, 70] : [9, 8, 7, 6, 5];
        const found = findSpellObj(sn);
        const shortName = found?.shortName || String(sn).split('/').pop();
        const ms = found?.ms || null;

        const { dvMap, effectArr } = buildDvAndEffects(ms, maxRank);
        const calcsMap = _parseSpellAllCalculations(ms, maxRank, dvMap, effectArr);

        const cds = [];
        let hasExplicitCd = false;
        const dvCd = dvMap.get('wcooldown') || dvMap.get('qcooldown') || dvMap.get('ecooldown') || dvMap.get('rcooldown') || dvMap.get('ebaserechargetime') || dvMap.get('rechargetime') || dvMap.get('cooldown') || dvMap.get('basecdactual') || null;
        for (let r = 1; r <= maxRank; r++) {
          const rawCd = ms?.cooldownTime?.[r];
          const ammoCd = ms?.mAmmoRechargeTime?.[r];
          const candCd = (typeof rawCd === 'number' && rawCd >= (isUlt ? 18 : 1.0))
            ? rawCd
            : (typeof ammoCd === 'number' && ammoCd >= (isUlt ? 18 : 1.0))
              ? ammoCd
              : (dvCd && dvCd[r - 1] >= (isUlt ? 18 : 1.0) ? dvCd[r - 1] : null);
          if (candCd !== null) {
            cds.push(candCd);
            hasExplicitCd = true;
          } else {
            cds.push(defaultCd[r - 1]);
          }
        }

        const zero = () => new Array(maxRank).fill(0);
        let asSteroidPct = zero();
        let hardCcSec = zero();
        let silenceSec = zero();
        let isKnockup = false;

        // Propriedades mecânicas puras lidas direto de DataValues do .bin
        const dvObj = {};
        for (const [n, vals] of dvMap.entries()) {
          dvObj[n] = vals;
          const v1 = vals[0];
          const vMax = vals[maxRank - 1];
          if (/^(asbuff|attackspeed|attack_speed|attackspeedbase|minigunattackspeedmax)$/i.test(n) && v1 > 0 && v1 <= 200) {
            asSteroidPct = vals.map(v => Math.min(160, v <= 3.5 ? v * 100 : v));
          } else if (/^(stunduration|knockupduration|qknockupduration|airborneduration|charmduration|tauntduration|fearduration|rchampionfearduration|rootduration|snareduration|suppressduration|sleepduration|maxknockup|firstknockupduration)$/i.test(n) && v1 >= 0.2 && v1 <= 3.5) {
            if (vMax > hardCcSec[maxRank - 1]) hardCcSec = vals;
            if (/knockup|airborne/i.test(n)) isKnockup = true;
          } else if (/^(silenceduration)$/i.test(n) && v1 >= 0.5 && v1 <= 3.0) {
            silenceSec = vals;
          } else if (/^(passivepercentarmorpen|armorpen)$/i.test(n) && v1 > 0 && vMax <= 60) {
            passiveArmorPenRanks = vals.map(v => v <= 1 ? v * 100 : v);
          }
        }

        // Resumo provisório antes de cruzar com dynDesc do CDragon (será refinado em reconcileChampionApiKit!)
        let baseDmg = zero(), adRatio = zero(), bonusAdRatio = zero(), apRatio = zero(), targetHpPct = zero();
        const dmgCalcKeys = Object.keys(calcsMap).filter(k =>
          !k.startsWith('{') &&
          /damage|dmg|blast|slash|strike|bolt|slam|burn|bleed/i.test(k) &&
          !/minion|monster|nonchamp|structure|turret|heal|shield|vamp|cooldown|cost|mana|slow|speed|range|radius|cap|armor|resist|self/i.test(k)
        );
        if (dmgCalcKeys.length) {
          const pref = dmgCalcKeys.find(k => /^(totaldamage|totaldamagetooltip|damage|qdamage|wdamage|edamage|rdamage|rcalculateddamage|bladedamage|throwdamage|empoweredattackdamage|flatdamagecalc|damagepersecond|singlefiredamage|basedamage)$/i.test(k)) || dmgCalcKeys[0];
          const f = calcsMap[pref];
          if (f) {
            baseDmg = f.flat.slice();
            adRatio = f.tAd.slice();
            bonusAdRatio = f.bAd.slice();
            apRatio = f.ap.slice();
            targetHpPct = f.targetHpPct.slice();
          }
        }

        const physMeta = _extractSpellPhysicsMeta(ms, shortName, isUlt);

        return {
          key: shortName,
          slotIdx,
          isUlt,
          maxRank,
          hasExplicitCd,
          cds,
          baseDmg,
          adRatio,
          bonusAdRatio,
          apRatio,
          targetHpPct,
          asSteroidPct,
          hardCcSec,
          silenceSec,
          isKnockup,
          dvObj,
          effectArr,
          calcsMap,
          // Preenchidos em reconcileChampionApiKit() cruzando com champions/*.json:
          damageInstances: [],
          healFormulas: [],
          shieldFormulas: [],
          resistBuffFormulas: [],
          isToggleDot: false,
          recastCount: 1,
          recastRampPct: 0,
          empoweredAttackCount: 0,
          isAllyUtility: false,
          hasDash: false,
          hasDamage: baseDmg.some(v => v > 0) || adRatio.some(v => v > 0) || bonusAdRatio.some(v => v > 0) || apRatio.some(v => v > 0) || targetHpPct.some(v => v > 0),
          ...physMeta
        };
      });

      const parsed = { champKey, adPerLevel, asRatio, passiveArmorPenRanks, passive, spells, reconciled: false };
      HUD_STATE.champBinsByKey[champKey] = parsed;
      if (HUD_STATE.cdragonChampsByKey[champKey]) {
        reconcileChampionApiKit(champKey);
      }
      return parsed;
    }

    /**
     * PARSER 2: Lê champions/{id}.json (pt_br) preservando dynDesc completa, tags XML, alcance e CDs
     */
    function parseCDragonChamp(champKey, cdJson) {
      if (!cdJson || !Array.isArray(cdJson.spells)) return null;
      const slotLabels = ['Q', 'W', 'E', 'R'];
      const passiveName = cdJson.passive?.name || '';
      const passiveDesc = cdJson.passive?.description || '';
      const spellDmgTypes = ['', '', '', ''];

      const parsedSpells = slotLabels.map((slotKey, slotIdx) => {
        const sp = cdJson.spells[slotIdx];
        const isUlt = slotIdx === 3;
        const maxRank = isUlt ? 3 : 5;
        const defaultCd = isUlt ? [110, 90, 70] : [9, 8, 7, 6, 5];
        if (!sp) return null;

        const rawCds = Array.isArray(sp.cooldownCoefficients) ? sp.cooldownCoefficients : [];
        const ammoCds = Array.isArray(sp.ammo?.ammoRechargeTime) ? sp.ammo.ammoRechargeTime : [];
        const cds = [];
        for (let r = 0; r < maxRank; r++) {
          const v = Number(rawCds[r] ?? rawCds[0] ?? 0);
          const a = Number(ammoCds[r] ?? ammoCds[0] ?? 0);
          const floor = isUlt ? 18 : 1.0;
          const chosen = v >= floor ? v : (a >= floor ? a : defaultCd[r]);
          cds.push(isUlt ? Math.max(20, chosen) : Math.max(1.0, chosen));
        }

        const rawRanges = Array.isArray(sp.range) ? sp.range : [];
        const cdRange = Number(rawRanges[0] || 0);

        const dyn = `${sp.dynamicDescription || ''} ${sp.description || ''}`;
        const hasTrue = /<trueDamage>/i.test(dyn);
        const hasMagic = /<magicDamage>/i.test(dyn);
        const hasPhys = /<physicalDamage>/i.test(dyn);
        const hasDamageTag = hasTrue || hasMagic || hasPhys;
        const typeCount = (hasTrue ? 1 : 0) + (hasMagic ? 1 : 0) + (hasPhys ? 1 : 0);
        const damageType = typeCount > 1
          ? 'MIXED_DAMAGE'
          : (hasTrue ? 'TRUE_DAMAGE' : hasMagic ? 'MAGIC_DAMAGE' : hasPhys ? 'PHYSICAL_DAMAGE' : '');
        spellDmgTypes[slotIdx] = damageType;

        const hasHealTag = /<healing>|<lifeSteal>/i.test(dyn);
        const hasShieldTag = /<shield>/i.test(dyn);
        const isKnockup = /<status>[^<]*(arremess|lan[çc]a[^<]*ao ar|empurr|puxa)[^<]*<\/status>/i.test(dyn);
        const hasSilence = /<status>[^<]*sil[êe]nci[^<]*<\/status>/i.test(dyn);
        const hasHardCc = isKnockup || /<status>[^<]*(atordo|enraiz|provoc|temor|amedront|encant|suprim|sono|adormec|imobiliz)[^<]*<\/status>/i.test(dyn);

        const zero = new Array(maxRank).fill(0);
        const hardCcSec = hasHardCc ? new Array(maxRank).fill(isKnockup ? 0.65 : 0.75) : zero.slice();
        const silenceSec = hasSilence ? new Array(maxRank).fill(1.2) : zero.slice();

        return {
          name: sp.name || slotKey,
          slotKey,
          slotIdx,
          isUlt,
          damageType,
          hasDamageTag,
          hasHealTag,
          hasShieldTag,
          cdRange: (cdRange > 40 && cdRange < 20000) ? cdRange : 0,
          dynDesc: sp.dynamicDescription || sp.description || '',
          cds,
          baseDmg: zero.slice(),
          adRatio: zero.slice(),
          bonusAdRatio: zero.slice(),
          apRatio: zero.slice(),
          targetHpPct: zero.slice(),
          hardCcSec,
          silenceSec,
          isKnockup
        };
      });

      const parsed = { champKey, champId: cdJson.id || null, passiveName, passiveDesc, spellDmgTypes, adPerLevel: null, asRatio: null, parsedSpells };
      HUD_STATE.cdragonChampsByKey[champKey] = parsed;
      if (HUD_STATE.champBinsByKey[champKey]) {
        reconcileChampionApiKit(champKey);
      }
      return parsed;
    }

    /**
     * ============================================================================
     * RECONCILIADOR UNIVERSAL (.bin.json × champions/*.json dynDesc)
     * Cruza cada tag XML do dynDesc (@Calc@) com a fórmula real do .bin!
     * ============================================================================
     */
    // v4.1.11: classifica o TEXTO que antecede um trecho de dano da habilidade (descricao da API).
    //  'alt'   = versao alternativa do MESMO golpe (ex.: "o dano aumenta para @X@", "Quando fortalecida, causa @X@") -> nao soma, pondera.
    //  'extra' = dano que so vale para ALVOS ADICIONAIS (ex.: "Depois de atingir o primeiro alvo ... causando @X@") -> ignorado em 1v1.
    //  null    = acerto proprio (soma). Funcao pura, testada fora do motor com o texto real das habilidades.
    function classifyDamageContext(pre) {
      let t = String(pre || '').replace(/<[^>]*$/, '').replace(/^[^<]*?>/, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
      const parts = t.split(/(?<=[.!?])\s*(?=[A-ZÀ-Ú])/);
      const s = (parts[parts.length - 1] || '').trim();
      if (/depois de atingir o primeiro|rebatem em mais inimigos|(?:demais|outros|restante dos) inimigos|tamb[ée]m s[ãa]o [^,.]{0,60},?\s*sofrendo|reduzid[oa] para\s*$/i.test(s)) return 'extra';
      if (/aument\w*[^.]{0,30}\bpara\s*$/i.test(s)) return 'alt';
      if (/\bat[ée]\s*$/i.test(s) && /aument|vida perdida|escala/i.test(s)) return 'alt';
      if (/^contra inimigos [^,]{1,40},\s*(?:ela|ele)\s+causa\s*$/i.test(s)) return 'alt';
      if (/^quando fortalecid[oa],\s*causa\s*$/i.test(s)) return 'alt';
      if (/^unidades [^,.]{1,40}\s+sofrem\s*$/i.test(s)) return 'alt';
      if (/(?:maior|mais forte),\s*causando\s*$/i.test(s)) return 'alt';
      const lab = s.match(/([^:.]{3,60}):\s*(?:o\s+[a-zà-ú]+\s+(?:ataque\s+)?|o primeiro ataque\s+)?causa\w*\s*$/i);
      if (lab && !/reconjura|passiv|ativ|adicional|segurar|pressionar/i.test(lab[1])) return 'alt';
      // v4.1.12: modo nomeado seguido de frase curta que termina em "causando" (ex.: "Segurar: Pantheon arremessa a lança, causando")
      const lab2 = s.match(/^([A-ZÀ-Ú][\wà-ú ]{2,30}):\s*[^:]{0,80}causando\s*$/);
      if (lab2 && !/reconjura|passiv|ativ|adicional|forma /i.test(lab2[1])) return 'alt';
      return null;
    }

    // v4.1.9 (P1): passiva on-hit derivada do TEXTO da passiva (API) + estrutura do calculo.
    // Devolve { calcKey, mode: 'every'|'cooldown'|'always', cap } ou null. Funcao pura (testada fora do motor).
    // Classe 'every'   : texto "cada terceiro/segundo ataque"  -> dispara a cada N ataques.
    // Classe 'cooldown': texto "periodicamente / a cada poucos segundos / primeiro ataque a um alvo / tempo de recarga".
    // Classe 'always'  : demais casos em que a frase diz que os ataques causam dano adicional -> todo ataque.
    // Fora de escopo (nao mapeia, para nao inventar dano): efeito condicionado a habilidade/aliado, DoT, ou calculo ambiguo.
    function derivePassiveOnHit(pDesc, calcNames) {
      const plain = String(pDesc || '').replace(/<[^>]+>/g, ' ');
      const sents = plain.split(/(?<=[.!?])\s*(?=[A-ZÁÉÍÓÚ])/);
      // v4.1.13: aceita "causa/causam/causando/causará dano [tipo] adicional|aumentado" (Diana "causando", Quinn "causará", Nautilus "aumentado", Qiyana sem tipo)
      const sent = sents.find(x =>
        (/\b(ataques?|golpes?)\b/i.test(x) && /caus(?:a|am|ando|ar[áa])\s+dano\s+(?:(?:f[íi]sico|m[áa]gico|verdadeiro)\s+)?(?:adicional|aumentado)/i.test(x)) ||
        /dano adicional ao contato/i.test(x));
      if (!sent) return null;
      if (/alia|%i:OnHit%|por segundo|a cada segundo|corpo a corpo|ap[óo]s conjurar|depois de conjurar|usa uma habilidade|quando .*habilidades? .*atingem|\bcargas?\b|a cada poucos (?:ataques|golpes)/i.test(sent)) return null; // v4.1.13: carga armazenada (Sylas) e "a cada poucos ataques" (N desconhecido: Caitlyn) nao viram on-hit
      // v4.1.15: "depois de algumas Habilidades conjuradas, o proximo Ataque..." (Sona, Power Chord) depende de conjurar habilidades: nao vale em todo ataque
      if (/(?:ap[óo]s|depois d[eo]s?)\s+(?:\S+\s+){0,3}?habilidades?\b/i.test(sent)) return null;
      const nameOk = (n) => /(damage|dmg|onhit)/i.test(n)
        && !/(cooldown|^cd|cd$|\bcap\b|cap$|heal|shield|speed|tooltip|monster|minion|regen|energy|mana|range|lifesteal|reduction|structure|tower|duration|max|crit|execute|percent)/i.test(n);
      const cands = (calcNames || []).filter(nameOk);
      if (cands.length !== 1) return null; // ambiguo -> nao inventa
      let mode = 'always', cap = 0;
      if (/terceir[oa]|a cada (?:tr[êe]s|3)\b/i.test(sent)) { mode = 'every'; cap = 3; }
      else {
        // v4.1.14: palavras de recarga valem só na frase do dano e na seguinte (Senna: "periodicamente" está em outra frase e não é recarga do dano)
        const _win = sent + ' ' + (sents[sents.indexOf(sent) + 1] || '');
        if (/periodicamente|a cada poucos segundos|tempo de recarga|primeir[oa] (?:ataque|golpe)/i.test(_win)) mode = 'cooldown';
      }
      return { calcKey: cands[0], mode, cap };
    }

    function reconcileChampionApiKit(champKey) {
      const bin = HUD_STATE.champBinsByKey[champKey];
      const cd = HUD_STATE.cdragonChampsByKey[champKey];
      if (!bin || !cd || !Array.isArray(bin.spells)) return bin;

      const champMeta = HUD_STATE.championsByKey[champKey];
      let hasAnyAllyBuff = false;
      let hasAnyDisengage = false;
      let bestAoeCc = null;
      let aoeDamageSpells = 0;

      // 1) Reconcilia Q / W / E / R usando dynDesc como mapa autoritativo das fórmulas do .bin
      bin.spells.forEach((sp, idx) => {
        const cSp = cd.parsedSpells?.[idx];
        if (!sp || !cSp) return;

        const dyn = cSp.dynDesc || '';
        // Texto sem tags XML (<recast>..</recast> etc.): regex de contagem rodam aqui, senão [^.<] para na tag de fechamento
        const dynPlain = dyn.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ');
        const dynNoMonster = dyn.replace(/(?:tropas|monstros|estruturas|torres)[^.<]{0,80}/gi, '');
        const maxRank = sp.maxRank || (sp.isUlt ? 3 : 5);
        const dvMap = new Map(Object.entries(sp.dvObj || {}));
        const calcsMap = sp.calcsMap || {};
        const effectArr = sp.effectArr || [];

        // Alcance real do CDragon corrige valores sentinela (25000 / 200000) do .bin
        if (cSp.cdRange > 0 && (sp.castRange === 0 || sp.castRange > 5000)) {
          sp.castRange = cSp.cdRange;
        }
        if (!sp.hasExplicitCd && Array.isArray(cSp.cds)) {
          sp.cds = cSp.cds.slice(0, maxRank);
        }

        // A) EXTRAÇÃO AUTORITATIVA DE DANO via tags <physicalDamage>, <magicDamage>, <trueDamage> no dynDesc
        const damageInstances = [];
        const seenPlaceholdersByType = new Set();
        const dmgTagRe = /<(physicalDamage|magicDamage|trueDamage)>([\s\S]*?)<\/\1>/gi;
        let match;
        while ((match = dmgTagRe.exec(dyn)) !== null) {
          const tagType = match[1].toLowerCase();
          const inner = match[2];
          const dmgKind = tagType === 'truedamage' ? 'true' : (tagType === 'magicdamage' ? 'magic' : 'phys');
          const afterCtx = dyn.slice(match.index + match[0].length, match.index + match[0].length + 45).toLowerCase();
          const beforeCtx = dyn.slice(Math.max(0, match.index - 45), match.index).toLowerCase();

          // Ignora danos exclusivos contra tropas/monstros/estruturas ou versões "desmontado / cabo" redundantes
          if (/a tropas|a monstros|contra monstros|monstros da selva|contra tropas|estruturas|torres/i.test(afterCtx) && !/campe[õo]/i.test(afterCtx)) {
            continue;
          }
          if (/com o cabo|desmontado|mínimo|reduzido a/i.test(beforeCtx + ' ' + afterCtx)) {
            // Salva como variante secundária para casos tipo Ahri W ("reduzido a @MultiFireDamage@")
            if (/reduzido a/i.test(beforeCtx)) {
              const phs = [...inner.matchAll(/@([^@]+)@/g)].map(m => m[1]);
              for (const ph of phs) {
                if (/^tooltiponly/i.test(ph)) continue;
                const f = _resolvePlaceholderExpr(ph, maxRank, calcsMap, dvMap, effectArr);
                if (f) damageInstances.push({ dmgKind, formula: f, isSecondaryHit: true, rawName: ph });
              }
            }
            continue;
          }

          const phs = [...inner.matchAll(/@([^@]+)@/g)].map(m => m[1]);
          if (phs.length === 0) continue;
          // v4.1.11: variante alternativa / dano so de alvos extras (ver classifyDamageContext)
          const _ctxClass = classifyDamageContext(dyn.slice(Math.max(0, match.index - 140), match.index));
          if (_ctxClass === 'extra' && damageInstances.length > 0) continue;

          // Se a mesma tag tiver "@Base@ + @Pct@ da Vida máxima", combina as duas partes numa instância única
          let combined = _emptyFormula(maxRank);
          let validParts = 0;
          const isMaxHpText = /vida m[áa]xima|vida atual|vida perdida/i.test(inner + ' ' + afterCtx);

          for (const ph of phs) {
            if (/^tooltiponly/i.test(ph)) continue; // v4.1.1: bônus só de tooltip (melhoria de ranque), não é dano real
            if (/monster|minion|turret|structure|cabo|handle/i.test(ph)) continue;
            const sig = `${dmgKind}:${ph.toLowerCase()}`;
            // Permite repetir o MESMO placeholder se o tipo de dano mudou (ex: Ahri Q @TotalDamage@ magic + true!)
            if (seenPlaceholdersByType.has(sig)) continue;
            seenPlaceholdersByType.add(sig);

            const f = _resolvePlaceholderExpr(ph, maxRank, calcsMap, dvMap, effectArr);
            if (!f) continue;

            // Se o texto diz "% da Vida máxima" e a fórmula ainda está em escala 1..20 (ex: 4%..7% -> 0.04..0.07)
            // v4.1.2: o TEXTO da API diz quando o valor é % da vida ("@X@% da Vida atual/máxima/perdida"), sem depender do nome do campo
            // (ex.: Dr. Mundo Q usa CurrentHealthDamage, que a regex por nome não pegava e virava dano fixo).
            const _phEsc = ph.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            const _phRe = new RegExp('@' + _phEsc + '@\\s*%\\s*(?:d[aeo]s?\\s+)?(?:sua\\s+|seu\\s+)?vida', 'i');
            const phTextSaysPctOfHp = _phRe.test(inner + ' ' + afterCtx) || _phRe.test(dynPlain);
            const phIsHpPct = phTextSaysPctOfHp || /percent|maxhp|maxhealth|currenthp|missinghp/i.test(ph) || (isMaxHpText && phs.length > 1 && ph === phs[phs.length - 1]);
            // v4.1.5 (Bug #14): fórmula mDisplayAsPercent que NÃO é % da vida (ex.: Sett W, "% da Ousadia consumida") não é dano.
            // Fundi-la marcava a soma toda como percentual (160 virava 160% -> 28% da vida do alvo). O texto da API decide.
            if (f.isPercent && !phIsHpPct && !/vida/i.test(inner + ' ' + afterCtx)) continue;
            if (phIsHpPct && f.targetHpPct.every(v => v === 0)) {
              const converted = _emptyFormula(maxRank);
              for (let i = 0; i < maxRank; i++) {
                const v = f.flat[i] || 0;
                converted.targetHpPct[i] = Math.max(0, Math.min(0.25, v > 0.35 ? v / 100 : v));
              }
              // v4.1.5 (P1): o placeholder inteiro é "% da vida". Copia TODOS os atributos e mantém a unidade.
              for (const [ak, tk] of Object.entries(_TGT_KEY)) {
                for (let i = 0; i < maxRank; i++) {
                  const u = (f.flat[i] || 0) > 0.35 ? 0.01 : 1; // mesma heurística de unidade do flat (pontos % -> fração)
                  // fórmula percentual: atributo vira fração da vida por ponto; senão mantém como coeficiente de dano
                  if (f.isPercent) converted[tk][i] += (f[ak][i] || 0) * u;
                  else converted[ak][i] += (f[ak][i] || 0);
                }
              }
              // escalas por atributo já classificadas como % da vida (tgt*) pelo parser
              for (const tk of Object.values(_TGT_KEY)) for (let i = 0; i < maxRank; i++) converted[tk][i] += ((f[tk] && f[tk][i]) || 0);
              converted.mana = f.mana.slice();
              combined = _addFormula(combined, converted);
            } else {
              combined = _addFormula(combined, f);
            }
            validParts++;
          }

          if (validParts > 0) {
            // Evita somar "dano normal + dano máximo/borda" como se fossem 2 hits separados (ex: Aatrox Q @QDamage@ e @QEdgeDamage@; Darius R @Damage@ e @MaximumDamage@)
            const isMaxVariant = (phs.some(p => /edge|max|sweet|maximum|crit|upgraded/i.test(p)) || _ctxClass === 'alt') && damageInstances.length > 0;
            if (isMaxVariant) {
              // Pondera o hit principal com a variante de borda/máximo (ex: 65% acerto bom + 35% base) em vez de somar!
              const prev = damageInstances[damageInstances.length - 1];
              if (prev && prev.dmgKind === dmgKind) {
                const blended = _addFormula(_scaleFormula(prev.formula, new Array(maxRank).fill(0.45)), _scaleFormula(combined, new Array(maxRank).fill(0.55)));
                prev.formula = blended;
                continue;
              }
            }
            damageInstances.push({ dmgKind, formula: combined, isSecondaryHit: false, rawName: phs.join('+') });
          }
        }

        // v4.1.11: slots com 3 sub-habilidades alternativas (padrao [Tooltip_]<slot><sub>..., ex.: Hwei QQ/QW/QE e EQ/EW/EE).
        // Cada conjuracao usa UMA variante: media entre as variantes (soma dentro de cada variante), em vez de somar as tres.
        {
          const _subs = new Map();
          let _tot = 0;
          for (const d of damageInstances) {
            const m = String(d.rawName || '').split('+')[0].match(/^(?:tooltip_)?([qwer])([qwer])\d?[a-z]/i);
            if (!m) continue;
            _tot++;
            const k = m[2].toLowerCase();
            if (!_subs.has(k)) _subs.set(k, []);
            _subs.get(k).push(d);
          }
          if (_subs.size >= 2 && _tot === damageInstances.length && damageInstances.every(d => d.dmgKind === damageInstances[0].dmgKind) && new Set(damageInstances.map(d => String(d.rawName).replace(/^tooltip_/i, '')[0].toLowerCase())).size === 1) {
            const _kind = damageInstances[0].dmgKind;
            let _acc = _emptyFormula(maxRank);
            for (const g of _subs.values()) {
              let _s = _emptyFormula(maxRank);
              g.forEach(d => { _s = _addFormula(_s, d.formula); });
              _acc = _addFormula(_acc, _scaleFormula(_s, new Array(maxRank).fill(1 / _subs.size)));
            }
            damageInstances.length = 0;
            damageInstances.push({ dmgKind: _kind, formula: _acc, isSecondaryHit: false, rawName: 'variantes:' + [..._subs.keys()].join('') });
          }
        }

        // Detecta padrões mecânicos da habilidade direto do dynDesc + DataValues!
        const isToggleDot = /<toggle>/i.test(dyn) || /por segundo/i.test(dyn) && Boolean(sp.dvObj.basedamagepersecond || sp.dvObj.damagepersecond || sp.cds[0] <= 1.2);
        sp.isToggleDot = isToggleDot;

        // Quantidade de ataques fortalecidos (ex: Cho'Gath E "próximos 3 Ataques" / MaximumAttacks: 3; Kled W "quatro Ataques")
        const maxAtkDv = sp.dvObj.maximumattacks?.[0] || sp.dvObj.empoweredattacks?.[0] || 0;
        if (maxAtkDv >= 2 && maxAtkDv <= 6) {
          sp.empoweredAttackCount = Math.round(maxAtkDv);
        } else if (/pr[óo]ximos\s+3\s+ataques/i.test(dyn)) {
          sp.empoweredAttackCount = 3;
        } else if (/quatro\s+ataques|4\s+ataques/i.test(dyn)) {
          sp.empoweredAttackCount = 4;
          sp.isFourthHitBonus = /quarto\s+golpe|4º\s+golpe/i.test(dyn);
        }

        // N-ésimo ataque (passiva em slot Q/W/E sem cooldown, ex: Vayne W): "a cada terceiro ataque" / "3º ataque consecutivo"
        sp.nthHitEvery = 0;
        {
          const _noCd = !(sp.cds && sp.cds.some(v => v > 0.01));
          const _nthWord = { 'segundo': 2, '2º': 2, 'dois': 2, 'duas': 2, '2': 2, 'terceiro': 3, '3º': 3, 'três': 3, 'tres': 3, '3': 3 };
          // 1) DataValues do .bin (mais confiável que texto): chave que fala em acertos/ataques/stacks para disparar, valor 2 ou 3
          let _n = 0;
          for (const [dk, dv] of Object.entries(sp.dvObj || {})) {
            if (/(hits|attacks|stacks|procs?)(to|needed|required)(proc|trigger|apply|activate)|(hits|attacks)(needed|required|perproc)|consecutive(hits|attacks)|numberofhits|hitsforproc/i.test(dk)) {
              const v = Math.round(Array.isArray(dv) ? (dv[0] || 0) : (Number(dv) || 0));
              if (v === 2 || v === 3) { _n = v; break; }
            }
          }
          // 2) Texto sem tags (PT-BR): "a cada terceiro ataque", "3º ataque consecutivo", "3 ataques consecutivos", "terceiro acerto"
          if (!_n) {
            const _m = dynPlain.match(/(?:a cada|cada)\s+(segundo|terceiro|2º|3º|dois|duas|tr[êe]s|2|3)\s+(?:ataques?|golpes?|acertos?)/i)
                    || dynPlain.match(/(segundo|terceiro|2º|3º)\s+(?:ataque|golpe|acerto)\b/i)
                    || dynPlain.match(/\b(2|3|dois|duas|tr[êe]s)\s+(?:ataques?|golpes?|acertos?|vezes)\s+(?:consecutiv|seguid)/i)
                    || dynPlain.match(/(?:consecutiv|seguid)\w*[^.]{0,40}\b(2|3|dois|duas|tr[êe]s)\s+(?:vezes|ataques?|acertos?)/i);
            if (_m) _n = _nthWord[String(_m[1]).toLowerCase()] || 0;
          }
          // v4.1.1: o .bin traz cooldown mesmo em passivas (Vayne W: cd 9/8/7). Detecta pelo TEXTO: 'Passivo:' sem 'Ativo:'.
          const _passiveOnly = /passivo\s*:/i.test(dynPlain) && !/(^|[^a-zà-ú])ativo\s*:/i.test(dynPlain);
          if (_n && (_noCd || _passiveOnly)) sp.nthHitEvery = _n;
        }

        // Detecta recasts / cargas múltiplas / esferas / fogos direto do dynDesc e DataValues!
        let recastCount = 1;
        let recastRampPct = sp.dvObj.qrampbonus?.[0] || 0;
        const maxCastsDv = sp.dvObj.rmaxcasts?.[0] || sp.dvObj.maxcasts?.[0] || 0;
        const minSpheresDv = sp.dvObj.minspherestouse?.[0] || 0;

        if (maxCastsDv >= 2 && maxCastsDv <= 5) {
          recastCount = Math.round(maxCastsDv);
        } else if (/reconjurad[ao][^.<]{0,25}(?:duas|2)\s+vezes/i.test(dynPlain)) {
          recastCount = 3;
        } else if (/reconjurad[ao][^.<]{0,25}(?:uma|1)\s+vez/i.test(dynPlain) && !/pegar|apanh|arrast/i.test(dynPlain)) {
          recastCount = 2;
        }
        // v4.1.1: Syndra R e similares — o DamageCalc já é o TOTAL das esferas; não multiplicar por nº de esferas (minSpheresDv não entra mais no recastCount).

        // Caso especial genérico de multi-projétil com dano reduzido após o 1º (ex: Ahri W: 3 Fogos = 1º + 2× reduzido)
        const secHit = damageInstances.find(x => x.isSecondaryHit);
        if (secHit && damageInstances.length >= 2) {
          const mNum = dyn.match(/(\d+)\s+(?:fogos|m[íi]sseis|proj[ée]teis|raios|esferas|flechas)/i);
          const extraCopies = mNum ? Math.max(1, Math.min(4, Number(mNum[1]) - 1)) : 2;
          secHit.copies = extraCopies;
        }

        // Se a habilidade tem <...Damage> no dynDesc mas não tinha @Placeholder@ resolvido, usa o cálculo de dano do .bin
        if (damageInstances.length === 0 && cSp.hasDamageTag) {
          const fallbackKeys = Object.keys(calcsMap).filter(k =>
            !k.startsWith('{') &&
            /damage|dmg|blast|slash|strike|bolt|slam|burn|bleed|throw|hit/i.test(k) &&
            !/^tooltiponly/i.test(k) &&
            !/minion|monster|turret|heal|shield|vamp|armor|resist|slow|speed|range|cap/i.test(k)
          );
          if (fallbackKeys.length) {
            const pref = fallbackKeys.find(k => /^(totaldamage|damage|damagecalc|mindamagecalc|qdamage|wdamage|edamage|rdamage|throwdamage|basedamage)$/i.test(k)) || fallbackKeys[0];
            const kind = cSp.damageType === 'TRUE_DAMAGE' ? 'true' : (cSp.damageType === 'MAGIC_DAMAGE' ? 'magic' : 'phys');
            damageInstances.push({ dmgKind: kind, formula: calcsMap[pref], isSecondaryHit: false, rawName: pref });
          }
        }

        // SE dynDesc NÃO TEM NENHUMA TAG DE DANO (<physicalDamage>/<magicDamage>/<trueDamage>), ZERA O DANO DO SLOT!
        // Isso elimina 100% os falsos positivos (ex: Braum W, Braum E, Rakan E, Aatrox E, Aatrox R, Singed W, Singed R)!
        if (!cSp.hasDamageTag) {
          sp.damageInstances = [];
          sp.hasDamage = false;
          sp.baseDmg = new Array(maxRank).fill(0);
          sp.adRatio = new Array(maxRank).fill(0);
          sp.bonusAdRatio = new Array(maxRank).fill(0);
          sp.apRatio = new Array(maxRank).fill(0);
          sp.targetHpPct = new Array(maxRank).fill(0);
        } else {
          sp.damageInstances = damageInstances;
          sp.recastCount = recastCount;
          sp.recastRampPct = recastRampPct;
          sp.hasDamage = damageInstances.length > 0;
          if (damageInstances.length > 0) {
            const f0 = damageInstances[0].formula;
            sp.baseDmg = f0.flat.slice();
            sp.adRatio = f0.tAd.slice();
            sp.bonusAdRatio = f0.bAd.slice();
            sp.apRatio = f0.ap.slice();
            sp.targetHpPct = f0.targetHpPct.slice();
          }
        }

        // B) EXTRAÇÃO DE ESCUDOS, CURAS, VAMPIRISMO, ARMADURA/MR E BUFFS DE COMBATE via dynDesc + .bin!
        sp.healFormulas = [];
        sp.shieldFormulas = [];
        sp.resistBuffFormulas = [];
        sp.vampFormula = null;
        sp.missingHpHealPct = sp.dvObj.missinghealthheal ? sp.dvObj.missinghealthheal.map(v => v > 1 ? v / 100 : v) : null;
        sp.dodgeSec = sp.dvObj.dodgeduration?.[0] || 0;
        sp.aoeDrPct = sp.dvObj.aoedamagereduction?.[0] || 0;
        sp.shieldFacingDrPct = sp.dvObj.shieldfacingdramount || null;
        sp.totalAdAmpRanks = sp.dvObj.rtotaladamp || null;
        sp.healingAmpRanks = sp.dvObj.rhealingamp || null;
        sp.statBuffRanks = sp.dvObj.statamount || null;
        sp.appliesGrievous = Boolean(sp.dvObj.grievousamount?.[0] > 0 || /ferimentos|feridas dolorosas/i.test(dyn));

        const extractTaggedFormulas = (re, outArr) => {
          let m;
          while ((m = re.exec(dyn)) !== null) {
            const phs = [...m[1].matchAll(/@([^@]+)@/g)].map(x => x[1]);
            for (const ph of phs) {
              const f = _resolvePlaceholderExpr(ph, maxRank, calcsMap, dvMap, effectArr);
              if (f) outArr.push({ formula: f, rawName: ph, text: m[1] });
            }
          }
        };
        extractTaggedFormulas(/<shield>([\s\S]*?)<\/shield>/gi, sp.shieldFormulas);
        extractTaggedFormulas(/<healing>([\s\S]*?)<\/healing>/gi, sp.healFormulas);

        // Spell Vamp / Omnivamp passivo (ex: Aatrox E <lifeSteal>@TotalEVamp@</lifeSteal>)
        const vampM = dyn.match(/<lifeSteal>[\s\S]*?@([^@]+)@[\s\S]*?<\/lifeSteal>/i);
        if (vampM) {
          sp.vampFormula = _resolvePlaceholderExpr(vampM[1], maxRank, calcsMap, dvMap, effectArr);
        }

        // Resistências ganhas em combate (ex: Braum W GrantedBraumArmor/MR, Jax R BaseArmor/BaseMR)
        const resCalcKeys = Object.keys(calcsMap).filter(k => /basearmor|basemr|granted.*armor|granted.*mr|bonusarmor|bonusmr/i.test(k) && !/ally/i.test(k));
        resCalcKeys.forEach(rk => {
          sp.resistBuffFormulas.push({ formula: calcsMap[rk], isMr: /mr/i.test(rk), rawName: rk });
        });

        // C) EXTRAÇÃO EXATA DE DURAÇÃO DE CC resolvendo @Placeholder@ dentro do dynDesc!
        if (cSp.hardCcSec.some(v => v > 0) && sp.hardCcSec.every(v => v === 0)) {
          const ccPhMatch = dyn.match(/<status>[^<]*(?:arremess|atordo|enraiz|provoc|temor|amedront|encant|suprim|sono|imobiliz)[^<]*<\/status>[^.<]{0,45}@([^@]+)@\s*s/i);
          if (ccPhMatch) {
            const ccF = _resolvePlaceholderExpr(ccPhMatch[1], maxRank, calcsMap, dvMap, effectArr);
            if (ccF && ccF.flat.some(v => v >= 0.2 && v <= 3.5)) {
              sp.hardCcSec = ccF.flat.map(v => Math.min(3.0, Math.max(0, v)));
            }
          }
          if (sp.hardCcSec.every(v => v === 0)) sp.hardCcSec = cSp.hardCcSec.slice();
          if (cSp.isKnockup) sp.isKnockup = true;
        }
        if (cSp.silenceSec.some(v => v > 0) && sp.silenceSec.every(v => v === 0)) {
          const silMatch = dyn.match(/<status>[^<]*sil[êe]nci[^<]*<\/status>[^.<]{0,35}@([^@]+)@\s*s/i);
          if (silMatch) {
            const sf = _resolvePlaceholderExpr(silMatch[1], maxRank, calcsMap, dvMap, effectArr);
            if (sf && sf.flat.some(v => v >= 0.4 && v <= 3.0)) sp.silenceSec = sf.flat.slice();
          }
          if (sp.silenceSec.every(v => v === 0)) sp.silenceSec = cSp.silenceSec.slice();
        }

        // D) CLASSIFICAÇÃO AUTOMÁTICA DE MOBILIDADE / UTILIDADE / AoE (zero listas manuais!)
        sp.hasDash = Boolean(
          sp.dvObj.dashspeed || sp.dvObj.basedashspeed || sp.dvObj.edashspeed || sp.dvObj.rdashdistance ||
          /avan[çc]a|salta|teleporta|investe|desliza/i.test(dyn)
        );
        sp.isAllyUtility = Boolean(
          /(?:campe[ãa]o aliado|aliados pr[óo]ximos|ao aliado|aliado alvo|para aliados)/i.test(dyn) &&
          (cSp.hasHealTag || cSp.hasShieldTag || /<scaleArmor>|<scaleMR>|<speed>|<attackSpeed>/i.test(dyn))
        );
        if (sp.isAllyUtility) hasAnyAllyBuff = true;
        if (sp.isAllyUtility || (sp.hardCcSec.some(v => v >= 0.75) && /empurr|arremess|lento|enraiz|sil[êe]nci/i.test(dyn))) {
          hasAnyDisengage = true;
        }
        if (sp.isAoe && sp.hasDamage) aoeDamageSpells++;

        // Detecta iniciadores de CC em área 100% pela API
        const maxCc = Math.max(...sp.hardCcSec);
        if (sp.isAoe && maxCc >= 0.85 && (sp.castRange >= 450 || sp.hasDash || sp.isUlt)) {
          const reach = Math.min(1400, Math.max(sp.castRange || 0, sp.hasDash ? 850 : 650));
          const cand = { dur: Number(Math.min(1.75, maxCc).toFixed(2)), knockup: Boolean(sp.isKnockup), skill: `${cSp.slotKey} (${cSp.name})`, reach };
          if (!bestAoeCc || cand.dur * cand.reach > bestAoeCc.dur * bestAoeCc.reach) {
            bestAoeCc = cand;
          }
        }
      });

      // 2) EXTRAÇÃO AUTOMÁTICA DE MECÂNICAS DA PASSIVA (.bin mCharacterPassiveSpell)
      const pMeta = {
        extraHpFormula: null,      // ex: Kled SkaarlHealth (400..1400)
        bonusAdAtMaxFormula: null, // ex: Darius NoxianMightBonusAD (30..230 breakpoints)
        asPerStackFormula: null,   // ex: Jax AttackSpeedPerStack × MaxStacks
        maxStacks: 0,
        bleedPerStackFormula: null,// ex: Darius BleedDamagePerStack
        bleedDuration: 0,
        onHitFormula: null,        // ex: Aatrox PDamage (%HP), Braum TotalDamage (4 stacks)
        onHitStackCap: 0,
        onHitMode: null,           // v4.1.9: 'every' | 'cooldown' | 'always' (null = regra antiga por nome)
        onHitCooldownFormula: null,
        onHitHealRatio: 0,
        shieldFormula: null,       // ex: Rakan TotalShield
        healFormula: null,         // ex: Ahri ChampionHeal
        infStackUnit: null,
        infStackPerLvl: 0,
        infStackMinLvl: 1,
        infStackHpPerStack: null
      };

      if (bin.passive) {
        const pCalcs = bin.passive.calcsMap || {};
        const pDv = bin.passive.dvObj || {};
        const pDesc = cd.passiveDesc || '';
        pMeta.maxStacks = Math.round(pDv.maxstacks || pDv.stackcap || 0);

        for (const [ck, cf] of Object.entries(pCalcs)) {
          const low = ck.toLowerCase();
          if (/skaarlhealth|mounthealth|megahealth/i.test(low) && !/remount/i.test(low)) pMeta.extraHpFormula = cf;
          else if (/bonusad|mightbonusad/i.test(low) && !/tooltip/i.test(low)) pMeta.bonusAdAtMaxFormula = cf;
          else if (/attackspeedperstack/i.test(low) && !/quest/i.test(low)) pMeta.asPerStackFormula = cf;
          else if (/bleeddamageperstack/i.test(low)) {
            pMeta.bleedPerStackFormula = cf;
            pMeta.bleedDuration = pDv.bleedduration || 5;
          } else if (/^(pdamage|totaldamage|passivedamage)$/i.test(low)) {
            pMeta.onHitFormula = cf;
            pMeta.onHitStackCap = Math.round(pDv.stackcap || 0);
            pMeta.onHitHealRatio = Number(pDv.phealingratio || 0);
          } else if (/^pcooldown$/i.test(low)) {
            pMeta.onHitCooldownFormula = cf;
          } else if (/totalshield|passiveshield/i.test(low)) {
            pMeta.shieldFormula = cf;
          } else if (/championheal/i.test(low)) {
            pMeta.healFormula = cf;
          }
        }
        pMeta.isMagicOnHit = /<magicDamage>|dano m[áa]gico/i.test(pDesc);
        pMeta.isTrueOnHit = /<trueDamage>|dano verdadeiro/i.test(pDesc);

        // v4.1.9 (P1): passiva on-hit sem nome conhecido (ex.: OnHitBonus, OnHitDamage, StackDamage)
        if (!pMeta.onHitFormula) {
          const usados = new Set(Object.values(pMeta).filter(v => v && typeof v === 'object'));
          const livres = Object.keys(pCalcs).filter(k => !usados.has(pCalcs[k]));
          const d = derivePassiveOnHit(pDesc, livres);
          const _f = d && pCalcs[d.calcKey];
          const _pos = _f && ['flat', 'tAd', 'bAd', 'ap', 'byLevel'].some(k => Array.isArray(_f[k]) ? _f[k].some(v => v > 0) : _f[k] > 0);
          if (d && _pos) {
            pMeta.onHitFormula = pCalcs[d.calcKey];
            pMeta.onHitMode = d.mode;
            if (d.mode === 'every') pMeta.onHitStackCap = d.cap;
            if (d.mode === 'cooldown') {
              const cdKey = Object.keys(pCalcs).find(k => /^(.*cooldown|icd|cd)$/i.test(k) && !usados.has(pCalcs[k]));
              if (cdKey) pMeta.onHitCooldownFormula = pCalcs[cdKey];
            }
          }
        }
      }

      // Detecta stacks infinitos (ex: Cho'Gath RHealthPerStack, Sion/Nasus/Veigar/Smolder/Senna/Swain) 100% pelo .bin!
      for (const sp of bin.spells) {
        if (sp.dvObj.rhealthperstack) {
          pMeta.infStackUnit = 'Stacks R';
          pMeta.infStackMinLvl = 6;
          pMeta.infStackPerLvl = 0.55;
          pMeta.infStackHpPerStack = sp.dvObj.rhealthperstack;
        }
      }

      bin.passiveMeta = pMeta;
      bin.hasAnyAllyBuff = hasAnyAllyBuff;
      bin.aoeDamageSpells = aoeDamageSpells;
      bin.reconciled = true;

      // Atualiza conjuntos derivados da API (mantendo 100% de compatibilidade com os demais módulos!)
      if (bestAoeCc) {
        AOE_CC_PROFILES[champKey] = bestAoeCc;
        AOE_ENGAGE_CHAMPS.add(champKey);
      }
      if (aoeDamageSpells >= 2 || (bestAoeCc && aoeDamageSpells >= 1)) {
        AOE_FOLLOWUP_CHAMPS.add(champKey);
      }
      if (hasAnyDisengage && (hasAnyAllyBuff || (champMeta?.tags || []).includes('Support'))) {
        DISENGAGE_PEEL_CHAMPS.add(champKey);
      }
      if (hasAnyAllyBuff && (champMeta?.tags || []).includes('Support') && !(champMeta?.tags || []).includes('Tank')) {
        ENCHANTER_CHAMPS.add(champKey);
      }
      if (pMeta.infStackUnit) {
        KIT_MECHANICS_HOOKS[champKey] = {
          type: 'infiniteStack',
          unit: pMeta.infStackUnit,
          minStackLvl: pMeta.infStackMinLvl,
          perMin: 0.35,
          perLvlFallback: pMeta.infStackPerLvl,
          step: 2,
          hpPerStackRanks: pMeta.infStackHpPerStack,
          label: `${cd.parsedSpells?.[3]?.name || 'Stacks'} (+Vida permanente por acúmulo)`
        };
      }

      // Traços táticos derivados do kit (v4.3): sem listas por nome de campeão
      {
        const _sp = bin.spells.filter(Boolean);
        const _inst = _sp.flatMap(sp => sp.damageInstances || []);
        // v4.1.5 (P1): fonte de % da vida máx. = targetHpPct fixo, escala tgt* por atributo ou fórmula percentual (mDisplayAsPercent = fração da vida do alvo)
        const _pctKind = (f) => !f ? null
          : (f.targetHpPct?.some(v => v > 0) ? 'fixo'
            : (Object.values(_TGT_KEY).some(k => f[k]?.some(v => v > 0)) ? 'attr'
              : ((f.isPercent && ((f.flat || []).some(v => v > 0) || ['tAd', 'bAd', 'ap'].some(k => f[k]?.some(v => v > 0)))) ? 'pct' : null)));
        const _kinds = _inst.map(di => _pctKind(di.formula)).concat([_pctKind(pMeta.onHitFormula)]).filter(Boolean);
        const _pctHpSrc = _kinds.length;
        const _trueSrc = _inst.filter(di => di.dmgKind === 'true').length + (pMeta.isTrueOnHit ? 1 : 0);
        ANTI_TANK_WHY[champKey] = { fixo: _kinds.filter(k => k === 'fixo').length, attr: _kinds.filter(k => k === 'attr').length, pct: _kinds.filter(k => k === 'pct').length, verd: _trueSrc };
        if (_pctHpSrc + _trueSrc >= 2) ANTI_TANK_CHAMPS.add(champKey);

        if (_sp.some(sp => sp.hasDash && (sp.hardCcSec || []).some(v => v >= 0.75))) INITIATOR_CHAMPS.add(champKey);

        const _heals = _sp.some(sp => (sp.healFormulas || []).length > 0 || sp.vampFormula || sp.missingHpHealPct)
          || Boolean(pMeta.healFormula) || pMeta.onHitHealRatio > 0;
        if (_heals) HEALER_CHAMPS.add(champKey);

        if (_sp.filter(sp => sp.hasDamage && sp.castRange >= 800).length >= 2) POKE_CHAMPS.add(champKey);
      }

      return bin;
    }

    /**
     * ============================================================================
     * PERFIL DE COMBATE 100% DERIVADO DA API (ZERO OVERRIDES POR NOME DE CAMPEÃO!)
     * Calcula aaUptime, gapClose, peelKite, effectiveCombatRange, clearSpeed,
     * waveclear e lowEconUtility matematicamente a partir dos stats, tags e .bin!
     * ============================================================================
     */
    function getChampionCombatProfile(champ, binKit = null, cdragonKit = null) {
      if (!champ) {
        return { aaUptime: 0.65, gapClose: 4.5, peelKite: 4.5, effectiveCombatRange: 450, clearSpeed: 5.0, waveclear: 5.5, lowEconUtility: 4.0, isEnchanter: false };
      }
      const id = champ.id;
      const s = champ.stats || {};
      const tags = champ.tags || ['Fighter'];
      const primary = tags[0] || 'Fighter';
      const range = s.attackrange || 175;
      const ms = s.movespeed || 335;
      const isRanged = range >= 300;
      const spells = binKit?.spells || [];

      const hasAsSteroid = spells.some(sp => sp?.asSteroidPct?.some(v => v >= 20)) || Boolean(binKit?.passiveMeta?.asPerStackFormula);
      const hasAaMod = spells.some(sp => sp?.isAaModifier || (sp?.empoweredAttackCount || 0) >= 2);
      const hasToggleDot = spells.some(sp => sp?.isToggleDot);
      const dashSpells = spells.filter(sp => sp?.hasDash).length;
      const ccSpells = spells.filter(sp => sp?.hardCcSec?.some(v => v >= 0.4)).length;
      const totalCc = spells.reduce((acc, sp) => acc + Math.max(0, ...(sp?.hardCcSec || [0])), 0);
      const aoeDmgCount = binKit?.aoeDamageSpells || spells.filter(sp => sp?.isAoe && sp?.hasDamage).length;
      const hasMonsterBonus = spells.some(sp => sp?.dvObj && Object.keys(sp.dvObj).some(k => /monster/i.test(k)));
      const isEnchanter = ENCHANTER_CHAMPS.has(id) || (Boolean(binKit?.hasAnyAllyBuff) && tags.includes('Support') && !tags.includes('Tank'));

      // 1) AA Uptime derivado do kit real (sem tabela manual!)
      let aaUptime = 0.68;
      if (primary === 'Marksman') aaUptime = 0.88;
      else if (primary === 'Mage') aaUptime = hasAsSteroid ? 0.62 : 0.34;
      else if (primary === 'Support') aaUptime = isEnchanter ? 0.34 : 0.48;
      else if (primary === 'Tank') aaUptime = 0.54;
      else if (primary === 'Assassin') aaUptime = isRanged ? 0.72 : 0.58;
      else aaUptime = 0.72; // Fighter

      if (hasAsSteroid) aaUptime += 0.12;
      if (hasAaMod) aaUptime += 0.08;
      if (hasToggleDot && !hasAsSteroid) aaUptime -= 0.28;
      if ((s.attackspeedperlevel || 0) >= 3.2) aaUptime += 0.06;
      if ((s.attackspeedperlevel || 0) <= 1.8 && primary !== 'Marksman') aaUptime -= 0.06;
      aaUptime = Number(Math.max(0.18, Math.min(0.95, aaUptime)).toFixed(2));

      // 2) Gap-Close / Mobilidade (0..10) derivado de dashes, MS e alcance das habilidades
      let gapClose = 2.0 + dashSpells * 2.5 + Math.max(0, (ms - 330) / 8);
      if (AOE_CC_PROFILES[id]?.reach >= 900) gapClose += 1.2;
      if (primary === 'Assassin') gapClose += 1.2;
      gapClose = Number(Math.max(1.0, Math.min(9.5, gapClose)).toFixed(1));

      // 3) Peel / Kiting (0..10) derivado de alcance, dashes, CC, slows e utilidade aliada
      let peelKite = 2.0 + Math.max(0, (range - 175) / 110) + dashSpells * 1.4 + Math.min(2.5, totalCc * 1.1);
      if (isEnchanter) peelKite += 2.5;
      else if (binKit?.hasAnyAllyBuff) peelKite += 1.2;
      peelKite = Number(Math.max(1.5, Math.min(9.5, peelKite)).toFixed(1));

      // 4) Alcance efetivo de combate (maior alcance de AA ou skill básica de dano/CC)
      let maxSpellRange = 0;
      spells.slice(0, 3).forEach(sp => {
        if (sp && sp.castRange > 0 && sp.castRange <= 1600 && (sp.hasDamage || sp.hardCcSec?.some(v => v > 0))) {
          maxSpellRange = Math.max(maxSpellRange, sp.castRange);
        }
      });
      const effectiveCombatRange = Math.max(range, Math.min(1150, maxSpellRange || (primary === 'Mage' ? 825 : isRanged ? range + 125 : 325)));

      // 5) Clear na selva, Waveclear e Utilidade Low-Econ derivados da API
      const inJng = (ROLE_POOLS.JNG || []).includes(id);
      const inSup = (ROLE_POOLS.SUP || []).includes(id);
      const clearSpeed = Number(Math.min(9.5, (inJng ? 6.4 : 3.2) + aoeDmgCount * 0.9 + (hasMonsterBonus ? 1.6 : 0) + (hasAsSteroid ? 0.7 : 0)).toFixed(1));
      const waveclear = Number(Math.min(9.5, 3.6 + aoeDmgCount * 1.5 + (isRanged ? 0.9 : 0) + (hasToggleDot ? 1.8 : 0)).toFixed(1));
      const lowEconUtility = Number(Math.min(9.8, 1.5 + Math.min(4.0, totalCc * 2.0) + (binKit?.hasAnyAllyBuff ? 3.2 : 0) + (isEnchanter ? 2.0 : 0) + (AOE_CC_PROFILES[id] ? 1.6 : 0) + (inSup ? 1.2 : 0)).toFixed(1));

      return {
        aaUptime,
        gapClose,
        peelKite,
        effectiveCombatRange,
        clearSpeed,
        waveclear,
        lowEconUtility,
        isEnchanter,
        hasAllyBuff: Boolean(binKit?.hasAnyAllyBuff),
        ccSpells
      };
    }

    /**
     * ============================================================================
     * PARSER UNIVERSAL DE ITENS 100% PELA API (ZERO IDs DE ITENS CHUMBADOS!)
     * Extrai stats + passivas explícitas do XML + orçamento de passiva (gold - statGold)
     * ============================================================================
     */
    function parseExtendedItemStats(item) {
      const parsed = {
        abilityHaste: 0,
        lethality: 0,
        armorPenPct: 0,
        magicPenFlat: 0,
        magicPenPct: 0,
        critDmgPct: 0,
        lifestealPct: 0,
        omnivampPct: 0,
        tenacityPct: 0,
        healShieldPowerPct: 0,
        apMultPct: 0,
        // Passivas extraídas 100% do XML da API:
        hasGrievous: false,
        aaDmgRedPct: 0,
        critDmgRedPct: 0,
        enemyAsSlowPct: 0,
        armorShredPct: 0,
        armorShredMaxStacks: 0,
        burnMaxHpPctSec: 0,
        burnDurSec: 0,
        combatDmgAmpPerSec: 0,
        combatDmgAmpMax: 0,
        hasSpellblade: false,
        hasOnHitCurrentHp: false,
        hasOnHitThirdAttack: false,
        hasOnHitGeneric: false,
        hasImmolate: false,
        hasThorns: false,
        hasSpellBurst: false,
        hasTwoHitShield: false,
        hasFirstHitCritHeal: false,
        hasLifeline: false,
        hasSpellShield: false,
        hasStasis: false,
        hasActiveAoE: false,
        hasAllyShieldOrHeal: false,
        hasExecuteLowHp: false,
        passiveDmgKind: 'phys',
        passiveGoldBudget: 0
      };
      const desc = item?.description || '';
      const st = item?.stats || {};

      // 1) Extrai <stats>
      const statsMatch = desc.match(/<stats>([\s\S]*?)<\/stats>/i);
      if (statsMatch) {
        const entries = statsMatch[1].split(/<br\s*\/?>/i);
        entries.forEach(raw => {
          const clean = raw.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
          const numMatch = clean.match(/(\d+(?:[.,]\d+)?)\s*(%?)/);
          if (!numMatch) return;
          const val = parseFloat(numMatch[1].replace(',', '.'));
          const isPct = numMatch[2] === '%';

          if (clean.includes('aceleração de habilidade') || clean.includes('ability haste')) parsed.abilityHaste += val;
          else if (clean.includes('letalidade') || clean.includes('lethality')) parsed.lethality += val;
          else if (clean.includes('penetração de armadura') || clean.includes('armor penetration')) parsed.armorPenPct += val;
          else if (clean.includes('penetração mágica') || clean.includes('magic penetration')) {
            if (isPct) parsed.magicPenPct += val;
            else parsed.magicPenFlat += val;
          }
          else if (clean.includes('dano de acerto crítico') || clean.includes('critical strike damage')) parsed.critDmgPct += val;
          else if (clean.includes('roubo de vida') || clean.includes('life steal')) parsed.lifestealPct += val;
          else if (clean.includes('vampirismo universal') || clean.includes('omnivamp')) parsed.omnivampPct += val;
          else if (clean.includes('tenacidade') || clean.includes('tenacity')) parsed.tenacityPct += val;
          else if (clean.includes('cura e resistência do escudo') || clean.includes('heal and shield power')) parsed.healShieldPowerPct += val;
        });
      }

      // 2) Calcula o valor em ouro dos stats puros do item (valores de referência de itens básicos da loja!)
      const statGoldValue =
        (st.FlatPhysicalDamageMod || 0) * 35 +
        (st.FlatMagicDamageMod || 0) * 20 +
        (st.FlatHPPoolMod || 0) * 2.67 +
        (st.FlatArmorMod || 0) * 20 +
        (st.FlatSpellBlockMod || 0) * 18 +
        ((st.PercentAttackSpeedMod || 0) * 100) * 25 +
        ((st.FlatCritChanceMod || 0) * 100) * 40 +
        (st.FlatMPPoolMod || 0) * 1.4 +
        (st.FlatMovementSpeedMod || 0) * 12 +
        ((st.PercentMovementSpeedMod || 0) * 100) * 40 +
        parsed.abilityHaste * 31.25 +
        parsed.lethality * 30 +
        parsed.armorPenPct * 41.6 +
        parsed.magicPenFlat * 31.1 +
        parsed.magicPenPct * 46.1 +
        parsed.critDmgPct * 15 +
        Math.max((st.PercentLifeStealMod || 0) * 100, parsed.lifestealPct) * 53.6 +
        parsed.omnivampPct * 40 +
        parsed.tenacityPct * 12 +
        parsed.healShieldPowerPct * 50;

      const totalGold = item?.gold?.total || 0;
      parsed.passiveGoldBudget = Math.max(0, Math.round(totalGold - statGoldValue));

      // 3) Extrai mecânicas e números explícitos da parte de <passive> / <active> da descrição XML!
      const bodyOnly = desc.replace(/<stats>[\s\S]*?<\/stats>/i, '');
      const cleanBody = bodyOnly.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
      const bodyLow = cleanBody.toLowerCase();

      if (/ferimentos|feridas dolorosas|grievous wounds/i.test(bodyLow)) {
        parsed.hasGrievous = true;
      }

      // Amplificação total de AP (ex: Rabadon "Aumenta seu Poder de Habilidade total em 30%")
      const apAmpM = bodyLow.match(/aumenta[^.]{0,40}poder de habilidade total em\s*(\d+)%/i);
      if (apAmpM) parsed.apMultPct = Number(apAmpM[1]);

      // Redução de dano de AA (ex: Botas Galvanizadas "Reduz o dano sofrido de Ataques em 10%")
      const aaDrM = bodyLow.match(/reduz o dano sofrido de ataques em\s*(\d+)%/i);
      if (aaDrM) parsed.aaDmgRedPct = Number(aaDrM[1]);

      // Redução de dano crítico (ex: Randuin "reduz o dano de acertos críticos em 30%")
      const critDrM = bodyLow.match(/reduz[^.]{0,30}acertos cr[íi]ticos em\s*(\d+)%/i);
      if (critDrM) parsed.critDmgRedPct = Number(critDrM[1]);

      // Aura de lentidão de AS inimiga (ex: Coração Congelado "Reduz a Velocidade de Ataque dos Campeões próximos em 20%")
      const asSlowM = bodyLow.match(/reduz a velocidade de ataque[^.]{0,45}em\s*(\d+)%/i);
      if (asSlowM) parsed.enemyAsSlowPct = Number(asSlowM[1]);

      // Quebra de Armadura acumulável (ex: Cutelo Negro "reduz a Armadura do alvo em 6% ... acumula 5x")
      const shredM = bodyLow.match(/reduz a armadura[^.]{0,30}em\s*(\d+)%/i);
      if (shredM) {
        parsed.armorShredPct = Number(shredM[1]);
        const stackM = bodyLow.match(/acumula\s*(?:at[ée]\s*)?(\d+)/i);
        parsed.armorShredMaxStacks = stackM ? Number(stackM[1]) : 5;
      }

      // Queimadura % Vida máxima por segundo (ex: Liandry "queimam inimigos em 2% da Vida máxima ... por segundo durante 3s")
      const burnM = bodyLow.match(/(\d+(?:[.,]\d+)?)%\s*da vida m[áa]xima[^.]{0,45}por segundo(?:\s*durante\s*(\d+)s)?/i);
      if (burnM) {
        parsed.burnMaxHpPctSec = parseFloat(burnM[1].replace(',', '.')) / 100;
        parsed.burnDurSec = burnM[2] ? Number(burnM[2]) : 3;
      }

      // Amplificação de dano em combate (ex: Liandry / Criafendas "causa 2% de dano adicional, até um máximo de 6%")
      const ampM = bodyLow.match(/(\d+)%\s*de dano adicional[^.]{0,40}m[áa]ximo de\s*(\d+)%/i);
      if (ampM) {
        parsed.combatDmgAmpPerSec = Number(ampM[1]) / 100;
        parsed.combatDmgAmpMax = Number(ampM[2]) / 100;
      }

      // Detecção estrutural de passivas (via tags XML e termos oficiais da API — ZERO IDs chumbados!)
      parsed.passiveDmgKind = /<trueDamage>/i.test(bodyOnly) ? 'true' : (/<magicDamage>/i.test(bodyOnly) ? 'magic' : 'phys');
      parsed.hasSpellblade = /<passive>\s*(?:l[âa]mina arcana|spellblade)\s*<\/passive>/i.test(bodyOnly);
      parsed.hasOnHitCurrentHp = /<onhit>/i.test(bodyOnly) && /vida atual/i.test(bodyLow);
      parsed.hasOnHitThirdAttack = /<onhit>/i.test(bodyOnly) && /terceiro ataque/i.test(bodyLow);
      parsed.hasOnHitGeneric = /<onhit>/i.test(bodyOnly) && !parsed.hasSpellblade && !parsed.hasOnHitCurrentHp && !parsed.hasOnHitThirdAttack && /dano/i.test(bodyLow);
      parsed.hasImmolate = /<passive>\s*(?:imolar|immolate)\s*<\/passive>/i.test(bodyOnly);
      parsed.hasThorns = /<passive>\s*(?:espinhos|thorns)\s*<\/passive>/i.test(bodyOnly);
      parsed.hasSpellBurst = !parsed.hasSpellblade && !parsed.hasImmolate && /habilidades de dano[^.]{0,55}(?:lan[çc]am|causam)[^.]{0,40}dano/i.test(bodyLow);
      parsed.hasTwoHitShield = /2 ataques ou habilidades[^.]{0,55}escudo/i.test(bodyLow);
      parsed.hasFirstHitCritHeal = /primeiro ataque[^.]{0,40}acerto cr[íi]tico[^.]{0,30}restaura vida/i.test(bodyLow);
      parsed.hasLifeline = /<passive>\s*(?:salva-vidas|lifeline)\s*<\/passive>/i.test(bodyOnly);
      parsed.hasSpellShield = /escudo de feiti[çc]o|bloqueia a pr[óo]xima habilidade/i.test(bodyLow);
      parsed.hasStasis = /estase|inalvej[áa]vel e invulner[áa]vel/i.test(bodyLow);
      parsed.hasActiveAoE = /<active>/i.test(bodyOnly) && /inimigos pr[óo]ximos/i.test(bodyLow) && /dano/i.test(bodyLow);
      parsed.hasAllyShieldOrHeal = /aliados pr[óo]ximos/i.test(bodyLow) && /<shield>|<healing>/i.test(bodyOnly);
      parsed.hasExecuteLowHp = /executa|abaixo de \d+%\s*de vida/i.test(bodyLow);

      return parsed;
    }

    function updateBinStatusBadge() {
      const badge = document.getElementById('cdragon-bin-badge');
      if (!badge) return;
      const matchKeys = [
        ...(HUD_STATE.currentMatch.blueTeam || []).map(p => p?.champKey),
        ...(HUD_STATE.currentMatch.redTeam || []).map(p => p?.champKey)
      ].filter(Boolean);
      const unique = [...new Set(matchKeys)];
      const loaded = unique.filter(k => Boolean(HUD_STATE.champBinsByKey[k])).length;
      const cdLoaded = unique.filter(k => Boolean(HUD_STATE.cdragonChampsByKey[k])).length;
      if (unique.length === 0) {
        badge.textContent = `CDragon ${CDRAGON_PATCH}: ${Object.keys(HUD_STATE.champBinsByKey).length} kits`;
      } else {
        badge.textContent = `CDragon ${CDRAGON_PATCH}: .bin ${loaded}/${unique.length}${cdLoaded > 0 ? ` • Meta ${cdLoaded}/${unique.length}` : ''}`;
      }
    }

    async function ensureChampBinsLoaded(champKeys, onLoadedCallback = null) {
      const uniqueKeys = [...new Set((champKeys || []).filter(Boolean))];
      const missingBin = uniqueKeys.filter(k =>
        !HUD_STATE.champBinsByKey[k] &&
        !HUD_STATE.champBinsPending.has(k) &&
        !HUD_STATE.champBinsFailed.has(k)
      );
      const missingCDragon = uniqueKeys.filter(k =>
        !HUD_STATE.cdragonChampsByKey[k] &&
        !HUD_STATE.cdragonPending.has(k) &&
        !HUD_STATE.cdragonFailed.has(k)
      );

      updateBinStatusBadge();
      if (missingBin.length === 0 && missingCDragon.length === 0) return;

      missingBin.forEach(k => HUD_STATE.champBinsPending.add(k));
      missingCDragon.forEach(k => HUD_STATE.cdragonPending.add(k));
      let anyLoaded = false;

      await Promise.all([
        ...missingBin.map(async (champKey) => {
          try {
            const lower = champKey.toLowerCase();
            let res = null;
            if (HUD_STATE.bridgeOnline) {
              try { res = await fetch(`${BRIDGE_BASE_URL}/api/cdragon/bin/${encodeURIComponent(champKey)}`); } catch (_) { res = null; }
            }
            if (!res || !res.ok) {
              res = await fetch(`${CDRAGON_RAW_BASE}/game/data/characters/${lower}/${lower}.bin.json`);
            }
            if (res.ok) {
              const bj = await res.json();
              const parsed = parseChampBin(champKey, bj);
              if (parsed) {
                HUD_STATE.champBinsByKey[champKey] = parsed;
                anyLoaded = true;
              } else {
                HUD_STATE.champBinsFailed.add(champKey);
              }
            } else {
              HUD_STATE.champBinsFailed.add(champKey);
            }
          } catch (_) {
            HUD_STATE.champBinsFailed.add(champKey);
          } finally {
            HUD_STATE.champBinsPending.delete(champKey);
          }
        }),
        ...missingCDragon.map(async (champKey) => {
          try {
            let res = null;
            if (HUD_STATE.bridgeOnline) {
              try { res = await fetch(`${BRIDGE_BASE_URL}/api/cdragon/champ/${encodeURIComponent(champKey)}`); } catch (_) { res = null; }
            }
            if (!res || !res.ok) {
              const numId = HUD_STATE.championsByKey[champKey]?.key;
              if (numId) {
                res = await fetch(`${CDRAGON_RAW_BASE}/plugins/rcp-be-lol-game-data/global/pt_br/v1/champions/${encodeURIComponent(numId)}.json`);
              }
            }
            if (res && res.ok) {
              const cj = await res.json();
              const parsedC = parseCDragonChamp(champKey, cj);
              if (parsedC) {
                HUD_STATE.cdragonChampsByKey[champKey] = parsedC;
                anyLoaded = true;
              } else {
                HUD_STATE.cdragonFailed.add(champKey);
              }
            } else {
              HUD_STATE.cdragonFailed.add(champKey);
            }
          } catch (_) {
            HUD_STATE.cdragonFailed.add(champKey);
          } finally {
            HUD_STATE.cdragonPending.delete(champKey);
          }
        })
      ]);

      updateBinStatusBadge();
      if (anyLoaded && typeof onLoadedCallback === 'function') {
        onLoadedCallback();
      }
    }