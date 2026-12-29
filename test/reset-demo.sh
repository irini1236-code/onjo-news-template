#!/usr/bin/env bash
# Re-creates the demo tenant (온조데일리) from examples/onjodaily.json and seeds demo content
# through the Onjo REST API. Usage: bash test/reset-demo.sh
set -euo pipefail
cd "$(dirname "$0")/.."

NODE_BIN_DIR="${NODE_BIN_DIR:-/workspace/.local/node24/bin}"
export PATH="$NODE_BIN_DIR:$PATH"
PORT="${PORT:-3100}"
NODE="node --disable-warning=ExperimentalWarning"

$NODE provision.mjs --config examples/onjodaily.json --reset --json > /dev/null
echo "[reset-demo] provisioned 온조데일리 (classic / #1E3A8A / 30GB)"

TENANT=onjodaily PORT="$PORT" $NODE server.mjs > .server-seed.log 2>&1 &
SPID=$!
stop() { kill "$SPID" 2>/dev/null || true; wait "$SPID" 2>/dev/null || true; }
trap stop EXIT
for i in $(seq 1 40); do
  if curl -s -m 1 "http://127.0.0.1:$PORT/api/health" > /dev/null 2>&1; then break; fi
  sleep 0.25
done

$NODE test/seed-demo.mjs --instance data/tenants/onjodaily/instance.json --assets examples/demo-assets --base "http://127.0.0.1:$PORT" | grep -E "^\[|press|extra|embargo|banner|pol|local" || true
stop
trap - EXIT

# Demo polish: published articles keep updated_at == published_at except #4 (shows "수정" time),
# and the ✨ AI 3-line summary box is switched ON for the demo newsroom.
$NODE -e "
const { DatabaseSync } = require('node:sqlite');
const db = new DatabaseSync('data/tenants/onjodaily/site.db');
db.exec(\"UPDATE articles SET updated_at = published_at WHERE status = 'published'\");
db.prepare('UPDATE articles SET updated_at = ? WHERE id = 4').run(new Date(Date.now() - 5 * 60000).toISOString());
db.prepare(\"INSERT INTO settings (key, value) VALUES ('show_ai_summary', '1') ON CONFLICT(key) DO UPDATE SET value = '1'\").run();
db.prepare(\"UPDATE users SET role = 'hq' WHERE username = 'admin'\").run(); /* v14.21: 데모 언론사 관리자 = 온조 본사 계정(role hq) — E2E 전체 관리자 기능 검증용 */
console.log('[reset-demo] timestamps polished · show_ai_summary=1');
"
