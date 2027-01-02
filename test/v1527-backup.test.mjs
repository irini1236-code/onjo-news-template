// v15.27: 4곳 매일 새벽 04:00 R2 비공개 자동 백업 — 단위·통합 시험 (mock S3 로 SigV4 까지 검증)
//  ① KST 04:00 스케줄 계산 · 14일 보관(최소 3개 보호) 정책
//  ② 온라인 스냅샷 → integrity_check ok → gzip 멀티파트 업로드 → manifest(sha256·건수) → 보관 정리 → 상태 파일
//  ③ SigV4 서명이 실제로 유효한지(mock S3 가 독립 재계산해 대조) · 비밀값은 로그·manifest 에 없다
//  ④ 스케줄러: 부팅 따라잡기 · 이미 성공했으면 건너뜀 · 미설정이면 꺼짐
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { DatabaseSync } from 'node:sqlite';

const B = await import('../src/backup.mjs');
const { initSchema, setSetting } = await import('../src/db.mjs');

const read = (rel) => fs.readFileSync(new URL('../' + rel, import.meta.url), 'utf8');
const backupSrc = read('src/backup.mjs');
const serverSrc = read('server.mjs');
const workerSrc = read('src/backup-worker.mjs');

/* ------------------------------ ① 소스 가드 ------------------------------ */
assert.ok(serverSrc.includes("from './src/backup.mjs'"), 'server.mjs: backup 모듈 import');
assert.ok(serverSrc.includes('startBackupScheduler('), 'server.mjs: 스케줄러 시작');
assert.ok(backupSrc.includes('await sqliteBackup(src, tmp, { rate: SNAPSHOT_RATE_PAGES })'), 'backup.mjs: node:sqlite backup() 온라인 스냅샷(rate 4000)');
assert.ok(backupSrc.includes('Promise.race(inflight)') && backupSrc.includes('uploadConcurrency'), 'backup.mjs: 파트 병렬 업로드');
assert.ok(backupSrc.includes("'nice', ['-n', '10'"), 'backup.mjs: 워커 nice 우선순위');
assert.ok(backupSrc.includes("PRAGMA integrity_check"), 'backup.mjs: integrity_check');
assert.ok(backupSrc.includes('createGzip'), 'backup.mjs: gzip 스트림');
assert.ok(backupSrc.includes('AWS4-HMAC-SHA256'), 'backup.mjs: SigV4');
assert.ok(backupSrc.includes('BACKUP_KEEP_DAYS') && backupSrc.includes('BACKUP_MIN_KEEP'), 'backup.mjs: 보관 정책 env');
assert.ok(!/secretAccessKey\s*\}/.test(backupSrc.match(/console|log\(/g)?.join('') || ''), 'backup.mjs: 키를 로그로 내보내지 않음');
assert.ok(workerSrc.includes('runBackupJob'), 'backup-worker.mjs: runBackupJob 호출');

/* ------------------------------ ① KST 스케줄 계산 ------------------------------ */
assert.equal(B.kstDateStr(new Date('2027-01-01T19:00:00Z')), '2027-01-02', '04:00 KST = 19:00 UTC 전날 → KST 날짜 2027-01-02');
assert.equal(B.kstDateStr(new Date('2027-01-01T14:59:59Z')), '2027-01-01', '03:59 KST');
assert.equal(B.dueBackupDate(new Date('2027-01-02T04:00:00+09:00')), '2027-01-02', '04:00 정각은 오늘 차례');
assert.equal(B.dueBackupDate(new Date('2027-01-02T03:59:59+09:00')), '2027-01-01', '04:00 전에는 어제 차례');
assert.equal(B.msUntilNextBackup(new Date('2027-01-02T03:00:00+09:00')), 3600_000, '03:00 → 1시간 뒤');
assert.equal(B.msUntilNextBackup(new Date('2027-01-02T04:00:00+09:00')), 86_400_000, '04:00 정각 → 다음 날 04:00');
assert.equal(B.msUntilNextBackup(new Date('2027-01-02T12:00:00+09:00')), 16 * 3600_000, '낮 12:00 → 16시간 뒤');

