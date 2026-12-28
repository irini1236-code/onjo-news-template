#!/usr/bin/env node
// One-click provisioning engine.
//   node provision.mjs --name "온조데일리" --domain "onjodaily.kr" --type A --color "#1E3A8A" --plan "30GB"
//   node provision.mjs --config examples/onjodaily.json
// Creates: per-tenant SQLite DB, uploads dir, categories, admin account, API key,
// optional sample articles, registry entry, instance.json + env file, and prints a ready-to-run config.

import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import {
  ROOT_DIR, DATA_DIR, TENANTS_DIR, tenantDir, tenantDbPath, tenantUploadsDir,
  isValidSlug, normalizeDomain, loadRegistry, saveRegistry,
} from './src/tenant.mjs';
import { initSchema, setSettings, getAllSettings, DEFAULT_SETTINGS, PLANS, SITE_TYPES } from './src/db.mjs';
import { hashPassword, generateApiKey, generatePassword } from './src/auth.mjs';
import { nowIso, normalizeHex, slugify, parseKstInput } from './src/util.mjs';
import { sniffExt } from './src/uploads.mjs';

const DEFAULT_CATEGORIES = '정치,경제,사회,문화,오피니언,지역';
const CAT_SLUGS = {
  정치: 'politics', 경제: 'economy', 사회: 'society', 문화: 'culture', 오피니언: 'opinion', 지역: 'local',
  스포츠: 'sports', 교육: 'education', 연예: 'entertainment', 생활: 'life', 국제: 'world', 기획: 'feature',
  포토: 'photo', 포토뉴스: 'photo', 영상: 'video', 칼럼: 'column', 특집: 'special',
  세종: 'sejong', 천안: 'cheonan', 아산: 'asan', 충남: 'chungnam',
};

const HELP = `
news-template 자동 개설기 (provision.mjs)

사용법:
  node provision.mjs --name "온조데일리" --domain "onjodaily.kr" [옵션]
  node provision.mjs --config examples/onjodaily.json

필수 옵션:
  --name <제호>                언론사 제호 (예: 온조데일리)
  --domain <도메인>            대표 도메인 (예: onjodaily.kr)

레이아웃 · 디자인:
  --type <A|B|C|D>             레이아웃 타입 — A: 정통 종합형(classic) · B: 모던 와이드형(magazine) · C: 속보 브리핑형(briefing) · D: 트렌디 피드형(feed)  [기본: A]
  --color <#RRGGBB>            대표 색상  [기본: #1E3A8A]
  --plan <20GB|30GB|50GB>      요금 플랜(저장 용량)  [기본: 30GB]
  --tagline "<문구>"           한 줄 소개(태그라인)
  --name-en "<English name>"   영문 제호
  --logo <파일경로|URL>        로고 이미지
  --site-url <URL>             사이트 URL  [기본: https://도메인]
  --categories "정치,경제,..."  초기 카테고리  [기본: ${DEFAULT_CATEGORIES}]
  (설정 파일의 "subcategories": { "지역": ["세종","천안","아산","충남"] } 로 2차 하위 메뉴 개설)
  --slug <슬러그>              내부 인스턴스 슬러그  [기본: 도메인에서 생성]
  --sample-articles <n>        샘플 초기 기사 n건 생성  [기본: 0]

관리자 계정 · API:
  --admin-id <아이디>          관리자 아이디  [기본: admin]
  --admin-password <비밀번호>  관리자 비밀번호  [미지정 시 자동 생성]
  --admin-name <이름>          관리자 표시 이름  [기본: 관리자]
  --api-key <키>               온조 API 키 직접 지정  [미지정 시 onjo_live_… 자동 생성]

법적 표기 정보(푸터·법적 페이지):
  --reg-number --reg-date --publisher --editor --youth-protector
  --address --phone --email --business-number
  --ombudsman "<성명 (연락처)>"   고충처리인 (예: "김도윤 (news@onjodaily.kr)")
  --about-text "<소개문>"         신문사(매체) 소개문 — 비우면 제호·발행인·지역 기반 자동 생성

독자 후원 카드:
  --donation-bank --donation-account --donation-holder --donation-note
  (계좌 정보를 넣으면 후원 카드가 켜집니다. --no-donation 으로 끌 수 있음)

기타:
  --config <file.json>         JSON 설정 파일로 개설 (CLI 옵션이 우선)
  --force                      이미 있으면 데이터 유지 + 설정 갱신
  --reset                      이미 있으면 데이터를 지우고 새로 개설
  --default                    이 인스턴스를 기본 테넌트로 지정
  --json                       결과를 JSON 한 덩어리로 출력 (자동화용)
  -h, --help                   이 도움말
`;

