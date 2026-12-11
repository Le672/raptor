#!/usr/bin/env bash
set -euo pipefail
[[ ${CF_ACCOUNT:-} =~ ^[0-9a-fA-F]{32}$ && -n ${CF_TOKEN:-} ]] || { echo 'Cloudflare credentials not configured'; exit 1; }
root='https://api.cloudflare.com/client/v4'
zone='yukino.bond'
host='user.yukino.bond'
target='raptor.pages.dev'
cf() { curl -fsS --max-time 25 -H "Authorization: Bearer $CF_TOKEN" "$@"; }
domain=$(cf "$root/accounts/$CF_ACCOUNT/pages/projects/raptor/domains/$host")
jq -e --arg host "$host" '.success==true and .result.name==$host' >/dev/null <<< "$domain"
zones=$(cf --get --data-urlencode "name=$zone" --data-urlencode 'status=active' "$root/zones")
zone_id=$(jq -er --arg zone "$zone" --arg acct "$CF_ACCOUNT" '.result | map(select(.name==$zone and .account.id==$acct and .status=="active")) | if length==1 then .[0].id else error("Cannot identify exactly one active authorized zone") end' <<< "$zones")
[[ $zone_id =~ ^[0-9a-fA-F]{32}$ ]] || exit 1
endpoint="$root/zones/$zone_id/dns_records"
records=$(cf --get --data-urlencode "name.exact=$host" "$endpoint")
jq -e '.success==true and (.result|type=="array")' >/dev/null <<< "$records"
if jq -e --arg host "$host" --arg target "$target" 'any(.result[]; .name==$host and .type=="CNAME" and (.content|rtrimstr("."))==$target)' >/dev/null <<< "$records"; then
  echo 'The user center DNS CNAME is already configured.'
elif ! jq -e '.result_info.total_count == 0 and (.result|length)==0' >/dev/null <<< "$records"; then
  echo 'A record already exists for this exact hostname; refusing to overwrite it.' >&2
  exit 1
else
  payload=$(jq -cn --arg host "$host" --arg target "$target" '{name:$host,type:"CNAME",content:$target,proxied:true,ttl:1}')
  created=$(cf -X POST -H 'Content-Type: application/json' --data "$payload" "$endpoint")
  jq -e --arg host "$host" --arg target "$target" '.success==true and .result.name==$host and .result.type=="CNAME" and (.result.content|rtrimstr("."))==$target' >/dev/null <<< "$created"
  echo 'Created the missing user.yukino.bond CNAME; DNS/TLS propagation can take time.'
fi
