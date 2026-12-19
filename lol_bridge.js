/**
 * ============================================================================
 * LOL LIVE DRAFT ORACLE & MATCHUP HUD — LOCAL BRIDGE SERVER (Zero Dependências)
 * ============================================================================
 * Resolve definitivamente:
 *  1) Leitura em tempo real do Champion Select via LCU API (LeagueClientUx / lockfile)
 *  2) Exportação 1-Clique da Página de Runas Calculada direto para o Cliente do LoL (com validação + rollback)
 *  3) Leitura da Live Client Data API (127.0.0.1:2999) sem bloqueio de certificado SSL
 *  4) Servidor Offline Completo do Patch 16.24 (CommunityDragon .bin.json, GameData pt_br, Catálogos e Ícones/Splashes em disco)
 *  5) Proxy local p/ Riot Account-V1 + Match-V5 (a RGAPI Key vai só por header X-Riot-Token, nunca por query string)
 */

const dns = require('dns');
try { dns.setDefaultResultOrder('ipv4first'); } catch (_) {}

const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');
const { execFile, exec, spawn } = require('child_process');

const PORT = Number(process.env.ORACLE_PORT || 3007);
const CDRAGON_PATCH = '16.24';
const HTML_PATH = path.join(__dirname, 'lol_live_draft_oracle_matchup_hud.html');
const OFFLINE_DIR = path.join(__dirname, 'cache', `offline_${CDRAGON_PATCH}`);
const OFFLINE_CATALOG_DIR = path.join(OFFLINE_DIR, 'catalog');
const OFFLINE_BUNDLE_PATH = path.join(OFFLINE_CATALOG_DIR, 'bundle_pt_BR.json');
const OFFLINE_SUMMARY_PATH = path.join(OFFLINE_CATALOG_DIR, 'champion-summary.json');
const OFFLINE_BINS_DIR = path.join(OFFLINE_DIR, 'bins');
const OFFLINE_CHAMPS_DIR = path.join(OFFLINE_DIR, 'champions');
const OFFLINE_ASSETS_DIR = path.join(OFFLINE_DIR, 'assets');
const OFFLINE_VENDOR_TW = path.join(OFFLINE_DIR, 'vendor', 'tailwindcss.js');
const PRECALC_PATH = path.join(__dirname, 'cache', 'oracle_precalc.json');
const PRECALC_REPORT_PATH = path.join(__dirname, 'cache', 'relatorio_patch.md');
const PRECALC_SCRIPT = path.join(__dirname, 'precalcular_offline.js');
let precalcChild = null;
const ORACLE_PAGE_PREFIX = 'Oracle • ';         // sem número de season/patch fixo
const LEGACY_PAGE_PREFIXES = ['Oracle S16'];    // páginas criadas por versões antigas do bridge
// Abrir o HTML via file:// envia Origin "null", que qualquer iframe sandbox/data: também envia.
// Por isso fica DESLIGADO por padrão; ative só se precisar: ORACLE_ALLOW_FILE_ORIGIN=1
const ALLOW_FILE_ORIGIN = process.env.ORACLE_ALLOW_FILE_ORIGIN === '1';

for (const dir of [OFFLINE_CATALOG_DIR, OFFLINE_BINS_DIR, OFFLINE_CHAMPS_DIR, OFFLINE_ASSETS_DIR]) {
  if (!fs.existsSync(dir)) {
    try { fs.mkdirSync(dir, { recursive: true }); } catch (_) {}
  }
}

const ipv4HttpsAgent = new https.Agent({ keepAlive: true, family: 4 });
let cachedCDragonSummary = null;
let cachedLcuAuth = null;
let lastLcuProbeMs = 0;

// Mapeamento completo de Páginas de Runas válidas no Patch 26.24 (Árvore Primária + Secundária + Shards)
const FULL_RUNE_PAGES = {
  // Precisão (8000)
  8010: { tree: 8000, sub: 8400, perks: [8010, 9111, 9104, 8299, 8473, 8451, 5005, 5008, 5011] }, // Conquistador
  8008: { tree: 8000, sub: 8100, perks: [8008, 9111, 9104, 8014, 8139, 8135, 5005, 5008, 5011] }, // Ritmo Fatal
  8005: { tree: 8000, sub: 8100, perks: [8005, 9111, 9104, 8014, 8139, 8135, 5005, 5008, 5001] }, // Pressione o Ataque
  8021: { tree: 8000, sub: 8400, perks: [8021, 9111, 9104, 8014, 8444, 8451, 5005, 5008, 5001] }, // Agilidade nos Pés
  // Dominação (8100)
  8112: { tree: 8100, sub: 8200, perks: [8112, 8143, 8140, 8106, 8226, 8210, 5008, 5008, 5001] }, // Eletrocutar
  8128: { tree: 8100, sub: 8000, perks: [8128, 8143, 8140, 8135, 9111, 8014, 5008, 5008, 5001] }, // Colheita Sombria
  9923: { tree: 8100, sub: 8000, perks: [9923, 8143, 8140, 8135, 9111, 8014, 5005, 5008, 5001] }, // Chuva de Lâminas
  // Feitiçaria (8200)
  8214: { tree: 8200, sub: 8300, perks: [8214, 8226, 8210, 8237, 8345, 8347, 5007, 5008, 5001] }, // Invocar Aery
  8229: { tree: 8200, sub: 8300, perks: [8229, 8226, 8210, 8237, 8345, 8347, 5007, 5008, 5001] }, // Cometa Arcano
  8230: { tree: 8200, sub: 8300, perks: [8230, 8226, 8210, 8236, 8304, 8345, 5007, 5008, 5011] }, // Avanço da Tempestade
  8992: { tree: 8200, sub: 8000, perks: [8992, 8226, 8210, 8237, 8009, 8014, 5007, 5008, 5011] }, // Toque Ígneo
  // Determinação (8400)
  8437: { tree: 8400, sub: 8000, perks: [8437, 8446, 8473, 8451, 9111, 9104, 5005, 5008, 5011] }, // Aperto dos Mortos-Vivos
  8439: { tree: 8400, sub: 8300, perks: [8439, 8463, 8473, 8451, 8345, 8347, 5007, 5011, 5001] }, // Pós-choque
  8465: { tree: 8400, sub: 8200, perks: [8465, 8463, 8473, 8453, 8226, 8210, 5007, 5011, 5001] }, // Guardião
  // Inspiração (8300)
  8351: { tree: 8300, sub: 8400, perks: [8351, 8306, 8345, 8347, 8463, 8473, 5007, 5011, 5001] }, // Aprimoramento Glacial
  8360: { tree: 8300, sub: 8400, perks: [8360, 8304, 8345, 8347, 8473, 8451, 5007, 5008, 5011] }, // Livro de Feitiços
  8369: { tree: 8300, sub: 8100, perks: [8369, 8304, 8313, 8347, 8143, 8106, 5008, 5008, 5001] }  // Primeiro Ataque
};

