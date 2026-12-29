// v14.40 PWA(웹앱) 단위 테스트 — 매니페스트 · 서비스 워커 · 앱 아이콘 정적 자산
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pwaManifest, pwaShortName, pwaServiceWorkerSource, pwaIcon, PWA_CACHE, PWA_VERSION } from '../src/pwa.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const pub = path.join(here, '..', 'src', 'public');

// 1) 매니페스트 — 사이트 설정에서 동적 생성
const m = pwaManifest({ site_name: '굿뉴스365', brand_color: '#1E3A8A', tagline: '바른시각 곧은소리' });
assert.equal(m.name, '굿뉴스365');
assert.equal(m.short_name, '굿뉴스365');
assert.equal(m.start_url, '/?source=pwa');
assert.equal(m.display, 'standalone');
assert.equal(m.background_color, '#ffffff');
assert.equal(m.theme_color, '#1E3A8A');
assert.equal(m.scope, '/');
assert.ok(m.description.includes('바른시각'));
assert.deepEqual(m.icons.map((i) => i.sizes), ['192x192', '512x512', '512x512']);
assert.ok(m.icons.some((i) => i.purpose === 'maskable' && i.sizes === '512x512'));
assert.ok(m.icons.every((i) => i.type === 'image/png' && i.src.startsWith('/pwa-icon/')));
assert.ok(Array.isArray(m.shortcuts) && m.shortcuts.length >= 2);

// 시사픽 등 다른 언론사 설정도 그대로 반영
const m2 = pwaManifest({ site_name: '시사픽', brand_color: '#E81828' });
assert.equal(m2.name, '시사픽');
assert.equal(m2.theme_color, '#E81828');
// 주조색이 비정상이면 기본색
assert.equal(pwaManifest({ site_name: '테스트', brand_color: 'red' }).theme_color, '#1E3A8A');
// short_name 은 별도 설정이 없으면 제호 8자 이내
assert.equal(pwaShortName({ site_name: '온조데일리' }), '온조데일리');
assert.equal(pwaShortName({ site_name: '대한민국아주긴언론사이름입니다' }).length <= 8, true);
assert.equal(pwaShortName({ site_name: 'X', site_short_name: '숏네임' }), '숏네임');

// 2) 서비스 워커 — Network-First · 관리자/API 절대 캐시 금지
const sw = pwaServiceWorkerSource({ site_name: '굿뉴스365', brand_color: '#1E3A8A' });
assert.ok(sw.includes(JSON.stringify(PWA_CACHE)));
assert.ok(sw.includes(`/assets/pwa.css?v=${PWA_VERSION}`));
assert.ok(sw.includes(`/assets/pwa.js?v=${PWA_VERSION}`));
assert.ok(sw.includes("p.startsWith('/admin/')"));
assert.ok(sw.includes("p.startsWith('/api/')"));
assert.ok(sw.includes('OFFLINE_HTML'));
assert.ok(sw.includes('굿뉴스365'));
// 관리자·API·캡차 가드는 정적 자산 분기보다 먼저 return 된다
assert.ok(sw.indexOf("p.startsWith('/api/')") < sw.indexOf('const isStatic'));
assert.ok(!/cache\.put\([^)]*admin/.test(sw));

// 3) 앱 아이콘 파일 — 192·512·maskable·apple-touch 가 실제로 있고 PNG 규격
function pngSize(file) {
  const b = fs.readFileSync(file);
  assert.equal(b.slice(1, 4).toString('ascii'), 'PNG', `${file} is PNG`);
  return [b.readUInt32BE(16), b.readUInt32BE(20)];
}
assert.deepEqual(pngSize(path.join(pub, 'pwa', 'icon-192.png')), [192, 192]);
assert.deepEqual(pngSize(path.join(pub, 'pwa', 'icon-512.png')), [512, 512]);
assert.deepEqual(pngSize(path.join(pub, 'pwa', 'icon-maskable-512.png')), [512, 512]);
assert.deepEqual(pngSize(path.join(pub, 'pwa', 'apple-touch-icon.png')), [180, 180]);

// 4) pwaIcon 핸들러 — 알 수 없는 이름은 404, 정상 이름은 200
function fakeRes() {
  return { status: 0, headers: {}, body: null, writableEnded: false, writeHead(s, h) { this.status = s; this.headers = h; }, end(b) { this.body = b; this.writableEnded = true; } };
}
let r = fakeRes(); pwaIcon({}, r, '192.png');
assert.equal(r.status, 200);
assert.equal(r.headers['Content-Type'], 'image/png');
let r404 = fakeRes(); pwaIcon({}, r404, '../secret.png');
assert.equal(r404.status, 404);

// 5) 레이아웃 — 독자 페이지 <head> 와 푸터에 PWA 연결이 들어간다
const layout = fs.readFileSync(path.join(here, '..', 'src', 'views', 'layout.mjs'), 'utf8');
assert.ok(layout.includes('<link rel="manifest" href="/manifest.webmanifest">'));
assert.ok(layout.includes('rel="apple-touch-icon" href="/pwa-icon/apple-touch-icon.png?v=2"'));
assert.ok(layout.includes('/assets/pwa.css?v=1'));
assert.ok(layout.includes('/assets/pwa.js?v=1'));
assert.ok(layout.includes('footer-pwa-install'));
// 서버 라우트
const server = fs.readFileSync(path.join(here, '..', 'server.mjs'), 'utf8');
assert.ok(server.includes("decoded === '/manifest.webmanifest'"));
assert.ok(server.includes("decoded === '/sw.js'"));
assert.ok(server.includes('pwa-icon'));

console.log('PASS PWA manifest / service worker / icons / layout wiring');
