// v14.99: 🔴 LIVE 생중계 — 홈페이지 맨 위 16:9 생중계 창 + 자동 OFF 안전장치(타이머 · 유튜브 종료 감지)
//
//  · 설정 키(settings 테이블 그대로 — 스키마 변경 없음)
//      live_enabled          '0' | '1'                  (기본 '0' = 꺼짐 — 배포 직후 OFF)
//      live_url              유튜브 라이브 주소          (@handle/live · watch?v=… · youtu.be/… · live/… · channel/UC…/live)
//      live_title            방송 제목 1줄               (비우면 '현장 생중계')
//      live_started_at       ON 누른 순간의 ISO 시각      (서버가 기록)
//      live_auto_off_hours   '1' | '2' | '3' | '0'      ('0' = 타이머 사용 안 함 · 기본 '2')
//      live_channel_id       유튜브 채널 ID(UC…)          (@handle/live → embed/live_stream?channel=… 변환용)
//
//  · isLiveActive(settings): live_enabled==='1' AND 주소 유효 AND (타이머 '0' OR now < 시작+시간)
//      → 시간이 지나면 크론 없이도 홈에서 즉시 사라진다(HTML 0바이트).
//  · auto_hide_when_ended: live_enabled==='1' 일 때만 유튜브에 ‘아직 방송 중인지’를 확인한다(꺼져 있으면 요청 0건 · 평상시 0ms).
//      · 60초 인메모리 캐시 · 비동기 · 2초 타임아웃 — 홈 렌더/상태 API 를 절대 막지 않는다.
//      · ‘종료’가 명확히 확인될 때만(isLiveNow:false · status OK + endTimestamp) live_enabled='0' 으로 내린다.
//      · 확인 실패(네트워크·차단·불명확)는 ‘알 수 없음’ → 아무것도 바꾸지 않고 기존 auto_off_hours 기준을 유지한다(거짓 종료 금지).

import { setSetting } from './db.mjs';
import { clearHomeCache } from './home-cache.mjs';

export const LIVE_DEFAULT_AUTO_OFF_HOURS = '2';
export const LIVE_AUTO_OFF_HOURS = ['1', '2', '3', '0']; // '0' = 타이머 사용 안 함
export const LIVE_DEFAULT_TITLE = '현장 생중계';

// 유튜브 종료 감지 — 인메모리 캐시 60초 · 네트워크 타임아웃 2초 · ON 직후 유예 60초(방송이 막 시작한 순간의 오판 방지)
export const LIVE_PROBE_TTL_MS = 60_000;
export const LIVE_PROBE_TIMEOUT_MS = 2_000;
export const LIVE_PROBE_GRACE_MS = 60_000;

const YT_HOSTS = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com', 'youtu.be']);
const VIDEO_ID_RE = /^[A-Za-z0-9_-]{11}$/;
const CHANNEL_ID_RE = /^UC[A-Za-z0-9_-]{20,30}$/;
const HANDLE_RE = /^[A-Za-z0-9_.-]{2,60}$/;
const KST_OFFSET_MS = 9 * 3600 * 1000;

function pad2(n) { return String(n).padStart(2, '0'); }

/** KST ‘HH:MM’ — 자동 종료 시각 표시용 */
export function fmtKstHm(ms) {
  if (!Number.isFinite(ms)) return '';
  const d = new Date(ms + KST_OFFSET_MS);
  return `${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}`;
}

export function normalizeLiveAutoOffHours(v) {
  const s = String(v ?? '').trim();
  return LIVE_AUTO_OFF_HOURS.includes(s) ? s : LIVE_DEFAULT_AUTO_OFF_HOURS;
}

export function normalizeLiveChannelId(v) {
  const s = String(v ?? '').trim();
  return CHANNEL_ID_RE.test(s) ? s : '';
}

