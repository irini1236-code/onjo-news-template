// v15.33: 고객사 ‘기사 자동 수신 설정’ — 온조 기사방 자동 수신 매핑 규칙 저장소(SQLite hub_subscriptions)
//   · 왼쪽(받을 조건): 지역(광역→하위) · 기관 유형 5종 · 분야 태그 9종 · 산하기관 포함
//   · 오른쪽(내 신문사 꽂을 자리): 우리 카테고리(categories) · 담당 기자(users reporter/admin) · 활성 ON/OFF
//   · 이번 단계는 매핑 저장·조회·미리보기(dry-run)까지 — 실제 자동 pulling/송고는 연결하지 않는다(이중 송고 방지)

import { listCategories } from './db.mjs';
import { activeReporterAccounts } from './store.mjs';
import {
  HUB_REGIONS,
  HUB_REGION_SET,
  HUB_ORG_TYPES,
  HUB_TOPIC_TAGS,
  normalizeHubOrgTypes,
  normalizeHubTopicTags,
  parseJsonArray,
  describeSubscriptionRule,
} from './taxonomy.mjs';

function str(v, max = 200) {
  return String(v ?? '').trim().slice(0, max);
}

function nowIso(now) {
  if (typeof now === 'function') now = now();
  if (now instanceof Date) return now.toISOString();
  return typeof now === 'string' && now ? now : new Date().toISOString();
}

export function ensureHubSubscriptionSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS hub_subscriptions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      region_primary TEXT NOT NULL DEFAULT '',
      region_secondary TEXT NOT NULL DEFAULT '',
      org_types TEXT NOT NULL DEFAULT '[]',
      topic_tags TEXT NOT NULL DEFAULT '[]',
      include_subsidiary INTEGER NOT NULL DEFAULT 1 CHECK (include_subsidiary IN (0,1)),
      category_id INTEGER DEFAULT NULL,
      reporter_user_id INTEGER DEFAULT NULL,
      active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0,1)),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);
  try { db.exec('CREATE INDEX IF NOT EXISTS idx_hub_subscriptions_active ON hub_subscriptions(active)'); } catch { /* ignore */ }
}