function discoverLcuLockfile() {
  const candidates = [
    'C:\\Riot Games\\League of Legends\\lockfile',
    'D:\\Riot Games\\League of Legends\\lockfile',
    'E:\\Riot Games\\League of Legends\\lockfile',
    path.join(process.env.LOCALAPPDATA || '', 'Riot Games', 'League of Legends', 'lockfile')
  ];
  for (const p of candidates) {
    if (p && fs.existsSync(p)) {
      try {
        const raw = fs.readFileSync(p, 'utf8').trim();
        const parts = raw.split(':');
        if (parts.length >= 5) {
          return { port: Number(parts[2]), password: parts[3], protocol: parts[4] || 'https', source: 'lockfile' };
        }
      } catch (_) {}
    }
  }
  return null;
}

function discoverLcuFromProcess() {
  return new Promise((resolve) => {
    if (process.platform !== 'win32') return resolve(null);
    execFile(
      'powershell.exe',
      ['-NoProfile', '-Command', "(Get-CimInstance Win32_Process -Filter \"Name='LeagueClientUx.exe'\" | Select-Object -First 1 -ExpandProperty CommandLine)"],
      { timeout: 3500 },
      (err, stdout) => {
        if (err || !stdout) return resolve(null);
        const portMatch = stdout.match(/--app-port=(\d+)/);
        const tokenMatch = stdout.match(/--remoting-auth-token=([\w-]+)/);
        if (portMatch && tokenMatch) {
          return resolve({ port: Number(portMatch[1]), password: tokenMatch[1], protocol: 'https', source: 'process' });
        }
        resolve(null);
      }
    );
  });
}

async function getLcuCredentials(forceRefresh = false) {
  if (!forceRefresh) {
    const fromLock = discoverLcuLockfile();
    if (fromLock) {
      cachedLcuAuth = fromLock;
      return cachedLcuAuth;
    }
    // Credenciais vindas do processo continuam válidas até uma requisição falhar (aí o retry força refresh)
    if (cachedLcuAuth && cachedLcuAuth.source === 'process') return cachedLcuAuth;
    const now = Date.now();
    if ((now - lastLcuProbeMs) < 8000) {
      return cachedLcuAuth; // também vale quando é null (LoL fechado): evita spawnar powershell a cada request
    }
    lastLcuProbeMs = now;
    cachedLcuAuth = await discoverLcuFromProcess();
    return cachedLcuAuth;
  }
  // forceRefresh = a última requisição falhou: o lockfile pode estar obsoleto (cliente travou),
  // então ele é ignorado e a fonte da verdade passa a ser o processo LeagueClientUx.
  lastLcuProbeMs = Date.now();
  cachedLcuAuth = await discoverLcuFromProcess();
  return cachedLcuAuth;
}

function httpsJsonRequest(options, bodyObj = null) {
  return new Promise((resolve, reject) => {
    const payload = bodyObj ? JSON.stringify(bodyObj) : null;
    const isLocal = options.hostname === '127.0.0.1' || options.hostname === 'localhost';
    const req = https.request(
      {
        rejectUnauthorized: false,
        timeout: isLocal ? 4500 : 18000,
        ...(isLocal ? {} : { family: 4, agent: ipv4HttpsAgent }),
        ...options,
        headers: {
          Accept: 'application/json',
          'User-Agent': 'LoL-Oracle-HUD/16.24',
          ...(payload ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) } : {}),
          ...(options.headers || {})
        }
      },
      (res) => {
        const chunks = [];
        res.on('data', c => chunks.push(c));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          let json = null;
          try { json = text ? JSON.parse(text) : null; } catch (_) {}
          resolve({ status: res.statusCode, ok: res.statusCode >= 200 && res.statusCode < 300, json, text });
        });
      }
    );
    req.on('error', reject);
    req.on('timeout', () => { req.destroy(new Error('Timeout')); });
    if (payload) req.write(payload);
    req.end();
  });
}

function httpsDownloadBuffer(urlStr, redirectsLeft = 3) {
  return new Promise((resolve, reject) => {
    const u = new URL(urlStr);
    const req = https.request(
      {
        hostname: u.hostname,
        port: u.port || 443,
        path: u.pathname + u.search,
        method: 'GET',
        family: 4,
        agent: ipv4HttpsAgent,
        timeout: 20000,
        headers: { 'User-Agent': 'LoL-Oracle-HUD/16.24' }
      },
      (res) => {
        if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location && redirectsLeft > 0) {
          res.resume();
          const nextUrl = new URL(res.headers.location, urlStr).toString();
          return resolve(httpsDownloadBuffer(nextUrl, redirectsLeft - 1));
        }
        const chunks = [];
        res.on('data', c => chunks.push(c));
        res.on('end', () => {
          resolve({
            status: res.statusCode,
            ok: res.statusCode >= 200 && res.statusCode < 300,
            buffer: Buffer.concat(chunks),
            contentType: res.headers['content-type'] || 'application/octet-stream'
          });
        });
      }
    );
    req.on('error', reject);
    req.on('timeout', () => { req.destroy(new Error('Timeout')); });
    req.end();
  });
}

async function getCDragonSummary() {
  if (cachedCDragonSummary) return cachedCDragonSummary;
  if (fs.existsSync(OFFLINE_SUMMARY_PATH)) {
    try {
      cachedCDragonSummary = JSON.parse(fs.readFileSync(OFFLINE_SUMMARY_PATH, 'utf8'));
      return cachedCDragonSummary;
    } catch (_) {}
  }
  const r = await httpsJsonRequest({
    hostname: 'raw.communitydragon.org',
    port: 443,
    path: `/${CDRAGON_PATCH}/plugins/rcp-be-lol-game-data/global/pt_br/v1/champion-summary.json`,
    method: 'GET',
    rejectUnauthorized: true
  });
  if (r.ok && Array.isArray(r.json)) {
    cachedCDragonSummary = r.json;
    try { fs.writeFileSync(OFFLINE_SUMMARY_PATH, JSON.stringify(r.json), 'utf8'); } catch (_) {}
    return cachedCDragonSummary;
  }
  return [];
}

function findCaseInsensitiveFile(dir, targetFileName) {
  const direct = path.join(dir, targetFileName);
  if (fs.existsSync(direct)) return direct;
  try {
    const low = targetFileName.toLowerCase();
    const hit = fs.readdirSync(dir).find(f => f.toLowerCase() === low);
    return hit ? path.join(dir, hit) : null;
  } catch (_) {
    return null;
  }
}

