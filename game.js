/* =========================================================================
   game.js — 1905: Shadow Over British India
   Strategic map renderer, turn pipeline, tactical arena, butler, saves.
   All visuals are procedural Canvas/SVG — zero external assets, zero broken
   links, fully offline-capable.
   ========================================================================= */
(function () {
'use strict';

/* ============================== utilities ============================== */
const $ = (id) => document.getElementById(id);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const rand = (a, b) => a + Math.random() * (b - a);
const randi = (a, b) => Math.floor(rand(a, b + 1));
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const dist2 = (ax, ay, bx, by) => { const dx = ax - bx, dy = ay - by; return dx * dx + dy * dy; };
const isTouch = window.matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;

const MONTHS = ['January','February','March','April','May','June','July','August','September','October','November','December'];
const CAMPAIGN_START = new Date(1905, 5, 4); // 4 June 1905 — the Partition of Bengal era
function dateLabel(dayIndex) {
  const d = new Date(CAMPAIGN_START.getTime());
  d.setDate(d.getDate() + dayIndex);
  return d.getDate() + ' ' + MONTHS[d.getMonth()] + ' ' + d.getFullYear();
}
function isMonsoon(dayIndex) {
  const d = new Date(CAMPAIGN_START.getTime());
  d.setDate(d.getDate() + dayIndex);
  return d.getMonth() >= 5 && d.getMonth() <= 8; // Jun–Sep
}

/* ============================== world data ============================== */
const CITIES = {
  calcutta: { name: 'Calcutta', x: 0.775, y: 0.545, blurb: 'Capital of the Raj. Mint, mills, and a hundred thousand eyes.' },
  bombay:   { name: 'Bombay',   x: 0.295, y: 0.615, blurb: 'Island city of docks, cotton and secret societies.' },
  delhi:    { name: 'Delhi',    x: 0.425, y: 0.285, blurb: 'The old crown city. Ridge, fort and whispering janpies.' },
  lahore:   { name: 'Lahore',   x: 0.300, y: 0.215, blurb: 'Gateway of the Punjab, gates of amber and gunpowder.' },
  madras:   { name: 'Madras',   x: 0.520, y: 0.865, blurb: 'Coromandel coast. Presidencies\' quiet southern flank.' },
  karachi:  { name: 'Karachi',  x: 0.175, y: 0.345, blurb: 'Port of the west. Every conspiracy docks here.' },
  kanpur:   { name: 'Kanpur',   x: 0.545, y: 0.385, blurb: 'Railway workshops and the heartbeat of industry.' },
  lucknow:  { name: 'Lucknow',  x: 0.605, y: 0.330, blurb: 'City of nawabs, ustadis and memory.' }
};
const CITY_IDS = Object.keys(CITIES);

/* Stylized India outline (normalized 0..1 map space) */
const INDIA = [
  [0.36,0.055],[0.44,0.09],[0.50,0.14],[0.53,0.20],[0.48,0.24],[0.50,0.30],
  [0.55,0.335],[0.62,0.315],[0.68,0.37],[0.74,0.43],[0.80,0.49],[0.845,0.575],
  [0.80,0.615],[0.745,0.595],[0.70,0.655],[0.645,0.735],[0.585,0.83],[0.525,0.915],
  [0.475,0.86],[0.44,0.76],[0.385,0.665],[0.325,0.585],[0.265,0.505],[0.205,0.445],
  [0.145,0.385],[0.10,0.30],[0.155,0.255],[0.215,0.275],[0.255,0.215],[0.30,0.135]
];
const ROUTES = [
  ['karachi','lahore','delhi','lucknow','calcutta'],
  ['bombay','delhi'],
  ['bombay','madras'],
  ['delhi','lahore'],
  ['calcutta','kanpur','delhi']
];

const PRESETS = {
  shadow: {
    name: '', identity: 'Anonymous Commoner',
    powers: 'Smoke-Walking: I dissolve into chimney-smoke and reform anywhere in the city I have walked before. Limit: only between dusk and dawn, and smoke cannot carry my weapon — violence must be personal.'
  },
  industrialist: {
    name: '', identity: 'Shadow Industrialist',
    powers: 'Iron Command: any machine I have paid for — loom, locomotive, crane — answers my touch. Limit: the Raj owns the biggest machines, so my command fails near their heavy guns.'
  },
  mystic: {
    name: '', identity: 'Wandering Mystic',
    powers: 'Ash-Fire Aura: I can raise a wall of blessed fire and bend fear into courage. Limit: every flame I summon burns one of my own memories; lose too many and I forget my name.'
  },
  officer: {
    name: '', identity: 'Rogue Officer',
    powers: 'Ghost Drill: I move with the discipline of the 62nd — double-time, perfect volleys, and I never break formation. Limit: I cannot abandon the code of the officer; I must warn innocents before I strike.'
  }
};

const WELCOME_HEADLINE = 'PARTITION STIRS BENGAL — "THE EMPIRE IS INDOMITABLE," SAYS VICEROY';
const WELCOME_BODY = 'The division of Bengal proceeds amid protest and torchlight. In the shadows of Calcutta\'s million windows, however, something older than the Raj has begun to stir. The Imperial Gazette takes no notice. The CID, as always, is already worried.';

/* ============================== state ============================== */
let state = null;
let busy = false;

function newState(charCfg) {
  const control = {};
  CITY_IDS.forEach((c) => { control[c] = 12; });
  control[charCfg.city] = 30;
  return {
    version: 1,
    char: { name: charCfg.name, city: charCfg.city, identity: charCfg.identity, powers: charCfg.powers },
    dayIndex: 0,
    heat: 8,
    myth: 5,
    treasury: 1500,
    control,
    pendingChains: [],
    log: [],
    lastHeadline: WELCOME_HEADLINE,
    stats: { raidsWon: 0, raidsLost: 0, battlesWon: 0, battlesLost: 0 }
  };
}

function normalizeLoadedState(raw) {
  if (!raw || typeof raw !== 'object' || !raw.char || typeof raw.char !== 'object') return null;
  const city = CITY_IDS.includes(raw.char.city) ? raw.char.city : 'calcutta';
  const control = {};
  CITY_IDS.forEach((id) => {
    const value = raw.control && raw.control[id];
    control[id] = Number.isFinite(Number(value)) ? clamp(Number(value), 0, 100) : 12;
  });
  control[city] = raw.control && Number.isFinite(Number(raw.control[city]))
    ? clamp(Number(raw.control[city]), 0, 100) : 30;
  const stats = raw.stats && typeof raw.stats === 'object' ? raw.stats : {};
  return {
    version: 1,
    char: {
      name: String(raw.char.name || 'The Nameless Shadow').slice(0, 28),
      city,
      identity: String(raw.char.identity || 'Anonymous Commoner').slice(0, 100),
      powers: String(raw.char.powers || '').slice(0, 600)
    },
    dayIndex: Math.max(0, Math.floor(Number(raw.dayIndex) || 0)),
    heat: clamp(Number(raw.heat) || 0, 0, 100),
    myth: clamp(Number(raw.myth) || 0, 0, 100),
    treasury: Number.isFinite(Number(raw.treasury)) ? Number(raw.treasury) : 1500,
    control,
    pendingChains: Array.isArray(raw.pendingChains) ? raw.pendingChains.filter((c) => c && typeof c.text === 'string') : [],
    log: Array.isArray(raw.log) ? raw.log.filter((e) => e && typeof e.text === 'string').slice(-220) : [],
    lastHeadline: typeof raw.lastHeadline === 'string' ? raw.lastHeadline.slice(0, 140) : WELCOME_HEADLINE,
    stats: {
      raidsWon: Math.max(0, Number(stats.raidsWon) || 0),
      raidsLost: Math.max(0, Number(stats.raidsLost) || 0),
      battlesWon: Math.max(0, Number(stats.battlesWon) || 0),
      battlesLost: Math.max(0, Number(stats.battlesLost) || 0)
    }
  };
}

function pushLog(kind, text) {
  state.log.push({ kind, text, date: dateLabel(state.dayIndex) });
  if (state.log.length > 220) state.log.splice(0, state.log.length - 220);
  renderLogEntry({ kind, text, date: dateLabel(state.dayIndex) });
}

/* ============================== saves ============================== */
const SAVE_KEYS = ['osi_slot_1', 'osi_slot_2', 'osi_slot_3'];
function saveToSlot(slot) {
  if (!state) return false;
  try {
    localStorage.setItem(SAVE_KEYS[slot - 1], JSON.stringify({ savedAt: Date.now(), state }));
    return true;
  } catch (e) { return false; }
}
function loadSlot(slot) {
  try {
    const raw = localStorage.getItem(SAVE_KEYS[slot - 1]);
    if (!raw) return null;
    const j = JSON.parse(raw);
    if (!j || !j.state) return null;
    const normalized = normalizeLoadedState(j.state);
    return normalized ? { savedAt: Number(j.savedAt) || 0, state: normalized } : null;
  } catch (e) { return null; }
}
function deleteSlot(slot) { try { localStorage.removeItem(SAVE_KEYS[slot - 1]); } catch (e) {} }
function encodeSave(obj) {
  return btoa(unescape(encodeURIComponent(JSON.stringify(obj))));
}
function decodeSave(code) {
  return JSON.parse(decodeURIComponent(escape(atob(code.trim()))));
}

/* ============================== HUD ============================== */
function updateHUD() {
  if (!state) return;
  $('hud-date').textContent = '📅 ' + dateLabel(state.dayIndex);
  $('hud-city').textContent = '🏰 ' + CITIES[state.char.city].name;
  $('hud-treasury').textContent = '₹' + Math.round(state.treasury).toLocaleString('en-IN');
  let provChip = $('hud-prov');
  if (!provChip) {
    provChip = document.createElement('span');
    provChip.id = 'hud-prov';
    provChip.className = 'hud-chip';
    provChip.title = 'Provinces leaning to your shadow (control ≥ 50)';
    $('hud-date').parentNode.insertBefore(provChip, $('hud-date').nextSibling);
  }
  const leaning = CITY_IDS.filter((c) => state.control[c] >= 50).length;
  provChip.textContent = '🚩 ' + leaning + '/' + CITY_IDS.length;
  $('meter-heat').style.width = state.heat + '%';
  $('meter-myth').style.width = state.myth + '%';
  $('meter-heat-val').textContent = Math.round(state.heat);
  $('meter-myth-val').textContent = Math.round(state.myth);
  $('btn-mute').textContent = (window.AudioEngine && AudioEngine.muted) ? '🔇' : '🔊';
}

function renderLogEntry(e) {
  const list = $('log-list');
  if (!list) return;
  const div = document.createElement('div');
  div.className = 'entry ' + (e.kind || 'system');
  div.innerHTML = '<span class="when">' + e.date + '</span>' + escapeHtml(e.text);
  list.appendChild(div);
  while (list.children.length > 60) list.removeChild(list.firstChild);
  list.parentElement.scrollTop = list.parentElement.scrollHeight;
}
function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function renderFullLog() {
  const list = $('log-list');
  list.innerHTML = '';
  (state.log || []).slice(-40).forEach(renderLogEntry);
}

/* ============================== gazette & telegraph ============================== */
let typingTimer = null;
function showGazette(headline, sub, body, dateText) {
  const gaz = $('gazette');
  gaz.style.animation = 'none';
  void gaz.offsetWidth; // restart unfold animation
  gaz.style.animation = '';
  $('gaz-date').textContent = dateText || ('CALCUTTA, ' + dateLabel(state.dayIndex).toUpperCase());
  const h = $('gaz-headline');
  if (typingTimer) clearInterval(typingTimer);
  h.textContent = '';
  h.classList.add('typing');
  let i = 0;
  let soundTick = 0;
  typingTimer = setInterval(() => {
    i += 1 + (Math.random() < 0.3 ? 1 : 0);
    h.textContent = headline.slice(0, i);
    if (++soundTick % 3 === 0 && window.AudioEngine) AudioEngine.typewriter();
    if (i >= headline.length) {
      clearInterval(typingTimer); typingTimer = null;
      h.classList.remove('typing');
    }
  }, 24);
  $('gaz-sub').textContent = sub || '';
  $('gaz-body').textContent = body || '';
}
let tgTimer = null;
function showTelegraph(text) {
  const el = $('tg-text');
  if (tgTimer) clearInterval(tgTimer);
  el.classList.add('decoding');
  const glyphs = '▚▞░▒█/|—';
  let steps = 0;
  const maxSteps = 14;
  tgTimer = setInterval(() => {
    steps++;
    if (steps >= maxSteps) {
      clearInterval(tgTimer); tgTimer = null;
      el.classList.remove('decoding');
      el.textContent = text;
      if (window.AudioEngine) AudioEngine.telegraph(8);
      return;
    }
    let s = '';
    for (let i = 0; i < Math.min(text.length, 40); i++) s += text[i] === ' ' ? ' ' : pick(glyphs);
    el.textContent = s;
  }, 70);
}

/* ============================== MAP RENDERER ============================== */
const MapView = {
  canvas: null, ctx: null, W: 0, H: 0, dpr: 1,
  parchment: null, weather: [], trains: [], selected: null, hover: null,
  running: false, lastT: 0,

  init() {
    if (this.running) { this.resize(); return; } // already bound; avoid duplicate listeners
    this.canvas = $('map-canvas');
    this.ctx = this.canvas.getContext('2d');
    this.trains = [];
    ROUTES.forEach((route, ri) => {
      const n = ri < 2 ? 2 : 1;
      for (let i = 0; i < n; i++) {
        this.trains.push({ route, t: Math.random(), dir: Math.random() < 0.5 ? 1 : -1, speed: rand(0.018, 0.034), smoke: [] });
      }
    });
    this.resize();
    window.addEventListener('resize', () => this.resize());
    this.canvas.addEventListener('pointerdown', (e) => this.onClick(e));
    this.canvas.addEventListener('pointermove', (e) => this.onHover(e));
    this.running = true;
    this.lastT = performance.now();
    requestAnimationFrame((t) => this.frame(t));
  },

  resize() {
    const r = this.canvas.parentElement.getBoundingClientRect();
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    this.W = Math.max(200, r.width); this.H = Math.max(160, r.height);
    this.canvas.width = this.W * this.dpr; this.canvas.height = this.H * this.dpr;
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.buildParchment();
    this.initWeather();
  },

  /* Map space → pixel: keep aspect of normalized space, centered */
  toPx(nx, ny) {
    const s = Math.min(this.W, this.H) * 0.94;
    const ox = (this.W - s) / 2, oy = (this.H - s) / 2;
    return [ox + nx * s, oy + ny * s];
  },
  cityPx(id) { return this.toPx(CITIES[id].x, CITIES[id].y); },

  buildParchment() {
    const c = document.createElement('canvas');
    c.width = this.W; c.height = this.H;
    const g = c.getContext('2d');
    // sea
    const sea = g.createLinearGradient(0, 0, this.W, this.H);
    sea.addColorStop(0, '#16242c'); sea.addColorStop(1, '#0e1a21');
    g.fillStyle = sea; g.fillRect(0, 0, this.W, this.H);
    // faint graticule
    g.strokeStyle = 'rgba(120,160,170,0.10)'; g.lineWidth = 1;
    const s = Math.min(this.W, this.H) * 0.94;
    const ox = (this.W - s) / 2, oy = (this.H - s) / 2;
    for (let i = 0; i <= 8; i++) {
      g.beginPath(); g.moveTo(ox + (s / 8) * i, oy); g.lineTo(ox + (s / 8) * i, oy + s); g.stroke();
      g.beginPath(); g.moveTo(ox, oy + (s / 8) * i); g.lineTo(ox + s, oy + (s / 8) * i); g.stroke();
    }
    // India landmass — parchment
    g.beginPath();
    INDIA.forEach((p, i) => { const [x, y] = this.toPx(p[0], p[1]); i ? g.lineTo(x, y) : g.moveTo(x, y); });
    g.closePath();
    const land = g.createRadialGradient(this.W * 0.5, this.H * 0.45, s * 0.1, this.W * 0.5, this.H * 0.5, s * 0.75);
    land.addColorStop(0, '#e6d3a3'); land.addColorStop(0.7, '#d4ba82'); land.addColorStop(1, '#b99a5e');
    g.fillStyle = land; g.fill();
    g.strokeStyle = '#5c4519'; g.lineWidth = 2; g.stroke();
    // parchment speckle + stains (clipped to land)
    g.save(); g.clip();
    for (let i = 0; i < 900; i++) {
      g.fillStyle = 'rgba(90,60,20,' + rand(0.02, 0.09).toFixed(3) + ')';
      const x = rand(0, this.W), y = rand(0, this.H);
      g.fillRect(x, y, rand(0.6, 2.2), rand(0.6, 2.2));
    }
    for (let i = 0; i < 7; i++) {
      const x = rand(0, this.W), y = rand(0, this.H), r = rand(20, 70);
      const st = g.createRadialGradient(x, y, 0, x, y, r);
      st.addColorStop(0, 'rgba(120,80,25,0.10)'); st.addColorStop(1, 'rgba(120,80,25,0)');
      g.fillStyle = st; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
    }
    // mountain hatching in the north
    g.strokeStyle = 'rgba(90,60,20,0.35)'; g.lineWidth = 1;
    for (let i = 0; i < 26; i++) {
      const [mx, my] = this.toPx(rand(0.32, 0.55), rand(0.08, 0.22));
      g.beginPath(); g.moveTo(mx - 6, my + 4); g.lineTo(mx, my - 5); g.lineTo(mx + 6, my + 4); g.stroke();
    }
    g.restore();
    // compass rose
    const [cx, cy] = this.toPx(0.90, 0.14);
    g.save(); g.translate(cx, cy); g.strokeStyle = '#5c4519'; g.fillStyle = '#5c4519';
    g.beginPath(); g.arc(0, 0, 16, 0, 7); g.stroke();
    for (let i = 0; i < 4; i++) {
      g.rotate(Math.PI / 2);
      g.beginPath(); g.moveTo(0, -16); g.lineTo(4, 0); g.lineTo(0, 5); g.lineTo(-4, 0); g.closePath();
      g.globalAlpha = i === 0 ? 0.9 : 0.45; g.fill();
    }
    g.globalAlpha = 1;
    g.font = '10px Georgia'; g.textAlign = 'center'; g.fillText('N', 0, -20);
    g.restore();
    // title cartouche
    g.save();
    g.font = 'italic ' + Math.max(13, this.W * 0.02) + 'px Georgia';
    g.fillStyle = 'rgba(60,40,10,0.75)'; g.textAlign = 'left';
    g.fillText('Britiſh India — Anno 1905', 14, this.H - 16);
    g.restore();
    this.parchment = c;
  },

  initWeather() {
    const monsoon = state ? isMonsoon(state.dayIndex) : true;
    const n = monsoon ? 130 : 60;
    this.weather = [];
    for (let i = 0; i < n; i++) {
      this.weather.push({
        x: Math.random() * this.W, y: Math.random() * this.H,
        v: monsoon ? rand(260, 420) : rand(14, 40),
        drift: monsoon ? rand(-70, -30) : rand(8, 26),
        len: monsoon ? rand(7, 14) : rand(0.8, 2.2),
        a: rand(0.12, monsoon ? 0.4 : 0.25)
      });
    }
    this.monsoon = monsoon;
  },

  routePoint(route, t) {
    // polyline through city px positions
    const pts = route.map((id) => this.cityPx(id));
    const segs = [];
    let total = 0;
    for (let i = 0; i < pts.length - 1; i++) {
      const L = Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]);
      segs.push(L); total += L;
    }
    let d = clamp(t, 0, 1) * total;
    for (let i = 0; i < segs.length; i++) {
      if (d <= segs[i] || i === segs.length - 1) {
        const f = segs[i] ? d / segs[i] : 0;
        return [lerp(pts[i][0], pts[i + 1][0], f), lerp(pts[i][1], pts[i + 1][1], f)];
      }
      d -= segs[i];
    }
    return pts[0];
  },

  frame(t) {
    if (!this.running) return;
    const dt = clamp((t - this.lastT) / 1000, 0, 0.05);
    this.lastT = t;
    if (state && !$('arena-overlay').classList.contains('hidden')) {
      requestAnimationFrame((tt) => this.frame(tt)); // paused during arena
      return;
    }
    this.draw(t / 1000, dt);
    requestAnimationFrame((tt) => this.frame(tt));
  },

  draw(time, dt) {
    const g = this.ctx;
    if (!this.parchment) return;
    g.clearRect(0, 0, this.W, this.H);
    g.drawImage(this.parchment, 0, 0);

    // routes
    g.lineWidth = 1.4;
    ROUTES.forEach((route) => {
      g.strokeStyle = 'rgba(70,45,12,0.55)';
      g.setLineDash([5, 4]);
      g.beginPath();
      route.forEach((id, i) => { const [x, y] = this.cityPx(id); i ? g.lineTo(x, y) : g.moveTo(x, y); });
      g.stroke();
      g.setLineDash([]);
    });

    // trains
    this.trains.forEach((tr) => {
      tr.t += tr.dir * tr.speed * dt;
      if (tr.t > 1) { tr.t = 1; tr.dir = -1; }
      if (tr.t < 0) { tr.t = 0; tr.dir = 1; }
      const [x, y] = this.routePoint(tr.route, tr.t);
      const [x2, y2] = this.routePoint(tr.route, clamp(tr.t + 0.01 * tr.dir, 0, 1));
      const ang = Math.atan2(y2 - y, x2 - x);
      // smoke
      if (Math.random() < 0.3) tr.smoke.push({ x, y, r: rand(1.5, 3), a: 0.4, vx: rand(-6, 6), vy: rand(-16, -8) });
      tr.smoke = tr.smoke.filter((p) => (p.a -= dt * 0.5) > 0);
      tr.smoke.forEach((p) => {
        p.x += p.vx * dt; p.y += p.vy * dt;
        g.fillStyle = 'rgba(200,200,190,' + p.a.toFixed(3) + ')';
        g.beginPath(); g.arc(p.x, p.y, p.r, 0, 7); g.fill();
      });
      // carriage glow + body
      g.save(); g.translate(x, y); g.rotate(ang);
      g.shadowColor = '#ffb347'; g.shadowBlur = 9;
      g.fillStyle = '#3a2708'; g.fillRect(-5, -2.4, 10, 4.8);
      g.fillStyle = '#ffcf7d'; g.fillRect(3, -1.4, 2.4, 2.8);
      g.restore();
    });

    // cities
    CITY_IDS.forEach((id) => {
      const [x, y] = this.cityPx(id);
      const ctl = state ? state.control[id] : 12;
      const pulse = 0.75 + 0.25 * Math.sin(time * 2.2 + x * 0.05);
      let col = '#c9b489';
      if (ctl >= 50) col = '#f4d98b';
      else if (ctl <= 22) col = '#e05c3a';
      const home = state && state.char.city === id;
      // glow
      const gr = g.createRadialGradient(x, y, 0, x, y, 15 * pulse);
      gr.addColorStop(0, col); gr.addColorStop(1, 'rgba(0,0,0,0)');
      g.globalAlpha = 0.5; g.fillStyle = gr;
      g.beginPath(); g.arc(x, y, 15 * pulse, 0, 7); g.fill();
      g.globalAlpha = 1;
      // node
      g.fillStyle = col; g.strokeStyle = '#3a2708'; g.lineWidth = 1.4;
      g.beginPath(); g.arc(x, y, home ? 5.4 : 4.2, 0, 7); g.fill(); g.stroke();
      if (home) {
        g.strokeStyle = '#f4d98b'; g.lineWidth = 1;
        g.beginPath(); g.arc(x, y, 8.5 + Math.sin(time * 3) * 1.2, 0, 7); g.stroke();
      }
      if (this.selected === id) {
        g.strokeStyle = '#fff2c9'; g.setLineDash([3, 3]);
        g.beginPath(); g.arc(x, y, 11, time * 2, time * 2 + 6.28); g.stroke();
        g.setLineDash([]);
      }
      // label
      g.font = '11px Georgia'; g.textAlign = 'center';
      g.fillStyle = 'rgba(40,25,5,0.9)';
      g.fillText(CITIES[id].name, x + 1, y - 9 + 1);
      g.fillStyle = '#f7ead0';
      g.fillText(CITIES[id].name, x, y - 9);
    });

    // weather
    this.weather.forEach((p) => {
      p.y += p.v * dt; p.x += p.drift * dt;
      if (p.y > this.H) { p.y = -10; p.x = Math.random() * this.W; }
      if (p.x < -20) p.x = this.W + 10;
      g.strokeStyle = this.monsoon ? 'rgba(170,200,220,' + p.a + ')' : 'rgba(210,190,140,' + p.a + ')';
      g.lineWidth = this.monsoon ? 1 : p.len * 0.6;
      g.beginPath();
      if (this.monsoon) { g.moveTo(p.x, p.y); g.lineTo(p.x + p.drift * 0.03, p.y + p.len); }
      else { g.arc(p.x, p.y, p.len * 0.5, 0, 7); }
      g.stroke();
    });

    // vignette
    const v = g.createRadialGradient(this.W / 2, this.H / 2, Math.min(this.W, this.H) * 0.42, this.W / 2, this.H / 2, Math.max(this.W, this.H) * 0.75);
    v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(10,6,2,0.55)');
    g.fillStyle = v; g.fillRect(0, 0, this.W, this.H);
  },

  hitCity(e) {
    const r = this.canvas.getBoundingClientRect();
    const mx = e.clientX - r.left, my = e.clientY - r.top;
    let best = null, bestD = 20 * 20;
    CITY_IDS.forEach((id) => {
      const [x, y] = this.cityPx(id);
      const d = dist2(mx, my, x, y);
      if (d < bestD) { bestD = d; best = id; }
    });
    return best;
  },
  onClick(e) {
    const id = this.hitCity(e);
    if (id) { this.selected = id; showCityPanel(id); if (window.AudioEngine) AudioEngine.uiClick(); }
    else hideCityPanel();
  },
  onHover(e) {
    const id = this.hitCity(e);
    const tip = $('map-tooltip');
    if (id && !isTouch) {
      const r = this.canvas.getBoundingClientRect();
      tip.classList.remove('hidden');
      tip.style.left = clamp(e.clientX - r.left + 14, 4, this.W - 200) + 'px';
      tip.style.top = clamp(e.clientY - r.top - 8, 4, this.H - 60) + 'px';
      tip.innerHTML = '<b>' + CITIES[id].name + '</b> — shadow control ' + Math.round(state.control[id]) + '%<br><i>' + CITIES[id].blurb + '</i>';
      this.canvas.style.cursor = 'pointer';
    } else {
      tip.classList.add('hidden');
      this.canvas.style.cursor = 'crosshair';
    }
  }
};