function rowToRule(row) {
  return {
    id: Number(row.id),
    region_primary: row.region_primary || '',
    region_secondary: row.region_secondary || '',
    org_types: normalizeHubOrgTypes(parseJsonArray(row.org_types)),
    topic_tags: normalizeHubTopicTags(parseJsonArray(row.topic_tags)),
    include_subsidiary: Number(row.include_subsidiary) !== 0,
    category_id: row.category_id == null ? null : Number(row.category_id),
    reporter_user_id: row.reporter_user_id == null ? null : Number(row.reporter_user_id),
    active: Number(row.active) === 1,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

export function listHubSubscriptions(db) {
  ensureHubSubscriptionSchema(db);
  return db.prepare('SELECT * FROM hub_subscriptions ORDER BY id ASC').all().map(rowToRule);
}

export function getHubSubscription(db, id) {
  ensureHubSubscriptionSchema(db);
  const row = db.prepare('SELECT * FROM hub_subscriptions WHERE id = ?').get(Number(id) || 0);
  return row ? rowToRule(row) : null;
}

/** 카테고리 목록(1차 → 2차 순, 표시용 계층 이름 포함). */
export function categoryChoices(db) {
  let cats = [];
  try { cats = listCategories(db) || []; } catch { cats = []; }
  const byId = new Map(cats.map((c) => [Number(c.id), c]));
  return cats.map((c) => {
    const parent = c.parent_id != null ? byId.get(Number(c.parent_id)) : null;
    return {
      id: Number(c.id),
      name: String(c.name || ''),
      label: parent ? `${parent.name} > ${c.name}` : String(c.name || ''),
      parent_id: c.parent_id == null ? null : Number(c.parent_id),
    };
  });
}

/** 담당 기자 후보 — 실제 users 의 현직 reporter → admin 계정만(reader·hq 제외). */
export function reporterChoices(db) {
  try {
    return activeReporterAccounts(db).map((u) => ({
      id: Number(u.id),
      name: u.name || u.email || ('회원#' + u.id),
      role: u.role || '',
      label: `${u.name || u.email || ('회원#' + u.id)} (${u.role === 'admin' ? '관리자' : '기자'})`,
    }));
  } catch {
    return [];
  }
}

/**
 * 규칙 저장(새로 만들기 또는 id 가 있으면 수정).
 *  · 지역은 허브의 19개 분류 또는 빈 값(전체)
 *  · 기관 유형·분야는 정해진 이름만(빈 배열 = 전체)
 *  · 카테고리·담당 기자는 이 사이트에 실제 있는 값만
 */
export function saveHubSubscription(db, input = {}, { now } = {}) {
  ensureHubSubscriptionSchema(db);
  const ts = nowIso(now);
  const id = Number(input.id) > 0 ? Number(input.id) : null;
  const existing = id ? db.prepare('SELECT * FROM hub_subscriptions WHERE id = ?').get(id) : null;
  if (id && !existing) throw new Error('수신 규칙을 찾을 수 없습니다.');

  const regionPrimary = str(input.region_primary, 20);
  if (regionPrimary && !HUB_REGION_SET.has(regionPrimary)) throw new Error('지역은 중앙 또는 18개 시·도에서 골라 주세요.');
  const regionSecondary = str(input.region_secondary, 80);

  const orgTypes = normalizeHubOrgTypes(Array.isArray(input.org_types) ? input.org_types : [input.org_types]);
  const topicTags = normalizeHubTopicTags(Array.isArray(input.topic_tags) ? input.topic_tags : [input.topic_tags]);

  const includeSubsidiary = input.include_subsidiary === undefined
    ? 1
    : (input.include_subsidiary === true || input.include_subsidiary === 1 || input.include_subsidiary === '1' || input.include_subsidiary === 'on' || input.include_subsidiary === 'true' ? 1 : 0);
  const active = input.active === undefined
    ? 1
    : (input.active === true || input.active === 1 || input.active === '1' || input.active === 'on' || input.active === 'true' ? 1 : 0);

  let categoryId = null;
  if (input.category_id !== undefined && input.category_id !== null && String(input.category_id).trim() !== '') {
    const n = Number(input.category_id);
    if (!Number.isInteger(n) || n <= 0) throw new Error('우리 카테고리를 확인해 주세요.');
    const cat = db.prepare('SELECT id FROM categories WHERE id = ?').get(n);
    if (!cat) throw new Error('우리 카테고리를 찾을 수 없습니다.');
    categoryId = n;
  }
  let reporterUserId = null;
  if (input.reporter_user_id !== undefined && input.reporter_user_id !== null && String(input.reporter_user_id).trim() !== '') {
    const n = Number(input.reporter_user_id);
    const ok = reporterChoices(db).some((u) => u.id === n);
    if (!ok) throw new Error('담당 기자는 현직 기자·관리자 계정에서 골라 주세요.');
    reporterUserId = n;
  }

  const orgJson = JSON.stringify(orgTypes);
  const topicJson = JSON.stringify(topicTags);

  if (id) {
    db.prepare(
      `UPDATE hub_subscriptions SET
         region_primary = ?, region_secondary = ?, org_types = ?, topic_tags = ?, include_subsidiary = ?,
         category_id = ?, reporter_user_id = ?, active = ?, updated_at = ?
       WHERE id = ?`,
    ).run(regionPrimary, regionSecondary, orgJson, topicJson, includeSubsidiary, categoryId, reporterUserId, active, ts, id);
    return { id, created: false, rule: getHubSubscription(db, id) };
  }
  const res = db
    .prepare(
      `INSERT INTO hub_subscriptions
         (region_primary, region_secondary, org_types, topic_tags, include_subsidiary, category_id, reporter_user_id, active, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(regionPrimary, regionSecondary, orgJson, topicJson, includeSubsidiary, categoryId, reporterUserId, active, ts, ts);
  const newId = Number(res.lastInsertRowid);
  return { id: newId, created: true, rule: getHubSubscription(db, newId) };
}

export function toggleHubSubscription(db, id, { now } = {}) {
  ensureHubSubscriptionSchema(db);
  const row = db.prepare('SELECT id, active FROM hub_subscriptions WHERE id = ?').get(Number(id) || 0);
  if (!row) return null;
  const next = Number(row.active) === 1 ? 0 : 1;
  db.prepare('UPDATE hub_subscriptions SET active = ?, updated_at = ? WHERE id = ?').run(next, nowIso(now), row.id);
  return getHubSubscription(db, row.id);
}

export function deleteHubSubscription(db, id) {
  ensureHubSubscriptionSchema(db);
  const res = db.prepare('DELETE FROM hub_subscriptions WHERE id = ?').run(Number(id) || 0);
  return Number(res.changes) > 0;
}

/** 화면·미리보기용 데이터 — 규칙에 카테고리명·기자명을 붙이고 dry-run 요약을 만든다. */
export function hubSubscriptionPageData(db) {
  ensureHubSubscriptionSchema(db);
  const rules = listHubSubscriptions(db);
  const cats = categoryChoices(db);
  const reporters = reporterChoices(db);
  const catById = new Map(cats.map((c) => [c.id, c]));
  const repById = new Map(reporters.map((r) => [r.id, r]));
  const rows = rules.map((r) => {
    const cat = r.category_id != null ? catById.get(r.category_id) : null;
    const rep = r.reporter_user_id != null ? repById.get(r.reporter_user_id) : null;
    return {
      ...r,
      category_label: cat ? cat.label : '',
      reporter_label: rep ? rep.name : '',
      reporter_role: rep ? rep.role : '',
      summary: describeSubscriptionRule(r, { categoryName: cat ? cat.label : '', reporterName: rep ? rep.name : '' }),
    };
  });
  return {
    rules: rows,
    count: rows.length,
    activeCount: rows.filter((r) => r.active).length,
    categories: cats,
    reporters,
    regions: HUB_REGIONS,
    orgTypes: HUB_ORG_TYPES,
    topics: HUB_TOPIC_TAGS,
    dryRun: true,
  };
}
