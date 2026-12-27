// Upload storage: validation by magic bytes, saving to tenant uploads dir, storage usage.

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { KST_OFFSET_MS } from './util.mjs';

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
  const name = `${Date.now().toString(36)}-${crypto.randomBytes(4).toString('hex')}.${ext}`;
  fs.writeFileSync(path.join(dir, name), data);
  const mediaType = ext === 'mp4' ? 'video' : (ext === 'gif' ? 'gif' : 'image');
  return { url: `/uploads/${folder}/${name}`, ext, mime: extMime(ext), size: data.length, mediaType };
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