function showCityPanel(id) {
  const c = CITIES[id];
  $('cp-name').textContent = c.name + (state.char.city === id ? ' ★ home' : '');
  const ctl = Math.round(state.control[id]);
  const stance = ctl >= 66 ? 'Openly reverent of the Shadow' : ctl >= 50 ? 'Whispers your name' : ctl >= 30 ? 'Cautiously neutral' : ctl >= 18 ? 'Alert for the Raj' : 'Fortified for the Empire';
  $('cp-stats').innerHTML =
    'Shadow control: <b>' + ctl + '%</b><br>Stance: <i>' + stance + '</i><br><span style="color:#a08c62">' + c.blurb + '</span>';
  $('city-panel').classList.remove('hidden');
}
function hideCityPanel() { $('city-panel').classList.add('hidden'); }

/* ============================== turn pipeline ============================== */
function setBusy(on, modeText) {
  busy = on;
  $('busy-indicator').classList.toggle('hidden', !on);
  $('busy-mode').textContent = modeText || '';
  $('btn-execute').disabled = on;
  document.querySelectorAll('.qa').forEach((b) => { b.disabled = on; });
  $('btn-butler-run').disabled = on;
}

async function executeAction(text, opts) {
  const o = opts || {};
  if (busy || !state) return;
  text = (text || '').trim();
  if (!text) return;
  setBusy(true, AIEngine.hasKey() ? '• NVIDIA NIM' : '• offline engine');
  if (window.AudioEngine) AudioEngine.uiClick();
  try {
    const r = await AIEngine.processTurn(state, text);
    applyTurnResult(r, o);
  } catch (e) {
    pushLog('system', 'The Game Master stumbles (' + (e && e.message || e) + '). The offline engine takes the wheel.');
    // AIEngine.processTurn already falls back internally; this guard only
    // fires if even that throws, in which case we log and move on.
  } finally {
    setBusy(false);
  }
}