const BOOL_KEYS = new Set(['force', 'reset', 'json', 'default', 'donation', 'no-donation', 'help']);

function parseArgs(argv) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '-h') { out.help = '1'; continue; }
    if (!a.startsWith('--')) { out._.push(a); continue; }
    const eq = a.indexOf('=');
    let key; let val;
    if (eq !== -1) {
      key = a.slice(2, eq); val = a.slice(eq + 1);
    } else {
      key = a.slice(2);
      if (BOOL_KEYS.has(key)) val = '1';
      else if (i + 1 < argv.length && !argv[i + 1].startsWith('--')) val = argv[++i];
      else val = '1';
    }
    out[key] = val;
  }
  return out;
}

function normType(v) {
  const s = String(v ?? '').trim().toLowerCase();
  if (!s) return null;
  if (['a', 'classic', '정통', '정통 종합형', '정통종합형', '종합'].includes(s)) return 'classic';
  if (['b', 'magazine', 'wide', '와이드', '모던 와이드형', '모던와이드형', '매거진'].includes(s)) return 'magazine';
  if (['c', 'briefing', 'brief', '브리핑', '속보 브리핑형', '속보브리핑형'].includes(s)) return 'briefing';
  if (['d', 'feed', 'trendy', '피드', '피드형', '트렌디', '트렌디 피드형', '트렌디피드형', '트렌디 스크롤 피드형'].includes(s)) return 'feed';
  return null;
}

function die(msg, code = 1) {
  console.error(`\n✖ ${msg}\n`);
  process.exit(code);
}

function loadJsonConfig(file) {
  let p = path.resolve(process.cwd(), file);
  if (!fs.existsSync(p)) p = path.resolve(ROOT_DIR, file);
  if (!fs.existsSync(p)) die(`설정 파일을 찾을 수 없습니다: ${file}`);
  try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch (e) { die(`설정 파일(JSON)을 읽을 수 없습니다: ${e.message}`); }
  return {};
}

