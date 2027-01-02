// Minimal HTTP helpers on top of node:http (cookies, body parsing, responses).

export function parseCookies(req) {
  const header = req.headers.cookie || '';
  const out = {};
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i === -1) continue;
    const k = part.slice(0, i).trim();
    const v = part.slice(i + 1).trim();
    if (!k) continue;
    try { out[k] = decodeURIComponent(v); } catch { out[k] = v; }
  }
  return out;
}

export function serializeCookie(name, value, opts = {}) {
  let out = `${name}=${encodeURIComponent(value)}`;
  if (opts.maxAge != null) out += `; Max-Age=${Math.floor(opts.maxAge)}`;
  if (opts.expires) out += `; Expires=${opts.expires}`;
  out += `; Path=${opts.path || '/'}`;
  if (opts.httpOnly !== false) out += '; HttpOnly';
  out += `; SameSite=${opts.sameSite || 'Lax'}`;
  if (opts.secure) out += '; Secure';
  return out;
}

export function isSecureRequest(req) {
  if (req.socket && req.socket.encrypted) return true;
  return String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim() === 'https';
}

export function send(res, status, body = '', headers = {}) {
  if (res.writableEnded) return;
  const buf = Buffer.isBuffer(body) ? body : Buffer.from(String(body ?? ''), 'utf8');
  res.writeHead(status, { 'X-Content-Type-Options': 'nosniff', ...headers, 'Content-Length': buf.length });
  res.end(buf);
}

export function sendHtml(res, status, html, headers = {}) {
  send(res, status, html, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache', ...headers });
}

export function sendJson(res, status, obj, headers = {}) {
  send(res, status, JSON.stringify(obj), { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers });
}

export function sendText(res, status, text, contentType = 'text/plain; charset=utf-8', headers = {}) {
  send(res, status, text, { 'Content-Type': contentType, ...headers });
}

export function redirect(res, location, status = 302, headers = {}) {
  send(res, status, '', { Location: location, ...headers });
}

export function withQuery(pathname, params) {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params || {})) {
    if (v !== undefined && v !== null && v !== '') sp.set(k, String(v));
  }
  const qs = sp.toString();
  return qs ? `${pathname}?${qs}` : pathname;
}

export class BodyTooLargeError extends Error {
  constructor() { super('body too large'); this.status = 413; }
}

export function readBody(req, maxBytes = 20 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    let done = false;
    req.on('data', (chunk) => {
      if (done) return;
      size += chunk.length;
      if (size > maxBytes) {
        done = true;
        reject(new BodyTooLargeError());
        req.resume();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => { if (!done) { done = true; resolve(Buffer.concat(chunks)); } });
    req.on('error', (err) => { if (!done) { done = true; reject(err); } });
  });
}

export function parseMultipart(buf, boundary) {
  const fields = {};
  const files = {};
  const fileList = []; // v14.43: 같은 이름의 파일 여러 장(multiple) — 사진방 다중 업로드용
  const delim = Buffer.from(`--${boundary}`);
  const CRLFCRLF = Buffer.from('\r\n\r\n');
  let pos = buf.indexOf(delim);
  while (pos !== -1) {
    let start = pos + delim.length;
    if (buf[start] === 0x2d && buf[start + 1] === 0x2d) break; // closing --
    if (buf[start] === 0x0d && buf[start + 1] === 0x0a) start += 2;
    const headerEnd = buf.indexOf(CRLFCRLF, start);
    if (headerEnd === -1) break;
    const headerText = buf.subarray(start, headerEnd).toString('utf8');
    const dataStart = headerEnd + 4;
    const next = buf.indexOf(delim, dataStart);
    if (next === -1) break;
    let dataEnd = next;
    if (buf[dataEnd - 2] === 0x0d && buf[dataEnd - 1] === 0x0a) dataEnd -= 2;
    const data = buf.subarray(dataStart, dataEnd);
    const disp = /content-disposition:\s*form-data;?\s*([^\r\n]+)/i.exec(headerText);
    if (disp) {
      const nameM = /\bname="([^"]*)"/i.exec(disp[1]);
      const fileM = /\bfilename="([^"]*)"/i.exec(disp[1]);
      const ctM = /content-type:\s*([^\r\n;]+)/i.exec(headerText);
      const name = nameM ? nameM[1] : '';
      if (name) {
        if (fileM) {
          // An empty file input submits filename="" with no data: ignore it.
          if (fileM[1] !== '' || data.length > 0) {
            const entry = {
              name,
              filename: fileM[1],
              contentType: ctM ? ctM[1].trim().toLowerCase() : 'application/octet-stream',
              data: Buffer.from(data),
              size: data.length,
            };
            files[name] = entry;
            fileList.push(entry);
          }
        } else {
          fields[name] = data.toString('utf8');
        }
      }
    }
    pos = next;
  }
  return { fields, files, fileList };
}

