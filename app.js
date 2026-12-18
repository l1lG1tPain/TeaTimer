/* ============================================
   TeaTimer 1.3.1 — логика приложения
   ============================================ */

// ============================================
// Constants & Config
// ============================================
const APP_VERSION = '2.0.0';
const DB_NAME = 'TeaTimerDB';
const DB_VERSION = 1;
// Fallback only — overwritten by teas.json's own strength_multiplier once it
// loads, so the data file stays the single source of truth.
let STRENGTH_MULTIPLIER = { light: 0.8, medium: 1.0, strong: 1.2 };

let TEAS_DATA = null;
let CATEGORIES = [];
let TEAS = [];

// ============================================
// IndexedDB Wrapper
// ============================================
class TeaDB {
  constructor() {
    this.db = null;
  }

  async init() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onerror = () => reject(req.error);
      req.onsuccess = () => { this.db = req.result; resolve(); };
      req.onupgradeneeded = (e) => {
        const db = e.target.result;
        if (!db.objectStoreNames.contains('sessions')) {
          db.createObjectStore('sessions', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('settings')) {
          db.createObjectStore('settings', { keyPath: 'key' });
        }
        if (!db.objectStoreNames.contains('favorites')) {
          db.createObjectStore('favorites', { keyPath: 'teaId' });
        }
        if (!db.objectStoreNames.contains('customTeas')) {
          db.createObjectStore('customTeas', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('presets')) {
          db.createObjectStore('presets', { keyPath: 'id' });
        }
      };
    });
  }

  async getSettings() {
    const defaults = {
      theme: 'system',
      sound_enabled: true,
      vibration_enabled: true,
      keep_screen_on: false,
      default_vessel_ml: 120,
      default_strength: 'medium',
      language: 'ru',
      repeat_alert: true,
      reminder_sound: 'bell-sound',
      bg_keepalive: true,
      last_backup: null,
      backup_snooze_until: null
    };
    try {
      const tx = this.db.transaction('settings', 'readonly');
      const store = tx.objectStore('settings');
      const keys = Object.keys(defaults);
      const result = await Promise.all(keys.map(k => this._get(store, k)));
      result.forEach((val, i) => { if (val !== undefined && val !== null) defaults[keys[i]] = val; });
    } catch (e) { console.warn('Settings read error', e); }
    return defaults;
  }

  async setSetting(key, value) {
    const tx = this.db.transaction('settings', 'readwrite');
    const store = tx.objectStore('settings');
    store.put({ key, value });
    return new Promise((res, rej) => { tx.oncomplete = res; tx.onerror = rej; });
  }

  async getSessions() {
    const tx = this.db.transaction('sessions', 'readonly');
    const store = tx.objectStore('sessions');
    return new Promise((res, rej) => {
      const req = store.getAll();
      req.onsuccess = () => res(req.result || []);
      req.onerror = rej;
    });
  }

  async saveSession(session) {
    const tx = this.db.transaction('sessions', 'readwrite');
    const store = tx.objectStore('sessions');
    store.put(session);
    return new Promise((res, rej) => { tx.oncomplete = res; tx.onerror = rej; });
  }

  async deleteSession(id) {
    const tx = this.db.transaction('sessions', 'readwrite');
    const store = tx.objectStore('sessions');
    store.delete(id);
    return new Promise((res, rej) => { tx.oncomplete = res; tx.onerror = rej; });
  }

  // Оценки чаёв лежат в store 'settings' под ключами 'tea_rating:<id>' (без смены схемы БД)
  async getTeaRatings() {
    const tx = this.db.transaction('settings', 'readonly');
    const store = tx.objectStore('settings');
    return new Promise((res, rej) => {
      const req = store.getAll();
      req.onsuccess = () => {
        const out = {};
        (req.result || []).forEach(r => {
          if (typeof r.key === 'string' && r.key.startsWith('tea_rating:')) out[r.key.slice(11)] = r.value;
        });
        res(out);
      };
      req.onerror = rej;
    });
  }

  async getFavorites() {
    const tx = this.db.transaction('favorites', 'readonly');
    const store = tx.objectStore('favorites');
    return new Promise((res, rej) => {
      const req = store.getAll();
      req.onsuccess = () => res((req.result || []).map(r => r.teaId));
      req.onerror = rej;
    });
  }

  async toggleFavorite(teaId) {
    const tx = this.db.transaction('favorites', 'readwrite');
    const store = tx.objectStore('favorites');
    const existing = await new Promise((res, rej) => {
      const r = store.get(teaId);
      r.onsuccess = () => res(r.result);
      r.onerror = rej;
    });
    if (existing) store.delete(teaId);
    else store.put({ teaId });
    return new Promise((res, rej) => { tx.oncomplete = () => res(!existing); tx.onerror = rej; });
  }

  async getCustomTeas() {
    const tx = this.db.transaction('customTeas', 'readonly');
    const store = tx.objectStore('customTeas');
    return new Promise((res, rej) => {
      const req = store.getAll();
      req.onsuccess = () => res(req.result || []);
      req.onerror = rej;
    });
  }

  async saveCustomTea(tea) {
    const tx = this.db.transaction('customTeas', 'readwrite');
    const store = tx.objectStore('customTeas');
    store.put(tea);
    return new Promise((res, rej) => { tx.oncomplete = res; tx.onerror = rej; });
  }

  async deleteCustomTea(id) {
    const tx = this.db.transaction('customTeas', 'readwrite');
    tx.objectStore('customTeas').delete(id);
    return new Promise((res, rej) => { tx.oncomplete = res; tx.onerror = rej; });
  }

  async deletePreset(id) {
    const tx = this.db.transaction('presets', 'readwrite');
    tx.objectStore('presets').delete(id);
    return new Promise((res, rej) => { tx.oncomplete = res; tx.onerror = rej; });
  }

  async getPresets() {
    const tx = this.db.transaction('presets', 'readonly');
    const store = tx.objectStore('presets');
    return new Promise((res, rej) => {
      const req = store.getAll();
      req.onsuccess = () => res(req.result || []);
      req.onerror = rej;
    });
  }

  async savePreset(preset) {
    const tx = this.db.transaction('presets', 'readwrite');
    const store = tx.objectStore('presets');
    store.put(preset);
    return new Promise((res, rej) => { tx.oncomplete = res; tx.onerror = rej; });
  }

  _get(store, key) {
    return new Promise((res, rej) => {
      const r = store.get(key);
      r.onsuccess = () => res(r.result?.value);
      r.onerror = rej;
    });
  }
}

const db = new TeaDB();

// ============================================
// Utilities
// ============================================
function generateId() {
  return Date.now().toString(36) + Math.random().toString(36).substr(2, 5);
}

function formatTime(totalSeconds) {
  const m = Math.floor(totalSeconds / 60);
  const s = totalSeconds % 60;
  return m + ':' + String(s).padStart(2, '0');
}

function formatDuration(minutes) {
  if (minutes < 60) return minutes + ' мин';
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h + ' ч ' + (m > 0 ? m + ' мин' : '');
}

function generateScenario(tea, strength, numInfusions) {
  const mult = STRENGTH_MULTIPLIER[strength] || 1.0;
  const base = Math.round(tea.first_steep_seconds * mult);
  const times = [];
  const max = Math.min(numInfusions, tea.max_infusions);
  for (let i = 0; i < max; i++) {
    times.push(base + tea.steep_increment_seconds * i);
  }
  return times;
}

function calcGrams(tea, vesselMl) {
  return Math.round(tea.gaiwan_ratio_g_per_100ml * vesselMl / 100 * 10) / 10;
}

function getCategory(id) {
  return CATEGORIES.find(c => c.id === id) || CATEGORIES[0];
}

function getTea(id) {
  return TEAS.find(t => t.id === id);
}

function escapeHtml(str) {
  if (str == null) return '';
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}

// ============================================
// App State
// ============================================
const state = {
  currentScreen: 'home',
  navStack: [],
  settings: null,
  teaRatings: {},
  historyPeriod: 'week',
  currentTea: null,
  currentScenario: null,
  currentSession: null,
  timerInterval: null,
  timerTotal: 0,
  timerRunning: false,
  timerTargetEnd: null, // timestamp when timer should finish
  wakeLock: null,
  searchQuery: '',
  activeCategory: 'all',
  customScenarioTimes: [],
  customScenarioName: '',
  favorites: [],
  sessions: [],
  presets: [],
  todayMood: null,
  teaForm: null,
  storagePersisted: false
};

// ============================================
// Theme Management
// ============================================
function applyTheme() {
  const theme = state.settings?.theme || 'system';
  const root = document.documentElement;
  if (theme === 'light') root.setAttribute('data-theme', 'light');
  else if (theme === 'dark') root.setAttribute('data-theme', 'dark');
  else root.removeAttribute('data-theme');
}

// ============================================
// Navigation
// ============================================
// Root screens fully reset the stack (they're reached via bottom-nav tabs,
// not drill-down). Everything else pushes on top, and both the in-app "←"
// buttons and the hardware/gesture back button pop it one level at a time
// via the real browser History API — a single "prevScreen" slot can't do
// that correctly past two levels deep (e.g. tea → session → custom would
// bounce back and forth between the last two screens instead of unwinding).
const ROOT_SCREENS = ['home', 'catalog', 'history', 'settings'];

function navigate(screen, params = {}) {
  _leaveScreen(screen);

  if (ROOT_SCREENS.includes(screen)) {
    state.navStack = [{ screen, params }];
  } else {
    const top = state.navStack[state.navStack.length - 1];
    if (top && top.screen === screen) {
      state.navStack[state.navStack.length - 1] = { screen, params };
    } else {
      state.navStack.push({ screen, params });
    }
  }

  history.pushState({ depth: state.navStack.length }, '', location.pathname + location.search);
  _renderTop();
}

function _leaveScreen(nextScreen) {
  // Pause timer when leaving timer screen (keeps timerTargetEnd for resume)
  if (state.currentScreen === 'timer' && nextScreen !== 'timer') {
    stopTimerLoops();
    state.timerRunning = false;
    releaseWakeLock();
  }
}

function _renderTop() {
  const top = state.navStack[state.navStack.length - 1] || { screen: 'home', params: {} };
  const screen = top.screen;
  const params = top.params || {};
  state.currentScreen = screen;
  const _t = document.getElementById('app-toast'); if (_t) _t.remove();

  // Hide all screens
  document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
  document.querySelectorAll('.timer-screen').forEach(s => s.classList.remove('active'));

  // Show target screen
  const target = document.getElementById('screen-' + screen);
  if (target) target.classList.add('active');

  // Update nav
  updateBottomNav(screen);

  // Render screen content
  if (screen === 'home') renderHome();
  else if (screen === 'catalog') renderCatalog();
  else if (screen === 'tea-detail') renderTeaDetail(params.teaId);
  else if (screen === 'session-setup') renderSessionSetup(params.teaId);
  else if (screen === 'custom-scenario') renderCustomScenario();
  else if (screen === 'timer') renderTimer();
  else if (screen === 'history') renderHistory();
  else if (screen === 'settings') renderSettings();

  window.scrollTo(0, 0);
}

function updateBottomNav(screen) {
  const navMap = { home: 0, catalog: 1, history: 2, settings: 3 };
  const idx = navMap[screen];
  document.querySelectorAll('.nav-item').forEach((item, i) => {
    item.classList.toggle('active', i === idx);
  });
  const nav = document.querySelector('.bottom-nav');
  if (nav) nav.style.display = (screen === 'timer' || screen === 'session-setup' || screen === 'custom-scenario' || screen === 'tea-detail') ? 'none' : 'flex';
}

// UI "←" buttons: consume one real history entry so they stay in lockstep
// with the hardware/gesture back button below.
function goBack() {
  if (state.navStack.length > 1) {
    history.back();
  } else {
    navigate('home');
  }
}

// Hardware/gesture back button (Android, browser back): pop our stack in
// lockstep with the browser's own session history instead of re-deriving
// "where we came from" ourselves.
window.addEventListener('popstate', () => {
  const willPop = state.navStack.length > 1;
  const nextScreen = willPop
    ? state.navStack[state.navStack.length - 2].screen
    : (state.navStack[0] ? state.navStack[0].screen : 'home');
  // Same cleanup as navigate(): a hardware/gesture back press while the
  // brew timer is running is the one way to leave the timer screen without
  // going through pourTea()/skipInfusion()/finishSession(), so it needs the
  // same "stop the interval, release the wake lock" treatment or the timer
  // keeps ticking invisibly against a screen nobody can see anymore.
  _leaveScreen(nextScreen);
  if (willPop) state.navStack.pop();
  _renderTop();
});

// ============================================
// Screen: Home
// ============================================

// ============================================
// «Что заварить сегодня»
// ============================================
const MOODS = [
  { id: 'energy',  label: 'Бодрость',     cats: { green: 10, white: 7, oolong_light: 9, red: 6, yellow: 6 }, tags: ['свежий', 'цветочный'], why: 'бодрит' },
  { id: 'calm',    label: 'Спокойствие',  cats: { white: 10, yellow: 8, oolong_light: 7, puerh_shou: 8, heicha: 7 }, tags: ['мягкий', 'сладкий', 'нежный'], why: 'для спокойствия' },
  { id: 'warm',    label: 'Согреться',    cats: { red: 10, oolong_dark: 9, puerh_shou: 9, heicha: 8 }, tags: ['пряный', 'плотный', 'сладкий'], why: 'согревает' },
  { id: 'fresh',   label: 'Освежиться',   cats: { green: 10, white: 8, yellow: 7, oolong_light: 8, puerh_sheng: 5 }, tags: ['свежий', 'лёгкий', 'цветочный'], why: 'освежает' },
  { id: 'evening', label: 'На вечер',     cats: { puerh_shou: 10, heicha: 10, white: 6 }, tags: ['мягкий', 'сладкий', 'землистый', 'выдержанный'], why: 'для вечера', allow: t => t.category !== 'white' || /выдержан|шоу мэй|гун мэй|лао бай/i.test((t.tags || []).join(' ') + ' ' + t.name_ru) }
];
function defaultMood() {
  const h = new Date().getHours();
  return h < 11 ? 'energy' : h < 16 ? 'fresh' : h < 20 ? 'warm' : 'evening';
}
function daySeed() {
  const d = new Date(); return d.getFullYear() * 400 + d.getMonth() * 31 + d.getDate();
}
function hashStr(str) { let h = 0; for (let i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) | 0; return Math.abs(h); }

function suggestTeas(moodId, n = 3) {
  const mood = MOODS.find(m => m.id === moodId) || MOODS[0];
  const now = Date.now();
  const last = {};
  (state.sessions || []).forEach(s => { const t = new Date(s.start_time).getTime(); if (!last[s.tea_id] || t > last[s.tea_id]) last[s.tea_id] = t; });
  const favs = new Set(state.favorites || []);
  const scored = TEAS.map(t => {
    let sc = (mood.cats[t.category] || 0) * 10;
    if (!sc || (mood.allow && !mood.allow(t))) return null;
    const tg = (t.tags || []).map(x => x.toLowerCase());
    mood.tags.forEach(x => { if (tg.some(y => y.includes(x))) sc += 6; });
    if (favs.has(t.id)) sc += 8;
    const r = RatingService.displayRating(t.id); if (r) sc += (r.value - 3) * 4;
    const l = last[t.id];
    let reason = mood.why;
    if (!l) { sc += 5; reason = mood.why + ' · ещё не пробовали'; }
    else {
      const days = (now - l) / 864e5;
      if (days < 2) sc -= 25; else if (days > 10) { sc += 6; reason = mood.why + ' · давно не пили'; }
    }
    if (favs.has(t.id) && l) reason = mood.why + ' · из избранного';
    sc += (hashStr(t.id + daySeed() + mood.id) % 17);   // ежедневная «встряска»
    return { t, sc, reason };
  }).filter(Boolean).sort((a, b) => b.sc - a.sc);
  // разнообразие: не больше двух чаёв одного вида
  const out = [], per = {};
  for (const x of scored) {
    if ((per[x.t.category] || 0) >= 2) continue;
    per[x.t.category] = (per[x.t.category] || 0) + 1;
    out.push(x); if (out.length >= n) break;
  }
  return out;
}
function todayCardHtml() {
  const mood = state.todayMood || defaultMood();
  const picks = suggestTeas(mood);
  return `
    <div class="today-chips">
      ${MOODS.map(m => `<button class="chip ${m.id === mood ? 'chip-active' : 'chip-inactive'}" onclick="setTodayMood('${m.id}')">${m.label}</button>`).join('')}
    </div>
    <div class="today-list">
      ${picks.map(p => {
        const cat = getCategory(p.t.category);
        return `<div class="tea-card-mini" onclick="navigate('tea-detail', {teaId:'${p.t.id}'})">
          <span class="gem" style="--c:${cat.accent}"></span>
          <div class="info"><span class="name">${escapeHtml(p.t.name_ru)}</span>
          <span class="meta">${escapeHtml(p.reason)} · ${cat.name_ru} · ${p.t.temperature_min}–${p.t.temperature_max}°C</span></div>
          <span class="count">${p.t.max_infusions} пр.</span></div>`;
      }).join('')}
    </div>`;
}
function setTodayMood(id) {
  state.todayMood = id;
  const host = document.getElementById('today-card');
  if (host) host.innerHTML = todayCardHtml();
}