// v15.16: 🔴 LIVE ON AIR — 방송 중 살아 움직이는 표시(파동 링 + 전파 물결 SVG).
//  · 홈 독자용 LIVE 배너/슬림 띠 + 관리자 LIVE ON 상태가 같은 아이콘을 쓴다.
//  · 순수 장식(aria-hidden) · CSS transform/opacity 애니메이션만 사용(GPU) · prefers-reduced-motion 에서 정지.
// v15.17: 점 중복 제거 — 파동 링(live-wave-ring 2겹)을 전파 물결 SVG 가운데 점(live-wave-core)과 같은 중심에 두어
//          ‘점 + 링 + 아크’가 한 세트(아이콘 1개)로 보이게 한다. 별도 빨간 도트(.live-dot)와 앞의 🔴 이모지는 쓰지 않는다.
/** 방송 전파(와이파이) 물결 아이콘 — 가운데 점(여기서 파동 링 2겹이 퍼져 나감) + 좌우 아크 3겹(안쪽→바깥쪽 순서로 밝아졌다 흐려짐, CSS @keyframes live-wave) */
export function liveWavesSvg(extraClass = '') {
  const cls = extraClass ? `live-waves ${extraClass}` : 'live-waves';
  return `<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><circle class="live-wave-ring live-wave-ring-1" cx="12" cy="12" r="2.6"></circle><circle class="live-wave-ring live-wave-ring-2" cx="12" cy="12" r="2.6"></circle><circle class="live-wave-core" cx="12" cy="12" r="2.6"></circle><path class="live-wave live-wave-1" d="M8.4 8.4a5.1 5.1 0 0 0 0 7.2M15.6 8.4a5.1 5.1 0 0 1 0 7.2"></path><path class="live-wave live-wave-2" d="M5.5 5.5a9.2 9.2 0 0 0 0 13M18.5 5.5a9.2 9.2 0 0 1 0 13"></path><path class="live-wave live-wave-3" d="M2.6 2.6a13.3 13.3 0 0 0 0 18.8M21.4 2.6a13.3 13.3 0 0 1 0 18.8"></path></svg>`;
}

/** 방송 제목 — 1줄로 정리(줄바꿈 제거) · 최대 60자 · 비우면 '현장 생중계' */
export function liveTitleOf(settings) {
  const t = String((settings && settings.live_title) || '').replace(/[\r\n\t]+/g, ' ').replace(/\s{2,}/g, ' ').trim().slice(0, 60);
  return t || LIVE_DEFAULT_TITLE;
}

/**
 * 유튜브 라이브 주소 정규화 — 아래만 안전 허용하고 나머지(다른 호스트 · javascript: · data: · 조작된 ID)는 모두 거부한다.
 *   · https://www.youtube.com/@handle/live  (→ /@handle 도 같은 뜻으로 받아 /live 로 정규화)
 *   · https://www.youtube.com/channel/UC…/live
 *   · https://www.youtube.com/watch?v=VIDEOID
 *   · https://youtu.be/VIDEOID
 *   · https://www.youtube.com/live/VIDEOID   ·  /embed/VIDEOID
 */
export function parseLiveUrl(raw) {
  const out = { ok: false, input: String(raw ?? '').trim(), kind: '', videoId: '', handle: '', channelId: '', watchUrl: '', embedUrl: '' };
  const input = out.input;
  if (!input || input.length > 300) return out;
  let u;
  try { u = new URL(input); } catch { return out; }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return out;
  const host = String(u.hostname || '').toLowerCase();
  if (!YT_HOSTS.has(host)) return out;
  let seg = [];
  try {
    seg = u.pathname.split('/').filter(Boolean).map((x) => decodeURIComponent(x));
  } catch { return out; }

  const videoHit = (id) => {
    if (!VIDEO_ID_RE.test(String(id || ''))) return out;
    return { ...out, ok: true, kind: 'video', videoId: String(id), watchUrl: `https://www.youtube.com/watch?v=${id}`, embedUrl: `https://www.youtube.com/embed/${id}` };
  };

  if (host === 'youtu.be') {
    if (seg.length < 1) return out;
    return videoHit(seg[0]);
  }
  if (!seg.length) return out;
  const head = seg[0];
  if (head === 'watch') return videoHit(u.searchParams.get('v'));
  if (head === 'live' || head === 'embed') {
    if (!seg[1]) return out;
    return videoHit(seg[1]);
  }
  if (head.startsWith('@')) {
    const handle = head.slice(1);
    if (!HANDLE_RE.test(handle)) return out;
    // /@handle/live 만 허용(/@handle 도 같은 뜻으로 받아 준다) — /@handle/videos·/shorts 등은 거부
    if (seg[1] && seg[1] !== 'live') return out;
    return { ...out, ok: true, kind: 'handle', handle, watchUrl: `https://www.youtube.com/@${handle}/live` };
  }
  if (head === 'channel') {
    const cid = String(seg[1] || '');
    if (!CHANNEL_ID_RE.test(cid)) return out;
    if (seg[2] && seg[2] !== 'live') return out;
    return { ...out, ok: true, kind: 'channel', channelId: cid, watchUrl: `https://www.youtube.com/channel/${cid}/live` };
  }
  return out;
}

/** 이 사이트가 임베드에 쓸 채널 ID — URL 이 channel 형식이면 URL 의 ID, 아니면 설정 live_channel_id */
export function liveChannelIdOf(settings) {
  const p = parseLiveUrl(settings && settings.live_url);
  if (p.ok && p.kind === 'channel') return p.channelId;
  return normalizeLiveChannelId(settings && settings.live_channel_id);
}

