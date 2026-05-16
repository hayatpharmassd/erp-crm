#!/usr/bin/env bash
# Enable Have I Been Pwned password protection on the linked Supabase project (Management API).
# Requires: supabase login (token in ~/.supabase/access-token) and Pro+ plan with password_hibp entitlement.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
REF_FILE="$ROOT/supabase/.temp/linked-project.json"
TOKEN_FILE="${SUPABASE_ACCESS_TOKEN_FILE:-$HOME/.supabase/access-token}"

if [[ ! -f "$REF_FILE" ]]; then
  echo "No linked project. Run: supabase link" >&2
  exit 1
fi

if [[ ! -f "$TOKEN_FILE" ]]; then
  echo "No access token. Run: supabase login" >&2
  exit 1
fi

REF="$(node -e "console.log(JSON.parse(require('fs').readFileSync('$REF_FILE','utf8')).ref)")"
TOKEN="$(tr -d '[:space:]' < "$TOKEN_FILE")"

RESP="$(curl -sS -w '\n%{http_code}' -X PATCH \
  "https://api.supabase.com/v1/projects/${REF}/config/auth" \
  -H "Authorization: Bearer ${TOKEN}" \
  -H "Content-Type: application/json" \
  -d '{"password_hibp_enabled": true}')"

BODY="${RESP%$'\n'*}"
CODE="${RESP##*$'\n'}"

if [[ "$CODE" != "200" ]]; then
  echo "Failed to enable password_hibp_enabled (HTTP $CODE):" >&2
  echo "$BODY" >&2
  exit 1
fi

echo "Enabled password_hibp_enabled for project ${REF}."