function renderHome() {
  const container = document.getElementById('screen-home');
  if (!container) return;

  const now = new Date();
  const dateStr = now.toLocaleDateString('ru-RU', { weekday: 'long', day: 'numeric', month: 'long' });

  // FIX: copy array before sorting to avoid mutating state
  const sortedSessions = state.sessions && state.sessions.length > 0
    ? [...state.sessions].sort((a, b) => new Date(b.start_time) - new Date(a.start_time))
    : [];

  const lastSession = sortedSessions.length > 0 ? sortedSessions[0] : null;
  const lastTea = lastSession ? getTea(lastSession.tea_id) : null;
  const quickBrewSubtitle = lastTea
    ? `последний: ${lastTea.name_ru}, ${lastSession.strength === 'light' ? 'лёгкая' : lastSession.strength === 'strong' ? 'крепкая' : 'средняя'}, ${lastSession.infusion_log?.length || 0} пр.`
    : 'выберите чай из каталога';

  // Get teas for "At Hand" — favorites + recently used
  const favIds = new Set(state.favorites || []);
  const recentIds = sortedSessions.slice(0, 10).map(s => s.tea_id);

  let handIds = [...favIds];
  for (const id of recentIds) {
    if (!handIds.includes(id)) handIds.push(id);
  }
  handIds = handIds.slice(0, 4);

  const handTeas = handIds.map(id => getTea(id)).filter(Boolean);
  for (let i = 0; handTeas.length < 4 && i < TEAS.length; i++) {
    const t = TEAS[i];
    if (t && !handTeas.includes(t)) handTeas.push(t);
  }

  // Weekly stats
  const weekAgo = new Date(); weekAgo.setDate(weekAgo.getDate() - 7);
  const weekSessions = state.sessions ? state.sessions.filter(s => new Date(s.start_time) > weekAgo) : [];
  const weekCount = weekSessions.length;
  const weekMinutes = weekSessions.reduce((sum, s) => {
    const start = new Date(s.start_time);
    const end = s.end_time ? new Date(s.end_time) : new Date(start.getTime() + 30*60000);
    return sum + Math.round((end - start) / 60000);
  }, 0);

  const teaCounts = {};
  weekSessions.forEach(s => { teaCounts[s.tea_name_snapshot] = (teaCounts[s.tea_name_snapshot] || 0) + 1; });
  const topTea = Object.entries(teaCounts).sort((a, b) => b[1] - a[1])[0]?.[0] || '—';

  container.innerHTML = `
    <div class="screen-content">
      <div style="margin-bottom: 20px;">
        <span class="overline">${dateStr}</span>
        <h1 class="page-title lg">Что заварим?</h1>
      </div>

      <button class="hero-btn" onclick="handleQuickBrew()">
        <span class="hero-text">
          <span class="title">Заварить</span>
          <span class="subtitle">${escapeHtml(quickBrewSubtitle)}</span>
        </span>
        <svg class="hero-art" width="92" height="60" viewBox="0 0 130 84" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M58 24C52.5 18 63.5 12.5 58 5"/><path d="M76 26C70.5 20 81.5 14.5 76 7"/><path d="M62 44H110L106 57Q86 61 66 57Z"/><path d="M110 46.5L121 41.5"/><path d="M68 43H104"/><path d="M72 43Q86 32.5 100 43"/><rect x="6" y="59" width="118" height="10" rx="2.5"/><path d="M26 69H42V76.5H26Z"/><path d="M92 69H108V76.5H92Z"/><path d="M14 46H48L44 57Q31 60.5 18 57Z"/><path d="M16.5 42.5Q31 34.5 45.5 42.5"/><circle cx="31" cy="33" r="3"/></svg>
      </button>

      ${backupDue() ? `
      <div class="backup-banner mt-20">
        <div><b>Сохраните копию данных</b><span>История и оценки хранятся только в этом браузере</span></div>
        <div class="bb-actions"><button class="btn-primary sm" onclick="exportData()">Сохранить</button><button class="btn-secondary sm" onclick="snoozeBackup()">Позже</button></div>
      </div>` : ''}

      <div style="margin-top: 20px; display:flex;flex-direction:column;gap:12px;">
        <span class="overline">Что заварить сегодня</span>
        <div id="today-card" class="today-card">${todayCardHtml()}</div>
      </div>

      <div style="margin-top: 20px; display:flex;flex-direction:column;gap:12px;">
        <span class="overline">Под рукой</span>
        <div style="display:flex;flex-direction:column;gap:8px;">
          ${handTeas.map(tea => {
            const cat = getCategory(tea.category);
            const infusions = tea.max_infusions;
            return `
            <div class="tea-card-mini" onclick="navigate('tea-detail', {teaId:'${tea.id}'})">
              <span class="gem" style="--c:${cat.accent}"></span>
              <div class="info">
                <span class="name">${escapeHtml(tea.name_ru)}</span>
                <span class="meta">${tea.name_cn ? escapeHtml(tea.name_cn) + ' · ' : ''}${cat.name_ru} · ${tea.temperature_min}–${tea.temperature_max}°C</span>
              </div>
              <span class="count">${infusions} пр.</span>
            </div>
            `;
          }).join('')}
        </div>
      </div>

      ${weekCount > 0 ? `
      <div class="stats-banner mt-20" onclick="navigate('history')">
        <div class="text">
          <span class="title">За неделю — ${weekCount} чаепитий</span>
          <span class="subtitle">${formatDuration(weekMinutes)} · чаще всего ${escapeHtml(topTea)}</span>
        </div>
        <span class="arrow">→</span>
      </div>
      ` : ''}
    </div>
  `;
}

function handleQuickBrew() {
  const sortedSessions = state.sessions ? [...state.sessions].sort((a, b) => new Date(b.start_time) - new Date(a.start_time)) : [];
  const lastSession = sortedSessions.length > 0 ? sortedSessions[0] : null;
  if (lastSession) {
    navigate('session-setup', { teaId: lastSession.tea_id });
  } else {
    navigate('catalog');
  }
}

// ============================================
// Screen: Catalog
// ============================================
// ============================================
// Умный поиск: слитно/раздельно, ё/е, латиница ↔ кириллица, опечатки,
// синонимы, теги и слова из описания
// ============================================
const _CYR2LAT = { а:'a',б:'b',в:'v',г:'g',д:'d',е:'e',ж:'zh',з:'z',и:'i',й:'i',к:'k',л:'l',м:'m',н:'n',о:'o',п:'p',р:'r',с:'s',т:'t',у:'u',ф:'f',х:'h',ц:'c',ч:'ch',ш:'sh',щ:'sh',ы:'i',э:'e',ю:'yu',я:'ya' };
const _SEARCH_SYN = [
  [/^(пуер|пуэр|пу|puer|puerh)$/, 'пуэр'], [/^(олонг|олун|улонг|улун|oolong|ulong|wulong)$/, 'улун'],
  [/^(чорн|черн|black)\w*$/, 'красн'], [/^(зелен|green)\w*$/, 'зелен'], [/^(белы|бела|white)\w*$/, 'бел'],
  [/^(жасмин|jasmine|моли)\w*$/, 'жасмин'], [/^(молочн|milk)\w*$/, 'молочн'], [/^(дикорос|дики)\w*$/, 'дик']
];

