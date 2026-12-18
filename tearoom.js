/* ============================================
   TeaTimer · «Чайная комната» — интерфейс
   Подключается после app.js и заменяет отрисовку экранов.
   Логика таймера, уведомления, база и история остаются в app.js.
   ============================================ */
(function () {
'use strict';

const TR = 'assets/tearoom/';
const IMG = n => TR + n + '.webp';
const W = window;

// ---------- цвет настоя по виду чая: светлый, середина, дно ----------
const LIQ = {
  white: ['#F7E6A6', '#E4C266', '#BE9636'], green: ['#ECE9A2', '#C9C76A', '#8C9033'], yellow: ['#F6E39A', '#DDBE4E', '#A8862A'],
  oolong_light: ['#F5D57E', '#D6A33C', '#9A6C1A'], oolong_dark: ['#F6BE5A', '#D07A22', '#8E3F10'], red: ['#F2A465', '#C2531F', '#7C290B'],
  puerh_sheng: ['#EDD27A', '#BE9230', '#7E5C16'], puerh_shou: ['#C07A40', '#6E2E10', '#2E1005'], heicha: ['#B9804A', '#6A3A18', '#2E170A']
};
const liq = cat => LIQ[cat] || LIQ.oolong_dark;
function hx(c) { const n = parseInt(String(c).replace('#', ''), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }
function mixHex(a, b, t) { const A = hx(a), B = hx(b); return '#' + A.map((v, i) => Math.round(v + (B[i] - v) * t).toString(16).padStart(2, '0')).join(''); }
function pourColor(cat, idx, total, strength) {
  const I = brewIntensity(idx, Math.max(1, total), strength || 'medium');
  const s = Math.max(0, Math.min(1, (I - 0.35) / 0.9));
  const [t1, t2, t3] = liq(cat);
  const c = s <= 0.5 ? mixHex(t1, t2, s * 2) : mixHex(t2, t3, Math.min(1, (s - 0.5) * 1.6));
  return { lt: mixHex(c, '#FFF3D6', 0.4), c, dp: mixHex(c, '#000000', 0.3) };
}
const catColor = cat => pourColor(cat, 2, 6, 'medium').c;

// ---------- глазурь гайвани ----------
const GLAZES = { celadon: ['Селадон', '#9FB8A4'], black: ['Чёрная', '#3A3633'], white: ['Белая', '#ECE8DF'], raku: ['Раку', '#8E3B2A'] };
function glazeId() { try { const g = localStorage.getItem('tt-glaze'); return GLAZES[g] ? g : 'celadon'; } catch (e) { return 'celadon'; } }
const glaze = () => GLAZES[glazeId()][1];
W.ttSetGlaze = function (id) { try { localStorage.setItem('tt-glaze', id); } catch (e) {} if (navigator.vibrate) navigator.vibrate(8); renderSettings(); };

// ---------- тема ----------
function isLight() {
  const t = (state.settings && state.settings.theme) || 'system';
  if (t === 'light') return true;
  if (t === 'dark') return false;
  return !(W.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches);
}
const PH = (extra = '') => `ph${isLight() ? ' light' : ''}${extra ? ' ' + extra : ''}`;
// ---------- палитры: как в «чае», в котором живёт приложение ----------
const PALS = {
  bordo: { n: 'Бордо', bg: '#140909', lbg: '#F1E2D1', c1: '#2B1314', c2: '#150A0A', l1: '#FBF0E3', l2: '#EEDAC5', gl: 'rgb(170 22 52/.3)', gr: 'rgb(169 191 78/.2)', lgl: 'rgb(200 60 90/.16)', lgr: 'rgb(169 191 78/.24)' },
  celadon: { n: 'Селадон', bg: '#0B1211', lbg: '#E3EBE3', c1: '#1A2724', c2: '#0C1413', l1: '#F4F8F2', l2: '#D8E4DB', gl: 'rgb(110 175 150/.26)', gr: 'rgb(245 170 80/.14)', lgl: 'rgb(110 175 150/.24)', lgr: 'rgb(245 190 110/.2)' },
  puer: { n: 'Шу пуэр', bg: '#0E0A07', lbg: '#E8DECB', c1: '#20160E', c2: '#110B07', l1: '#F3EBDC', l2: '#E4D7C0', gl: 'rgb(200 120 50/.22)', gr: 'rgb(163 185 166/.12)', lgl: 'rgb(210 150 80/.18)', lgr: 'rgb(163 185 166/.2)' },
  wuyi: { n: 'Ночь Уишань', bg: '#0A0B12', lbg: '#E6E5E0', c1: '#1B1D2C', c2: '#0D0E17', l1: '#F6F5F0', l2: '#DCDBD2', gl: 'rgb(80 90 190/.32)', gr: 'rgb(245 170 80/.16)', lgl: 'rgb(90 100 190/.16)', lgr: 'rgb(245 180 100/.18)' },
  hongcha: { n: 'Хун ча', bg: '#150B06', lbg: '#F6E4D4', c1: '#30180D', c2: '#170B05', l1: '#FDF1E6', l2: '#F1D9C4', gl: 'rgb(210 80 30/.3)', gr: 'rgb(245 190 90/.18)', lgl: 'rgb(220 100 50/.18)', lgr: 'rgb(245 190 90/.22)' }
};
function palId() { try { const p = localStorage.getItem('tt-palette'); return PALS[p] ? p : 'bordo'; } catch (e) { return 'bordo'; } }
W.ttSetPalette = function (id) {
  try { localStorage.setItem('tt-palette', id); } catch (e) {}
  if (navigator.vibrate) navigator.vibrate(8);
  applyTheme(); renderSettings();
};
const _applyTheme = W.applyTheme;
W.applyTheme = function () {
  _applyTheme();
  const r = document.documentElement, p = palId();
  r.classList.add('tt');
  r.classList.toggle('tt-light', isLight());
  if (p === 'bordo') r.removeAttribute('data-pal'); else r.setAttribute('data-pal', p);
  document.querySelectorAll('meta[name="theme-color"]').forEach(m => m.setAttribute('content', isLight() ? PALS[p].lbg : PALS[p].bg));
};
document.documentElement.classList.add('tt');
if (W.matchMedia) matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { applyTheme(); if (state.settings) _renderTop(); });

// ---------- мелкие детали ----------
const esc = s => escapeHtml(s);
function hanOf(tea, max = 4) {
  const raw = (tea && tea.name_cn ? tea.name_cn : '').split('·')[0];
  const h = (raw.match(/[\u3400-\u9fff]/g) || []).join('');
  return h ? h.slice(0, max) : (tea && tea.name_ru ? tea.name_ru[0] : '茶');
}
function leaves(color) {
  const L = [[30, 72, -62, 1], [40, 58, -18, .95], [22, 56, -118, .85], [42, 40, -74, .8], [14, 74, -160, .75]]
    .map(([x, y, r, s]) => `<path transform="translate(${x} ${y}) rotate(${r}) scale(${s})" d="M0 0C6-8 18-9 28 0C18 8 6 8 0 0Z"/>`).join('');
  return `<svg viewBox="0 0 100 100" aria-hidden="true"><g fill="${color}" opacity=".85" transform="translate(4 18) scale(.78)">${L}</g><path transform="translate(4 18) scale(.78)" d="M12 96C20 84 28 76 31 72C35 64 37 54 41 42" fill="none" stroke="${color}" stroke-width="2.2" stroke-linecap="round"/></svg>`;
}
function bingHtml(tea, size) {
  const cat = getCategory(tea.category) || {};
  const chars = [...hanOf(tea)].map(c => `<span>${c}</span>`).join('');
  return `<div class="bing" style="--bs:${size}px"><img src="${IMG('bing-wrapper')}" alt="" loading="lazy"><div class="print">${leaves(cat.accent || '#B3651C')}</div>`
    + `<div class="cal"><div class="bcol">${chars}</div><div class="bside">${esc((cat.name_cn || '').slice(0, 4))}</div></div>`
    + `<div class="cal"><i class="seal bseal">茶时</i></div></div>`;
}
function miniBing(tea, s = 58) {
  const cat = getCategory(tea.category) || {};
  return `<div class="mb2" style="--s:${s}px;width:${s}px"><img src="${IMG('bing-wrapper')}" alt="" loading="lazy"><div class="pr">${leaves(cat.accent || '#B3651C')}</div><div class="ch">${hanOf(tea, 1)}</div></div>`;
}
function cupHtml(p, empty) {
  const st = p ? `--lt:${p.lt};--c:${p.c};--dp:${p.dp};` : '';
  return `<div class="ct${empty ? ' empty' : ''}" style="--glz:#D8DCD2;${st}"><img src="${IMG('cup-top')}" alt=""><i class="glz"></i><i class="liq"></i></div>`;
}
function gsHtml(cls, tea, extra = '', id = '') {
  const [t1, t2, t3] = liq(tea ? tea.category : '');
  const drops = cls.includes('alarm') ? '<div class="splash">' + [[30, 2.4, -30, -40, 0], [48, 1.8, 6, -56, .3], [64, 2.2, 34, -38, .6], [40, 1.4, -14, -30, .9]]
    .map(([x, s, dx, dy, d]) => `<i class="drop" style="--x:${x}%;--s:${s}cqw;--dx:${dx}px;--dy:${dy}px;animation-delay:${d}s"></i>`).join('') + '</div>' : '';
  return `<div class="gs ${cls}"${id ? ` id="${id}"` : ''} style="--glz:${glaze()};--tea:${t2};--t1:${t1};--t2:${t2};--t3:${t3};${extra}"><img src="${IMG('gaiwan-side-bowl')}" alt=""><i class="glz"></i>`
    + `<div class="liq"><i class="wv back"></i><i class="wv front"></i><div class="bub"><i></i><i></i><i></i><i></i></div></div>`
    + `<i class="glow"></i><div class="vap"><i></i><i></i><i></i></div><div class="lid"><img src="${IMG('gaiwan-side-lid')}" alt=""><i class="glz"></i></div>${drops}</div>`;
}
const ICON = {
  x: '<path d="M6 6l12 12M18 6L6 18"/>', back: '<path d="M15 5l-7 7 7 7"/>',
  heart: '<path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z"/>',
  copy: '<rect x="9" y="9" width="12" height="12" rx="2.5"/><path d="M5 15V6a2 2 0 0 1 2-2h9"/>',
  down: '<path d="M12 4v11M7.5 10.5 12 15l4.5-4.5M5 19h14"/>', check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>'
};
const rb = (ic, label, onclick, style = '') => `<button class="rb" aria-label="${label}" onclick="${onclick}"${style ? ` style="${style}"` : ''}><svg viewBox="0 0 24 24" aria-hidden="true">${ICON[ic]}</svg></button>`;
const spacer = '<span style="width:44px;flex:none"></span>';
const bar = (left, title, sub, right) => `<div class="bar">${left}<div class="ttl">${esc(title)}<small>${esc(sub)}</small></div>${right}</div>`;
const akl = (html, sub, face = 'face-akulka-2') => `<div class="akl"><img src="${IMG(face)}" alt="Акулка"><div><p>${html}</p><small>${esc(sub)}</small></div></div>`;
const kindOf = tea => { const c = getCategory(tea.category); return c ? c.name_ru.toLowerCase() : ''; };
const tempOf = tea => tea.temperature_min === tea.temperature_max ? tea.temperature_min + ' °C' : `${tea.temperature_min}–${tea.temperature_max} °C`;
const sortedSessions = () => (state.sessions || []).slice().sort((a, b) => new Date(b.start_time) - new Date(a.start_time));
function greet() { const h = new Date().getHours(); return h < 5 ? 'Ночь' : h < 11 ? 'Утро' : h < 17 ? 'День' : h < 22 ? 'Вечер' : 'Ночь'; }

// ============================================
// Оболочка и навигация
// ============================================
W.buildAppShell = function () {
  const app = document.getElementById('app');
  if (!app) return;
  const ic = (svg) => `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true">${svg}</svg>`;
  app.innerHTML = `
    <div class="screen active" id="screen-home"></div>
    <div class="screen" id="screen-catalog"></div>
    <div class="screen has-cta" id="screen-tea-detail"></div>
    <div class="screen has-cta" id="screen-session-setup"></div>
    <div class="screen" id="screen-custom-scenario"></div>
    <div class="screen" id="screen-history"></div>
    <div class="screen" id="screen-settings"></div>
    <div class="screen has-cta" id="screen-quiz"></div>
    <div class="screen has-cta" id="screen-match"></div>
    <div class="timer-screen" id="screen-timer"></div>
    <nav class="tabbar bottom-nav" aria-label="Разделы">
      <button class="nav-item active" onclick="navigate('home')">${ic('<path class="f" d="M5 10.5 12 4.5l7 6V19a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1z"/><path d="M10 20v-5h4v5"/>')}Главная</button>
      <button class="nav-item" onclick="navigate('catalog')">${ic('<rect class="f" x="4" y="4" width="6.5" height="6.5" rx="2"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="2"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="2"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="2"/>')}Каталог</button>
      <button class="go ak" onclick="ttOpenQuiz()" aria-label="Подобрать чай с Акулкой"><img src="${IMG('face-akulka')}" alt=""></button>
      <button class="nav-item" onclick="navigate('history')">${ic('<path class="f" d="M12 4a8 8 0 1 1-5.7 2.4"/><path d="M4.5 4v4.2h4.2"/><path d="M12 8.2v4l2.6 1.6"/>')}История</button>
      <button class="nav-item" onclick="navigate('settings')">${ic('<circle class="f" cx="6" cy="12" r="1.7"/><circle class="f" cx="12" cy="12" r="1.7"/><circle class="f" cx="18" cy="12" r="1.7"/>')}Ещё</button>
    </nav>`;
};

W._renderTop = function () {
  const top = state.navStack[state.navStack.length - 1] || { screen: 'home', params: {} };
  const screen = top.screen, params = top.params || {};
  state.currentScreen = screen;
  const t = document.getElementById('app-toast'); if (t) t.remove();
  document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
  document.querySelectorAll('.timer-screen').forEach(s => s.classList.remove('active'));
  const target = document.getElementById('screen-' + screen);
  if (target) target.classList.add('active');
  updateBottomNav(screen);
  if (screen === 'home') renderHome();
  else if (screen === 'catalog') renderCatalog();
  else if (screen === 'tea-detail') renderTeaDetail(params.teaId);
  else if (screen === 'session-setup') renderSessionSetup(params.teaId);
  else if (screen === 'custom-scenario') renderCustomScenario();
  else if (screen === 'timer') renderTimer();
  else if (screen === 'history') renderHistory();
  else if (screen === 'settings') renderSettings();
  else if (screen === 'quiz') renderQuiz();
  else if (screen === 'match') renderMatch();
  if (target) target.scrollTop = 0;
  window.scrollTo(0, 0);
};

W.updateBottomNav = function (screen) {
  const idx = { home: 0, catalog: 1, history: 2, settings: 3 }[screen];
  document.querySelectorAll('nav.tabbar .nav-item').forEach((it, i) => it.classList.toggle('active', i === idx));
  const nav = document.querySelector('nav.tabbar');
  const hide = ['timer', 'session-setup', 'custom-scenario', 'tea-detail', 'quiz', 'match'].includes(screen);
  if (nav) nav.style.display = hide ? 'none' : 'grid';
};

W.showReadyToast = function () {
  hideReadyToast();
  const t = document.createElement('button');
  t.id = 'ready-toast'; t.className = 'ready-toast';
  t.innerHTML = '<span class="appic" aria-hidden="true">泡</span><b>Пора сливать</b><em>Вернуться к таймеру</em>';
  t.onclick = () => { hideReadyToast(); navigate('timer'); };
  document.getElementById('app').appendChild(t);
};

// ============================================
// Главная
// ============================================
function heroTea() {
  const last = sortedSessions()[0];
  return (last && getTea(last.tea_id)) || getTea((state.favorites || [])[0]) || TEAS[0];
}
W.ttHero = function () {
  if (state.currentSession) { navigate('timer'); return; }
  const last = sortedSessions()[0];
  if (last && getTea(last.tea_id)) navigate('session-setup', { teaId: last.tea_id });
  else navigate('tea-detail', { teaId: heroTea().id });
};
function akulkaLine() {
  const h = new Date().getHours();
  if (h < 5 || h >= 22) return ['Ночь. Что-то мягкое и землистое, <b>чтобы не разогнаться</b> перед сном.', 'Акулка · по времени суток'];
  if (h < 11) return ['Утро. Начни со светлого чая: <b>бодрит без суеты</b>, а сливать напомню я.', 'Акулка · по времени суток'];
  if (h < 17) return ['Работа кипит? Поставь гайвань рядом с ноутбуком: <b>когда сливать, скажу я</b>. Даже если ты на созвоне.', 'Акулка · по времени суток'];
  return ['Вечер. Тёмные улуны и шу <b>согреют</b> и не помешают уснуть.', 'Акулка · по времени суток'];
}
W.todayCardHtml = function () {
  const mood = state.todayMood || defaultMood();
  const picks = suggestTeas(mood, 5);
  return `<div class="chips">${MOODS.map(m => `<button class="chip${m.id === mood ? ' chip-active' : ''}" aria-pressed="${m.id === mood}" onclick="setTodayMood('${m.id}')">${m.label}</button>`).join('')}</div>
    <div style="height:12px"></div>
    ${picks.map(p => `<button class="card pick" style="margin-top:10px" onclick="navigate('tea-detail',{teaId:'${p.t.id}'})">${miniBing(p.t)}
      <div><b>${esc(p.t.name_ru)}</b><small>${esc(p.reason)}</small></div><p class="num">${p.t.max_infusions}<small>проливов</small></p></button>`).join('')}`;
};
W.ttAllTeas = function () { state.activeCategory = 'all'; state.searchQuery = ''; navigate('catalog'); };
W.renderHome = function () {
  const c = document.getElementById('screen-home'); if (!c) return;
  const now = new Date();
  const dateStr = now.toLocaleDateString('ru-RU', { weekday: 'long', day: 'numeric', month: 'long' });
  const tea = heroTea();
  const sess = state.currentSession;
  const vessel = (state.settings && state.settings.default_vessel_ml) || 120;
  const times = tea ? generateScenario(tea, (state.settings && state.settings.default_strength) || 'medium', tea.max_infusions) : [];
  const last = sortedSessions()[0];
  let heroTop = 'как в прошлый раз', heroTitle = 'Заварить', heroTea_ = tea, heroSub1 = '', heroSub2 = '';
  if (sess) {
    const i = sess.infusion_log.findIndex(x => x.poured_at === null && !x.skipped);
    heroTop = 'идёт чаепитие'; heroTitle = 'Продолжить'; heroTea_ = getTea(sess.tea_id) || tea;
    heroSub1 = `пролив ${i + 1} из ${sess.infusion_log.length}`; heroSub2 = `начали в ${hhmm(new Date(sess.start_time))}`;
  } else if (tea) {
    if (!last) heroTop = 'для начала';
    heroSub1 = `${formatTime(times[0] || tea.first_steep_seconds)} · ${tea.max_infusions} проливов`;
    heroSub2 = `${String(calcGrams(tea, vessel)).replace('.', ',')} г · ${vessel} мл · ${tempOf(tea)}`;
  }
  // неделя пиалами
  const days = [];
  for (let k = 6; k >= 0; k--) { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - k); days.push(d); }
  const ss = state.sessions || [];
  const weekCups = days.map((d, i) => {
    const key = dayKey(d);
    const inDay = ss.filter(s => dayKey(new Date(s.start_time)) === key).sort((a, b) => new Date(b.start_time) - new Date(a.start_time));
    const t = inDay[0] && getTea(inDay[0].tea_id);
    const lbl = d.toLocaleDateString('ru-RU', { weekday: 'short' }).replace('.', '');
    return `<div${i === 6 ? ' class="td"' : ''}>${t ? cupHtml(pourColor(t.category, 2, 6, 'medium')) : cupHtml(null, true)}<span>${lbl[0].toUpperCase() + lbl.slice(1, 2)}</span></div>`;
  }).join('');
  const weekAgo = new Date(days[0]);
  const weekS = ss.filter(s => new Date(s.start_time) >= weekAgo);
  const weekMin = weekS.reduce((a, s) => a + sessionMinutes(s), 0);
  const [line, sub] = akulkaLine();
  c.innerHTML = `<div class="${PH()}">
    <div class="hello"><div><small>${esc(dateStr)}</small><h1>Что заварим?</h1></div><img class="face" src="${IMG('face-akulka')}" alt="Акулка"></div>
    ${akl(line, sub)}
    <div style="height:12px"></div>
    ${heroTea_ ? `<a class="card stage herob" href="#" onclick="event.preventDefault();ttHero()" style="--glz:${glaze()}">
      <div class="backdrop"></div><div class="table"></div>
      <div class="gpos">${gsHtml(sess ? 'steep' : 'idle', heroTea_, sess ? '--top:46%' : '')}</div>
      <div class="hb-t"><small>${heroTop}</small><b>${heroTitle}</b><div class="tn">${esc(heroTea_.name_ru)} <span class="han">${hanOf(heroTea_)}</span></div></div>
      <div class="hb-b"><p>${esc(heroSub1)}<br><span>${esc(heroSub2)}</span></p><i aria-hidden="true">泡</i></div></a>` : ''}
    ${backupDue() ? `<section class="card" style="margin-top:12px"><b style="font:800 15px var(--tx)">Сохраните копию данных</b><p class="t13 muted" style="margin-top:4px">История и оценки хранятся только в этом браузере</p>
      <div class="grid2" style="margin-top:12px"><button class="ghost" onclick="exportData()">Сохранить</button><button class="ghost" onclick="snoozeBackup()">Позже</button></div></section>` : ''}
    <div class="sec"><h2>Под настроение</h2><button class="ttl-link" onclick="ttAllTeas()">все ${TEAS.length} ${plural(TEAS.length, 'чай', 'чая', 'чаёв')} →</button></div>
    <div id="today-card">${todayCardHtml()}</div>
    <div class="sec"><h2>Неделя</h2><button class="ttl-link" onclick="navigate('history')">вся история</button></div>
    <section class="card" onclick="navigate('history')">
      <div class="fact" style="align-items:flex-end"><b>${weekS.length}</b><span>${plural(weekS.length, 'чаепитие', 'чаепития', 'чаепитий')},<br>${weekMin ? formatDuration(weekMin) + ' у гайвани' : 'пока без чая'}</span></div>
      <div class="week">${weekCups}</div>
    </section>
  </div>`;
};

// ============================================
// Каталог
// ============================================
function tcardHtml(t) {
  const cat = getCategory(t.category) || {};
  return `<button class="card tcard" onclick="navigate('tea-detail',{teaId:'${t.id}'})">${bingHtml(t, 150)}
    <div class="catl" style="--c:${cat.accent}"><i></i>${esc((cat.name_ru || '').toLowerCase())}</div>
    <b>${esc(t.name_ru)}</b>${t.name_en ? `<span class="py">${esc(t.name_en)}</span>` : ''}
    <small>${t.temperature_max} °C · ${t.max_infusions} ${plural(t.max_infusions, 'пролив', 'пролива', 'проливов')}</small></button>`;
}
W.catalogListHtml = function () {
  const list = catalogFiltered();
  if (!list.length) return `<div class="tt-empty"><img class="cut" src="${IMG('akulka-teapot')}" alt="" style="width:140px;margin:0 auto 8px">Такого чая нет на полке.<br>Попробуйте по-китайски, по вкусу или сбросьте фильтр.</div>`;
  return `<div class="grid2">${list.map(tcardHtml).join('')}</div>`;
};
W.setCatalogCategory = function (id) {
  state.activeCategory = id;
  document.querySelectorAll('#catalog-chips .chip').forEach(ch => { const on = ch.dataset.cat === id; ch.classList.toggle('chip-active', on); ch.setAttribute('aria-pressed', on); });
  updateCatalogList();
};
W.renderCatalog = function () {
  const c = document.getElementById('screen-catalog'); if (!c) return;
  const f = state.activeCategory;
  c.innerHTML = `<div class="${PH()}">
    <div class="hello"><div><small>${TEAS.length} чаёв · ${CATEGORIES.length} видов</small><h1>Каталог</h1></div><img class="face" src="${IMG('face-akulka')}" alt="Акулка"></div>
    <label class="search"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6.5"/><path d="M16 16l4 4" stroke-linecap="round"/></svg>
      <input type="search" enterkeyhint="search" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="Название, иероглифы или вкус" value="${esc(state.searchQuery)}" oninput="onCatalogSearch(this.value)" aria-label="Поиск чая"></label>
    <div style="height:12px"></div>
    <div class="chips" id="catalog-chips">
      <button class="chip${f === 'all' ? ' chip-active' : ''}" aria-pressed="${f === 'all'}" data-cat="all" onclick="setCatalogCategory('all')">Все</button>
      ${CATEGORIES.map(k => `<button class="chip${f === k.id ? ' chip-active' : ''}" aria-pressed="${f === k.id}" data-cat="${k.id}" style="--c:${k.accent}" onclick="setCatalogCategory('${k.id}')"><i class="dot"></i>${esc(k.name_ru)}</button>`).join('')}
    </div>
    <div style="height:16px"></div>
    <div id="catalog-list">${catalogListHtml()}</div>
    <button class="ghost" style="margin-top:14px" onclick="showAddTeaForm()">+ Добавить свой чай</button>
  </div>`;
};

// ============================================
// Карточка чая
// ============================================
function ladderHtml(tea, times, strength, curIdx = -1, states = null) {
  const n = times.length;
  return `<div class="lad wide" style="--n:${n}">${times.map((s, i) => {
    const st = states ? states[i] : (i === curIdx ? 'now' : '');
    return `<div class="lc ${st}">${cupHtml(pourColor(tea.category, i, n, strength))}<span>${s}</span></div>`;
  }).join('')}</div>`;
}
W.renderTeaDetail = function (teaId) {
  const c = document.getElementById('screen-tea-detail'); if (!c) return;
  const tea = getTea(teaId); if (!tea) { navigate('catalog'); return; }
  const cat = getCategory(tea.category) || {};
  const fav = (state.favorites || []).includes(teaId);
  const strength = (state.settings && state.settings.default_strength) || 'medium';
  const times = generateScenario(tea, strength, tea.max_infusions);
  const vessel = (state.settings && state.settings.default_vessel_ml) || 120;
  const total = times.reduce((a, b) => a + b, 0);
  const mine = RatingService.teaRating(teaId);
  const effects = tea.effects ? Object.keys(tea.effects).map(k => tea.effects[k] || k) : [];
  c.innerHTML = `<div class="${PH()}">
    ${bar(rb('back', 'Назад', 'goBack()'), tea.name_ru, [cat.name_ru, tea.region].filter(Boolean).join(' · ').toLowerCase(), rb('heart', fav ? 'Убрать из избранного' : 'В избранное', `toggleTeaFavorite('${tea.id}')`, fav ? 'color:var(--seal)' : ''))}
    <section class="card" style="padding:10px 18px 18px">
      <div style="margin:0 -8px">${bingHtml(tea, 330)}</div>
      <div class="row sb" style="align-items:flex-end;margin-top:6px"><div style="min-width:0"><h2 class="name" style="font-size:23px">${esc(tea.name_ru)}</h2>
        <p class="py" style="margin-top:6px">${esc([tea.name_en, (tea.name_cn || '').split('·')[0].trim()].filter(Boolean).join(' · '))}</p></div>
        <button class="rb" aria-label="Скопировать название" onclick="copyTeaName('${tea.id}', this)"><svg viewBox="0 0 24 24" aria-hidden="true">${ICON.copy}</svg></button></div>
      ${tea.description_ru ? `<p style="margin-top:12px;color:var(--muted);font:600 15px/1.5 var(--tx)">${esc(tea.description_ru)}</p>` : ''}
      <div class="row" style="flex-wrap:wrap;gap:6px;margin-top:14px">${[...(tea.tags || []), ...effects].slice(0, 8).map(t => `<span class="tg">${esc(t)}</span>`).join('')}${tea.rinse_recommended ? '<span class="tg">промыть перед первым</span>' : ''}</div>
    </section>
    <div class="grid2" style="margin-top:12px">
      <div class="kv"><small>Вода</small><b>${tea.temperature_min === tea.temperature_max ? tea.temperature_min : tea.temperature_min + '–' + tea.temperature_max}<em>°C</em></b></div>
      <div class="kv"><small>Заварка</small><b>${String(calcGrams(tea, vessel)).replace('.', ',')}<em>г / ${vessel} мл</em></b></div>
      <div class="kv"><small>Первый пролив</small><b>${times[0]}<em>с, шаг +${tea.steep_increment_seconds}</em></b></div>
      <div class="kv"><small>Настой за всё время</small><b>${formatTime(total)}<em>мин</em></b></div>
    </div>
    <div class="sec"><h2>Палитра проливов</h2><span class="t13 muted">секунды</span></div>
    ${ladderHtml(tea, times, strength, 0)}
    <div class="row sb" style="margin-top:4px;padding:0 4px"><span class="t13 faint">светлее</span><span class="t13 faint">гуще к середине</span><span class="t13 faint">светлее</span></div>
    <div class="sec"><h2>Мой рейтинг</h2><span class="t13 muted">${mine ? ['', 'не зашёл', 'так себе', 'нормальный', 'хороший', 'любимый'][mine] : 'нажмите на печать'}</span></div>
    <div class="rate" id="tea-stars">${[1, 2, 3, 4, 5].map(n => `<button class="${mine >= n ? '' : 'off'}" onclick="ttRateTea('${tea.id}', ${n})" aria-label="${n} из 5">茶</button>`).join('')}</div>
    ${tea.is_custom ? `<div class="grid2" style="margin-top:14px"><button class="ghost" onclick="showAddTeaForm('${tea.id}')">Изменить</button><button class="ghost" onclick="deleteCustomTeaConfirm('${tea.id}', this)">Удалить чай</button></div>` : ''}
    <div class="cta-dock"><button class="cta" onclick="navigate('session-setup',{teaId:'${tea.id}'})"><div><b>Заварить · ${formatTime(times[0])}</b><span>${tea.max_infusions} ${plural(tea.max_infusions, 'пролив', 'пролива', 'проливов')} · ${tempOf(tea)}</span></div><i aria-hidden="true">泡</i></button></div>
  </div>`;
};
W.ttRateTea = async function (teaId, n) {
  const next = RatingService.teaRating(teaId) === n ? 0 : n;
  await RatingService.setTeaRating(teaId, next);
  if (navigator.vibrate && state.settings.vibration_enabled) navigator.vibrate(8);
  renderTeaDetail(teaId);
};

// ============================================
// Перед чаепитием
// ============================================
const _renderSessionSetup = W.renderSessionSetup;
W.renderSessionSetup = function (teaId) {
  _renderSessionSetup(teaId);           // считает граммы, посуду и сценарий как раньше
  const c = document.getElementById('screen-session-setup');
  const sc = state.currentScenario; if (!c || !sc) return;
  const tea = sc.tea, strength = sc.strength;
  const old = c.querySelector('.screen-content');
  const slider = old ? old.querySelector('.slider-hit') : null;
  const gm = old ? old.querySelector('.gm-block') : null;
  c.innerHTML = `<div class="${PH()}">
    ${bar(rb('back', 'Назад', 'goBack()'), 'Перед чаепитием', tea.name_ru, spacer)}
    <section class="card stage herob" style="--glz:${glaze()};--sh:200px">
      <div class="backdrop"></div><div class="table"></div>
      <div class="gpos" style="top:18px;width:170px">${gsHtml('idle', tea)}</div>
      <div class="hb-t"><small>${esc(kindOf(tea))}</small><b style="font-size:24px">${esc(tea.name_ru)}</b><div class="tn"><span class="han">${hanOf(tea)}</span></div></div>
      <div class="hb-b"><p>${tempOf(tea)}<br><span>${tea.rinse_recommended ? 'сначала промыть листья' : 'без промывки'}</span></p></div>
    </section>
    <div class="sec"><h2>Крепость</h2><span class="t13 muted">меняет время</span></div>
    <div class="seg segmented">${[['light', 'Лёгкая'], ['medium', 'Средняя'], ['strong', 'Крепкая']].map(([v, l]) => `<button class="segment${strength === v ? ' active' : ''}" aria-pressed="${strength === v}" onclick="setStrength('${v}')">${l}</button>`).join('')}</div>
    <div class="sec"><h2>Проливов</h2><span class="num" style="font-size:26px" id="setup-infusion-count">${sc.numInfusions}</span></div>
    <div class="old" id="tt-slider"></div>
    <div class="sec"><h2>Палитра проливов</h2><span class="t13 muted">секунды</span></div>
    <div id="setup-scenario-chips">${ladderHtml(tea, sc.times, strength)}</div>
    <div class="old" id="tt-gm"></div>
    <button class="ghost" style="margin-top:14px" onclick="openCustomScenario()">Настроить каждый пролив вручную</button>
    <div class="cta-dock"><button class="cta" onclick="startSession()"><div><b id="setup-cta">Начать · ${formatTime(sc.times[0] || 0)}</b><span>напомню слить каждый пролив</span></div><i aria-hidden="true">泡</i></button></div>
  </div>`;
  if (slider) document.getElementById('tt-slider').appendChild(slider);
  if (gm) document.getElementById('tt-gm').appendChild(gm);
};
W.setStrength = function (s) {
  if (!state.currentScenario) return;
  state.currentScenario.strength = s;
  state.settings.default_strength = s;
  db.setSetting('default_strength', s);
  document.querySelectorAll('.segmented .segment').forEach((b, i) => { const on = ['light', 'medium', 'strong'][i] === s; b.classList.toggle('active', on); b.setAttribute('aria-pressed', on); });
  updateScenarioPreview();
};
W.updateScenarioPreview = function () {
  const sc = state.currentScenario; if (!sc) return;
  sc.times = generateScenario(sc.tea, sc.strength, sc.numInfusions);
  const host = document.getElementById('setup-scenario-chips');
  if (host) host.innerHTML = ladderHtml(sc.tea, sc.times, sc.strength);
  const cta = document.getElementById('setup-cta');
  if (cta) cta.textContent = 'Начать · ' + formatTime(sc.times[0] || 0);
};

// ============================================
// Таймер
// ============================================
W.renderTimer = function () {
  const c = document.getElementById('screen-timer'); if (!c) return;
  const session = state.currentSession;
  if (!session) { navigate('home'); return; }
  const tea = getTea(session.tea_id) || { category: '', name_ru: session.tea_name_snapshot, temperature_max: 100 };
  const log = session.infusion_log;
  const cur = log.findIndex(i => i.poured_at === null && !i.skipped);
  if (cur < 0) { finishSession(); return; }
  const inf = log[cur], planned = inf.planned_seconds, n = log.length;
  const remaining = state.timerTargetEnd ? Math.max(0, Math.ceil((state.timerTargetEnd - Date.now()) / 1000)) : planned;
  state.timerNextPlanned = log[cur + 1] ? log[cur + 1].planned_seconds : null;
  state.timerCount = `Пролив ${cur + 1} из ${n}`;
  const I = brewIntensity(cur, n, session.strength);
  const word = I < 0.62 ? 'слабый настой' : I < 0.98 ? 'мягкий настой' : I < 1.12 ? 'насыщенный' : 'крепкий настой';
  const states = log.map((x, i) => x.skipped ? 'skip' : x.poured_at ? 'done' : i === cur ? 'now' : 'wait');
  const pc = pourColor(tea.category, cur, n, session.strength);
  const sc = state.currentScenario;
  const dose = sc && sc.tea && sc.tea.id === session.tea_id ? `${String(sc.grams).replace('.', ',')} г · ${sc.vesselMl} мл` : (session.grams ? `${String(session.grams).replace('.', ',')} г · ${session.vessel_ml || 120} мл` : '');
  c.innerHTML = `<div class="${PH('tt-timer')}" id="timer-overlay">
    ${bar(rb('x', 'Свернуть таймер', "navigate('home')"), session.tea_name_snapshot, `пролив ${cur + 1} из ${n} · начали в ${hhmm(new Date(session.start_time))}`, spacer)}
    <section class="card stage full timer" style="--glz:${glaze()};--th:34%">
      <div class="backdrop"></div><div class="rays"></div><div class="table"></div>
      <div class="vcal2"><b>${hanOf(tea, 3)}</b><i>泡</i></div>
      <div class="pills"><span class="pill" style="--c:${pc.c}"><i></i>${tea.temperature_max || 100} °C</span>${dose ? `<span class="pill">${dose}</span>` : ''}</div>
      <div class="gpos" style="left:62px;right:62px;top:22px">${gsHtml('steep', tea, '--top:70%', 'tt-gs')}</div>
      <div class="stg-num"><p class="bn js-time">${formatTime(remaining)}</p><p class="sb2 js-next"></p></div>
    </section>
    <div class="capr"><b id="t-status">Пролив ${cur + 1} из ${n}</b><span>${word}</span></div>
    ${ladderHtml(tea, log.map(x => x.planned_seconds), session.strength, cur, states)}
    <div style="height:10px"></div>
    ${akl(esc(brewTip(tea, cur, n)), 'Акулка · на что смотреть')}
    <button class="cta" id="btn-pour" onclick="pourTea()"><div><b class="js-cta">Слить сейчас</b><span class="js-cta-sub">не дожидаясь сигнала</span></div><i aria-hidden="true">泡</i></button>
    <div class="grid3" style="margin-top:10px"><button class="ghost" onclick="ttAddFive()">+5 с</button><button class="ghost" onclick="skipInfusion()">Пропустить</button><button class="ghost amb" onclick="finishSession()">Завершить</button></div>
    <div class="sec"><h2>Вкус пролива</h2><span class="t13 muted">запишу в историю</span></div>
    <div class="chips">${TASTE_TAGS.map(t => `<button class="chip t-tag${(inf.tags || []).includes(t) ? ' on' : ''}" onclick="toggleTasteTag('${t}', this)">${t}</button>`).join('')}</div>
  </div>`;
  startTimer(planned);
};

W.startTimerFrames = function () {
  if (state.timerRaf) cancelAnimationFrame(state.timerRaf);
  const frame = () => {
    const gs = document.getElementById('tt-gs');
    if (!gs || !document.getElementById('timer-overlay')) { state.timerRaf = null; return; }
    state.timerRaf = requestAnimationFrame(frame);
    if (gs.classList.contains('alarm')) return;
    const p = timerProgress();
    const top = 71.8 - (71.8 - 36) * (0.06 + 0.94 * p);
    gs.style.setProperty('--top', top.toFixed(2) + '%');
  };
  state.timerRaf = requestAnimationFrame(frame);
};

W.updateTimerDisplay = function () {
  if (!state.timerTargetEnd) return;
  const root = document.getElementById('timer-overlay');
  if (!root) return;
  const msLeft = state.timerTargetEnd - Date.now();
  const remaining = Math.max(0, Math.ceil(msLeft / 1000));
  const over = Math.max(0, Math.floor(-msLeft / 1000));
  state.timerRemaining = remaining;
  const done = msLeft <= 0;
  const set = (sel, txt) => root.querySelectorAll(sel).forEach(el => { if (el.textContent !== txt) el.textContent = txt; });
  set('.js-time', done ? 'сливай' : formatTime(remaining));
  const nxt = state.timerNextPlanned ? `дальше ${formatTime(state.timerNextPlanned)}` : 'последний пролив';
  set('.js-next', done ? (over >= 2 ? `передерживаешь +${formatTime(over)}` : 'время вышло') : `осталось из ${formatTime(state.timerTotal || 0)} · ${nxt}`);
  set('.js-cta', done ? 'Слил!' : 'Слить сейчас');
  set('.js-cta-sub', done ? (state.timerNextPlanned ? `следующий ${formatTime(state.timerNextPlanned)}` : 'это был последний пролив') : 'не дожидаясь сигнала');
  const st = document.getElementById('t-status');
  if (st) st.textContent = done ? state.timerCount.replace('Пролив', 'Пролив') + ' готов' : state.timerCount;
  root.classList.toggle('is-done', done);
  const gs = document.getElementById('tt-gs');
  if (gs && done !== gs.classList.contains('alarm')) {
    gs.outerHTML = gsHtml(done ? 'alarm' : 'steep', getTea(state.currentSession && state.currentSession.tea_id) || {}, done ? '--top:34%' : '--top:40%', 'tt-gs');
  }
  const btn = document.getElementById('btn-pour');
  if (btn) btn.classList.toggle('alarm', done);
  if (done && !state.timerNotified) {
    state.timerNotified = true;
    timerFinished();
    startRepeatAlerts();
  }
};

W.ttAddFive = function () {
  if (!state.currentSession || !state.timerTargetEnd) return;
  const now = Date.now();
  if (state.timerTargetEnd <= now) {
    state.timerTargetEnd = now + 5000;
    state.timerTotal = 5;
    state.timerNotified = false;
    stopRepeatAlerts(); hideReadyToast();
  } else {
    state.timerTargetEnd += 5000;
    state.timerTotal += 5;
  }
  armAlarm();
  if (state.timerEndTimeout) clearTimeout(state.timerEndTimeout);
  state.timerEndTimeout = setTimeout(updateTimerDisplay, state.timerTargetEnd - now + 30);
  if (navigator.vibrate && state.settings.vibration_enabled) navigator.vibrate(8);
  updateTimerDisplay();
};

// ============================================
// История: месяц со свайпом, год, всё время
// ============================================
function histState() {
  if (!state.hist) { const n = new Date(); state.hist = { mode: 'month', y: n.getFullYear(), m: n.getMonth(), dir: 0 }; }
  return state.hist;
}
function histBounds() {
  const all = state.sessions || [];
  const now = new Date();
  let first = now;
  all.forEach(s => { const d = new Date(s.start_time); if (d < first) first = d; });
  return { fy: first.getFullYear(), fm: first.getMonth(), ny: now.getFullYear(), nm: now.getMonth() };
}
function histCanShift(d) {
  const h = histState(), b = histBounds();
  if (h.mode === 'year') { const y = h.y + d; return y >= b.fy && y <= b.ny; }
  const idx = h.y * 12 + h.m + d;
  return idx >= b.fy * 12 + b.fm && idx <= b.ny * 12 + b.nm;
}
W.ttHistShift = function (d) {
  const h = histState();
  if (!histCanShift(d)) { const el = document.getElementById('hist-swipe'); if (el) { el.classList.remove('bump'); void el.offsetWidth; el.classList.add('bump'); } return; }
  if (h.mode === 'year') h.y += d;
  else { const idx = h.y * 12 + h.m + d; h.y = Math.floor(idx / 12); h.m = idx % 12; }
  h.dir = d;
  if (navigator.vibrate) navigator.vibrate(6);
  renderHistory();
};
W.ttHistMode = function (mode) { const h = histState(); h.mode = mode; h.dir = 0; if (mode !== 'all') { const n = new Date(); if (mode === 'year' && h.y > n.getFullYear()) h.y = n.getFullYear(); } renderHistory(); };
W.ttHistOpenMonth = function (y, m) { Object.assign(histState(), { mode: 'month', y, m, dir: 0 }); renderHistory(); };
W.ttHistOpenYear = function (y) { Object.assign(histState(), { mode: 'year', y, dir: 0 }); renderHistory(); };

const monthName = (y, m, opt = 'long') => { const s = new Date(y, m, 1).toLocaleDateString('ru-RU', { month: opt }).replace('.', ''); return s[0].toUpperCase() + s.slice(1); };
const hoursText = min => String(Math.round(min / 6) / 10).replace('.', ',');
function topTeas(list, n) {
  const cnt = {};
  list.forEach(s => { cnt[s.tea_id] = (cnt[s.tea_id] || 0) + 1; });
  return Object.entries(cnt).sort((a, b) => b[1] - a[1]).slice(0, n).map(([id, k]) => ({ t: getTea(id), k, id })).filter(x => x.t);
}
function sessionListHtml(list) {
  let out = '', lastKey = '';
  list.slice(0, 150).forEach(s => {
    const k = dayKey(new Date(s.start_time));
    if (k !== lastKey) { out += `<p class="day">${esc(dayLabel(k))}</p>`; lastKey = k; }
    const t = getTea(s.tea_id) || { category: '', name_ru: s.tea_name_snapshot, name_cn: '' };
    const log = s.infusion_log || [];
    const beads = log.filter(x => x.poured_at).map((x, i) => `<i class="bead" style="--b:${pourColor(t.category, i, log.length, s.strength).c}"></i>`).join('');
    const r = s.rating || 0;
    const end = s.end_time ? '–' + hhmm(new Date(s.end_time)) : '';
    out += `<button class="card hrow" style="margin-top:10px" onclick="openSessionSheet('${s.id}')">${miniBing(t, 52)}
      <div><b>${esc(s.tea_name_snapshot)}</b><small>${hhmm(new Date(s.start_time))}${end} · ${sessionMinutes(s)} мин</small><div class="beads">${beads}</div></div>
      ${r ? `<div class="rate sm" role="img" aria-label="Оценка ${r} из 5">${'<i>茶</i>'.repeat(r)}${'<i class="off">茶</i>'.repeat(5 - r)}</div>` : '<span></span>'}</button>`;
  });
  if (list.length > 150) out += `<p class="t13 muted" style="text-align:center;margin-top:14px">и ещё ${list.length - 150} — полный список в экспорте</p>`;
  return out;
}
const navBtn = (d, label) => `<button class="rb hn" aria-label="${label}" onclick="ttHistShift(${d})"${histCanShift(d) ? '' : ' disabled'}><svg viewBox="0 0 24 24" aria-hidden="true">${d < 0 ? ICON.back : '<path d="M9 5l7 7-7 7"/>'}</svg></button>`;

W.renderHistory = function () {
  const c = document.getElementById('screen-history'); if (!c) return;
  const h = histState();
  const all = sortedSessions();
  const now = new Date();
  const seg = `<div class="seg hist-seg">${[['month', 'Месяц'], ['year', 'Год'], ['all', 'Всё время']].map(([v, l]) => `<button aria-pressed="${h.mode === v}" onclick="ttHistMode('${v}')">${l}</button>`).join('')}</div>`;
  const slide = h.dir ? (h.dir > 0 ? ' slide-l' : ' slide-r') : '';
  let card = '', list = all, title = 'История', emptyText = '';

  if (h.mode === 'month') {
    const ms = all.filter(s => { const d = new Date(s.start_time); return d.getFullYear() === h.y && d.getMonth() === h.m; });
    const min = ms.reduce((a, s) => a + sessionMinutes(s), 0);
    const daysIn = new Date(h.y, h.m + 1, 0).getDate();
    const lead = (new Date(h.y, h.m, 1).getDay() + 6) % 7;
    const byDay = {};
    ms.forEach(s => { const k = new Date(s.start_time).getDate(); (byDay[k] = byDay[k] || []).push(s); });
    const isNow = h.y === now.getFullYear() && h.m === now.getMonth();
    let cal = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'].map(d => `<div><span class="h">${d}</span></div>`).join('') + '<div></div>'.repeat(lead);
    const used = new Set();
    for (let d = 1; d <= daysIn; d++) {
      const day = byDay[d], t = day && getTea(day[0].tea_id);
      if (t) used.add(t.category);
      const future = isNow && d > now.getDate();
      const more = day && day.length > 1 ? `<em class="more">${day.length}</em>` : '';
      cal += `<div${isNow && d === now.getDate() ? ' class="td"' : ''}${future ? ' style="opacity:.35"' : ''}>${t ? cupHtml(pourColor(t.category, 2, 6, 'medium')) : cupHtml(null, true)}${more}<span>${d}</span></div>`;
    }
    const legend = [...used].map(id => { const k = getCategory(id) || {}; return `<span style="--c:${catColor(id)}"><i></i>${esc((k.name_ru || '').toLowerCase())}</span>`; }).join('');
    const top = topTeas(ms, 1)[0];
    card = `<section class="card hist-card${slide}" id="hist-swipe">
      <div class="hist-nav">${navBtn(-1, 'Прошлый месяц')}<div><b>${monthName(h.y, h.m)}</b><small>${h.y}</small></div>${navBtn(1, 'Следующий месяц')}</div>
      <div class="row sb" style="align-items:flex-end;margin-top:6px"><div class="fact"><b>${ms.length}</b><span>${plural(ms.length, 'чаепитие', 'чаепития', 'чаепитий')}${top ? `<br>чаще ${esc(top.t.name_ru)}` : ''}</span></div>
        <div style="text-align:right"><p class="num" style="font-size:26px">${hoursText(min)}<small>ч</small></p><p class="t13 muted">у гайвани</p></div></div>
      <div class="mcal">${cal}</div>
      ${legend ? `<div class="legend">${legend}</div>` : ''}
      <p class="swipe-hint">листайте месяцы свайпом</p>
    </section>`;
    list = ms;
    emptyText = `В ${monthName(h.y, h.m).toLowerCase()} чая не было.`;
  } else if (h.mode === 'year') {
    const ys = all.filter(s => new Date(s.start_time).getFullYear() === h.y);
    const min = ys.reduce((a, s) => a + sessionMinutes(s), 0);
    const tiles = Array.from({ length: 12 }, (_, m) => {
      const ms = ys.filter(s => new Date(s.start_time).getMonth() === m);
      const future = h.y === now.getFullYear() && m > now.getMonth();
      const cups = topTeas(ms, 4).map(x => cupHtml(pourColor(x.t.category, 2, 6, 'medium'))).join('');
      const cur = h.y === now.getFullYear() && m === now.getMonth();
      return `<button class="ytile${cur ? ' cur' : ''}"${future ? ' disabled' : ''} onclick="ttHistOpenMonth(${h.y},${m})"><span>${monthName(h.y, m, 'short')}</span><b>${ms.length || '·'}</b><div class="ycups">${cups}</div></button>`;
    }).join('');
    const top = topTeas(ys, 3);
    card = `<section class="card hist-card${slide}" id="hist-swipe">
      <div class="hist-nav">${navBtn(-1, 'Прошлый год')}<div><b>${h.y}</b><small>год</small></div>${navBtn(1, 'Следующий год')}</div>
      <div class="row sb" style="align-items:flex-end;margin-top:6px"><div class="fact"><b>${ys.length}</b><span>${plural(ys.length, 'чаепитие', 'чаепития', 'чаепитий')}<br>за ${h.y} год</span></div>
        <div style="text-align:right"><p class="num" style="font-size:26px">${hoursText(min)}<small>ч</small></p><p class="t13 muted">у гайвани</p></div></div>
      <div class="ytiles">${tiles}</div>
      ${top.length ? `<p class="t13 muted" style="margin-top:14px">Любимые за год: ${top.map(x => `<b style="color:var(--cream)">${esc(x.t.name_ru)}</b> ${x.k}`).join(' · ')}</p>` : ''}
    </section>`;
    list = ys;
    emptyText = `В ${h.y} году чаепитий нет.`;
  } else {
    const min = all.reduce((a, s) => a + sessionMinutes(s), 0);
    const pours = all.reduce((a, s) => a + sessionPours(s), 0);
    const top = topTeas(all, 3);
    const cats = {};
    all.forEach(s => { const t = getTea(s.tea_id); if (t) cats[t.category] = (cats[t.category] || 0) + 1; });
    const maxC = Math.max(1, ...Object.values(cats));
    const catRows = Object.entries(cats).sort((a, b) => b[1] - a[1]).map(([id, k]) => `<div class="crow"><span>${esc(((getCategory(id) || {}).name_ru || '').toLowerCase())}</span><i style="--w:${Math.round(k / maxC * 100)}%;--c:${catColor(id)}"></i><b>${k}</b></div>`).join('');
    const years = [...new Set(all.map(s => new Date(s.start_time).getFullYear()))].sort((a, b) => b - a);
    const streak = calcStreak(all);
    card = `<section class="card hist-card">
      <div class="fact"><b>${all.length}</b><span>${plural(all.length, 'чаепитие', 'чаепития', 'чаепитий')}<br>за всё время</span></div>
      <div class="grid3" style="margin-top:14px"><div class="kv"><small>у гайвани</small><b>${hoursText(min)}<em>ч</em></b></div><div class="kv"><small>проливов</small><b>${pours}</b></div><div class="kv"><small>серия</small><b>${streak}<em>${plural(streak, 'день', 'дня', 'дней')}</em></b></div></div>
      ${catRows ? `<div class="sec" style="margin:20px 2px 8px"><h2>По видам</h2></div><div class="crows">${catRows}</div>` : ''}
      ${top.length ? `<div class="sec" style="margin:20px 2px 4px"><h2>Любимые</h2></div>${top.map(x => `<button class="card pick" style="margin-top:8px" onclick="navigate('tea-detail',{teaId:'${x.id}'})">${miniBing(x.t)}<div><b>${esc(x.t.name_ru)}</b><small>${esc(((getCategory(x.t.category) || {}).name_ru || '').toLowerCase())}</small></div><p class="num">${x.k}<small>${plural(x.k, 'раз', 'раза', 'раз')}</small></p></button>`).join('')}` : ''}
      ${years.length ? `<div class="chips wrap" style="margin-top:16px">${years.map(y => `<button class="chip" onclick="ttHistOpenYear(${y})">${y} год →</button>`).join('')}</div>` : ''}
    </section>`;
    list = all;
  }

  c.innerHTML = `<div class="${PH()}">
    <div class="hello"><div><small>${h.mode === 'month' ? monthName(h.y, h.m).toLowerCase() + ' ' + h.y : h.mode === 'year' ? h.y + ' год' : 'всё время'}</small><h1>${title}</h1></div>${rb('down', 'Экспорт истории', 'exportData()')}</div>
    ${seg}
    <div style="height:12px"></div>
    ${card}
    ${!all.length ? `<section class="card state" style="margin-top:12px"><img class="cut" src="${IMG('akulka-teapot')}" alt="" style="width:160px"><h3>Ещё ни одного чаепития</h3><p>Заварим первое? История сама запишет начало, конец и что понравилось.</p>
      <button class="cta" onclick="ttOpenQuiz()" style="margin-top:6px"><div><b>Подобрать чай</b><span>Акулка спросит 3 вещи</span></div><i aria-hidden="true">合</i></button></section>`
      : list.length ? sessionListHtml(list) : `<p class="t13 muted" style="text-align:center;margin-top:18px">${emptyText}</p>`}
  </div>`;
  h.dir = 0;
  // свайп по карточке месяца/года
  const sw = document.getElementById('hist-swipe');
  if (sw) {
    let x0 = null, y0 = 0;
    sw.addEventListener('touchstart', e => { const t = e.touches[0]; x0 = t.clientX; y0 = t.clientY; }, { passive: true });
    sw.addEventListener('touchend', e => {
      if (x0 === null) return;
      const t = e.changedTouches[0], dx = t.clientX - x0, dy = t.clientY - y0; x0 = null;
      if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.4) ttHistShift(dx < 0 ? 1 : -1);
    }, { passive: true });
  }
};