async function lcuRequest(method, endpoint, body = null) {
  let creds = await getLcuCredentials(false);
  if (!creds) throw new Error('LCU_OFFLINE');
  const auth = Buffer.from(`riot:${creds.password}`).toString('base64');
  try {
    return await httpsJsonRequest({
      hostname: '127.0.0.1',
      port: creds.port,
      path: endpoint,
      method,
      headers: { Authorization: `Basic ${auth}` }
    }, body);
  } catch (e) {
    creds = await getLcuCredentials(true);
    if (!creds) throw new Error('LCU_OFFLINE');
    const retryAuth = Buffer.from(`riot:${creds.password}`).toString('base64');
    return await httpsJsonRequest({
      hostname: '127.0.0.1',
      port: creds.port,
      path: endpoint,
      method,
      headers: { Authorization: `Basic ${retryAuth}` }
    }, body);
  }
}

// Origens permitidas: o próprio HUD servido pelo bridge e o HTML aberto via file:// (Origin "null").
const ALLOWED_ORIGINS = new Set([
  `http://127.0.0.1:${PORT}`,
  `http://localhost:${PORT}`,
  ...(ALLOW_FILE_ORIGIN ? ['null'] : []),
  // Opcional: origens extras separadas por vírgula, ex.: ORACLE_EXTRA_ORIGINS=http://localhost:5500
  ...String(process.env.ORACLE_EXTRA_ORIGINS || '').split(',').map(s => s.trim()).filter(o => /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(o))
]);
// Valida o header Host contra DNS rebinding (site externo apontando um domínio para 127.0.0.1).
const ALLOWED_HOSTS = new Set([`127.0.0.1:${PORT}`, `localhost:${PORT}`]);

function corsHeaders(res) {
  const h = {};
  if (res._corsOrigin) {
    h['Access-Control-Allow-Origin'] = res._corsOrigin;
    h['Vary'] = 'Origin';
    h['Access-Control-Allow-Methods'] = 'GET, POST, OPTIONS';
    h['Access-Control-Allow-Headers'] = 'Content-Type, X-Riot-Token';
  }
  return h;
}

function sendJson(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    ...corsHeaders(res)
  });
  res.end(body);
}

function readRequestBody(req) {
  return new Promise((resolve) => {
    const chunks = [];
    req.on('data', c => chunks.push(c));
    req.on('end', () => {
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')); }
      catch (_) { resolve({}); }
    });
  });
}

// Fonte única de verdade para o roteamento por plataforma (Match-V5 aceita americas/europe/asia/sea).
function getMatchHost(platform) {
  const p = String(platform || 'BR1').toUpperCase();
  if (['BR1', 'NA1', 'LA1', 'LA2'].includes(p)) return 'americas';
  if (['EUW1', 'EUN1', 'TR1', 'RU', 'ME1'].includes(p)) return 'europe';
  if (['OC1', 'PH2', 'SG2', 'TH2', 'TW2', 'VN2'].includes(p)) return 'sea';
  return 'asia';
}
// Account-V1 só tem americas/europe/asia: 'sea' cai em 'asia' (derivado da tabela acima, sem duplicar listas).
function getRegionalHost(platform) {
  const h = getMatchHost(platform);
  return h === 'sea' ? 'asia' : h;
}
const riotGet = (host, apiPath, key) => httpsJsonRequest({
  hostname: `${host}.api.riotgames.com`, port: 443, path: apiPath, method: 'GET',
  rejectUnauthorized: true, headers: { 'X-Riot-Token': key }
});

