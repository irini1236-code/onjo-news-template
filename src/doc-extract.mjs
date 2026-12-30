// v14.52: 관리자 ‘AI 기사 자동 작성’ — 파일·폴더에서 원문 텍스트 추출(외부 의존성 없음, Node 내장 모듈만 사용).
//   지원: .txt/.md/.csv (UTF-8 · EUC-KR/CP949 폴백) · .hwpx/.docx (ZIP+XML) · .hwp (OLE 바이너리 HWP 5.x) · .pdf(텍스트 레이어) · .zip(안의 문서들)
//   오디오(.mp3/.m4a/.wav/.ogg/.webm/.aac/.flac)는 여기서 텍스트를 뽑지 않고, 호출 쪽(api.mjs)이 전사 API 로 보낸다.
import zlib from 'node:zlib';

export const DOC_EXTRACT_MAX_BYTES = 25 * 1024 * 1024;

export const AUDIO_EXTS = new Set(['mp3', 'm4a', 'wav', 'ogg', 'webm', 'aac', 'flac']);
export const DOC_EXTS = new Set(['txt', 'md', 'csv', 'hwpx', 'hwp', 'docx', 'pdf']);
export const ZIP_EXTS = new Set(['zip']);

export function extOf(name) {
  const m = /\.([A-Za-z0-9]+)$/.exec(String(name || '').trim());
  return m ? m[1].toLowerCase() : '';
}

export function baseName(name) {
  return String(name || '').replace(/^.*[\\/]/, '').trim();
}

/* ---------------------------------- 텍스트 디코드 ---------------------------------- */

function decodeTextBuffer(buf) {
  let b = buf;
  if (b.length >= 3 && b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf) b = b.subarray(3);
  else if (b.length >= 2 && b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(b.subarray(2));
  else if (b.length >= 2 && b[0] === 0xfe && b[1] === 0xff) return new TextDecoder('utf-16be').decode(b.subarray(2));
  const utf8 = new TextDecoder('utf-8', { fatal: false }).decode(b);
  const bad = (utf8.match(/\uFFFD/g) || []).length;
  if (bad > 0 && bad / Math.max(1, utf8.length) > 0.01) {
    try { return new TextDecoder('euc-kr').decode(b); } catch { /* ignore */ }
  }
  return utf8;
}

/* ---------------------------------- ZIP (hwpx·docx·zip) ---------------------------------- */

export function readZip(buf) {
  if (buf.length < 22) throw new Error('zip_too_small');
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 66000); i -= 1) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('zip_eocd_not_found');
  let count = buf.readUInt16LE(eocd + 10);
  let cdOff = buf.readUInt32LE(eocd + 16);
  if (count === 0xffff || cdOff === 0xffffffff) {
    const loc = eocd - 20;
    if (loc >= 0 && buf.readUInt32LE(loc) === 0x07064b50) {
      const z64 = Number(buf.readBigUInt64LE(loc + 8));
      if (z64 + 56 <= buf.length && buf.readUInt32LE(z64) === 0x06064b50) {
        count = Number(buf.readBigUInt64LE(z64 + 32));
        cdOff = Number(buf.readBigUInt64LE(z64 + 48));
      }
    }
  }
  const entries = [];
  let p = cdOff;
  for (let i = 0; i < count && p + 46 <= buf.length; i += 1) {
    if (buf.readUInt32LE(p) !== 0x02014b50) break;
    const method = buf.readUInt16LE(p + 10);
    let compSize = buf.readUInt32LE(p + 20);
    let uncompSize = buf.readUInt32LE(p + 24);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    let localOff = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nameLen);
    if (uncompSize === 0xffffffff || compSize === 0xffffffff || localOff === 0xffffffff) {
      let ex = p + 46 + nameLen; const exEnd = ex + extraLen;
      while (ex + 4 <= exEnd) {
        const hid = buf.readUInt16LE(ex), sz = buf.readUInt16LE(ex + 2);
        if (hid === 1) {
          let q = ex + 4;
          if (uncompSize === 0xffffffff) { uncompSize = Number(buf.readBigUInt64LE(q)); q += 8; }
          if (compSize === 0xffffffff) { compSize = Number(buf.readBigUInt64LE(q)); q += 8; }
          if (localOff === 0xffffffff) { localOff = Number(buf.readBigUInt64LE(q)); q += 8; }
          break;
        }
        ex += 4 + sz;
      }
    }
    entries.push({ name, method, compSize, uncompSize, localOff });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return {
    entries,
    has: (name) => entries.some((e) => e.name === name),
    read(name) {
      const e = entries.find((x) => x.name === name);
      if (!e) return null;
      const lo = e.localOff;
      if (lo + 30 > buf.length || buf.readUInt32LE(lo) !== 0x04034b50) return null;
      const nl = buf.readUInt16LE(lo + 26), el = buf.readUInt16LE(lo + 28);
      const start = lo + 30 + nl + el;
      const data = buf.subarray(start, start + e.compSize);
      if (e.method === 0) return Buffer.from(data);
      if (e.method === 8) return zlib.inflateRawSync(data);
      throw new Error('zip_method_unsupported');
    },
  };
}