function applyTurnResult(r, opts) {
  const o = opts || {};
  const days = (r.effects && r.effects.days) || 1;
  state.dayIndex += days;
  state.heat = clamp(state.heat + ((r.effects && r.effects.heat) || 0), 0, 100);
  state.myth = clamp(state.myth + ((r.effects && r.effects.myth) || 0), 0, 100);
  state.treasury += (r.effects && r.effects.treasury) || 0;
  if (r.effects && r.effects.control) {
    Object.keys(r.effects.control).forEach((c) => {
      if (state.control[c] != null) state.control[c] = clamp(state.control[c] + Number(r.effects.control[c] || 0), 0, 100);
    });
  }
  pushLog('narrative', r.narrative);
  if (r.log) pushLog('system', '➤ ' + r.log);
  if (r.note) pushLog('system', r.note);
  state.lastHeadline = r.headline;
  showGazette(r.headline, r.subheadline, r.narrative);
  showTelegraph(r.telegraph || 'Wire channels quiet…');
  // delayed chain reactions
  if (r.chain) {
    state.pendingChains.push({ text: r.chain.text, remaining: r.chain.delay || 1 });
  }
  resolveChains();
  updateHUD();
  MapView.initWeather();
  updateQuickActions();
  if (o.silent) return;
  if (r.arena) {
    setTimeout(() => {
      Arena.start({ type: r.arena.type, bonus: r.arena.bonus || 0, city: state.char.city });
    }, 900);
  }
}