async function handle(req, res) {
  if (!ALLOWED_HOSTS.has(String(req.headers.host || '').toLowerCase())) {
    return sendJson(res, 403, { error: 'Host não permitido' });
  }
  // Bloqueia qualquer site externo (inclusive POST "simples" sem preflight).
  const origin = req.headers.origin;
  if (origin !== undefined) {
    if (!ALLOWED_ORIGINS.has(origin)) {
      return sendJson(res, 403, { error: 'Origin não permitida' });
    }
    res._corsOrigin = origin;
  } else if (req.method === 'POST') {
    // Todo POST feito por navegador carrega Origin; sem ele não é o HUD.
    return sendJson(res, 403, { error: 'POST exige Origin do HUD' });
  }

  if (req.method === 'OPTIONS') {
    res.writeHead(204, corsHeaders(res));
    return res.end();
  }

  const parsedUrl = new URL(req.url, `http://127.0.0.1:${PORT}`);
  const pathname = parsedUrl.pathname;

  // 1) Serve o HUD HTML principal em http://127.0.0.1:3007/
  if (req.method === 'GET' && (pathname === '/' || pathname === '/index.html')) {
    try {
      const html = fs.readFileSync(HTML_PATH, 'utf8');
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      return res.end(html);
    } catch (e) {
      return sendJson(res, 500, { error: 'HTML não encontrado: ' + HTML_PATH });
    }
  }

  // 1b) Scripts do HUD (pasta ./js ao lado do HTML; só nomes simples *.js) e Tailwind CSS Offline
  if (req.method === 'GET' && pathname === `/cache/offline_${CDRAGON_PATCH}/vendor/tailwindcss.js`) {
    if (fs.existsSync(OFFLINE_VENDOR_TW)) {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8', 'Cache-Control': 'public, max-age=604800' });
      return res.end(fs.readFileSync(OFFLINE_VENDOR_TW));
    }
    return sendJson(res, 404, { error: 'Tailwind offline não encontrado' });
  }

  if (req.method === 'GET' && /^\/js\/[A-Za-z0-9_\-]+\.js$/.test(pathname)) {
    try {
      const js = fs.readFileSync(path.join(__dirname, 'js', path.basename(pathname)), 'utf8');
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8', 'Cache-Control': 'no-cache' });
      return res.end(js);
    } catch (_) {
      return sendJson(res, 404, { error: 'Script não encontrado' });
    }
  }

  // 1c) Cache Offline Pré-Calculado (cache/oracle_precalc.json + relatório + recálculo sob demanda)
  if (req.method === 'GET' && pathname === '/api/precalc') {
    try {
      if (!fs.existsSync(PRECALC_PATH)) {
        return sendJson(res, 404, { error: 'Cache offline não encontrado. Execute: node precalcular_offline.js' });
      }
      const raw = fs.readFileSync(PRECALC_PATH);
      res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-cache',
        ...corsHeaders(res)
      });
      return res.end(raw);
    } catch (e) {
      return sendJson(res, 500, { error: 'Falha ao ler cache offline: ' + e.message });
    }
  }

  if (req.method === 'GET' && pathname === '/api/precalc/report') {
    try {
      if (!fs.existsSync(PRECALC_REPORT_PATH)) {
        return sendJson(res, 404, { error: 'Relatório não encontrado.' });
      }
      const md = fs.readFileSync(PRECALC_REPORT_PATH, 'utf8');
      res.writeHead(200, {
        'Content-Type': 'text/markdown; charset=utf-8',
        'Cache-Control': 'no-cache',
        ...corsHeaders(res)
      });
      return res.end(md);
    } catch (e) {
      return sendJson(res, 500, { error: e.message });
    }
  }

  if (req.method === 'POST' && pathname === '/api/precalc/run') {
    if (precalcChild) return sendJson(res, 200, { ok: true, status: 'already_running' });
    if (!fs.existsSync(PRECALC_SCRIPT)) {
      return sendJson(res, 404, { ok: false, error: 'precalcular_offline.js não encontrado na pasta do Oracle.' });
    }
    try {
      precalcChild = spawn(process.execPath, [PRECALC_SCRIPT], { cwd: __dirname, stdio: 'inherit' });
      precalcChild.on('exit', () => { precalcChild = null; });
      precalcChild.on('error', () => { precalcChild = null; });
      return sendJson(res, 202, { ok: true, status: 'started' });
    } catch (e) {
      precalcChild = null;
      return sendJson(res, 500, { ok: false, error: e.message });
    }
  }

  // 2) Status Geral (Bridge + Fase do Cliente LCU + Porta 2999 Ao Vivo)
  if (req.method === 'GET' && pathname === '/api/status') {
    let lcuConnected = false;
    let gameflowPhase = 'None';
    let live2999Active = false;

    try {
      const gf = await lcuRequest('GET', '/lol-gameflow/v1/gameflow-phase');
      if (gf.ok) {
        lcuConnected = true;
        gameflowPhase = gf.json || 'None';
      }
    } catch (_) {}

    try {
      const live = await httpsJsonRequest({ hostname: '127.0.0.1', port: 2999, path: '/liveclientdata/gamestats', method: 'GET' });
      if (live.ok) live2999Active = true;
    } catch (_) {}

    return sendJson(res, 200, {
      bridge: 'online',
      port: PORT,
      lcuConnected,
      gameflowPhase,
      live2999Active,
      precalcAvailable: fs.existsSync(PRECALC_PATH),
      precalcRunning: Boolean(precalcChild)
    });
  }

  // 3) Champion Select em Tempo Real via LCU (/lol-champ-select/v1/session)
  if (req.method === 'GET' && pathname === '/api/lcu/champ-select') {
    try {
      const cs = await lcuRequest('GET', '/lol-champ-select/v1/session');
      if (!cs.ok || !cs.json) {
        return sendJson(res, 200, { active: false, reason: 'NOT_IN_CHAMP_SELECT' });
      }
      const s = cs.json;
      const localCellId = s.localPlayerCellId;
      const myTeamRaw = s.myTeam || [];
      const theirTeamRaw = s.theirTeam || [];
      const me = myTeamRaw.find(p => p.cellId === localCellId) || myTeamRaw[0] || {};
      const mySide = me.team === 2 ? 'red' : 'blue';

      const extractBans = () => {
        const myBans = [];
        const theirBans = [];
        if (s.bans) {
          (s.bans.myTeamBans || []).forEach(id => { if (id > 0) myBans.push(id); });
          (s.bans.theirTeamBans || []).forEach(id => { if (id > 0) theirBans.push(id); });
        }
        if (myBans.length === 0 && theirBans.length === 0 && Array.isArray(s.actions)) {
          const myCells = new Set(myTeamRaw.map(p => p.cellId));
          s.actions.flat().forEach(act => {
            if (act && act.type === 'ban' && act.completed && act.championId > 0) {
              if (myCells.has(act.actorCellId)) myBans.push(act.championId);
              else theirBans.push(act.championId);
            }
          });
        }
        return { myBans: myBans.slice(0, 5), theirBans: theirBans.slice(0, 5) };
      };

      const enemySide = mySide === 'blue' ? 'red' : 'blue';
      const myCells = new Set(myTeamRaw.map(p => p.cellId));
      const theirCells = new Set(theirTeamRaw.map(p => p.cellId));

      const actionPicksByCell = {};
      const pickOrderByCell = {};
      const allPickTurns = [];
      let hasDraftOrder = false;
      if (Array.isArray(s.actions)) {
        let pickPhase = 0;
        let globalOrder = 0;
        let blueOrder = 0;
        let redOrder = 0;
        s.actions.forEach(group => {
          if (!Array.isArray(group)) return;
          const picksInGroup = group.filter(act => act && act.type === 'pick');
          if (!picksInGroup.length) return;
          pickPhase++;
          picksInGroup.forEach(act => {
            hasDraftOrder = true;
            globalOrder++;
            const isAlly = myCells.has(act.actorCellId) ? true : (theirCells.has(act.actorCellId) ? false : Boolean(act.isAllyAction));
            const side = isAlly ? mySide : enemySide;
            const teamOrder = side === 'blue' ? (++blueOrder) : (++redOrder);
            const slotCode = (side === 'blue' ? 'B' : 'R') + teamOrder;
            const turnMeta = {
              cellId: act.actorCellId,
              side,
              teamOrder,
              globalOrder,
              pickPhase,
              slotCode,
              inProgress: Boolean(act.isInProgress),
              completed: Boolean(act.completed)
            };
            pickOrderByCell[act.actorCellId] = turnMeta;
            allPickTurns.push(turnMeta);
            if (act.championId > 0) {
              actionPicksByCell[act.actorCellId] = {
                championId: act.championId,
                completed: Boolean(act.completed)
              };
            }
          });
        });
      }

      const { myBans, theirBans } = extractBans();
      const formatSlot = (p, idx, side) => {
        const actPick = actionPicksByCell[p.cellId];
        const pMeta = pickOrderByCell[p.cellId] || null;
        const champId = p.championId || (actPick ? actPick.championId : 0) || p.championPickIntent || 0;
        const isLocked = Boolean((p.championId && p.championId > 0) || (actPick && actPick.completed));
        const rawPos = String(p.assignedPosition || '').toUpperCase();
        const inferredPos = rawPos || ((p.spell1Id === 11 || p.spell2Id === 11) ? 'JUNGLE' : '');
        return {
          cellId: p.cellId,
          championId: champId,
          locked: isLocked,
          isHover: Boolean(!isLocked && champId > 0),
          assignedPosition: inferredPos,
          spell1Id: p.spell1Id || 0, // 0 = desconhecido (o cliente não expõe spells inimigas)
          spell2Id: p.spell2Id || 0,
          isMe: p.cellId === localCellId,
          teamOrder: pMeta ? pMeta.teamOrder : (idx + 1),
          globalOrder: pMeta ? pMeta.globalOrder : null,
          pickPhase: pMeta ? pMeta.pickPhase : null,
          slotCode: pMeta ? pMeta.slotCode : ((side === 'blue' ? 'B' : 'R') + (idx + 1)),
          turnInProgress: Boolean(pMeta?.inProgress)
        };
      };

      const myFormatted = myTeamRaw.map((p, i) => formatSlot(p, i, mySide));
      const theirFormatted = theirTeamRaw.map((p, i) => formatSlot(p, i, enemySide));
      const myPickMeta = pickOrderByCell[localCellId] || null;
      const myRawPos = String(me.assignedPosition || '').toUpperCase();
      const myEffectivePos = myRawPos || ((me.spell1Id === 11 || me.spell2Id === 11) ? 'JUNGLE' : '');
      const enemiesAfterMyTurn = myPickMeta
        ? allPickTurns.filter(t => t.side !== mySide && t.pickPhase > myPickMeta.pickPhase).length
        : null;

      return sendJson(res, 200, {
        active: true,
        mySide,
        myAssignedPosition: myEffectivePos,
        hasDraftOrder,
        mySlotCode: myPickMeta ? myPickMeta.slotCode : null,
        myTeamPickOrder: myPickMeta ? myPickMeta.teamOrder : null,
        myGlobalPickOrder: myPickMeta ? myPickMeta.globalOrder : null,
        myTurnInProgress: Boolean(myPickMeta?.inProgress),
        enemiesAfterMyTurn,
        blueTeam: mySide === 'blue' ? myFormatted : theirFormatted,
        redTeam: mySide === 'red' ? myFormatted : theirFormatted,
        blueBans: mySide === 'blue' ? myBans : theirBans,
        redBans: mySide === 'red' ? myBans : theirBans,
        timerPhase: s.timer?.phase || ''
      });
    } catch (e) {
      return sendJson(res, 200, { active: false, reason: e.message || 'LCU_OFFLINE' });
    }
  }

  // 4) Exportar Página de Runas com Validação de Perks + Rollback Seguro (/lol-perks/v1/pages)
  if (req.method === 'POST' && pathname === '/api/lcu/push-runes') {
    const body = await readRequestBody(req);
    const keystoneId = Number(body.keystoneId || 8010);
    const champName = String(body.champName || 'Oracle');
    const preset = FULL_RUNE_PAGES[keystoneId] || FULL_RUNE_PAGES[8010];
    const pagePayload = {
      name: `${ORACLE_PAGE_PREFIX}${champName}`.slice(0, 25),
      primaryStyleId: preset.tree,
      subStyleId: preset.sub,
      // Osso Revestido (8473) só substitui a sub-runa de linha 2 da árvore Determinação secundária.
      // Presets com Determinação primária já trazem 8473 e não precisam de troca.
      selectedPerkIds: (body.hasBonePlating && preset.sub === 8400)
        ? preset.perks.map(id => (id === 8444 || id === 8429) ? 8473 : id)
        : [...preset.perks],
      current: true
    };
    const requestedPerks = pagePayload.selectedPerkIds.map(Number);
    const runeAdjustments = []; // slots trocados pelo auto-ajuste (preset desatualizado em relação ao patch)
    const isOraclePage = (pg) => {
      const n = String(pg.name || '');
      return pg.isEditable && (n.startsWith(ORACLE_PAGE_PREFIX) || LEGACY_PAGE_PREFIXES.some(pre => n.startsWith(pre)));
    };

    try {
      // Auto-ajusta slots caso o patch do cliente tenha substituído alguma sub-runa ou shard
      const stylesRes = await lcuRequest('GET', '/lol-perks/v1/styles');
      if (stylesRes.ok && Array.isArray(stylesRes.json)) {
        const pStyle = stylesRes.json.find(s => Number(s.id) === Number(pagePayload.primaryStyleId));
        const sStyle = stylesRes.json.find(s => Number(s.id) === Number(pagePayload.subStyleId));
        const pks = pagePayload.selectedPerkIds.map(Number);
        if (pStyle && Array.isArray(pStyle.slots)) {
          for (let i = 0; i < 4; i++) {
            const allowed = (pStyle.slots[i]?.perks || []).map(Number);
            if (allowed.length && !allowed.includes(pks[i])) pks[i] = allowed[0];
          }
          for (let k = 0; k < 3; k++) {
            const allowed = (pStyle.slots[4 + k]?.perks || []).map(Number);
            if (allowed.length && !allowed.includes(pks[6 + k])) pks[6 + k] = allowed[0];
          }
        }
        if (sStyle && Array.isArray(sStyle.slots)) {
          const rows = [1, 2, 3].map(idx => (sStyle.slots[idx]?.perks || []).map(Number)).filter(r => r.length > 0);
          if (rows.length >= 2) {
            let r1 = rows.findIndex(r => r.includes(pks[4]));
            let r2 = rows.findIndex(r => r.includes(pks[5]));
            if (r1 === -1) {
              r1 = r2 !== 0 ? 0 : 1;
              pks[4] = rows[r1][0];
            }
            if (r2 === -1 || r2 === r1) {
              r2 = r1 === 0 ? 1 : 0;
              pks[5] = rows[r2][0];
            }
          }
        }
        pagePayload.selectedPerkIds = pks;
        pks.forEach((id, i) => { if (id !== requestedPerks[i]) runeAdjustments.push({ slot: i, from: requestedPerks[i], to: id }); });
      }

      // Valida os IDs das runas contra a lista ativa do cliente antes de modificar qualquer página
      const perksRes = await lcuRequest('GET', '/lol-perks/v1/perks');
      if (perksRes.ok && Array.isArray(perksRes.json)) {
        const validIds = new Set(perksRes.json.map(pk => Number(pk.id)));
        const invalidIds = pagePayload.selectedPerkIds.filter(id => !validIds.has(Number(id)));
        if (invalidIds.length > 0) {
          return sendJson(res, 400, {
            ok: false,
            error: `IDs de runa inválidos/aposentados no patch atual do cliente: ${invalidIds.join(', ')}. Atualize FULL_RUNE_PAGES no lol_bridge.js.`
          });
        }
      }

      const pagesRes = await lcuRequest('GET', '/lol-perks/v1/pages');
      if (!pagesRes.ok || !Array.isArray(pagesRes.json)) {
        return sendJson(res, 400, { ok: false, error: 'Não foi possível ler páginas de runas no cliente do LoL.' });
      }

      const pages = pagesRes.json;
      const existingOracle = pages.find(isOraclePage);

      // Sem página Oracle: tenta criar direto, sem apagar nada.
      if (!existingOracle) {
        const directCreate = await lcuRequest('POST', '/lol-perks/v1/pages', pagePayload);
        if (directCreate.ok) {
          return sendJson(res, 200, { ok: true, pageName: pagePayload.name, keystoneId, replacedPage: null, adjusted: runeAdjustments });
        }
        // Só sacrifica uma página do jogador se a falha for MESMO por limite de páginas.
        // Na dúvida, não destrói nada e devolve o erro.
        const invRes = await lcuRequest('GET', '/lol-perks/v1/inventory').catch(() => null);
        const owned = Number(invRes && invRes.ok ? invRes.json?.ownedPageCount : NaN);
        const editableCount = pages.filter(p => p.isEditable).length;
        const detail = directCreate.json?.message || directCreate.text || `HTTP ${directCreate.status}`;
        const atLimit = (Number.isFinite(owned) && owned > 0 && editableCount >= owned)
          || /limit|max|full|too many/i.test(String(detail));
        if (!atLimit) {
          return sendJson(res, 400, {
            ok: false,
            error: `Cliente do LoL recusou criar a página (${detail}). Nenhuma página existente foi alterada.`
          });
        }
      }

      // Substitui a página Oracle anterior; ou, no limite de páginas, a página editável atual (com backup).
      const target = existingOracle || pages.find(p => p.current && p.isEditable) || pages.find(p => p.isEditable);
      if (!target) {
        return sendJson(res, 400, { ok: false, error: 'Nenhuma página de runas editável para substituir no cliente do LoL.' });
      }
      const backupPayload = {
        name: target.name,
        primaryStyleId: target.primaryStyleId,
        subStyleId: target.subStyleId,
        selectedPerkIds: target.selectedPerkIds,
        current: Boolean(target.current)
      };

      const del = await lcuRequest('DELETE', `/lol-perks/v1/pages/${target.id}`);
      if (!del.ok) {
        return sendJson(res, 400, {
          ok: false,
          error: `Não foi possível liberar espaço para a nova página (HTTP ${del.status}). Nenhuma página foi alterada.`
        });
      }

      const created = await lcuRequest('POST', '/lol-perks/v1/pages', pagePayload);
      if (!created.ok) {
        // Rollback automático para não perder a página anterior do jogador (volta com um ID novo)
        const restored = await lcuRequest('POST', '/lol-perks/v1/pages', backupPayload).catch(() => null);
        const detail = created.json?.message || created.text || `HTTP ${created.status}`;
        return sendJson(res, 400, {
          ok: false,
          error: restored && restored.ok
            ? `Cliente do LoL recusou salvar a página (${detail}). Sua página anterior foi restaurada.`
            : `Cliente do LoL recusou salvar a página (${detail}) e NÃO foi possível restaurar a página "${backupPayload.name}". Recrie-a manualmente.`
        });
      }

      return sendJson(res, 200, {
        ok: true,
        pageName: pagePayload.name,
        keystoneId,
        replacedPage: existingOracle ? null : target.name, // avisa o HUD quando uma página do jogador foi substituída
        adjusted: runeAdjustments
      });
    } catch (e) {
      if (e && e.message === 'LCU_OFFLINE') {
        return sendJson(res, 503, { ok: false, error: 'Cliente do LoL (LCU) não detectado aberto neste PC.' });
      }
      return sendJson(res, 502, { ok: false, error: `Falha ao falar com o cliente do LoL: ${e && e.message ? e.message : 'erro desconhecido'}` });
    }
  }

  // 5) Proxy Local para Live Client Data API (https://127.0.0.1:2999/liveclientdata/allgamedata) sem erro de SSL
  if (req.method === 'GET' && pathname === '/api/liveclient') {
    try {
      const live = await httpsJsonRequest({ hostname: '127.0.0.1', port: 2999, path: '/liveclientdata/allgamedata', method: 'GET' });
      if (!live.ok || !live.json) return sendJson(res, 404, { active: false, error: 'Nenhuma partida ativa na porta 2999.' });
      return sendJson(res, 200, { active: true, data: live.json });
    } catch (_) {
      return sendJson(res, 404, { active: false, error: 'Porta 2999 indisponível (partida ainda não iniciada).' });
    }
  }

  // 6) Pacote Offline Completo do Patch 16.24 (Catálogos, .bin.json, Campeões pt_br e Assets/Ícones)
  if (req.method === 'GET' && pathname === '/api/offline-bundle') {
    if (!fs.existsSync(OFFLINE_BUNDLE_PATH)) {
      return sendJson(res, 404, { error: 'Pacote offline 16.24 ainda não baixado. Execute: node precalcular_offline.js' });
    }
    try {
      const raw = fs.readFileSync(OFFLINE_BUNDLE_PATH);
      res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-cache',
        ...corsHeaders(res)
      });
      return res.end(raw);
    } catch (e) {
      return sendJson(res, 500, { error: 'Falha ao ler bundle offline: ' + e.message });
    }
  }

  if (req.method === 'GET' && pathname.startsWith('/api/cdragon/bin/')) {
    let decoded = '';
    try { decoded = decodeURIComponent(pathname.replace('/api/cdragon/bin/', '')); }
    catch (_) { return sendJson(res, 400, { error: 'ChampKey inválido' }); }
    const rawKey = decoded.replace(/[^a-zA-Z0-9]/g, '');
    if (!rawKey) return sendJson(res, 400, { error: 'ChampKey inválido' });

    const localBin = findCaseInsensitiveFile(OFFLINE_BINS_DIR, `${rawKey}.bin.json`);
    if (localBin) {
      try {
        const buf = fs.readFileSync(localBin);
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', ...corsHeaders(res) });
        return res.end(buf);
      } catch (_) {}
    }

    try {
      const lower = rawKey.toLowerCase();
      const bRes = await httpsJsonRequest({
        hostname: 'raw.communitydragon.org',
        port: 443,
        path: `/${CDRAGON_PATCH}/game/data/characters/${lower}/${lower}.bin.json`,
        method: 'GET',
        rejectUnauthorized: true
      });
      if (!bRes.ok || !bRes.text) return sendJson(res, bRes.status || 404, { error: `CDragon ${CDRAGON_PATCH} .bin não encontrado p/ ${rawKey}` });
      try { fs.writeFileSync(path.join(OFFLINE_BINS_DIR, `${rawKey}.bin.json`), bRes.text, 'utf8'); } catch (_) {}
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', ...corsHeaders(res) });
      return res.end(bRes.text);
    } catch (e) {
      return sendJson(res, 502, { error: e.message });
    }
  }

  if (req.method === 'GET' && pathname.startsWith('/api/cdragon/champ/')) {
    let decoded = '';
    try { decoded = decodeURIComponent(pathname.replace('/api/cdragon/champ/', '')); }
    catch (_) { return sendJson(res, 400, { error: 'Identificador inválido' }); }
    const rawKey = decoded.replace(/[^a-zA-Z0-9]/g, '');
    if (!rawKey) return sendJson(res, 400, { error: 'Identificador inválido' });

    const localChamp = findCaseInsensitiveFile(OFFLINE_CHAMPS_DIR, `${rawKey}.json`);
    if (localChamp) {
      try {
        const buf = fs.readFileSync(localChamp);
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', ...corsHeaders(res) });
        return res.end(buf);
      } catch (_) {}
    }

    try {
      const summary = await getCDragonSummary();
      const isNumeric = /^\d+$/.test(rawKey);
      const entry = isNumeric
        ? summary.find(c => String(c.id) === rawKey)
        : summary.find(c => c.alias && c.alias.toLowerCase() === rawKey.toLowerCase());
      const numId = isNumeric ? rawKey : (entry ? String(entry.id) : null);
      const saveName = (entry && entry.alias) ? entry.alias : rawKey;
      if (!numId) return sendJson(res, 404, { error: `Campeão ${rawKey} não localizado no CDragon ${CDRAGON_PATCH}` });

      const existingByAlias = findCaseInsensitiveFile(OFFLINE_CHAMPS_DIR, `${saveName}.json`);
      if (existingByAlias) {
        const buf = fs.readFileSync(existingByAlias);
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', ...corsHeaders(res) });
        return res.end(buf);
      }

      const cRes = await httpsJsonRequest({
        hostname: 'raw.communitydragon.org',
        port: 443,
        path: `/${CDRAGON_PATCH}/plugins/rcp-be-lol-game-data/global/pt_br/v1/champions/${numId}.json`,
        method: 'GET',
        rejectUnauthorized: true
      });
      if (!cRes.ok || !cRes.text) return sendJson(res, cRes.status || 404, { error: `CDragon ${CDRAGON_PATCH} champ JSON não encontrado p/ ${rawKey}` });
      try { fs.writeFileSync(path.join(OFFLINE_CHAMPS_DIR, `${saveName}.json`), cRes.text, 'utf8'); } catch (_) {}
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', ...corsHeaders(res) });
      return res.end(cRes.text);
    } catch (e) {
      return sendJson(res, 502, { error: e.message });
    }
  }

  if (req.method === 'GET' && pathname.startsWith('/offline-cdn/')) {
    let relPath = '';
    try { relPath = decodeURIComponent(pathname.slice('/offline-cdn/'.length)); }
    catch (_) { return sendJson(res, 400, { error: 'Caminho inválido' }); }
    relPath = relPath.replace(/^\/+/, '');
    if (!relPath || relPath.includes('..') || !/\.(png|jpg|jpeg|webp|svg|json)$/i.test(relPath)) {
      return sendJson(res, 400, { error: 'Asset inválido' });
    }
    const targetFile = path.resolve(OFFLINE_ASSETS_DIR, relPath);
    const rootWithSep = path.resolve(OFFLINE_ASSETS_DIR) + path.sep;
    if (!targetFile.startsWith(rootWithSep)) {
      return sendJson(res, 403, { error: 'Acesso negado' });
    }

    const ext = path.extname(targetFile).toLowerCase();
    const mimeMap = {
      '.png': 'image/png',
      '.jpg': 'image/jpeg',
      '.jpeg': 'image/jpeg',
      '.webp': 'image/webp',
      '.svg': 'image/svg+xml',
      '.json': 'application/json; charset=utf-8'
    };
    const contentType = mimeMap[ext] || 'application/octet-stream';

    if (fs.existsSync(targetFile)) {
      try {
        const buf = fs.readFileSync(targetFile);
        res.writeHead(200, {
          'Content-Type': contentType,
          'Cache-Control': 'public, max-age=604800',
          ...corsHeaders(res)
        });
        return res.end(buf);
      } catch (_) {}
    }

    // Fallback sob demanda (baixa do CommunityDragon 16.24 e grava no disco local para ficar offline permanentemente)
    try {
      const candidateUrls = [];
      const splashMatch = relPath.match(/^img\/champion\/splash\/([A-Za-z0-9]+)_0\.jpg$/i);
      const squareMatch = relPath.match(/^img\/champion\/([A-Za-z0-9]+)\.png$/i);
      const perkMatch = relPath.match(/^img\/(perk-images\/.+)$/i);

      if (splashMatch) {
        const low = splashMatch[1].toLowerCase();
        candidateUrls.push(`https://raw.communitydragon.org/${CDRAGON_PATCH}/plugins/rcp-be-lol-game-data/global/default/assets/characters/${low}/skins/base/images/${low}_splash_centered_0.jpg`);
        candidateUrls.push(`https://raw.communitydragon.org/${CDRAGON_PATCH}/plugins/rcp-be-lol-game-data/global/default/assets/characters/${low}/skins/skin0/images/${low}_splash_centered_0.jpg`);
        candidateUrls.push(`https://ddragon.leagueoflegends.com/cdn/img/champion/splash/${splashMatch[1]}_0.jpg`);
      } else if (squareMatch) {
        const summary = await getCDragonSummary();
        const entry = summary.find(c => c.alias && c.alias.toLowerCase() === squareMatch[1].toLowerCase());
        if (entry && entry.id) {
          candidateUrls.push(`https://raw.communitydragon.org/${CDRAGON_PATCH}/plugins/rcp-be-lol-game-data/global/default/v1/champion-icons/${entry.id}.png`);
        }
        candidateUrls.push(`https://ddragon.leagueoflegends.com/cdn/16.24.1/${relPath}`);
      } else if (perkMatch) {
        candidateUrls.push(`https://raw.communitydragon.org/${CDRAGON_PATCH}/plugins/rcp-be-lol-game-data/global/default/v1/${perkMatch[1].toLowerCase()}`);
        candidateUrls.push(`https://ddragon.leagueoflegends.com/cdn/img/${perkMatch[1]}`);
      } else {
        candidateUrls.push(`https://ddragon.leagueoflegends.com/cdn/16.24.1/${relPath}`);
      }

      for (const u of candidateUrls) {
        try {
          const dl = await httpsDownloadBuffer(u);
          if (dl.ok && dl.buffer && dl.buffer.length > 64) {
            fs.mkdirSync(path.dirname(targetFile), { recursive: true });
            fs.writeFileSync(targetFile, dl.buffer);
            res.writeHead(200, {
              'Content-Type': contentType,
              'Cache-Control': 'public, max-age=604800',
              ...corsHeaders(res)
            });
            return res.end(dl.buffer);
          }
        } catch (_) {}
      }
    } catch (_) {}

    return sendJson(res, 404, { error: `Asset offline não encontrado: ${relPath}` });
  }

  // 7) Análise: lista as últimas partidas de um Riot ID (Account-V1 + Match-V5)
  if (req.method === 'GET' && pathname === '/api/riot-matches') {
    const platform = (parsedUrl.searchParams.get('platform') || 'BR1').toUpperCase();
    const gameName = parsedUrl.searchParams.get('gameName') || '';
    const tagLine = parsedUrl.searchParams.get('tagLine') || '';
    const count = Math.min(10, Math.max(1, Number(parsedUrl.searchParams.get('count')) || 10));
    const apiKey = req.headers['x-riot-token'] || '';
    if (!gameName || !tagLine || !apiKey) return sendJson(res, 400, { error: 'Informe nome, tag e RGAPI Key.' });
    try {
      const acc = await riotGet(getRegionalHost(platform), `/riot/account/v1/accounts/by-riot-id/${encodeURIComponent(gameName)}/${encodeURIComponent(tagLine)}`, apiKey);
      if (!acc.ok || !acc.json?.puuid) return sendJson(res, acc.status || 400, { error: `Account-V1 HTTP ${acc.status}: verifique Riot ID e RGAPI Key (keys de dev expiram em 24h).` });
      const puuid = acc.json.puuid, host = getMatchHost(platform);
      const ids = await riotGet(host, `/lol/match/v5/matches/by-puuid/${encodeURIComponent(puuid)}/ids?start=0&count=${count}`, apiKey);
      if (!ids.ok || !Array.isArray(ids.json)) return sendJson(res, ids.status || 502, { error: `Match-V5 HTTP ${ids.status}` });
      const matches = [];
      for (const id of ids.json) { // sequencial: respeita o rate limit da key de desenvolvimento
        const m = await riotGet(host, `/lol/match/v5/matches/${id}`, apiKey);
        const me = m.ok && m.json?.info?.participants?.find(x => x.puuid === puuid);
        if (!me) continue;
        matches.push({
          matchId: id, champion: me.championName, win: me.win, kills: me.kills, deaths: me.deaths, assists: me.assists,
          role: me.teamPosition, queueId: m.json.info.queueId, durationSec: m.json.info.gameDuration,
          gameCreation: m.json.info.gameCreation, side: me.teamId === 100 ? 'blue' : 'red'
        });
      }
      return sendJson(res, 200, { puuid, matches });
    } catch (e) { return sendJson(res, 502, { error: e.message }); }
  }

  // 8) Análise: timeline de uma partida (minuto a minuto)
  if (req.method === 'GET' && pathname === '/api/riot-timeline') {
    const platform = (parsedUrl.searchParams.get('platform') || 'BR1').toUpperCase();
    const matchId = String(parsedUrl.searchParams.get('matchId') || '').replace(/[^A-Za-z0-9_]/g, '');
    const apiKey = req.headers['x-riot-token'] || '';
    if (!matchId || !apiKey) return sendJson(res, 400, { error: 'Informe matchId e RGAPI Key.' });
    try {
      const t = await riotGet(getMatchHost(platform), `/lol/match/v5/matches/${matchId}/timeline`, apiKey);
      if (!t.ok || !t.json) return sendJson(res, t.status || 502, { error: `Timeline HTTP ${t.status}` });
      return sendJson(res, 200, t.json);
    } catch (e) { return sendJson(res, 502, { error: e.message }); }
  }

  return sendJson(res, 404, { error: 'Rota não encontrada' });
}