// ============================================
// Ещё: старые настройки + посуда
// ============================================
const _renderSettings = W.renderSettings;
W.renderSettings = function () {
  _renderSettings();
  const c = document.getElementById('screen-settings'); if (!c) return;
  const old = c.querySelector('.screen-content');
  if (old && old.firstElementChild && old.firstElementChild.querySelector('.page-title')) old.firstElementChild.remove();
  const g = glazeId();
  const ves = Object.entries(GLAZES).map(([id, [name, col]]) => `<button class="ves${g === id ? ' sel' : ''}" aria-pressed="${g === id}" onclick="ttSetGlaze('${id}')">
      <div class="gs idle" style="--glz:${col}"><img src="${IMG('gaiwan-side-bowl')}" alt=""><i class="glz"></i><div class="lid"><img src="${IMG('gaiwan-side-lid')}" alt=""><i class="glz"></i></div></div>${name}</button>`).join('');
  const light = isLight(), pid = palId(), th = (state.settings && state.settings.theme) || 'system';
  const pals = Object.entries(PALS).map(([id, p]) => `<button class="tpal" aria-pressed="${pid === id}" onclick="ttSetPalette('${id}')"><span class="tpal-sw" style="--b:${light ? p.lbg : p.bg};--c1:${light ? p.l1 : p.c1};--c2:${light ? p.l2 : p.c2};--gl:${light ? p.lgl : p.gl};--gr:${light ? p.lgr : p.gr}"><i></i><b></b></span>${p.n}</button>`).join('');
  const modes = [['dark', 'Тёмная'], ['light', 'Светлая'], ['system', 'Как в системе']].map(([v, l]) => `<button aria-pressed="${th === v}" onclick="setTheme('${v}')">${l}</button>`).join('');
  if (old) old.querySelectorAll('.overline').forEach(o => { if (o.textContent.trim() === 'Вид' && o.parentElement && o.parentElement.querySelector('button')) o.parentElement.remove(); });
  const wrap = document.createElement('div');
  wrap.className = PH();
  wrap.innerHTML = `<div class="hello"><div><small>настройки</small><h1>Ещё</h1></div><img class="face" src="${IMG('face-akulka-2')}" alt="Акулка"></div>
    <div class="sec" style="margin-top:8px"><h2>Тема</h2><span class="t13 muted">палитра и режим</span></div>
    <div class="tpals">${pals}</div>
    <div class="seg" style="margin-top:10px">${modes}</div>
    <div class="sec"><h2>Посуда</h2><span class="t13 muted">цвет гайвани</span></div>
    <div class="vess">${ves}</div>
    <button class="card pick" style="margin-top:12px;grid-template-columns:44px 1fr auto" onclick="ttOpenQuiz()"><img src="${IMG('face-akulka')}" alt="" style="width:44px;height:44px;border-radius:14px"><div><b>Подбор с Акулкой</b><small>три вопроса — и чай под настроение</small></div><span class="t13 muted">→</span></button>
    <div class="old"></div>`;
  if (old) { wrap.querySelector('.old').appendChild(old); old.style.padding = '8px 0 0'; old.style.maxWidth = 'none'; }
  wrap.insertAdjacentHTML('beforeend', akulkaProjectsHtml());
  c.innerHTML = '';
  c.appendChild(wrap);
};

