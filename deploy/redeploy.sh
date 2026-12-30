#!/usr/bin/env bash
set -euo pipefail

APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
WEB_ROOT="/var/www/kinguardian/dist"

echo "==> [1/5] Pulling latest code in $APP_DIR"
cd "$APP_DIR"
git pull origin main

echo "==> [2/5] Installing frontend dependencies"
npm install --legacy-peer-deps

echo "==> [3/5] Exporting Expo Web bundle"
npx expo export --platform web

echo "==> [4/5] Publishing static web files to $WEB_ROOT"
mkdir -p "$WEB_ROOT"
rm -rf "${WEB_ROOT:?}/"*
cp -r dist/* "$WEB_ROOT/"

echo "==> [5/5] Updating Nginx and reloading"
cp deploy/nginx.conf /etc/nginx/sites-available/kinguardian
rm -f /etc/nginx/sites-enabled/default
ln -sf /etc/nginx/sites-available/kinguardian /etc/nginx/sites-enabled/kinguardian
nginx -t
systemctl reload nginx

echo "✅ Redeploy complete! Web app is live on port 80."
