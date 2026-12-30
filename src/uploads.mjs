// Upload storage: validation by magic bytes, saving to tenant uploads dir (or Cloudflare R2 when
// configured), storage usage.
//
// v13: 선택적 Cloudflare R2(S3 호환) 이미지 스토리지 —
//   환경변수 R2_ENDPOINT · R2_BUCKET · R2_ACCESS_KEY_ID · R2_SECRET_ACCESS_KEY · R2_PUBLIC_BASE_URL 이
//   모두 설정돼 있으면 이미지(JPG·PNG·WebP·GIF)를 WebP 로 압축해 R2 버킷(uploads/YYYY/MM/…)에 올리고
//   절대 URL(R2_PUBLIC_BASE_URL/…)을 돌려준다. 하나라도 없으면 기존처럼 로컬 uploads/ 에 저장한다.
//   MP4 영상은 R2 대상이 아니며 항상 로컬 uploads/ 에 저장된다.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { KST_OFFSET_MS, nowIso } from './util.mjs';

// v5: 업로드 이미지(JPG·PNG·WebP)는 선명도를 유지하는 고화질 WebP(quality 85, 최대 가로 1200px, 확대 금지)로
// 자동 변환·압축해 저장한다. GIF(애니메이션 유지)·MP4는 원본 그대로 저장.
// 런타임에 실제로 쓸 수 있는 인코더를 확인한다 — ① sharp(설치돼 있으면) ② python3 + Pillow(현재 환경에 설치됨).
// 둘 다 없거나 변환에 실패하면 원본을 그대로 저장해 업로드가 막히지 않는다.
export const WEBP_QUALITY = 85;
export const WEBP_MAX_WIDTH = 1200;
const WEBP_SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), 'webp_encode.py');
const WEBP_EXTS = ['jpg', 'png', 'webp'];

let webpEncoderChecked = null;
function webpEncoder() {
  if (webpEncoderChecked) return webpEncoderChecked;
  try {
    const r = spawnSync('python3', ['-c', 'from PIL import Image; print("ok")'], { encoding: 'utf8', timeout: 8000 });
    if (r.status === 0 && String(r.stdout || '').includes('ok')) { webpEncoderChecked = 'python3-pil'; return webpEncoderChecked; }
  } catch { /* ignore */ }
  webpEncoderChecked = '';
  return webpEncoderChecked;
}

/**
 * Convert a JPG/PNG/WebP buffer into an optimized WebP buffer (quality 85, max width 1200px).
 * Returns { data, width, height, srcWidth, srcHeight } or null when conversion is unavailable/failed.
 */
export function compressToWebp(data, { quality = WEBP_QUALITY, maxWidth = WEBP_MAX_WIDTH, maxHeight = 0 } = {}) {
  if (webpEncoder() !== 'python3-pil') return null;
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'onjo-webp-'));
  const inPath = path.join(tmpDir, 'in.bin');
  const outPath = path.join(tmpDir, 'out.webp');
  try {
    fs.writeFileSync(inPath, data);
    const r = spawnSync('python3', [WEBP_SCRIPT, inPath, outPath, String(quality), String(maxWidth), String(maxHeight)], { encoding: 'utf8', timeout: 30000 });
    if (r.status !== 0) return null;
    let meta = null;
    try { meta = JSON.parse(String(r.stdout || '').trim().split('\n').pop()); } catch { meta = null; }
    if (!meta || !meta.ok) return null;
    const out = fs.readFileSync(outPath);
    if (!out || out.length < 12) return null;
    if (out.subarray(0, 4).toString('latin1') !== 'RIFF' || out.subarray(8, 12).toString('latin1') !== 'WEBP') return null;
    return { data: out, width: meta.w, height: meta.h, srcWidth: meta.srcW, srcHeight: meta.srcH };
  } catch {
    return null;
  } finally {
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch { /* ignore */ }
  }
}

const EXT_MIME = {
  jpg: 'image/jpeg',
  png: 'image/png',
  gif: 'image/gif',
  webp: 'image/webp',
  mp4: 'video/mp4',
};

export const IMAGE_EXTS = ['jpg', 'png', 'gif', 'webp'];
export const MEDIA_EXTS = ['jpg', 'png', 'gif', 'webp', 'mp4'];