function resolveChains() {
  let fired = false;
  state.pendingChains = state.pendingChains.filter((ch) => {
    ch.remaining -= 1;
    if (ch.remaining > 0) return true;
    fired = true;
    pushLog('chain', ch.text);
    // chains ripple through the world
    state.myth = clamp(state.myth + randi(2, 6), 0, 100);
    state.heat = clamp(state.heat + randi(1, 4), 0, 100);
    state.treasury += randi(50, 350);
    if (window.AudioEngine) AudioEngine.chainBell();
    return false;
  });
  if (fired && !busy) updateHUD();
}

/* ============================== quick actions ============================== */
function updateQuickActions() {
  if (!state) return;
  const heat = state.heat;
  const q = [];
  q.push({ icon: '⚔', label: 'Raid a garrison', text: 'Raid the garrison armoury near ' + CITIES[state.char.city].name + ' and make off with rifles.' });
  if (heat > 65) q.push({ icon: '🕯', label: 'Cool the heat', text: 'Lay low in a safehouse, bribe a clerk, and let the heat around my name cool.' });
  else q.push({ icon: '🚂', label: 'Ambush supply train', text: 'Ambush a British supply train on the line and derail its cargo.' });
  q.push({ icon: '📣', label: 'Spread the legend', text: 'Print pamphlets and sing the ballad of the shadow-warrior through the bazaars.' });
  if (state.treasury > 2500) q.push({ icon: '🤝', label: 'Fund the league', text: 'Fund a secret students\' league and recruit quietly.' });
  ['qa1', 'qa2', 'qa3'].forEach((id, i) => {
    const b = $(id);
    const item = q[i % q.length];
    b.textContent = item.icon + ' ' + item.label;
    b.onclick = () => { $('action-input').value = item.text; executeAction(item.text); };
  });
}

/* ============================== BUTLER ============================== */
async function butlerRun() {
  if (busy || !state) return;
  const goal = ($('butler-goal').value || '').trim() || 'Advance the shadow cause quietly.';
  const turns = clamp(parseInt($('butler-turns').value, 10) || 1, 1, 5);
  const report = $('butler-report');
  report.classList.remove('hidden');
  report.innerHTML = '<h5>🎩 BUTLER\'S REPORT</h5><div class="rep-line"><i>"Very good, sir/madam. Goal: ' + escapeHtml(goal) + '. Allow me…"</i></div>';
  setBusy(true, '• butler auto-play');
  for (let i = 0; i < turns; i++) {
    if (!state) break;
    let action;
    try { action = await AIEngine.butlerPlan(state, goal); }
    catch (e) { action = 'Observe the city and choose the opportune moment.'; }
    const line = document.createElement('div');
    line.className = 'rep-line';
    line.innerHTML = '<b>Turn ' + (i + 1) + ':</b> ' + escapeHtml(action);
    report.appendChild(line);
    report.scrollTop = report.scrollHeight;
    if (window.AudioEngine) AudioEngine.uiClick();
    try {
      const r = await AIEngine.processTurn(state, action);
      applyTurnResult(r, { silent: !!r.arena });
      const h = document.createElement('div');
      h.className = 'rep-line';
      h.innerHTML = '↳ <i>' + escapeHtml(r.headline) + '</i>' + (r.chain ? ' <span class="rep-chain">⛓ ' + escapeHtml(r.chain.text) + '</span>' : '');
      report.appendChild(h);
      report.scrollTop = report.scrollHeight;
      if (r.arena) {
        const a = document.createElement('div');
        a.className = 'rep-line rep-chain';
        a.textContent = '⚔ The butler bows: "Pardon my intrusion — combat awaits on the map. I shall hold the ledger."';
        report.appendChild(a);
        setTimeout(() => Arena.start({ type: r.arena.type, bonus: r.arena.bonus || 0, city: state.char.city }), 800);
        break;
      }
    } catch (e) {
      const h = document.createElement('div');
      h.className = 'rep-line';
      h.textContent = '↳ The wire snaps; the offline engine continues our work.';
      report.appendChild(h);
    }
  }
  const end = document.createElement('div');
  end.className = 'rep-line';
  end.innerHTML = '<i>"The shadows are attended to, sir/madam."</i>';
  report.appendChild(end);
  report.scrollTop = report.scrollHeight;
  setBusy(false);
  updateHUD();
}