function decodeXmlEntities(s) {
  return String(s)
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => { try { return String.fromCodePoint(parseInt(h, 16)); } catch { return ''; } })
    .replace(/&#(\d+);/g, (_, d) => { try { return String.fromCodePoint(Number(d)); } catch { return ''; } })
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
}

function tidyText(s) {
  return String(s)
    .replace(/\r\n?/g, '\n')
    .replace(/\u00a0/g, ' ')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .split('\n').map((l) => l.replace(/[ \t]{2,}/g, ' ').trim()).join('\n')
    .trim();
}

/** HWPX(한글 2014+ .hwpx) — Contents/section*.xml 의 문단·표 텍스트를 순서대로. */
export function extractHwpx(buf) {
  const zip = readZip(buf);
  const secs = zip.entries
    .map((e) => e.name)
    .map((n) => { const m = /^Contents\/section(\d+)\.xml$/i.exec(n); return m ? { n, k: Number(m[1]) } : null; })
    .filter(Boolean)
    .sort((a, b) => a.k - b.k);
  if (!secs.length) throw new Error('hwpx_section_missing');
  const parts = [];
  for (const s of secs) {
    const xml = zip.read(s.n);
    if (!xml) continue;
    let t = xml.toString('utf8');
    t = t
      .replace(/<(?:\w+:)?tab\s*\/>/gi, '\t')
      .replace(/<(?:\w+:)?lineBreak\s*\/>/gi, '\n')
      .replace(/<\/(?:\w+:)?p>/gi, '\n')
      .replace(/<\/(?:\w+:)?tc>/gi, '\t')
      .replace(/<[^>]+>/g, '');
    parts.push(decodeXmlEntities(t));
  }
  return tidyText(parts.join('\n'));
}

/** DOCX — word/document.xml 문단·표(셀 탭 구분) 텍스트. */
export function extractDocx(buf) {
  const zip = readZip(buf);
  const xml = zip.read('word/document.xml');
  if (!xml) throw new Error('docx_document_missing');
  let t = xml.toString('utf8');
  t = t
    .replace(/<w:tab\s*\/>/gi, '\t')
    .replace(/<w:br\s*\/>/gi, '\n')
    .replace(/<\/w:p>/gi, '\n')
    .replace(/<\/w:tc>/gi, '\t')
    .replace(/<[^>]+>/g, '');
  return tidyText(decodeXmlEntities(t));
}

/* ---------------------------------- HWP 5.x 바이너리 (OLE + 레코드) ---------------------------------- */