/* ------------------------------ ① 보관 정책 ------------------------------ */
{
  const mk = (n) => Array.from({ length: n }, (_, i) => `2026-12-${String(i + 1).padStart(2, '0')}`);
  const dates = mk(31);
  const p = B.planRetention(dates, { keepDays: 14, minKeep: 3 });
  assert.equal(p.keep.length, 14, '14일 보관');
  assert.equal(p.delete.length, 17, '14일 초과 17개 날짜 삭제');
  assert.ok(p.keep.includes('2026-12-31') && !p.delete.includes('2026-12-31'), '최신 날짜 보관');
  assert.ok(p.delete.includes('2026-12-01'), '가장 오래된 날짜 삭제');
  assert.equal(Math.min(...p.keep.map((d) => Number(d.slice(-2)))), 18, '보관 = 12-18 ~ 12-31');
  const p2 = B.planRetention(dates.slice(0, 10), { keepDays: 1, minKeep: 3 });
  assert.equal(p2.keep.length, 3, 'keepDays 가 작아도 최소 3개 날짜 보호');
  assert.equal(p2.delete.length, 7);
  const p3 = B.planRetention(dates.slice(0, 2), { keepDays: 14, minKeep: 3 });
  assert.deepEqual(p3.delete, [], '개수가 적으면 삭제 0');
  const p4 = B.planRetention(['2027-01-02', 'not-a-date', '2027-01-01'], { keepDays: 14, minKeep: 3 });
  assert.ok(!p4.delete.includes('not-a-date') && p4.keep.includes('2027-01-02'), '날짜 형식 아닌 그룹은 건드리지 않음');
  assert.equal(B.backupKey('_backups', 'goodnews365', '2027-01-02', 'site.db.gz'), '_backups/goodnews365/2027-01-02/site.db.gz');
  assert.equal(B.backupSitePrefix('_backups', 'goodnews365'), '_backups/goodnews365/');
}

/* ------------------------------ ② mock S3 (SigV4 독립 검증) ------------------------------ */
const ACCESS = 'test-access-key-id';
const SECRET = 'test-secret-access-key';
const BUCKET = 'onjo-backups';
const enc = (s) => encodeURIComponent(String(s)).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
const sha256 = (b) => crypto.createHash('sha256').update(b).digest('hex');
const hmac = (k, d) => crypto.createHmac('sha256', k).update(d).digest();

const mock = {
  objects: new Map(), uploads: new Map(), seq: 0,
  sigErrors: [], requests: [], listPageSize: 3,
};
function verifySig(req, pathname, rawQuery, body) {
  const auth = req.headers.authorization || '';
  const m = /^AWS4-HMAC-SHA256 Credential=([^/]+)\/(\d{8})\/([^/]+)\/([^/]+)\/aws4_request, SignedHeaders=([^,]+), Signature=([0-9a-f]{64})$/.exec(auth);
  if (!m) return 'Authorization 형식 오류';
  const [, ak, dateStamp, region, service, signedHeaders, sig] = m;
  if (ak !== ACCESS) return 'AccessKey 불일치';
  const payloadHash = sha256(body);
  if (payloadHash !== req.headers['x-amz-content-sha256']) return 'x-amz-content-sha256 불일치';
  const names = signedHeaders.split(';');
  const canonicalHeaders = names.map((n) => `${n}:${String(req.headers[n] ?? '').trim()}\n`).join('');
  const pairs = rawQuery ? rawQuery.split('&').filter(Boolean).map((kv) => { const i = kv.indexOf('='); const k = i < 0 ? kv : kv.slice(0, i); const v = i < 0 ? '' : kv.slice(i + 1); return [enc(decodeURIComponent(k)), enc(decodeURIComponent(v))]; }) : [];
  pairs.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0));
  const canonicalQuery = pairs.map(([k, v]) => `${k}=${v}`).join('&');
  const canonicalRequest = [req.method, pathname, canonicalQuery, canonicalHeaders, signedHeaders, payloadHash].join('\n');
  const scope = `${dateStamp}/${region}/${service}/aws4_request`;
  const sts = ['AWS4-HMAC-SHA256', req.headers['x-amz-date'], scope, sha256(canonicalRequest)].join('\n');
  const kSigning = hmac(hmac(hmac(hmac(`AWS4${SECRET}`, dateStamp), region), service), 'aws4_request');
  const expect = crypto.createHmac('sha256', kSigning).update(sts).digest('hex');
  return expect === sig ? null : `Signature 불일치 (${req.method} ${pathname}?${canonicalQuery})`;
}