/* ============================== TACTICAL ARENA ============================== */
const Arena = {
  active: false, overlay: null, canvas: null, ctx: null, W: 0, H: 0, dpr: 1,
  floor: null, obstacles: [],
  player: null, enemies: [], bullets: [], particles: [], texts: [], shocks: [],
  shake: 0, fearTint: 0, wave: 0, wavesLeft: 0, waveBanner: '', waveBannerT: 0,
  over: false, practice: false, type: 'raid', city: 'calcutta',
  keys: {}, mouse: { x: 0, y: 0, down: false },
  joy: { x: 0, y: 0, active: false }, fireHeld: false,
  lastT: 0, raf: 0,

  POWER_DEFS: {
    shock: { cd: 5, name: 'Shockwave' },
    dash:  { cd: 3, name: 'Shadow Dash' },
    blast: { cd: 4, name: 'Energy Blast' },
    fear:  { cd: 9, name: 'Aura Fear' }
  },

  start(cfg) {
    if (this.active) return;
    this.type = cfg.type || 'raid';
    this.city = cfg.city || 'calcutta';
    this.practice = !!cfg.practice;
    this.bonus = cfg.bonus || 0;
    this.active = true; this.over = false;
    this.overlay = $('arena-overlay');
    this.overlay.classList.remove('hidden');
    $('arena-result').classList.add('hidden');
    this.canvas = $('arena-canvas');
    this.ctx = this.canvas.getContext('2d');
    this.resize();
    this.buildFloor();
    this.setupEntities();
    this.bindInput();
    if (window.AudioEngine) {
      if (this.type === 'ambush') AudioEngine.steamWhistle();
      AudioEngine.shockwave();
    }
    this.lastT = performance.now();
    cancelAnimationFrame(this.raf);
    this.raf = requestAnimationFrame((t) => this.frame(t));
  },

  resize() {
    const r = this.overlay.getBoundingClientRect();
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    this.W = Math.max(320, r.width); this.H = Math.max(240, r.height);
    this.canvas.width = this.W * this.dpr; this.canvas.height = this.H * this.dpr;
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
  },

  buildFloor() {
    const c = document.createElement('canvas');
    c.width = this.W; c.height = this.H;
    const g = c.getContext('2d');
    // stone floor
    g.fillStyle = '#242018'; g.fillRect(0, 0, this.W, this.H);
    const ts = 46;
    for (let y = 0; y < this.H; y += ts) {
      for (let x = 0; x < this.W; x += ts) {
        const v = 0.85 + Math.random() * 0.3;
        g.fillStyle = 'rgba(' + Math.round(58 * v) + ',' + Math.round(52 * v) + ',' + Math.round(40 * v) + ',1)';
        g.fillRect(x + 1, y + 1, ts - 2, ts - 2);
        if (Math.random() < 0.12) {
          g.strokeStyle = 'rgba(0,0,0,0.35)'; g.lineWidth = 1;
          g.beginPath(); g.moveTo(x + rand(4, ts - 4), y + 2); g.lineTo(x + rand(4, ts - 4), y + ts - 2); g.stroke();
        }
      }
    }
    // perimeter walls
    g.fillStyle = '#171310';
    g.fillRect(0, 0, this.W, 26); g.fillRect(0, this.H - 26, this.W, 26);
    g.fillRect(0, 0, 26, this.H); g.fillRect(this.W - 26, 0, 26, this.H);
    g.strokeStyle = 'rgba(184,134,45,0.35)'; g.lineWidth = 2;
    g.strokeRect(26, 26, this.W - 52, this.H - 52);
    // torches on walls
    for (let i = 0; i < 6; i++) {
      const tx = (this.W / 7) * (i + 1);
      [26, this.H - 26].forEach((ty) => {
        const gr = g.createRadialGradient(tx, ty, 0, tx, ty, 46);
        gr.addColorStop(0, 'rgba(255,170,60,0.30)'); gr.addColorStop(1, 'rgba(255,170,60,0)');
        g.fillStyle = gr; g.beginPath(); g.arc(tx, ty, 46, 0, 7); g.fill();
      });
    }
    this.floor = c;
    // obstacles
    this.obstacles = [];
    const n = randi(4, 7);
    for (let i = 0; i < n; i++) {
      const w = rand(40, 90), h = rand(30, 60);
      const x = rand(60, this.W - 60 - w), y = rand(70, this.H - 110 - h);
      if (Math.abs(x + w / 2 - this.W / 2) < 90 && Math.abs(y + h / 2 - (this.H - 70)) < 90) continue; // keep spawn clear
      this.obstacles.push({ x, y, w, h, kind: pick(['crate', 'barrel', 'sandbag']) });
    }
  },

  setupEntities() {
    const px = this.W / 2, py = this.H - 70;
    this.player = {
      x: px, y: py, r: 13, hp: 100, maxhp: 100, speed: 235,
      aim: -Math.PI / 2, fireCd: 0, dashT: 0, dashDx: 0, dashDy: 0, invuln: 0, hurtT: 0,
      cds: { shock: 0, dash: 0, blast: 0, fear: 0 }
    };
    this.enemies = []; this.bullets = []; this.particles = []; this.texts = []; this.shocks = [];
    this.shake = 0; this.fearTint = 0;
    this.wave = 0;
    const base = this.type === 'raid' ? 4 : this.type === 'ambush' ? 5 : 5;
    this.wavesLeft = (this.type === 'clash' ? 3 : this.type === 'ambush' ? 2 : 1) + Math.floor(this.bonus);
    this.spawnWave(base + Math.floor(state.heat / 30) + this.bonus);
  },

  spawnWave(n) {
    this.wave++;
    this.waveBanner = 'WAVE ' + this.wave;
    this.waveBannerT = 2;
    for (let i = 0; i < n; i++) {
      let x, y, tries = 0;
      do {
        x = rand(50, this.W - 50); y = rand(50, this.H * 0.45); tries++;
      } while (tries < 30 && this.obstacles.some((o) => x > o.x - 20 && x < o.x + o.w + 20 && y > o.y - 20 && y < o.y + o.h + 20));
      this.enemies.push({
        x, y, r: 12, hp: 26 + this.bonus * 8 + this.wave * 4, maxhp: 26 + this.bonus * 8 + this.wave * 4,
        speed: rand(60, 95), fireCd: rand(0.8, 2.2), fear: 0, strafe: Math.random() < 0.5 ? 1 : -1, hurtT: 0
      });
    }
  },

  bindInput() {
    if (this._bound) return;
    this._bound = true;
    window.addEventListener('keydown', (e) => {
      if (!this.active) return;
      const tag = (document.activeElement && document.activeElement.tagName) || '';
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      this.keys[e.key.toLowerCase()] = true;
      if (e.key === ' ') { this.fireHeld = true; e.preventDefault(); }
      if (e.key === '1') this.usePower('shock');
      if (e.key === '2') this.usePower('dash');
      if (e.key === '3') this.usePower('blast');
      if (e.key === '4') this.usePower('fear');
    });
    window.addEventListener('keyup', (e) => {
      this.keys[e.key.toLowerCase()] = false;
      if (e.key === ' ') this.fireHeld = false;
    });
    this.canvas.addEventListener('pointermove', (e) => {
      const r = this.canvas.getBoundingClientRect();
      this.mouse.x = e.clientX - r.left; this.mouse.y = e.clientY - r.top;
    });
    this.canvas.addEventListener('pointerdown', (e) => {
      const r = this.canvas.getBoundingClientRect();
      this.mouse.x = e.clientX - r.left; this.mouse.y = e.clientY - r.top;
      if (!isTouch) { this.mouse.down = true; this.fireHeld = true; }
    });
    window.addEventListener('pointerup', () => { this.mouse.down = false; if (!isTouch) this.fireHeld = false; });
    // touch joystick
    const zone = $('joystick-zone');
    const knob = $('joystick-knob');
    const base = $('joystick-base');
    let joyId = null;
    const setKnob = (dx, dy) => {
      const m = Math.hypot(dx, dy), max = 40;
      if (m > max) { dx = dx / m * max; dy = dy / m * max; }
      knob.style.transform = 'translate(' + dx + 'px,' + dy + 'px)';
      this.joy.x = dx / max; this.joy.y = dy / max; this.joy.active = true;
    };
    zone.addEventListener('pointerdown', (e) => { joyId = e.pointerId; zone.setPointerCapture(joyId); move(e); });
    zone.addEventListener('pointermove', (e) => { if (e.pointerId === joyId) move(e); });
    const end = (e) => {
      if (e.pointerId !== joyId) return;
      joyId = null; this.joy.active = false; this.joy.x = 0; this.joy.y = 0;
      knob.style.transform = 'translate(0,0)';
    };
    zone.addEventListener('pointerup', end);
    zone.addEventListener('pointercancel', end);
    function move(e) {
      const r = base.getBoundingClientRect();
      setKnob(e.clientX - (r.left + r.width / 2), e.clientY - (r.top + r.height / 2));
    }
    // fire button (touch)
    const fb = $('btn-arena-fire');
    fb.addEventListener('pointerdown', (e) => { e.preventDefault(); this.fireHeld = true; });
    fb.addEventListener('pointerup', () => { this.fireHeld = false; });
    fb.addEventListener('pointercancel', () => { this.fireHeld = false; });
    // power buttons
    document.querySelectorAll('.power-btn[data-power]').forEach((b) => {
      b.addEventListener('pointerdown', (e) => { e.preventDefault(); this.usePower(b.dataset.power); });
    });
    $('btn-arena-flee').addEventListener('click', () => this.finish(false, true));
    $('btn-arena-done').addEventListener('click', () => this.close());
  },

  usePower(p) {
    if (!this.active || this.over) return;
    const pl = this.player;
    if (pl.cds[p] > 0) return;
    const def = this.POWER_DEFS[p];
    pl.cds[p] = def.cd;
    if (p === 'shock') {
      this.shocks.push({ x: pl.x, y: pl.y, r: 10, maxR: 230, hit: new Set() });
      this.shake = 14;
      if (window.AudioEngine) AudioEngine.shockwave();
      this.burst(pl.x, pl.y, 26, '#ffb347', 240);
    } else if (p === 'dash') {
      let dx = this.moveVecX(), dy = this.moveVecY();
      if (!dx && !dy) { dx = Math.cos(pl.aim); dy = Math.sin(pl.aim); }
      const m = Math.hypot(dx, dy) || 1;
      pl.dashT = 0.16; pl.dashDx = dx / m; pl.dashDy = dy / m; pl.invuln = 0.45;
      if (window.AudioEngine) AudioEngine.shadowDash();
    } else if (p === 'blast') {
      const a = this.aimAngle();
      this.bullets.push({ x: pl.x + Math.cos(a) * 18, y: pl.y + Math.sin(a) * 18, vx: Math.cos(a) * 520, vy: Math.sin(a) * 520, r: 7, dmg: 46, friendly: true, life: 1.6, explode: true });
      this.shake = 6;
      if (window.AudioEngine) AudioEngine.energyBlast();
    } else if (p === 'fear') {
      this.fearTint = 1;
      this.enemies.forEach((en) => {
        if (dist2(en.x, en.y, pl.x, pl.y) < 240 * 240) { en.fear = 3.2; this.text(en.x, en.y - 18, 'FLEE!', '#c89af0'); }
      });
      this.burst(pl.x, pl.y, 40, '#9a5ae0', 200);
      if (window.AudioEngine) AudioEngine.auraFear();
    }
    this.updatePowerButtons();
  },

  moveVecX() {
    let x = 0;
    if (this.keys['a'] || this.keys['arrowleft']) x -= 1;
    if (this.keys['d'] || this.keys['arrowright']) x += 1;
    if (this.joy.active) x += this.joy.x;
    return clamp(x, -1, 1);
  },
  moveVecY() {
    let y = 0;
    if (this.keys['w'] || this.keys['arrowup']) y -= 1;
    if (this.keys['s'] || this.keys['arrowdown']) y += 1;
    if (this.joy.active) y += this.joy.y;
    return clamp(y, -1, 1);
  },
  aimAngle() {
    const pl = this.player;
    if (isTouch) {
      // auto-aim nearest enemy
      let best = null, bd = Infinity;
      this.enemies.forEach((en) => { const d = dist2(en.x, en.y, pl.x, pl.y); if (d < bd) { bd = d; best = en; } });
      if (best) return Math.atan2(best.y - pl.y, best.x - pl.x);
      return pl.aim;
    }
    return Math.atan2(this.mouse.y - pl.y, this.mouse.x - pl.x);
  },

  burst(x, y, n, color, speed) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, s = rand(speed * 0.3, speed);
      this.particles.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: rand(0.3, 0.8), maxlife: 0.8, size: rand(1.5, 4), color });
    }
  },
  text(x, y, str, color) {
    this.texts.push({ x, y, str, color, life: 1 });
  },

  damageEnemy(en, dmg, kb) {
    en.hp -= dmg; en.hurtT = 0.15;
    this.text(en.x + rand(-8, 8), en.y - 16, '-' + Math.round(dmg), '#ffd27d');
    if (window.AudioEngine) AudioEngine.enemyHit();
    if (kb) {
      const pl = this.player;
      const a = Math.atan2(en.y - pl.y, en.x - pl.x);
      en.x += Math.cos(a) * kb; en.y += Math.sin(a) * kb;
    }
    if (en.hp <= 0) {
      this.burst(en.x, en.y, 18, '#e05c3a', 160);
      if (window.AudioEngine) AudioEngine.explosion();
      this.shake = Math.max(this.shake, 7);
    }
  },

  frame(t) {
    if (!this.active) return;
    const dt = clamp((t - this.lastT) / 1000, 0, 0.045);
    this.lastT = t;
    if (!this.over) this.update(dt);
    this.draw();
    this.raf = requestAnimationFrame((tt) => this.frame(tt));
  },

  update(dt) {
    const pl = this.player;
    // cooldowns
    Object.keys(pl.cds).forEach((k) => { pl.cds[k] = Math.max(0, pl.cds[k] - dt); });
    this.updatePowerButtons();
    pl.fireCd -= dt; pl.invuln -= dt; pl.hurtT -= dt;
    this.shake = Math.max(0, this.shake - dt * 34);
    this.fearTint = Math.max(0, this.fearTint - dt * 0.8);
    this.waveBannerT -= dt;

    // movement
    let vx = this.moveVecX(), vy = this.moveVecY();
    const vm = Math.hypot(vx, vy);
    if (vm > 1) { vx /= vm; vy /= vm; }
    let sp = pl.speed;
    if (pl.dashT > 0) {
      pl.dashT -= dt; sp = 900;
      vx = pl.dashDx; vy = pl.dashDy;
      this.particles.push({ x: pl.x, y: pl.y, vx: rand(-20, 20), vy: rand(-20, 20), life: 0.35, maxlife: 0.35, size: rand(3, 7), color: '#7a5ae0' });
    }
    pl.x += vx * sp * dt; pl.y += vy * sp * dt;
    pl.x = clamp(pl.x, 34, this.W - 34); pl.y = clamp(pl.y, 34, this.H - 34);
    this.collide(pl);
    if (vm > 0.1 && pl.dashT <= 0) pl.aim = Math.atan2(vy, vx);

    // firing
    if (this.fireHeld && pl.fireCd <= 0) {
      pl.fireCd = 0.21;
      const a = this.aimAngle();
      pl.aim = a;
      this.bullets.push({ x: pl.x + Math.cos(a) * 16, y: pl.y + Math.sin(a) * 16, vx: Math.cos(a) * 620, vy: Math.sin(a) * 620, r: 3, dmg: 11, friendly: true, life: 1.2 });
      this.particles.push({ x: pl.x + Math.cos(a) * 20, y: pl.y + Math.sin(a) * 20, vx: Math.cos(a) * 60, vy: Math.sin(a) * 60, life: 0.12, maxlife: 0.12, size: 5, color: '#ffe9a8' });
      if (window.AudioEngine) AudioEngine.gunshot();
    }

    // enemies
    this.enemies.forEach((en) => {
      en.fireCd -= dt; en.fear -= dt; en.hurtT -= dt;
      const d = Math.hypot(pl.x - en.x, pl.y - en.y);
      const a = Math.atan2(pl.y - en.y, pl.x - en.x);
      let mvx = 0, mvy = 0;
      if (en.fear > 0) { mvx = -Math.cos(a); mvy = -Math.sin(a); }
      else {
        if (d > 280) { mvx = Math.cos(a); mvy = Math.sin(a); }
        else if (d < 170) { mvx = -Math.cos(a); mvy = -Math.sin(a); }
        mvx += Math.cos(a + Math.PI / 2) * en.strafe * 0.5;
        mvy += Math.sin(a + Math.PI / 2) * en.strafe * 0.5;
        if (en.fireCd <= 0 && d < 520) {
          en.fireCd = rand(1.1, 2.3);
          const ja = a + rand(-0.09, 0.09);
          this.bullets.push({ x: en.x + Math.cos(ja) * 14, y: en.y + Math.sin(ja) * 14, vx: Math.cos(ja) * 330, vy: Math.sin(ja) * 330, r: 2.6, dmg: 8, friendly: false, life: 2 });
          if (window.AudioEngine) AudioEngine.enemyShot();
        }
      }
      en.x += mvx * en.speed * dt; en.y += mvy * en.speed * dt;
      en.x = clamp(en.x, 34, this.W - 34); en.y = clamp(en.y, 34, this.H - 34);
      this.collide(en);
    });
    this.enemies = this.enemies.filter((en) => en.hp > 0);

    // bullets
    this.bullets.forEach((b) => {
      b.x += b.vx * dt; b.y += b.vy * dt; b.life -= dt;
      if (b.x < 26 || b.x > this.W - 26 || b.y < 26 || b.y > this.H - 26) b.life = 0;
      this.obstacles.forEach((o) => {
        if (b.x > o.x && b.x < o.x + o.w && b.y > o.y && b.y < o.y + o.h) b.life = 0;
      });
      if (b.friendly) {
        this.enemies.forEach((en) => {
          if (b.life > 0 && dist2(b.x, b.y, en.x, en.y) < (en.r + b.r) * (en.r + b.r)) {
            this.damageEnemy(en, b.dmg);
            if (b.explode) this.explodeAt(b.x, b.y);
            b.life = 0;
          }
        });
      } else if (pl.invuln <= 0 && dist2(b.x, b.y, pl.x, pl.y) < (pl.r + b.r) * (pl.r + b.r)) {
        pl.hp -= b.dmg; pl.hurtT = 0.2; b.life = 0;
        this.text(pl.x, pl.y - 20, '-' + b.dmg, '#ff7a5c');
        this.burst(pl.x, pl.y, 8, '#e05c3a', 120);
        this.shake = Math.max(this.shake, 5);
        if (window.AudioEngine) AudioEngine.playerHit();
      }
    });
    this.bullets = this.bullets.filter((b) => b.life > 0);

    // shockwaves
    this.shocks.forEach((s) => {
      s.r += 620 * dt;
      this.enemies.forEach((en) => {
        const d = Math.hypot(en.x - s.x, en.y - s.y);
        if (!s.hit.has(en) && d < s.r && d < s.maxR) {
          s.hit.add(en);
          this.damageEnemy(en, 30, 46);
        }
      });
    });
    this.shocks = this.shocks.filter((s) => s.r < s.maxR);

    // particles & texts
    this.particles.forEach((p) => { p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= 0.92; p.vy *= 0.92; p.life -= dt; });
    this.particles = this.particles.filter((p) => p.life > 0);
    this.texts.forEach((tx) => { tx.y -= 34 * dt; tx.life -= dt * 0.9; });
    this.texts = this.texts.filter((tx) => tx.life > 0);

    // HP bar
    $('arena-hp').style.width = clamp(pl.hp / pl.maxhp * 100, 0, 100) + '%';
    $('arena-wave').textContent = this.waveBannerT > 0 ? this.waveBanner : (this.enemies.length + (this.wavesLeft > 0 ? ' incoming…' : '')) + ' foe' + (this.enemies.length === 1 ? '' : 's');

    // end conditions
    if (pl.hp <= 0) { this.finish(false, false); return; }
    if (this.enemies.length === 0) {
      if (this.wavesLeft > 0) { this.wavesLeft--; this.spawnWave(4 + Math.floor(state.heat / 35) + this.bonus); }
      else this.finish(true, false);
    }
  },

  explodeAt(x, y) {
    this.burst(x, y, 30, '#ff9d3c', 260);
    this.burst(x, y, 14, '#5c5c5c', 120);
    this.shake = Math.max(this.shake, 10);
    if (window.AudioEngine) AudioEngine.explosion();
    this.enemies.forEach((en) => {
      const d = Math.hypot(en.x - x, en.y - y);
      if (d < 80) this.damageEnemy(en, 24 * (1 - d / 80) + 8, 30);
    });
  },

  collide(ent) {
    this.obstacles.forEach((o) => {
      const cx = clamp(ent.x, o.x, o.x + o.w), cy = clamp(ent.y, o.y, o.y + o.h);
      const dx = ent.x - cx, dy = ent.y - cy;
      const d2 = dx * dx + dy * dy;
      if (d2 < ent.r * ent.r && d2 > 0.0001) {
        const d = Math.sqrt(d2);
        ent.x = cx + (dx / d) * ent.r; ent.y = cy + (dy / d) * ent.r;
      } else if (d2 <= 0.0001) {
        ent.y = o.y - ent.r;
      }
    });
  },

  updatePowerButtons() {
    if (!this.player) return;
    document.querySelectorAll('.power-btn[data-power]').forEach((b) => {
      const p = b.dataset.power;
      const cd = this.player.cds[p], max = this.POWER_DEFS[p].cd;
      b.classList.toggle('on-cd', cd > 0);
      b.querySelector('.p-cd').style.height = (cd / max * 100) + '%';
    });
  },

  draw() {
    const g = this.ctx;
    g.save();
    if (this.shake > 0.5) g.translate(rand(-this.shake, this.shake) * 0.5, rand(-this.shake, this.shake) * 0.5);
    g.drawImage(this.floor, 0, 0);
    // obstacles
    this.obstacles.forEach((o) => {
      g.fillStyle = 'rgba(0,0,0,0.4)';
      g.fillRect(o.x + 4, o.y + 5, o.w, o.h);
      if (o.kind === 'crate') {
        g.fillStyle = '#6e4a22'; g.fillRect(o.x, o.y, o.w, o.h);
        g.strokeStyle = '#3a2708'; g.lineWidth = 2; g.strokeRect(o.x, o.y, o.w, o.h);
        g.beginPath(); g.moveTo(o.x, o.y); g.lineTo(o.x + o.w, o.y + o.h); g.moveTo(o.x + o.w, o.y); g.lineTo(o.x, o.y + o.h); g.stroke();
      } else if (o.kind === 'barrel') {
        g.fillStyle = '#7a5a2a';
        g.beginPath(); g.ellipse(o.x + o.w / 2, o.y + o.h / 2, o.w / 2, o.h / 2, 0, 0, 7); g.fill();
        g.strokeStyle = '#3a2708'; g.stroke();
        g.beginPath(); g.ellipse(o.x + o.w / 2, o.y + o.h / 2, o.w / 3, o.h / 3, 0, 0, 7); g.stroke();
      } else {
        g.fillStyle = '#8a7a52';
        for (let i = 0; i < 3; i++) {
          g.beginPath(); g.ellipse(o.x + o.w / 2, o.y + o.h - 8 - i * 9, o.w / 2 - i * 4, 6, 0, 0, 7); g.fill();
        }
        g.strokeStyle = '#4a3a1a'; g.stroke();
      }
    });
    // shockwaves
    this.shocks.forEach((s) => {
      const a = 1 - s.r / s.maxR;
      g.strokeStyle = 'rgba(255,179,71,' + (a * 0.9).toFixed(3) + ')';
      g.lineWidth = 5 * a + 1;
      g.beginPath(); g.arc(s.x, s.y, s.r, 0, 7); g.stroke();
      g.strokeStyle = 'rgba(255,240,200,' + (a * 0.5).toFixed(3) + ')';
      g.lineWidth = 2;
      g.beginPath(); g.arc(s.x, s.y, s.r * 0.85, 0, 7); g.stroke();
    });
    // bullets
    this.bullets.forEach((b) => {
      g.shadowColor = b.friendly ? '#ffe9a8' : '#ff5c3a'; g.shadowBlur = 8;
      g.fillStyle = b.friendly ? '#fff2c9' : '#ff8a6a';
      g.beginPath(); g.arc(b.x, b.y, b.r, 0, 7); g.fill();
      g.shadowBlur = 0;
      if (b.explode) {
        g.strokeStyle = 'rgba(154,90,224,0.8)'; g.lineWidth = 2;
        g.beginPath(); g.arc(b.x, b.y, b.r + 4 + Math.sin(performance.now() / 60) * 2, 0, 7); g.stroke();
      }
    });
    // enemies
    this.enemies.forEach((en) => {
      const hurt = en.hurtT > 0;
      g.save(); g.translate(en.x, en.y);
      // shadow
      g.fillStyle = 'rgba(0,0,0,0.4)';
      g.beginPath(); g.ellipse(0, en.r * 0.8, en.r * 0.9, en.r * 0.4, 0, 0, 7); g.fill();
      // body (khaki soldier)
      g.fillStyle = hurt ? '#ffffff' : (en.fear > 0 ? '#8a6aa0' : '#9a8a52');
      g.beginPath(); g.arc(0, 0, en.r, 0, 7); g.fill();
      g.strokeStyle = '#3a2f14'; g.lineWidth = 1.5; g.stroke();
      // rifle
      const a = Math.atan2(this.player.y - en.y, this.player.x - en.x);
      g.rotate(a);
      g.strokeStyle = '#241809'; g.lineWidth = 3;
      g.beginPath(); g.moveTo(4, 0); g.lineTo(en.r + 9, 0); g.stroke();
      g.restore();
      // hp bar
      const w = 26;
      g.fillStyle = 'rgba(0,0,0,0.55)'; g.fillRect(en.x - w / 2, en.y - en.r - 10, w, 4);
      g.fillStyle = en.fear > 0 ? '#9a5ae0' : '#c0392b';
      g.fillRect(en.x - w / 2, en.y - en.r - 10, w * clamp(en.hp / en.maxhp, 0, 1), 4);
    });
    // player
    const pl = this.player;
    g.save(); g.translate(pl.x, pl.y);
    g.fillStyle = 'rgba(0,0,0,0.45)';
    g.beginPath(); g.ellipse(0, pl.r * 0.85, pl.r, pl.r * 0.42, 0, 0, 7); g.fill();
    const glow = g.createRadialGradient(0, 0, 2, 0, 0, 30);
    glow.addColorStop(0, 'rgba(154,90,224,0.5)'); glow.addColorStop(1, 'rgba(154,90,224,0)');
    g.fillStyle = glow; g.beginPath(); g.arc(0, 0, 30, 0, 7); g.fill();
    // cloak
    g.rotate(pl.aim + Math.PI / 2);
    g.fillStyle = pl.hurtT > 0 ? '#ffffff' : (pl.invuln > 0 ? 'rgba(122,90,224,0.8)' : '#241833');
    g.beginPath();
    g.moveTo(0, -pl.r - 3);
    g.quadraticCurveTo(pl.r + 6, 0, pl.r * 0.7, pl.r + 4);
    g.lineTo(-pl.r * 0.7, pl.r + 4);
    g.quadraticCurveTo(-pl.r - 6, 0, 0, -pl.r - 3);
    g.fill();
    g.strokeStyle = '#9a5ae0'; g.lineWidth = 1.4; g.stroke();
    // head
    g.fillStyle = '#e8d9b5';
    g.beginPath(); g.arc(0, -3, 5.5, 0, 7); g.fill();
    g.restore();
    // particles
    this.particles.forEach((p) => {
      g.globalAlpha = clamp(p.life / p.maxlife, 0, 1);
      g.fillStyle = p.color;
      g.beginPath(); g.arc(p.x, p.y, p.size, 0, 7); g.fill();
    });
    g.globalAlpha = 1;
    // damage texts
    g.font = 'bold 15px Georgia'; g.textAlign = 'center';
    this.texts.forEach((tx) => {
      g.globalAlpha = clamp(tx.life, 0, 1);
      g.fillStyle = tx.color;
      g.strokeStyle = 'rgba(0,0,0,0.7)'; g.lineWidth = 3;
      g.strokeText(tx.str, tx.x, tx.y);
      g.fillText(tx.str, tx.x, tx.y);
    });
    g.globalAlpha = 1;
    // wave banner
    if (this.waveBannerT > 0) {
      g.globalAlpha = clamp(this.waveBannerT, 0, 1);
      g.font = 'bold 34px Georgia'; g.textAlign = 'center';
      g.fillStyle = '#f4d98b';
      g.strokeStyle = 'rgba(0,0,0,0.8)'; g.lineWidth = 5;
      g.strokeText(this.waveBanner, this.W / 2, this.H * 0.3);
      g.fillText(this.waveBanner, this.W / 2, this.H * 0.3);
      g.globalAlpha = 1;
    }
    g.restore();
    // fear tint
    if (this.fearTint > 0) {
      g.fillStyle = 'rgba(90,40,140,' + (this.fearTint * 0.18).toFixed(3) + ')';
      g.fillRect(0, 0, this.W, this.H);
    }
  },

  finish(won, fled) {
    if (this.over) return;
    this.over = true;
    const res = $('arena-result');
    const title = $('ar-title'), txt = $('ar-text');
    if (this.practice) {
      title.textContent = won ? 'PRACTICE COMPLETE' : 'PRACTICE OVER';
      txt.textContent = won ? 'Your shadow grows sharper. The butler nods approvingly.' : 'You retreat to the shadows, unhurt in spirit.';
      if (window.AudioEngine) (won ? AudioEngine.victory : AudioEngine.defeat)();
    } else if (won) {
      title.textContent = this.type === 'ambush' ? 'THE LINE IS YOURS' : this.type === 'raid' ? 'THE GARRISON FALLS' : 'THE CLASH IS WON';
      const loot = randi(400, 1200) + this.bonus * 300;
      txt.textContent = 'Smoke settles over ' + CITIES[this.city].name + '. You vanish into the alleys with ₹' + loot.toLocaleString('en-IN') + ' in captured silver, and a legend is born.';
      if (window.AudioEngine) AudioEngine.victory();
      this.applyRewards({ treasury: loot, heat: randi(4, 9), myth: randi(5, 10), control: 6, won: true });
    } else {
      title.textContent = fled ? 'A NARROW ESCAPE' : 'THE SHADOW FALLS';
      const loss = fled ? randi(100, 300) : randi(300, 700);
      txt.textContent = fled
        ? 'You slip the cordon — but drop ₹' + loss + ' in the mud buying your freedom.'
        : 'They drag you to a CID cell… but the myth of your escape only grows. The city will pay for this.';
      if (window.AudioEngine) AudioEngine.defeat();
      this.applyRewards({ treasury: -loss, heat: fled ? 5 : 10, myth: fled ? 2 : 5, control: fled ? -2 : -5, won: false });
    }
    res.classList.remove('hidden');
  },

  applyRewards(rw) {
    if (!state || this.practice) return;
    state.treasury += rw.treasury;
    state.heat = clamp(state.heat + rw.heat, 0, 100);
    state.myth = clamp(state.myth + rw.myth, 0, 100);
    if (state.control[this.city] != null) state.control[this.city] = clamp(state.control[this.city] + rw.control, 0, 100);
    if (rw.won) {
      state.stats.battlesWon++;
      if (this.type === 'raid') state.stats.raidsWon++;
      pushLog('combat', '⚔ Victory at the ' + (this.type === 'ambush' ? 'rail ambush' : this.type === 'raid' ? 'garrison raid' : 'clash') + ' near ' + CITIES[this.city].name + '. (₹' + Math.abs(rw.treasury) + ' gained)');
    } else {
      state.stats.battlesLost++;
      if (this.type === 'raid') state.stats.raidsLost++;
      pushLog('combat', '⚔ Defeat at the ' + (this.type === 'ambush' ? 'rail ambush' : this.type === 'raid' ? 'garrison raid' : 'clash') + ' near ' + CITIES[this.city].name + '. The city remembers.');
    }
    updateHUD();
  },

  close() {
    this.active = false; this.over = true;
    cancelAnimationFrame(this.raf);
    this.keys = {};
    this.mouse.down = false;
    this.fireHeld = false;
    this.joy.active = false;
    this.joy.x = 0;
    this.joy.y = 0;
    $('arena-overlay').classList.add('hidden');
    $('arena-result').classList.add('hidden');
    updateHUD();
    updateQuickActions();
    MapView.initWeather();
  }
};

