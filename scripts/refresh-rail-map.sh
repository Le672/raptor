#!/usr/bin/env bash
# Run from the repository root; only GitHub Actions publishes release assets.
set -euo pipefail
dir=".wrangler/rail-map"
root="public/rail-network"
repo="${GITHUB_REPOSITORY:-Le672/raptor}"
mkdir -p "$dir"
case "$1" in
restore)
  tags=$(gh release list --repo "$repo" --limit 100 --exclude-drafts --exclude-pre-releases --json tagName --jq '.[].tagName')
  tag=$(printf '%s\n' "$tags" | grep -E '^rail-map-20[0-9]{10}-v1$' | sort -r | head -1 || true)
  if [[ -z "$tag" ]]; then echo "No generated map release yet; using checked-in baseline"; exit; fi
  version="${tag#rail-map-}"
  gh release download "$tag" --repo "$repo" --pattern "$tag.tar.gz" --dir "$dir"
  python scripts/rail-map-release.py unpack "$dir/$tag.tar.gz" "$dir/restored" "$version"
  python scripts/rail-map-release.py check "$dir/restored" --baseline .
  cp -a "$dir/restored/public/rail-network/." "$root/"
  cp "$dir/restored/src/data/"*.json src/data/
  ;;
generate)
  mkdir -p "$dir/previous/public/rail-network" "$dir/previous/src/data"
  cp "$root/manifest.json" "$dir/previous/public/rail-network/"
  cp src/data/urban-rail-network.json "$dir/previous/src/data/"
  previous=$(jq -er .version "$root/manifest.json")
  [[ "$previous" =~ ^20[0-9]{6}([0-9]{4})?-v1$ ]]
  pids=()
  for region in china taiwan laos; do (
    set -e
    name="$region-latest.osm.pbf"
    good=false
    # Prefer the current regional directory. Older paths redirect to it.
    # Retry a fresh checksum after a daily rotation, without using retired hosts.
    for base in "https://download.geofabrik.de/asia/$region" https://download.geofabrik.de/asia; do
      if ! curl -fsSL --proto "=https" --retry 3 --retry-all-errors --retry-max-time 180 --connect-timeout 15 --max-time 35 "$base/$name.md5" -o "$dir/$name.md5"; then continue; fi
      hash=$(awk 'NR==1 {print $1}' "$dir/$name.md5")
      [[ "$hash" =~ ^[a-fA-F0-9]{32}$ ]] || continue
      # China is over 1.6 GB. Resume verified-host partial downloads instead of
      # discarding 25 minutes of progress when the source is slow.
      if ! curl -fsSL --proto "=https" --retry 3 --retry-all-errors --retry-max-time 5400 --connect-timeout 30 --max-time 5400 --continue-at - "$base/$name" -o "$dir/$name"; then continue; fi
      if ! printf '%s  %s\n' "$hash" "$dir/$name" | md5sum -c; then
        # A rotated source must start afresh, never append to a different snapshot.
        : > "$dir/$name"
        continue
      fi
      if [[ "$region" != laos ]] && ! curl -fsSL --proto "=https" --retry 3 --retry-all-errors --retry-max-time 180 --connect-timeout 15 --max-time 40 "$base/$region.poly" -o "$dir/$region.poly"; then continue; fi
      good=true
      break
    done
    if [[ "$good" != true ]]; then
      echo "::warning::Could not retrieve and verify Geofabrik extract: $region; keeping the validated snapshot"
      exit 1
    fi
  ) & pids+=("$!"); done
  download_failed=0
  # Wait for *every* download job; a failed extract may never trigger publication.
  for pid in "${pids[@]}"; do wait "$pid" || download_failed=1; done
  if [[ "$download_failed" != 0 ]]; then
    echo "generated=false" >> "$GITHUB_OUTPUT"
    echo "deferred=true" >> "$GITHUB_OUTPUT"
    echo "Map source download incomplete. Production keeps its last validated map." >> "$GITHUB_STEP_SUMMARY"
    exit 0
  fi
  python - "$dir" <<'PY'