const server = http.createServer(async (req, res) => {
  try {
    await handle(req, res);
  } catch (e) {
    if (!res.headersSent) {
      try { sendJson(res, 500, { error: e && e.message ? e.message : 'Erro interno' }); }
      catch (_) { try { res.end(); } catch (__) {} }
    } else {
      try { res.end(); } catch (_) {}
    }
  }
});

server.on('error', (err) => {
  if (err && err.code === 'EADDRINUSE') {
    console.error(`[ERRO] A porta ${PORT} já está em uso. Feche a outra instância do Oracle ou use ORACLE_PORT.`);
  } else {
    console.error('[ERRO] Servidor:', err);
  }
  process.exit(1);
});

process.on('unhandledRejection', (e) => console.error('[WARN] unhandledRejection:', e));
process.on('uncaughtException', (e) => console.error('[WARN] uncaughtException:', e));

// Encerra de verdade ao fechar a janela (SIGHUP), Ctrl+C (SIGINT), Ctrl+Break (SIGBREAK) ou kill (SIGTERM).
let _shuttingDown = false;
function shutdown(sig) {
  if (_shuttingDown) return;
  _shuttingDown = true;
  console.log(`\n[Oracle] Encerrando (${sig})...`);
  try { if (precalcChild) precalcChild.kill(); } catch (_) {}
  try { server.close(); } catch (_) {}
  try { server.closeAllConnections && server.closeAllConnections(); } catch (_) {}
  setTimeout(() => process.exit(0), 300).unref();
}
['SIGHUP', 'SIGINT', 'SIGBREAK', 'SIGTERM'].forEach(sig => { try { process.on(sig, () => shutdown(sig)); } catch (_) {} });