/* ============================== MODALS ============================== */
function openModal(id) { $(id).classList.remove('hidden'); }
function closeModal(id) { $(id).classList.add('hidden'); }

function renderSaveSlots() {
  const wrap = $('save-slots');
  wrap.innerHTML = '';
  for (let s = 1; s <= 3; s++) {
    const data = loadSlot(s);
    const row = document.createElement('div');
    row.className = 'save-slot';
    const info = document.createElement('div');
    info.className = 'slot-info';
    if (data) {
      const st = data.state;
      info.innerHTML = '<b>Slot ' + s + ' — ' + escapeHtml(st.char.name) + '</b><br>' +
        CITIES[st.char.city].name + ' • ' + dateLabel(st.dayIndex) + ' • Heat ' + Math.round(st.heat) + ' • ₹' + Math.round(st.treasury).toLocaleString('en-IN') +
        '<br><span style="color:#8a7550;font-size:11px">Saved ' + new Date(data.savedAt).toLocaleString() + '</span>';
    } else {
      info.innerHTML = '<b>Slot ' + s + '</b> — <span class="slot-empty">empty</span>';
    }
    row.appendChild(info);
    if (data) {
      const load = document.createElement('button');
      load.className = 'btn tiny'; load.textContent = 'Load';
      load.onclick = () => { state = data.state; afterLoad(); closeModal('modal-saves'); pushLog('system', 'Campaign loaded from slot ' + s + '.'); };
      const del = document.createElement('button');
      del.className = 'btn tiny'; del.textContent = '✕';
      del.onclick = () => { deleteSlot(s); renderSaveSlots(); };
      row.appendChild(load); row.appendChild(del);
    } else {
      const sv = document.createElement('button');
      sv.className = 'btn tiny'; sv.textContent = 'Save here';
      sv.disabled = !state;
      sv.onclick = () => { if (saveToSlot(s)) { renderSaveSlots(); if (window.AudioEngine) AudioEngine.coin(); } };
      row.appendChild(sv);
    }
    wrap.appendChild(row);
  }
}