function sNorm(str) {
  return String(str || '').toLowerCase().replace(/ё/g, 'е').replace(/[ьъ’'`´"«»]/g, '').replace(/й/g, 'и')
    .replace(/(.)\1+/g, '$1').replace(/[^a-z0-9а-я㐀-鿿\s]/g, ' ').replace(/\s+/g, ' ').trim();
}
const sKey = str => sNorm(str).replace(/\s/g, '');
function cyr2lat(k) {
  return k.replace(/чж/g, 'zh').replace(/цз/g, 'z').replace(/[а-я]/g, c => _CYR2LAT[c] || c).replace(/(.)\1+/g, '$1');
}
function lat2cyr(k) {
  return k.replace(/ong|ung/g, 'ун').replace(/ing/g, 'ин').replace(/ang/g, 'ан').replace(/eng/g, 'эн')
    .replace(/zh/g, 'чж').replace(/ch/g, 'ч').replace(/sh/g, 'ш').replace(/yu/g, 'ю').replace(/ya/g, 'я').replace(/yi/g, 'и')
    .replace(/[a-z]/g, c => ({a:'а',b:'б',c:'ц',d:'д',e:'е',f:'ф',g:'г',h:'х',i:'и',j:'ц',k:'к',l:'л',m:'м',n:'н',o:'о',p:'п',q:'ч',r:'р',s:'с',t:'т',u:'у',v:'в',w:'в',x:'с',y:'и',z:'з'}[c])).replace(/(.)\1+/g, '$1');
}
// «Фонетический» ключ: латиница к кириллице-упрощённой, чтобы «hong» ≈ «хун», «Bai» ≈ «бай»
function sPhon(k) { return /[a-z]/.test(k) ? lat2cyr(k) : k; }

// Минимальное расстояние от запроса до любой подстроки текста (опечатки)
function approxSub(q, text, maxD) {
  const m = q.length, n = text.length;
  if (!m || !n) return 99;
  let prev = new Array(n + 1).fill(0), cur = new Array(n + 1);
  for (let i = 1; i <= m; i++) {
    cur[0] = i;
    for (let j = 1; j <= n; j++) {
      const c = q[i - 1] === text[j - 1] ? 0 : 1;
      cur[j] = Math.min(prev[j - 1] + c, prev[j] + 1, cur[j - 1] + 1);
    }
    [prev, cur] = [cur, prev];
  }
  let best = 99;
  for (let j = 0; j <= n; j++) if (prev[j] < best) best = prev[j];
  return best <= maxD ? best : 99;
}

function teaSearchIndex(tea) {
  if (tea._si && tea._siSrc === tea.description_ru + '|' + tea.name_ru) return tea._si;
  const cat = getCategory(tea.category) || {};
  const names = [tea.name_ru, tea.name_en, tea.name_cn].concat(tea.aliases || []).filter(Boolean);
  const nameKeys = [];
  names.forEach(n => {
    const k = sKey(n); if (!k) return;
    nameKeys.push(k, sPhon(k), cyr2lat(k));
    // отдельные слова названия тоже ищутся (Хун, Пао…)
  });
  const words = names.flatMap(n => sNorm(n).split(' ')).filter(w => w.length > 1);
  const wordKeys = words.flatMap(w => [w, sPhon(w), cyr2lat(w)]);
  const tagWords = (tea.tags || []).flatMap(t => sNorm(t).split(' ')).filter(w => w.length > 1);
  const catWords = sNorm([cat.name_ru, cat.name_cn, cat.hint_ru, cat.name_en].filter(Boolean).join(' ')).split(' ').filter(w => w.length > 1);
  const descWords = sNorm(tea.description_ru || '').split(' ').filter(w => w.length > 2);
  const hasCn = /[㐀-鿿]/.test(names.join(''));
  tea._si = { nameKeys: [...new Set(nameKeys)], wordKeys: [...new Set(wordKeys)], tagWords, catWords, descWords, cn: names.filter(n => /[㐀-鿿]/.test(n)).join(''), hasCn };
  tea._siSrc = tea.description_ru + '|' + tea.name_ru;
  return tea._si;
}

function stemOf(w) { return w.length >= 6 ? w.slice(0, w.length - 2) : (w.length === 5 ? w.slice(0, 4) : w); }

// Оценка одного слова запроса по чаю: чем выше — тем лучше, 0 — не подошло
function scoreToken(tok, si) {
  let best = 0;
  const forms = [...new Set([tok, sPhon(tok), cyr2lat(tok)])];
  if (/[㐀-鿿]/.test(tok)) return si.cn.includes(tok) ? 95 : 0;
  for (const f of forms) {
    if (f.length < 2) continue;
    for (const nk of si.wordKeys) {
      if (nk === f) best = Math.max(best, 100);
      else if (nk.startsWith(f)) best = Math.max(best, 88);
      else if (f.length >= 3 && nk.includes(f)) best = Math.max(best, 70);
    }
    if (best >= 100) return best;
    for (const nk of si.nameKeys) {
      if (nk === f) best = Math.max(best, 100);
      else if (nk.startsWith(f)) best = Math.max(best, 92);
      else if (nk.includes(f)) best = Math.max(best, 78);
    }
  }
  if (best) return best;
  const st = stemOf(tok);
  if (tok.length >= 3) {
    if (si.tagWords.some(w => w.startsWith(st))) best = Math.max(best, 72);
    if (si.catWords.some(w => w.startsWith(st))) best = Math.max(best, 86);
    if (si.descWords.some(w => w.startsWith(st))) best = Math.max(best, 34);
  }
  if (best) return best;
  // опечатки: допускаем 1 ошибку для 4–6 букв и 2 для длинных
  const d = tok.length >= 7 ? 2 : (tok.length >= 4 ? 1 : 0);
  if (d) {
    for (const f of forms) {
      for (const nk of si.nameKeys) {
        const dist = approxSub(f, nk, d);
        if (dist <= d) best = Math.max(best, 66 - dist * 8);
      }
    }
    if (!best) {
      for (const w of [...si.tagWords, ...si.catWords]) {
        const dist = approxSub(tok, w.slice(0, tok.length + 1), d);
        if (dist <= d) best = Math.max(best, 40 - dist * 6);
      }
    }
  }
  return best;
}

function teaSearchScore(tea, qNorm, qKey) {
  const si = teaSearchIndex(tea);
  let tokens = qNorm.split(' ').filter(Boolean);
  _SEARCH_SYN.forEach(([re, to]) => { tokens = tokens.map(t => t.replace(re, to)); });
  // 1) весь запрос как одно слово (слитное написание «дахунпао», «бай му дань»)
  let whole = 0;
  const forms = [...new Set([qKey, sPhon(qKey), cyr2lat(qKey)])];
  if (qKey.length >= 3 && !/[㐀-鿿]/.test(qKey)) {
    for (const f of forms) {
      for (const nk of si.nameKeys) {
        if (nk === f) whole = Math.max(whole, 130);
        else if (nk.startsWith(f)) whole = Math.max(whole, 112);
        else if (nk.includes(f)) whole = Math.max(whole, 95);
        else {
          const d = f.length >= 8 ? 2 : (f.length >= 5 ? 1 : 0);
          if (d) { const dist = approxSub(f, nk, d); if (dist <= d) whole = Math.max(whole, 80 - dist * 10); }
        }
      }
    }
  }
  // 2) по словам запроса: все должны найтись
  let sum = 0, ok = tokens.length > 0;
  for (const t of tokens) {
    const sc = scoreToken(t, si);
    if (!sc) { ok = false; break; }
    sum += sc;
  }
  const byTok = ok ? sum / tokens.length + Math.min(10, tokens.length * 3) : 0;
  return Math.max(whole, byTok);
}

function catalogFiltered() {
  const qNorm = sNorm(state.searchQuery);
  let list = TEAS;
  if (state.activeCategory !== 'all') list = list.filter(t => t.category === state.activeCategory);
  if (!qNorm) return list;
  const qKey = qNorm.replace(/\s/g, '');
  return list
    .map(t => ({ t, sc: teaSearchScore(t, qNorm, qKey) }))
    .filter(x => x.sc > 0)
    .sort((a, b) => b.sc - a.sc)
    .map(x => x.t);
}

function catalogListHtml() {
  const filtered = catalogFiltered();
  if (!filtered.length) return '<div class="empty-state"><p class="font-display">Ничего не найдено</p><span>Попробуйте другое название или сбросьте фильтр</span></div>';
  return '<div class="panel flush">' + filtered.map(tea => {
    const cat = getCategory(tea.category);
    return `
      <div class="list-row" onclick="navigate('tea-detail', {teaId:'${tea.id}'})">
        <span class="gem" style="--c:${cat.accent}"></span>
        <div class="row-content">
          <span class="row-title">${escapeHtml(tea.name_ru)}</span>
          <span class="row-meta">${tea.name_cn ? escapeHtml(tea.name_cn) + ' · ' : ''}${cat.name_ru} · ${tea.temperature_min}–${tea.temperature_max}°C</span>
        </div>
        ${ratingBadge(tea.id)}
        <span class="row-badge">${tea.max_infusions} пр.</span>
      </div>`;
  }).join('') + '</div>';
}

// Обновляем только список — поле поиска остаётся на месте, клавиатура не закрывается
function updateCatalogList() {
  const host = document.getElementById('catalog-list');
  if (host) host.innerHTML = catalogListHtml();
}

function onCatalogSearch(value) {
  state.searchQuery = value;
  updateCatalogList();
}

function setCatalogCategory(id) {
  state.activeCategory = id;
  document.querySelectorAll('#catalog-chips .chip').forEach(ch => {
    const on = ch.dataset.cat === id;
    ch.classList.toggle('chip-active', on);
    ch.classList.toggle('chip-inactive', !on);
  });
  updateCatalogList();
}

function renderCatalog() {
  const container = document.getElementById('screen-catalog');
  if (!container) return;
  const catFilter = state.activeCategory;

  container.innerHTML = `
    <div class="screen-content">
      <h1 class="page-title">Каталог</h1>

      <div class="search-box mb-16">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="var(--text-muted)" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></svg>
        <input type="search" enterkeyhint="search" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="Название, вкус, 汉字 — как удобно" value="${escapeHtml(state.searchQuery)}" oninput="onCatalogSearch(this.value)">
      </div>

      <div id="catalog-chips" style="display:flex;flex-wrap:wrap;gap:8px;margin-bottom:18px;">
        <span class="chip ${catFilter === 'all' ? 'chip-active' : 'chip-inactive'}" data-cat="all" onclick="setCatalogCategory('all')">Все ${TEAS.length}</span>
        ${CATEGORIES.map(c => `
          <span class="chip ${catFilter === c.id ? 'chip-active' : 'chip-inactive'}" data-cat="${c.id}" onclick="setCatalogCategory('${c.id}')">${escapeHtml(c.name_ru)}</span>
        `).join('')}
      </div>

      <div id="catalog-list">${catalogListHtml()}</div>

      <button class="btn-secondary btn-dashed mt-20" style="width:100%;height:58px;" onclick="showAddTeaForm()">
        + Добавить свой чай
      </button>
    </div>
  `;
}

// ============================================
// Свой чай: добавление / правка / удаление
// ============================================
async function mergeCustomTeas() {
  try {
    const custom = await db.getCustomTeas();
    TEAS = TEAS.filter(t => !t.is_custom).concat(custom);
  } catch (e) { console.warn('custom teas', e); }
}

function closeTeaSheet() {
  const el = document.getElementById('tea-sheet');
  if (!el) return;
  el.classList.remove('open');
  setTimeout(() => el.remove(), 260);
}

function showAddTeaForm(editId) {
  closeTeaSheet();
  const t = editId ? getTea(editId) : null;
  const d = t || { name_ru: '', name_cn: '', name_en: '', category: (CATEGORIES[0] || {}).id, temperature_min: 90, temperature_max: 95,
    gaiwan_ratio_g_per_100ml: 5, rinse_recommended: false, first_steep_seconds: 20, steep_increment_seconds: 5, max_infusions: 7, description_ru: '', tags: [] };
  state.teaForm = { cat: d.category, rinse: !!d.rinse_recommended, editId: t ? t.id : null };
  const num = (id, label, val, min, max, step, unit) => `
    <label class="fld"><span>${label}</span>
      <span class="fld-in"><input id="${id}" type="number" inputmode="decimal" min="${min}" max="${max}" step="${step}" value="${val}"><em>${unit}</em></span>
    </label>`;
  const sheet = document.createElement('div');
  sheet.id = 'tea-sheet';
  sheet.className = 'sheet';
  sheet.style.setProperty('--c', getCategory(d.category).accent);
  sheet.innerHTML = `
    <div class="sheet-backdrop" onclick="closeTeaSheet()"></div>
    <div class="sheet-panel" role="dialog" aria-label="Свой чай">
      <div class="sheet-grab"></div>
      <div class="sheet-head"><span class="gem lg" id="tf-gem" style="--c:${getCategory(d.category).accent}"></span>
        <div><h2>${t ? 'Изменить чай' : 'Свой чай'}</h2><span>Появится в каталоге и в сценариях</span></div></div>

      <label class="fld"><span>Название *</span><span class="fld-in"><input id="tf-name" type="text" maxlength="40" placeholder="Например, Да Хун Пао" value="${escapeHtml(d.name_ru)}"></span></label>
      <div class="fld-row">
        <label class="fld"><span>Иероглифы</span><span class="fld-in"><input id="tf-cn" type="text" maxlength="20" placeholder="大红袍" value="${escapeHtml(d.name_cn || '')}"></span></label>
        <label class="fld"><span>Латиницей</span><span class="fld-in"><input id="tf-en" type="text" maxlength="40" placeholder="Da Hong Pao" value="${escapeHtml(d.name_en || '')}"></span></label>
      </div>

      <span class="overline">Вид чая</span>
      <div class="tf-cats" id="tf-cats">
        ${CATEGORIES.map(c => `<span class="chip ${c.id === d.category ? 'chip-active' : 'chip-inactive'}" data-cat="${c.id}" onclick="setTeaFormCat('${c.id}')">${escapeHtml(c.name_ru)}</span>`).join('')}
      </div>

      <div class="fld-row">
        ${num('tf-tmin', 'Вода от', d.temperature_min, 60, 100, 1, '°C')}
        ${num('tf-tmax', 'Вода до', d.temperature_max, 60, 100, 1, '°C')}
      </div>
      <div class="fld-row">
        ${num('tf-ratio', 'Заварка', d.gaiwan_ratio_g_per_100ml, 0.5, 15, 0.5, 'г/100 мл')}
        ${num('tf-max', 'Проливов', d.max_infusions, 1, 20, 1, 'макс.')}
      </div>
      <div class="fld-row">
        ${num('tf-first', 'Первый пролив', d.first_steep_seconds, 3, 600, 1, 'сек')}
        ${num('tf-inc', 'Каждый следующий', d.steep_increment_seconds, 0, 120, 1, '+ сек')}
      </div>

      <button type="button" class="tf-switch ${d.rinse_recommended ? 'on' : ''}" id="tf-rinse" onclick="toggleTeaFormRinse(this)"><i></i><span>Нужна промывка</span></button>

      <label class="fld"><span>Теги через запятую</span><span class="fld-in"><input id="tf-tags" type="text" maxlength="80" placeholder="сладкий, цветочный" value="${escapeHtml((d.tags || []).join(', '))}"></span></label>
      <label class="fld"><span>Заметка</span><textarea id="tf-desc" class="sheet-note" rows="2" placeholder="Вкус, происхождение…">${escapeHtml(d.description_ru || '')}</textarea></label>

      <p class="tf-err" id="tf-err" hidden></p>
      <div class="sheet-actions">
        <button class="btn-primary sm" onclick="saveTeaForm()">${t ? 'Сохранить' : 'Добавить чай'}</button>
        <button class="btn-secondary" onclick="closeTeaSheet()">Отмена</button>
      </div>
    </div>`;
  document.getElementById('app').appendChild(sheet);
  requestAnimationFrame(() => sheet.classList.add('open'));
}

function setTeaFormCat(id) {
  state.teaForm.cat = id;
  document.querySelectorAll('#tf-cats .chip').forEach(ch => {
    const on = ch.dataset.cat === id;
    ch.classList.toggle('chip-active', on);
    ch.classList.toggle('chip-inactive', !on);
  });
  const acc = getCategory(id).accent;
  const gem = document.getElementById('tf-gem');
  if (gem) gem.style.setProperty('--c', acc);
  const sh = document.getElementById('tea-sheet');
  if (sh) sh.style.setProperty('--c', acc);
}

function toggleTeaFormRinse(btn) {
  state.teaForm.rinse = !state.teaForm.rinse;
  btn.classList.toggle('on', state.teaForm.rinse);
}

async function saveTeaForm() {
  const v = id => (document.getElementById(id) || {}).value || '';
  const n = (id, def) => { const x = parseFloat(String(v(id)).replace(',', '.')); return isFinite(x) ? x : def; };
  const err = document.getElementById('tf-err');
  const fail = msg => { err.textContent = msg; err.hidden = false; };

  const name = v('tf-name').trim();
  if (!name) return fail('Введите название чая');
  let tmin = Math.round(n('tf-tmin', 90)), tmax = Math.round(n('tf-tmax', 95));
  if (tmin > tmax) [tmin, tmax] = [tmax, tmin];
  if (tmin < 60 || tmax > 100) return fail('Температура воды — от 60 до 100 °C');
  const ratio = n('tf-ratio', 5);
  if (ratio <= 0 || ratio > 15) return fail('Заварка — от 0.5 до 15 г на 100 мл');
  const maxInf = Math.round(n('tf-max', 7));
  if (maxInf < 1 || maxInf > 20) return fail('Проливов — от 1 до 20');
  const first = Math.round(n('tf-first', 20));
  if (first < 3 || first > 600) return fail('Первый пролив — от 3 до 600 секунд');
  const inc = Math.round(n('tf-inc', 5));
  if (inc < 0 || inc > 120) return fail('Прибавка — от 0 до 120 секунд');

  const old = state.teaForm.editId ? getTea(state.teaForm.editId) : null;
  const tea = Object.assign({}, old || {}, {
    id: old ? old.id : 'custom-' + generateId(),
    name_ru: name,
    name_en: v('tf-en').trim(),
    name_cn: v('tf-cn').trim(),
    category: state.teaForm.cat,
    temperature_min: tmin, temperature_max: tmax,
    gaiwan_ratio_g_per_100ml: ratio,
    rinse_recommended: state.teaForm.rinse,
    first_steep_seconds: first, steep_increment_seconds: inc, max_infusions: maxInf,
    tags: v('tf-tags').split(',').map(x => x.trim()).filter(Boolean),
    description_ru: v('tf-desc').trim(),
    is_custom: true,
    created_at: old ? old.created_at : new Date().toISOString()
  });
  await db.saveCustomTea(tea);
  await mergeCustomTeas();
  closeTeaSheet();
  if (state.currentScreen === 'tea-detail') renderTeaDetail(tea.id);
  else { state.searchQuery = ''; state.activeCategory = 'all'; navigate('tea-detail', { teaId: tea.id }); }
}

let _teaDeleteArm = null;
async function deleteCustomTeaConfirm(id, btn) {
  if (_teaDeleteArm !== id) {
    _teaDeleteArm = id;
    btn.textContent = 'Нажмите ещё раз — удалить чай';
    btn.classList.add('armed');
    setTimeout(() => { if (_teaDeleteArm === id) { _teaDeleteArm = null; if (btn.isConnected) { btn.textContent = 'Удалить чай'; btn.classList.remove('armed'); } } }, 3000);
    return;
  }
  _teaDeleteArm = null;
  await db.deleteCustomTea(id);
  TEAS = TEAS.filter(t => t.id !== id);
  navigate('catalog');
}

// ============================================
// Screen: Tea Detail
// ============================================
function renderTeaDetail(teaId) {
  const container = document.getElementById('screen-tea-detail');
  if (!container) return;

  const tea = getTea(teaId);
  if (!tea) { navigate('catalog'); return; }

  const cat = getCategory(tea.category);
  const isFav = state.favorites.includes(teaId);
  const tempStr = tea.temperature_min === tea.temperature_max
    ? tea.temperature_min + '°C'
    : tea.temperature_min + '–' + tea.temperature_max + '°C';

  // NEW: render effects if present
  let effectsHtml = '';
  if (tea.effects && Object.keys(tea.effects).length > 0) {
    effectsHtml = `
      <div style="margin-top:16px;">
        <span class="overline" style="margin-bottom:8px;">Эффекты</span>
        <div style="display:flex;flex-wrap:wrap;gap:8px;">
          ${Object.keys(tea.effects).map(k => {
            const val = tea.effects[k];
            return `<span class="tag" style="background:${cat.accent}22;color:${cat.accent};border:1px solid ${cat.accent}44;">${escapeHtml(val || k)}</span>`;
          }).join('')}
        </div>
      </div>
    `;
  }

  container.innerHTML = `
    <div class="screen-content detail" style="padding-top:0;">
      <div class="detail-top">
        <button class="btn-icon sm" onclick="goBack()" aria-label="Назад">←</button>
      </div>

      <div class="tea-hero" style="--c:${cat.accent}">
        <span class="hero-disc"></span>
        <span class="hero-cat">${escapeHtml(cat.name_ru)} · ${escapeHtml(cat.name_cn || '')}</span>
        <span class="cn-name">${escapeHtml((tea.name_cn || '').split('·')[0].trim())}</span>
      </div>

      <div style="padding-top:22px;display:flex;flex-direction:column;gap:6px;">
        <div class="name-row">
          <h1 class="font-display" style="font-weight:500;font-size:28px;line-height:1.1;color:var(--text-primary);">${escapeHtml(tea.name_ru)}</h1>
          <button class="copy-btn" onclick="copyTeaName('${tea.id}', this)" aria-label="Скопировать название" title="Скопировать название">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="12" height="12" rx="2.5"/><path d="M5 15V6a2 2 0 0 1 2-2h9"/></svg>
          </button>
        </div>
        <span style="font-family:'Karla',sans-serif;font-weight:400;font-size:14px;line-height:1.3;color:var(--text-tertiary);">
          ${[tea.name_cn, tea.name_en, cat.name_ru].filter(Boolean).map(escapeHtml).join(' · ')}
        </span>
      </div>

      <div class="info-grid mt-16">
        <div class="info-cell">
          <span class="label">Вода</span>
          <span class="value">${tempStr}</span>
        </div>
        <div class="info-cell">
          <span class="label">Заварка</span>
          <span class="value">${tea.gaiwan_ratio_g_per_100ml} г / 100 мл</span>
        </div>
        <div class="info-cell">
          <span class="label">Промывка</span>
          <span class="value">${tea.rinse_recommended ? 'нужна' : 'не нужна'}</span>
        </div>
        <div class="info-cell">
          <span class="label">Проливы</span>
          <span class="value">до ${tea.max_infusions} · ${tea.first_steep_seconds}с +${tea.steep_increment_seconds}</span>
        </div>
      </div>

      ${teaRatingPanel(tea.id)}

      <p style="margin-top:20px;font-family:'Karla',sans-serif;font-weight:400;font-size:16px;line-height:1.55;color:var(--text-secondary);text-wrap:pretty;">
        ${escapeHtml(tea.description_ru || '')}
      </p>

      <div style="margin-top:16px;display:flex;flex-wrap:wrap;gap:8px;">
        ${(tea.tags || []).map(tag => `<span class="tag">${escapeHtml(tag)}</span>`).join('')}
      </div>

      ${effectsHtml}

      ${tea.is_custom ? `<div class="custom-actions"><button class="btn-secondary" onclick="showAddTeaForm('${tea.id}')">Изменить</button><button class="sheet-delete" onclick="deleteCustomTeaConfirm('${tea.id}', this)">Удалить чай</button></div>` : ''}

      <div class="sticky-cta">
        <button class="btn-primary" onclick="navigate('session-setup', {teaId:'${tea.id}'})">Заварить</button>
        <button class="btn-icon fav ${isFav ? 'on' : ''}" aria-label="В избранное" onclick="toggleTeaFavorite('${tea.id}')">${isFav ? '★' : '☆'}</button>
      </div>
    </div>
  `;
}

async function copyTeaName(id, btn) {
  const t = getTea(id); if (!t) return;
  const text = t.name_ru;
  let ok = false;
  try { await navigator.clipboard.writeText(text); ok = true; } catch (e) {
    try {
      const ta = document.createElement('textarea'); ta.value = text; ta.style.cssText = 'position:fixed;opacity:0;top:0;left:0';
      document.body.appendChild(ta); ta.select(); ok = document.execCommand('copy'); ta.remove();
    } catch (e2) { ok = false; }
  }
  if (btn && ok) {
    const old = btn.innerHTML;
    btn.classList.add('done');
    btn.innerHTML = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
    setTimeout(() => { btn.classList.remove('done'); btn.innerHTML = old; }, 1400);
  }
  if (navigator.vibrate) navigator.vibrate(8);
  showToast(ok ? 'Название скопировано' : 'Не удалось скопировать');
}

function teaRatingPanel(teaId) {
  const mine = RatingService.teaRating(teaId);
  const st = RatingService.sessionStats(teaId);
  const sub = st.count
    ? `по чаепитиям ★ ${st.avg.toFixed(1)} · ${st.count} ${plural(st.count, 'оценка', 'оценки', 'оценок')}`
    : 'пока без чаепитий';
  return `
    <div class="panel rate-panel mt-16">
      <div class="rp-head"><span class="overline">Мой рейтинг</span><span class="rp-sub">${sub}</span></div>
      <div class="rp-stars" id="tea-stars">
        ${[1, 2, 3, 4, 5].map(n => `<button class="${mine >= n ? 'on' : ''}" onclick="rateTea('${teaId}', ${n})" aria-label="${n} из 5">★</button>`).join('')}
      </div>
      <div class="rp-foot">${mine ? ['', 'Не зашёл', 'Так себе', 'Нормальный', 'Хороший', 'Любимый!'][mine] : 'Нажмите на звезду, чтобы оценить'}<em>Общий рейтинг — скоро</em></div>
    </div>`;
}

async function rateTea(teaId, n) {
  const next = RatingService.teaRating(teaId) === n ? 0 : n;
  await RatingService.setTeaRating(teaId, next);
  const host = document.getElementById('tea-stars');
  if (host) host.querySelectorAll('button').forEach((el, i) => el.classList.toggle('on', i < next));
  const foot = document.querySelector('.rp-foot');
  if (foot) foot.firstChild.textContent = next ? ['', 'Не зашёл', 'Так себе', 'Нормальный', 'Хороший', 'Любимый!'][next] : 'Нажмите на звезду, чтобы оценить';
  if (navigator.vibrate && state.settings.vibration_enabled) navigator.vibrate(8);
}

async function toggleTeaFavorite(teaId) {
  const isFav = await db.toggleFavorite(teaId);
  if (isFav) state.favorites.push(teaId);
  else state.favorites = state.favorites.filter(id => id !== teaId);
  renderTeaDetail(teaId);
}

// ============================================
// Screen: Session Setup
// ============================================
function renderSessionSetup(teaId) {
  const container = document.getElementById('screen-session-setup');
  if (!container) return;

  const tea = getTea(teaId);
  if (!tea) { navigate('catalog'); return; }

  state.currentTea = tea;
  // Привычные граммы и посуда — из прошлого чаепития с этим чаем
  const lastS = [...(state.sessions || [])].filter(x => x.tea_id === teaId && x.grams)
    .sort((a, b) => new Date(b.start_time) - new Date(a.start_time))[0];
  const prev = state.currentScenario && state.currentScenario.tea.id === teaId && state.currentScenario.gramsManual ? state.currentScenario : null;
  const vesselMl = prev ? prev.vesselMl : (lastS && lastS.vessel_ml ? lastS.vessel_ml : state.settings.default_vessel_ml);
  const grams = prev ? prev.grams : (lastS ? lastS.grams : calcGrams(tea, vesselMl));

  const strength = state.settings.default_strength || 'medium';
  const numInfusions = tea.max_infusions;
  const scenario = generateScenario(tea, strength, numInfusions);
  state.currentScenario = { tea, strength, numInfusions, vesselMl, grams, gramsManual: !!(prev || lastS), times: scenario };

  container.innerHTML = `
    <div class="screen-content">
      <div style="display:flex;align-items:center;gap:12px;margin-bottom:16px;">
        <button class="btn-icon sm" onclick="goBack()" aria-label="Назад">←</button>
        <div>
          <span class="overline" style="margin-bottom:0;">Перед сессией</span>
          <h1 class="font-display" style="font-weight:500;font-size:30px;line-height:1.05;color:var(--text-primary);">${escapeHtml(tea.name_ru)}</h1>
        </div>
      </div>

      <div style="margin-top:24px;display:flex;flex-direction:column;gap:10px;">
        <span class="overline">Крепость</span>
        <div class="segmented">
          <button class="segment ${strength === 'light' ? 'active' : ''}" onclick="setStrength('light')">Лёгкая</button>
          <button class="segment ${strength === 'medium' ? 'active' : ''}" onclick="setStrength('medium')">Средняя</button>
          <button class="segment ${strength === 'strong' ? 'active' : ''}" onclick="setStrength('strong')">Крепкая</button>
        </div>
      </div>

      <div style="margin-top:24px;display:flex;flex-direction:column;gap:12px;">
        <div style="display:flex;justify-content:space-between;align-items:baseline;">
          <span class="overline">Проливов</span>
          <span class="font-display" style="font-weight:500;font-size:26px;color:var(--text-primary);" id="setup-infusion-count">${numInfusions}</span>
        </div>
        <div class="slider-hit" id="infusion-hit" onpointerdown="startInfusionDrag(event)">
          <div class="slider-track" id="infusion-track">
            <div class="slider-ticks">${Array.from({ length: tea.max_infusions }, (_, i) => '<i></i>').join('')}</div>
            <div class="slider-fill" id="setup-infusion-fill" style="width:${infusionPct(numInfusions, tea.max_infusions)}%"></div>
            <div class="slider-thumb" id="setup-infusion-thumb" style="left:calc(${infusionPct(numInfusions, tea.max_infusions)}% - 15px)"></div>
          </div>
        </div>
      </div>

      <div style="margin-top:16px;display:flex;flex-direction:column;gap:10px;">
        <span class="overline">Сценарий, секунды</span>
        <div class="scenario-chips" id="setup-scenario-chips">
          ${scenario.map((sec, i) => `<span class="scenario-chip">${sec}</span>`).join('')}
        </div>
      </div>

      ${gmBlockHtml(tea)}

      <button class="btn-secondary mt-20" style="width:100%;height:52px;" onclick="openCustomScenario()">
        Настроить каждый пролив вручную
      </button>

      <div class="sticky-cta">
        <button class="btn-primary" onclick="startSession()">Начать</button>
      </div>
    </div>
  `;
}


// ============================================
// Граммы заварки и посуда: редактируются при заварке и в отчёте
// ============================================
function gmFmt(n) { return String(Math.round(n * 10) / 10).replace('.', ','); }
function gmRatioText(grams, ml, tea) {
  if (!grams || !ml) return 'укажите граммы и объём';
  const r = grams / ml * 100;
  const rec = tea ? tea.gaiwan_ratio_g_per_100ml : null;
  return `${gmFmt(r)} г на 100 мл` + (rec ? ` · рекомендуем ${gmFmt(rec)}` : '');
}
function gmFieldHtml(kind, label, value, unit, step) {
  return `
    <div class="gm-field">
      <span class="overline" style="margin-bottom:0;">${label}</span>
      <span class="gm-in">
        <button type="button" onclick="gmStep('${kind}', -${step})" aria-label="Меньше">−</button>
        <input class="gm-${kind}" type="number" inputmode="decimal" step="${step}" min="0" value="${value}" onchange="gmSet('${kind}', this.value)">
        <em>${unit}</em>
        <button type="button" onclick="gmStep('${kind}', ${step})" aria-label="Больше">+</button>
      </span>
    </div>`;
}
function gmBlockHtml(tea) {
  const sc = state.currentScenario;
  return `
    <div class="gm-block mt-20">
      <div class="gm-grid">
        ${gmFieldHtml('grams', 'Заварка', sc.grams, 'г', 0.5)}
        ${gmFieldHtml('vessel', 'Посуда', sc.vesselMl, 'мл', 10)}
      </div>
      <div class="gm-foot"><span id="gm-ratio">${gmRatioText(sc.grams, sc.vesselMl, tea)}</span>
        ${tea && tea.rinse_recommended ? '<b>нужна промывка</b>' : ''}</div>
    </div>`;
}
function gmSet(kind, raw) {
  const sc = state.currentScenario; if (!sc) return;
  let v = parseFloat(String(raw).replace(',', '.'));
  if (!isFinite(v) || v <= 0) v = kind === 'grams' ? sc.grams : sc.vesselMl;
  if (kind === 'grams') { sc.grams = Math.min(100, Math.round(v * 10) / 10); sc.gramsManual = true; }
  else {
    sc.vesselMl = Math.min(1000, Math.max(20, Math.round(v)));
    state.settings.default_vessel_ml = sc.vesselMl; db.setSetting('default_vessel_ml', sc.vesselMl);
    if (!sc.gramsManual) sc.grams = calcGrams(sc.tea, sc.vesselMl);   // пока граммы не вводили руками — считаем по рекомендации
  }
  document.querySelectorAll('input.gm-grams').forEach(el => { if (document.activeElement !== el) el.value = sc.grams; });
  document.querySelectorAll('input.gm-vessel').forEach(el => { if (document.activeElement !== el) el.value = sc.vesselMl; });
  document.querySelectorAll('#gm-ratio').forEach(el => { el.textContent = gmRatioText(sc.grams, sc.vesselMl, sc.tea); });
}
function gmStep(kind, delta) {
  const sc = state.currentScenario; if (!sc) return;
  gmSet(kind, (kind === 'grams' ? sc.grams : sc.vesselMl) + delta);
  if (navigator.vibrate) navigator.vibrate(5);
}

// Отчёт: поправить граммы и посуду уже после чаепития
async function saveSessionGm(id, kind, raw) {
  const s = state.sessions.find(x => x.id === id); if (!s) return;
  let v = parseFloat(String(raw).replace(',', '.'));
  const patch = {};
  if (!isFinite(v) || v <= 0) patch[kind === 'grams' ? 'grams' : 'vessel_ml'] = null;
  else if (kind === 'grams') patch.grams = Math.min(100, Math.round(v * 10) / 10);
  else patch.vessel_ml = Math.min(1000, Math.max(20, Math.round(v)));
  await saveSessionPatch(id, patch);
  const el = document.getElementById('sg-ratio');
  if (el) el.textContent = gmRatioText(s.grams, s.vessel_ml, getTea(s.tea_id));
  refreshVisibleScreen();
}

function setStrength(s) {
  if (!state.currentScenario) return;
  state.currentScenario.strength = s;
  state.settings.default_strength = s;
  db.setSetting('default_strength', s);
  updateScenarioPreview();
  const segs = document.querySelectorAll('.segmented .segment');
  segs.forEach((btn, i) => {
    const val = ['light', 'medium', 'strong'][i];
    btn.classList.toggle('active', val === s);
  });
}

function infusionPct(val, max) {
  return max <= 1 ? 100 : ((val - 1) / (max - 1)) * 100;
}

function setInfusionFromX(clientX) {
  const sc = state.currentScenario;
  const track = document.getElementById('infusion-track');
  if (!sc || !track) return;
  const max = sc.tea.max_infusions;
  const rect = track.getBoundingClientRect();
  const pct = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
  const val = max <= 1 ? 1 : Math.round(1 + pct * (max - 1));
  if (val === sc.numInfusions) return;
  sc.numInfusions = val;
  if (navigator.vibrate) navigator.vibrate(6);
  updateScenarioPreview();
  updateInfusionSlider();
}

// Ползунок тянется пальцем (и мышью); тап по дорожке тоже работает
function startInfusionDrag(e) {
  if (!state.currentScenario) return;
  const hit = e.currentTarget;
  e.preventDefault();
  try { hit.setPointerCapture(e.pointerId); } catch (_) {}
  hit.classList.add('dragging');
  setInfusionFromX(e.clientX);
  const move = ev => setInfusionFromX(ev.clientX);
  const end = () => {
    hit.classList.remove('dragging');
    hit.removeEventListener('pointermove', move);
    hit.removeEventListener('pointerup', end);
    hit.removeEventListener('pointercancel', end);
  };
  hit.addEventListener('pointermove', move);
  hit.addEventListener('pointerup', end);
  hit.addEventListener('pointercancel', end);
}

function updateInfusionSlider() {
  const val = state.currentScenario.numInfusions;
  const max = state.currentScenario.tea.max_infusions;
  const pct = infusionPct(val, max);
  const fill = document.getElementById('setup-infusion-fill');
  const thumb = document.getElementById('setup-infusion-thumb');
  const count = document.getElementById('setup-infusion-count');
  if (fill) fill.style.width = pct + '%';
  if (thumb) thumb.style.left = `calc(${pct}% - 15px)`;
  if (count) count.textContent = val;
}

function updateScenarioPreview() {
  const sc = state.currentScenario;
  if (!sc) return;
  const times = generateScenario(sc.tea, sc.strength, sc.numInfusions);
  sc.times = times;
  const chips = document.getElementById('setup-scenario-chips');
  if (chips) {
    chips.innerHTML = times.map(sec => `<span class="scenario-chip">${sec}</span>`).join('');
  }
}

function startSession() {
  if (!state.currentScenario) return;
  requestNotificationPermission();
  const sc = state.currentScenario;
  state.currentSession = {
    id: generateId(),
    tea_id: sc.tea.id,
    tea_name_snapshot: sc.tea.name_ru,
    strength: sc.strength,
    grams: sc.grams, vessel_ml: sc.vesselMl,
    start_time: new Date().toISOString(),
    end_time: null,
    infusion_log: sc.times.map((planned, idx) => ({
      index: idx,
      planned_seconds: planned,
      poured_at: null
    })),
    rating: null,
    notes: '',
    effects_snapshot: sc.tea.effects && Object.keys(sc.tea.effects).length > 0 ? { ...sc.tea.effects } : {}
  };
  state.customScenarioTimes = [...sc.times];
  state.customScenarioName = '';
  state.timerTargetEnd = null; // reset timer target
  navigate('timer');
}

// ============================================
// Screen: Custom Scenario
// ============================================
function openCustomScenario() {
  const sc = state.currentScenario;
  if (sc) { state.customScenarioTimes = [...sc.times]; state.customScenarioName = ''; }
  navigate('custom-scenario');
}

function renderCustomScenario() {
  const container = document.getElementById('screen-custom-scenario');
  if (!container) return;

  const times = state.customScenarioTimes;
  const sc = state.currentScenario;
  const tea = sc && sc.tea;
  const cat = tea ? getCategory(tea.category) : null;
  const maxSec = Math.max(...times, 90);
  const canDelete = times.length > 1;
  const presets = state.presets || [];

  container.innerHTML = `
    <div class="screen-content cs">
      <div class="cs-head">
        <button class="btn-icon sm" onclick="goBack()" aria-label="Назад">←</button>
        <div>
          <span class="overline" style="margin-bottom:0;">Свой сценарий</span>
          <h1>Своя лестница</h1>
        </div>
      </div>

      ${tea ? `<div class="cs-tea"><span class="gem" style="--c:${cat.accent}"></span><b>${escapeHtml(tea.name_ru)}</b><span>${tea.temperature_min}–${tea.temperature_max}°C</span></div>` : ''}

      ${sc ? gmBlockHtml(tea) : ''}

      <div class="cs-summary" id="cs-summary">${csSummaryHtml()}</div>

      ${presets.length ? `
      <span class="overline">Мои сценарии</span>
      <div class="cs-presets">
        ${presets.map(p => `
          <span class="cs-preset"><button onclick="loadPreset('${p.id}')">${escapeHtml(p.name)}<em>${p.times.length} пр.</em></button><button class="x" onclick="deletePreset('${p.id}')" aria-label="Удалить сценарий">×</button></span>
        `).join('')}
      </div>` : ''}

      <div class="cs-tools">
        <button class="btn-secondary" onclick="resetCustomScenario()">↺ Как рекомендуем</button>
        <div class="cs-shift"><span>Сдвиг</span><button onclick="shiftAll(-5)">−5</button><button onclick="shiftAll(5)">+5</button></div>
      </div>

      <div class="cs-rows" id="cs-rows">
        ${times.map((sec, i) => `
          <div class="scenario-row cs-row" data-i="${i}">
            <span class="idx">${i + 1}</span>
            <span class="bar-bg"><span class="bar-fill" style="width:${Math.round((sec / maxSec) * 100)}%"></span></span>
            <button class="cs-step" onclick="stepCustomTime(${i}, -5)" aria-label="Минус 5 секунд">−</button>
            <span class="cs-val"><input type="number" inputmode="numeric" class="sec" value="${sec}" min="5" max="999" onchange="updateCustomTime(${i}, this.value)"><i>с</i></span>
            <button class="cs-step" onclick="stepCustomTime(${i}, 5)" aria-label="Плюс 5 секунд">+</button>
            <button class="cs-del" ${canDelete ? '' : 'disabled'} onclick="removeCustomInfusion(${i})" aria-label="Удалить пролив ${i + 1}">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3"/></svg>
            </button>
          </div>`).join('')}
        <button class="btn-secondary btn-dashed" style="height:52px;border-radius:16px;" onclick="addCustomInfusion()" ${times.length >= 20 ? 'disabled' : ''}>
          + Ещё пролив
        </button>
      </div>

      <div class="cs-save">
        <div class="search-box" style="height:54px;border-radius:16px;">
          <input type="text" maxlength="40" placeholder="Название сценария: «Дань цун, вечер»" value="${escapeHtml(state.customScenarioName)}" oninput="state.customScenarioName=this.value">
        </div>
        <div style="display:flex;gap:12px;">
          <button class="btn-secondary" style="flex:1;height:56px;border-radius:20px;" onclick="savePreset()">Сохранить</button>
          <button class="btn-primary" style="flex:1;height:56px;border-radius:20px;font-size:22px;" onclick="startCustomSession()">Начать</button>
        </div>
      </div>
    </div>
  `;
}

function csSummaryHtml() {
  const t = state.customScenarioTimes;
  const total = t.reduce((a, b) => a + b, 0);
  return `<div><b>${t.length}</b><span>${plural(t.length, 'пролив', 'пролива', 'проливов')}</span></div>
          <div><b>${formatTime(total)}</b><span>вся заварка</span></div>
          <div><b>${formatTime(t[0] || 0)}→${formatTime(t[t.length - 1] || 0)}</b><span>первый → последний</span></div>`;
}

// Обновляем только полосы и итоги — поле не теряет фокус
function csRefreshInPlace() {
  const t = state.customScenarioTimes;
  const maxSec = Math.max(...t, 90);
  document.querySelectorAll('#cs-rows .cs-row').forEach((row, i) => {
    const bar = row.querySelector('.bar-fill'); if (bar) bar.style.width = Math.round((t[i] / maxSec) * 100) + '%';
    const inp = row.querySelector('input.sec'); if (inp && document.activeElement !== inp) inp.value = t[i];
  });
  const sum = document.getElementById('cs-summary'); if (sum) sum.innerHTML = csSummaryHtml();
}

function shiftAll(delta) {
  state.customScenarioTimes = state.customScenarioTimes.map(t => Math.max(5, t + delta));
  csRefreshInPlace();
}

function stepCustomTime(idx, delta) {
  state.customScenarioTimes[idx] = Math.max(5, Math.min(999, state.customScenarioTimes[idx] + delta));
  if (navigator.vibrate) navigator.vibrate(5);
  csRefreshInPlace();
}

function updateCustomTime(idx, val) {
  const v = parseInt(val) || 5;
  state.customScenarioTimes[idx] = Math.max(5, Math.min(999, v));
  csRefreshInPlace();
  const inp = document.querySelector(`#cs-rows .cs-row[data-i="${idx}"] input.sec`);
  if (inp) inp.value = state.customScenarioTimes[idx];
}

function addCustomInfusion() {
  const t = state.customScenarioTimes;
  if (t.length >= 20) return;
  const step = t.length > 1 ? Math.max(0, t[t.length - 1] - t[t.length - 2]) : 5;
  t.push(Math.min(999, (t[t.length - 1] || 30) + (step || 5)));
  renderCustomScenario();
}

let _lastRemoved = null;
function removeCustomInfusion(idx) {
  const t = state.customScenarioTimes;
  if (t.length <= 1) return;
  _lastRemoved = { idx, val: t[idx] };
  t.splice(idx, 1);
  renderCustomScenario();
  showToast(`Пролив ${idx + 1} удалён`, 'Вернуть', () => {
    if (!_lastRemoved) return;
    state.customScenarioTimes.splice(_lastRemoved.idx, 0, _lastRemoved.val);
    _lastRemoved = null;
    renderCustomScenario();
  });
}

function resetCustomScenario() {
  const sc = state.currentScenario;
  if (!sc) return;
  state.customScenarioTimes = generateScenario(sc.tea, sc.strength === 'custom' ? 'medium' : sc.strength, sc.numInfusions || sc.tea.max_infusions);
  renderCustomScenario();
}

// Небольшое всплывающее сообщение (с необязательным действием)
let _toastTimer = null;
function showToast(msg, actionLabel, action) {
  const old = document.getElementById('app-toast'); if (old) old.remove();
  clearTimeout(_toastTimer);
  const el = document.createElement('div');
  el.id = 'app-toast'; el.className = 'app-toast';
  el.innerHTML = `<span>${escapeHtml(msg)}</span>${actionLabel ? `<button>${escapeHtml(actionLabel)}</button>` : ''}`;
  if (actionLabel) el.querySelector('button').onclick = () => { el.remove(); action && action(); };
  document.getElementById('app').appendChild(el);
  _toastTimer = setTimeout(() => el.remove(), 4200);
}

async function loadPreset(id) {
  const p = (state.presets || []).find(x => x.id === id);
  if (!p) return;
  state.customScenarioTimes = [...p.times];
  state.customScenarioName = p.name;
  renderCustomScenario();
  showToast(`Загружен: ${p.name}`);
}

async function deletePreset(id) {
  await db.deletePreset(id);
  state.presets = await db.getPresets();
  renderCustomScenario();
}

async function savePreset() {
  const name = (state.customScenarioName || '').trim();
  if (!name) { showToast('Введите название сценария'); const i = document.querySelector('.cs-save input'); if (i) i.focus(); return; }
  const existing = (state.presets || []).find(p => p.name.toLowerCase() === name.toLowerCase());
  await db.savePreset({
    id: existing ? existing.id : generateId(),
    name,
    times: [...state.customScenarioTimes],
    created_at: new Date().toISOString()
  });
  state.presets = await db.getPresets();
  renderCustomScenario();
  showToast(existing ? 'Сценарий обновлён' : 'Сценарий сохранён');
}

function startCustomSession() {
  if (!state.currentTea) return;
  requestNotificationPermission();
  const sc = state.currentScenario;
  state.currentSession = {
    id: generateId(),
    tea_id: sc.tea.id,
    tea_name_snapshot: sc.tea.name_ru,
    strength: 'custom',
    grams: sc.grams, vessel_ml: sc.vesselMl,
    start_time: new Date().toISOString(),
    end_time: null,
    infusion_log: state.customScenarioTimes.map((planned, idx) => ({
      index: idx,
      planned_seconds: planned,
      poured_at: null
    })),
    rating: null,
    notes: '',
    effects_snapshot: sc.tea.effects && Object.keys(sc.tea.effects).length > 0 ? { ...sc.tea.effects } : {}
  };
  state.timerTargetEnd = null;
  navigate('timer');
}

// ============================================
// Screen: Timer
// ============================================
function renderTimer() {
  const container = document.getElementById('screen-timer');
  if (!container) return;

  const session = state.currentSession;
  if (!session) { navigate('home'); return; }

  const tea = getTea(session.tea_id);
  const cat = tea ? getCategory(tea.category) : CATEGORIES[0];
  const log = session.infusion_log;
  const currentIdx = log.findIndex(i => i.poured_at === null && !i.skipped);
  const currentInfusion = currentIdx >= 0 ? log[currentIdx] : null;

  if (!currentInfusion) {
    finishSession();
    return;
  }

  const planned = currentInfusion.planned_seconds;
  const totalInfusions = log.length;
  const timeStr = new Date().getHours() + ':' + String(new Date().getMinutes()).padStart(2, '0');

  // Цвет настоя зависит от крепости и номера пролива: светлее в начале и к концу, насыщеннее в середине
  const intensity = brewIntensity(currentIdx, totalInfusions, session.strength);
  const accent0 = cat.accent;
  const accent = tintAccent(accent0, intensity);
  const deep = adjustColor(accent, -48);
  const lite = adjustColor(accent, 48);
  const uiDeep = adjustColor(accent0, -48), uiLite = adjustColor(accent0, 48);
  const strengthWord = intensity < 0.62 ? 'слабый настой' : intensity < 0.98 ? 'мягкий настой' : intensity < 1.12 ? 'насыщенный настой' : 'крепкий настой';
  const [ar, ag, ab] = hexToRgb(accent);
  const mid = hexToRgb(adjustColor(accent, -24));
  const onLiquid = contrastText(mid);

  // Сколько осталось (если вернулись на экран таймера)
  const remaining = state.timerTargetEnd
    ? Math.max(0, Math.ceil((state.timerTargetEnd - Date.now()) / 1000))
    : planned;

  const nextPlanned = log[currentIdx + 1] ? log[currentIdx + 1].planned_seconds : null;
  state.timerNextPlanned = nextPlanned;
  state.timerCount = `Пролив ${currentIdx + 1} из ${totalInfusions}`;

  const face = (cls) => `
    <div class="vessel-text ${cls}">
      <span class="t-time js-time">${formatTime(remaining)}</span>
    </div>`;

  const ticks = Array.from({ length: TIMER_TICKS }, (_, i) =>
    `<line x1="${(1.5 + i * (117 / (TIMER_TICKS - 1))).toFixed(2)}" y1="1" x2="${(1.5 + i * (117 / (TIMER_TICKS - 1))).toFixed(2)}" y2="9"/>`
  ).join('');

  const dots = log.map((it, i) => {
    let c = '';
    if (it.skipped) c = 'skip';
    else if (it.poured_at) c = 'done';
    else if (i === currentIdx) c = 'cur';
    return `<i class="${c}"></i>`;
  }).join('');

  const chips = [
    tea && tea.name_cn ? `<span class="cn">${escapeHtml(tea.name_cn)}</span>` : '',
    `<span>${state.currentScenario?.grams || '5'} г · ${state.currentScenario?.vesselMl || '120'} мл</span>`,
    `<span>${tea ? tea.temperature_max : 100}°C</span>`,
    `<span class="liq">${strengthWord}</span>`
  ].join('');

  container.innerHTML = `
    <div class="timer-screen active" id="timer-overlay"
         style="--acc:${accent};--acc-rgb:${ar}, ${ag}, ${ab};--acc-deep:${deep};--acc-lite:${lite};--ui-deep:${uiDeep};--ui-lite:${uiLite};--on-liquid:${onLiquid};">
      <div class="t-bg"></div>

      <div class="t-header">
        <span class="t-status" id="t-status">Настой раскрывается</span>
        <span class="t-clock">${timeStr}</span>
      </div>

      <div class="t-body">
        <div class="gaiwan-wrap">
          <div class="gaiwan" id="gaiwan">
            <div class="g-glow"></div>
            <svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs><clipPath id="g-bowl-clip" clipPathUnits="objectBoundingBox"><path d="M0 0C0.0538 0.0882 0.1077 0.1618 0.1308 0.2794C0.1462 0.4044 0.1385 0.5882 0.1846 0.7941C0.2231 0.9412 0.3077 1 0.5 1C0.6923 1 0.7769 0.9412 0.8154 0.7941C0.8615 0.5882 0.8538 0.4044 0.8692 0.2794C0.8923 0.1618 0.9462 0.0882 1 0Z"/></clipPath></defs></svg>

            <svg class="g-svg g-back" viewBox="0 0 320 276" aria-hidden="true">
              <defs>
                <linearGradient id="gSaucer" x1="0" y1="0" x2="0" y2="1"><stop offset="0" style="stop-color:var(--saucer-a)"/><stop offset="1" style="stop-color:var(--saucer-b)"/></linearGradient>
                <linearGradient id="gSaucerSide" x1="0" y1="0" x2="0" y2="1"><stop offset="0" style="stop-color:var(--saucer-b)"/><stop offset="1" style="stop-color:var(--saucer-c)"/></linearGradient>
                <linearGradient id="gGlass" x1="0" y1="0" x2="1" y2="1"><stop offset="0" style="stop-color:var(--glass-a)"/><stop offset="1" style="stop-color:var(--glass-b)"/></linearGradient>
                <filter id="gBlur" x="-20%" y="-300%" width="140%" height="700%"><feGaussianBlur stdDeviation="6"/></filter>
              </defs>
              <ellipse cx="160" cy="267" rx="128" ry="7" fill="#000" opacity=".3" filter="url(#gBlur)"/>
              <!-- стеклянное блюдце на кольцевой ножке -->
              <g class="g-saucer-glass">
                <path d="M113 242L108 264H212L207 242Z" fill="url(#gSaucerSide)"/>
                <ellipse cx="160" cy="264" rx="52" ry="4" style="fill:var(--saucer-c)"/>
                <path d="M8 222C12 240 70 248 160 248C250 248 308 240 312 222Z" fill="url(#gSaucerSide)"/>
                <ellipse cx="160" cy="222" rx="152" ry="15" fill="url(#gSaucer)"/>
                <ellipse cx="160" cy="224" rx="104" ry="8.5" style="fill:var(--saucer-well)"/>
              </g>
              <ellipse cx="160" cy="222" rx="152" ry="15" fill="none" style="stroke:var(--glass-edge)" stroke-width="1.6"/>
              <path d="M30 218Q160 238 290 218" fill="none" stroke="#fff" stroke-width="2" opacity=".5" stroke-linecap="round"/>
              <!-- стеклянная чаша: задняя стенка и кольцо-ножка -->
              <path d="M118 203H202V211Q202 215 198 215H122Q118 215 118 211Z" fill="url(#gGlass)"/>
              <path d="M30 70C44 82 58 92 64 108C68 125 66 150 78 178C88 198 110 206 160 206C210 206 232 198 242 178C254 150 252 125 256 108C262 92 276 82 290 70Z" fill="url(#gGlass)"/>
            </svg>

            <div class="g-bowl" id="vessel">
              <div class="liquid back" id="liquid-back"></div>
              <div class="liquid front" id="liquid-front">
                <div class="bubbles"><i></i><i></i><i></i><i></i><i></i><i></i></div>
                ${face('inv')}
              </div>
              ${face('base')}
            </div>

            <svg class="g-svg g-front" viewBox="0 0 320 276" aria-hidden="true">
              <defs>
                <linearGradient id="gKnob" x1="0" y1="0" x2="1" y2="1"><stop offset="0" style="stop-color:var(--acc-lite)"/><stop offset=".55" style="stop-color:var(--acc)"/><stop offset="1" style="stop-color:var(--acc-deep)"/></linearGradient>
              </defs>
              <!-- контур чаши, толщина стекла, блики -->
              <path d="M30 70C44 82 58 92 64 108C68 125 66 150 78 178C88 198 110 206 160 206C210 206 232 198 242 178C254 150 252 125 256 108C262 92 276 82 290 70" fill="none" style="stroke:var(--glass-edge)" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>
              <path d="M30 70C44 82 58 92 64 108C68 125 66 150 78 178C88 198 110 206 160 206C210 206 232 198 242 178C254 150 252 125 256 108C262 92 276 82 290 70" fill="none" style="stroke:var(--glass-inner)" stroke-width="1.2" transform="translate(160 138) scale(.93 .9) translate(-160 -138)"/>
              <path d="M70 118C70 146 76 164 88 184" fill="none" stroke="#fff" stroke-width="5" stroke-linecap="round" opacity=".55"/>
              <path d="M60 94C62 98 64 101 66 104" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" opacity=".7"/>
              <path d="M250 120C250 146 244 164 232 184" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" opacity=".3"/>
              <path d="M110 200C130 203 190 203 210 200" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" opacity=".4"/>
              <!-- отогнутый край -->
              <path d="M22 66Q160 76 298 66L292 72Q160 82 28 72Z" style="fill:var(--glass-lip);stroke:var(--glass-edge)" stroke-width="1.2" stroke-linejoin="round"/>

              <!-- высокая крышка внутри края, чуть приподнята: из щели идёт пар -->
              <g class="g-lid">
                <path d="M52 73C66 44 118 32 160 32S254 44 268 73Z" fill="url(#gGlass)" style="stroke:var(--glass-edge)" stroke-width="2" stroke-linejoin="round"/>
                <path d="M72 62C88 50 120 42 150 40" fill="none" stroke="#fff" stroke-width="4.5" stroke-linecap="round" opacity=".7"/>
                <path d="M250 62C242 54 230 48 218 45" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" opacity=".3"/>
                <g class="g-drops" fill="#fff"><circle cx="104" cy="58" r="2" opacity=".6"/><circle cx="128" cy="48" r="1.5" opacity=".5"/><circle cx="196" cy="47" r="2.2" opacity=".55"/><circle cx="222" cy="58" r="1.7" opacity=".5"/><circle cx="170" cy="52" r="1.3" opacity=".45"/><circle cx="86" cy="66" r="1.4" opacity=".45"/></g>
                <!-- стеклянная ручка-раструб цвета сорта -->
                <path d="M151 34C152 26 149 21 141 14L143 7H177L179 14C171 21 168 26 169 34Z" fill="url(#gKnob)" opacity=".92" style="stroke:var(--glass-edge)" stroke-width="1"/>
                <ellipse cx="160" cy="7" rx="17" ry="3.6" style="fill:var(--acc-deep)" opacity=".85"/>
                <ellipse cx="160" cy="6.4" rx="13.5" ry="2.2" fill="#000" opacity=".22"/>
                <path d="M148 21C149 26 149 30 149 33" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" opacity=".6"/>
              </g>
            </svg>

            <div class="t-steam" aria-hidden="true">${'<svg viewBox="0 0 24 56"><path d="M12 54 C1 43 23 34 12 24 C4 16 16 9 12 2"/></svg>'.repeat(3)}</div>
          </div>

          <svg class="t-ruler" id="t-ticks" viewBox="0 0 120 10" preserveAspectRatio="none" aria-hidden="true">${ticks}</svg>
          <div class="t-caption"><span class="t-count">${state.timerCount}</span><i></i><span class="js-next"></span></div>
        </div>

        <div class="t-dots" aria-hidden="true">${dots}</div>

        <div class="t-info">
          <span class="t-name">${escapeHtml(session.tea_name_snapshot)}</span>
          <div class="t-meta">${chips}</div>
        </div>

        <p class="t-tip"><b>На что смотреть</b>${escapeHtml(brewTip(tea, currentIdx, totalInfusions))}</p>
        <div class="t-tags" aria-label="Вкус пролива">
          ${TASTE_TAGS.map(tg => `<button class="t-tag ${(currentInfusion.tags || []).includes(tg) ? 'on' : ''}" onclick="toggleTasteTag('${tg}', this)">${tg}</button>`).join('')}
        </div>
      </div>

      <div class="t-actions">
        <button class="btn-pour" id="btn-pour" onclick="pourTea()">Слил</button>
        <div class="t-row">
          <button class="t-btn" onclick="skipInfusion()">Пропустить</button>
          <button class="t-btn danger" onclick="finishSession()">Завершить</button>
        </div>
      </div>
    </div>
  `;

  startTimer(planned);
}


// ============================================
// Подсказки «на что смотреть» и теги вкуса
// ============================================
const TASTE_TAGS = ['сладкий', 'цветочный', 'фруктовый', 'медовый', 'древесный', 'минеральный', 'дымный', 'густой', 'свежий', 'терпкий', 'горчит', 'пресный'];
const BREW_TIPS = {
  white:        ['Вдохните аромат сухого листа и крышки: сено, мёд, цветы.', 'Настой светлеет и сладеет — ловите медовые ноты и мягкую текстуру.', 'Вкус стал прозрачнее. Нужно ли добавить 5–10 секунд?'],
  green:        ['Аромат свежий и травяной. Листья должны раскрыться, но не вариться.', 'Сладость и бобовые ноты — признак хорошего пролива. Не передерживайте.', 'Вкус светлеет. Вода не выше 85 °C, чтобы не появилась горечь.'],
  yellow:       ['Мягкий хлебный аромат. Следите за нежной сладостью без горечи.', 'Обратите внимание на гладкость и послевкусие.', 'Настой становится легче — самое время для спокойной беседы.'],
  oolong_light: ['Вдохните цветочный аромат на крышке: орхидея, сирень, сливки.', 'Лист раскрывается — аромат и вкус на пике. Фиксируйте послевкусие.', 'Остаётся сладость и свежесть. Добавляйте секунды понемногу.'],
  oolong_dark:  ['Аромат обжарки: карамель, орех, сухофрукты. Дайте чаю раскрыться.', 'Минеральность и «скала» чувствуются больше. Следите за густотой.', 'Обжиг отступает, вкус мягче — виден сам лист.'],
  red:          ['Аромат мёда, сладкого картофеля, какао. Настой должен быть янтарным.', 'Вкус на пике: сладость, пряность, плотное тело.', 'Настой светлеет, остаётся мягкая сладость. Подходит для долгих проливов.'],
  puerh_sheng:  ['Первые проливы короткие: ловите цветочные и травяные ноты, горчинка быстро уходит.', 'Следите за «хуэй гань» — сладким возвращением после горечи.', 'Сила держится долго: вкус переходит к мёду и сухофруктам.'],
  puerh_shou:   ['Аромат земли, дерева, какао — без «прудового» запаха после промывки.', 'Настой густой и тёмный. Гладкая текстура — признак хорошего шу.', 'Вкус остаётся сладким и плотным: можно пить ещё много проливов.'],
  heicha:       ['Аромат дерева, финика, старой бумаги. Промывка уже сделала своё дело.', 'Густота и мягкость — главное. Ловите сладкие ноты.', 'Хэй ча терпелив: настой остаётся плотным ещё долго.']
};
function brewTip(tea, idx, total) {
  const arr = BREW_TIPS[tea ? tea.category : ''] || ['Вдохните аромат, посмотрите на цвет настоя и запомните вкус.'];
  const stage = idx === 0 ? 0 : (idx >= total - 1 && total > 2 ? 2 : (idx / Math.max(1, total - 1) > 0.6 ? 2 : 1));
  return arr[Math.min(stage, arr.length - 1)];
}
function toggleTasteTag(tag, btn) {
  const sess = state.currentSession; if (!sess) return;
  const inf = sess.infusion_log.find(i => i.poured_at === null && !i.skipped);
  if (!inf) return;
  inf.tags = inf.tags || [];
  const k = inf.tags.indexOf(tag);
  if (k >= 0) inf.tags.splice(k, 1); else inf.tags.push(tag);
  if (btn) btn.classList.toggle('on', k < 0);
  if (navigator.vibrate && state.settings.vibration_enabled) navigator.vibrate(8);
  db.saveSession(sess);
}

// Насыщенность настоя 0.35..1.25: кривая по проливам × крепость
function brewIntensity(idx, total, strength) {
  const x = total > 1 ? idx / (total - 1) : 0.3;
  const curve = x < 0.3 ? 0.8 + (x / 0.3) * 0.2 : 1 - ((x - 0.3) / 0.7) * 0.62;
  const mul = { light: 0.84, medium: 1, strong: 1.18, custom: 1 }[strength] || 1;
  return Math.max(0.35, Math.min(1.25, curve * mul));
}
function tintAccent(hex, I) {
  const [r, g, b] = hexToRgb(hex);
  const mix = (to, t) => '#' + [r, g, b].map((v, i) => Math.round(v + (to[i] - v) * t).toString(16).padStart(2, '0')).join('');
  if (I < 1) return mix([248, 238, 208], Math.min(0.8, (1 - I) * 0.85));
  return mix([46, 24, 8], Math.min(0.4, (I - 1) * 1.5));
}

// ---- Таймер: логика ----
const TIMER_TICKS = 40;
const WAVE_TILE = { front: 120, back: 170 };
const REDUCED_MOTION = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;

function hexToRgb(hex) {
  const n = parseInt(hex.replace('#', ''), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function _lin(c) { c /= 255; return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); }
function _lum([r, g, b]) { return 0.2126 * _lin(r) + 0.7152 * _lin(g) + 0.0722 * _lin(b); }
// Тёмный или светлый текст читается лучше на этом цвете настоя?
function contrastText(rgb) {
  const L = _lum(rgb);
  const dark = _lum([30, 27, 21]), light = _lum([253, 248, 235]);
  const cDark = (L + 0.05) / (dark + 0.05);
  const cLight = (light + 0.05) / (L + 0.05);
  return cDark >= cLight ? '#1E1B15' : '#FDF8EB';
}

// Прогресс 0..1 по реальному времени (не зависит от тиков интервала)
function timerProgress() {
  if (!state.timerTargetEnd || !state.timerTotal) return 0;
  const left = (state.timerTargetEnd - Date.now()) / 1000;
  return Math.min(1, Math.max(0, 1 - left / state.timerTotal));
}

function startTimer(seconds) {
  stopTimer();
  state.timerTotal = seconds;
  if (!state.timerTargetEnd) {           // новый пролив
    state.timerTargetEnd = Date.now() + seconds * 1000;
    state.timerNotified = false;
  }
  state.timerRunning = true;

  if (state.settings.keep_screen_on) requestWakeLock();
  armAlarm();
  startKeepAlive();

  updateTimerDisplay();
  // Интервал живёт и после конца — считает «перестой»
  state.timerInterval = setInterval(updateTimerDisplay, 1000);
  // Точный выстрел ровно в конец (интервал может «поплыть» в фоне)
  const ms = Math.max(0, state.timerTargetEnd - Date.now()) + 30;
  state.timerEndTimeout = setTimeout(updateTimerDisplay, ms);
  startTimerFrames();
}

function stopTimerLoops() {
  if (state.timerInterval) { clearInterval(state.timerInterval); state.timerInterval = null; }
  if (state.timerEndTimeout) { clearTimeout(state.timerEndTimeout); state.timerEndTimeout = null; }
  if (state.timerRaf) { cancelAnimationFrame(state.timerRaf); state.timerRaf = null; }
}

function stopTimer() {
  stopTimerLoops();
  disarmAlarm();
  stopKeepAlive();
  state.timerRunning = false;
  releaseWakeLock();
}

// Плавная анимация: уровень настоя, волны, тики, «энергия»
function startTimerFrames() {
  const root = document.getElementById('timer-overlay');
  const vessel = document.getElementById('vessel');
  const front = document.getElementById('liquid-front');
  const back = document.getElementById('liquid-back');
  const ticks = root ? root.querySelectorAll('#t-ticks line') : [];
  if (!root || !vessel || !front || !back) return;

  let last = performance.now();
  let pa = Math.random() * WAVE_TILE.front;
  let pb = Math.random() * WAVE_TILE.back;
  let lastOn = -1, lastEnergy = -1;

  const frame = (now) => {
    if (!document.getElementById('timer-overlay')) { state.timerRaf = null; return; }
    state.timerRaf = requestAnimationFrame(frame);

    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;

    const p = timerProgress();
    const level = 0.08 + 0.86 * p;                     // кружка никогда не «переполнена» до краёв
    vessel.style.setProperty('--p', level.toFixed(4));

    // Чем ближе конец — тем «кипучее»
    const energy = 0.35 + 0.65 * Math.pow(p, 1.4);
    if (Math.abs(energy - lastEnergy) > 0.01) {
      root.style.setProperty('--energy', energy.toFixed(3));
      lastEnergy = energy;
    }

    if (!REDUCED_MOTION) {
      const speed = 18 + energy * 62;                  // px/с
      pa = (pa + dt * speed) % WAVE_TILE.front;
      pb = (pb - dt * speed * 0.62 + WAVE_TILE.back) % WAVE_TILE.back;
      front.style.setProperty('--wx', (-pa).toFixed(1) + 'px');
      back.style.setProperty('--wx', (-pb).toFixed(1) + 'px');
    }

    const on = Math.floor(p * TIMER_TICKS);
    if (on !== lastOn) {
      ticks.forEach((t, i) => {
        t.classList.toggle('on', i < on);
        t.classList.toggle('head', i === on && p < 1);
      });
      lastOn = on;
    }
  };
  state.timerRaf = requestAnimationFrame(frame);
}

function updateTimerDisplay() {
  if (!state.timerTargetEnd) return;
  const root = document.getElementById('timer-overlay');
  if (!root) return;

  const msLeft = state.timerTargetEnd - Date.now();
  const remaining = Math.max(0, Math.ceil(msLeft / 1000));
  const over = Math.max(0, Math.floor(-msLeft / 1000));
  state.timerRemaining = remaining;
  const done = msLeft <= 0;
  const p = timerProgress();

  root.querySelectorAll('.js-time').forEach(el => { el.textContent = formatTime(remaining); });

  let next;
  if (done) next = over >= 2 ? `перестаивает  +${formatTime(over)}` : 'время вышло';
  else next = state.timerNextPlanned ? `дальше ${formatTime(state.timerNextPlanned)}` : 'последний пролив';
  root.querySelectorAll('.js-next').forEach(el => { el.textContent = next; });

  const status = document.getElementById('t-status');
  if (status) {
    status.textContent = done ? 'Пора сливать'
      : p < 0.4 ? 'Настой раскрывается'
      : p < 0.8 ? 'Набирает силу'
      : 'Почти готово';
  }

  const pourBtn = document.getElementById('btn-pour');
  if (done && !root.classList.contains('is-done')) {
    root.classList.add('is-done');
    if (pourBtn) pourBtn.textContent = 'Слить!';
  }

  if (done && !state.timerNotified) {
    state.timerNotified = true;
    timerFinished();
    startRepeatAlerts();
  }
}


// ============================================
// Надёжные напоминания
// ============================================
// 1) «Будильник» живёт отдельно от экрана таймера — сработает, даже если вы ушли в историю
// 2) пока заварка не слита — повторяем сигнал
// 3) тихий звук в фоне не даёт браузеру усыпить вкладку (по желанию, в настройках)
function armAlarm() {
  disarmAlarm();
  if (!state.timerTargetEnd) return;
  const ms = Math.max(0, state.timerTargetEnd - Date.now()) + 40;
  state.alarmTimeout = setTimeout(onAlarm, ms);
}
function disarmAlarm() {
  if (state.alarmTimeout) { clearTimeout(state.alarmTimeout); state.alarmTimeout = null; }
  stopRepeatAlerts();
  hideReadyToast();
}
function onAlarm() {
  if (!state.timerTargetEnd) return;
  if (!state.timerNotified) { state.timerNotified = true; timerFinished(); }
  startRepeatAlerts();
  if (state.currentScreen !== 'timer') showReadyToast();
}
function startRepeatAlerts() {
  stopRepeatAlerts();
  if (!state.settings || !state.settings.repeat_alert) return;
  let n = 0;
  state.repeatAlertTimer = setInterval(() => {
    if (!state.timerTargetEnd || ++n > 8) { stopRepeatAlerts(); return; }
    if (state.settings.sound_enabled) playReminder();
    if (state.settings.vibration_enabled && navigator.vibrate) navigator.vibrate([160, 90, 160]);
    notifyBrewReady();
  }, 30000);
  if (!state._origTitle) state._origTitle = document.title;
  document.title = '🍵 Пора сливать!';
}
function stopRepeatAlerts() {
  if (state.repeatAlertTimer) { clearInterval(state.repeatAlertTimer); state.repeatAlertTimer = null; }
  if (state._origTitle) { document.title = state._origTitle; state._origTitle = null; }
}
function showReadyToast() {
  hideReadyToast();
  const t = document.createElement('button');
  t.id = 'ready-toast'; t.className = 'ready-toast';
  t.innerHTML = '<span>🍵</span><b>Пролив готов</b><em>Вернуться к таймеру</em>';
  t.onclick = () => { hideReadyToast(); navigate('timer'); };
  document.getElementById('app').appendChild(t);
}
function hideReadyToast() { const t = document.getElementById('ready-toast'); if (t) t.remove(); }

// Тихая петля (WAV с тишиной) + MediaSession: Android/iOS не замораживают страницу
const SILENT_WAV = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAESsAABErAAABAAgAZGF0YQAAAAA=';
function startKeepAlive() {
  if (!state.settings || !state.settings.bg_keepalive) return;
  try {
    if (!state.keepAliveAudio) {
      const a = new Audio(SILENT_WAV);
      a.loop = true; a.volume = 0.02; a.preload = 'auto';
      state.keepAliveAudio = a;
    }
    state.keepAliveAudio.play().catch(() => {});
    if ('mediaSession' in navigator && window.MediaMetadata) {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: (state.currentSession && state.currentSession.tea_name_snapshot) || 'TeaTimer',
        artist: state.timerCount || 'Заварка идёт',
        album: 'TeaTimer'
      });
    }
  } catch (e) { /* не критично */ }
}
function stopKeepAlive() {
  try {
    if (state.keepAliveAudio) state.keepAliveAudio.pause();
    if ('mediaSession' in navigator) navigator.mediaSession.metadata = null;
  } catch (e) { /* ignore */ }
}

async function testAlert() {
  if (state.settings.sound_enabled) playGong();
  if (state.settings.vibration_enabled && navigator.vibrate) navigator.vibrate([200, 100, 400]);
  if ('Notification' in window && Notification.permission === 'default') await Notification.requestPermission();
  if ('Notification' in window && Notification.permission === 'granted') {
    try {
      const reg = 'serviceWorker' in navigator ? await navigator.serviceWorker.getRegistration() : null;
      const opts = { body: 'Так будет выглядеть напоминание о проливе', icon: 'assets/icons/icon-192.png', tag: 'teatimer-test' };
      if (reg && reg.showNotification) await reg.showNotification('TeaTimer 🍵', opts); else new Notification('TeaTimer 🍵', opts);
    } catch (e) { console.warn(e); }
  }
  const el = document.getElementById('alert-state');
  if (el) el.textContent = alertStateText();
}
function alertStateText() {
  if (!('Notification' in window)) return 'уведомления не поддерживаются';
  return { granted: 'уведомления разрешены', denied: 'уведомления запрещены в браузере', default: 'разрешение ещё не выдано' }[Notification.permission];
}

function timerFinished() {
  if (state.settings.sound_enabled) playGong();
  if (state.settings.vibration_enabled && navigator.vibrate) {
    navigator.vibrate([200, 100, 400]);
  }
  notifyBrewReady();
}

// На Android Chrome `new Notification()` бросает исключение — нужен showNotification через SW.
// Показываем только если приложение свёрнуто: на экране и так видно «Пора сливать».
async function notifyBrewReady() {
  try {
    if (!('Notification' in window) || Notification.permission !== 'granted') return;
    if (!document.hidden && state.currentScreen === 'timer') return;
    const opts = {
      body: 'Пролив готов — сливайте чай',
      icon: 'assets/icons/icon-192.png',
      badge: 'assets/icons/icon-192.png',
      tag: 'teatimer-ready',
      renotify: true,
      vibrate: [200, 100, 400]
    };
    const reg = 'serviceWorker' in navigator ? await navigator.serviceWorker.getRegistration() : null;
    if (reg && reg.showNotification) await reg.showNotification('TeaTimer 🍵', opts);
    else new Notification('TeaTimer 🍵', opts);
  } catch (e) { console.warn('Notification failed', e); }
}

// Вернулись в приложение — сразу догоняем время и возвращаем wake lock
document.addEventListener('visibilitychange', () => {
  if (document.hidden || !state.timerTargetEnd) return;
  if (state.currentScreen !== 'timer') { if (state.timerTargetEnd <= Date.now()) { onAlarm(); } return; }
  updateTimerDisplay();
  if (state.timerRunning && state.settings && state.settings.keep_screen_on && !state.wakeLock) requestWakeLock();
});

// Напоминание «слейте чай» — отдельный звук, не такой, как гонг окончания пролива
function playReminder() {
  const id = (state.settings && state.settings.reminder_sound) || 'bell-sound';
  const audio = document.getElementById(id) || document.getElementById('bell-sound');
  if (audio) { audio.currentTime = 0; audio.play().catch(() => {}); }
}
async function setReminderSound(id) {
  state.settings.reminder_sound = id;
  await db.setSetting('reminder_sound', id);
  renderSettings();
  playReminder();
}

// Конец всей церемонии (после последнего слива) — «Мягкий звон»
function playCeremonyEnd() {
  if (state.settings && state.settings.sound_enabled) {
    const a = document.getElementById('soft-ring-sound');
    if (a) { a.currentTime = 0; a.play().catch(() => {}); }
  }
  if (state.settings && state.settings.vibration_enabled && navigator.vibrate) navigator.vibrate([120, 80, 120, 80, 240]);
}

function playGong() {
  const audio = document.getElementById('gong-sound');
  if (audio) {
    audio.currentTime = 0;
    audio.play().catch(() => {});
  }
}

function pourTea() {
  const session = state.currentSession;
  if (!session) return;
  const idx = session.infusion_log.findIndex(i => i.poured_at === null && !i.skipped);
  if (idx >= 0) {
    const inf = session.infusion_log[idx];
    // + = передержка, − = слили раньше времени
    const delta = state.timerTargetEnd ? (Date.now() - state.timerTargetEnd) / 1000 : 0;
    inf.poured_at = new Date().toISOString();
    inf.actual_seconds = Math.max(1, Math.round(inf.planned_seconds + delta));
    inf.overtime_seconds = Math.max(0, Math.round(delta));
    db.saveSession(session);
  }
  stopTimer();
  state.timerTargetEnd = null;
  if (navigator.vibrate && state.settings.vibration_enabled) navigator.vibrate(14);
  const nextIdx = session.infusion_log.findIndex(i => i.poured_at === null && !i.skipped);
  if (nextIdx >= 0) {
    renderTimer();
  } else {
    finishSession();
  }
}

function skipInfusion() {
  const session = state.currentSession;
  if (!session) return;
  const idx = session.infusion_log.findIndex(i => i.poured_at === null && !i.skipped);
  if (idx >= 0) {
    session.infusion_log[idx].skipped = true;
    db.saveSession(session);
  }
  stopTimer();
  state.timerTargetEnd = null;
  const nextIdx = session.infusion_log.findIndex(i => i.poured_at === null && !i.skipped);
  if (nextIdx >= 0) {
    renderTimer();
  } else {
    finishSession();
  }
}

async function finishSession() {
  stopTimer();
  state.timerTargetEnd = null;
  const session = state.currentSession;
  let sheetId = null;
  if (session && !session.end_time) {
    if (sessionPours(session) === 0) {
      // Ничего не слили — запись не нужна
      await db.deleteSession(session.id);
    } else {
      session.end_time = new Date().toISOString();
      await db.saveSession(session);
      sheetId = session.id;
    }
    state.sessions = await db.getSessions();
  }
  state.currentSession = null;
  if (sheetId) playCeremonyEnd();
  navigate('history');
  if (sheetId) setTimeout(() => openSessionSheet(sheetId, { justFinished: true }), 350);
}

// Wake Lock
async function requestWakeLock() {
  try {
    if ('wakeLock' in navigator) {
      state.wakeLock = await navigator.wakeLock.request('screen');
    }
  } catch (e) { console.warn('Wake lock failed', e); }
}

function releaseWakeLock() {
  if (state.wakeLock) {
    state.wakeLock.release().catch(() => {});
    state.wakeLock = null;
  }
}

// ============================================
// Screen: History
// ============================================
// ============================================
// Оценки: локальный сервис с задатком под сервер
// ============================================
// Данные оценки (и чая, и чаепития) уже содержат всё, что понадобится
// для синхронизации: device_id (анонимный), updated_at и sync-статус.
// Когда появится сервер — достаточно реализовать push()/pull() ниже,
// остальное приложение менять не придётся.
const RatingService = {
  backend: 'local',

  deviceId() {
    try {
      let id = localStorage.getItem('teatimer_device_id');
      if (!id) { id = 'dev_' + generateId() + generateId(); localStorage.setItem('teatimer_device_id', id); }
      return id;
    } catch (e) { return 'dev_anonymous'; }
  },

  // Моя оценка чая (1..5) или 0
  teaRating(teaId) {
    const r = state.teaRatings && state.teaRatings[teaId];
    return r ? r.rating : 0;
  },

  async setTeaRating(teaId, n) {
    const now = new Date().toISOString();
    if (!n) {
      delete state.teaRatings[teaId];
      await db.setSetting('tea_rating:' + teaId, null);
      return;
    }
    const rec = { tea_id: teaId, rating: n, device_id: this.deviceId(), updated_at: now, sync: 'pending' };
    state.teaRatings[teaId] = rec;
    await db.setSetting('tea_rating:' + teaId, rec);
  },

  // Средняя по чаепитиям: { avg, count }
  sessionStats(teaId) {
    const rated = (state.sessions || []).filter(s => s.tea_id === teaId && s.rating);
    if (!rated.length) return { avg: 0, count: 0 };
    return { avg: rated.reduce((a, s) => a + s.rating, 0) / rated.length, count: rated.length };
  },

  // Для списков: сначала явная оценка чая, иначе среднее по чаепитиям
  displayRating(teaId) {
    const mine = this.teaRating(teaId);
    if (mine) return { value: mine, kind: 'mine' };
    const st = this.sessionStats(teaId);
    return st.count ? { value: st.avg, kind: 'avg' } : null;
  },

  async setSessionRating(sessionId, n) {
    const s = state.sessions.find(x => x.id === sessionId);
    if (!s) return 0;
    const next = s.rating === n ? 0 : n;      // тап по той же звезде снимает оценку
    s.rating = next || null;
    s.rated_at = next ? new Date().toISOString() : null;
    s.device_id = this.deviceId();
    s.sync = 'pending';
    await db.saveSession(s);
    return next;
  },

  // --- задел под сервер ---
  async push() { return { pushed: 0, backend: this.backend }; },
  async globalStats(/* teaId */) { return null; }   // { avg, count } от сообщества, когда появится сервер
};

function ratingBadge(teaId) {
  const r = RatingService.displayRating(teaId);
  if (!r) return '';
  return `<span class="rbadge ${r.kind}">★ ${r.value.toFixed(1)}</span>`;
}

// ---- helpers ----
function dayKey(d) {
  d = new Date(d);
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}
function hhmm(d) {
  d = new Date(d);
  return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
}
function sessionMinutes(s) {
  const start = new Date(s.start_time);
  const end = s.end_time ? new Date(s.end_time) : start;
  return Math.max(0, Math.round((end - start) / 60000));
}
function sessionPours(s) {
  return (s.infusion_log || []).filter(i => i.poured_at).length;
}
function starsHtml(n, cls = '') {
  n = n || 0;
  let out = '';
  for (let i = 1; i <= 5; i++) out += `<i class="${i <= n ? 'on' : ''}">★</i>`;
  return `<span class="stars ${cls}" aria-label="Оценка ${n} из 5">${out}</span>`;
}
function dayLabel(key) {
  const today = dayKey(new Date());
  const y = new Date(); y.setDate(y.getDate() - 1);
  if (key === today) return 'Сегодня';
  if (key === dayKey(y)) return 'Вчера';
  const [Y, M, D] = key.split('-').map(Number);
  return new Date(Y, M - 1, D).toLocaleDateString('ru-RU', { weekday: 'short', day: 'numeric', month: 'long' });
}
function plural(n, one, few, many) {
  const m10 = n % 10, m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return one;
  if (m10 >= 2 && m10 <= 4 && (m100 < 10 || m100 >= 20)) return few;
  return many;
}

// Серия: сколько дней подряд (до сегодня/вчера) был хотя бы один чай
function calcStreak(sessions) {
  const days = new Set(sessions.map(s => dayKey(s.start_time)));
  const d = new Date();
  if (!days.has(dayKey(d))) d.setDate(d.getDate() - 1);
  let n = 0;
  while (days.has(dayKey(d))) { n++; d.setDate(d.getDate() - 1); }
  return n;
}

// Столбики для графика: неделя — 7 дней, месяц — 30 дней, всё время — 12 месяцев
function buildBuckets(sessions, period) {
  const buckets = [];
  const now = new Date();
  if (period === 'all') {
    for (let i = 11; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      buckets.push({ key: d.getFullYear() + '-' + d.getMonth(), label: d.toLocaleDateString('ru-RU', { month: 'short' }).replace('.', ''), n: 0, cur: i === 0 });
    }
    sessions.forEach(s => {
      const d = new Date(s.start_time);
      const b = buckets.find(x => x.key === d.getFullYear() + '-' + d.getMonth());
      if (b) b.n++;
    });
  } else {
    const days = period === 'week' ? 7 : 30;
    for (let i = days - 1; i >= 0; i--) {
      const d = new Date(now); d.setDate(d.getDate() - i);
      buckets.push({
        key: dayKey(d),
        label: period === 'week' ? d.toLocaleDateString('ru-RU', { weekday: 'short' }) : String(d.getDate()),
        n: 0, cur: i === 0
      });
    }
    sessions.forEach(s => {
      const b = buckets.find(x => x.key === dayKey(s.start_time));
      if (b) b.n++;
    });
  }
  return buckets;
}

function setHistoryPeriod(p) {
  state.historyPeriod = p;
  renderHistory();
}

// ============================================
// Screen: History
// ============================================

// «Вкусы и оценки»: любимые вкусовые теги, лучшие по оценке, расход заварки
function tasteStatsHtml(sessions) {
  const tagCount = {};
  sessions.forEach(s => (s.infusion_log || []).forEach(i => (i.tags || []).forEach(t => { tagCount[t] = (tagCount[t] || 0) + 1; })));
  const tags = Object.entries(tagCount).sort((a, b) => b[1] - a[1]).slice(0, 8);
  const byTea = {};
  sessions.filter(s => s.rating).forEach(s => {
    const k = s.tea_id; (byTea[k] ||= { id: s.tea_id, name: s.tea_name_snapshot, sum: 0, n: 0 });
    byTea[k].sum += s.rating; byTea[k].n++;
  });
  const best = Object.values(byTea).map(x => ({ ...x, avg: x.sum / x.n })).sort((a, b) => b.avg - a.avg || b.n - a.n).slice(0, 3);
  const grams = sessions.reduce((a, s) => a + (+s.grams || 0), 0);
  if (!tags.length && !best.length && !grams) return '';
  return `
  <section class="panel mt-16">
    <span class="overline">Вкусы и оценки</span>
    ${grams ? `<p class="ts-line"><b>${(Math.round(grams * 10) / 10).toString().replace('.', ',')} г</b> заварки за период</p>` : ''}
    ${tags.length ? `<div class="ts-tags">${tags.map(([t, n]) => `<span>${escapeHtml(t)} <em>${n}</em></span>`).join('')}</div>` : ''}
    ${best.length ? `<div class="ts-best">${best.map(b => `
      <div class="toptea" onclick="navigate('tea-detail',{teaId:'${b.id}'})">
        <span class="toptea-name">${escapeHtml(b.name)}</span>
        <span class="ts-star">★ ${b.avg.toFixed(1)}</span>
      </div>`).join('')}</div>` : ''}
  </section>`;
}

function renderHistory() {
  const container = document.getElementById('screen-history');
  if (!container) return;

  const period = state.historyPeriod || 'week';
  const all = state.sessions ? [...state.sessions].sort((a, b) => new Date(b.start_time) - new Date(a.start_time)) : [];

  const cutoff = new Date();
  if (period === 'week') cutoff.setDate(cutoff.getDate() - 6);
  else if (period === 'month') cutoff.setDate(cutoff.getDate() - 29);
  cutoff.setHours(0, 0, 0, 0);
  const sessions = period === 'all' ? all : all.filter(s => new Date(s.start_time) >= cutoff);

  // ---- Статистика периода ----
  const total = sessions.length;
  const totalMin = sessions.reduce((a, s) => a + sessionMinutes(s), 0);
  const totalPours = sessions.reduce((a, s) => a + sessionPours(s), 0);
  const rated = sessions.filter(s => s.rating);
  const avgRating = rated.length ? rated.reduce((a, s) => a + s.rating, 0) / rated.length : 0;
  const streak = calcStreak(all);

  // ---- График ----
  const buckets = buildBuckets(sessions, period);
  const maxN = Math.max(1, ...buckets.map(b => b.n));
  const dense = buckets.length > 12;
  const labelEvery = buckets.length > 12 ? 5 : 1;
  const chartHtml = buckets.map((b, i) => {
    const h = b.n ? Math.max(10, Math.round((b.n / maxN) * 100)) : 4;
    const showLabel = (buckets.length - 1 - i) % labelEvery === 0;
    return `
      <div class="hc-col ${b.cur ? 'cur' : ''} ${b.n ? '' : 'empty'}" title="${b.n} ${plural(b.n, 'чаепитие', 'чаепития', 'чаепитий')}">
        <span class="hc-val">${b.n && !dense ? b.n : ''}</span>
        <span class="hc-bar" style="height:${h}%"></span>
        <span class="hc-lab">${showLabel ? b.label : ''}</span>
      </div>`;
  }).join('');

  // ---- Сорта (по категориям) и любимые чаи ----
  const catCounts = {};
  const teaCounts = {};
  sessions.forEach(s => {
    const t = getTea(s.tea_id);
    const cid = t ? t.category : 'other';
    catCounts[cid] = (catCounts[cid] || 0) + 1;
    const k = s.tea_id + '|' + s.tea_name_snapshot;
    teaCounts[k] = (teaCounts[k] || 0) + 1;
  });
  const catList = Object.entries(catCounts).sort((a, b) => b[1] - a[1]).map(([id, n]) => {
    const c = CATEGORIES.find(x => x.id === id);
    return { id, n, name: c ? c.name_ru : 'Другое', color: c ? c.accent : '#B9AB88' };
  });
  const topTeas = Object.entries(teaCounts).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k, n]) => {
    const [id, name] = k.split('|');
    const t = getTea(id);
    const c = t ? getCategory(t.category) : null;
    return { id, name, n, color: c ? c.accent : '#B9AB88' };
  });
  const topMax = topTeas.length ? topTeas[0].n : 1;

  // ---- Список по дням ----
  const groups = {};
  sessions.forEach(s => { (groups[dayKey(s.start_time)] ||= []).push(s); });

  const sessionRow = (s) => {
    const t = getTea(s.tea_id);
    const c = t ? getCategory(t.category) : null;
    const pours = sessionPours(s);
    const planned = (s.infusion_log || []).length;
    return `
      <button class="hrow" onclick="openSessionSheet('${s.id}')">
        <span class="gem" style="--c:${c ? c.accent : '#B9AB88'}"></span>
        <span class="hrow-main">
          <span class="hrow-name">${escapeHtml(s.tea_name_snapshot)}</span>
          <span class="hrow-meta">${hhmm(s.start_time)} · ${pours} из ${planned} пр · ${sessionMinutes(s)} мин</span>
        </span>
        ${s.rating ? starsHtml(s.rating, 'sm') : '<span class="hrow-rate">оценить</span>'}
      </button>`;
  };

  container.innerHTML = `
    <div class="screen-content">
      <h1 class="page-title">История</h1>

      <div class="segmented mb-16">
        <button class="segment ${period === 'week' ? 'active' : ''}" onclick="setHistoryPeriod('week')">Неделя</button>
        <button class="segment ${period === 'month' ? 'active' : ''}" onclick="setHistoryPeriod('month')">Месяц</button>
        <button class="segment ${period === 'all' ? 'active' : ''}" onclick="setHistoryPeriod('all')">Всё время</button>
      </div>

      <section class="panel hero-stats">
        <div class="hs-top">
          <div class="hs-big">
            <span class="hs-num">${total}</span>
            <span class="hs-cap">${plural(total, 'чаепитие', 'чаепития', 'чаепитий')}</span>
          </div>
          <div class="hs-streak ${streak ? '' : 'off'}">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3c1 3.5 5 5.5 5 10a5 5 0 0 1-10 0c0-2 1-3 2-4 .3 1.3 1 2 2 2 0-3-1-5 1-8z"/></svg>
            <b>${streak}</b> ${plural(streak, 'день', 'дня', 'дней')} подряд
          </div>
        </div>
        <div class="hist-chart ${dense ? 'dense' : ''}">${chartHtml}</div>
        <div class="hs-row">
          <div><b>${total ? formatDuration(totalMin) : '—'}</b><span>за чаем</span></div>
          <div><b>${totalPours}</b><span>${plural(totalPours, 'пролив', 'пролива', 'проливов')}</span></div>
          <div><b>${rated.length ? avgRating.toFixed(1) : '—'}</b><span>средняя оценка</span></div>
        </div>
      </section>

      ${catList.length ? `
      <section class="panel mt-16">
        <span class="overline">Что пьём</span>
        <div class="catbar">${catList.map(c => `<i style="flex:${c.n};--c:${c.color}" title="${escapeHtml(c.name)} — ${c.n}"></i>`).join('')}</div>
        <div class="catlegend">
          ${catList.slice(0, 5).map(c => `<span><i style="--c:${c.color}"></i>${escapeHtml(c.name)} <em>${Math.round(c.n / total * 100)}%</em></span>`).join('')}
        </div>
        ${topTeas.length ? `
        <div class="topteas">
          ${topTeas.map((t, i) => `
            <div class="toptea" onclick="navigate('tea-detail',{teaId:'${t.id}'})">
              <span class="toptea-n">${i + 1}</span>
              <span class="toptea-name">${escapeHtml(t.name)}</span>
              <span class="toptea-bar"><i style="width:${Math.round(t.n / topMax * 100)}%;--c:${t.color}"></i></span>
              <span class="toptea-c">${t.n}</span>
            </div>`).join('')}
        </div>` : ''}
      </section>` : ''}

      ${tasteStatsHtml(sessions)}

      <div class="hist-groups">
        ${Object.entries(groups).map(([key, list]) => `
          <section>
            <div class="day-head"><span>${dayLabel(key)}</span><em>${list.length} ${plural(list.length, 'чай', 'чая', 'чаёв')}</em></div>
            <div class="panel flush">${list.map(sessionRow).join('')}</div>
          </section>`).join('')}
      </div>

      ${total === 0 ? `
        <div class="empty-state">
          <svg width="64" height="64" viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10 26h40v6a18 18 0 0 1-18 18h-4A18 18 0 0 1 10 32z"/><path d="M50 29h3a5 5 0 0 1 0 10h-5"/><path d="M22 10c-3 3 3 5 0 9M32 8c-3 3 3 5 0 9M42 10c-3 3 3 5 0 9"/></svg>
          <p class="font-display">${all.length ? 'За этот период пусто' : 'Пока пусто'}</p>
          <span>${all.length ? 'Выберите другой период или заварите чай' : 'Заварите первый чай — и история появится здесь'}</span>
        </div>` : ''}
    </div>
  `;
}

