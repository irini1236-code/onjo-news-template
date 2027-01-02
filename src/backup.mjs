// v15.27: 매일 새벽 04:00(KST) Cloudflare R2 비공개 자동 백업 (온조 4곳 공통 모듈 — 의존성 0)
//
//  · 무중단: node:sqlite backup() 로 살아 있는 DB 를 잠그지 않고 온라인 일관 스냅샷(읽기 전용 연결 → 임시 파일).
//    스냅샷·무결성 검사·gzip·업로드는 별도 자식 프로세스(src/backup-worker.mjs)에서 돌아 웹 서버 이벤트 루프를 막지 않는다.
//  · 비공개: 공개 사진 버킷(media.onjo.kr)과 섞이지 않는 전용 비공개 버킷(BACKUP_R2_BUCKET, public access OFF)에만 올린다.
//    키 경로: {BACKUP_PREFIX(기본 _backups)}/{site}/{YYYY-MM-DD}/{db파일명}.gz · manifest.json
//  · 무결성: 업로드 전 스냅샷에 PRAGMA integrity_check 를 돌려 'ok' 인 것만 올리고, gzip 스트림의 sha256·압축 크기·건수를 manifest 에 남긴다.
//  · 보관: 최근 BACKUP_KEEP_DAYS(기본 14)일치만 보관, 오래된 날짜 폴더만 자동 삭제. 최소 BACKUP_MIN_KEEP(기본 3)개 날짜는 어떤 경우에도 보호.
//  · 비밀값 0노출: R2 키는 환경변수로만 읽고 로그·manifest·파일에 쓰지 않는다.
//
//  환경변수(백업을 켜려면 BACKUP_R2_* 4개가 모두 있어야 한다 — 없으면 조용히 꺼진 상태):
//    BACKUP_R2_ENDPOINT · BACKUP_R2_BUCKET · BACKUP_R2_ACCESS_KEY_ID · BACKUP_R2_SECRET_ACCESS_KEY
//    (선택) BACKUP_PREFIX=_backups · BACKUP_KEEP_DAYS=14 · BACKUP_MIN_KEEP=3 · BACKUP_HOUR_KST=4
//    (선택) BACKUP_SITE · BACKUP_BOOT_DELAY_MS=60000 · BACKUP_RETRY_MINUTES=15 · BACKUP_RETRY_MAX=3
//    (선택) BACKUP_GZIP_LEVEL=6 · BACKUP_PART_BYTES=8388608 · BACKUP_ENABLED=1

import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { DatabaseSync, backup as sqliteBackup } from 'node:sqlite';

export const KST_OFFSET_MS = 9 * 60 * 60 * 1000;
// 온라인 스냅샷 1스텝당 복사 페이지 수(SQLite 페이지 4KB → 4000페이지 ≈ 16MB). 클수록 스텝 오버헤드가 적다.
export const SNAPSHOT_RATE_PAGES = 4000;
export const BACKUP_DEFAULT_HOUR_KST = 4;
export const BACKUP_DEFAULT_KEEP_DAYS = 14;
export const BACKUP_DEFAULT_MIN_KEEP = 3;
export const BACKUP_DEFAULT_PREFIX = '_backups';
export const BACKUP_DEFAULT_PART_BYTES = 8 * 1024 * 1024;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/* ---------------------------------- KST 시각 계산 ---------------------------------- */

/** KST(UTC+9 고정) 기준 날짜 문자열 YYYY-MM-DD */
export function kstDateStr(date = new Date()) {
  const d = new Date(date.getTime() + KST_OFFSET_MS);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/** KST 기준 그 날짜의 hour:00:00 시각(UTC Date) */
export function kstSlotDate(dateStr, hour = BACKUP_DEFAULT_HOUR_KST) {
  const [y, m, d] = String(dateStr).split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d, hour, 0, 0, 0) - KST_OFFSET_MS);
}

/** 지금 시각 기준으로 가장 최근에 도래한 백업 예정일(KST 날짜). 예: 04:00 전이면 어제 날짜. */
export function dueBackupDate(now = new Date(), hour = BACKUP_DEFAULT_HOUR_KST) {
  const today = kstDateStr(now);
  const slot = kstSlotDate(today, hour);
  if (now.getTime() >= slot.getTime()) return today;
  return kstDateStr(new Date(now.getTime() - 24 * 60 * 60 * 1000));
}