function afterLoad() {
  updateHUD();
  renderFullLog();
  updateQuickActions();
  showGazette(state.lastHeadline || WELCOME_HEADLINE, '', 'The archive restores its pages…', 'CALCUTTA, ' + dateLabel(state.dayIndex).toUpperCase());
  showTelegraph('Wire channels quiet…');
  showScreen('game');
  if (!MapView.running) MapView.init();
  else { MapView.resize(); MapView.initWeather(); }
}

/* ============================== SCREENS & BOOT ============================== */
function showScreen(name) {
  document.querySelectorAll('.screen').forEach((s) => s.classList.remove('active'));
  $('screen-' + name).classList.add('active');
  if (name === 'game') setTimeout(() => MapView.resize(), 30);
}

let selectedCity = 'calcutta';
let selectedIdentity = 'Anonymous Commoner';

function bindStartScreen() {
  document.querySelectorAll('#city-choices .choice').forEach((b) => {
    b.addEventListener('click', () => {
      document.querySelectorAll('#city-choices .choice').forEach((x) => x.classList.remove('selected'));
      b.classList.add('selected');
      selectedCity = b.dataset.city;
      if (window.AudioEngine) AudioEngine.uiClick();
    });
  });
  document.querySelectorAll('#identity-choices .choice').forEach((b) => {
    b.addEventListener('click', () => {
      document.querySelectorAll('#identity-choices .choice').forEach((x) => x.classList.remove('selected'));
      b.classList.add('selected');
      selectedIdentity = b.dataset.identity;
      if (window.AudioEngine) AudioEngine.uiClick();
    });
  });
  document.querySelectorAll('#preset-chips .chip').forEach((b) => {
    b.addEventListener('click', () => {
      const p = PRESETS[b.dataset.preset];
      if (!p) return;
      $('inp-powers').value = p.powers;
      selectedIdentity = p.identity;
      document.querySelectorAll('#identity-choices .choice').forEach((x) => {
        x.classList.toggle('selected', x.dataset.identity === p.identity);
      });
      if (window.AudioEngine) AudioEngine.uiClick();
    });
  });
  $('btn-begin').addEventListener('click', () => {
    if (window.AudioEngine) AudioEngine.ensure();
    const name = ($('inp-name').value || '').trim() || 'The Nameless Shadow';
    state = newState({ name, city: selectedCity, identity: selectedIdentity, powers: ($('inp-powers').value || '').trim() });
    showScreen('game');
    updateHUD();
    renderFullLog();
    updateQuickActions();
    MapView.init();
    showGazette(WELCOME_HEADLINE, 'Twelve annas — price of tomorrow\'s uncertainty.', WELCOME_BODY);
    $('tg-text').textContent = 'Wire channels quiet…';
    pushLog('system', 'Campaign begun. Welcome to 1905, ' + name + '. The ' + CITIES[state.char.city].name + ' bazaars whisper of a new power in the shadows.');
    pushLog('system', 'Your powers: ' + (state.char.powers || '(unnamed gifts — the Game Master will improvise)'));
    if (window.AudioEngine) AudioEngine.steamWhistle();
  });
  $('btn-continue').addEventListener('click', () => {
    if (window.AudioEngine) AudioEngine.ensure();
    let latest = null, latestSlot = 0;
    for (let s = 1; s <= 3; s++) {
      const d = loadSlot(s);
      if (d && (!latest || d.savedAt > latest.savedAt)) { latest = d; latestSlot = s; }
    }
    if (latest) { state = latest.state; afterLoad(); pushLog('system', 'Campaign resumed from slot ' + latestSlot + '.'); }
  });
  $('btn-import-start').addEventListener('click', () => { openModal('modal-saves'); renderSaveSlots(); $('import-area').classList.remove('hidden'); });
  $('btn-settings-start').addEventListener('click', openSettings);
}

