// lux-soundcraft v0.1 — own thing.
// Container serves the mockup mixer HTML and the scripts API from one origin.
// Display worker just points a board slot at this; nothing here depends on it.
//
// Safety rails (Phase A, from scope):
//  - token-gated API (board token, rotatable in add-on options)
//  - master + per-channel ceilings, clamped server-side
//  - commands expire sub-second; never replayed on reconnect
//  - audit log of every script call
//  - boot/reconnect is read-only sync; writes only on explicit script call
//  - failure leaves the mixer exactly as it was
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { WebSocketServer } = require('ws');

// ---------- config: HA add-on options (/data/options.json) or env ----------
function loadOptions() {
  let o = {};
  for (const p of ['/data/options.json', path.join(__dirname, 'options.json')]) {
    try { o = JSON.parse(fs.readFileSync(p, 'utf8')); break; } catch {}
  }
  const env = process.env;
  return {
    port: +(env.PORT || o.port || 8796),
    mixerIp: (env.MIXER_IP || o.mixer_ip || '').trim().replace(/^(wss?|https?):\/\//, '').replace(/\/$/, ''),
    token: env.BOARD_TOKEN || o.board_token || '',
    channelCount: +(env.CHANNEL_COUNT || o.channel_count || 16),
    channelNames: (env.CHANNEL_NAMES ? env.CHANNEL_NAMES.split(',') : o.channel_names) || [],
    masterCeiling: +(env.MASTER_CEILING || o.master_ceiling || 0.8),
    channelCeiling: +(env.CHANNEL_CEILING || o.channel_ceiling || 0.85),
    sim: env.MIXER_MODE === 'sim' || o.simulated === true || !(env.MIXER_IP || o.mixer_ip),
    boardUrl: env.BOARD_URL || o.board_url || '',
    dataDir: env.DATA_DIR || (fs.existsSync('/data') ? '/data' : path.join(__dirname, 'data')),
  };
}
const cfg = loadOptions();
fs.mkdirSync(cfg.dataDir, { recursive: true });
const auditPath = path.join(cfg.dataDir, 'audit.jsonl');
function audit(entry) {
  const line = JSON.stringify({ ts: new Date().toISOString(), ...entry });
  fs.appendFile(auditPath, line + '\n', () => {});
  console.log('[audit]', line);
}

// ---------- state (last-good cache; mixer broadcast is truth) ----------
const state = {
  version: '0.2.0',
  mode: cfg.sim ? 'simulated' : 'mixer',
  connected: false,
  mixerIp: cfg.mixerIp || null,
  master: { level: 0, ceiling: cfg.masterCeiling },
  muteAll: false,
  show: null,
  snapshot: null,
  boardUrl: cfg.boardUrl || null,
  channels: Array.from({ length: cfg.channelCount }, (_, i) => ({
    n: i + 1,
    name: (cfg.channelNames[i] || '').trim() || `Ch ${i + 1}`,
    level: 0, mute: false, ceiling: cfg.channelCeiling, meter: 0,
  })),
  lastAction: null,
  updatedAt: new Date().toISOString(),
};
function touch(action) {
  state.updatedAt = new Date().toISOString();
  if (action) state.lastAction = action;
  broadcast();
}

// ---------- mixer link ----------
let mixer = null; // SoundcraftUI instance in real mode
async function connectMixer() {
  if (cfg.sim) {
    state.connected = true;
    // gentle simulated levels so meters/faders have something to show
    state.channels.forEach((c, i) => { c.level = i < 4 ? 0.55 : 0; c.mute = i >= 4; });
    state.master.level = 0.6;
    const simNames = ['PULPIT','CANTOR','ALTAR','HAND HELD','PRIEST','DEACON','CH 7','CHOIR'];
    state.channels.forEach((c, i) => { if (simNames[i] && /^Ch /.test(c.name)) c.name = simNames[i]; });
    state.show = 'Default'; state.snapshot = 'SundayMass';
    touch('simulated mixer ready');
    return;
  }
  const { SoundcraftUI } = require('soundcraft-ui-connection');
  mixer = new SoundcraftUI({ targetIP: cfg.mixerIp, webSocketCtor: require('ws') });
  mixer.status$.subscribe(ev => {
    const was = state.connected;
    state.connected = String(ev.type).toLowerCase() === 'open';
    console.log(`[mixer] status=${ev.type} ip=${cfg.mixerIp}`);
    if (state.connected && !was) audit({ event: 'mixer-connected', ip: cfg.mixerIp });
    if (!state.connected && was) audit({ event: 'mixer-disconnected' });
    touch();
  });
  // read-back: controls reflect mixer-broadcast state, not local optimism
  state.channels.forEach(c => {
    const ch = mixer.master.input(c.n);
    ch.faderLevel$.subscribe(v => { if (typeof v === 'number') { c.level = v; touch(); } });
    ch.mute$.subscribe(v => { c.mute = !!v; touch(); });
    ch.name$.subscribe(v => { if (v) { c.name = v; touch(); } });
  });
  mixer.master.faderLevel$.subscribe(v => { if (typeof v === 'number') { state.master.level = v; touch(); } });
  mixer.shows.currentShow$.subscribe(v => { if (v) { state.show = v; touch(); } });
  mixer.shows.currentSnapshot$.subscribe(v => { if (v) { state.snapshot = v; touch(); } });
  mixer.muteGroup('all').state$.subscribe(v => { state.muteAll = !!v; touch(); });
  // Single-flight connect with timeout + retry. The mixer is normally OFF
  // (powered only when about to be used), so a failed attempt is routine:
  // log it plainly, wait, try again. Read-only resync; never replay commands.
  let first = true;
  const attempt = async () => {
    if (state.connected) return;
    console.log(`[mixer] connecting to ${cfg.mixerIp} ...`);
    try {
      const p = first ? mixer.connect() : mixer.reconnect();
      first = false;
      await Promise.race([p, new Promise((_, rej) =>
        setTimeout(() => rej(new Error('connect timeout 8s')), 8000))]);
      console.log(`[mixer] connected to ${cfg.mixerIp}`);
    } catch (e) {
      console.error(`[mixer] connect to ${cfg.mixerIp} failed: ${e.message} (mixer off? retry in 10s)`);
    }
    if (!state.connected) setTimeout(attempt, 10000);
  };
  attempt();
}

// ---------- scripts layer (the stable abstraction) ----------
const clamp = (v, max) => Math.max(0, Math.min(max, +v || 0));
const scripts = {
  set_level({ channel, level }) {
    const c = state.channels[channel - 1];
    if (!c) throw new Error(`no channel ${channel}`);
    const applied = clamp(level, c.ceiling);
    if (mixer) mixer.master.input(c.n).setFaderLevel(applied); else c.level = applied;
    return { channel: c.n, requested: +level, applied, clamped: applied !== +level };
  },
  mute_channel({ channel, mute }) {
    const c = state.channels[channel - 1];
    if (!c) throw new Error(`no channel ${channel}`);
    if (mixer) mixer.master.input(c.n).setMute(!!mute); else c.mute = !!mute;
    return { channel: c.n, mute: !!mute };
  },
  set_master({ level }) {
    const applied = clamp(level, state.master.ceiling);
    if (mixer) mixer.master.setFaderLevel(applied); else state.master.level = applied;
    return { requested: +level, applied, clamped: applied !== +level };
  },
  recall_snapshot({ show, snapshot }) {
    const sh = show || state.show || 'Default';
    const sn = snapshot || 'SundayMass';
    if (mixer) mixer.shows.loadSnapshot(sh, sn);
    else state.snapshot = sn;
    return { show: sh, snapshot: sn };
  },
  mute_all({ mute }) {
    if (mixer) { if (mute) mixer.muteGroup('all').mute(); else mixer.muteGroup('all').unmute(); }
    else state.muteAll = !!mute;
    return { muteAll: !!mute };
  },
};

// ---------- http ----------
const clients = new Set();
function broadcast() {
  const msg = JSON.stringify({ type: 'state', state: publicState() });
  for (const ws of clients) if (ws.readyState === 1) ws.send(msg);
}
function publicState() { return state; }
function authed(req, url) {
  if (!cfg.token) return false; // fail closed: no token configured, no API
  const given = (req.headers.authorization || '').replace(/^Bearer /, '') || url.searchParams.get('token') || '';
  const a = Buffer.from(given), b = Buffer.from(cfg.token);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
const indexHtml = () => fs.readFileSync(path.join(__dirname, 'public', 'index.html'));
const panelHtml = () => fs.readFileSync(path.join(__dirname, 'public', 'panel.html'));

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  const json = (code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(obj)); };
  if (url.pathname === '/health') return json(200, { ok: true, version: state.version, mode: state.mode, connected: state.connected });
  if (url.pathname === '/' || url.pathname === '/index.html') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); return res.end(indexHtml());
  }
  if (url.pathname === '/panel' || url.pathname === '/panel.html') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); return res.end(panelHtml());
  }
  if (!url.pathname.startsWith('/api/')) return json(404, { error: 'not found' });
  if (!authed(req, url)) return json(401, { error: 'unauthorized' });
  if (url.pathname === '/api/state' && req.method === 'GET') return json(200, publicState());
  if (url.pathname === '/api/audit' && req.method === 'GET') {
    let lines = [];
    try { lines = fs.readFileSync(auditPath, 'utf8').trim().split('\n').slice(-100); } catch {}
    return json(200, { entries: lines.filter(Boolean).map(l => JSON.parse(l)) });
  }
  const m = url.pathname.match(/^\/api\/scripts\/([a-z_]+)$/);
  if (m && req.method === 'POST') {
    if (!scripts[m[1]]) return json(404, { error: `unknown script ${m[1]}` });
    let body = '';
    req.on('data', d => { body += d; if (body.length > 8192) req.destroy(); });
    req.on('end', () => {
      let args = {};
      try { args = JSON.parse(body || '{}'); } catch { return json(400, { error: 'bad json' }); }
      // command expiry: stale commands are refused, never replayed
      if (args.issuedAt && Date.now() - args.issuedAt > 1000)
        return json(409, { error: 'command expired' });
      if (!state.connected) return json(503, { error: 'mixer not connected' });
      try {
        const result = scripts[m[1]](args);
        audit({ script: m[1], args: { ...args, issuedAt: undefined }, result, source: req.socket.remoteAddress });
        touch(`${m[1]} ${JSON.stringify(result)}`);
        return json(200, { ok: true, result });
      } catch (e) { return json(400, { error: e.message }); }
    });
    return;
  }
  return json(404, { error: 'not found' });
});

const wss = new WebSocketServer({ noServer: true });
server.on('upgrade', (req, socket, head) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname !== '/ws' || !authed(req, url)) { socket.destroy(); return; }
  wss.handleUpgrade(req, socket, head, ws => {
    clients.add(ws);
    ws.send(JSON.stringify({ type: 'state', state: publicState() }));
    ws.on('close', () => clients.delete(ws));
  });
});

// simulated meters
if (cfg.sim) setInterval(() => {
  let changed = false;
  for (const c of state.channels) {
    const target = (!c.mute && !state.muteAll) ? c.level * state.master.level * (0.5 + Math.random() * 0.5) : 0;
    if (Math.abs(target - c.meter) > 0.02) { c.meter = +target.toFixed(3); changed = true; }
  }
  if (changed) broadcast();
}, 250);

server.listen(cfg.port, () => {
  console.log(`lux-soundcraft v0.2.0 on :${cfg.port} mode=${state.mode} mixer=${cfg.mixerIp || '(none)'} token=${cfg.token ? 'set' : 'NOT SET (API closed)'}`);
  connectMixer().catch(e => console.error(e));
});