// ============================================
// Bottom sheet: детали чаепития
// ============================================
function closeSessionSheet() {
  const el = document.getElementById('session-sheet');
  if (!el) return;
  const note = el.querySelector('#sheet-note');
  if (note) note.blur();                    // сохранить заметку до закрытия
  el.classList.remove('open');
  setTimeout(() => el.remove(), 260);
}

async function saveSessionPatch(id, patch) {
  const s = state.sessions.find(x => x.id === id);
  if (!s) return;
  Object.assign(s, patch);
  await db.saveSession(s);
}

async function rateSession(id, n) {
  const next = await RatingService.setSessionRating(id, n);
  const host = document.getElementById('sheet-stars');
  if (host) host.querySelectorAll('button').forEach((el, i) => el.classList.toggle('on', i < next));
  const hint = document.querySelector('#session-sheet .sheet-hint');
  if (hint && next) hint.textContent = ['', 'Не зашло', 'Так себе', 'Нормально', 'Хороший чай', 'Отличный чай!'][next];
  if (navigator.vibrate && state.settings.vibration_enabled) navigator.vibrate(8);
  refreshVisibleScreen();
}

// Перерисовать открытый экран, чтобы данные сразу были актуальны
function refreshVisibleScreen() {
  const sc = state.currentScreen;
  if (sc === 'history') renderHistory();
  else if (sc === 'home') renderHome();
  else if (sc === 'catalog') updateCatalogList();
}

