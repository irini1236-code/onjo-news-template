// PWA(웹앱) 지원 — 동적 매니페스트 · 경량 서비스 워커 · 앱 아이콘.
//   /manifest.webmanifest  → 사이트 설정(제호·주조색·태그라인)으로 매니페스트 자동 생성
//   /sw.js                 → Network-First 서비스 워커(관리자·API 는 절대 캐시하지 않음)
//   /pwa-icon/*.png        → 언론사 심벌 기반 192·512·maskable·apple-touch 아이콘
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { send } from './http.mjs';

const PUBLIC_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), 'public');
const ICON_DIR = path.join(PUBLIC_DIR, 'pwa');

// v14.40: PWA 자산 버전(서비스 워커 캐시 이름·precache 쿼리와 함께 맞춘다)
export const PWA_VERSION = '1';
export const PWA_CACHE = `onjo-pwa-v${PWA_VERSION}`;

const ICON_MAP = {
  '192.png': 'icon-192.png',
  '512.png': 'icon-512.png',
  'maskable-512.png': 'icon-maskable-512.png',
  'apple-touch-icon.png': 'apple-touch-icon.png',
};

function siteNameOf(settings) {
  return String((settings && settings.site_name) || '뉴스').trim() || '뉴스';
}

/** 매니페스트 short_name — 별도 설정이 없으면 제호를 8자 안으로 줄여 쓴다. */
export function pwaShortName(settings) {
  const explicit = String((settings && (settings.site_short_name || settings.short_name)) || '').trim();
  if (explicit) return explicit.slice(0, 12);
  const name = siteNameOf(settings);
  return Array.from(name).slice(0, 8).join('');
}

/** 사이트 설정으로 만든 Web App Manifest 객체. */
export function pwaManifest(settings) {
  const s = settings || {};
  const siteName = siteNameOf(s);
  const theme = /^#[0-9A-Fa-f]{3,8}$/.test(String(s.brand_color || '')) ? String(s.brand_color) : '#1E3A8A';
  const desc = String(s.tagline || '').trim() || `${siteName} 최신 뉴스`;
  const icon = (src, sizes, purpose) => ({ src, sizes, type: 'image/png', purpose });
  const obj = {
    id: '/?source=pwa',
    name: siteName,
    short_name: pwaShortName(s),
    description: desc,
    lang: 'ko',
    dir: 'ltr',
    start_url: '/?source=pwa',
    scope: '/',
    display: 'standalone',
    display_override: ['standalone', 'minimal-ui'],
    orientation: 'any',
    background_color: '#ffffff',
    theme_color: theme,
    icons: [
      icon('/pwa-icon/192.png?v=2', '192x192', 'any'),
      icon('/pwa-icon/512.png?v=2', '512x512', 'any'),
      icon('/pwa-icon/maskable-512.png?v=2', '512x512', 'maskable'),
    ],
    shortcuts: [
      { name: '최신뉴스', short_name: '뉴스', url: '/articles', icons: [icon('/pwa-icon/192.png?v=2', '192x192', 'any')] },
      { name: '영상', short_name: '영상', url: '/videos', icons: [icon('/pwa-icon/192.png?v=2', '192x192', 'any')] },
      { name: '기사제보', short_name: '제보', url: '/report', icons: [icon('/pwa-icon/192.png?v=2', '192x192', 'any')] },
    ],
    prefer_related_applications: false,
  };
  // 사이트별 커스텀 앱 아이콘(선택) — 설정 pwa_icon_url 에 512 PNG 주소가 있으면 함께 노출
  const custom = String(s.pwa_icon_url || '').trim();
  if (/^https?:\/\/[^\s]+$/i.test(custom) || /^\/assets\/[A-Za-z0-9_\-./]+\.(?:png|webp)$/i.test(custom)) {
    obj.icons.push({ src: custom, sizes: '512x512', type: 'image/png', purpose: 'any' });
  }
  return obj;
}

/** GET /manifest.webmanifest */
export function manifest(ctx, res) {
  const body = JSON.stringify(pwaManifest(ctx.settings), null, 2);
  send(res, 200, body, {
    'Content-Type': 'application/manifest+json; charset=utf-8',
    'Cache-Control': 'public, max-age=300',
  });
}

