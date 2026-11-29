// TeaTimer 1.3.1 — service worker (офлайн-режим)
// Версия кэша совпадает с версией приложения: при её смене старый кэш удаляется.
const CACHE_NAME = 'teatimer-v1.3.1';
const SOUND_CACHE = 'teatimer-sounds-v1';

// Относительные пути: абсолютные "/..." дают 404 (и ломают всю установку, ведь
// cache.addAll — «всё или ничего»), если приложение лежит не в корне домена.
const ASSETS = [
  './',
  './index.html',
  './styles.css',
  './app.js',
  './teas.json',
  './manifest.json',
  './assets/TeaTimer.png',
  './assets/TeaTimer-l.png',
  './assets/favicon.ico',
  './assets/icons/favicon-32.png',
  './assets/icons/icon-192.png',
  './assets/icons/icon-512.png',
  './assets/icons/maskable-192.png',
  './assets/icons/maskable-512.png',
  './assets/icons/apple-touch-icon.png'
];

const SOUNDS = [
  './assets/sounds/Гонг.wav',
  './assets/sounds/Колокольчик.wav',
  './assets/sounds/Мягкий звон.wav'
];

self.addEventListener('install', (e) => {
  e.waitUntil(
    Promise.all([
      caches.open(CACHE_NAME).then(cache => cache.addAll(ASSETS.map(u => new Request(u, { cache: 'reload' })))),
      // Звуки кэшируем отдельно и «мягко»: их отсутствие не должно ломать установку
      caches.open(SOUND_CACHE).then(cache => Promise.allSettled(SOUNDS.map(url => cache.add(url))))
    ])
  );
  self.skipWaiting();
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then(keys =>
      Promise.all(keys.filter(k => k !== CACHE_NAME && k !== SOUND_CACHE).map(k => caches.delete(k)))
    )
  );
  self.clients.claim();
});

// Код и данные приложения (страница, js, css, json, manifest) — сначала сеть, кэш только офлайн:
// так обновление доезжает сразу, даже если старая версия уже лежит в кэше.
// Картинки, звуки и шрифты — сначала кэш (они почти не меняются).
const NETWORK_FIRST = /\.(?:html|js|css|json|webmanifest)$/i;

function putInCache(req, res, isSound) {
  if (res && (res.status === 200 || res.type === 'opaque')) {
    const clone = res.clone();
    caches.open(isSound ? SOUND_CACHE : CACHE_NAME).then(cache => cache.put(req, clone));
  }
  return res;
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || !req.url.startsWith('http')) return;
  const url = decodeURIComponent(req.url);
  const isSound = SOUNDS.some(s => url.includes(s.slice(2)));
  const sameOrigin = new URL(req.url).origin === self.location.origin;
  const path = new URL(req.url).pathname;
  const networkFirst = sameOrigin && (req.mode === 'navigate' || path.endsWith('/') || NETWORK_FIRST.test(path));

  if (networkFirst) {
    e.respondWith(
      fetch(req, { cache: 'no-cache' }).then(res => putInCache(req, res, false)).catch(() =>
        caches.match(req, { ignoreSearch: req.mode === 'navigate' }).then(cached =>
          cached || (req.mode === 'navigate' ? caches.match('./index.html') : new Response('', { status: 504, statusText: 'offline' }))
        )
      )
    );
    return;
  }

  e.respondWith(
    caches.match(req).then(cached => {
      if (cached) return cached;
      // status 0 — «непрозрачные» ответы (Google Fonts без crossorigin): тоже кэшируем,
      // иначе шрифты пропадут офлайн.
      return fetch(req).then(res => putInCache(req, res, isSound))
        .catch(() => new Response('', { status: 504, statusText: 'offline' }));
    })
  );
});

// Тап по уведомлению «Пролив готов» — возвращаем пользователя в приложение
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
      for (const c of list) { if ('focus' in c) return c.focus(); }
      return self.clients.openWindow('./');
    })
  );
});
