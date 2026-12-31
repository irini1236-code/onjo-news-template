#!/usr/bin/env bash
# Starts the demo server on 127.0.0.1:3100, runs the full E2E suite (Playwright/Python), and stops the server.
# Usage: bash test/run-e2e.sh  (E2E_PART=1 앞부분 / E2E_PART=2 뒷부분 / 미지정 전체)
set -u
cd "$(dirname "$0")/.."

NODE_BIN_DIR="${NODE_BIN_DIR:-/workspace/.local/node24/bin}"
export PATH="$NODE_BIN_DIR:$PATH"
export LD_LIBRARY_PATH="${LD_LIBRARY_PATH:-/workspace/scratch/onjo-web-deps/root/usr/lib/x86_64-linux-gnu}"
PORT="${PORT:-3100}"
# v14.20: 본사 전용 홈 모듈 관리(/admin/layout) 잠금 해제 키 — E2E 에서만 기본값을 둔다
export ONJO_HQ_KEY="${ONJO_HQ_KEY:-onjo-hq-e2e}"
# v14.86: E2E 시험 기사 저장 훅이 실제 IndexNow(api.indexnow.org)로 나가지 않게 시험용 종점(즉시 실패)으로 돌린다
export INDEXNOW_ENDPOINT="${INDEXNOW_ENDPOINT:-http://127.0.0.1:9/__e2e_indexnow_disabled__}"

TENANT=onjodaily PORT="$PORT" node --disable-warning=ExperimentalWarning server.mjs > .server-e2e.log 2>&1 &
SPID=$!
cleanup() { kill "$SPID" 2>/dev/null; wait "$SPID" 2>/dev/null; }
trap cleanup EXIT

for i in $(seq 1 40); do
  if curl -s -m 1 "http://127.0.0.1:$PORT/api/health" > /dev/null 2>&1; then break; fi
  sleep 0.25
done

python3 test/e2e.py
RC=$?
# v14.43 📷 온조 사진방(미디어 보관함) E2E — /admin/media 업로드·검색·수정·삭제 · 기사 작성 모달 · /api/media-library
python3 test/media-library-e2e.py
MRC=$?
if [ "$MRC" -ne 0 ]; then RC=1; fi
# v14.47 기사 본문 정렬 E2E — 양쪽 정렬(기본) · 왼쪽 정렬 버튼 · textarea 미리보기 즉시 반영
python3 test/body-align-e2e.py
ARC=$?
if [ "$ARC" -ne 0 ]; then RC=1; fi
# v14.47 ✂ 대표 이미지 자르기 E2E — 버튼·모달·실시간 미리보기·적용 업로드
python3 test/image-crop-e2e.py
CRC=$?
if [ "$CRC" -ne 0 ]; then RC=1; fi
echo "--- server log tail ---"
tail -n 12 .server-e2e.log
cleanup
trap - EXIT
exit $RC