/** 다음 hour:00 KST 백업까지 남은 ms (항상 0보다 큼) */
export function msUntilNextBackup(now = new Date(), hour = BACKUP_DEFAULT_HOUR_KST) {
  const today = kstDateStr(now);
  const slot = kstSlotDate(today, hour);
  if (now.getTime() < slot.getTime()) return slot.getTime() - now.getTime();
  const tomorrow = kstDateStr(new Date(now.getTime() + 24 * 60 * 60 * 1000));
  return kstSlotDate(tomorrow, hour).getTime() - now.getTime();
}

/* ---------------------------------- 설정 ---------------------------------- */

function intEnv(env, name, fallback) {
  const n = Number.parseInt(String(env[name] ?? ''), 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

/** BACKUP_R2_* 가 모두 있을 때만 설정 객체를 돌려준다(없으면 null → 백업 꺼짐). */
export function backupConfigFromEnv(env = process.env) {
  const endpoint = String(env.BACKUP_R2_ENDPOINT || '').trim().replace(/\/+$/, '');
  const bucket = String(env.BACKUP_R2_BUCKET || '').trim();
  const accessKeyId = String(env.BACKUP_R2_ACCESS_KEY_ID || '').trim();
  const secretAccessKey = String(env.BACKUP_R2_SECRET_ACCESS_KEY || '').trim();
  if (!endpoint || !bucket || !accessKeyId || !secretAccessKey) return null;
  if (String(env.BACKUP_ENABLED ?? '1').trim() === '0') return null;
  const hourKst = Math.min(23, Math.max(0, intEnv(env, 'BACKUP_HOUR_KST', BACKUP_DEFAULT_HOUR_KST)));
  const keepDays = intEnv(env, 'BACKUP_KEEP_DAYS', BACKUP_DEFAULT_KEEP_DAYS);
  const minKeep = Math.max(1, intEnv(env, 'BACKUP_MIN_KEEP', BACKUP_DEFAULT_MIN_KEEP));
  const prefix = String(env.BACKUP_PREFIX || BACKUP_DEFAULT_PREFIX).trim().replace(/^\/+|\/+$/g, '') || BACKUP_DEFAULT_PREFIX;
  const bootDelayMs = Math.max(1000, intEnv(env, 'BACKUP_BOOT_DELAY_MS', 60_000));
  const retryMinutes = Math.max(1, intEnv(env, 'BACKUP_RETRY_MINUTES', 15));
  const retryMax = Math.max(0, Number.parseInt(String(env.BACKUP_RETRY_MAX ?? '3'), 10) || 0);
  const gzipLevel = Math.min(9, Math.max(1, intEnv(env, 'BACKUP_GZIP_LEVEL', 4)));
  const partBytes = Math.max(64 * 1024, intEnv(env, 'BACKUP_PART_BYTES', BACKUP_DEFAULT_PART_BYTES));
  const uploadConcurrency = Math.min(8, Math.max(1, intEnv(env, 'BACKUP_UPLOAD_CONCURRENCY', 4)));
  return { endpoint, bucket, accessKeyId, secretAccessKey, prefix, keepDays, minKeep, hourKst, bootDelayMs, retryMinutes, retryMax, gzipLevel, partBytes, uploadConcurrency };
}

export function backupKey(prefix, site, date, name) {
  const p = String(prefix || BACKUP_DEFAULT_PREFIX).replace(/^\/+|\/+$/g, '');
  return `${p}/${site}/${date}/${name}`;
}

export function backupSitePrefix(prefix, site) {
  const p = String(prefix || BACKUP_DEFAULT_PREFIX).replace(/^\/+|\/+$/g, '');
  return `${p}/${site}/`;
}

/** 게시판 테넌트(tenants/<slug>/site.db) 목록 — 없으면 DATA_DIR/site.db */
export function defaultTenantDbFiles(dataDir) {
  const out = [];
  try {
    const tdir = path.join(dataDir, 'tenants');
    for (const slug of fs.readdirSync(tdir)) {
      if (!fs.existsSync(path.join(tdir, slug, 'site.db'))) continue;
      out.push(`tenants/${slug}/site.db`);
    }
  } catch { /* tenants 폴더 없음 */ }
  if (!out.length && fs.existsSync(path.join(dataDir, 'site.db'))) out.push('site.db');
  return out.sort();
}

/* ---------------------------------- AWS SigV4 (S3 호환) ---------------------------------- */

export function encodeRfc3986(str) {
  return encodeURIComponent(String(str)).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
}
export function sha256Hex(buf) { return crypto.createHash('sha256').update(buf).digest('hex'); }
function hmac256(key, data) { return crypto.createHmac('sha256', key).update(data).digest(); }

/** SigV4 서명 헤더 계산 (path 는 이미 퍼센트 인코딩된 canonical URI) */
export function signS3Request({ method, host, path: reqPath, query = [], headers = {}, payloadHash, accessKeyId, secretAccessKey, now = new Date(), region = 'auto', service = 's3' }) {
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const dateStamp = amzDate.slice(0, 8);
  const all = {};
  for (const [k, v] of Object.entries({ host, 'x-amz-content-sha256': payloadHash, 'x-amz-date': amzDate, ...headers })) {
    all[String(k).toLowerCase()] = String(v).trim();
  }
  const names = Object.keys(all).sort();
  const canonicalHeaders = names.map((n) => `${n}:${all[n]}\n`).join('');
  const signedHeaders = names.join(';');
  const canonicalQuery = query
    .map(([k, v]) => [encodeRfc3986(k), encodeRfc3986(v == null ? '' : v)])
    .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0))
    .map(([k, v]) => `${k}=${v}`)
    .join('&');
  const canonicalRequest = [String(method).toUpperCase(), reqPath, canonicalQuery, canonicalHeaders, signedHeaders, payloadHash].join('\n');
  const scope = `${dateStamp}/${region}/${service}/aws4_request`;
  const stringToSign = ['AWS4-HMAC-SHA256', amzDate, scope, sha256Hex(canonicalRequest)].join('\n');
  const kDate = hmac256(`AWS4${secretAccessKey}`, dateStamp);
  const kRegion = hmac256(kDate, region);
  const kService = hmac256(kRegion, service);
  const kSigning = hmac256(kService, 'aws4_request');
  const signature = crypto.createHmac('sha256', kSigning).update(stringToSign).digest('hex');
  return {
    amzDate,
    payloadHash,
    authorization: `AWS4-HMAC-SHA256 Credential=${accessKeyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
  };
}

/** S3 요청 1회 (R2, path-style, region auto) — body 는 Buffer/string, 응답 text 반환 */
async function s3Fetch(cfg, method, key, { query = [], body = null, contentType = '', timeoutMs = 180_000 } = {}) {
  const base = new URL(cfg.endpoint);
  const keyPath = key ? '/' + String(key).split('/').map(encodeRfc3986).join('/') : '';
  const reqPath = `/${encodeRfc3986(cfg.bucket)}${keyPath}`;
  const payload = body == null ? Buffer.alloc(0) : Buffer.isBuffer(body) ? body : Buffer.from(body);
  const payloadHash = sha256Hex(payload);
  const extra = {};
  if (contentType) extra['content-type'] = contentType;
  const signed = signS3Request({ method, host: base.host, path: reqPath, query, headers: extra, payloadHash, accessKeyId: cfg.accessKeyId, secretAccessKey: cfg.secretAccessKey });
  const qs = query.length
    ? '?' + query.map(([k, v]) => [encodeRfc3986(k), encodeRfc3986(v == null ? '' : v)])
      .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0))
      .map(([k, v]) => `${k}=${v}`).join('&')
    : '';
  const headers = { ...extra, 'x-amz-content-sha256': payloadHash, 'x-amz-date': signed.amzDate, Authorization: signed.authorization };
  const resp = await fetch(`${cfg.endpoint}${reqPath}${qs}`, {
    method, headers, body: body == null ? undefined : payload, signal: AbortSignal.timeout(timeoutMs),
  });
  const text = await resp.text().catch(() => '');
  return { ok: resp.ok, status: resp.status, text, headers: resp.headers };
}

function xmlDecode(s) {
  return String(s).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
}
function xmlEscape(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
function s3Error(label, r) {
  return new Error(`R2 ${label} ${r.status}: ${String(r.text || '').slice(0, 200)}`);
}

export async function putObject(cfg, key, body, contentType = 'application/octet-stream') {
  const r = await s3Fetch(cfg, 'PUT', key, { body, contentType, timeoutMs: 60_000 });
  if (!r.ok) throw s3Error(`PUT ${key}`, r);
  return { etag: r.headers.get('etag') || '' };
}

export async function deleteObject(cfg, key) {
  const r = await s3Fetch(cfg, 'DELETE', key, { timeoutMs: 60_000 });
  if (!r.ok && r.status !== 404) throw s3Error(`DELETE ${key}`, r);
  return { deleted: r.ok };
}

/** ListObjectsV2 전체 페이지 순회 → [{ key, size }] */
export async function listObjects(cfg, prefix) {
  const out = [];
  let token = null;
  for (let page = 0; page < 100; page++) {
    const query = [['list-type', '2'], ['prefix', prefix]];
    if (token) query.push(['continuation-token', token]);
    const r = await s3Fetch(cfg, 'GET', '', { query, timeoutMs: 60_000 });
    if (!r.ok) throw s3Error(`LIST ${prefix}`, r);
    for (const m of r.text.matchAll(/<Contents>([\s\S]*?)<\/Contents>/g)) {
      const block = m[1];
      const km = /<Key>([\s\S]*?)<\/Key>/.exec(block);
      if (!km) continue;
      const sm = /<Size>(\d+)<\/Size>/.exec(block);
      out.push({ key: xmlDecode(km[1]), size: sm ? Number(sm[1]) : 0 });
    }
    const trunc = /<IsTruncated>true<\/IsTruncated>/.test(r.text);
    const tm = /<NextContinuationToken>([\s\S]*?)<\/NextContinuationToken>/.exec(r.text);
    if (!trunc || !tm) break;
    token = xmlDecode(tm[1]);
  }
  return out;
}

/* ---------------------------------- 멀티파트 업로드 (스트리밍 gzip) ---------------------------------- */

async function createMultipart(cfg, key) {
  const r = await s3Fetch(cfg, 'POST', key, { query: [['uploads', '']], timeoutMs: 60_000 });
  if (!r.ok) throw s3Error(`POST ?uploads ${key}`, r);
  const m = /<UploadId>([\s\S]*?)<\/UploadId>/.exec(r.text);
  if (!m) throw new Error(`R2 CreateMultipartUpload: UploadId 없음 (${String(r.text).slice(0, 160)})`);
  return xmlDecode(m[1]);
}
async function uploadPart(cfg, key, uploadId, partNumber, body) {
  const r = await s3Fetch(cfg, 'PUT', key, { query: [['partNumber', String(partNumber)], ['uploadId', uploadId]], body, timeoutMs: 300_000 });
  if (!r.ok) throw s3Error(`PUT part ${partNumber} ${key}`, r);
  const etag = r.headers.get('etag');
  if (!etag) throw new Error(`R2 UploadPart ${partNumber}: ETag 없음`);
  return etag;
}
async function completeMultipart(cfg, key, uploadId, parts) {
  const xml = `<CompleteMultipartUpload>${parts.map((p) => `<Part><PartNumber>${p.partNumber}</PartNumber><ETag>${xmlEscape(p.etag)}</ETag></Part>`).join('')}</CompleteMultipartUpload>`;
  const r = await s3Fetch(cfg, 'POST', key, { query: [['uploadId', uploadId]], body: xml, contentType: 'application/xml', timeoutMs: 180_000 });
  if (!r.ok || /<Error>/.test(r.text)) throw s3Error(`CompleteMultipartUpload ${key}`, r);
}
async function abortMultipart(cfg, key, uploadId) {
  await s3Fetch(cfg, 'DELETE', key, { query: [['uploadId', uploadId]], timeoutMs: 60_000 });
}

/** 파일을 gzip 스트림으로 읽어 멀티파트 업로드 — 메모리는 파트 크기(기본 8MB)×동시성(기본 4)만 쓴다. sha256 은 압축 스트림 기준. */
export async function uploadGzFile(cfg, key, filePath, { partBytes = BACKUP_DEFAULT_PART_BYTES, level = 4, concurrency = 4 } = {}) {
  const uploadId = await createMultipart(cfg, key);
  const parts = [];
  const inflight = new Set();
  let bufs = [];
  let bufLen = 0;
  let total = 0;
  let partNumber = 0;
  const hash = crypto.createHash('sha256');
  const rs = fs.createReadStream(filePath, { highWaterMark: 1024 * 1024 });
  const gz = zlib.createGzip({ level });
  rs.on('error', (e) => gz.destroy(e));
  rs.pipe(gz);
  const sendPart = (body) => {
    partNumber += 1;
    const n = partNumber;
    const p = uploadPart(cfg, key, uploadId, n, body).then((etag) => { parts.push({ partNumber: n, etag }); inflight.delete(p); });
    inflight.add(p);
  };
  try {
    for await (const chunk of gz) {
      hash.update(chunk);
      total += chunk.length;
      bufs.push(chunk);
      bufLen += chunk.length;
      if (bufLen >= partBytes) {
        const body = bufs.length === 1 ? bufs[0] : Buffer.concat(bufs, bufLen);
        bufs = [];
        bufLen = 0;
        sendPart(body);
        if (inflight.size >= Math.max(1, concurrency)) await Promise.race(inflight);
      }
    }
    if (bufLen > 0) {
      const body = bufs.length === 1 ? bufs[0] : Buffer.concat(bufs, bufLen);
      bufs = [];
      bufLen = 0;
      sendPart(body);
    }
    if (!partNumber) throw new Error('gzip 스트림이 비어 있습니다');
    await Promise.all(inflight);
    parts.sort((a, b) => a.partNumber - b.partNumber);
    await completeMultipart(cfg, key, uploadId, parts);
    return { gzBytes: total, sha256: hash.digest('hex'), parts: parts.length };
  } catch (e) {
    try { await Promise.allSettled([...inflight]); await abortMultipart(cfg, key, uploadId); } catch { /* abort 실패는 원래 오류를 가리지 않는다 */ }
    throw e;
  } finally {
    try { rs.destroy(); gz.destroy(); } catch { /* ignore */ }
  }
}

/* ---------------------------------- 보관 정책 (14일 · 최소 3개 보호) ---------------------------------- */

/**
 * 날짜 목록(YYYY-MM-DD) → { keep, delete }.
 *  · 최신 날짜부터 keepCount = max(keepDays, minKeep) 개 날짜 그룹은 항상 보관.
 *  · keepCount 보다 오래된 날짜만 삭제 대상.
 *  · 날짜 형식이 아닌 이름·미래 날짜 그룹은 건드리지 않는다(안전).
 */
export function planRetention(dates, { keepDays = BACKUP_DEFAULT_KEEP_DAYS, minKeep = BACKUP_DEFAULT_MIN_KEEP, today = null } = {}) {
  const keepCount = Math.max(keepDays, minKeep);
  const valid = [...new Set(dates.filter((d) => DATE_RE.test(d)))].sort().reverse(); // 최신 → 과거
  if (valid.length <= keepCount) return { keep: valid, delete: [] };
  const keep = valid.slice(0, keepCount);
  let del = valid.slice(keepCount);
  if (today) del = del.filter((d) => d !== today);
  // 방어: 삭제 후에도 최소 minKeep 개(최신)는 남는다 — keep 가 keepCount>=minKeep 개라 자동 충족. 한 번 더 확인.
  if (keep.length < Math.min(minKeep, valid.length)) return { keep: valid, delete: [] };
  return { keep, delete: del };
}

/** 사이트 프리픽스에서 날짜 그룹(YYYY-MM-DD)별 오브젝트 키 묶음 */
export function groupByDate(keys, sitePrefix) {
  const groups = new Map();
  for (const k of keys) {
    if (!k.startsWith(sitePrefix)) continue;
    const rest = k.slice(sitePrefix.length);
    const seg = rest.split('/')[0];
    if (!DATE_RE.test(seg)) continue;
    if (!groups.has(seg)) groups.set(seg, []);
    groups.get(seg).push(k);
  }
  return groups;
}

/* ---------------------------------- 백업 상태 파일 ---------------------------------- */

function readStateFile(statePath) {
  try { return JSON.parse(fs.readFileSync(statePath, 'utf8')); } catch { return null; }
}
function writeStateFile(statePath, patch, log = () => {}) {
  try {
    const cur = readStateFile(statePath) || {};
    const next = { ...cur, ...patch };
    fs.mkdirSync(path.dirname(statePath), { recursive: true });
    const tmp = `${statePath}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(next, null, 2) + '\n');
    fs.renameSync(tmp, statePath);
    return next;
  } catch (e) {
    log(`[backup] state write failed: ${e && e.message ? e.message : e}`);
    return null;
  }
}