async function saveSessionNote(id, text) {
  await saveSessionPatch(id, { notes: text.trim() });
  refreshVisibleScreen();
}

function repeatSession(id) {
  const s = state.sessions.find(x => x.id === id);
  if (!s) return;
  closeSessionSheet();
  setTimeout(() => navigate('session-setup', { teaId: s.tea_id }), 120);
}

let _deleteArm = null;
async function deleteSessionConfirm(id, btn) {
  if (_deleteArm !== id) {
    _deleteArm = id;
    btn.textContent = 'Нажмите ещё раз — удалить';
    btn.classList.add('armed');
    setTimeout(() => { if (_deleteArm === id) { _deleteArm = null; if (btn.isConnected) { btn.textContent = 'Удалить запись'; btn.classList.remove('armed'); } } }, 3000);
    return;
  }
  _deleteArm = null;
  await db.deleteSession(id);
  state.sessions = await db.getSessions();
  closeSessionSheet();
  refreshVisibleScreen();
}

function openSessionSheet(id, opts = {}) {
  const s = state.sessions.find(x => x.id === id);
  if (!s) return;
  closeSessionSheet();

  const t = getTea(s.tea_id);
  const c = t ? getCategory(t.category) : null;
  const accent = c ? c.accent : '#B9AB88';
  const log = s.infusion_log || [];

  // Факт и передержка по каждому проливу. Новые записи хранят actual/overtime,
  // для старых считаем по разнице между сливами.
  let prev = new Date(s.start_time).getTime();
  const rows = log.map((inf, i) => {
    let actual = null, over = 0;
    if (inf.poured_at) {
      const at = new Date(inf.poured_at).getTime();
      if (typeof inf.actual_seconds === 'number') {
        actual = inf.actual_seconds;
        over = inf.overtime_seconds || 0;
      } else {
        actual = Math.max(1, Math.round((at - prev) / 1000));
        over = Math.max(0, actual - inf.planned_seconds);
      }
      prev = at;
    }
    return { i: i + 1, planned: inf.planned_seconds, actual, over, skipped: !!inf.skipped, tags: inf.tags || [] };
  });
  const maxSec = Math.max(1, ...rows.map(r => Math.max(r.planned, r.actual || 0)));
  const totalActual = rows.reduce((a, r) => a + (r.actual || 0), 0);
  const totalOver = rows.reduce((a, r) => a + r.over, 0);
  const totalPlanned = rows.filter(r => r.actual).reduce((a, r) => a + r.planned, 0);

  const sheet = document.createElement('div');
  sheet.id = 'session-sheet';
  sheet.className = 'sheet';
  sheet.style.setProperty('--c', accent);
  sheet.innerHTML = `
    <div class="sheet-backdrop" onclick="closeSessionSheet()"></div>
    <div class="sheet-panel" role="dialog" aria-label="Чаепитие">
      <div class="sheet-grab"></div>
      <div class="sheet-head">
        <span class="gem lg" style="--c:${accent}"></span>
        <div>
          <h2>${escapeHtml(s.tea_name_snapshot)}</h2>
          <span>${dayLabel(dayKey(s.start_time))}, ${hhmm(s.start_time)}${s.end_time ? ' → ' + hhmm(s.end_time) : ''}</span>
        </div>
      </div>

      ${opts.justFinished ? '<p class="sheet-hint">Чаепитие завершено. Как вам этот чай?</p>' : ''}

      <div class="sheet-stars" id="sheet-stars">
        ${[1, 2, 3, 4, 5].map(n => `<button class="${(s.rating || 0) >= n ? 'on' : ''}" onclick="rateSession('${s.id}', ${n})" aria-label="${n}">★</button>`).join('')}
      </div>

      <div class="sheet-stats">
        <div><b>${sessionPours(s)}<small>/${log.length}</small></b><span>проливов</span></div>
        <div><b>${formatTime(totalActual)}</b><span>в чайнике</span></div>
        <div class="${totalOver ? 'warn' : ''}"><b>${totalOver ? '+' + formatTime(totalOver) : '0:00'}</b><span>передержка</span></div>
      </div>

      <div class="sheet-gm">
        <label>Заварка <input type="number" inputmode="decimal" step="0.5" min="0" value="${s.grams || ''}" placeholder="—" onchange="saveSessionGm('${s.id}', 'grams', this.value)"><em>г</em></label>
        <label>Посуда <input type="number" inputmode="numeric" step="10" min="0" value="${s.vessel_ml || ''}" placeholder="—" onchange="saveSessionGm('${s.id}', 'vessel', this.value)"><em>мл</em></label>
        <span id="sg-ratio">${gmRatioText(s.grams, s.vessel_ml, t)}</span>
      </div>

      <span class="overline">Проливы: время с передержкой</span>
      <div class="sheet-bars">
        ${rows.map(r => {
          const planW = Math.round(Math.min(r.planned, r.actual || r.planned) / maxSec * 100);
          const overW = Math.round(r.over / maxSec * 100);
          return `
          <div class="sb ${r.skipped ? 'skip' : ''}">
            <span class="sb-n">${r.i}</span>
            <span class="sb-track">
              ${r.actual ? `<i class="fact" style="width:${planW}%"></i>${overW ? `<i class="over" style="left:${planW}%;width:${overW}%"></i>` : ''}` : `<i class="plan" style="width:${Math.round(r.planned / maxSec * 100)}%"></i>`}
              <i class="mark" style="left:${Math.round(r.planned / maxSec * 100)}%"></i>
            </span>
            <span class="sb-v">${r.skipped ? 'пропущен' : r.actual
              ? `<b>${formatTime(r.actual)}</b><small>план ${formatTime(r.planned)}</small>${r.over ? `<em>+${formatTime(r.over)}</em>` : ''}`
              : `— <small>план ${formatTime(r.planned)}</small>`}</span>
          </div>`;
        }).join('')}
      </div>

      ${rows.some(r => r.tags.length) ? `
      <span class="overline">Вкус по проливам</span>
      <div class="sheet-tastes">
        ${rows.filter(r => r.tags.length).map(r => `<div><b>${r.i}</b>${r.tags.map(t => `<span>${escapeHtml(t)}</span>`).join('')}</div>`).join('')}
      </div>` : ''}
      <div class="sheet-total">
        <span>Всего: <b>${formatTime(totalActual)}</b> <small>при плане ${formatTime(totalPlanned)}</small></span>
        <span class="${totalOver ? 'warn' : ''}">${totalOver ? 'передержка +' + formatTime(totalOver) : 'без передержки'}</span>
      </div>

      ${s.effects_snapshot && Object.keys(s.effects_snapshot).length ? `
        <div class="sheet-tags">${Object.keys(s.effects_snapshot).map(k => `<span class="tag">${escapeHtml(s.effects_snapshot[k] || k)}</span>`).join('')}</div>` : ''}

      <label class="overline" for="sheet-note">Заметка</label>
      <textarea id="sheet-note" class="sheet-note" rows="2" placeholder="Вкус, аромат, послевкусие…" onblur="saveSessionNote('${s.id}', this.value)">${escapeHtml(s.notes || '')}</textarea>

      <div class="sheet-actions">
        <button class="btn-primary sm" onclick="repeatSession('${s.id}')">Заварить снова</button>
        <button class="btn-secondary" onclick="closeSessionSheet()">Закрыть</button>
      </div>
      <button class="sheet-delete" onclick="deleteSessionConfirm('${s.id}', this)">Удалить запись</button>
    </div>
  `;
  document.getElementById('app').appendChild(sheet);
  requestAnimationFrame(() => sheet.classList.add('open'));
}

