/* ============================================
   TeaTimer · Полка: мой чай, граммы, корзина
   Подключается после tearoom.js. Данные — в базе приложения (settings → tt_shelf),
   поэтому попадают в резервную копию и стираются вместе с «Очистить все данные».
   ============================================ */
(function () {
'use strict';
const W = window;
const T = W.TT;
const { IMG, PH, bar, rb, spacer, miniBing, esc } = T;

// ---------- данные ----------
const KEY = 'tt_shelf';
function blank() { return { items: {}, log: [], cart: [] }; }
function shelf() { return state.shelf || (state.shelf = blank()); }
async function loadShelf() {
  try {
    const store = db.db.transaction('settings', 'readonly').objectStore('settings');
    const v = await new Promise((res, rej) => { const r = store.get(KEY); r.onsuccess = () => res(r.result ? r.result.value : null); r.onerror = rej; });
    state.shelf = v && v.items ? Object.assign(blank(), v) : blank();
  } catch (e) { state.shelf = blank(); }
}
function saveShelf() { try { db.setSetting(KEY, JSON.parse(JSON.stringify(shelf()))); } catch (e) { console.warn('shelf save', e); } }
const fmtG = g => (Math.round(g * 10) / 10).toString().replace('.', ',');
function logMove(tea_id, delta, kind, extra = {}) {
  const sh = shelf();
  sh.log.unshift(Object.assign({ at: new Date().toISOString(), tea_id, delta: Math.round(delta * 10) / 10, kind }, extra));
  if (sh.log.length > 300) sh.log.length = 300;
}
function doseOf(tea) {
  const last = (state.sessions || []).filter(s => s.tea_id === tea.id && s.grams).sort((a, b) => new Date(b.start_time) - new Date(a.start_time))[0];
  if (last) return last.grams;
  return calcGrams(tea, (state.settings && state.settings.default_vessel_ml) || 120) || 5;
}
function itemsList() {
  return Object.values(shelf().items).map(it => ({ it, t: getTea(it.tea_id) })).filter(x => x.t).sort((a, b) => b.it.grams - a.it.grams);
}
const left = (it, t) => Math.floor(it.grams / Math.max(0.5, doseOf(t)));
const isLow = (it, t) => it.grams > 0 && left(it, t) < 2;
function addStock(tea_id, grams, kind = 'buy') {
  const sh = shelf();
  const it = sh.items[tea_id] || (sh.items[tea_id] = { tea_id, grams: 0, total_in: 0, added_at: new Date().toISOString() });
  it.grams = Math.max(0, Math.round((it.grams + grams) * 10) / 10);
  if (grams > 0) it.total_in = Math.round(((it.total_in || 0) + grams) * 10) / 10;
  it.updated_at = new Date().toISOString();
  logMove(tea_id, grams, kind);
  saveShelf();
}

// ---------- списание после чаепития ----------
const _finish = W.finishSession;
W.finishSession = async function () {
  const s = state.currentSession;
  await _finish.apply(this, arguments);
  try {
    const sh = shelf();
    if (!s || !s.end_time || !s.grams || !sh.items[s.tea_id]) return;
    if (sh.log.some(l => l.session_id === s.id)) return;
    const it = sh.items[s.tea_id];
    const g = Math.min(it.grams, s.grams);
    it.grams = Math.max(0, Math.round((it.grams - s.grams) * 10) / 10);
    it.updated_at = new Date().toISOString();
    logMove(s.tea_id, -g, 'brew', { session_id: s.id });
    saveShelf();
    const t = getTea(s.tea_id);
    setTimeout(() => showToast(`С полки −${fmtG(g)} г · ${t ? t.name_ru : ''}: осталось ${fmtG(it.grams)} г`), 900);
  } catch (e) { console.warn('shelf deduct', e); }
};

// ---------- загрузка, резервная копия ----------
const _load = W.loadAppData;
W.loadAppData = async function () { await _load.apply(this, arguments); await loadShelf(); };
const _backup = W.buildBackup;
W.buildBackup = async function () { const b = await _backup.apply(this, arguments); b.shelf = shelf(); return b; };
W.importData = function () {
  const input = document.createElement('input');
  input.type = 'file'; input.accept = '.json';
  input.onchange = async (e) => {
    const file = e.target.files[0]; if (!file) return;
    try {
      const data = JSON.parse(await file.text());
      if (data.sessions) for (const s of data.sessions) await db.saveSession(s);
      if (data.favorites) { const ex = new Set(await db.getFavorites()); for (const f of data.favorites) if (!ex.has(f)) await db.toggleFavorite(f); }
      if (data.customTeas) for (const t of data.customTeas) await db.saveCustomTea(t);
      if (data.presets) for (const p of data.presets) await db.savePreset(p);
      if (data.teaRatings) for (const [id, v] of Object.entries(data.teaRatings)) await db.setSetting('tea_rating:' + id, v);
      if (data.shelf && data.shelf.items) await db.setSetting(KEY, data.shelf);
      alert('Данные импортированы!');
      await loadAppData();
      navigate('home');
    } catch (err) { alert('Ошибка импорта: ' + err.message); }
  };
  input.click();
};

// ---------- экраны в оболочке ----------
const _shell = W.buildAppShell;
W.buildAppShell = function () {
  _shell.apply(this, arguments);
  const timer = document.getElementById('screen-timer');
  if (timer) timer.insertAdjacentHTML('beforebegin', '<div class="screen" id="screen-shelf"></div><div class="screen" id="screen-shop"></div>');
};
const _top = W._renderTop;
W._renderTop = function () {
  const top = state.navStack[state.navStack.length - 1] || { screen: 'home' };
  if (top.screen !== 'shelf' && top.screen !== 'shop') { _top.apply(this, arguments); return; }
  state.currentScreen = top.screen;
  document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
  document.querySelectorAll('.timer-screen').forEach(s => s.classList.remove('active'));
  const el = document.getElementById('screen-' + top.screen);
  if (el) { el.classList.add('active'); el.scrollTop = 0; }
  updateBottomNav(top.screen);
  if (top.screen === 'shelf') renderShelf(); else renderShop();
};
const _nav = W.updateBottomNav;
W.updateBottomNav = function (screen) {
  _nav(screen);
  if (screen === 'shop' || screen === 'shelf') { const n = document.querySelector('nav.tabbar'); if (n) n.style.display = 'none'; }
};
W.ttOpenShelf = function (tab) { if (tab) state.shelfTab = tab; navigate('shelf'); };

// ============================================
// Экран «Полка»
// ============================================
function boardHtml(list) {
  const top = list.slice(0, 8);
  if (!top.length) return '';
  return `<div class="sh-boards">${top.map(({ it, t }) => `<button class="sh-jar${isLow(it, t) ? ' low' : ''}" onclick="ttShelfItem('${t.id}')">${miniBing(t, 54)}<b>${fmtG(it.grams)}<em>г</em></b><span>${esc(t.name_ru)}</span></button>`).join('')}</div>`;
}
function logText(l) {
  const t = getTea(l.tea_id); const n = t ? t.name_ru : 'чай';
  const when = new Date(l.at);
  const d = dayLabel(dayKey(when)).toLowerCase() + ', ' + hhmm(when);
  const what = l.kind === 'brew' ? 'чаепитие' : l.kind === 'buy' ? 'купил' : 'поправил';
  return `<div class="sh-log"><span class="${l.delta < 0 ? 'neg' : 'pos'}">${l.delta > 0 ? '+' : '−'}${fmtG(Math.abs(l.delta))} г</span><div><b>${esc(n)}</b><small>${what} · ${esc(d)}</small></div></div>`;
}
W.renderShelf = function () {
  const c = document.getElementById('screen-shelf'); if (!c) return;
  const sh = shelf(), list = itemsList();
  const tab = state.shelfTab || 'shelf';
  const total = list.reduce((a, x) => a + x.it.grams, 0);
  const brews = list.reduce((a, x) => a + left(x.it, x.t), 0);
  const stocked = list.filter(x => x.it.grams > 0);
  const low = stocked.filter(x => isLow(x.it, x.t));
  const cart = sh.cart.map(x => ({ x, t: getTea(x.tea_id) })).filter(y => y.t);
  const segs = `<div class="seg sh-seg"><button aria-pressed="${tab === 'shelf'}" onclick="ttShelfTab('shelf')">На полке · ${stocked.length}</button><button aria-pressed="${tab === 'cart'}" onclick="ttShelfTab('cart')">Купить · ${cart.length}</button></div>`;
  const hero = `<section class="card sh-hero">
    <div class="row" style="gap:12px"><img class="face" src="${IMG('face-akulka')}" alt=""><div><small class="t13 muted" style="font-weight:700">моя чайная</small><h2 class="sh-h">Полка</h2></div></div>
    <div class="fact" style="margin-top:14px;align-items:flex-end"><b>${fmtG(total)}</b><span>грамм чая<br>${stocked.length} ${plural(stocked.length, 'чай', 'чая', 'чаёв')} · ≈${brews} ${plural(brews, 'заварка', 'заварки', 'заварок')}</span></div>
    ${boardHtml(stocked)}
  </section>`;
  let body = '';
  if (tab === 'shelf') {
    if (!list.length) body = `<section class="card state" style="margin-top:12px"><img class="cut" src="${IMG('akulka-teapot')}" alt="" style="width:150px"><h3>Полка пока пустая</h3><p>Запиши чай, который у тебя есть. После каждого чаепития я сама вычту граммы, а когда чай будет заканчиваться — подскажу докупить.</p>
      <button class="cta" onclick="ttShelfAdd('shelf')" style="margin-top:6px"><div><b>Поставить чай</b><span>выбрать из ${TEAS.length}</span></div><i aria-hidden="true">茶</i></button></section>`;
    else {
      if (low.length) body += `<div class="sec"><h2>Заканчивается</h2><span class="t13 muted">меньше 2 заварок</span></div>
        ${low.map(({ it, t }) => `<div class="card sh-low">${miniBing(t, 44)}<div><b>${esc(t.name_ru)}</b><small>осталось ${fmtG(it.grams)} г</small></div><button class="ghost" onclick="ttCartAdd('${t.id}', 100)">В корзину</button></div>`).join('')}`;
      body += `<div class="sec"><h2>Весь чай</h2><button class="ttl-link" onclick="ttShelfAdd('shelf')">+ добавить</button></div>`;
      body += list.map(({ it, t }) => {
        const pct = Math.max(3, Math.min(100, Math.round(it.grams / Math.max(it.total_in || it.grams || 1, 1) * 100)));
        const n = left(it, t);
        const cat = getCategory(t.category) || {};
        return `<button class="card sh-row${it.grams <= 0 ? ' empty' : ''}" onclick="ttShelfItem('${t.id}')">${miniBing(t, 52)}
          <div><b>${esc(t.name_ru)}</b><small>${esc((cat.name_ru || '').toLowerCase())} · ${it.grams > 0 ? `≈${n} ${plural(n, 'заварка', 'заварки', 'заварок')}` : 'закончился'}</small>
          <i class="sh-bar" style="--w:${pct}%;--c:${T.catColor(t.category)}"></i></div>
          <p class="num">${fmtG(it.grams)}<small>г</small></p></button>`;
      }).join('');
      body += `<button class="ghost" style="margin-top:12px" onclick="ttShelfAdd('shelf')">+ Поставить чай на полку</button>`;
      if (sh.log.length) body += `<div class="sec"><h2>Движение</h2><span class="t13 muted">последние</span></div><section class="card" style="padding:4px 16px">${sh.log.slice(0, 8).map(logText).join('')}</section>`;
    }
  } else {
    if (!cart.length) body = `<section class="card state" style="margin-top:12px"><img class="cut" src="${IMG('akulka-gaiwan')}" alt="" style="width:150px"><h3>Корзина пустая</h3><p>Собери список, что купить. Его можно отправить в Telegram, сохранить картинкой или просто показать продавцу в чайной.</p>
      <button class="cta" onclick="ttShelfAdd('cart')" style="margin-top:6px"><div><b>Добавить в список</b><span>выбрать из ${TEAS.length}</span></div><i aria-hidden="true">买</i></button></section>`;
    else {
      const sum = cart.reduce((a, y) => a + y.x.grams, 0);
      body += `<div class="sec"><h2>Список покупок</h2><span class="t13 muted">${cart.length} ${plural(cart.length, 'чай', 'чая', 'чаёв')} · ${fmtG(sum)} г</span></div>`;
      body += cart.map(({ x, t }, i) => `<div class="card sh-cart">${miniBing(t, 46)}<div><b>${esc(t.name_ru)}</b><small>${esc((t.name_cn || '').split('·')[0].trim() || (getCategory(t.category) || {}).name_ru || '')}</small></div>
        <div class="step"><button aria-label="Меньше" onclick="ttCartStep(${i},-25)">−</button><output>${fmtG(x.grams)} г</output><button aria-label="Больше" onclick="ttCartStep(${i},25)">+</button></div>
        <button class="rb sh-x" aria-label="Убрать из списка" onclick="ttCartRemove(${i})"><svg viewBox="0 0 24 24" aria-hidden="true">${T.ICON.x}</svg></button></div>`).join('');
      body += `<button class="ghost" style="margin-top:12px" onclick="ttShelfAdd('cart')">+ Добавить в список</button>
        <div class="sh-dock"><button class="cta" onclick="navigate('shop')"><div><b>Показать чайханщику</b><span>яркий экран со списком</span></div><i aria-hidden="true">买</i></button>
        <div class="grid2" style="margin-top:10px"><button class="ghost" onclick="ttCartTelegram()">В Telegram</button><button class="ghost" onclick="ttCartImage()">Картинкой</button></div>
        <button class="ghost" style="margin-top:10px" onclick="ttCartBought()">Всё купил → на полку</button></div>`;
    }
  }
  c.innerHTML = `<div class="${PH('sh')}">${bar(rb('back', 'Назад', 'goBack()'), 'Полка', `${stocked.length} ${plural(stocked.length, 'чай', 'чая', 'чаёв')} · ${fmtG(total)} г`, spacer)}${hero}<div style="height:12px"></div>${segs}${body}</div>`;
};
W.ttShelfTab = function (t) { state.shelfTab = t; renderShelf(); };

// ---------- нижние окна ----------
function openSheet(html, cls = '') {
  closeSheet(true);
  const el = document.createElement('div');
  el.id = 'tt-sheet'; el.className = 'sheet tt-sheet ' + cls;
  el.innerHTML = `<div class="sheet-backdrop" onclick="ttCloseSheet()"></div><div class="sheet-panel" role="dialog"><div class="sheet-grab"></div><div class="${PH('in-sheet')}">${html}</div></div>`;
  document.getElementById('app').appendChild(el);
  requestAnimationFrame(() => el.classList.add('open'));
  return el;
}
function closeSheet(now) { const el = document.getElementById('tt-sheet'); if (!el) return; if (now) { el.remove(); return; } el.classList.remove('open'); setTimeout(() => el.remove(), 260); }
W.ttCloseSheet = () => closeSheet();
function refresh() { if (state.currentScreen === 'shelf') renderShelf(); else if (state.currentScreen === 'home') renderHome(); else if (state.currentScreen === 'tea-detail') { const top = state.navStack[state.navStack.length - 1]; renderTeaDetail(top.params.teaId); } }

// добавление: поиск чая → граммы
let addMode = 'shelf', addQuery = '';
W.ttShelfAdd = function (mode, teaId) {
  addMode = mode; addQuery = '';
  if (teaId) { ttShelfPick(teaId); return; }
  openSheet(`<h2 class="sh-st">${mode === 'cart' ? 'Что купить?' : 'Какой чай поставить?'}</h2>
    <label class="search"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6.5"/><path d="M16 16l4 4" stroke-linecap="round"/></svg><input type="search" placeholder="Название, иероглифы или вкус" oninput="ttShelfSearch(this.value)" aria-label="Поиск чая"></label>
    <div class="sh-res" id="sh-res">${resultsHtml('')}</div>`);
};
function resultsHtml(q) {
  let list;
  const qn = sNorm(q);
  if (qn) { const k = qn.replace(/\s/g, ''); list = TEAS.map(t => ({ t, s: teaSearchScore(t, qn, k) })).filter(x => x.s > 0).sort((a, b) => b.s - a.s).map(x => x.t); }
  else {
    const seen = new Set(), out = [];
    const push = id => { const t = getTea(id); if (t && !seen.has(id)) { seen.add(id); out.push(t); } };
    (state.favorites || []).forEach(push);
    (state.sessions || []).slice().sort((a, b) => new Date(b.start_time) - new Date(a.start_time)).forEach(s => push(s.tea_id));
    TEAS.forEach(t => push(t.id));
    list = out;
  }
  if (!list.length) return '<p class="t13 muted" style="text-align:center;padding:20px 0">Такого чая нет. Попробуйте иначе или добавьте свой в каталоге.</p>';
  return list.slice(0, 30).map(t => `<button class="sh-pick" onclick="ttShelfPick('${t.id}')">${miniBing(t, 40)}<div><b>${esc(t.name_ru)}</b><small>${esc(((getCategory(t.category) || {}).name_ru || '').toLowerCase())}${shelf().items[t.id] ? ` · на полке ${fmtG(shelf().items[t.id].grams)} г` : ''}</small></div></button>`).join('');
}
W.ttShelfSearch = function (q) { addQuery = q; const r = document.getElementById('sh-res'); if (r) r.innerHTML = resultsHtml(q); };
let pickG = 100;
W.ttShelfPick = function (teaId) {
  const t = getTea(teaId); if (!t) return;
  pickG = addMode === 'cart' ? 100 : 100;
  const chips = [25, 50, 100, 200, 357].map(g => `<button class="chip${g === pickG ? ' chip-active' : ''}" data-g="${g}" onclick="ttPickG(${g})">${g === 357 ? 'блин 357' : g} г</button>`).join('');
  openSheet(`<div class="row" style="gap:12px">${miniBing(t, 56)}<div><h2 class="sh-st" style="margin:0">${esc(t.name_ru)}</h2><small class="t13 muted">${addMode === 'cart' ? 'сколько купить' : 'сколько у тебя есть'}${shelf().items[teaId] ? ` · сейчас ${fmtG(shelf().items[teaId].grams)} г` : ''}</small></div></div>
    <div class="chips wrap" style="margin-top:16px">${chips}</div>
    <div class="sh-gin"><button aria-label="Меньше" onclick="ttPickG(Math.max(1,(window._pg||100)-10))">−</button><input id="sh-g" type="number" inputmode="decimal" min="1" value="${pickG}" oninput="window._pg=parseFloat(this.value)||0"><em>г</em><button aria-label="Больше" onclick="ttPickG((window._pg||100)+10)">+</button></div>
    <button class="cta" onclick="ttPickSave('${teaId}')"><div><b>${addMode === 'cart' ? 'В корзину' : 'На полку'}</b><span>${addMode === 'cart' ? 'добавлю в список покупок' : 'после чаепитий буду вычитать граммы'}</span></div><i aria-hidden="true">${addMode === 'cart' ? '买' : '茶'}</i></button>`);
  W._pg = pickG;
};
W.ttPickG = function (g) {
  W._pg = Math.round(g * 10) / 10;
  const i = document.getElementById('sh-g'); if (i) i.value = W._pg;
  document.querySelectorAll('#tt-sheet .chip').forEach(ch => ch.classList.toggle('chip-active', +ch.dataset.g === W._pg));
};
W.ttPickSave = function (teaId) {
  const g = parseFloat(String(document.getElementById('sh-g').value).replace(',', '.'));
  if (!isFinite(g) || g <= 0) return;
  if (addMode === 'cart') { ttCartAdd(teaId, g, true); closeSheet(); showToast('Добавил в список покупок'); }
  else { addStock(teaId, g, 'buy'); closeSheet(); showToast(`На полке +${fmtG(g)} г`); }
  if (navigator.vibrate) navigator.vibrate(10);
  refresh();
};

// карточка чая на полке
W.ttShelfItem = function (teaId) {
  const t = getTea(teaId), it = shelf().items[teaId]; if (!t || !it) return;
  const n = left(it, t), dose = doseOf(t);
  const brewed = shelf().log.filter(l => l.tea_id === teaId && l.kind === 'brew');
  openSheet(`<div class="row" style="gap:12px">${miniBing(t, 60)}<div style="min-width:0"><h2 class="sh-st" style="margin:0">${esc(t.name_ru)}</h2><small class="t13 muted">${esc(((getCategory(t.category) || {}).name_ru || '').toLowerCase())} · заварка ${fmtG(dose)} г</small></div></div>
    <div class="row sb" style="margin-top:16px;align-items:flex-end"><div class="fact"><b>${fmtG(it.grams)}</b><span>грамм<br>≈${n} ${plural(n, 'заварка', 'заварки', 'заварок')}</span></div><div style="text-align:right"><p class="num" style="font-size:24px">${brewed.length}</p><p class="t13 muted">${plural(brewed.length, 'чаепитие', 'чаепития', 'чаепитий')}<br>с полки</p></div></div>
    <div class="grid3" style="margin-top:14px"><button class="ghost" onclick="ttShelfAdj('${teaId}',-10)">−10 г</button><button class="ghost" onclick="ttShelfAdj('${teaId}',50)">+50 г</button><button class="ghost" onclick="ttShelfAdj('${teaId}',100)">+100 г</button></div>
    <button class="cta" onclick="ttCloseSheet();navigate('session-setup',{teaId:'${teaId}'})"><div><b>Заварить</b><span>с полки спишется ${fmtG(dose)} г</span></div><i aria-hidden="true">泡</i></button>
    <div class="grid2" style="margin-top:10px"><button class="ghost" onclick="ttCartAdd('${teaId}',100);ttCloseSheet()">Купить ещё</button><button class="ghost amb" id="sh-del" onclick="ttShelfDel('${teaId}')">Убрать с полки</button></div>`);
};
W.ttShelfAdj = function (teaId, d) { addStock(teaId, d, d > 0 ? 'buy' : 'edit'); if (navigator.vibrate) navigator.vibrate(6); ttShelfItem(teaId); refresh(); };
let delArm = null;
W.ttShelfDel = function (teaId) {
  const b = document.getElementById('sh-del');
  if (delArm !== teaId) { delArm = teaId; if (b) b.textContent = 'Нажмите ещё раз'; setTimeout(() => { delArm = null; if (b && b.isConnected) b.textContent = 'Убрать с полки'; }, 3000); return; }
  delArm = null; delete shelf().items[teaId]; saveShelf(); closeSheet(); refresh();
};

// ---------- корзина ----------
W.ttCartAdd = function (teaId, g, quiet) {
  const sh = shelf();
  const ex = sh.cart.find(x => x.tea_id === teaId);
  if (ex) ex.grams = Math.round((ex.grams + g) * 10) / 10; else sh.cart.push({ tea_id: teaId, grams: g });
  saveShelf();
  if (!quiet) showToast('В корзине · ' + ((getTea(teaId) || {}).name_ru || ''), 'Открыть', () => ttOpenShelf('cart'));
  refresh();
};
W.ttCartStep = function (i, d) { const x = shelf().cart[i]; if (!x) return; x.grams = Math.max(25, x.grams + d); saveShelf(); renderShelf(); };
W.ttCartRemove = function (i) { shelf().cart.splice(i, 1); saveShelf(); renderShelf(); };
W.ttCartBought = function () {
  const sh = shelf();
  sh.cart.forEach(x => addStock(x.tea_id, x.grams, 'buy'));
  sh.cart = []; saveShelf();
  state.shelfTab = 'shelf'; renderShelf();
  showToast('Поставил на полку');
};
function cartRows() { return shelf().cart.map(x => ({ x, t: getTea(x.tea_id) })).filter(y => y.t); }
function cartText() {
  const rows = cartRows();
  return 'Чай, который хочу купить:\n\n' + rows.map(({ x, t }, i) => `${i + 1}. ${t.name_ru}${t.name_cn ? ' (' + t.name_cn.split('·')[0].trim() + ')' : ''} — ${fmtG(x.grams)} г`).join('\n') + '\n\nСписок из TeaTimer';
}
W.ttCartTelegram = function () {
  const url = location.origin + location.pathname;
  window.open('https://t.me/share/url?url=' + encodeURIComponent(url) + '&text=' + encodeURIComponent(cartText()), '_blank', 'noopener');
};

// ---------- экран для продавца ----------
W.renderShop = function () {
  const c = document.getElementById('screen-shop'); if (!c) return;
  const rows = cartRows();
  c.innerHTML = `<div class="shop">
    <div class="shop-top"><button class="shop-x" aria-label="Закрыть" onclick="goBack()"><svg viewBox="0 0 24 24" aria-hidden="true">${T.ICON.x}</svg></button><span class="shop-seal">买</span></div>
    <p class="shop-hi">您好! 我想买:</p>
    <h1 class="shop-h">Здравствуйте!<br>Мне, пожалуйста:</h1>
    <ol class="shop-list">${rows.map(({ x, t }) => `<li style="--c:${T.catColor(t.category)}"><span class="shop-han">${T.hanOf(t, 4)}</span><div><b>${esc(t.name_ru)}</b><small>${esc([(t.name_cn || '').split('·')[0].trim(), t.name_en].filter(Boolean).join(' · '))}</small></div><em>${fmtG(x.grams)}<i>г</i><s>${fmtG(x.grams)} 克</s></em></li>`).join('')}</ol>
    <p class="shop-thx">谢谢 · спасибо</p>
    <div class="shop-foot"><button class="shop-btn" onclick="ttCartImage()">Поделиться картинкой</button><span><img src="${IMG('face-akulka')}" alt="">TeaTimer</span></div>
  </div>`;
};

// ---------- картинка списка ----------
W.ttCartImage = async function () {
  const rows = cartRows(); if (!rows.length) return;
  try { await Promise.all(['600 64px Unbounded', '700 36px Manrope', '96px "Ma Shan Zheng"'].map(f => document.fonts.load(f))); } catch (e) {}
  const Wd = 1080, rowH = 190, H = 420 + rows.length * rowH + 150;
  const cv = document.createElement('canvas'); cv.width = Wd; cv.height = H;
  const g = cv.getContext('2d');
  const bg = g.createLinearGradient(0, 0, 0, H); bg.addColorStop(0, '#FFF3E0'); bg.addColorStop(1, '#F6D9AE');
  g.fillStyle = bg; g.fillRect(0, 0, Wd, H);
  const glow = g.createRadialGradient(Wd * .9, 120, 10, Wd * .9, 120, 520); glow.addColorStop(0, 'rgba(245,170,80,.45)'); glow.addColorStop(1, 'rgba(245,170,80,0)');
  g.fillStyle = glow; g.fillRect(0, 0, Wd, H);
  const glow2 = g.createRadialGradient(0, 80, 10, 0, 80, 560); glow2.addColorStop(0, 'rgba(170,22,52,.22)'); glow2.addColorStop(1, 'rgba(170,22,52,0)');
  g.fillStyle = glow2; g.fillRect(0, 0, Wd, H);
  // печать
  g.save(); g.translate(Wd - 170, 70); g.rotate(-0.07); g.fillStyle = '#B4342A'; roundRect(g, 0, 0, 104, 104, 10); g.fill();
  g.fillStyle = '#F7E9DA'; g.font = '72px "Ma Shan Zheng", serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('买', 52, 56); g.restore();
  g.textAlign = 'left'; g.textBaseline = 'alphabetic';
  g.fillStyle = 'rgba(28,21,15,.6)'; g.font = '700 34px Manrope, sans-serif'; g.fillText('您好! 我想买:', 80, 130);
  g.fillStyle = '#1C150F'; g.font = '600 66px Unbounded, sans-serif'; g.fillText('Здравствуйте!', 80, 230); g.fillText('Мне, пожалуйста:', 80, 316);
  let y = 420;
  rows.forEach(({ x, t }, i) => {
    g.fillStyle = 'rgba(255,255,255,.62)'; roundRect(g, 60, y, Wd - 120, rowH - 24, 34); g.fill();
    const cx = 150, cy = y + (rowH - 24) / 2;
    g.fillStyle = T.catColor(t.category); g.beginPath(); g.arc(cx, cy, 58, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#FFF8EC'; g.font = '64px "Ma Shan Zheng", serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(T.hanOf(t, 1), cx, cy + 4);
    g.textAlign = 'left'; g.textBaseline = 'alphabetic';
    g.fillStyle = '#1C150F'; g.font = '800 44px Manrope, sans-serif'; g.fillText(clip(g, t.name_ru, 520), 236, cy - 8);
    g.fillStyle = 'rgba(28,21,15,.6)'; g.font = '600 30px Manrope, sans-serif'; g.fillText(clip(g, [(t.name_cn || '').split('·')[0].trim(), t.name_en].filter(Boolean).join(' · '), 520), 236, cy + 40);
    g.textAlign = 'right'; g.fillStyle = '#1C150F'; g.font = '600 58px Unbounded, sans-serif'; g.fillText(fmtG(x.grams) + ' г', Wd - 100, cy + 10);
    g.fillStyle = 'rgba(28,21,15,.55)'; g.font = '600 28px Manrope, sans-serif'; g.fillText(fmtG(x.grams) + ' 克', Wd - 100, cy + 52);
    g.textAlign = 'left';
    y += rowH;
  });
  g.fillStyle = '#B4342A'; g.font = '56px "Ma Shan Zheng", serif'; g.fillText('谢谢', 80, y + 90);
  g.fillStyle = 'rgba(28,21,15,.6)'; g.font = '700 30px Manrope, sans-serif'; g.fillText('спасибо · список из TeaTimer', 210, y + 82);
  const blob = await new Promise(r => cv.toBlob(r, 'image/png'));
  const file = new File([blob], 'teatimer-spisok-chaya.png', { type: 'image/png' });
  try {
    if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title: 'Список чая', text: 'Чай, который хочу купить' }); return; }
  } catch (e) { if (e && e.name === 'AbortError') return; }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = file.name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  showToast('Картинка сохранена');
};
function roundRect(g, x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }
function clip(g, s, max) { if (g.measureText(s).width <= max) return s; while (s.length > 1 && g.measureText(s + '…').width > max) s = s.slice(0, -1); return s + '…'; }

