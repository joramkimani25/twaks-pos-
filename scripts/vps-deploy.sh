#!/usr/bin/env bash
# Run on the VPS inside the project directory (contains docker-compose.yml).
# Usage: sudo bash scripts/vps-deploy.sh
# Optional: HTTP_PORT=80 bash scripts/vps-deploy.sh
set -eu

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

if [[ ! -f .env ]] && [[ -f .env.example ]]; then
  cp .env.example .env
  echo "Created .env for Compose (HTTP_PORT). Edit if needed."
fi

if [[ ! -f backend/.env ]]; then
  cp backend/.env.example backend/.env
  echo "Created backend/.env from example — edit passwords before production use."
fi

docker compose up -d --build

echo "Waiting for Postgres..."
sleep 5

docker compose exec -T php php seed/seed.php

echo ""
echo "Deploy finished."
HTTP_SHOW="${HTTP_PORT:-$(grep -s '^HTTP_PORT=' .env | cut -d= -f2- | tr -d '\r' || echo 8080)}"
echo "  HTTP_PORT (host) ~ ${HTTP_SHOW}"
echo "  Open: http://$(hostname -I 2>/dev/null | awk '{print $1}' || echo THIS_SERVER):${HTTP_SHOW}"
echo "  Default login: admin / admin123 — change password after first login."
echo ""
echo "Optional stock import (if stock summary.txt is in project root):"
echo "  docker compose exec php php /var/workspace/data/import/import_stock.php all"