/**
 * Parse a request body according to its Content-Type.
 * Returns { fields, files, json, raw, contentType }.
 */
export async function parseRequest(req, maxBytes = 20 * 1024 * 1024) {
  const rawContentType = String(req.headers['content-type'] || '');
  const contentType = rawContentType.toLowerCase();
  const raw = await readBody(req, maxBytes);
  const result = { fields: {}, files: {}, json: null, raw, contentType };
  if (raw.length === 0) return result;
  if (contentType.includes('application/json')) {
    try { result.json = JSON.parse(raw.toString('utf8')); } catch { result.json = null; }
    if (result.json && typeof result.json === 'object' && !Array.isArray(result.json)) {
      for (const [k, v] of Object.entries(result.json)) {
        if (v == null) result.fields[k] = '';
        else if (typeof v === 'object') result.fields[k] = JSON.stringify(v);
        else result.fields[k] = String(v);
      }
    }
    return result;
  }
  if (contentType.includes('application/x-www-form-urlencoded')) {
    const sp = new URLSearchParams(raw.toString('utf8'));
    // v15.39: 같은 키가 여러 번 오면(체크박스 다중 선택 org_types·topic_tags 등) 배열로 모두 보존한다.
    //   · 한 번만 온 키는 예전과 똑같이 문자열 그대로다(기존 단일 키 호출부 호환 100%).
    for (const [k, v] of sp.entries()) {
      if (!Object.prototype.hasOwnProperty.call(result.fields, k)) result.fields[k] = v;
      else if (Array.isArray(result.fields[k])) result.fields[k].push(v);
      else result.fields[k] = [result.fields[k], v];
    }
    return result;
  }
  if (contentType.includes('multipart/form-data')) {
    // Boundary tokens are case-sensitive: read them from the original header.
    const m = /boundary=(?:"([^"]+)"|([^;\s]+))/i.exec(rawContentType);
    const boundary = m ? (m[1] || m[2]).trim() : '';
    if (boundary) {
      const parsed = parseMultipart(raw, boundary);
      result.fields = parsed.fields;
      result.files = parsed.files;
      result.fileList = parsed.fileList || [];
    }
    return result;
  }
  return result;
}

/** Basic same-origin check for cookie-authenticated admin POSTs. */
export function isSameOrigin(req) {
  const host = String(req.headers.host || '').toLowerCase();
  // v15.14: Origin 헤더가 '있으면' 반드시 같은 출처여야 한다 — 빈 문자열(Origin: )·'null'·잘못된 값도 거부.
  //   (헤더가 아예 없는 비브라우저 클라이언트·기존 fetch 시험은 기존처럼 Referer 검사로 넘어간다)
  if (req.headers.origin !== undefined) {
    try {
      const o = new URL(String(req.headers.origin));
      if (o.protocol !== 'http:' && o.protocol !== 'https:') return false;
      return o.host.toLowerCase() === host;
    } catch { return false; }
  }
  if (req.headers.referer !== undefined) {
    try {
      const r = new URL(String(req.headers.referer));
      if (r.protocol !== 'http:' && r.protocol !== 'https:') return false;
      return r.host.toLowerCase() === host;
    } catch { return false; }
  }
  // v15.14: Origin·Referer 가 모두 없을 때도 브라우저가 cross-site 로 표시하면 거부한다.
  const site = String(req.headers['sec-fetch-site'] || '').trim().toLowerCase();
  if (site === 'cross-site') return false;
  return true;
}

export function clientIp(req) {
  const xff = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  return xff || (req.socket && req.socket.remoteAddress) || '';
}