const mockServer = http.createServer((req, res) => {
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    const body = Buffer.concat(chunks);
    const u = new URL(req.url, 'http://127.0.0.1');
    const pathname = u.pathname;
    const rawQuery = u.search ? u.search.slice(1) : '';
    mock.requests.push(`${req.method} ${pathname}?${rawQuery}`);
    const sigErr = verifySig(req, pathname, rawQuery, body);
    if (sigErr) mock.sigErrors.push(`${req.method} ${pathname}: ${sigErr}`);
    const pre = `/${BUCKET}`;
    if (!pathname.startsWith(pre)) { res.writeHead(404); res.end(); return; }
    const key = pathname === pre || pathname === pre + '/' ? '' : decodeURIComponent(pathname.slice(pre.length + 1));
    const q = {}; for (const [k, v] of u.searchParams.entries()) q[k] = v;
    const isList = req.method === 'GET' && key === '' && q['list-type'] === '2';

    if (isList) {
      const prefix = q.prefix || '';
      const all = [...mock.objects.keys()].filter((k) => k.startsWith(prefix)).sort();
      const off = Number(q['continuation-token'] || 0) || 0;
      const page = all.slice(off, off + mock.listPageSize);
      const trunc = off + mock.listPageSize < all.length;
      const contents = page.map((k) => {
        const b = mock.objects.get(k);
        return `<Contents><Key>${k.replace(/&/g, '&amp;')}</Key><Size>${b.length}</Size></Contents>`;
      }).join('');
      res.writeHead(200, { 'Content-Type': 'application/xml' });
      res.end(`<?xml version="1.0" encoding="UTF-8"?><ListBucketResult><IsTruncated>${trunc}</IsTruncated>${trunc ? `<NextContinuationToken>${off + mock.listPageSize}</NextContinuationToken>` : ''}${contents}</ListBucketResult>`);
      return;
    }
    if (req.method === 'POST' && key && rawQuery === 'uploads=') {
      const id = `up-${++mock.seq}/id+=`;
      mock.uploads.set(id, { key, parts: new Map() });
      res.writeHead(200, { 'Content-Type': 'application/xml' });
      res.end(`<InitiateMultipartUploadResult><UploadId>${id.replace(/&/g, '&amp;')}</UploadId></InitiateMultipartUploadResult>`);
      return;
    }
    if (req.method === 'PUT' && key && q.partNumber && q.uploadId) {
      const up = mock.uploads.get(q.uploadId);
      if (!up) { res.writeHead(404); res.end(); return; }
      up.parts.set(Number(q.partNumber), Buffer.from(body));
      const etag = `"${crypto.createHash('md5').update(body).digest('hex')}"`;
      res.writeHead(200, { ETag: etag });
      res.end();
      return;
    }
    if (req.method === 'POST' && key && q.uploadId) {
      const up = mock.uploads.get(q.uploadId);
      if (!up) { res.writeHead(404); res.end(); return; }
      const xml = body.toString('utf8');
      const parts = [];
      for (const pm of xml.matchAll(/<Part><PartNumber>(\d+)<\/PartNumber><ETag>([\s\S]*?)<\/ETag><\/Part>/g)) {
        parts.push({ n: Number(pm[1]), etag: pm[2].replace(/&quot;/g, '"').replace(/&amp;/g, '&') });
      }
      parts.sort((a, b) => a.n - b.n);
      const bufs = parts.map((p) => {
        const b = up.parts.get(p.n);
        assert.ok(b, `mock: part ${p.n} 존재`);
        assert.equal(`"${crypto.createHash('md5').update(b).digest('hex')}"`, p.etag, `mock: part ${p.n} ETag 일치`);
        return b;
      });
      mock.objects.set(up.key, Buffer.concat(bufs));
      mock.uploads.delete(q.uploadId);
      res.writeHead(200, { 'Content-Type': 'application/xml' });
      res.end('<CompleteMultipartUploadResult><Key>' + up.key + '</Key></CompleteMultipartUploadResult>');
      return;
    }
    if (req.method === 'DELETE' && key && q.uploadId) {
      mock.uploads.delete(q.uploadId); res.writeHead(204); res.end(); return;
    }
    if (req.method === 'PUT' && key && !rawQuery) {
      mock.objects.set(key, Buffer.from(body));
      res.writeHead(200, { ETag: `"${crypto.createHash('md5').update(body).digest('hex')}"` });
      res.end();
      return;
    }
    if (req.method === 'DELETE' && key) {
      mock.objects.delete(key); res.writeHead(204); res.end(); return;
    }
    res.writeHead(400); res.end('mock: unknown op');
  });
});
await new Promise((r) => mockServer.listen(0, '127.0.0.1', r));
const mockEndpoint = `http://127.0.0.1:${mockServer.address().port}`;