// ---------- Akulka Projects: другие продукты автора ----------
const AKP_SITE = 'https://akulkaprojects.pages.dev/';
const AKP_ITEMS = [
  { n: 'Budgetit', t: 'Бюджет с акулкой-помощницей', u: 'https://budgetit.app/', i: 'budgetit' },
  { n: 'Trackit', t: 'Счёт в настольных играх', u: 'https://l1lg1tpain.github.io/TrackIt/', i: 'trackit' },
  { n: 'AchieveIt', t: 'Планер, где дела дают уровни', u: 'https://achieveit.pages.dev/', i: 'achieveit' }
];
function akulkaProjectsHtml() {
  return `<div class="sec"><h2>Akulka Projects</h2><span class="t13 muted">другие продукты</span></div>
    <a class="card akp-hero" href="https://hookahhub.netlify.app/" target="_blank" rel="noopener">
      <img src="assets/akulka/hookahub.webp" alt="" width="64" height="64">
      <div><small>заварил чай?</small><b>Теперь можно заварить кальян</b><span>Hookah Hub: «IMDb» для кальяна, миксы и табаки с оценками</span></div>
    </a>
    <div class="akp-row">${AKP_ITEMS.map(x => `<a class="card akp" href="${x.u}" target="_blank" rel="noopener"><img src="assets/akulka/${x.i}.webp" alt="" width="44" height="44"><b>${x.n}</b><small>${x.t}</small></a>`).join('')}</div>
    <a class="ghost akp-all" href="${AKP_SITE}" target="_blank" rel="noopener">Все продукты на сайте Akulka Projects</a>`;
}

