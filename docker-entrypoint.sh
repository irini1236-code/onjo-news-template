#!/bin/sh
# News Template — container bootstrap (Railway · Docker · any container host).
#
#   1) Empty DATA_DIR  → auto-provision the demo newspaper from examples/onjodaily.json (온조데일리)
#   2) Tenant has 0 articles → seed the demo articles/banners through the Onjo REST API
#      (test/seed-demo.mjs — the same demo content as `bash test/reset-demo.sh`)
#   3) Start the HTTP server with `exec`, so container stop signals reach Node directly.
#
# All environment variables are optional:
#   PORT              listen port (default 3000 · Railway sets it automatically)
#   HOST              bind address (default 0.0.0.0)
#   DATA_DIR          tenant data root (default <app>/data · mount a volume here for persistence)
#   TENANT            default tenant slug when the Host header matches no registered domain (e.g. onjodaily)
#   AUTO_PROVISION    1 (default) = provision the demo tenant when DATA_DIR has no tenants.json · 0 = off
#   AUTO_SEED_DEMO    1 (default) = seed demo content when the tenant has no articles yet · 0 = off
#   ADMIN_USERNAME / ADMIN_PASSWORD   override the demo admin account while provisioning
#   ONJO_API_KEY      fixed Onjo API key for the provisioned tenant (default: generated, stored in instance.json)
#   SITE_URL          public site URL (default: https://$RAILWAY_PUBLIC_DOMAIN, else the config file value)
set -eu

cd "$(dirname "$0")"

DATA_DIR="${DATA_DIR:-$(pwd)/data}"
export DATA_DIR
# Railway mounts a fresh volume with root ownership. Prepare only the declared data
# directory, then drop privileges before provisioning or starting the application.
if [ "$(id -u)" = "0" ]; then
  mkdir -p "$DATA_DIR"
  chown node:node "$DATA_DIR"
  exec su-exec node:node sh ./docker-entrypoint.sh "$@"
fi
PORT="${PORT:-3000}"
export PORT
export HOST="${HOST:-0.0.0.0}"
AUTO_PROVISION="${AUTO_PROVISION:-1}"
AUTO_SEED_DEMO="${AUTO_SEED_DEMO:-1}"

log() { echo "[entrypoint] $*"; }

# ---------------------------------------------------------------- 1) provision
if [ "$AUTO_PROVISION" = "1" ] && [ ! -f "$DATA_DIR/tenants.json" ] && [ -f examples/onjodaily.json ]; then
  if [ -n "${RAILWAY_PROJECT_ID:-}" ] && [ -z "${ADMIN_PASSWORD:-}" ]; then
    log "ADMIN_PASSWORD must be configured for a fresh Railway deployment"; exit 1
  fi
  log "empty data dir ($DATA_DIR) — provisioning demo newspaper from examples/onjodaily.json"
  set -- --config examples/onjodaily.json --default --json
  if [ -n "${ADMIN_USERNAME:-}" ]; then set -- "$@" --admin-id "$ADMIN_USERNAME"; fi
  if [ -n "${ADMIN_PASSWORD:-}" ]; then set -- "$@" --admin-password "$ADMIN_PASSWORD"; fi
  if [ -n "${ONJO_API_KEY:-}" ]; then set -- "$@" --api-key "$ONJO_API_KEY"; fi
  SITE="${SITE_URL:-}"
  if [ -z "$SITE" ] && [ -n "${RAILWAY_PUBLIC_DOMAIN:-}" ]; then SITE="https://${RAILWAY_PUBLIC_DOMAIN}"; fi
  if [ -n "$SITE" ]; then set -- "$@" --site-url "$SITE"; fi
  PROV_OUT="$(node --disable-warning=ExperimentalWarning provision.mjs "$@")"
  echo "$PROV_OUT" | node -e '
    let s = "";
    process.stdin.on("data", (d) => { s += d; }).on("end", () => {
      try {
        const r = JSON.parse(s);
        console.log("[entrypoint] provisioned " + r.name + " (" + r.slug + ") · type " + r.type.code +
          " · admin " + r.admin.username + " · site " + r.siteUrl);
        console.log("[entrypoint] admin password & API key are stored in " + r.files.instance + " (0600)");
      } catch { console.log(s.slice(0, 1000)); process.exit(1); }
    });
  '