/* ---------------------------------- 백업 작업 본체 ---------------------------------- */

function fmtBytes(n) { return `${(Number(n) / 1048576).toFixed(1)}MB`; }

/**
 * 백업 1회 실행 — 스냅샷 → 무결성 검사 → gzip 멀티파트 업로드 → manifest → 14일 정리 → 상태 파일.
 * dbFiles: DATA_DIR 기준 상대 경로 배열(예: ['tenants/goodnews365/site.db'])
 */
export async function runBackupJob({ site, dataDir, dbFiles, cfg, now = new Date(), log = () => {} }) {
  if (!cfg) throw new Error('BACKUP_R2_* 설정이 없습니다');
  if (!site || !/^[a-z0-9][a-z0-9_-]{0,40}$/i.test(site)) throw new Error(`잘못된 백업 site: ${site}`);
  if (!Array.isArray(dbFiles) || !dbFiles.length) throw new Error('백업할 DB 파일이 없습니다');
  const startedAt = now instanceof Date ? now : new Date(now);
  const date = kstDateStr(startedAt);
  const statePath = path.join(dataDir, 'backup-state.json');
  const tmpFiles = [];
  const t0 = Date.now();
  log(`[backup] start site=${site} date=${date} dbs=${dbFiles.join(', ')}`);

  try {
    const items = [];
    for (let i = 0; i < dbFiles.length; i++) {
      const rel = String(dbFiles[i]);
      const srcPath = path.resolve(dataDir, rel);
      if (!srcPath.startsWith(path.resolve(dataDir) + path.sep)) throw new Error(`DB 경로가 DATA_DIR 밖입니다: ${rel}`);
      if (!fs.existsSync(srcPath)) throw new Error(`DB 파일이 없습니다: ${rel}`);
      const base = path.basename(rel);
      const tmp = path.join(os.tmpdir(), `onjo-backup-${site}-${process.pid}-${i}-${base}`);
      tmpFiles.push(tmp);

      // 1) 온라인 일관 스냅샷 (읽기 전용 연결 → SQLite Online Backup API, 잠금·쓰기 차단 없음)
      //    rate=4000 페이지(≈16MB)/스텝 — 기본 100 페이지보다 스텝 오버헤드가 40배 적어 2.2GB DB 도 수십 초에 끝난다(스텝 사이 비동기 양보 유지).
      const s0 = Date.now();
      const src = new DatabaseSync(srcPath, { readOnly: true });
      try { await sqliteBackup(src, tmp, { rate: SNAPSHOT_RATE_PAGES }); } finally { try { src.close(); } catch { /* ignore */ } }
      const snapshotMs = Date.now() - s0;
      const snapshotBytes = fs.statSync(tmp).size;
      log(`[backup] site=${site} ${base} snapshot done ${fmtBytes(snapshotBytes)} in ${(snapshotMs / 1000).toFixed(1)}s`);

      // 2) 스냅샷 무결성 검사 + 표별 건수 (라이브 DB 가 아닌 스냅샷 파일을 읽는다)
      const v0 = Date.now();
      const vdb = new DatabaseSync(tmp, { readOnly: true });
      let integrity = '';
      let rowCounts = {};
      try {
        const rows = vdb.prepare('PRAGMA integrity_check').all();
        integrity = rows.map((r) => Object.values(r)[0]).join('; ');
        if (integrity !== 'ok') throw new Error(`integrity_check 실패(${rel}): ${integrity.slice(0, 200)}`);
        const tables = vdb.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all().map((r) => r.name);
        for (const t of tables) {
          try { rowCounts[t] = Number(vdb.prepare(`SELECT COUNT(*) AS c FROM "${String(t).replace(/"/g, '""')}"`).get().c); }
          catch { /* 가상표 등 건수 생략 */ }
        }
      } finally { try { vdb.close(); } catch { /* ignore */ } }
      const verifyMs = Date.now() - v0;
      log(`[backup] site=${site} ${base} verify integrity=ok tables=${Object.keys(rowCounts).length} in ${(verifyMs / 1000).toFixed(1)}s`);

      // 3) gzip 스트림 → 비공개 R2 멀티파트 업로드(파트 병렬)
      const gzKey = backupKey(cfg.prefix, site, date, `${base}.gz`);
      const u0 = Date.now();
      const up = await uploadGzFile(cfg, gzKey, tmp, { partBytes: cfg.partBytes || BACKUP_DEFAULT_PART_BYTES, level: cfg.gzipLevel || 4, concurrency: cfg.uploadConcurrency || 4 });
      const uploadMs = Date.now() - u0;

      try { fs.unlinkSync(tmp); } catch { /* ignore */ }
      items.push({
        file: rel, snapshotBytes, gzKey, gzBytes: up.gzBytes, sha256: up.sha256, parts: up.parts,
        integrity: 'ok', tableCount: Object.keys(rowCounts).length, rowCounts,
        snapshotMs, verifyMs, uploadMs,
      });
      log(`[backup] site=${site} upload ${base}.gz ${fmtBytes(up.gzBytes)} sha256=${up.sha256.slice(0, 12)}… parts=${up.parts} in ${(uploadMs / 1000).toFixed(1)}s`);
    }

    // 4) manifest (integrity·sha256·건수·소요시간)
    const manifestKey = backupKey(cfg.prefix, site, date, 'manifest.json');
    const totalGz = items.reduce((a, b) => a + b.gzBytes, 0);
    const totalSrc = items.reduce((a, b) => a + b.snapshotBytes, 0);
    const manifest = {
      version: 1, site, date, ok: true,
      startedAt: startedAt.toISOString(), timezone: 'Asia/Seoul', schedule: `daily ${cfg.hourKst}:00 KST`,
      durationMs: Date.now() - t0, node: process.version, host: os.hostname(),
      totalSnapshotBytes: totalSrc, totalGzBytes: totalGz,
      retention: { keepDays: cfg.keepDays, minKeep: cfg.minKeep },
      dbs: items,
    };

    // 5) 14일 보관 정리 — 날짜 폴더 단위, 최신 max(keepDays, minKeep)개 보호
    const sitePre = backupSitePrefix(cfg.prefix, site);
    const listed = await listObjects(cfg, sitePre);
    const groups = groupByDate(listed.map((o) => o.key), sitePre);
    const plan = planRetention([...groups.keys()], { keepDays: cfg.keepDays, minKeep: cfg.minKeep, today: date });
    const deleted = [];
    let deleteErrors = 0;
    for (const d of plan.delete) {
      let okAll = true;
      for (const k of groups.get(d) || []) {
        try { await deleteObject(cfg, k); } catch (e) { okAll = false; deleteErrors += 1; log(`[backup] retention delete failed ${k}: ${e && e.message ? e.message : e}`); }
      }
      if (okAll) deleted.push(d);
    }
    manifest.retention.keptDates = plan.keep;
    manifest.retention.deletedDates = deleted;
    manifest.retention.deleteErrors = deleteErrors;

    await putObject(cfg, manifestKey, JSON.stringify(manifest, null, 1), 'application/json');
    manifest.durationMs = Date.now() - t0;
    manifest.finishedAt = new Date().toISOString();
    // 최종 소요시간·정리 결과를 반영해 manifest 한 번 더 갱신(작은 객체)
    await putObject(cfg, manifestKey, JSON.stringify(manifest, null, 1), 'application/json');

    writeStateFile(statePath, {
      site, lastSuccessDate: date, lastSuccessAt: manifest.finishedAt, lastDurationMs: manifest.durationMs,
      lastGzBytes: totalGz, lastFiles: items.map((x) => ({ file: x.file, gzBytes: x.gzBytes, sha256: x.sha256 })),
      lastRetention: { keptDates: plan.keep, deletedDates: deleted, deleteErrors },
      lastError: null,
    }, log);

    log(`[backup] done site=${site} date=${date} ok dbs=${items.length} gz=${fmtBytes(totalGz)} in ${(manifest.durationMs / 1000).toFixed(1)}s keep=${plan.keep.length} deleted=${deleted.length}`);
    return manifest;
  } catch (e) {
    const msg = String(e && e.message ? e.message : e).slice(0, 500);
    writeStateFile(statePath, { site, lastFailureDate: date, lastFailureAt: new Date().toISOString(), lastError: msg }, log);
    log(`[backup] FAILED site=${site} date=${date}: ${msg}`);
    throw e;
  } finally {
    for (const f of tmpFiles) { try { fs.unlinkSync(f); } catch { /* ignore */ } }
  }
}