// ============================================
// Полка на других экранах
// ============================================
function homeCardHtml() {
  const list = itemsList().filter(x => x.it.grams > 0);
  const cartN = shelf().cart.length;
  if (!list.length) return `<button class="card sh-home empty" onclick="ttOpenShelf('shelf')"><img src="${IMG('akulka-teapot')}" alt="" class="sh-home-ak"><div><b>Заведи полку</b><small>Запиши свой чай: после каждого чаепития я вычту граммы и подскажу, что докупить.</small></div></button>`;
  const total = list.reduce((a, x) => a + x.it.grams, 0);
  const low = list.filter(x => isLow(x.it, x.t));
  return `<button class="card sh-home" onclick="ttOpenShelf('shelf')">
    <div class="row sb"><div><small class="t13 muted" style="font-weight:700">моя полка</small><b class="sh-home-n">${fmtG(total)}<em> г · ${list.length} ${plural(list.length, 'чай', 'чая', 'чаёв')}</em></b></div>
      ${cartN ? `<span class="pill" style="--c:#F5C66F"><i></i>купить ${cartN}</span>` : ''}</div>
    <div class="sh-home-row">${list.slice(0, 6).map(({ t }) => miniBing(t, 44)).join('')}</div>
    ${low.length ? `<p class="sh-home-low">Заканчивается: ${low.slice(0, 2).map(x => `${esc(x.t.name_ru)} — ${fmtG(x.it.grams)} г`).join(', ')}</p>` : ''}
  </button>`;
}
const _home = W.renderHome;
W.renderHome = function () {
  _home.apply(this, arguments);
  const c = document.getElementById('screen-home'); if (!c) return;
  const sec = [...c.querySelectorAll('.sec')].find(s => /Под настроение/.test(s.textContent));
  const html = `<div class="sec"><h2>Полка</h2><button class="ttl-link" onclick="ttOpenShelf('shelf')">открыть →</button></div>${homeCardHtml()}`;
  if (sec) sec.insertAdjacentHTML('beforebegin', html);
};
const _settings = W.renderSettings;
W.renderSettings = function () {
  _settings.apply(this, arguments);
  const c = document.getElementById('screen-settings'); if (!c) return;
  const q = [...c.querySelectorAll('button.pick')].find(b => /Подбор с Акулкой/.test(b.textContent));
  const n = itemsList().filter(x => x.it.grams > 0).length, cart = shelf().cart.length;
  const html = `<button class="card pick" style="margin-top:10px;grid-template-columns:44px 1fr auto" onclick="ttOpenShelf('shelf')"><img src="${IMG('akulka-teapot')}" alt="" style="width:44px;height:44px;border-radius:14px;object-fit:cover;object-position:50% 20%"><div><b>Полка</b><small>${n ? `${n} ${plural(n, 'чай', 'чая', 'чаёв')} на полке` : 'мой чай и граммы'}${cart ? ` · купить ${cart}` : ''}</small></div><span class="t13 muted">→</span></button>`;
  if (q) q.insertAdjacentHTML('beforebegin', html);
};
const _tea = W.renderTeaDetail;
W.renderTeaDetail = function (teaId) {
  _tea.apply(this, arguments);
  const c = document.getElementById('screen-tea-detail'); if (!c) return;
  const t = getTea(teaId); if (!t) return;
  const it = shelf().items[teaId];
  const inCart = shelf().cart.some(x => x.tea_id === teaId);
  const html = `<div class="sec"><h2>На полке</h2>${it ? `<button class="ttl-link" onclick="ttShelfItem('${teaId}')">подробнее →</button>` : ''}</div>
    ${it ? `<div class="card sh-low" onclick="ttShelfItem('${teaId}')">${miniBing(t, 44)}<div><b>${fmtG(it.grams)} г</b><small>≈${left(it, t)} ${plural(left(it, t), 'заварка', 'заварки', 'заварок')}</small></div><button class="ghost" onclick="event.stopPropagation();ttShelfAdd('shelf','${teaId}')">+ докупил</button></div>`
      : `<div class="grid2"><button class="ghost" onclick="ttShelfAdd('shelf','${teaId}')">+ На полку</button><button class="ghost" onclick="${inCart ? "ttOpenShelf('cart')" : `ttCartAdd('${teaId}',100)`}">${inCart ? 'В корзине →' : 'В корзину'}</button></div>`}`;
  const dock = c.querySelector('.cta-dock');
  if (dock) dock.insertAdjacentHTML('beforebegin', html);
};
const _setup = W.renderSessionSetup;
W.renderSessionSetup = function (teaId) {
  _setup.apply(this, arguments);
  const c = document.getElementById('screen-session-setup'); if (!c) return;
  const it = shelf().items[teaId]; if (!it) return;
  const sc = state.currentScenario;
  const dock = c.querySelector('.cta-dock');
  const after = Math.max(0, it.grams - (sc ? sc.grams : 0));
  if (dock) dock.insertAdjacentHTML('beforebegin', `<p class="sh-note">На полке ${fmtG(it.grams)} г · после чаепития останется ${fmtG(after)} г</p>`);
};
})();
