#!/usr/bin/env node
// v15.27: 자동 백업 워커 — 서버 스케줄러(src/backup.mjs)가 하루 1회 자식 프로세스로 실행한다.
//  환경변수: ONJO_BACKUP_SITE · ONJO_BACKUP_DATA_DIR · ONJO_BACKUP_DBS(JSON 배열, DATA_DIR 기준 상대경로)
//            BACKUP_R2_ENDPOINT · BACKUP_R2_BUCKET · BACKUP_R2_ACCESS_KEY_ID · BACKUP_R2_SECRET_ACCESS_KEY
//            (선택) BACKUP_PREFIX · BACKUP_KEEP_DAYS · BACKUP_MIN_KEEP · BACKUP_GZIP_LEVEL · BACKUP_PART_BYTES
//  수동 실행(장애 점검용): node --disable-warning=ExperimentalWarning src/backup-worker.mjs
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { backupConfigFromEnv, runBackupJob } from './backup.mjs';

export async function main(env = process.env, log = (m) => console.log(m)) {
  const cfg = backupConfigFromEnv(env);
  if (!cfg) { log('[backup] worker: BACKUP_R2_* 설정이 없어 종료합니다'); return { skipped: true }; }
  const site = String(env.ONJO_BACKUP_SITE || env.BACKUP_SITE || '').trim();
  const dataDir = String(env.ONJO_BACKUP_DATA_DIR || env.DATA_DIR || '').trim();
  let dbFiles = [];
  try { dbFiles = JSON.parse(env.ONJO_BACKUP_DBS || '[]'); } catch { dbFiles = []; }
  if (!site || !dataDir || !Array.isArray(dbFiles) || !dbFiles.length) {
    throw new Error(`worker 설정 오류: site=${site || '-'} dataDir=${dataDir || '-'} dbs=${JSON.stringify(dbFiles)}`);
  }
  return runBackupJob({ site, dataDir, dbFiles, cfg, now: new Date(), log });
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  main().then(() => process.exit(0)).catch((e) => {
    console.error(`[backup] worker failed: ${e && e.message ? e.message : e}`);
    process.exit(1);
  });
}