/* ---------------------------------- 스케줄러 (서버 프로세스 안에서 하루 1회) ---------------------------------- */

/**
 * 매일 hourKst:00 KST 에 워커(src/backup-worker.mjs) 자식 프로세스를 한 번 띄운다.
 *  · 부팅 시 오늘(또는 지난) 예정 백업이 아직 없으면 bootDelayMs 뒤 따라잡기 실행(배포 직후 1회 자연 실행).
 *  · 실패하면 retryMinutes 간격으로 retryMax 회까지 재시도, 그 뒤 다음 04:00 로 넘어간다.
 *  · BACKUP_R2_* 미설정이면 아무 것도 하지 않는다.
 */
export function startBackupScheduler({ dataDir, site, dbFiles, env = process.env, log = (m) => console.log(m), workerPath = null, spawnWorker = null, nowFn = () => new Date() } = {}) {
  if (String(env.BACKUP_ENABLED ?? '1').trim() === '0') { log('[backup] scheduler off (BACKUP_ENABLED=0)'); return null; }
  const cfg = backupConfigFromEnv(env);
  if (!cfg) { log('[backup] scheduler off — BACKUP_R2_* 환경변수가 없습니다'); return null; }
  const siteName = String(site || env.BACKUP_SITE || 'site').trim();
  const statePath = path.join(dataDir, 'backup-state.json');
  const workerFile = workerPath || path.join(path.dirname(fileURLToPath(import.meta.url)), 'backup-worker.mjs');
  const maxRetry = cfg.retryMax;
  let timer = null;
  let running = false;
  let retries = 0;

  const arm = (ms) => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => { try { tick(); } catch (e) { log(`[backup] tick error: ${e && e.message ? e.message : e}`); } }, Math.max(1000, Math.floor(ms)));
    if (timer && typeof timer.unref === 'function') timer.unref();
  };
  const scheduleNext = () => {
    const wait = msUntilNextBackup(nowFn(), cfg.hourKst);
    const at = new Date(nowFn().getTime() + wait);
    log(`[backup] next run ${at.toISOString()} (${cfg.hourKst}:00 KST) site=${siteName}`);
    arm(wait);
  };

  const launch = () => {
    if (running) return;
    running = true;
    const files = typeof dbFiles === 'function' ? dbFiles() : dbFiles;
    const childEnv = {
      ...process.env, ...env,
      ONJO_BACKUP_SITE: siteName,
      ONJO_BACKUP_DATA_DIR: dataDir,
      ONJO_BACKUP_DBS: JSON.stringify(files || []),
    };
    log(`[backup] launching worker site=${siteName}`);
    const onExit = (code) => {
      running = false;
      if (code === 0) { retries = 0; scheduleNext(); return; }
      if (retries < maxRetry) {
        retries += 1;
        log(`[backup] worker failed(code=${code}) — retry ${retries}/${maxRetry} in ${cfg.retryMinutes}m`);
        arm(cfg.retryMinutes * 60_000);
      } else {
        log(`[backup] worker failed(code=${code}) — retries exhausted, waiting for next ${cfg.hourKst}:00 KST slot`);
        retries = 0;
        scheduleNext();
      }
    };
    if (typeof spawnWorker === 'function') { spawnWorker({ env: childEnv, site: siteName, dataDir, dbFiles: files, onExit }); return; }
    // nice -n 10 으로 낮은 우선순위 실행 — 백업 중에도 웹 서버가 먼저 CPU 를 잡는다. nice 가 없는 환경이면 node 직접 실행.
    const nodeArgs = ['--disable-warning=ExperimentalWarning', workerFile];
    const launch = (cmd, args, viaNice) => {
      let settled = false;
      const child = spawn(cmd, args, { env: childEnv, stdio: ['ignore', 'pipe', 'pipe'] });
      const relay = (buf) => { String(buf).split(/\r?\n/).filter(Boolean).forEach((line) => log(line)); };
      if (child.stdout) child.stdout.on('data', relay);
      if (child.stderr) child.stderr.on('data', relay);
      child.on('error', (e) => {
        if (settled) return;
        if (viaNice && e && e.code === 'ENOENT') { settled = true; log('[backup] nice 없음 → 우선순위 조정 없이 실행'); launch(process.execPath, nodeArgs, false); return; }
        settled = true; log(`[backup] worker spawn error: ${e && e.message ? e.message : e}`); onExit(1);
      });
      child.on('close', (code) => { if (settled) return; settled = true; onExit(code == null ? 1 : code); });
    };
    launch('nice', ['-n', '10', process.execPath, ...nodeArgs], true);
  };

  const tick = () => {
    if (running) return;
    const now = nowFn();
    const due = dueBackupDate(now, cfg.hourKst);
    const st = readStateFile(statePath);
    if (st && st.lastSuccessDate === due) { scheduleNext(); return; }
    log(`[backup] due ${due} — starting backup (site=${siteName})`);
    launch();
  };

  // 부팅 직후: 오늘 예정 백업이 아직 없으면 잠시 뒤(기본 60초) 따라잡기 실행, 이미 있으면 다음 04:00 예약
  const now0 = nowFn();
  const due0 = dueBackupDate(now0, cfg.hourKst);
  const st0 = readStateFile(statePath);
  if (st0 && st0.lastSuccessDate === due0) {
    log(`[backup] already ok for ${due0} (site=${siteName})`);
    scheduleNext();
  } else {
    log(`[backup] catch-up pending for ${due0} (site=${siteName}) — first run in ${Math.round(cfg.bootDelayMs / 1000)}s, then daily ${cfg.hourKst}:00 KST`);
    arm(cfg.bootDelayMs);
  }
  return { site: siteName, stop: () => { if (timer) clearTimeout(timer); }, config: cfg };
}