export function readCfb(buf) {
  if (buf.length < 512 || buf.readUInt32LE(0) !== 0xe011cfd0 || buf.readUInt32LE(4) !== 0xe11ab1a1) throw new Error('hwp_not_ole');
  const sectorShift = buf.readUInt16LE(30);
  const miniShift = buf.readUInt16LE(32);
  const sectorSize = 1 << sectorShift;
  const miniSize = 1 << miniShift;
  const firstDir = buf.readUInt32LE(48);
  const miniCutoff = buf.readUInt32LE(56);
  const firstMiniFat = buf.readUInt32LE(60);
  const numMiniFat = buf.readUInt32LE(64);
  const firstDifat = buf.readUInt32LE(68);
  const numDifat = buf.readUInt32LE(72);
  const secOff = (sid) => (sid + 1) * sectorSize;
  const difat = [];
  for (let i = 0; i < 109; i += 1) difat.push(buf.readUInt32LE(76 + i * 4));
  let ds = firstDifat;
  for (let i = 0; i < numDifat && ds !== 0xfffffffe && ds !== 0xffffffff; i += 1) {
    const off = secOff(ds);
    if (off + sectorSize > buf.length) break;
    for (let j = 0; j < sectorSize / 4 - 1; j += 1) difat.push(buf.readUInt32LE(off + j * 4));
    ds = buf.readUInt32LE(off + sectorSize - 4);
  }
  const fat = [];
  for (const fs of difat) {
    if (fs === 0xffffffff || fs === 0xfffffffe) continue;
    const off = secOff(fs);
    if (off + sectorSize > buf.length) continue;
    for (let j = 0; j < sectorSize / 4; j += 1) fat.push(buf.readUInt32LE(off + j * 4));
  }
  const chain = (start) => {
    const out = []; let s = start; let guard = 0;
    while (s !== 0xfffffffe && s !== 0xffffffff && s < fat.length && guard < 1e6) { out.push(s); s = fat[s]; guard += 1; }
    return out;
  };
  const readChain = (start, size = Infinity) => {
    const secs = chain(start);
    const chunks = [];
    let total = 0;
    for (const s of secs) {
      const off = secOff(s);
      if (off >= buf.length) break;
      const part = buf.subarray(off, Math.min(buf.length, off + sectorSize));
      chunks.push(part); total += part.length;
      if (total >= size) break;
    }
    const all = Buffer.concat(chunks);
    return size === Infinity ? all : all.subarray(0, size);
  };
  const dirBuf = readChain(firstDir);
  const entries = [];
  for (let i = 0; i + 128 <= dirBuf.length; i += 128) {
    const nameLen = dirBuf.readUInt16LE(i + 64);
    const type = dirBuf[i + 66];
    if (!type) continue;
    const name = dirBuf.toString('utf16le', i, i + Math.max(0, Math.min(64, nameLen - 2)));
    const start = dirBuf.readUInt32LE(i + 116);
    const size = Number(dirBuf.readBigUInt64LE(i + 120) & 0xffffffffn) || Number(dirBuf.readBigUInt64LE(i + 120));
    entries.push({ name, type, start, size });
  }
  const root = entries.find((e) => e.type === 5) || null;
  const miniStream = root ? readChain(root.start, root.size) : Buffer.alloc(0);
  const miniFat = [];
  if (numMiniFat > 0) {
    const mf = readChain(firstMiniFat);
    for (let i = 0; i + 4 <= mf.length; i += 4) miniFat.push(mf.readUInt32LE(i));
  }
  const readMini = (start, size) => {
    const out = []; let s = start; let guard = 0;
    while (s !== 0xfffffffe && s !== 0xffffffff && s < miniFat.length && guard < 1e6) {
      out.push(miniStream.subarray(s * miniSize, (s + 1) * miniSize));
      s = miniFat[s]; guard += 1;
    }
    return Buffer.concat(out).subarray(0, size);
  };
  return {
    entries,
    stream(name) {
      const e = entries.find((x) => x.name === name);
      if (!e) return null;
      if (e.size < miniCutoff && e.type !== 5) return readMini(e.start, e.size);
      return readChain(e.start, e.size);
    },
  };
}

const HWP_EXT_CONTROL = new Set([1, 2, 3, 11, 12, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23]);

export function parseHwpSectionStream(data, { compressed = null } = {}) {
  let s = data;
  // HWP 5.x 본문 스트림은 보통 deflate 압축(zlib 헤더 또는 raw) — 압축 플래그(FileHeader bit0) 또는 시그니처로 판단.
  const tryInflate = () => {
    if (s.length > 2 && (s[0] & 0x0f) === 8) { try { return zlib.inflateSync(s); } catch { /* raw */ } }
    try { return zlib.inflateRawSync(s); } catch { return null; }
  };
  if (compressed === true || (compressed === null && !(s[0] === 0 && s[1] === 0) && s.length > 2 && (s[0] & 0x0f) !== 0)) {
    const out = tryInflate();
    if (out) s = out;
  }
  const out = [];
  let pos = 0;
  while (pos + 4 <= s.length) {
    const head = s.readUInt32LE(pos); pos += 4;
    const tag = head & 0x3ff;
    let size = (head >>> 20) & 0xfff;
    if (size === 0xfff) { if (pos + 4 > s.length) break; size = s.readUInt32LE(pos); pos += 4; }
    if (pos + size > s.length) break;
    if (tag === 67) { // HWPTAG_PARA_TEXT
      const units = [];
      for (let i = 0; i + 1 < size; i += 2) units.push(s.readUInt16LE(pos + i));
      let line = '';
      for (let i = 0; i < units.length; i += 1) {
        const c = units[i];
        if (c === 13) { line += '\n'; continue; }
        if (c === 10) { line += '\n'; continue; }
        if (c < 32) {
          if (HWP_EXT_CONTROL.has(c)) i += 8; // 확장 컨트롤 뒤 8 wchar 건너뜀
          continue;
        }
        if (c >= 0xd800 && c <= 0xdbff) { line += String.fromCharCode(c, units[i + 1] || 0); i += 1; continue; }
        line += String.fromCharCode(c);
      }
      out.push(line);
    }
    pos += size;
  }
  return tidyText(out.join('\n'));
}