// ============================================
// Screen: Settings
// ============================================
function renderSettings() {
  const container = document.getElementById('screen-settings');
  if (!container) return;

  const s = state.settings || {};

  container.innerHTML = `
    <div class="screen-content">
      <div style="margin-bottom: 24px;">
        <h1 class="page-title">Настройки</h1>
      </div>

      <div style="display:flex;flex-direction:column;gap:26px;">
        <div style="display:flex;flex-direction:column;gap:10px;">
          <span class="overline">Сигнал</span>
          <div class="panel flush">
          <div class="settings-row">
            <span class="label">Звук гонга</span>
            <div class="toggle ${s.sound_enabled ? 'on' : ''}" onclick="toggleSetting('sound_enabled')">
              <span class="knob"></span>
            </div>
          </div>
          <div class="settings-row">
            <span class="label">Вибрация</span>
            <div class="toggle ${s.vibration_enabled ? 'on' : ''}" onclick="toggleSetting('vibration_enabled')">
              <span class="knob"></span>
            </div>
          </div>
          <div class="settings-row">
            <div>
              <span class="label">Повторять сигнал</span>
              <span class="sublabel">каждые 30 с, пока не слили</span>
            </div>
            <div class="toggle ${s.repeat_alert ? 'on' : ''}" onclick="toggleSetting('repeat_alert')">
              <span class="knob"></span>
            </div>
          </div>
          <div class="settings-row" style="flex-direction:column;align-items:stretch;gap:10px;">
            <div>
              <span class="label">Звук напоминания</span>
              <span class="sublabel">отличается от гонга окончания пролива</span>
            </div>
            <div class="segmented">
              <button class="segment ${s.reminder_sound !== 'soft-ring-sound' ? 'active' : ''}" onclick="setReminderSound('bell-sound')">Колокольчик</button>
              <button class="segment ${s.reminder_sound === 'soft-ring-sound' ? 'active' : ''}" onclick="setReminderSound('soft-ring-sound')">Мягкий звон</button>
            </div>
          </div>
          <div class="settings-row">
            <div>
              <span class="label">Работать в фоне</span>
              <span class="sublabel">тихая «петля» не даёт телефону усыпить таймер</span>
            </div>
            <div class="toggle ${s.bg_keepalive ? 'on' : ''}" onclick="toggleSetting('bg_keepalive')">
              <span class="knob"></span>
            </div>
          </div>
          <div class="settings-row" style="cursor:pointer;" onclick="testAlert()">
            <div>
              <span class="label">Проверить сигнал</span>
              <span class="sublabel" id="alert-state">${alertStateText()}</span>
            </div>
            <span style="color:var(--text-tertiary);">▶</span>
          </div>
          <div class="settings-row">
            <div>
              <span class="label">Не гасить экран</span>
              <span class="sublabel">на время сессии</span>
            </div>
            <div class="toggle ${s.keep_screen_on ? 'on' : ''}" onclick="toggleSetting('keep_screen_on')">
              <span class="knob"></span>
            </div>
          </div>
          </div>
        </div>

        <div style="display:flex;flex-direction:column;gap:10px;">
          <span class="overline">Вид</span>
          <div class="segmented">
            <button class="segment ${s.theme === 'light' ? 'active' : ''}" onclick="setTheme('light')">Светлая</button>
            <button class="segment ${s.theme === 'dark' ? 'active' : ''}" onclick="setTheme('dark')">Тёмная</button>
            <button class="segment ${s.theme === 'system' ? 'active' : ''}" onclick="setTheme('system')">Как в системе</button>
          </div>
        </div>

        <div style="display:flex;flex-direction:column;gap:2px;">
          <span class="overline" style="padding-bottom:8px;">Данные</span>
          <div class="panel flush">
          <div class="settings-row" style="cursor:pointer;" onclick="exportData()">
            <div>
              <span class="label">Сохранить копию</span>
              <span class="sublabel">${s.last_backup ? 'последняя: ' + new Date(s.last_backup).toLocaleDateString('ru-RU') : 'ещё не сохраняли'} · ${state.storagePersisted ? 'защита от очистки включена' : 'файл JSON'}</span>
            </div>
            <span style="font-family:'Karla',sans-serif;font-weight:500;font-size:14px;color:var(--text-tertiary);">→</span>
          </div>
          <div class="settings-row" style="cursor:pointer;" onclick="importData()">
            <span class="label">Восстановить из копии</span>
            <span style="font-family:'Karla',sans-serif;font-weight:500;font-size:14px;color:var(--text-tertiary);">→</span>
          </div>
          <div class="settings-row" style="cursor:pointer;" onclick="clearAllData()">
            <span class="label" style="color:var(--accent-red);">Очистить все данные</span>
          </div>
          </div>
        </div>
      </div>

      <div style="margin-top:40px;display:flex;flex-direction:column;gap:4px;">
        <span style="font-family:'Karla',sans-serif;font-weight:400;font-size:13px;line-height:1.4;color:var(--text-tertiary);">Всё хранится только на этом устройстве. Сервера нет.</span>
        <span style="font-family:'Karla',sans-serif;font-weight:400;font-size:13px;line-height:1.4;color:var(--text-muted);">TeaTimer ${APP_VERSION} · база чаёв: ${TEAS.length} позиций</span>
      </div>
    </div>
  `;
}