from pathlib import Path
from datetime import datetime
import importlib.util
import json
import osmium
import sys
root = Path(sys.argv[1])
spec = importlib.util.spec_from_file_location('gate', 'scripts/rail-map-release.py')
gate = importlib.util.module_from_spec(spec)
spec.loader.exec_module(gate)
current = {}
for name in ('china','taiwan','laos'):
    with osmium.io.Reader(str(root / f'{name}-latest.osm.pbf')) as reader:
        current[name] = reader.header().get('osmosis_replication_timestamp')
    gate.stamp(current[name])
old = json.loads(Path('public/rail-network/manifest.json').read_text())
if 'inputDates' in old:
    prior = old['inputDates']
else:
    prior = {s['file'].split('-')[0]: s['snapshotAt'] for s in old['sources']}
    prior['taiwan'] = json.loads(Path('src/data/urban-rail-network.json').read_text())['sourceDate']
if not gate.newer_sources(prior, current):
    print('Source timestamps unchanged; leaving production untouched.')
else:
    version = max(map(gate.stamp,current.values())).strftime('%Y%m%d%H%M') + '-v1'
    if version == old['version'] or (Path('public/rail-network') / version).exists():
        raise ValueError('Refusing to overwrite a published map version')
    (root / 'version').write_text(version)
    (root / 'input-dates.json').write_text(json.dumps(current))
PY
  if [[ ! -s "$dir/version" ]]; then echo "generated=false" >> "$GITHUB_OUTPUT"; exit; fi
  version=$(cat "$dir/version")
  curl -fsSL --retry 3 --max-time 60 https://kyfw.12306.cn/otn/resources/js/framework/station_name.js -o "$dir/official-stations.js"
  python scripts/rail-map-prepare-stations.py "$dir/official-stations.js" src/data/rail-network-stations.json
  mkdir -p .rail-art-work/urban
  cp "$dir/china.poly" "$dir/taiwan.poly" .rail-art-work/urban/
  python scripts/extract-urban-pbf.py "$dir/urban-raw.json" "$dir/china-latest.osm.pbf" "$dir/taiwan-latest.osm.pbf"
  node scripts/update-urban-rail.mjs "$dir/urban-raw.json"
  python scripts/build-rail-network.py --pbf "$dir/china-latest.osm.pbf" "$dir/laos-latest.osm.pbf" --stations src/data/rail-network-stations.json --station-fallback "$root/$previous/stations.json" --version "$version"
  python scripts/build-national-rail-overview.py
  python scripts/build-rail-station-details.py --pbf "$dir/china-latest.osm.pbf" "$dir/laos-latest.osm.pbf" --graph "$root/$version/stations.json" --output "$root/$version/station-details-v1"
  cp "$root/$version/stations.json" src/data/rail-station-coordinates.json
  jq -c --slurpfile dates "$dir/input-dates.json" '. + {inputDates:$dates[0]}' "$root/manifest.json" > "$dir/manifest.json"
  mv "$dir/manifest.json" "$root/manifest.json"
  printf '{"version":"%s"}\n' "$version" > src/data/rail-map-version.json
  python scripts/rail-map-release.py check . --baseline "$dir/previous"
  tar -czf "$dir/rail-map-$version.tar.gz" "$root/manifest.json" "$root/$version" src/data/{urban-rail-network,rail-network-stations,rail-station-coordinates,rail-map-version}.json
  echo "generated=true" >> "$GITHUB_OUTPUT"
  echo "version=$version" >> "$GITHUB_OUTPUT"
  ;;
publish)
  version="$2"
  [[ "$version" =~ ^20[0-9]{10}-v1$ ]]
  tag="rail-map-$version"
  [[ -s "$dir/$tag.tar.gz" ]]
  # A normal site deployment also restores this release, so it cannot undo a validated weekly refresh.
  gh release create "$tag" "$dir/$tag.tar.gz" --repo "$repo" --target "$GITHUB_SHA" --title "Rail map snapshot $version" --notes "Validated OpenStreetMap geometry, urban rail, station details and official station roster. Not an official timetable." --latest=false
  ;;
*) exit 64 ;;
esac
