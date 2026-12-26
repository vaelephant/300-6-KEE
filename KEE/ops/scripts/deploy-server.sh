#!/usr/bin/env bash
# 把运营中心同步到服务器并构建。不在此脚本里写入口令，也不对生产库执行 DDL。
# 用法：
#   KEE_OPS_SSH=user@host KEE_OPS_SSH_PORT=23322 KEE_OPS_REMOTE_DIR=/opt/kee/ops ./scripts/deploy-server.sh
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SSH_TARGET="${KEE_OPS_SSH:-}"
SSH_PORT="${KEE_OPS_SSH_PORT:-22}"
REMOTE_DIR="${KEE_OPS_REMOTE_DIR:-/opt/kee/ops}"

if [[ -z "$SSH_TARGET" ]]; then
  echo "KEE_OPS_SSH is required, e.g. user@113.250.13.252" >&2
  exit 1
fi

ssh -p "$SSH_PORT" "$SSH_TARGET" "mkdir -p '$REMOTE_DIR'"
rsync -az --delete \
  -e "ssh -p $SSH_PORT" \
  --exclude node_modules \
  --exclude .next \
  --exclude .env \
  --exclude .env.refresh \
  --exclude test-results \
  --exclude playwright-report \
  "$ROOT/" "$SSH_TARGET:$REMOTE_DIR/"

ssh -p "$SSH_PORT" "$SSH_TARGET" "cd '$REMOTE_DIR' && pnpm install --frozen-lockfile && pnpm build"
echo "synced and built $SSH_TARGET:$REMOTE_DIR"
echo "next: apply SQL with DBA account, refresh snapshots, then start kee-ops"
