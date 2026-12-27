// Upload storage: validation by magic bytes, saving to tenant uploads dir, storage usage.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { KST_OFFSET_MS } from './util.mjs';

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
export function compressToWebp(data, { quality = WEBP_QUALITY, maxWidth = WEBP_MAX_WIDTH } = {}) {
  if (webpEncoder() !== 'python3-pil') return null;
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'onjo-webp-'));
  const inPath = path.join(tmpDir, 'in.bin');
  const outPath = path.join(tmpDir, 'out.webp');
  try {
    fs.writeFileSync(inPath, data);
    const r = spawnSync('python3', [WEBP_SCRIPT, inPath, outPath, String(quality), String(maxWidth)], { encoding: 'utf8', timeout: 30000 });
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

function kstFolder(date = new Date()) {
  const d = new Date(date.getTime() + KST_OFFSET_MS);
  return `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

/**
 * Save uploaded binary media for a tenant.
 * media = { data: Buffer } (from base64 or multipart file). Returns { url, ext, mime, size, mediaType }.
 * Throws Error with .status (400/413) when invalid.
 */
export function saveMedia(tenant, data, { allowed = IMAGE_EXTS, maxBytes = 20 * 1024 * 1024 } = {}) {
  if (!data || !data.length) { const e = new Error('empty file'); e.status = 400; throw e; }
  if (data.length > maxBytes) { const e = new Error('file too large'); e.status = 413; throw e; }
  const ext = sniffExt(data);
  if (!ext || !allowed.includes(ext)) {
    const e = new Error(`unsupported file type (allowed: ${allowed.join(', ')})`);
    e.status = 400; throw e;
  }
  const folder = kstFolder();
  const dir = path.join(tenant.uploadsDir, folder);
  fs.mkdirSync(dir, { recursive: true });
  // v5: 사진(JPG/PNG/WebP)은 고화질 WebP로 자동 압축 저장 (GIF·MP4는 원본 유지)
  let outData = data;
  let outExt = ext;
  let compressed = false;
  let originalSize = data.length;
  let dims = null;
  if (WEBP_EXTS.includes(ext)) {
    const conv = compressToWebp(data);
    if (conv) {
      outData = conv.data;
      outExt = 'webp';
      compressed = outExt !== ext || conv.data.length !== data.length;
      dims = { width: conv.width, height: conv.height, srcWidth: conv.srcWidth, srcHeight: conv.srcHeight };
    }
  }
  const name = `${Date.now().toString(36)}-${crypto.randomBytes(4).toString('hex')}.${outExt}`;
  fs.writeFileSync(path.join(dir, name), outData);
  const mediaType = outExt === 'mp4' ? 'video' : (outExt === 'gif' ? 'gif' : 'image');
  return {
    url: `/uploads/${folder}/${name}`, ext: outExt, mime: extMime(outExt), size: outData.length, mediaType,
    compressed, originalSize, ...(dims ? { width: dims.width, height: dims.height } : {}),
  };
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