function buildOptions(cli) {
  const cfg = cli.config ? loadJsonConfig(cli.config) : {};
  const cfgLegal = cfg.legal || {};
  const cfgAdmin = cfg.admin || {};
  const cfgDon = cfg.donation || {};
  const pickCli = (keys) => { for (const k of keys) if (cli[k] !== undefined) return cli[k]; return undefined; };
  const pickCfg = (keys) => { for (const k of keys) if (cfg[k] !== undefined) return cfg[k]; return undefined; };
  const pickBoth = (cliKeys, cfgKeys) => { const a = pickCli(cliKeys); return a !== undefined ? a : pickCfg(cfgKeys || cliKeys); };
  const pickLegal = (cliKey, cfgKey) => (cli[cliKey] !== undefined ? cli[cliKey] : cfgLegal[cfgKey]);

  const o = {};
  o.name = String(pickBoth(['name', 'site-name'], ['name']) ?? '').trim();
  o.domain = normalizeDomain(pickBoth(['domain'], ['domain']) ?? '');
  o.typeRaw = pickBoth(['type', 'layout'], ['type']);
  o.color = pickBoth(['color', 'brand-color'], ['color']);
  o.plan = String(pickBoth(['plan'], ['plan']) ?? '').trim().toUpperCase();
  o.tagline = String(pickBoth(['tagline'], ['tagline']) ?? '').trim();
  o.nameEn = String(pickBoth(['name-en', 'nameEn'], ['nameEn']) ?? '').trim();
  o.siteUrl = String(pickBoth(['site-url', 'siteUrl'], ['siteUrl']) ?? '').trim();
  o.categories = pickBoth(['categories'], ['categories']);
  o.subcategories = pickBoth(['subcategories'], ['subcategories']) || null;
  o.slug = String(pickBoth(['slug'], ['slug']) ?? '').trim().toLowerCase();
  o.logo = pickBoth(['logo'], ['logo']) || '';
  // 심벌 로고(제후 왼쪽에 이름과 함께 표시) — 기본 데모는 공식 온조 SVG(/assets/onjo-logo.svg)
  o.logoMark = pickBoth(['logo-mark', 'logoMark'], ['logoMark']) || '';
  o.sampleRaw = pickBoth(['sample-articles', 'sampleArticles'], ['sampleArticles']);
  o.adminId = String(pickBoth(['admin-id', 'adminId'], ['adminId']) ?? cfgAdmin.id ?? 'admin').trim();
  o.adminPassword = String(pickCli(['admin-password', 'adminPassword']) ?? cfgAdmin.password ?? '');
  o.adminName = String(pickBoth(['admin-name', 'adminName'], ['adminName']) ?? cfgAdmin.name ?? '관리자').trim();
  o.apiKey = String(pickCli(['api-key', 'apiKey']) ?? cfg.apiKey ?? '').trim();
  o.regNumber = pickLegal('reg-number', 'regNumber') || '';
  o.regDate = pickLegal('reg-date', 'regDate') || '';
  o.publisher = pickLegal('publisher', 'publisher') || '';
  o.editor = pickLegal('editor', 'editor') || '';
  o.youthProtector = pickLegal('youth-protector', 'youthProtector') || '';
  o.ombudsman = pickLegal('ombudsman', 'ombudsman') || '';
  o.aboutText = pickLegal('about-text', 'aboutText') || '';
  o.address = pickLegal('address', 'address') || '';
  o.phone = pickLegal('phone', 'phone') || '';
  o.email = pickLegal('email', 'email') || '';
  o.businessNumber = pickLegal('business-number', 'businessNumber') || '';
  o.donationBank = pickBoth(['donation-bank', 'donationBank'], ['donationBank']) ?? cfgDon.bank ?? '';
  o.donationAccount = pickBoth(['donation-account', 'donationAccount'], ['donationAccount']) ?? cfgDon.account ?? '';
  o.donationHolder = pickBoth(['donation-holder', 'donationHolder'], ['donationHolder']) ?? cfgDon.holder ?? '';
  o.donationNote = pickBoth(['donation-note', 'donationNote'], ['donationNote']) ?? cfgDon.note ?? '';
  if (cli['no-donation'] === '1') o.donationEnabled = false;
  else if (cli['donation'] === '1') o.donationEnabled = true;
  else if (cfgDon.enabled !== undefined) o.donationEnabled = !!cfgDon.enabled;
  else o.donationEnabled = undefined;
  o.force = cli.force === '1';
  o.reset = cli.reset === '1';
  o.default = cli.default === '1' || !!cfg.default;
  o.json = cli.json === '1';
  return o;
}