/* ------------------------------ ② 픽스처 DB ------------------------------ */
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'onjo-backup-test-'));
const dataDir = path.join(tmp, 'data');
const tenantDir = path.join(dataDir, 'tenants', 'demo');
fs.mkdirSync(tenantDir, { recursive: true });
const ARTICLES = 400;
{
  const db = new DatabaseSync(path.join(tenantDir, 'site.db'));
  initSchema(db);
  setSetting(db, 'site_name', '백업 시험 언론사');
  const nowIso = '2027-01-02T00:00:00.000Z';
  const ins = db.prepare(`INSERT INTO articles (title, subtitle, body, category_id, status, published_at, created_at, updated_at, reporter, article_type, source)
    VALUES (?, ?, ?, NULL, 'published', ?, ?, ?, '시험기자', 'news', 'admin')`);
  db.exec('BEGIN');
  for (let i = 0; i < ARTICLES; i++) {
    ins.run(`백업 시험 기사 ${i} — 세종·충남 지역 소식`, `부제 ${i}`, `<p>${'본문 내용이 반복됩니다. 세종시와 충청남도 소식을 전합니다. '.repeat(40)}</p>`, nowIso, nowIso, nowIso);
  }
  db.exec('COMMIT');
  db.close();
}

const logs = [];
const cfg = {
  endpoint: mockEndpoint, bucket: BUCKET, accessKeyId: ACCESS, secretAccessKey: SECRET,
  prefix: '_backups', keepDays: 14, minKeep: 3, hourKst: 4,
  gzipLevel: 1, partBytes: 16 * 1024,
};