export function extMime(ext) {
  return EXT_MIME[String(ext || '').toLowerCase()] || 'application/octet-stream';
}

/** Detect a binary type from magic bytes. Returns extension or null. */
export function sniffExt(buf) {
  if (!buf || buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return 'png';
  if (buf.subarray(0, 4).toString('latin1') === 'GIF8') return 'gif';
  if (buf.subarray(0, 4).toString('latin1') === 'RIFF' && buf.subarray(8, 12).toString('latin1') === 'WEBP') return 'webp';
  if (buf.length > 12 && buf.subarray(4, 8).toString('latin1') === 'ftyp') return 'mp4';
  return null;
}

export function decodeBase64(input) {
  if (input == null) return null;
  let s = String(input).trim();
  if (!s) return null;
  const m = /^data:([^;,]+)?(;base64)?,(.*)$/s.exec(s);
  if (m) {
    if (!m[2]) return null; // only base64 data URLs are accepted
    s = m[3];
  }
  s = s.replace(/\s+/g, '');
  try { return Buffer.from(s, 'base64'); } catch { return null; }
}

function kstParts(date = new Date()) {
  const d = new Date(date.getTime() + KST_OFFSET_MS);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  return { y, m, yyyymm: `${y}${m}` };
}
function kstFolder(date = new Date()) {
  return kstParts(date).yyyymm;
}

/* ---------------------------------- Cloudflare R2 (S3 호환) ---------------------------------- */

/** 모든 R2 환경변수가 설정돼 있을 때만 설정 객체를 돌려준다(하나라도 없으면 null → 로컬 저장). */
export function r2Config() {
  const endpoint = String(process.env.R2_ENDPOINT || '').trim().replace(/\/+$/, '');
  const bucket = String(process.env.R2_BUCKET || '').trim();
  const accessKeyId = String(process.env.R2_ACCESS_KEY_ID || '').trim();
  const secretAccessKey = String(process.env.R2_SECRET_ACCESS_KEY || '').trim();
  const publicBase = String(process.env.R2_PUBLIC_BASE_URL || '').trim().replace(/\/+$/, '');
  if (!endpoint || !bucket || !accessKeyId || !secretAccessKey || !publicBase) return null;
  // v14.15: R2 object key 접두사 — R2_KEY_PREFIX 환경변수(예: goodnews365)를 키 앞에 붙여 '실제 저장 객체 키'와
  //         '반환 공개 URL'(R2_PUBLIC_BASE_URL/relKey)이 정확히 일치하게 한다(신규 업로드 404 수정).
  //         R2_PUBLIC_BASE_URL 이 https://media.onjo.kr/goodnews365 처럼 경로 접두사를 포함하므로 키도 goodnews365/uploads/... 로 저장.
  const keyPrefix = String(process.env.R2_KEY_PREFIX || '').trim().replace(/^\/+|\/+$/g, '');
  return { endpoint, bucket, accessKeyId, secretAccessKey, publicBase, keyPrefix };
}

function awsEncode(str) {
  return encodeURIComponent(String(str)).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
}
function sha256Hex(buf) { return crypto.createHash('sha256').update(buf).digest('hex'); }
function hmac256(key, data) { return crypto.createHmac('sha256', key).update(data).digest(); }

/**
 * PUT an object into an S3-compatible bucket (Cloudflare R2) signed with AWS Signature Version 4.
 * Uses path-style URLs: {endpoint}/{bucket}/{key} · region 'auto' · service 's3'.
 */
export async function r2PutObject(cfg, key, body, { contentType = 'application/octet-stream', cacheControl = '' } = {}) {
  const resp = await r2SignedFetch(cfg, 'PUT', key, { body, contentType, cacheControl });
  return { url: resp.url, etag: resp.resp.headers.get('etag') || '' };
}

/** v14.43: R2 객체 삭제(DELETE) — 사진방에서 ‘원본 파일도 삭제’를 고른 경우에만 쓴다. */
export async function r2DeleteObject(cfg, key) {
  const { status, resp } = await r2SignedFetch(cfg, 'DELETE', key);
  if (status === 404) return { ok: true, notFound: true };
  return { ok: true, notFound: false };
}

/** SigV4 서명 요청 공통부 — PUT(업로드)과 DELETE(정리)에 같은 서명 방식을 쓴다. */
async function r2SignedFetch(cfg, method, key, { body = null, contentType = '', cacheControl = '' } = {}) {
  const keyPath = String(key).split('/').map(awsEncode).join('/');
  const url = new URL(`${cfg.endpoint}/${awsEncode(cfg.bucket)}/${keyPath}`);
  const payload = body == null ? Buffer.alloc(0) : Buffer.from(body);
  const payloadHash = sha256Hex(payload);
  const amzDate = new Date().toISOString().replace(/[:-]|\.\d{3}/g, ''); // 20261228T071530Z
  const dateStamp = amzDate.slice(0, 8);
  const region = 'auto';
  const service = 's3';
  const signed = {
    host: url.host,
    'x-amz-content-sha256': payloadHash,
    'x-amz-date': amzDate,
  };
  if (contentType) signed['content-type'] = contentType;
  const signedHeaderNames = Object.keys(signed).sort();
  const canonicalHeaders = signedHeaderNames.map((h) => `${h}:${String(signed[h]).trim()}\n`).join('');
  const signedHeaders = signedHeaderNames.join(';');
  const canonicalQuery = [...url.searchParams.entries()]
    .map(([k, v]) => [awsEncode(k), awsEncode(v)])
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([k, v]) => `${k}=${v}`).join('&');
  const canonicalRequest = [method, url.pathname, canonicalQuery, canonicalHeaders, signedHeaders, payloadHash].join('\n');
  const scope = `${dateStamp}/${region}/${service}/aws4_request`;
  const stringToSign = ['AWS4-HMAC-SHA256', amzDate, scope, sha256Hex(canonicalRequest)].join('\n');
  const kDate = hmac256(`AWS4${cfg.secretAccessKey}`, dateStamp);
  const kRegion = hmac256(kDate, region);
  const kService = hmac256(kRegion, service);
  const kSigning = hmac256(kService, 'aws4_request');
  const signature = crypto.createHmac('sha256', kSigning).update(stringToSign).digest('hex');
  const authorization = `AWS4-HMAC-SHA256 Credential=${cfg.accessKeyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;
  const headers = {
    'x-amz-content-sha256': payloadHash,
    'x-amz-date': amzDate,
    Authorization: authorization,
  };
  if (contentType) headers['Content-Type'] = contentType;
  if (cacheControl) headers['Cache-Control'] = cacheControl;
  let resp;
  try {
    resp = await fetch(url, { method, headers, ...(body == null ? {} : { body: payload }), signal: AbortSignal.timeout(20000) });
  } catch (e) {
    throw new Error(`R2 ${method} network error: ${e && e.message ? e.message : e}`);
  }
  if (!resp.ok && !(method === 'DELETE' && resp.status === 404)) {
    const text = await resp.text().catch(() => '');
    throw new Error(`R2 ${method} ${resp.status}: ${text.slice(0, 200)}`);
  }
  return { url: url.toString(), status: resp.status, resp };
}

/* ------------------------- v14.56: 고객사별 경로 분리 · 비공개(등록대기·엠바고) 사진 ------------------------- */

/** 테넌트 슬러그 — R2 키·비공개 폴더 경로에 쓰이므로 안전한 형식만 허용한다. */
export function tenantSlugOf(tenant) {
  const s = String((tenant && tenant.slug) || '').trim();
  if (!/^[a-z0-9][a-z0-9-]{1,40}$/.test(s)) { const e = new Error('invalid tenant slug'); e.status = 400; throw e; }
  return s;
}

/** R2 오브젝트 키의 테넌트 경로 — 항상 tenants/<tenant_id>/<relKey> (R2_KEY_PREFIX 는 버킷 안 사이트 폴더). */
export function tenantObjectPath(tenant, relKey) {
  const rest = String(relKey || '').replace(/^\/+/, '');
  if (!rest || rest.includes('..') || rest.includes('\\') || rest.includes('\0')) { const e = new Error('invalid object path'); e.status = 400; throw e; }
  return `tenants/${tenantSlugOf(tenant)}/${rest}`;
}

/** 완성된 R2 오브젝트 키 — (R2_KEY_PREFIX 가 있으면 그 앞에) tenants/<slug>/<relKey>. */
export function tenantR2Key(tenant, relKey, cfg = r2Config()) {
  const rel = tenantObjectPath(tenant, relKey);
  const prefix = cfg && cfg.keyPrefix ? `${cfg.keyPrefix}/` : '';
  return `${prefix}${rel}`;
}

/** 값(URL·경로·오브젝트 키) 안에 다른 고객사의 tenants/<id>/ 경로가 있으면 그 id 를, 없으면 '' 를 돌려준다. */
export function foreignTenantId(tenant, value) {
  const own = String((tenant && tenant.slug) || '').trim().toLowerCase();
  let s = String(value || '').trim();
  if (!s) return '';
  try { if (/^https?:\/\//i.test(s)) s = new URL(s).pathname; else s = s.split(/[?#]/)[0]; } catch { /* 경로 그대로 검사 */ }
  let m;
  const re = /(?:^|\/)tenants\/([a-z0-9][a-z0-9-]{1,40})(?=\/|$)/ig;
  while ((m = re.exec(s))) {
    const id = String(m[1] || '').toLowerCase();
    if (id !== own) return id;
  }
  return '';
}

/** 이 테넌트가 소유한 R2 키인가 — keyPrefix 안에서 tenants/<own>/ 로 시작하거나 이전 형식(uploads/ · data/)만 허용. */
export function tenantOwnsR2Key(tenant, key, cfg = r2Config()) {
  const k = String(key || '').replace(/^\/+/, '');
  if (!k) return false;
  if (foreignTenantId(tenant, k)) return false;
  const prefix = cfg && cfg.keyPrefix ? `${cfg.keyPrefix}/` : '';
  if (prefix && !k.startsWith(prefix)) return false;
  const rest = prefix ? k.slice(prefix.length) : k;
  const own = `tenants/${String((tenant && tenant.slug) || '').toLowerCase()}/`;
  if (rest.toLowerCase().startsWith(own)) return true;
  if (rest.startsWith('uploads/') || rest.startsWith('data/')) return true; // 이전 형식 — 같은 keyPrefix 안 = 같은 고객사
  return false;
}

/** 비공개(등록대기·엠바고) 사진의 인증 라우트 접두사. */
export const PRIVATE_MEDIA_ROUTE = '/api/onjo/private-media/';
const PRIVATE_NAME_RE = /^[a-z0-9][a-z0-9-]{2,80}\.(?:webp|jpe?g|png|gif)$/i;

/** 비공개 사진 보관 폴더 — 테넌트 데이터 폴더 안(private-media/) · 공개 /uploads/ 정적 경로 밖이라 직접 노출되지 않는다. */
export function privateMediaDir(tenant) {
  const base = tenant && tenant.dir ? tenant.dir : path.dirname(String((tenant && tenant.uploadsDir) || '.'));
  return path.join(base, 'private-media');
}

/** 비공개 사진 URL(절대 주소 baseUrl 이 있으면 그 주소 기준, 없으면 사이트 상대 경로). */
export function privateMediaUrl(baseUrl, name) {
  const base = String(baseUrl || '').replace(/\/+$/, '');
  return `${base}${PRIVATE_MEDIA_ROUTE}${name}`;
}

/** 비공개 사진 URL(상대·절대 모두) → 파일 이름. 비공개 주소가 아니면 ''. */
export function privateMediaName(url) {
  const s = String(url || '').trim();
  if (!s) return '';
  let p = s;
  try { if (/^https?:\/\//i.test(s)) p = new URL(s).pathname; else p = s.split(/[?#]/)[0]; } catch { return ''; }
  const i = p.indexOf(PRIVATE_MEDIA_ROUTE);
  if (i < 0) return '';
  const rest = p.slice(i + PRIVATE_MEDIA_ROUTE.length);
  if (!rest || rest.includes('/')) return '';
  return PRIVATE_NAME_RE.test(rest) ? rest : '';
}
export function isPrivateMediaUrl(url) { return !!privateMediaName(url); }

/** 비공개 사진 파일의 절대 경로(형식이 틀리거나 폴더를 벗어나면 null). */
export function privateMediaFile(tenant, name) {
  if (!PRIVATE_NAME_RE.test(String(name || ''))) return null;
  const dir = path.resolve(privateMediaDir(tenant));
  const abs = path.resolve(dir, String(name));
  if (!abs.startsWith(dir + path.sep)) return null;
  return abs;
}

/** 비공개 사진을 DB(private_media)에 등록한다 — 공개 승격·캐시된 주소 안내에 쓴다. */
export function registerPrivateMedia(db, name, articleId = null) {
  if (!db || !name) return;
  try {
    db.prepare(`INSERT INTO private_media (name, article_id, created_at) VALUES (?, ?, ?)
      ON CONFLICT(name) DO UPDATE SET article_id = COALESCE(excluded.article_id, private_media.article_id)`)
      .run(String(name), articleId == null ? null : Number(articleId), nowIso());
  } catch { /* ignore */ }
}

export function privateMediaRow(db, name) {
  if (!db || !PRIVATE_NAME_RE.test(String(name || ''))) return null;
  try { return db.prepare('SELECT * FROM private_media WHERE name = ?').get(String(name)) || null; } catch { return null; }
}

/** 비공개 사진 파일을 지우고 DB 행도 정리한다(기사 삭제·사진 교체 시). */
export function deletePrivateMediaByName(tenant, db, name) {
  const file = privateMediaFile(tenant, name);
  if (file) { try { fs.unlinkSync(file); } catch { /* ignore */ } }
  try { if (db) db.prepare('DELETE FROM private_media WHERE name = ?').run(String(name)); } catch { /* ignore */ }
}
export function deletePrivateMediaByUrl(tenant, db, url) {
  const name = privateMediaName(url);
  if (name) deletePrivateMediaByName(tenant, db, name);
}

/**
 * 비공개 사진 1장을 공개 경로로 승격한다.
 *  · R2 설정이 있으면 tenants/<slug>/uploads/YYYY/MM/<name> 로 올리고 media.onjo.kr 공개 URL 을 돌려준다.
 *  · R2 미설정(로컬·시험)이면 테넌트 uploads/YYYYMM/<name> 으로 옮기고 /uploads/... 를 돌려준다.
 *  · 승격에 실패하면 null (호출부는 기존 비공개 주소를 그대로 둔다).
 */
export async function promotePrivateMedia(tenant, db, name, { baseUrl = '' } = {}) {
  const file = privateMediaFile(tenant, name);
  if (!file || !fs.existsSync(file)) return null;
  let data;
  try { data = fs.readFileSync(file); } catch { return null; }
  const ext = (path.extname(name).slice(1) || 'webp').toLowerCase();
  const mime = extMime(ext);
  const r2 = r2Config();
  let url = '';
  let storage = '';
  let r2Key = '';
  if (r2) {
    try {
      const { y, m } = kstParts();
      const relKey = tenantObjectPath(tenant, `uploads/${y}/${m}/${name}`);
      r2Key = r2.keyPrefix ? `${r2.keyPrefix}/${relKey}` : relKey;
      await r2PutObject(r2, r2Key, data, { contentType: mime, cacheControl: 'public, max-age=31536000, immutable' });
      url = `${r2.publicBase}/${relKey}`;
      storage = 'r2';
    } catch (err) {
      console.error('[uploads] private → public R2 승격 실패:', err && err.message ? err.message : err);
      return null;
    }
  } else {
    const folder = kstFolder();
    const dir = path.join(tenant.uploadsDir, folder);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, name), data);
    url = `/uploads/${folder}/${name}`;
    storage = 'local';
  }
  try { fs.unlinkSync(file); } catch { /* ignore */ }
  try { db.prepare('UPDATE private_media SET promoted_at = ?, promoted_url = ? WHERE name = ?').run(nowIso(), url, name); } catch { /* ignore */ }
  return { url, storage, r2Key, name, baseUrl };
}

/** 기사 대표 사진이 비공개 주소면 공개 경로로 승격하고 articles.image 를 바꾼다. 승격했으면 새 URL, 아니면 ''. */
export async function promoteArticleImage(tenant, db, article, { baseUrl = '' } = {}) {
  const name = privateMediaName(article && article.image);
  if (!name) return '';
  const promoted = await promotePrivateMedia(tenant, db, name, { baseUrl });
  if (!promoted || !promoted.url) return '';
  try {
    if (article.id != null) db.prepare('UPDATE articles SET image = ? WHERE id = ? AND image = ?').run(promoted.url, article.id, article.image);
  } catch { return ''; }
  return promoted.url;
}

/** 엠바고 해제 시각이 지난 기사 중 비공개 사진이 남아 있는 것을 공개로 승격한다(승격 건수 반환). */
export async function sweepDueEmbargoImages(tenant, db, now = null, limit = 20) {
  let rows = [];
  try {
    rows = db.prepare("SELECT id, image FROM articles WHERE status = 'embargo' AND embargo_at IS NOT NULL AND embargo_at != '' AND embargo_at <= ? AND image LIKE ? LIMIT ?")
      .all(now || nowIso(), '%/api/onjo/private-media/%', limit);
  } catch { return 0; }
  let n = 0;
  for (const r of rows) {
    try { const u = await promoteArticleImage(tenant, db, r); if (u) n += 1; } catch { /* ignore */ }
  }
  return n;
}

/**
 * Save uploaded binary media for a tenant.
 * media = { data: Buffer } (from base64 or multipart file).
 * Returns { url, ext, mime, size, mediaType, storage }.
 *  · visibility:'private'(등록대기·엠바고 기사 사진) → 테넌트 private-media/ 에만 저장하고 인증 라우트 URL 을 돌려준다(공개 노출 없음).
 *  · R2 환경변수가 설정돼 있으면 이미지는 R2(tenants/<tenant_id>/uploads/YYYY/MM/…)에 WebP 로 올리고 절대 URL을 돌려준다.
 *  · R2 미설정(또는 MP4·R2 업로드 실패)이면 로컬 uploads/YYYYMM/ 에 저장한다.
 * Throws Error with .status (400/413) when invalid.
 */
// Reject undecodable input on the production Docker image (Pillow is installed). No re-encoding.
export function validatePhotoJpeg(data) {
  if (webpEncoder() !== 'python3-pil') return process.env.NODE_ENV !== 'production';
  const script = "import sys,io; from PIL import Image,ImageOps; b=sys.stdin.buffer.read(); im=Image.open(io.BytesIO(b)); assert im.format=='JPEG'; im.verify(); im=Image.open(io.BytesIO(b)); im.load(); im=ImageOps.exif_transpose(im); assert 0 < im.width <= 800 and 0 < im.height <= 1000";
  const check=spawnSync('python3',['-c',script],{input:data,timeout:10000,maxBuffer:4096,windowsHide:true});
  return check.status===0;
}
export async function saveMedia(tenant, data, { allowed = IMAGE_EXTS, maxBytes = 20 * 1024 * 1024, articlePhoto = false, preserveJpeg = false, visibility = 'public', baseUrl = '' } = {}) {
  if (!data || !data.length) { const e = new Error('empty file'); e.status = 400; throw e; }
  if (data.length > maxBytes) { const e = new Error('file too large'); e.status = 413; throw e; }
  const ext = sniffExt(data);
  if (!ext || !allowed.includes(ext)) {
    const e = new Error(`unsupported file type (allowed: ${allowed.join(', ')})`);
    e.status = 400; throw e;
  }
  // v5: 사진(JPG/PNG/WebP)은 고화질 WebP로 자동 압축 저장 (GIF·MP4는 원본 유지)
  let outData = data;
  let outExt = ext;
  let compressed = false;
  let originalSize = data.length;
  let dims = null;
  if (WEBP_EXTS.includes(ext) && !(preserveJpeg && ext === 'jpg')) {
    const conv = compressToWebp(data, articlePhoto ? { maxWidth: 800, maxHeight: 1000 } : {});
    if (conv) {
      outData = conv.data;
      outExt = 'webp';
      compressed = outExt !== ext || conv.data.length !== data.length;
      dims = { width: conv.width, height: conv.height, srcWidth: conv.srcWidth, srcHeight: conv.srcHeight };
    }
  }
  const name = `${Date.now().toString(36)}-${crypto.randomBytes(4).toString('hex')}.${outExt}`;
  const mediaType = outExt === 'mp4' ? 'video' : (outExt === 'gif' ? 'gif' : 'image');
  const base = {
    ext: outExt, mime: extMime(outExt), size: outData.length, mediaType,
    compressed, originalSize, sha256: sha256Hex(outData), inputSha256: sha256Hex(data), ...(dims ? { width: dims.width, height: dims.height } : {}),
  };

  // v14.56: 비공개(등록대기·엠바고) 기사 사진 — 공개 버킷·공개 /uploads/ 어디에도 올리지 않고 테넌트 전용 폴더에만 둔다.
  //         (MP4 영상은 기존처럼 공개 uploads/ 로 저장 — 사진에만 적용)
  if (visibility === 'private' && mediaType !== 'video') {
    const dir = privateMediaDir(tenant);
    fs.mkdirSync(dir, { recursive: true });
    const privName = `${Date.now().toString(36)}-${crypto.randomBytes(8).toString('hex')}.${outExt}`;
    fs.writeFileSync(path.join(dir, privName), outData);
    return { ...base, url: privateMediaUrl(baseUrl, privName), storage: 'private', r2Key: '', visibility: 'private', privateName: privName };
  }

  // v13: R2 이미지 스토리지 (선택적 환경변수)
  // v14.56: 오브젝트 키는 항상 tenants/<tenant_id>/... 경로 — 고객사별로 R2 안에서 분리한다.
  const r2 = mediaType !== 'video' ? r2Config() : null;
  if (r2) {
    const { y, m } = kstParts();
    const relKey = tenantObjectPath(tenant, `uploads/${y}/${m}/${name}`);
    const r2Key = r2.keyPrefix ? `${r2.keyPrefix}/${relKey}` : relKey;
    try {
      await r2PutObject(r2, r2Key, outData, { contentType: extMime(outExt), cacheControl: 'public, max-age=31536000, immutable' });
      // 공개 URL 은 R2_PUBLIC_BASE_URL(이미 키 접두사를 포함) 기준 — 저장 키(r2Key)와 같은 객체를 가리킨다.
      return { ...base, url: `${r2.publicBase}/${relKey}`, storage: 'r2', r2Key, visibility: 'public' };
    } catch (err) {
      // R2 장애 시에도 업로드가 막히지 않도록 로컬 저장으로 폴백한다.
      console.error('[uploads] R2 upload failed — falling back to local uploads dir:', err && err.message ? err.message : err);
    }
  }

  const folder = kstFolder();
  const dir = path.join(tenant.uploadsDir, folder);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, name), outData);
  return { ...base, url: `/uploads/${folder}/${name}`, storage: 'local', r2Key: '', visibility: 'public' };
}

/** Resolve a /uploads/... URL into an absolute file path inside the tenant's uploads dir (or null). */
export function resolveUploadPath(tenant, urlPath) {
  const rel = String(urlPath || '').replace(/^\/uploads\//, '');
  if (!rel || rel.includes('\0')) return null;
  const abs = path.resolve(tenant.uploadsDir, rel);
  const root = path.resolve(tenant.uploadsDir);
  if (!abs.startsWith(root + path.sep)) return null;
  return abs;
}

/**
 * Delete a LOCAL /uploads/... file. R2 objects (absolute URLs) are intentionally left untouched:
 * imported GoodNews365 images live in the same bucket and may be shared/linked elsewhere.
 */
export function deleteUploadByUrl(tenant, url) {
  if (!url || !String(url).startsWith('/uploads/')) return;
  const abs = resolveUploadPath(tenant, url);
  if (!abs) return;
  try { fs.unlinkSync(abs); } catch { /* ignore */ }
}

function dirSize(dir) {
  let total = 0;
  let files = 0;
  let stack = [dir];
  while (stack.length) {
    const cur = stack.pop();
    let entries;
    try { entries = fs.readdirSync(cur, { withFileTypes: true }); } catch { continue; }
    for (const ent of entries) {
      const p = path.join(cur, ent.name);
      if (ent.isDirectory()) stack.push(p);
      else if (ent.isFile()) {
        try { total += fs.statSync(p).size; files += 1; } catch { /* ignore */ }
      }
    }
  }
  return { total, files };
}

export function tenantStorage(tenant) {
  const up = dirSize(tenant.uploadsDir);
  let dbSize = 0;
  for (const suffix of ['', '-wal', '-shm']) {
    try { dbSize += fs.statSync(tenant.dbPath + suffix).size; } catch { /* ignore */ }
  }
  return { uploadsBytes: up.total, uploadFiles: up.files, dbBytes: dbSize, totalBytes: up.total + dbSize };
}