async function toggleSetting(key) {
  const val = !state.settings[key];
  state.settings[key] = val;
  await db.setSetting(key, val);
  renderSettings();
  if (key === 'sound_enabled' && val) playGong();
}

async function setTheme(theme) {
  state.settings.theme = theme;
  await db.setSetting('theme', theme);
  applyTheme();
  renderSettings();
}

async function buildBackup() {
  return {
    sessions: await db.getSessions(),
    favorites: await db.getFavorites(),
    customTeas: await db.getCustomTeas(),
    presets: await db.getPresets(),
    teaRatings: await db.getTeaRatings(),
    device_id: RatingService.deviceId(),
    settings: state.settings,
    exportDate: new Date().toISOString(),
    version: '1.1'
  };
}

// Поделиться файлом (на телефоне — в «Файлы», мессенджер, облако) или скачать
async function exportData() {
  const data = await buildBackup();
  const name = `teatimer-backup-${new Date().toISOString().split('T')[0]}.json`;
  const file = new File([JSON.stringify(data, null, 2)], name, { type: 'application/json' });
  let done = false;
  try {
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({ files: [file], title: 'Копия TeaTimer' });
      done = true;
    }
  } catch (e) { if (e && e.name === 'AbortError') return; }
  if (!done) {
    const url = URL.createObjectURL(file);
    const a = document.createElement('a');
    a.href = url; a.download = name; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }
  state.settings.last_backup = new Date().toISOString();
  await db.setSetting('last_backup', state.settings.last_backup);
  refreshVisibleScreen();
}

async function snoozeBackup() {
  const until = new Date(Date.now() + 7 * 864e5).toISOString();
  state.settings.backup_snooze_until = until;
  await db.setSetting('backup_snooze_until', until);
  renderHome();
}
function backupDue() {
  const n = (state.sessions || []).length;
  if (n < 3) return false;
  const st = state.settings || {};
  if (st.backup_snooze_until && new Date(st.backup_snooze_until) > new Date()) return false;
  if (!st.last_backup) return true;
  return Date.now() - new Date(st.last_backup).getTime() > 30 * 864e5;
}
async function requestPersistentStorage() {
  try {
    if (navigator.storage && navigator.storage.persist) state.storagePersisted = await navigator.storage.persist();
  } catch (e) { /* ignore */ }
}

function importData() {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = '.json';
  input.onchange = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    try {
      const text = await file.text();
      const data = JSON.parse(text);
      if (data.sessions) {
        for (const s of data.sessions) await db.saveSession(s);
      }
      if (data.favorites) {
        const existing = new Set(await db.getFavorites());
        for (const f of data.favorites) {
          if (!existing.has(f)) await db.toggleFavorite(f);
        }
      }
      if (data.customTeas) {
        for (const t of data.customTeas) await db.saveCustomTea(t);
      }
      if (data.presets) {
        for (const p of data.presets) await db.savePreset(p);
      }
      if (data.teaRatings) {
        for (const [id, v] of Object.entries(data.teaRatings)) await db.setSetting('tea_rating:' + id, v);
      }
      alert('Данные импортированы!');
      await loadAppData();
      navigate('home');
    } catch (err) {
      alert('Ошибка импорта: ' + err.message);
    }
  };
  input.click();
}

async function clearAllData() {
  if (!confirm('Все сессии, избранное и настройки будут удалены. Продолжить?')) return;
  const req = indexedDB.deleteDatabase(DB_NAME);
  req.onsuccess = () => {
    alert('Данные очищены. Перезагрузите страницу.');
    location.reload();
  };
}

// ============================================
// Color utility
// ============================================
function adjustColor(hex, amount) {
  const num = parseInt(hex.replace('#', ''), 16);
  const r = Math.max(0, Math.min(255, (num >> 16) + amount));
  const g = Math.max(0, Math.min(255, ((num >> 8) & 0x00FF) + amount));
  const b = Math.max(0, Math.min(255, (num & 0x0000FF) + amount));
  return '#' + ((r << 16) | (g << 8) | b).toString(16).padStart(6, '0');
}