/** 서비스 워커 소스 — 사이트 제호·주조색을 오프라인 안내 화면에 넣는다. */
export function pwaServiceWorkerSource(settings) {
  const siteName = siteNameOf(settings);
  const theme = /^#[0-9A-Fa-f]{3,8}$/.test(String((settings && settings.brand_color) || '')) ? settings.brand_color : '#1E3A8A';
  const off = `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="theme-color" content="${theme}"><title>오프라인 · ${siteName.replace(/[<>&"]/g, '')}</title><style>body{margin:0;font-family:'Noto Sans KR',system-ui,sans-serif;background:#f7f8fb;color:#1f2937;display:flex;align-items:center;justify-content:center;min-height:100vh;text-align:center;padding:24px}main{max-width:340px}h1{font-size:20px;margin:0 0 10px}p{font-size:15px;line-height:1.6;color:#4b5563;margin:0 0 20px}button{background:${theme};color:#fff;border:0;border-radius:999px;padding:12px 24px;font-size:15px;font-weight:700;cursor:pointer}</style></head><body><main><h1>${siteName.replace(/[<>&"]/g, '')}</h1><p>지금 인터넷에 연결되어 있지 않아요.<br>연결을 확인한 뒤 다시 열어 주세요.</p><button type="button" onclick="location.reload()">다시 시도</button></main></body></html>`;
  return `/* ${siteName} — 서비스 워커 (온조 PWA v${PWA_VERSION})
 * 네트워크 우선(Network-First): 뉴스·관리자 화면은 항상 최신으로 열고,
 * 정적 자산만 캐시하며 /api/* 와 /admin/* 은 절대 캐시하지 않는다. */
const CACHE = ${JSON.stringify(PWA_CACHE)};
const PRECACHE = [
  '/assets/pwa.css?v=${PWA_VERSION}',
  '/assets/pwa.js?v=${PWA_VERSION}',
  '/pwa-icon/192.png?v=2',
  '/pwa-icon/512.png?v=2',
  '/manifest.webmanifest',
];
const OFFLINE_HTML = ${JSON.stringify(off)};

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then((cache) => Promise.all(PRECACHE.map((url) => cache.add(new Request(url, { cache: 'reload' })).catch(() => null))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('onjo-pwa-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  let url;
  try { url = new URL(req.url); } catch (e) { return; }
  if (url.origin !== self.location.origin) return;
  const p = url.pathname;
  // 관리자·API·로그인·업로드 등은 절대 가로채거나 캐시하지 않고 그대로 네트워크로 통과시킨다.
  if (p === '/sw.js' || p === '/admin' || p.startsWith('/admin/') || p.startsWith('/api/') || p.startsWith('/captcha/')) return;

  const isStatic = p.startsWith('/assets/') || p.startsWith('/pwa-icon/') || p === '/manifest.webmanifest' || p === '/favicon.svg' || p === '/favicon.ico';
  if (isStatic) {
    event.respondWith((async () => {
      try {
        const res = await fetch(req);
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((cache) => cache.put(req, copy)).catch(() => null);
        }
        return res;
      } catch (e) {
        const cached = await caches.match(req);
        if (cached) return cached;
        return new Response('', { status: 504, statusText: 'Offline' });
      }
    })());
    return;
  }

  if (req.mode === 'navigate') {
    event.respondWith((async () => {
      try {
        return await fetch(req);
      } catch (e) {
        return new Response(OFFLINE_HTML, { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
      }
    })());
  }
});
`;
}

/** GET /sw.js */
export function serviceWorker(ctx, res) {
  send(res, 200, pwaServiceWorkerSource(ctx.settings), {
    'Content-Type': 'text/javascript; charset=utf-8',
    'Cache-Control': 'no-cache, no-store, must-revalidate',
    'Service-Worker-Allowed': '/',
  });
}

/** GET /pwa-icon/{name}.png */
export function pwaIcon(ctx, res, name) {
  const file = ICON_MAP[String(name || '')];
  if (!file) return send(res, 404, 'Not found', { 'Content-Type': 'text/plain; charset=utf-8' });
  const fp = path.resolve(ICON_DIR, file);
  if (!fp.startsWith(path.resolve(ICON_DIR) + path.sep)) return send(res, 404, 'Not found', { 'Content-Type': 'text/plain; charset=utf-8' });
  try {
    const buf = fs.readFileSync(fp);
    return send(res, 200, buf, { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=86400' });
  } catch {
    return send(res, 404, 'Not found', { 'Content-Type': 'text/plain; charset=utf-8' });
  }
}
