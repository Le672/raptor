#!/usr/bin/env bash
set -eu
# Runs after Pages publishing. This never rewrites an existing DNS record.
[[ ${CF_ACCOUNT:-} =~ ^[0-9a-fA-F]{32}$ && -n ${CF_TOKEN:-} ]] || { echo 'Cloudflare Pages authentication is not configured'; exit 1; }
base="https://api.cloudflare.com/client/v4/accounts/${CF_ACCOUNT}/pages/projects/raptor/domains"
host='user.yukino.bond'
cloudflare() { curl -fsS --max-time 25 -H "Authorization: Bearer $CF_TOKEN" "$@"; }
state=$(cloudflare "$base")
jq -e '.success == true and (.result | type == "array")' >/dev/null <<< "$state"
if ! jq -e --arg host "$host" 'any(.result[]; .name == $host)' >/dev/null <<< "$state"; then
  created=$(cloudflare -X POST -H 'Content-Type: application/json' --data '{"name":"user.yukino.bond"}' "$base")
  jq -e --arg host "$host" '.success == true and .result.name == $host' >/dev/null <<< "$created"
  echo 'The hostname is attached to Pages; DNS/TLS activation may still be pending.'
else
  jq -r --arg host "$host" '.result[] | select(.name == $host) | "Pages hostname state: \(.status)"' <<< "$state"
fi
