#!/usr/bin/env bash
# نشر كامل على Netlify بأمر واحد:  bash deploy.sh
set -euo pipefail
cd "$(dirname "$0")"
command -v node >/dev/null || { echo "ثبّت Node.js أولاً من https://nodejs.org"; exit 1; }
npm install --silent
NL="npx --yes netlify-cli@latest"
$NL status >/dev/null 2>&1 || $NL login
if [ ! -f .netlify/state.json ]; then
  $NL sites:create --name "pharm-count-$(openssl rand -hex 3)" --with-ci=false || $NL sites:create
  # sites:create links the folder to the new site
fi
if ! $NL env:get ADMIN_PASSWORD 2>/dev/null | grep -q .; then
  read -r -p "اسم مستخدم الأدمن (مثلاً qutaiba): " AU
  AP="$(openssl rand -base64 24 | tr -dc 'A-Za-z0-9' | head -c 20)"
  $NL env:set ADMIN_USERNAME "${AU:-admin}" >/dev/null
  $NL env:set ADMIN_PASSWORD "$AP" >/dev/null
  echo; echo "=========== احفظ هذه البيانات (تظهر مرة واحدة) ==========="
  echo "اسم مستخدم الأدمن: ${AU:-admin}"
  echo "كلمة مرور الأدمن:  $AP"
  echo "==========================================================="; echo
fi
npm run build
$NL deploy --prod --dir dist --functions netlify/functions