// ============================================
// Build App Shell
// ============================================
function buildAppShell() {
  const app = document.getElementById('app');
  if (!app) return;

  app.innerHTML = `
    <!-- Screens -->
    <div class="screen active" id="screen-home"></div>
    <div class="screen" id="screen-catalog"></div>
    <div class="screen has-cta" id="screen-tea-detail"></div>
    <div class="screen has-cta" id="screen-session-setup"></div>
    <div class="screen" id="screen-custom-scenario"></div>
    <div class="screen" id="screen-history"></div>
    <div class="screen" id="screen-settings"></div>

    <!-- Timer overlay -->
    <div class="timer-screen" id="screen-timer"></div>

    <!-- Bottom Navigation -->
    <nav class="bottom-nav">
      <button class="nav-item active" onclick="navigate('home')">
        <span class="icon">
          <svg width="20" height="20" viewBox="0 0 24 24"><path d="M4 10h16v10a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z"/><path d="M8 10V7a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v3"/></svg>
        </span>
        <span class="label">Чай</span>
      </button>
      <button class="nav-item" onclick="navigate('catalog')">
        <span class="icon">
          <svg width="20" height="20" viewBox="0 0 24 24"><line x1="4" y1="6" x2="20" y2="6"/><line x1="4" y1="12" x2="20" y2="12"/><line x1="4" y1="18" x2="14" y2="18"/></svg>
        </span>
        <span class="label">Каталог</span>
      </button>
      <button class="nav-item" onclick="navigate('history')">
        <span class="icon">
          <svg width="20" height="20" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>
        </span>
        <span class="label">История</span>
      </button>
      <button class="nav-item" onclick="navigate('settings')">
        <span class="icon">
          <svg width="20" height="20" viewBox="0 0 24 24"><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/><circle cx="5" cy="12" r="1"/></svg>
        </span>
        <span class="label">Ещё</span>
      </button>
    </nav>
  `;
}

// ============================================
// Data Loading
// ============================================
async function loadTeaData() {
  try {
    const res = await fetch('teas.json', { cache: 'no-cache' });
    TEAS_DATA = await res.json();
    CATEGORIES = TEAS_DATA.categories || [];
    TEAS = TEAS_DATA.teas || [];
    if (TEAS_DATA.strength_multiplier) STRENGTH_MULTIPLIER = TEAS_DATA.strength_multiplier;
  } catch (e) {
    console.error('Failed to load teas.json', e);
    CATEGORIES = [{id:'green',name_ru:'Зелёный',accent:'#B6C158'}];
    TEAS = [{id:'long-jing',name_ru:'Лун Цзин',name_cn:'西湖龙井',category:'green',temperature_min:80,temperature_max:85,gaiwan_ratio_g_per_100ml:4,rinse_recommended:false,first_steep_seconds:20,steep_increment_seconds:5,max_infusions:5,description_ru:'Колодец дракона',tags:['классический']}];
  }
}

async function loadAppData() {
  requestPersistentStorage();
  state.settings = await db.getSettings();
  state.favorites = await db.getFavorites();
  state.teaRatings = await db.getTeaRatings();
  state.sessions = await db.getSessions();
  try { state.presets = await db.getPresets(); } catch (e) { state.presets = []; }
  await mergeCustomTeas();
  applyTheme();
}

// ============================================
// Notification Permission
// ============================================
function requestNotificationPermission() {
  if ('Notification' in window && Notification.permission === 'default') {
    Notification.requestPermission();
  }
}

// ============================================
// Service Worker
// ============================================
function registerSW() {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('sw.js').catch(err => {
      console.warn('SW registration failed', err);
    });
  }
}

// ============================================
// Установка PWA: боттом-шит «чайная церемония» при первом открытии
// Android — кнопка установки (beforeinstallprompt) или инструкция, iOS — инструкция
// ============================================
const INSTALL_SEEN_KEY = 'teatimer-install-sheet-seen';
let deferredInstallPrompt = null;

window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferredInstallPrompt = e;
});
window.addEventListener('appinstalled', () => {
  deferredInstallPrompt = null;
  closeInstallSheet();
  try { localStorage.setItem(INSTALL_SEEN_KEY, '1'); } catch (e) { /* приватный режим */ }
});

function getInstallPlatform() {
  const ua = navigator.userAgent || '';
  const iOS = /iPhone|iPad|iPod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (iOS) return 'ios';
  if (/Android/i.test(ua)) return 'android';
  return null;                               // десктоп — шит не показываем
}

function isAppInstalled() {
  return window.matchMedia('(display-mode: standalone)').matches
    || window.matchMedia('(display-mode: fullscreen)').matches
    || navigator.standalone === true;
}

async function maybeShowInstallSheet() {
  if (isAppInstalled()) return;
  const platform = getInstallPlatform();
  if (!platform) return;
  try { if (localStorage.getItem(INSTALL_SEEN_KEY)) return; } catch (e) { return; }
  if (platform === 'android' && !deferredInstallPrompt) {
    // браузер присылает событие установки с задержкой — ждём до 3 с
    for (let i = 0; i < 30 && !deferredInstallPrompt; i++) await new Promise(r => setTimeout(r, 100));
  }
  if (state.currentScreen === 'timer' || document.querySelector('.sheet')) return;
  showInstallSheet(platform);
}

const INSTALL_SHARE_ICON = '<svg class="inst-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12"/><path d="M8 7l4-4 4 4"/><path d="M6 11H5a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-8a1 1 0 0 0-1-1h-1"/></svg>';
const INSTALL_ADD_ICON = '<svg class="inst-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><rect x="4" y="4" width="16" height="16" rx="4"/><path d="M12 8v8M8 12h8"/></svg>';
const INSTALL_MENU_ICON = '<svg class="inst-ico" viewBox="0 0 24 24" fill="currentColor"><circle cx="12" cy="5" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="12" cy="19" r="1.8"/></svg>';

function showInstallSheet(platform) {
  if (document.getElementById('install-sheet')) return;
  const canPrompt = platform === 'android' && !!deferredInstallPrompt;

  let steps;
  if (platform === 'ios') {
    steps = [
      ['一', `Нажмите «Поделиться» ${INSTALL_SHARE_ICON} внизу Safari`],
      ['二', `Выберите «На экран „Домой“» ${INSTALL_ADD_ICON}`],
      ['三', 'Нажмите «Добавить» — TeaTimer займёт место на вашем чайном столе'],
    ];
  } else if (!canPrompt) {
    steps = [
      ['一', `Откройте меню браузера ${INSTALL_MENU_ICON} в правом верхнем углу`],
      ['二', 'Выберите «Установить приложение» или «Добавить на главный экран»'],
      ['三', 'Подтвердите — TeaTimer появится среди ваших приложений'],
    ];
  } else {
    steps = [
      ['一', 'Открывается без браузера, как настоящее приложение'],
      ['二', 'Таймер и каталог работают даже без сети'],
      ['三', 'Напоминания о проливах приходят вовремя'],
    ];
  }

  const sheet = document.createElement('div');
  sheet.id = 'install-sheet';
  sheet.className = 'sheet install-sheet';
  sheet.innerHTML = `
    <div class="sheet-backdrop" onclick="closeInstallSheet()"></div>
    <div class="sheet-panel" role="dialog" aria-label="Установка TeaTimer">
      <div class="sheet-grab"></div>
      <div class="inst-hero">
        <div class="inst-steam" aria-hidden="true"><i></i><i></i><i></i></div>
        <div class="inst-icon-wrap"><img src="assets/icons/icon-192.png" alt="" class="inst-icon"></div>
      </div>
      <div class="inst-overline"><span>茶</span> Чайная церемония</div>
      <h2 class="inst-title">Пригласите TeaTimer<br>к своему чайному столу</h2>
      <p class="inst-sub">${platform === 'ios'
        ? 'Добавьте приложение на экран «Домой» — так оно откроется сразу, без браузера.'
        : canPrompt ? 'Установите приложение — одна кнопка, и оно всегда под рукой.'
        : 'Добавьте приложение на главный экран — так оно откроется сразу, без браузера.'}</p>
      <ol class="inst-steps">
        ${steps.map(([n, t]) => `<li><span class="inst-num">${n}</span><span class="inst-text">${t}</span></li>`).join('')}
      </ol>
      <div class="sheet-actions">
        ${canPrompt
          ? `<button class="btn-primary sm" onclick="installPwa()">Установить</button>
             <button class="btn-secondary" onclick="closeInstallSheet()">Позже</button>`
          : `<button class="btn-primary sm" onclick="closeInstallSheet()">Понятно</button>`}
      </div>
    </div>
  `;
  document.getElementById('app').appendChild(sheet);
  requestAnimationFrame(() => sheet.classList.add('open'));
  try { localStorage.setItem(INSTALL_SEEN_KEY, '1'); } catch (e) { /* приватный режим */ }
}

function closeInstallSheet() {
  const el = document.getElementById('install-sheet');
  if (!el) return;
  el.classList.remove('open');
  setTimeout(() => el.remove(), 260);
}

async function installPwa() {
  if (!deferredInstallPrompt) { closeInstallSheet(); return; }
  const ev = deferredInstallPrompt;
  deferredInstallPrompt = null;
  try {
    ev.prompt();
    const choice = await ev.userChoice;
    if (choice && choice.outcome === 'accepted') showToast('TeaTimer устанавливается 🍵');
  } catch (e) { console.warn('Install prompt failed', e); }
  closeInstallSheet();
}

// ============================================
// Лоадер: минимум 1.3 с с момента показа; повторно показывается при pull-to-refresh
// ============================================
const LOADER_MIN_MS = 1300;
const LOADER_REFRESH_PHRASES = ['Завариваем свежий пролив…', 'Обновляем чайную полку…', 'Сливаем первый пролив…'];
let loaderShownAt = 0;                       // performance.now() отсчитывается от загрузки страницы

function hideAppLoader() {
  const loader = document.getElementById('app-loader');
  if (!loader) return;
  const wait = Math.max(0, LOADER_MIN_MS - (performance.now() - loaderShownAt));
  setTimeout(() => loader.classList.add('hidden'), wait);
}

function showAppLoader() {
  const loader = document.getElementById('app-loader');
  if (!loader) return;
  const sub = document.getElementById('loader-subtitle');
  if (sub) sub.textContent = LOADER_REFRESH_PHRASES[Math.floor(Math.random() * LOADER_REFRESH_PHRASES.length)];
  loader.classList.remove('again');
  void loader.offsetWidth;                   // перезапуск анимации карточки
  loader.classList.add('again');
  loader.classList.remove('hidden');
  loaderShownAt = performance.now();
}

// ============================================
// Initialization
// ============================================
async function init() {
  buildAppShell();
  initPullToRefresh();
  try {
    await loadTeaData();
    await db.init();
    await loadAppData();
  } catch (e) {
    console.error('Init failed', e);
    const sub = document.getElementById('loader-subtitle');
    if (sub) sub.innerHTML = 'Не удалось открыть хранилище данных.<br>Закройте приватный режим или разрешите сайту хранить данные.<br><button class="btn-secondary" style="margin-top:14px;padding:10px 18px" onclick="location.reload()">Повторить</button>';
    document.querySelectorAll('.loader-bar, .loader-dots').forEach(n => { n.style.display = 'none'; });
    return;
  }
  registerSW();

  hideAppLoader();
  setTimeout(maybeShowInstallSheet, LOADER_MIN_MS + 1200);

  // Ярлыки из manifest: ?action=brew | catalog
  const action = new URLSearchParams(location.search).get('action');
  if (action === 'catalog') navigate('catalog');
  else if (action === 'brew') { navigate('home'); handleQuickBrew(); }
  else navigate('home');
}

// ============================================
// Pull-to-refresh: потянуть вниз и держать 1 секунду
// ============================================
const PTR = { HOLD_MS: 1000, THRESHOLD: 74, MAX: 104 };

function buildPtrIndicator() {
  if (document.getElementById('ptr')) return;
  const el = document.createElement('div');
  el.id = 'ptr';
  el.setAttribute('aria-hidden', 'true');
  el.innerHTML = `
    <div class="ptr-badge">
      <svg class="ptr-ring" viewBox="0 0 64 64"><circle class="ptr-ring-bg" cx="32" cy="32" r="29"/><circle class="ptr-ring-fg" id="ptr-ring" cx="32" cy="32" r="29" pathLength="100"/></svg>
      <svg class="ptr-cup" viewBox="0 0 48 48" fill="none">
        <defs><clipPath id="ptr-clip"><path d="M10 20h28v4a14 14 0 0 1-14 14h0A14 14 0 0 1 10 24z"/></clipPath></defs>
        <g clip-path="url(#ptr-clip)"><rect id="ptr-liquid" x="8" y="38" width="32" height="20" class="ptr-liquid"/></g>
        <path d="M10 20h28v4a14 14 0 0 1-14 14h0A14 14 0 0 1 10 24z" class="ptr-cup-line"/>
        <path d="M38 23h2.5a3.5 3.5 0 0 1 0 7H36" class="ptr-cup-line"/>
        <path class="ptr-wisp w1" d="M18 15c-2-2 2-3 0-6"/><path class="ptr-wisp w2" d="M24 15c-2-2 2-3 0-7"/><path class="ptr-wisp w3" d="M30 15c-2-2 2-3 0-6"/>
      </svg>
    </div>
    <span class="ptr-text" id="ptr-text"></span>`;
  document.body.appendChild(el);
}

function initPullToRefresh() {
  buildPtrIndicator();
  const el = document.getElementById('ptr');
  const ring = document.getElementById('ptr-ring');
  const liquid = document.getElementById('ptr-liquid');
  const label = document.getElementById('ptr-text');
  const app = document.getElementById('app');

  let startY = 0, startX = 0, scroller = null, armed = false, pulling = false;
  let dist = 0, holdStart = 0, raf = 0, done = false, busy = false, hapticStep = -1;

  const activeScroller = () => {
    if (state.currentScreen === 'timer' || document.getElementById('session-sheet')) return null;
    return document.querySelector('.screen.active');
  };

  const paint = (hold) => {
    const y = dist - 70;                                   // бейдж выезжает сверху
    el.style.transform = `translate3d(0, ${y}px, 0)`;
    el.style.opacity = Math.min(1, dist / 40);
    const pre = Math.min(1, dist / PTR.THRESHOLD);
    el.style.setProperty('--pre', pre.toFixed(3));
    ring.style.strokeDashoffset = String(100 - hold * 100);
    liquid.setAttribute('y', String(38 - hold * 22));       // чашка наполняется
    el.classList.toggle('ready', dist >= PTR.THRESHOLD);
    el.classList.toggle('done', done);
    if (done) label.textContent = 'Готово — обновляю';
    else if (dist < PTR.THRESHOLD) label.textContent = 'Потяните ниже';
    else label.textContent = `Держите… ещё ${Math.max(0, (PTR.HOLD_MS * (1 - hold) / 1000)).toFixed(1)} с`;
  };

  const tick = () => {
    if (!pulling || done) return;
    let hold = 0;
    if (dist >= PTR.THRESHOLD) {
      if (!holdStart) holdStart = performance.now();
      hold = Math.min(1, (performance.now() - holdStart) / PTR.HOLD_MS);
      // лёгкие «тики» вибрации по ходу удержания
      const step = Math.floor(hold * 4);
      if (step !== hapticStep && step > 0 && navigator.vibrate && state.settings?.vibration_enabled) { navigator.vibrate(6); }
      hapticStep = step;
      if (hold >= 1) { done = true; paint(1); trigger(); return; }
    } else { holdStart = 0; hapticStep = -1; }
    paint(hold);
    raf = requestAnimationFrame(tick);
  };

  const reset = () => {
    cancelAnimationFrame(raf);
    pulling = false; armed = false; holdStart = 0; hapticStep = -1;
    el.classList.add('settle');
    el.style.transform = 'translate3d(0,-90px,0)';
    el.style.opacity = '0';
    setTimeout(() => { el.classList.remove('settle', 'busy', 'done', 'ready'); dist = 0; done = false; busy = false; }, 320);
  };

  async function trigger() {
    busy = true;
    el.classList.add('busy');
    el.style.transform = 'translate3d(0, 18px, 0)';
    el.style.opacity = '1';
    if (navigator.vibrate && state.settings?.vibration_enabled) navigator.vibrate([18, 40, 30]);
    showAppLoader();
    reset();
    await refreshApp();
    hideAppLoader();
  }

  app.addEventListener('touchstart', (e) => {
    if (busy || e.touches.length !== 1) return;
    if (e.target.closest && e.target.closest('.slider-hit, input, textarea, .t-tags, .today-chips, .scenario-row, .sheet, .segmented')) { armed = false; return; }   // ползунки и поля — не «потяни для обновления»
    scroller = activeScroller();
    if (!scroller || scroller.scrollTop > 0) { armed = false; return; }
    armed = true; pulling = false; done = false;
    startY = e.touches[0].clientY; startX = e.touches[0].clientX;
  }, { passive: true });

  app.addEventListener('touchmove', (e) => {
    if (!armed || busy) return;
    const t = e.touches[0];
    const dy = t.clientY - startY, dx = t.clientX - startX;
    if (!pulling) {
      if (dy < 8 || Math.abs(dx) > Math.abs(dy)) { if (dy < -4) armed = false; return; }
      if (scroller.scrollTop > 0) { armed = false; return; }
      pulling = true; el.classList.remove('settle');
      raf = requestAnimationFrame(tick);
    }
    if (e.cancelable) e.preventDefault();
    dist = Math.min(PTR.MAX, (dy - 8) * 0.55);
    if (dist < PTR.THRESHOLD) paint(0);                      // дальше рисует tick()
  }, { passive: false });

  const end = () => {
    if (!armed && !pulling) return;
    armed = false;
    if (pulling && !done && !busy) reset();
  };
  app.addEventListener('touchend', end, { passive: true });
  app.addEventListener('touchcancel', end, { passive: true });

}

// Обновление: данные + свежие файлы приложения.
// Кэш не удаляем вслепую: сначала скачиваем новые файлы, и только если всё получилось — подменяем и перезагружаем.
const APP_FILES = ['./', './index.html', './styles.css', './app.js', './teas.json', './manifest.json'];
async function refreshApp() {
  const t0 = Date.now();
  try { await loadAppData(); } catch (e) { console.warn(e); }
  let updated = false, failed = false;
  if (!navigator.onLine) {
    failed = true;
  } else if (!('caches' in window)) {
    updated = true;                         // нет Cache API — просто перезагружаем страницу
  } else {
    try {
      const get = async u => {
        const ctl = new AbortController();
        const tm = setTimeout(() => ctl.abort(), 8000);
        try {
          const r = await fetch(u, { cache: 'reload', signal: ctl.signal });
          return r.ok && !r.redirected ? [u, r] : null;
        } catch (e) { return null; } finally { clearTimeout(tm); }
      };
      const res = (await Promise.all(APP_FILES.map(get))).filter(Boolean);
      const core = ['./app.js', './styles.css'].every(c => res.some(x => x[0] === c));
      if (core) {
        const keys = (await caches.keys()).filter(k => !k.includes('sounds'));
        const name = keys.includes('teatimer-v' + APP_VERSION) ? 'teatimer-v' + APP_VERSION : (keys[keys.length - 1] || 'teatimer-v' + APP_VERSION);
        const cache = await caches.open(name);
        await Promise.all(res.map(([u, r]) => cache.put(u, r).catch(() => {})));
        updated = true;
      } else failed = true;
      try {
        const reg = 'serviceWorker' in navigator ? await navigator.serviceWorker.getRegistration() : null;
        if (reg) await reg.update();
      } catch (e) { /* не критично */ }
    } catch (e) { console.warn('Refresh failed', e); failed = true; }
  }
  await new Promise(r => setTimeout(r, Math.max(0, 600 - (Date.now() - t0))));
  if (updated || (failed && navigator.onLine)) {
    location.reload();
    await new Promise(() => {});
  } else {
    _renderTop();
    if (failed) showToast(navigator.onLine ? 'Не удалось обновить, попробуйте позже' : 'Нет сети — данные обновлены локально');
    else showToast('Данные обновлены');
  }
}

// Start when DOM ready
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}