function openSettings() {
  const s = AIEngine.settings;
  $('set-key').value = s.key;
  $('set-model').value = s.model;
  $('set-base').value = s.base;
  $('set-status').textContent = s.key ? 'Key present — live AI Game Master enabled.' : 'No key: offline rule-based engine active.';
  $('set-status').classList.remove('err');
  openModal('modal-settings');
}

function bindGameScreen() {
  $('btn-execute').addEventListener('click', () => {
    const v = $('action-input').value;
    if (!v.trim()) return;
    $('action-input').value = '';
    executeAction(v);
  });
  $('action-input').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); $('btn-execute').click(); }
  });
  $('btn-mute').addEventListener('click', () => {
    if (window.AudioEngine) { AudioEngine.ensure(); AudioEngine.toggleMute(); }
    updateHUD();
  });
  $('btn-saves').addEventListener('click', () => { renderSaveSlots(); $('export-area').classList.add('hidden'); $('import-area').classList.add('hidden'); openModal('modal-saves'); });
  $('btn-settings').addEventListener('click', openSettings);
  $('btn-menu').addEventListener('click', () => openModal('modal-menu'));
  $('btn-close-menu').addEventListener('click', () => closeModal('modal-menu'));
  $('btn-menu-save').addEventListener('click', () => { closeModal('modal-menu'); renderSaveSlots(); openModal('modal-saves'); });
  $('btn-menu-settings').addEventListener('click', () => { closeModal('modal-menu'); openSettings(); });
  $('btn-menu-arena').addEventListener('click', () => {
    closeModal('modal-menu');
    if (!state) return;
    Arena.start({ type: 'clash', bonus: 0, city: state.char.city, practice: true });
  });
  $('btn-menu-title').addEventListener('click', () => {
    closeModal('modal-menu');
    if (state) saveToSlot(1);
    showScreen('start');
    refreshContinueButton();
  });
  $('cp-close').addEventListener('click', () => { hideCityPanel(); MapView.selected = null; });
  $('cp-move').addEventListener('click', () => {
    if (!MapView.selected || !state) return;
    const target = MapView.selected;
    if (target === state.char.city) { pushLog('system', 'You are already home in ' + CITIES[target].name + '.'); return; }
    state.char.city = target;
    state.treasury = Math.max(0, state.treasury - 100);
    pushLog('system', 'You relocate your operations to ' + CITIES[target].name + '. (₹100 for papers and bribes)');
    updateHUD(); hideCityPanel(); MapView.selected = null;
    if (window.AudioEngine) AudioEngine.uiClick();
  });

  // Butler
  $('butler-toggle').addEventListener('change', (e) => {
    $('butler-controls').classList.toggle('hidden', !e.target.checked);
    if (e.target.checked && window.AudioEngine) AudioEngine.uiClick();
  });
  $('butler-turns').addEventListener('input', () => { $('butler-turns-val').textContent = $('butler-turns').value; });
  $('btn-butler-run').addEventListener('click', butlerRun);

  // Settings modal
  $('btn-close-settings').addEventListener('click', () => closeModal('modal-settings'));
  $('btn-show-key').addEventListener('click', () => {
    const k = $('set-key');
    k.type = k.type === 'password' ? 'text' : 'password';
  });
  $('btn-save-settings').addEventListener('click', () => {
    AIEngine.saveSettings({ key: $('set-key').value, base: $('set-base').value, model: $('set-model').value });
    $('set-status').textContent = 'Saved. ' + (AIEngine.hasKey() ? 'Live AI Game Master enabled.' : 'Offline engine active.');
    $('set-status').classList.remove('err');
    if (window.AudioEngine) AudioEngine.uiClick();
  });
  $('btn-clear-key').addEventListener('click', () => {
    AIEngine.clearKey();
    $('set-key').value = '';
    $('set-status').textContent = 'Key cleared. Offline engine active.';
  });
  $('btn-test-key').addEventListener('click', async () => {
    const st = $('set-status');
    st.textContent = 'Testing connection to NVIDIA NIM…';
    st.classList.remove('err');
    try {
      AIEngine.saveSettings({ key: $('set-key').value, base: $('set-base').value, model: $('set-model').value });
      const reply = await AIEngine.nimChat([{ role: 'user', content: 'Reply with exactly: SHADOW-OK' }], { maxTokens: 10 });
      st.textContent = 'Connected ✓ — model replied: ' + String(reply).slice(0, 40);
    } catch (e) {
      st.textContent = 'Connection failed: ' + (e && e.message || e) + ' — offline engine will be used.';
      st.classList.add('err');
    }
  });

  // Saves modal
  $('btn-close-saves').addEventListener('click', () => closeModal('modal-saves'));
  $('btn-export').addEventListener('click', () => {
    if (!state) return;
    $('export-area').classList.remove('hidden');
    $('import-area').classList.add('hidden');
    $('export-code').value = encodeSave({ savedAt: Date.now(), state });
    $('export-code').select();
  });
  $('btn-copy-code').addEventListener('click', () => {
    const ta = $('export-code');
    ta.select();
    try { document.execCommand('copy'); } catch (e) {}
    if (navigator.clipboard) navigator.clipboard.writeText(ta.value).catch(() => {});
    if (window.AudioEngine) AudioEngine.coin();
  });
  $('btn-import').addEventListener('click', () => {
    $('import-area').classList.toggle('hidden');
    $('export-area').classList.add('hidden');
    if (!$('import-area').classList.contains('hidden')) renderImportSlots();
  });
  $('btn-do-import').addEventListener('click', () => {
    try {
      const j = decodeSave($('import-code').value);
      if (!j || !j.state || !j.state.char) throw new Error('not a campaign code');
      const normalizedState = normalizeLoadedState(j.state);
      if (!normalizedState) throw new Error('invalid campaign state');
      const selBtn = document.querySelector('#import-slot-row .choice.selected');
      const slot = clamp(parseInt((selBtn && selBtn.dataset.slot) || '1', 10) || 1, 1, 3);
      const payload = { savedAt: Number(j.savedAt) || Date.now(), state: normalizedState };
      localStorage.setItem(SAVE_KEYS[slot - 1], JSON.stringify(payload));
      state = normalizedState;
      afterLoad();
      closeModal('modal-saves');
      pushLog('system', 'Campaign imported into slot ' + slot + '.');
      if (window.AudioEngine) AudioEngine.victory();
    } catch (e) {
      alert('Import failed: ' + (e && e.message || e));
    }
  });

  // click outside modal cards closes them
  document.querySelectorAll('.modal').forEach((m) => {
    m.addEventListener('pointerdown', (e) => { if (e.target === m) m.classList.add('hidden'); });
  });
}

function renderImportSlots() {
  const row = $('import-slot-row');
  row.innerHTML = '';
  for (let s = 1; s <= 3; s++) {
    const b = document.createElement('button');
    b.type = 'button';
    b.dataset.slot = String(s);
    b.className = 'choice' + (s === 1 ? ' selected' : '');
    b.textContent = 'Slot ' + s;
    b.onclick = () => {
      row.querySelectorAll('.choice').forEach((x) => x.classList.remove('selected'));
      b.classList.add('selected');
    };
    row.appendChild(b);
  }
}

function refreshContinueButton() {
  let any = false;
  for (let s = 1; s <= 3; s++) if (loadSlot(s)) { any = true; break; }
  $('btn-continue').classList.toggle('hidden', !any);
}

/* ============================== boot ============================== */
function boot() {
  bindStartScreen();
  bindGameScreen();
  refreshContinueButton();
  updateHUD();

  // first-gesture audio unlock
  const unlock = () => {
    if (window.AudioEngine) AudioEngine.ensure();
    window.removeEventListener('pointerdown', unlock);
    window.removeEventListener('keydown', unlock);
  };
  window.addEventListener('pointerdown', unlock);
  window.addEventListener('keydown', unlock);

  // service worker for offline play
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('sw.js').catch(() => {});
    });
  }

  // pause map loop when tab hidden
  document.addEventListener('visibilitychange', () => {
    if (MapView.canvas) MapView.lastT = performance.now();
  });
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
else boot();

/* expose for debugging/tests */
window.OSI = { get state() { return state; }, Arena, MapView, executeAction, newState };
})();