/** 임베드 주소 — 개별 영상은 embed/ID, @handle·channel 은 embed/live_stream?channel=CHANNEL_ID */
export function liveEmbedUrl(settings) {
  const p = parseLiveUrl(settings && settings.live_url);
  if (!p.ok) return '';
  if (p.kind === 'video') return p.embedUrl;
  const cid = liveChannelIdOf(settings);
  return cid ? `https://www.youtube.com/embed/live_stream?channel=${cid}` : '';
}

export function liveStartedAtMs(settings) {
  const s = String((settings && settings.live_started_at) || '').trim();
  if (!s) return null;
  const t = Date.parse(s);
  return Number.isFinite(t) ? t : null;
}

/** 자동 종료 시각(ms) — 타이머 '0' 이거나 시작 시각이 없으면 null */
export function liveAutoOffAtMs(settings) {
  const hrs = normalizeLiveAutoOffHours(settings && settings.live_auto_off_hours);
  if (hrs === '0') return null;
  const start = liveStartedAtMs(settings);
  if (start == null) return null;
  return start + Number(hrs) * 3600 * 1000;
}

/**
 * 지금 홈에 생중계 창을 띄워야 하는가 —
 *   live_enabled === '1' AND 주소 유효 AND (타이머 '0' OR 시작 + 시간 > now)
 */
export function isLiveActive(settings, nowMs = Date.now()) {
  const s = settings || {};
  if (String(s.live_enabled || '') !== '1') return false;
  const p = parseLiveUrl(s.live_url);
  if (!p.ok) return false;
  const hrs = normalizeLiveAutoOffHours(s.live_auto_off_hours);
  if (hrs === '0') return true;
  const start = liveStartedAtMs(s);
  if (start == null) return false; // 시작 시각 없이 켜져 있으면 안전하게 숨김(타이머를 믿을 수 없음)
  return nowMs < start + Number(hrs) * 3600 * 1000;
}

/** 홈 카드·상태 API 가 쓰는 현재 생중계 정보 — 꺼짐/만료면 null */
export function liveView(settings, nowMs = Date.now()) {
  if (!isLiveActive(settings, nowMs)) return null;
  const p = parseLiveUrl(settings.live_url);
  const autoOffAt = liveAutoOffAtMs(settings);
  const startedAt = liveStartedAtMs(settings);
  return {
    title: liveTitleOf(settings),
    kind: p.kind,
    watchUrl: p.watchUrl,
    embedUrl: liveEmbedUrl(settings),
    startedAt: startedAt != null ? new Date(startedAt).toISOString() : '',
    autoOffAt: autoOffAt != null ? new Date(autoOffAt).toISOString() : '',
    autoOffLabel: autoOffAt != null ? fmtKstHm(autoOffAt) : '',
  };
}

/** 홈 캐시 TTL 보정 — 생중계 중이면 자동 종료 시각에 맞춰 캐시가 먼저 만료되게(최대 60초, 0 = 기본 TTL) */
export function liveHomeCacheTtlMs(settings, nowMs = Date.now()) {
  if (!isLiveActive(settings, nowMs)) return 0;
  const autoOffAt = liveAutoOffAtMs(settings);
  if (autoOffAt == null) return 0;
  const left = autoOffAt - nowMs;
  if (!(left > 0)) return 0;
  return Math.max(1000, Math.min(LIVE_PROBE_TTL_MS, left));
}

/* ------------------------------ 유튜브 라이브 종료 감지 ------------------------------ */

function liveProbeBase() {
  const b = String(process.env.ONJO_LIVE_PROBE_BASE || '').trim().replace(/\/+$/, '');
  return /^https?:\/\//i.test(b) ? b : 'https://www.youtube.com';
}