function sampleArticlesFor(name) {
  return [
    {
      title: `${name}, 지역의 목소리를 담는 새 신문으로 출발`,
      subtitle: `지역 밀착 보도와 시민 제보를 중심으로 상시 운영 체제를 갖췄습니다.`,
      body: `${name}이(가) 지역 독자들과 만날 준비를 마치고 공식 출범했습니다.\n\n${name}은(는) 지자체 보도자료와 현장 취재, 독자 제보를 바탕으로 지역의 정치·경제·사회·문화 소식을 빠르고 정확하게 전달하는 데 집중합니다.\n\n독자 여러분의 제보가 곧 좋은 기사의 출발점입니다. 제보 창구를 통해 지역 곳곳의 소식을 언제든 알려주세요.`,
      reporter: `${name} 편집국`, is_top: 1,
    },
    {
      title: `독자 제보가 뉴스가 됩니다… ${name} 제보 창구 상시 운영`,
      subtitle: `‘기사 제보’ 페이지에서 온라인으로 간편하게 접수, 취재진이 직접 확인합니다.`,
      body: `${name}은(는) 독자 제보가 지역 언론의 가장 중요한 취재 자원이라고 보고, 온라인 제보 창구를 상시 운영합니다.\n\n제보는 이름·연락처·제목·내용을 입력해 접수하면 되고, 접수된 내용은 관리자 CMS의 제보 관리 메뉴에서 취재진이 직접 확인합니다.\n\n제보자의 신원과 제보 내용은 철저히 보호됩니다.`,
      reporter: `${name} 편집국`, is_top: 0,
    },
    {
      title: `${name} 기사, 포털 검색과 RSS로 자동 유통`,
      subtitle: `사이트맵·RSS·구글 뉴스 메타태그를 자동 생성해 포털 노출을 지원합니다.`,
      body: `${name}은(는) 기사가 등록되는 즉시 포털 검색과 RSS 구독자에게 전달될 수 있도록 검색 최적화(SEO) 기능을 기본 탑재했습니다.\n\n사이트맵(/sitemap.xml), RSS(/rss.xml), robots.txt가 자동으로 생성되며, 네이버 서치어드바이저와 구글 서치콘솔 소유확인 코드는 관리자 설정에서 입력할 수 있습니다.\n\n기사 자동화 솔루션과 연동하면 보도자료 수신부터 기사 송고까지 한 흐름으로 처리됩니다.`,
      reporter: `${name} 편집국`, is_top: 0,
    },
    {
      title: `지역의 크고 작은 소식, 꾸준히 전하겠습니다`,
      subtitle: `현장의 목소리를 가까이에서 듣는 지역 언론이 되겠습니다.`,
      body: `${name}은(는) 지역의 크고 작은 소식을 꾸준히 전하겠습니다. 행정·의회 소식부터 주민들의 이야기까지, 현장의 목소리를 가까이에서 듣겠습니다.\n\n독자 여러분의 관심과 제보가 ${name}을(를) 만듭니다. 많은 성원 부탁드립니다.`,
      reporter: `${name} 편집국`, is_top: 0,
    },
  ];
}