// ============================================
// Подбор чая с Акулкой
// ============================================
const Q = [
  { key: 'time', q: 'Сколько есть времени?', opts: [
    ['15', '速', 'Минут 15', 'быстро, 4–6 проливов'], ['30', '半', 'Полчаса', 'спокойно, 7–9 проливов'],
    ['60', '久', 'Час и больше', 'длинная церемония'], ['work', '工', 'Пью за работой', 'гайвань рядом, напомню слить']] },
  { key: 'mood', q: 'Чего хочется?', opts: [
    ['energy', '醒', 'Бодрости', 'проснуться и собраться'], ['fresh', '清', 'Освежиться', 'лёгкое и прозрачное'],
    ['warm', '暖', 'Согреться', 'тёплое тело, плотный вкус'], ['calm', '静', 'Спокойствия', 'мягко и без суеты'],
    ['evening', '夜', 'На вечер', 'не разгонит перед сном']] },
  { key: 'taste', q: 'Какой вкус ближе?', opts: [
    ['flower', '花', 'Цветочный', 'сирень, орхидея, мёд'], ['roast', '焙', 'Жареный', 'орех, карамель, дымок'],
    ['earth', '土', 'Землистый', 'дерево, финик, тёмный сахар'], ['fresh', '鲜', 'Свежий', 'трава, бобы, морской бриз'],
    ['sweet', '甜', 'Сладкий', 'мёд, сухофрукты, какао']] }
];
const TASTE = {
  flower: { cats: { oolong_light: 10, white: 6, green: 5, red: 3, yellow: 4 }, words: ['цвет', 'орхиде', 'сирен', 'жасмин', 'аромат'] },
  roast: { cats: { oolong_dark: 10, red: 6, puerh_shou: 3, heicha: 3 }, words: ['обжар', 'жарен', 'орех', 'карамел', 'дым'] },
  earth: { cats: { puerh_shou: 10, heicha: 10, puerh_sheng: 4, oolong_dark: 2 }, words: ['земл', 'дерев', 'финик', 'выдерж'] },
  fresh: { cats: { green: 10, yellow: 6, white: 5, puerh_sheng: 6, oolong_light: 4 }, words: ['свеж', 'трав', 'бобов', 'морск'] },
  sweet: { cats: { red: 10, white: 7, yellow: 6, puerh_shou: 4 }, words: ['сладк', 'мёд', 'мед', 'сухофрукт', 'какао'] }
};
const optOf = (key, id) => { const q = Q.find(x => x.key === key); return q && q.opts.find(o => o[0] === id); };
W.ttOpenQuiz = function () { state.quiz = { step: 0, answers: {} }; navigate('quiz'); };
W.ttAnswer = function (key, id) {
  const qz = state.quiz || (state.quiz = { step: 0, answers: {} });
  qz.answers[key] = id;
  if (navigator.vibrate) navigator.vibrate(8);
  const i = Q.findIndex(x => x.key === key);
  if (i < Q.length - 1) { qz.step = i + 1; renderQuiz(); document.getElementById('screen-quiz').scrollTop = 0; }
  else navigate('match');
};
W.ttQuizBack = function () {
  const qz = state.quiz;
  if (qz && qz.step > 0) { qz.step--; renderQuiz(); } else goBack();
};
W.ttSurprise = function () {
  const qz = state.quiz || (state.quiz = { step: 0, answers: {} });
  Q.forEach(q => { if (!qz.answers[q.key]) qz.answers[q.key] = q.opts[(hashStr(q.key + daySeed()) + Date.now()) % q.opts.length][0]; });
  navigate('match');
};
function quizBubble(qz) {
  const a = qz.answers;
  if (qz.step === 0) return `${greet()}. Подберу чай из ${TEAS.length}, что есть на полке. <b>Сколько у тебя времени?</b>`;
  const t = optOf('time', a.time);
  if (qz.step === 1) return `${t ? t[2] : 'Время есть'}, понял. <b>Чего хочется?</b>`;
  const m = optOf('mood', a.mood);
  return `${t ? t[2] : ''} и ${m ? m[2].toLowerCase() : 'настроение'}. Последнее: <b>какой вкус ближе?</b>`;
}
W.renderQuiz = function () {
  const c = document.getElementById('screen-quiz'); if (!c) return;
  const qz = state.quiz || (state.quiz = { step: 0, answers: {} });
  const q = Q[qz.step];
  const done = Q.slice(0, qz.step).map(x => optOf(x.key, qz.answers[x.key])).filter(Boolean);
  c.innerHTML = `<div class="${PH()}">
    ${bar(rb(qz.step ? 'back' : 'x', qz.step ? 'Назад' : 'Закрыть', 'ttQuizBack()'), 'Подбор чая', `вопрос ${qz.step + 1} из ${Q.length}`, spacer)}
    <div class="qprog" aria-hidden="true">${Q.map((_, i) => `<i class="${i <= qz.step ? 'on' : ''}"></i>`).join('')}</div>
    <section class="card qhero" style="margin-top:14px"><img class="cut" src="${IMG('akulka-gaiwan')}" alt="Акулка"><div class="bubble paper">${quizBubble(qz)}</div></section>
    ${done.length ? `<div class="qdone">${done.map(o => `<span class="tg ans">${esc(o[2].toLowerCase())}</span>`).join('')}</div>` : ''}
    <h2 class="qh" style="margin:22px 2px 14px">${q.q}</h2>
    <div class="opts">${q.opts.map(o => `<button class="opt" aria-pressed="${qz.answers[q.key] === o[0]}" onclick="ttAnswer('${q.key}','${o[0]}')"><span class="seal">${o[1]}</span><b>${o[2]}</b><small>${o[3]}</small></button>`).join('')}</div>
    <button class="ghost" style="margin-top:14px" onclick="ttSurprise()">Не знаю, удиви меня</button>
  </div>`;
};
function quizRank() {
  const a = (state.quiz && state.quiz.answers) || {};
  const mood = MOODS.find(m => m.id === a.mood) || MOODS[0];
  const T = TASTE[a.taste] || TASTE.flower;
  const favs = new Set(state.favorites || []);
  return TEAS.map(t => {
    let sc = (mood.cats[t.category] || 0) * 4 + (T.cats[t.category] || 0) * 5;
    if (mood.allow && !mood.allow(t)) sc -= 30;
    const text = ((t.tags || []).join(' ') + ' ' + (t.description_ru || '')).toLowerCase();
    const hits = T.words.filter(w => text.includes(w));
    sc += hits.length * 6;
    const n = t.max_infusions;
    if (a.time === '15') sc += n <= 6 ? 8 : -4;
    else if (a.time === '30') sc += n >= 6 && n <= 10 ? 5 : 0;
    else if (a.time === '60') sc += n >= 8 ? 8 : -2;
    else if (a.time === 'work') sc += t.first_steep_seconds <= 20 ? 4 : 0;
    if (favs.has(t.id)) sc += 4;
    const r = RatingService.displayRating(t.id); if (r) sc += (r.value - 3) * 3;
    sc += hashStr(t.id + daySeed()) % 5;
    return { t, sc, hits };
  }).sort((x, y) => y.sc - x.sc);
}
W.renderMatch = function () {
  const c = document.getElementById('screen-match'); if (!c) return;
  if (!state.quiz) { navigate('quiz'); return; }
  const a = state.quiz.answers;
  const rank = quizRank();
  const best = rank[0]; if (!best) return;
  const t = best.t, cat = getCategory(t.category) || {};
  const strength = (state.settings && state.settings.default_strength) || 'medium';
  const times = generateScenario(t, strength, t.max_infusions);
  const tm = optOf('time', a.time), md = optOf('mood', a.mood), ts = optOf('taste', a.taste);
  const mood = MOODS.find(m => m.id === a.mood);
  const why = (title, sub) => `<div class="why"><span class="seal sm">合</span><div>${title}<small>${sub}</small></div></div>`;
  const tags = (t.tags || []).slice(0, 3).join(', ');
  const alts = rank.slice(1).filter(x => x.t.category !== t.category).slice(0, 1).concat(rank.slice(1, 3)).filter((x, i, arr) => arr.findIndex(y => y.t.id === x.t.id) === i).slice(0, 2);
  c.innerHTML = `<div class="${PH()}">
    ${bar(rb('back', 'Назад', 'goBack()'), 'Акулка советует', [tm, md, ts].filter(Boolean).map(o => o[2].toLowerCase()).join(' · '), spacer)}
    <section class="card matchcard">
      <div style="margin:0 -8px">${bingHtml(t, 330)}</div>
      <div style="min-width:0"><h2 class="name" style="font-size:23px">${esc(t.name_ru)}</h2><p class="py" style="margin-top:6px">${esc([t.name_en, (cat.name_ru || '').toLowerCase()].filter(Boolean).join(' · '))}</p></div>
      <div style="margin-top:14px">
        ${ts ? why(`${ts[2]}, как ты выбрал`, esc(best.hits.length ? tags || ts[3] : ts[3])) : ''}
        ${mood ? why(mood.why[0].toUpperCase() + mood.why.slice(1), esc(cat.name_ru || '')) : ''}
        ${why(`${t.max_infusions} ${plural(t.max_infusions, 'пролив', 'пролива', 'проливов')}, первый ${times[0]} с`, tm ? 'под твоё время: ' + tm[2].toLowerCase() : tempOf(t))}
      </div>
    </section>
    <div class="sec"><h2>Палитра проливов</h2><span class="t13 muted">секунды</span></div>
    ${ladderHtml(t, times, strength)}
    <button class="cta" onclick="navigate('session-setup',{teaId:'${t.id}'})"><div><b>Заварить · ${formatTime(times[0])}</b><span>${tempOf(t)} · ${String(calcGrams(t, (state.settings && state.settings.default_vessel_ml) || 120)).replace('.', ',')} г</span></div><i aria-hidden="true">泡</i></button>
    ${alts.length ? `<div class="sec"><h2>Ещё подойдут</h2></div>${alts.map(x => `<button class="card pick" style="margin-top:8px" onclick="navigate('tea-detail',{teaId:'${x.t.id}'})">${miniBing(x.t)}<div><b>${esc(x.t.name_ru)}</b><small>${esc(((getCategory(x.t.category) || {}).name_ru || '').toLowerCase())} · ${tempOf(x.t)}</small></div><p class="num">${x.t.max_infusions}<small>проливов</small></p></button>`).join('')}` : ''}
    <button class="ghost" style="margin-top:12px" onclick="ttOpenQuiz()">Пройти заново</button>
  </div>`;
};