function extractLiveVideoId(html) {
  const s = String(html || '');
  const m = /"videoDetails":\{"videoId":"([A-Za-z0-9_-]{11})"/.exec(s)
    || /<meta itemprop="videoId" content="([A-Za-z0-9_-]{11})">/.exec(s)
    || /<link rel="canonical" href="https:\/\/www\.youtube\.com\/watch\?v=([A-Za-z0-9_-]{11})/.exec(s)
    || /"canonicalBaseUrl":"\/watch\?v=([A-Za-z0-9_-]{11})"/.exec(s);
  return m ? m[1] : '';
}

/**
 * 유튜브 응답 HTML 에서 생중계 상태를 판정한다.
 *   live    ← "isLiveNow":true 또는 "isLive":true
 *   ended   ← "isLiveNow":false  또는  "status":"OK" + "endTimestamp"
 *   unknown ← 그 밖(채널 홈으로 넘어간 경우 등) — 아무것도 바꾸지 않는다
 */
export function parseLiveProbe(html) {
  const s = typeof html === 'string' ? html : '';
  if (!s) return { state: 'unknown', videoId: '' };
  const videoId = extractLiveVideoId(s);
  if (/"isLiveNow"\s*:\s*true\b/.test(s) || /"isLive"\s*:\s*true\b/.test(s)) return { state: 'live', videoId };
  if (/"isLiveNow"\s*:\s*false\b/.test(s)) return { state: 'ended', videoId };
  if (/"endTimestamp"\s*:\s*"[^"]+"/.test(s) && /"status"\s*:\s*"OK"/.test(s)) return { state: 'ended', videoId };
  return { state: 'unknown', videoId };
}

/** 상태 확인용 URL — 직전에 확인된 라이브 영상 ID 가 있으면 그 영상 페이지를, 없으면 채널 /live 를 본다 */
export function liveProbeUrl(settings, videoIdHint = '') {
  const base = liveProbeBase();
  const hint = VIDEO_ID_RE.test(String(videoIdHint || '')) ? String(videoIdHint) : '';
  if (hint) return `${base}/watch?v=${hint}`;
  const p = parseLiveUrl(settings && settings.live_url);
  if (!p.ok) return '';
  if (p.kind === 'video') return `${base}/watch?v=${p.videoId}`;
  if (p.kind === 'channel') return `${base}/channel/${p.channelId}/live`;
  const cid = normalizeLiveChannelId(settings && settings.live_channel_id);
  return cid ? `${base}/channel/${cid}/live` : `${base}/@${p.handle}/live`;
}

function withTimeout(promise, ms) {
  return new Promise((resolve) => {
    let done = false;
    const t = setTimeout(() => { if (!done) { done = true; resolve(undefined); } }, ms);
    Promise.resolve(promise).then(
      (v) => { if (!done) { done = true; clearTimeout(t); resolve(v); } },
      () => { if (!done) { done = true; clearTimeout(t); resolve(null); } },
    );
  });
}

/** 유튜브 라이브 페이지를 한 번 가볍게 확인한다(2초 타임아웃 · 실패는 unknown) */
export async function probeLiveEnded({ settings, fetchImpl = globalThis.fetch, timeoutMs = LIVE_PROBE_TIMEOUT_MS, videoIdHint = '' } = {}) {
  const url = liveProbeUrl(settings, videoIdHint);
  if (!url) return { state: 'invalid', videoId: '', url: '' };
  if (typeof fetchImpl !== 'function') return { state: 'unknown', videoId: '', url };
  let ac = null;
  try { ac = new AbortController(); } catch { ac = null; }
  let res = null;
  try {
    res = await withTimeout(fetchImpl(url, {
      redirect: 'follow',
      signal: ac ? ac.signal : undefined,
      cache: 'no-store',
      headers: {
        'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36',
        'accept-language': 'ko-KR,ko;q=0.9,en;q=0.8',
        accept: 'text/html,application/xhtml+xml',
      },
    }), timeoutMs);
  } catch {
    if (ac) { try { ac.abort(); } catch { /* ignore */ } }
    return { state: 'unknown', videoId: '', url };
  }
  if (!res || !res.ok) return { state: 'unknown', videoId: '', url, status: res ? res.status : 0 };
  let html = '';
  try { html = await withTimeout(res.text(), timeoutMs); } catch { html = ''; }
  if (ac) { try { ac.abort(); } catch { /* ignore */ } }
  if (typeof html !== 'string' || !html) return { state: 'unknown', videoId: '', url, status: res.status };
  const parsed = parseLiveProbe(html);
  let videoId = parsed.videoId;
  if (!videoId) {
    const finalUrl = String(res.url || '');
    const m = /[?&]v=([A-Za-z0-9_-]{11})/.exec(finalUrl) || /\/live\/([A-Za-z0-9_-]{11})/.exec(finalUrl);
    if (m) videoId = m[1];
  }
  return { state: parsed.state, videoId, url, status: res.status };
}

/** @handle 페이지에서 채널 ID(UC…)를 확인한다(저장 시 2.5초 타임아웃 · 실패하면 빈 문자열) */
export async function resolveChannelIdFromHandle(handle, { fetchImpl = globalThis.fetch, timeoutMs = 2500 } = {}) {
  const h = String(handle || '').trim();
  if (!HANDLE_RE.test(h) || typeof fetchImpl !== 'function') return '';
  const url = `${liveProbeBase()}/@${encodeURIComponent(h)}`;
  let ac = null;
  try { ac = new AbortController(); } catch { ac = null; }
  try {
    const res = await withTimeout(fetchImpl(url, {
      redirect: 'follow', signal: ac ? ac.signal : undefined, cache: 'no-store',
      headers: { 'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36', 'accept-language': 'ko-KR,ko;q=0.9' },
    }), timeoutMs);
    if (!res || !res.ok) return '';
    const html = await withTimeout(res.text(), timeoutMs);
    if (ac) { try { ac.abort(); } catch { /* ignore */ } }
    const s = typeof html === 'string' ? html : '';
    const m = /"externalId":"(UC[A-Za-z0-9_-]{20,30})"/.exec(s) || /"channelId":"(UC[A-Za-z0-9_-]{20,30})"/.exec(s);
    return m ? m[1] : '';
  } catch {
    if (ac) { try { ac.abort(); } catch { /* ignore */ } }
    return '';
  }
}

/* ------------------------------ 자동 OFF (종료 감지) 상태 머신 ------------------------------ */

// tenantSlug → { checkedAt, state:'live'|'ended'|'unknown'|'', videoId, pending, promise }
const probeState = new Map();

function stateKey(tenantSlug) { return String(tenantSlug || 'default'); }

export function resetLiveProbeState(tenantSlug) {
  if (tenantSlug == null) probeState.clear();
  else probeState.delete(stateKey(tenantSlug));
}

export function liveProbeState(tenantSlug) {
  const st = probeState.get(stateKey(tenantSlug));
  if (!st) return null;
  return { checkedAt: st.checkedAt, state: st.state, videoId: st.videoId, pending: !!st.pending };
}

/**
 * 생중계 종료 감지 — 동기 함수(절대 기다리지 않는다). 반환 { triggered, reason?, promise? }.
 *   · live_enabled !== '1' → 즉시 반환(유튜브 요청 0건)
 *   · 타이머 만료/시작 직후 유예(60초)/캐시(60초)/이미 확인 중 → 요청하지 않음
 *   · ‘종료’가 확인되면 live_enabled='0' 으로 내리고 홈 캐시를 비운다(그 사이 다시 ON 한 게 아니면).
 */
export function triggerLiveEndedCheck({ db, settings, tenantSlug = '', now = Date.now(), fetchImpl = globalThis.fetch, timeoutMs = LIVE_PROBE_TIMEOUT_MS } = {}) {
  const s = settings || {};
  if (String(s.live_enabled || '') !== '1') return { triggered: false, reason: 'off' };
  if (!isLiveActive(s, now)) return { triggered: false, reason: 'inactive' };
  const start = liveStartedAtMs(s);
  if (start != null && now - start < LIVE_PROBE_GRACE_MS) return { triggered: false, reason: 'grace' };
  if (!db) return { triggered: false, reason: 'no-db' };
  const key = stateKey(tenantSlug);
  let st = probeState.get(key);
  if (!st) { st = { checkedAt: 0, state: '', videoId: '', pending: false, promise: null }; probeState.set(key, st); }
  if (st.pending) return { triggered: false, reason: 'pending' };
  if (st.checkedAt && now - st.checkedAt < LIVE_PROBE_TTL_MS) return { triggered: false, reason: 'cached', state: st.state };
  st.pending = true;
  const startedIso = String(s.live_started_at || '');
  const hint = st.videoId || '';
  const p = probeLiveEnded({ settings: s, fetchImpl, timeoutMs, videoIdHint: hint }).then((r) => {
    st.checkedAt = Date.now();
    st.state = r && r.state ? r.state : 'unknown';
    if (st.state === 'live') st.videoId = (r && r.videoId) || st.videoId || '';
    else if (st.state === 'ended') st.videoId = '';
    if (st.state === 'ended') {
      try {
        const rows = db.prepare("SELECT key, value FROM settings WHERE key IN ('live_enabled','live_started_at')").all();
        const m = {};
        for (const row of rows) m[row.key] = row.value;
        // 그 사이에 OFF 했거나 다시 ON(새 시작 시각)했으면 건드리지 않는다.
        if (String(m.live_enabled || '') === '1' && String(m.live_started_at || '') === startedIso) {
          setSetting(db, 'live_enabled', '0');
          try { clearHomeCache(tenantSlug); } catch { /* ignore */ }
        }
      } catch { /* ignore */ }
    }
    return r;
  }).catch(() => null).finally(() => { st.pending = false; st.promise = null; });
  st.promise = p;
  return { triggered: true, promise: p };
}