/* ------------------------------ ② 첫 백업 실행 ------------------------------ */
const first = await B.runBackupJob({
  site: 'demo', dataDir, dbFiles: ['tenants/demo/site.db'], cfg,
  now: new Date('2027-01-02T04:00:05+09:00'), log: (m) => logs.push(m),
});
assert.equal(mock.sigErrors.length, 0, `SigV4 오류 0건: ${mock.sigErrors.join(' | ')}`);
const gzKey = '_backups/demo/2027-01-02/site.db.gz';
const manKey = '_backups/demo/2027-01-02/manifest.json';
assert.ok(mock.objects.has(gzKey), 'gzip 객체 업로드됨');
assert.ok(mock.objects.has(manKey), 'manifest 업로드됨');
const man1 = JSON.parse(mock.objects.get(manKey).toString('utf8'));
assert.equal(man1.ok, true);
assert.equal(man1.site, 'demo');
assert.equal(man1.date, '2027-01-02');
assert.equal(man1.dbs.length, 1);
assert.equal(man1.dbs[0].integrity, 'ok', 'manifest: integrity ok');
assert.equal(man1.dbs[0].file, 'tenants/demo/site.db');
assert.equal(man1.dbs[0].rowCounts.articles, ARTICLES, 'manifest: articles 건수 일치');
assert.equal(man1.dbs[0].gzBytes, mock.objects.get(gzKey).length, 'manifest: gzBytes == 실제 객체 크기');
assert.equal(man1.dbs[0].sha256, sha256(mock.objects.get(gzKey)), 'manifest: sha256 == 실제 객체 해시');
assert.ok(man1.dbs[0].parts >= 2, `멀티파트 업로드(parts=${man1.dbs[0].parts})`);
assert.ok(man1.durationMs >= 0 && man1.finishedAt, 'manifest: 소요시간·종료시각');
assert.equal(fs.existsSync(path.join(dataDir, 'backup-state.json')), true, '상태 파일 기록');
const st1 = JSON.parse(fs.readFileSync(path.join(dataDir, 'backup-state.json'), 'utf8'));
assert.equal(st1.lastSuccessDate, '2027-01-02');
assert.equal(st1.lastError, null);

// 압축 해제 → 복원 가능한 SQLite 인지 검증
const restoredPath = path.join(tmp, 'restored-site.db');
fs.writeFileSync(restoredPath, zlib.gunzipSync(mock.objects.get(gzKey)));
{
  const db = new DatabaseSync(restoredPath, { readOnly: true });
  assert.equal(db.prepare('PRAGMA integrity_check').all()[0].integrity_check, 'ok', '복원 DB integrity_check ok');
  assert.equal(Number(db.prepare('SELECT COUNT(*) c FROM articles').get().c), ARTICLES, '복원 DB 기사 수 일치');
  assert.equal(String(db.prepare("SELECT value FROM settings WHERE key='site_name'").get().value), '백업 시험 언론사', '복원 DB 설정 일치');
  db.close();
}
// 비밀값 0노출: 로그·manifest 어디에도 ACCESS/SECRET 문자열이 없다
const allLogs = logs.join('\n');
assert.ok(!allLogs.includes(SECRET) && !allLogs.includes(ACCESS), '로그에 R2 키 없음');
assert.ok(!mock.objects.get(manKey).toString('utf8').includes(SECRET), 'manifest 에 R2 키 없음');
assert.ok(/\[backup\] done site=demo date=2027-01-02 ok/.test(allLogs), '완료 로그');
assert.ok(fs.readdirSync(os.tmpdir()).filter((f) => f.startsWith('onjo-backup-demo-')).length === 0, '임시 스냅샷 파일 정리');