export function extractHwp(buf) {
  const cfb = readCfb(buf);
  const fh = cfb.stream('FileHeader');
  if (!fh || fh.length < 40) throw new Error('hwp_fileheader_missing');
  const props = fh.readUInt32LE(36);
  if (props & 0x2) throw new Error('hwp_encrypted');
  // HWP5 OLE: BodyText 저장소 아래 Section0·Section1… 스트림 이름은 보통 'Section0' (한 번 더 감싼 구조면 'BodyText/Section0')
  const secs = cfb.entries
    .map((e) => { const m = /^(?:BodyText\/)?Section(\d+)$/i.exec(e.name); return m && e.type === 2 ? { k: Number(m[1]), name: e.name } : null; })
    .filter(Boolean).sort((a, b) => a.k - b.k);
  if (!secs.length) throw new Error('hwp_body_missing');
  const parts = [];
  for (const sec of secs) {
    const st = cfb.stream(sec.name);
    if (st && st.length) parts.push(parseHwpSectionStream(st, { compressed: !!(props & 0x1) }));
  }
  return tidyText(parts.join('\n'));
}

/* ---------------------------------- PDF (텍스트 레이어) ---------------------------------- */

function pdfDictValue(str, key) {
  const m = new RegExp(`/${key}\\s*(\\[[^\\]]*\\]|/([A-Za-z0-9#+._-]+)|(\\d+)\\s+0\\s+R)`).exec(str);
  return m ? m[0] : '';
}

function parseCMap(text) {
  const map = new Map();
  const hexToStr = (h) => {
    const clean = String(h || '').replace(/[^0-9a-fA-F]/g, '');
    let out = '';
    if (clean.length <= 4) { const n = parseInt(clean || '0', 16); if (n) out = String.fromCharCode(n); return out; }
    for (let i = 0; i + 4 <= clean.length; i += 4) out += String.fromCharCode(parseInt(clean.slice(i, i + 4), 16));
    return out;
  };
  const decodeUtf16 = (h) => {
    const b = Buffer.from(String(h).replace(/[^0-9a-fA-F]/g, ''), 'hex');
    if (b.length >= 2 && (b.length % 2 === 0)) {
      try { return new TextDecoder('utf-16be').decode(b); } catch { /* ignore */ }
    }
    return hexToStr(h);
  };
  let m;
  const bfchar = /beginbfchar([\s\S]*?)endbfchar/g;
  while ((m = bfchar.exec(text))) {
    const re = /<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>/g; let x;
    while ((x = re.exec(m[1]))) map.set(x[1].toUpperCase(), decodeUtf16(x[2]));
  }
  const bfrange = /beginbfrange([\s\S]*?)endbfrange/g;
  while ((m = bfrange.exec(text))) {
    const re = /<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>\s*(?:<([0-9a-fA-F]+)>|\[([^\]]*)\])/g; let x;
    while ((x = re.exec(m[1]))) {
      const lo = parseInt(x[1], 16), hi = parseInt(x[2], 16);
      if (x[3]) {
        const base = parseInt(x[3], 16);
        for (let c = lo; c <= hi && c - lo < 65536; c += 1) map.set(c.toString(16).toUpperCase().padStart(x[1].length, '0'), String.fromCharCode(base + (c - lo)));
      } else if (x[4]) {
        const arr = x[4].match(/<([0-9a-fA-F]+)>/g) || [];
        arr.forEach((h, i) => map.set((lo + i).toString(16).toUpperCase().padStart(x[1].length, '0'), decodeUtf16(h.slice(1, -1))));
      }
    }
  }
  return map;
}