// ============================================
// Свой сценарий: общая шапка и оболочка .ph
// ============================================
const _renderCustomScenario = W.renderCustomScenario;
W.renderCustomScenario = function () {
  _renderCustomScenario();
  const c = document.getElementById('screen-custom-scenario'); if (!c) return;
  const old = c.querySelector('.screen-content'); if (!old) return;
  const head = old.querySelector('.cs-head'); if (head) head.remove();
  const tea = state.currentScenario && state.currentScenario.tea;
  const wrap = document.createElement('div');
  wrap.className = PH('cs');
  wrap.innerHTML = bar(rb('back', 'Назад', 'goBack()'), 'Свой сценарий', tea ? tea.name_ru : 'своя лестница', spacer);
  wrap.appendChild(old);
  c.innerHTML = '';
  c.appendChild(wrap);
};

// ============================================
// Шапка: прячется при прокрутке вниз, возвращается от лёгкого движения вверх
// ============================================
document.addEventListener('scroll', function (e) {
  const s = e.target;
  if (!s || !s.classList || !(s.classList.contains('screen') || s.classList.contains('timer-screen'))) return;
  const h = s.querySelector('.ph > .bar, .ph > .hello');
  if (!h) return;
  const st = s._sh || (s._sh = { last: 0, up: 0 });
  const y = Math.max(0, Math.min(s.scrollTop, s.scrollHeight - s.clientHeight));
  const d = y - st.last;
  st.up = d < 0 ? st.up - d : 0;
  if (y < 60 || st.up > 6) h.classList.remove('is-off');
  else if (d > 2) h.classList.add('is-off');
  st.last = y;
}, true);

// общие детали для shelf.js
W.TT = { IMG, PH, bar, rb, spacer, akl, miniBing, bingHtml, cupHtml, gsHtml, pourColor, catColor, liq, hanOf, tempOf, kindOf, esc, isLight, ICON, PALS: typeof PALS !== 'undefined' ? PALS : null };

})();