/* ------------------------------ ② 14일 보관 정리 (실제 삭제) ------------------------------ */
// 과거 25일치(2027-01-01~25) 가짜 백업을 버킷에 채운 뒤 2027-02-01 백업 실행
// → 최신 14개 날짜(2027-01-13~25 + 2027-02-01)만 남고 2027-01-01~12(12일치)는 삭제되어야 한다
const oldDates = [];
for (let i = 1; i <= 25; i++) {
  const d = new Date(Date.UTC(2027, 0, i));
  oldDates.push(d.toISOString().slice(0, 10));
  mock.objects.set(`_backups/demo/${oldDates.at(-1)}/site.db.gz`, Buffer.from('old'));
  mock.objects.set(`_backups/demo/${oldDates.at(-1)}/manifest.json`, Buffer.from('{}'));
}
const beforeDel = mock.requests.filter((r) => r.startsWith('DELETE /onjo-backups/_backups/demo/') && !r.includes('uploadId')).length;
const second = await B.runBackupJob({
  site: 'demo', dataDir, dbFiles: ['tenants/demo/site.db'], cfg,
  now: new Date('2027-02-01T04:00:05+09:00'), log: () => {},
});
assert.equal(mock.sigErrors.length, 0, `SigV4 오류 0건(정리 포함): ${mock.sigErrors.join(' | ')}`);
const remainingGroups = [...new Set([...mock.objects.keys()].map((k) => k.split('/')[2]))].sort();
assert.equal(remainingGroups.length, 14, `보관 날짜 그룹 14개 (실제 ${remainingGroups.length})`);
assert.equal(remainingGroups.at(-1), '2027-02-01', '최신(오늘) 그룹 보관');
assert.equal(remainingGroups[0], '2027-01-13', '가장 오래 남은 그룹 = 최신 14개 중 가장 오래된 날짜');
assert.ok(!mock.objects.has('_backups/demo/2027-01-12/site.db.gz') && !mock.objects.has('_backups/demo/2027-01-01/manifest.json'), '14일 초과 옛 백업 삭제');
assert.ok(mock.objects.has('_backups/demo/2027-01-13/site.db.gz'), '14번째 최신 날짜는 보관');
const afterDel = mock.requests.filter((r) => r.startsWith('DELETE /onjo-backups/_backups/demo/') && !r.includes('uploadId')).length;
assert.equal(afterDel - beforeDel, 12 * 2, '삭제한 객체 = 12일치 × 2객체');
assert.equal(second.retention.deletedDates.length, 12, 'manifest: deletedDates 12개');
assert.equal(second.retention.deleteErrors, 0);
assert.equal(second.retention.keptDates.length, 14);

/* ------------------------------ ② 최소 3개 보호 (keepDays=1 → 3개 유지) ------------------------------ */
{
  const third = await B.runBackupJob({
    site: 'demo', dataDir, dbFiles: ['tenants/demo/site.db'], cfg: { ...cfg, keepDays: 1, minKeep: 3 },
    now: new Date('2027-02-02T04:00:05+09:00'), log: () => {},
  });
  const groups = [...new Set([...mock.objects.keys()].map((k) => k.split('/')[2]))].sort();
  assert.equal(groups.length, 3, `keepDays=1 이어도 최소 3개 날짜 보호 (실제 ${groups.length})`);
  assert.deepEqual(groups, ['2027-01-25', '2027-02-01', '2027-02-02']);
  assert.equal(third.retention.deletedDates.length, 12);
}

/* ------------------------------ ② 실패 처리 ------------------------------ */
{
  await assert.rejects(() => B.runBackupJob({
    site: 'demo', dataDir, dbFiles: ['tenants/demo/no-such.db'], cfg,
    now: new Date('2027-02-03T04:00:05+09:00'), log: () => {},
  }), /DB 파일이 없습니다/);
  const st = JSON.parse(fs.readFileSync(path.join(dataDir, 'backup-state.json'), 'utf8'));
  assert.equal(st.lastSuccessDate, '2027-02-02', '실패해도 마지막 성공 날짜 보존');
  assert.equal(st.lastFailureDate, '2027-02-03', '실패 날짜 기록');
  assert.ok(/DB 파일이 없습니다/.test(st.lastError), '실패 사유 기록');
}