async function main() {
  const cli = parseArgs(process.argv.slice(2));
  if (cli.help === '1' || cli.help === true) { console.log(HELP); return; }
  const o = buildOptions(cli);

  // ---------- validation ----------
  if (!o.name) die('제호(--name)를 입력하세요. 예: --name "온조데일리"');
  if (!o.domain || !/^[a-z0-9][a-z0-9.-]*\.[a-z]{2,}$/.test(o.domain)) die(`도메인(--domain)을 올바르게 입력하세요. 예: --domain "onjodaily.kr" (받은 값: "${o.domain || ''}")`);
  const typeRawGiven = o.typeRaw !== undefined && String(o.typeRaw).trim() !== '';
  const typeGiven = typeRawGiven ? normType(o.typeRaw) : undefined;
  if (typeRawGiven && !typeGiven) die(`레이아웃 타입(--type)은 A(classic·정통 종합형) / B(magazine·모던 와이드형) / C(briefing·속보 브리핑형) / D(feed·트렌디 피드형) 중 하나입니다.`);
  const colorRawGiven = o.color !== undefined && String(o.color).trim() !== '';
  const colorGiven = colorRawGiven ? normalizeHex(o.color) : undefined;
  if (colorRawGiven && !colorGiven) die(`대표 색상(--color)은 #RRGGBB 형식이어야 합니다. (받은 값: "${o.color}")`);
  const planGiven = o.plan ? String(o.plan).trim().toUpperCase() : undefined;
  if (planGiven && !PLANS[planGiven]) die(`요금 플랜(--plan)은 ${Object.keys(PLANS).join(' / ')} 중 하나입니다. (받은 값: "${o.plan}")`);
  if (o.adminId.length < 2 || !/^[A-Za-z0-9_.-]+$/.test(o.adminId)) die('관리자 아이디는 영문·숫자·._- 2자 이상이어야 합니다.');
  if (o.adminPassword && o.adminPassword.length < 6) die('관리자 비밀번호는 6자 이상이어야 합니다.');
  if (o.apiKey && !/^[A-Za-z0-9._-]{16,128}$/.test(o.apiKey)) die('API 키(--api-key)는 영문·숫자·._- 16자 이상이어야 합니다.');
  if (o.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(o.email)) die('이메일 형식이 올바르지 않습니다.');

  let slug = o.slug || o.domain.split('.')[0].replace(/^www\./, '');
  slug = slugify(slug).replace(/[^a-z0-9-]/g, '') || 'site';
  if (!isValidSlug(slug)) die(`슬러그(--slug)는 소문자 영문·숫자·하이픈 2~40자여야 합니다. (값: "${slug}")`);

  const siteUrl = (o.siteUrl ? o.siteUrl.replace(/\/+$/, '') : `https://${o.domain}`);
  if (!/^https?:\/\//i.test(siteUrl)) die('사이트 URL(--site-url)은 http:// 또는 https://로 시작해야 합니다.');

  const catList = (Array.isArray(o.categories) ? o.categories.join(',') : String(o.categories || DEFAULT_CATEGORIES))
    .split(/[,\n]/).map((s) => s.trim()).filter(Boolean).slice(0, 20);
  if (!catList.length) die('카테고리(--categories)를 최소 1개 지정하세요.');

  const sampleCountRaw = o.sampleRaw === undefined ? 0 : parseInt(o.sampleRaw, 10);
  const sampleCount = Number.isFinite(sampleCountRaw) ? Math.max(0, Math.min(4, sampleCountRaw)) : 0;

  const dir = tenantDir(slug);
  const exists = fs.existsSync(tenantDbPath(slug));
  if (exists && !o.force && !o.reset) {
    die(`이미 개설된 슬러그입니다: "${slug}"\n  · 설정을 갱신하려면 --force\n  · 데이터를 지우고 새로 개설하려면 --reset`);
  }
  if (exists && o.reset) {
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) { die(`기존 인스턴스를 삭제할 수 없습니다: ${e.message}`); }
  }

  // ---------- create / open ----------
  fs.mkdirSync(tenantUploadsDir(slug), { recursive: true });
  const dbPath = tenantDbPath(slug);
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  initSchema(db);

  const now = nowIso();
  const createdAt = exists && o.force && fs.existsSync(path.join(dir, 'tenant.json'))
    ? (JSON.parse(fs.readFileSync(path.join(dir, 'tenant.json'), 'utf8')).createdAt || now)
    : now;

  const curSettings = getAllSettings(db);
  const isFreshOrReset = !exists || o.reset;

  // Explicit options win; on --force (update mode) keep whatever the tenant already has.
  const type = typeGiven || (isFreshOrReset ? 'classic' : (curSettings.site_type || 'classic'));
  const color = colorGiven || (isFreshOrReset ? '#1E3A8A' : (curSettings.brand_color || '#1E3A8A'));
  const plan = planGiven || (isFreshOrReset ? '30GB' : (curSettings.plan || '30GB'));

  // logo copy
  let logoUrl = o.force && !o.reset ? curSettings.logo_url : '';
  if (o.logo) {
    if (/^https?:\/\//i.test(o.logo)) logoUrl = o.logo;
    else {
      const lp = path.resolve(process.cwd(), o.logo);
      if (!fs.existsSync(lp)) die(`로고 파일을 찾을 수 없습니다: ${o.logo}`);
      const data = fs.readFileSync(lp);
      const ext = sniffExt(data);
      if (!ext || !['jpg', 'png', 'gif', 'webp'].includes(ext)) die('로고 파일은 JPG·PNG·GIF·WebP 이미지여야 합니다.');
      const logoDir = path.join(tenantUploadsDir(slug), 'brand');
      fs.mkdirSync(logoDir, { recursive: true });
      const logoName = `logo.${ext}`;
      fs.writeFileSync(path.join(logoDir, logoName), data);
      logoUrl = `/uploads/brand/${logoName}`;
    }
  }

  // API key: keep on --force, use --api-key when given, generate otherwise
  let apiKey = o.force && !o.reset && curSettings.api_key ? curSettings.api_key : (o.apiKey || generateApiKey());

  // admin account
  let adminPassword = o.adminPassword;
  const existingAdmin = db.prepare('SELECT * FROM users WHERE username = ?').get(o.adminId);
  let adminCreated = false;
  if (isFreshOrReset || !existingAdmin) {
    if (!adminPassword) adminPassword = generatePassword(12);
    if (existingAdmin) {
      db.prepare('UPDATE users SET password_hash = ?, display_name = ? WHERE id = ?').run(hashPassword(adminPassword), o.adminName, existingAdmin.id);
    } else {
      db.prepare('INSERT INTO users (username, password_hash, display_name, role, created_at) VALUES (?, ?, ?, ?, ?)')
        .run(o.adminId, hashPassword(adminPassword), o.adminName, 'admin', now);
    }
    adminCreated = true;
  } else if (adminPassword) {
    db.prepare('UPDATE users SET password_hash = ?, display_name = ? WHERE id = ?').run(hashPassword(adminPassword), o.adminName, existingAdmin.id);
  } else {
    adminPassword = '(기존 비밀번호 유지)';
  }

  const donationGiven = o.donationEnabled !== undefined || !!o.donationAccount;
  const donationEnabled = donationGiven
    ? (o.donationEnabled !== undefined ? o.donationEnabled : !!o.donationAccount)
    : (!isFreshOrReset && curSettings.donation_enabled === '1');

  const settingsUpdate = {
    site_name: o.name,
    site_name_en: o.nameEn,
    tagline: o.tagline || `${o.name} — 지역의 오늘을 기록합니다`,
    domain: o.domain,
    site_url: siteUrl,
    logo_url: logoUrl,
    logo_mark_url: o.logoMark,
    brand_color: color,
    site_type: type,
    reg_number: o.regNumber,
    reg_date: o.regDate,
    publisher: o.publisher,
    editor: o.editor,
    youth_protector: o.youthProtector,
    ombudsman: o.ombudsman,
    about_text: o.aboutText,
    address: o.address,
    phone: o.phone,
    email: o.email,
    business_number: o.businessNumber,
    plan,
    api_key: apiKey,
    donation_enabled: donationEnabled ? '1' : '0',
    donation_bank: o.donationBank,
    donation_account: o.donationAccount,
    donation_holder: o.donationHolder,
    donation_note: o.donationNote,
  };
  // On --force (update mode), don't wipe fields the user left empty
  if (exists && o.force && !o.reset) {
    for (const [k, v] of Object.entries(settingsUpdate)) {
      if (v === '' && curSettings[k] !== undefined && curSettings[k] !== '') delete settingsUpdate[k];
    }
    if (!o.tagline) delete settingsUpdate.tagline;
  }
  if (!('site_name_en' in settingsUpdate)) settingsUpdate.site_name_en = curSettings.site_name_en || '';
  setSettings(db, settingsUpdate);

  // categories (only when creating fresh)
  const catRows = [];
  if (isFreshOrReset) {
    db.exec('DELETE FROM categories');
    const insertCat = db.prepare('INSERT INTO categories (slug, name, sort, created_at) VALUES (?, ?, ?, ?)');
    const insertChild = db.prepare('INSERT INTO categories (slug, name, sort, parent_id, created_at) VALUES (?, ?, ?, ?, ?)');
    const used = new Set();
    catList.forEach((catName, i) => {
      let cslug = CAT_SLUGS[catName] || slugify(catName) || `cat${i + 1}`;
      while (used.has(cslug)) cslug = `${cslug}-${i + 1}`;
      used.add(cslug);
      insertCat.run(cslug, catName, i, now);
      catRows.push({ slug: cslug, name: catName, sort: i });
    });
    // 2차 하위 카테고리 예: { "지역": ["세종", "천안", "아산", "충남"] }
    if (o.subcategories && typeof o.subcategories === 'object') {
      const entries = Array.isArray(o.subcategories)
        ? o.subcategories
        : Object.entries(o.subcategories).map(([parent, children]) => ({ parent, children }));
      for (const entry of entries) {
        const parentKey = String(entry.parent || '').trim();
        const parentRow = db.prepare('SELECT * FROM categories WHERE name = ? OR slug = ?').get(parentKey, parentKey);
        if (!parentRow) continue;
        const list = Array.isArray(entry.children) ? entry.children : [];
        let si = 0;
        for (const child of list) {
          const nm = String((typeof child === 'string' ? child : (child && child.name)) || '').trim();
          if (!nm) continue;
          let cslug = slugify(String((child && child.slug) || CAT_SLUGS[nm] || nm)) || `sub${si + 1}`;
          while (used.has(cslug)) cslug = `${cslug}-${si + 1}`;
          used.add(cslug);
          insertChild.run(cslug, nm, si, parentRow.id, now);
          catRows.push({ slug: cslug, name: nm, sort: si, parent: parentRow.slug, parentName: parentRow.name });
          si += 1;
        }
      }
    }
  } else {
    for (const c of db.prepare('SELECT slug, name, sort, parent_id FROM categories ORDER BY sort ASC, id ASC').all()) catRows.push({ slug: c.slug, name: c.name, sort: Number(c.sort), parentId: c.parent_id });
  }

  // sample articles (only when fresh/reset and requested)
  let samplesInserted = 0;
  if (isFreshOrReset && sampleCount > 0) {
    const cats = db.prepare('SELECT id FROM categories ORDER BY sort ASC, id ASC').all();
    const templates = sampleArticlesFor(o.name);
    const ins = db.prepare(`INSERT INTO articles (external_id, title, subtitle, body, category_id, reporter, reporter_email, status, embargo_at, published_at, created_at, updated_at, image, image_caption, image_credit, is_top, is_breaking, body_prefix, article_type, video_url, video_orientation, views, source)
      VALUES (NULL, ?, ?, ?, ?, ?, '', 'published', NULL, ?, ?, ?, '', '', '', ?, 0, 1, 'news', '', '', ?, 'provision')`);
    for (let i = 0; i < sampleCount; i++) {
      const tpl = templates[i % templates.length];
      const catId = cats.length ? cats[i % cats.length].id : null;
      const ts = new Date(Date.now() - (sampleCount - 1 - i) * 36e5).toISOString();
      ins.run(tpl.title, tpl.subtitle, tpl.body, catId, tpl.reporter, ts, ts, ts, tpl.is_top ? 1 : 0, 0);
      samplesInserted += 1;
    }
  }

  // tenant.json + instance.json + env
  const tenantMeta = {
    slug, name: o.name, domain: o.domain, siteUrl, plan, siteType: type,
    createdAt, updatedAt: now,
  };
  fs.writeFileSync(path.join(dir, 'tenant.json'), JSON.stringify(tenantMeta, null, 2) + '\n');

  const instance = {
    slug,
    name: o.name,
    domain: o.domain,
    siteUrl,
    adminUrl: `${siteUrl}/admin`,
    loginUrl: `${siteUrl}/admin/login`,
    apiBase: `${siteUrl}/api/onjo`,
    type: { key: type, code: SITE_TYPES[type].code, name: SITE_TYPES[type].name, en: SITE_TYPES[type].en },
    brandColor: color,
    plan,
    admin: { username: o.adminId, password: adminPassword, name: o.adminName, created: adminCreated },
    apiKey,
    dbPath,
    uploadsDir: tenantUploadsDir(slug),
    categories: catRows,
    sampleArticles: samplesInserted,
    createdAt,
    run: `TENANT=${slug} PORT=3000 node server.mjs`,
  };
  const instPath = path.join(dir, 'instance.json');
  fs.writeFileSync(instPath, JSON.stringify(instance, null, 2) + '\n', { mode: 0o600 });
  const envPath = path.join(dir, 'env');
  fs.writeFileSync(envPath, [
    `# ${o.name} (${o.domain}) — generated by provision.mjs at ${now}`,
    `TENANT=${slug}`,
    `SITE_URL=${siteUrl}`,
    `ADMIN_USERNAME=${o.adminId}`,
    `ADMIN_PASSWORD=${adminPassword}`,
    `API_KEY=${apiKey}`,
    '',
  ].join('\n'), { mode: 0o600 });
  try { fs.chmodSync(instPath, 0o600); fs.chmodSync(envPath, 0o600); } catch { /* ignore */ }

  // registry
  const reg = loadRegistry();
  const entry = { slug, name: o.name, domain: o.domain, plan, site_type: type, createdAt, dir };
  const idx = reg.tenants.findIndex((t) => t.slug === slug);
  if (idx === -1) reg.tenants.push(entry); else reg.tenants[idx] = entry;
  if (o.default || !reg.default) reg.default = slug;
  saveRegistry(reg);

  try { db.exec('PRAGMA wal_checkpoint(TRUNCATE);'); } catch { /* ignore */ }
  db.close();

  const result = {
    ok: true,
    mode: !exists ? 'created' : (o.reset ? 'reset' : 'updated'),
    slug, name: o.name, domain: o.domain, siteUrl,
    type: instance.type, brandColor: color, plan,
    dir, dbPath, uploadsDir: instance.uploadsDir,
    admin: instance.admin, apiKey,
    categories: catRows,
    sampleArticles: samplesInserted,
    urls: {
      site: `${siteUrl}/`, admin: `${siteUrl}/admin`, login: `${siteUrl}/admin/login`,
      apiArticles: `${siteUrl}/api/onjo/articles`, apiBanners: `${siteUrl}/api/onjo/banners`,
      health: `${siteUrl}/api/health`, sitemap: `${siteUrl}/sitemap.xml`, rss: `${siteUrl}/rss.xml`,
    },
    local: {
      run: instance.run,
      localUrl: `http://localhost:${process.env.PORT || 3000}/`,
      localAdminUrl: `http://localhost:${process.env.PORT || 3000}/admin`,
      hostHeaderTest: `curl -H "Host: ${o.domain}" http://localhost:${process.env.PORT || 3000}/api/health`,
    },
    files: { instance: instPath, env: envPath, registry: path.join(DATA_DIR, 'tenants.json') },
  };

  if (o.json) { console.log(JSON.stringify(result)); return; }

  const line = '─'.repeat(64);
  console.log(`\n✔ ${o.name} 개설 ${result.mode === 'created' ? '완료' : (result.mode === 'reset' ? '재개설 완료' : '설정 갱신 완료')}`);
  console.log(line);
  console.log(`  제호            ${o.name}  (${o.domain})`);
  console.log(`  레이아웃 타입    타입 ${instance.type.code} · ${instance.type.name} (${instance.type.key})`);
  console.log(`  대표 색상        ${color}`);
  console.log(`  요금 플랜        ${plan}`);
  console.log(`  사이트 URL       ${siteUrl}/`);
  console.log(`  관리자 CMS       ${siteUrl}/admin`);
  console.log(`  데이터 폴더      ${dir}`);
  console.log(`  데이터베이스     ${dbPath}`);
  console.log(`  업로드 폴더      ${instance.uploadsDir}`);
  console.log(`  카테고리         ${catRows.map((c) => `${c.name}(${c.slug})`).join(', ')}`);
  if (samplesInserted) console.log(`  샘플 기사        ${samplesInserted}건 생성`);
  console.log(line);
  console.log(`  관리자 아이디    ${o.adminId}`);
  console.log(`  관리자 비밀번호  ${adminPassword}${adminCreated ? '   (최초 1회만 표시 · instance.json에도 저장됨)' : ''}`);
  console.log(`  온조 API 키      ${apiKey}`);
  console.log(`  API 인증 헤더    X-API-Key: ${apiKey}`);
  console.log(line);
  console.log('  바로 기동:');
  console.log(`    cd ${ROOT_DIR}`);
  console.log(`    ${instance.run}`);
  console.log('  (또는 저장소 루트에서 node server.mjs — 기본 테넌트로 기동됩니다)');
  console.log(`  상태 확인:  curl -H "Host: ${o.domain}" http://localhost:${process.env.PORT || 3000}/api/health`);
  console.log(`  인스턴스 설정 파일: ${instPath}`);
  console.log('');
}

main().catch((err) => { console.error(err); process.exit(1); });