fi

# ---------------------------------------------------------------- 2) demo seed
resolve_slug() {
  if [ -n "${TENANT:-}" ] && [ -f "$DATA_DIR/tenants/$TENANT/site.db" ]; then
    echo "$TENANT"
    return 0
  fi
  node -e '
    try {
      const r = JSON.parse(require("node:fs").readFileSync(process.argv[1], "utf8"));
      console.log(r.default || (r.tenants && r.tenants[0] && r.tenants[0].slug) || "");
    } catch { console.log(""); }
  ' "$DATA_DIR/tenants.json" 2>/dev/null || true
}

count_articles() {
  node -e '
    try {
      const { DatabaseSync } = require("node:sqlite");
      const db = new DatabaseSync(process.argv[1], { readOnly: true });
      const n = db.prepare("SELECT COUNT(*) AS n FROM articles").get().n;
      db.close();
      console.log(Number(n));
    } catch { console.log(0); }
  ' "$1" 2>/dev/null | tail -n 1
}

SLUG=""
if [ -f "$DATA_DIR/tenants.json" ]; then SLUG="$(resolve_slug)"; fi
DB_FILE="$DATA_DIR/tenants/${SLUG:-}/site.db"
NEED_SEED=0
if [ "$AUTO_SEED_DEMO" = "1" ] && [ -n "$SLUG" ] && [ -f "$DB_FILE" ] \
   && [ -f "$DATA_DIR/tenants/$SLUG/instance.json" ] && [ -f test/seed-demo.mjs ]; then
  if [ "$(count_articles "$DB_FILE")" = "0" ]; then NEED_SEED=1; fi
fi

if [ "$NEED_SEED" = "1" ]; then
  log "tenant '$SLUG' has 0 articles — seeding demo content through the Onjo API (test/seed-demo.mjs)"
  HOST=127.0.0.1 node --disable-warning=ExperimentalWarning server.mjs > "$DATA_DIR/.seed-server.log" 2>&1 &
  SEED_PID=$!
  cleanup_seed() { kill "$SEED_PID" 2>/dev/null || true; wait "$SEED_PID" 2>/dev/null || true; }
  trap 'cleanup_seed; exit 143' INT TERM
  ready=0
  i=0
  while [ "$i" -lt 120 ]; do
    if node -e 'fetch("http://127.0.0.1:" + process.argv[1] + "/api/health").then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))' "$PORT" 2>/dev/null; then
      ready=1; break
    fi
    i=$((i + 1)); sleep 0.5
  done
  if [ "$ready" = "1" ]; then
    node --disable-warning=ExperimentalWarning test/seed-demo.mjs \
      --instance "$DATA_DIR/tenants/$SLUG/instance.json" \
      --assets examples/demo-assets \
      --base "http://127.0.0.1:$PORT" | grep -E '^(press|extra|embargo|banner|SEED_RESULT)' || true
  else
    log "server health check timed out — skipping demo seed (see $DATA_DIR/.seed-server.log)"
  fi
  cleanup_seed
  trap - INT TERM
  if [ "$ready" = "1" ]; then
    node --disable-warning=ExperimentalWarning -e '
      const { DatabaseSync } = require("node:sqlite");
      const db = new DatabaseSync(process.argv[1]);
      db.prepare("UPDATE articles SET updated_at = published_at WHERE status = ?").run("published");
      db.prepare("UPDATE articles SET updated_at = ? WHERE id = 4").run(new Date(Date.now() - 5 * 60000).toISOString());
      db.prepare("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run("show_ai_summary", "1");
      db.exec("PRAGMA wal_checkpoint(TRUNCATE)");
      db.close();
      console.log("[entrypoint] demo polish applied (timestamps · show_ai_summary=1)");
    ' "$DB_FILE"
  fi
  rm -f "$DATA_DIR/.seed-server.log"
fi

# ---------------------------------------------------------------- 3) serve
log "starting server on ${HOST}:${PORT} (data: $DATA_DIR${SLUG:+, tenant: $SLUG})"
exec node --disable-warning=ExperimentalWarning server.mjs