server.listen(PORT, '127.0.0.1', () => {
  console.log('====================================================================');
  console.log(` LoL Live Draft Oracle Bridge ONLINE em http://127.0.0.1:${PORT}`);
  console.log(' >> Deixe esta janela ABERTA enquanto usa o Oracle.');
  console.log(' >> Para ENCERRAR: feche esta janela (ou Ctrl+C). A porta é liberada na hora.');
  console.log(' - LCU Auto-Detect (Champion Select + Exportar Runas 1-Clique)');
  console.log(' - Live Client 2999 Proxy (Sem erro de Certificado SSL)');
  console.log(` - CommunityDragon ${CDRAGON_PATCH} Offline Data & Assets: ${fs.existsSync(OFFLINE_BUNDLE_PATH) ? `ATIVO (cache/offline_${CDRAGON_PATCH})` : 'AUSENTE (rode: node precalcular_offline.js)'}`);
  console.log(` - Cache Offline Pré-Calculado: ${fs.existsSync(PRECALC_PATH) ? 'ATIVO (cache/oracle_precalc.json)' : 'AUSENTE (rode: node precalcular_offline.js)'}`);
  console.log('====================================================================');
  // Abre o navegador a partir deste mesmo processo (visível nesta janela), só se o .bat pediu.
  if (process.env.ORACLE_OPEN_BROWSER === '1' && process.platform === 'win32') {
    console.log(`[Oracle] Abrindo o navegador em http://127.0.0.1:${PORT} ...`);
    exec(`start "" "http://127.0.0.1:${PORT}"`, (err) => { if (err) console.log('[Oracle] Não consegui abrir o navegador. Abra o endereço acima manualmente.'); });
  }
});