/* ------------------------------ ④ 스케줄러 ------------------------------ */
const schedEnv = {
  BACKUP_R2_ENDPOINT: mockEndpoint, BACKUP_R2_BUCKET: BUCKET,
  BACKUP_R2_ACCESS_KEY_ID: ACCESS, BACKUP_R2_SECRET_ACCESS_KEY: SECRET,
  BACKUP_BOOT_DELAY_MS: '1000', BACKUP_RETRY_MINUTES: '1', BACKUP_RETRY_MAX: '2',
};
{
  // 미설정 → 꺼짐
  assert.equal(B.startBackupScheduler({ dataDir, site: 'demo', dbFiles: ['tenants/demo/site.db'], env: {}, log: () => {} }), null, 'BACKUP_R2_* 없으면 꺼짐');
  // 부팅 따라잡기: 상태 파일 없음 + 12:00 KST → bootDelay(1s) 뒤 워커 1회 실행
  const sDir = path.join(tmp, 'sched1'); fs.mkdirSync(sDir, { recursive: true });
  const calls = [];
  const sch = B.startBackupScheduler({
    dataDir: sDir, site: 'demo', dbFiles: () => ['tenants/demo/site.db'], env: schedEnv, log: () => {},
    nowFn: () => new Date('2027-01-02T12:00:00+09:00'),
    spawnWorker: (o) => { calls.push(o); },
  });
  assert.ok(sch, '스케줄러 시작');
  await new Promise((r) => setTimeout(r, 1200));
  assert.equal(calls.length, 1, '부팅 따라잡기 1회 실행');
  assert.equal(calls[0].site, 'demo');
  assert.equal(calls[0].env.ONJO_BACKUP_SITE, 'demo');
  assert.deepEqual(JSON.parse(calls[0].env.ONJO_BACKUP_DBS), ['tenants/demo/site.db']);
  assert.equal(calls[0].env.BACKUP_R2_BUCKET, BUCKET);
  // 실패 → 재시도 예약(1분) … 타이머만 걸리고 즉시 재실행은 없음
  calls[0].onExit(1);
  await new Promise((r) => setTimeout(r, 100));
  assert.equal(calls.length, 1, '실패 직후 즉시 재실행 없음(재시도 대기)');
  sch.stop();
}
{
  // 이미 오늘 성공한 상태 → 부팅 따라잡기 없음
  const sDir = path.join(tmp, 'sched2'); fs.mkdirSync(sDir, { recursive: true });
  fs.writeFileSync(path.join(sDir, 'backup-state.json'), JSON.stringify({ site: 'demo', lastSuccessDate: '2027-01-02' }));
  const calls = [];
  const sch = B.startBackupScheduler({
    dataDir: sDir, site: 'demo', dbFiles: ['tenants/demo/site.db'], env: schedEnv, log: () => {},
    nowFn: () => new Date('2027-01-02T12:00:00+09:00'),
    spawnWorker: (o) => { calls.push(o); },
  });
  await new Promise((r) => setTimeout(r, 1200));
  assert.equal(calls.length, 0, '오늘 이미 성공했으면 재실행하지 않음');
  sch.stop();
}

/* ------------------------------ ④ 워커 자식 프로세스 실동작 ------------------------------ */
{
  const { execFile } = await import('node:child_process');
  const { promisify } = await import('node:util');
  const run = promisify(execFile);
  const workerFile = path.join(path.dirname(new URL(import.meta.url).pathname), '..', 'src', 'backup-worker.mjs');
  const out = await run(process.execPath, ['--disable-warning=ExperimentalWarning', workerFile], {
    env: { ...process.env, ...schedEnv, ONJO_BACKUP_SITE: 'workerchild', ONJO_BACKUP_DATA_DIR: dataDir, ONJO_BACKUP_DBS: JSON.stringify(['tenants/demo/site.db']), BACKUP_PART_BYTES: '65536' },
    timeout: 60000,
  });
  const todayKst = B.kstDateStr(new Date());
  assert.ok(mock.objects.has(`_backups/workerchild/${todayKst}/site.db.gz`), '워커 자식 프로세스: gz 업로드');
  const wm = JSON.parse(mock.objects.get(`_backups/workerchild/${todayKst}/manifest.json`).toString('utf8'));
  assert.equal(wm.dbs[0].integrity, 'ok');
  assert.equal(wm.dbs[0].rowCounts.articles, ARTICLES);
  assert.ok(/\[backup\] done site=workerchild/.test(out.stdout || ''), '워커 stdout 완료 로그');
  assert.equal(mock.sigErrors.length, 0, `워커 SigV4 오류 0: ${mock.sigErrors.join(' | ')}`);
}

mockServer.close();
fs.rmSync(tmp, { recursive: true, force: true });
console.log(`v1527 backup test OK — objects=${mock.objects.size} requests=${mock.requests.length} sigErrors=${mock.sigErrors.length}`);