export function extractPdf(buf) {
  const raw = buf.toString('latin1');
  const objects = new Map();
  const objRe = /(\d+)\s+(\d+)\s+obj\b/g;
  let m;
  while ((m = objRe.exec(raw))) {
    const num = Number(m[1]);
    const start = objRe.lastIndex;
    const endobjIdx = raw.indexOf('endobj', start);
    if (endobjIdx < 0) break;
    const sre = />>\s*stream(?:\r\n|\r|\n)/g; sre.lastIndex = start;
    const sm = sre.exec(raw);
    let dict = raw.slice(start, endobjIdx);
    let stream = null;
    if (sm && sm.index < endobjIdx) {
      dict = raw.slice(start, sm.index + 2);
      const sStart = sm.index + sm[0].length;
      const indirect = /\/Length\s+\d+\s+0\s+R/.test(dict);
      const lm = /\/Length\s+(\d+)/.exec(dict);
      let sEnd = -1;
      if (!indirect && lm) {
        sEnd = sStart + Number(lm[1]);
        if (raw.slice(sEnd, sEnd + 24).indexOf('endstream') === -1) sEnd = -1;
      }
      if (sEnd < 0) sEnd = raw.indexOf('endstream', sStart);
      if (sEnd >= sStart) {
        stream = raw.slice(sStart, sEnd).replace(/\r\n$/, '');
        objRe.lastIndex = Math.max(objRe.lastIndex, sEnd);
      }
    }
    objects.set(num, { dict, stream });
    objRe.lastIndex = Math.max(objRe.lastIndex, endobjIdx);
  }
  const inflate = (obj) => {
    if (!obj || obj.stream == null) return '';
    let data = Buffer.from(obj.stream, 'latin1');
    if (/\/FlateDecode/.test(obj.dict)) {
      try { data = zlib.inflateSync(data); } catch {
        try { data = zlib.inflateRawSync(data); } catch { return ''; }
      }
    } else if (!/\/Filter\s*\[?\s*\/(?!FlateDecode)/.test(obj.dict) && /\/Filter/.test(obj.dict)) {
      return '';
    }
    return data.toString('latin1');
  };
  // ToUnicode CMap 수집 — 폰트 객체별 + 전체 목록
  const cmapsByObj = new Map();
  const allCmaps = [];
  for (const [num, o] of objects) {
    if (!o.stream) continue;
    if (/\/Subtype\s*\/Image/.test(o.dict) || /\/Length1\b/.test(o.dict)) continue;
    let body = '';
    try { body = inflate(o); } catch { body = ''; }
    if (!/begincmap/i.test(body)) continue;
    const cm = parseCMap(body);
    if (cm.size) { cmapsByObj.set(num, cm); allCmaps.push(cm); }
  }
  // 폰트 리소스 이름 → ToUnicode CMap
  const fontMaps = new Map(); // "/F1" 별칭(문서 전체)
  for (const [, o] of objects) {
    if (!/\/Type\s*\/Font/.test(o.dict)) continue;
    const tu = /\/ToUnicode\s+(\d+)\s+0\s+R/.exec(o.dict);
    if (tu && cmapsByObj.has(Number(tu[1]))) fontMaps.set(tu[1], cmapsByObj.get(Number(tu[1])));
  }
  let fontAlias = new Map();
  for (const [, o] of objects) {
    if (!/\/Font\b/.test(o.dict)) continue;
    const re = /\/([A-Za-z0-9#+._-]+)\s+(\d+)\s+0\s+R/g; let x;
    while ((x = re.exec(o.dict))) {
      const fobj = objects.get(Number(x[2]));
      if (!fobj) continue;
      const tu = /\/ToUnicode\s+(\d+)\s+0\s+R/.exec(fobj.dict);
      if (tu && cmapsByObj.has(Number(tu[1]))) fontAlias.set(x[1], cmapsByObj.get(Number(tu[1])));
    }
  }
  const fallbackMap = allCmaps.length === 1 ? allCmaps[0] : null;
  const mapHex = (hex, cmap) => {
    const h = String(hex).replace(/[^0-9a-fA-F]/g, '').toUpperCase();
    if (!cmap) {
      if (h.length <= 4) { const n = parseInt(h || '0', 16); return n >= 32 && n < 0xfffd ? String.fromCharCode(n) : ''; }
      return '';
    }
    let out = '';
    // 1~2바이트(UTF-16 코드) 키로 먼저 시도, 없으면 4바이트 키
    if (cmap.has(h)) return cmap.get(h);
    for (let i = 0; i + 4 <= h.length; i += 4) {
      const k = h.slice(i, i + 4);
      out += cmap.get(k) || '';
    }
    return out;
  };
  const decodePdfString = (lit) => {
    // ( ... ) 리터럴 문자열 → 바이트 문자열
    let out = ''; let i = 0;
    const s = lit;
    while (i < s.length) {
      const ch = s[i];
      if (ch === '\\') {
        const n = s[i + 1];
        if (n === 'n') { out += '\n'; i += 2; }
        else if (n === 'r') { out += '\r'; i += 2; }
        else if (n === 't') { out += '\t'; i += 2; }
        else if (n === 'b') { out += '\b'; i += 2; }
        else if (n === 'f') { out += '\f'; i += 2; }
        else if (n === '(' || n === ')' || n === '\\') { out += n; i += 2; }
        else if (/[0-7]/.test(n || '')) { const oct = /^[0-7]{1,3}/.exec(s.slice(i + 1, i + 4)); const v = parseInt(oct ? oct[0] : '0', 8); out += String.fromCharCode(v); i += 1 + (oct ? oct[0].length : 0); }
        else if (n === '\n' || n === '\r') { i += 2; }
        else { out += n || ''; i += 2; }
      } else { out += ch; i += 1; }
    }
    return out;
  };
  const pagesText = [];
  for (const [, o] of objects) {
    if (!o.stream) continue;
    if (/\/Subtype\s*\/Image/.test(o.dict)) continue;
    const content = inflate(o);
    if (process.env.ONJO_PDF_DEBUG) console.error('[pdf] obj', o.dict.slice(0, 60).replace(/\n/g, ' '), 'len', content.length, 'bt', /BT[\s\S]*ET/.test(content));
    if (!/BT[\s\S]*ET/.test(content)) continue;
    if (/\/Type\s*\/Page\b/.test(o.dict)) continue;
    let curMap = fallbackMap;
    const lines = [];
    let line = '';
    let tm = 0;
    let lastY = null;
        const tokens = /(?:(-?[\d.]+)\s+(-?[\d.]+)\s+Tm\b|\((?:\\.|[^\\()])*\)|<[0-9a-fA-F\s]+>|\[[^\]]*\]|\/([A-Za-z0-9#+._-]+)\s+[-\d.]+\s+Tf|Tj|TJ|T\*|Td|TD|Tm|ET|'|")/g;
    let tk;
    let pending = [];
    while ((tk = tokens.exec(content))) {
      const val = tk[0];
      if (tk[1] !== undefined && tk[2] !== undefined) {
        // 절대 좌표 Tm x y — 같은 높이(y)의 조각은 공백으로 이어 한 줄로, 높이가 바뀌면 새 줄
        const y = Number(tk[2]);
        if (line.trim()) {
          if (lastY != null && Math.abs(y - lastY) <= 2.5) line += ' ';
          else { lines.push(line); line = ''; }
        }
        lastY = y; pending = [];
        continue;
      }
      if (tk[3]) { const cm = fontAlias.get(tk[3]); if (cm) curMap = cm; continue; }
      if (val === 'Tj' || val === "'" || val === '"') {
        const src = pending.pop();
        if (src) {
          if (src.startsWith('(')) line += mapBytes(decodePdfString(src.slice(1, -1)), curMap, mapHex);
          else if (src.startsWith('<')) line += mapHex(src.slice(1, -1), curMap);
        }
        if (val !== 'Tj') { lines.push(line); line = ''; }
      } else if (val === 'TJ') {
        const arr = pending.pop() || '';
        const parts = arr.match(/\((?:\\.|[^\\()])*\)|<[0-9a-fA-F\s]+>|\[[-\d.]+\]/g) || [];
        for (const part of parts) {
          if (part.startsWith('(')) line += mapBytes(decodePdfString(part.slice(1, -1)), curMap, mapHex);
          else if (part.startsWith('<')) line += mapHex(part.slice(1, -1), curMap);
          else if (/^\[-\d/.test(part) && Number(part.slice(1, -1)) < -180) line += ' ';
        }
        pending = [];
      } else if (val === 'T*' || (val === 'Td' || val === 'TD' || val === 'Tm')) {
        if (line.trim()) { lines.push(line); line = ''; }
      } else {
        pending.push(val);
        if (pending.length > 8) pending.shift();
      }
    }
    if (line.trim()) lines.push(line);
    const txt = tidyText(lines.join('\n'));
    if (process.env.ONJO_PDF_DEBUG) console.error('[pdf] lines', lines.length, 'txt', txt.length, 'alias', fontAlias.size, 'cmaps', cmapsByObj.size, JSON.stringify(txt.slice(0,80)));
    if (txt) pagesText.push(txt);
  }
  return tidyText(pagesText.join('\n\n'));
}

function mapBytes(bytesStr, cmap, mapHex) {
  if (!cmap) return bytesStr;
  let out = '';
  for (let i = 0; i + 1 < bytesStr.length; i += 2) {
    const code = (bytesStr.charCodeAt(i) << 8) | bytesStr.charCodeAt(i + 1);
    const key = code.toString(16).toUpperCase().padStart(4, '0');
    if (cmap.has(key)) out += cmap.get(key);
    else if (i + 3 < bytesStr.length) {
      const code4 = code.toString(16).toUpperCase().padStart(4, '0') + ((bytesStr.charCodeAt(i + 2) << 8) | bytesStr.charCodeAt(i + 3)).toString(16).toUpperCase().padStart(4, '0');
      if (cmap.has(code4)) { out += cmap.get(code4); i += 2; continue; }
    }
  }
  return out || bytesStr;
}

/* ---------------------------------- 통합 진입점 ---------------------------------- */

/**
 * 파일 하나에서 텍스트 추출.
 * 반환: { ok:true, kind, text, chars } | { ok:false, code, message } | { ok:false, kind:'audio', audio:true }
 */
export function extractDocument({ name, data, contentType = '' }) {
  const filename = String(name || '').trim();
  const ext = extOf(filename);
  const base = baseName(filename) || filename || '파일';
  const buf = Buffer.isBuffer(data) ? data : Buffer.from(data || []);
  if (!buf.length) return { ok: false, code: 'empty', message: `${base}: 빈 파일입니다.` };
  if (AUDIO_EXTS.has(ext) || /^audio\//i.test(contentType)) return { ok: false, audio: true, kind: 'audio', ext, name: base };
  if (!DOC_EXTS.has(ext)) return { ok: false, code: 'unsupported', message: `${base}: 지원하지 않는 형식(${ext ? '.' + ext : '확장자 없음'})입니다.` };
  try {
    let text = '';
    if (ext === 'txt' || ext === 'md' || ext === 'csv') text = tidyText(decodeTextBuffer(buf));
    else if (ext === 'hwpx') text = extractHwpx(buf);
    else if (ext === 'docx') text = extractDocx(buf);
    else if (ext === 'hwp') text = extractHwp(buf);
    else if (ext === 'pdf') text = extractPdf(buf);
    if (!text) {
      const hint = ext === 'pdf' ? ' (스캔 이미지 PDF 이거나 텍스트가 없는 PDF 입니다)' : '';
      return { ok: false, code: 'no_text', message: `${base}: 텍스트를 찾지 못했습니다${hint}.` };
    }
    return { ok: true, kind: ext, text, chars: text.length };
  } catch (err) {
    const code = err && err.message ? err.message : 'extract_failed';
    const why = code === 'hwp_encrypted' ? '암호가 걸린 한글 문서입니다' : code === 'hwp_not_ole' ? '한글(HWP) 파일 형식이 아닙니다' : `문서를 읽지 못했습니다(${code})`;
    return { ok: false, code, message: `${base}: ${why}.` };
  }
}

/** ZIP 압축 안의 지원 문서들을 풀어서 [{name, ok, text, chars, message}] 로 돌려준다. */
export function extractZipDocuments({ name, data }) {
  const zip = readZip(Buffer.isBuffer(data) ? data : Buffer.from(data || ''));
  const out = [];
  for (const e of zip.entries) {
    if (e.name.endsWith('/')) continue;
    const ext = extOf(e.name);
    if (!DOC_EXTS.has(ext)) continue;
    if (out.length >= 30) break;
    let inner;
    try { inner = zip.read(e.name); } catch { out.push({ name: baseName(e.name), ok: false, message: `${baseName(e.name)}: 압축을 풀지 못했습니다.` }); continue; }
    out.push({ name: baseName(e.name), ...extractDocument({ name: e.name, data: inner }) });
  }
  return out;
}
