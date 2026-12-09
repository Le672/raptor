#!/usr/bin/env bash
set -euo pipefail
dir=".wrangler/f1-release"
path="functions/_data/f1-snapshots.json"
repo="${GITHUB_REPOSITORY:-Le672/raptor}"
mkdir -p "$dir"
case "$1" in
restore)
  tags=$(gh release list --repo "$repo" --limit 100 --exclude-drafts --exclude-pre-releases --json tagName --jq '.[].tagName')
  tag=$(printf '%s\n' "$tags" | grep -E '^f1-data-20[0-9]{12}$' | sort -r | head -1 || true)
  if [[ -z "$tag" ]]; then exit; fi
  gh release download "$tag" --repo "$repo" --pattern "$tag.json" --dir "$dir"
  [[ $(wc -c < "$dir/$tag.json") -lt 2097152 ]]
  node --input-type=module - "$path" "$dir/$tag.json" <<'JS'
import fs from 'node:fs/promises';
import { chooseSnapshot } from './scripts/lib/f1-snapshot-refresh.mjs';
const [target, archive] = process.argv.slice(2);
const existing = JSON.parse(await fs.readFile(target, 'utf8')), restored = JSON.parse(await fs.readFile(archive, 'utf8'));
let accepted = 0;
for (const [key, payload] of Object.entries(restored)) {
  if (!/^action=(season|results|leclerc)&year=20\d{2}&round=last&kind=(results|qualifying|sprint)&session=latest&drivers=$/.test(key)) throw Error('Unexpected F1 data key');
  const action = new URLSearchParams(key).get('action');
  const selected = chooseSnapshot(action, existing[key], payload);
  if (selected && selected !== existing[key]) { existing[key] = selected; accepted++; }
}
if (accepted) await fs.writeFile(target, JSON.stringify(existing) + '\n');
JS
  ;;
publish)
  tag="f1-data-$(date -u +%Y%m%d%H%M%S)"
  cp "$path" "$dir/$tag.json"
  gh release create "$tag" "$dir/$tag.json" --repo "$repo" --target "$GITHUB_SHA" --title "F1 data snapshot $tag" --notes "Validated public season, standings and race fallback records." --latest=false
  ;;
*) exit 64 ;;
esac
