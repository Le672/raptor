import { build } from 'esbuild';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { chooseSnapshot } from './lib/f1-snapshot-refresh.mjs';

// Real public Jolpica records provide a cold-start fallback when the edge egress is throttled.
// Called by deployment and scheduled refreshes; unchanged payloads retain their real capture timestamp.
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const snapshotPath = path.join(root, 'functions/_data/f1-snapshots.json');
const outfile = path.join(root, '.wrangler/f1-cache-warmer.cjs');
await fs.mkdir(path.dirname(outfile), { recursive: true });
await build({ entryPoints: [path.join(root, 'functions/api/f1.ts')], outfile, bundle: true, platform: 'node', format: 'cjs', target: 'node22', logLevel: 'error' });
const { onRequestGet } = createRequire(import.meta.url)(outfile);
const snapshots = JSON.parse(await fs.readFile(snapshotPath, 'utf8'));
let changed = 0;
const year = new Date().getUTCFullYear();
const cases = [
  { action: 'season', year }, { action: 'season', year: year - 1 },
  ...['results', 'qualifying', 'sprint'].map(kind => ({ action: 'results', year, kind })),
  { action: 'leclerc', year },
];
for (const query of cases) {
  const params = new URLSearchParams({ action: query.action, year: String(query.year), round: 'last', kind: query.kind || 'results', session: 'latest', drivers: '' });
  const key = params.toString();
  const response = await onRequestGet({ request: new Request('https://f1.yukino.bond/api/f1?' + key), env: { F1_CACHE_WARMUP: true } });
  const payload = await response.json();
  const previous = snapshots[key];
  const selected = response.ok ? chooseSnapshot(query.action, previous, payload) : previous;
  if (selected && selected !== previous) {
    changed++;
    snapshots[key] = selected;
    console.log(`Verified F1 snapshot: ${query.action}/${query.year}/${query.kind || 'results'} at ${payload.fetchedAt}`);
  } else console.log(`No publishable change for ${query.action}/${query.year}/${query.kind || 'results'}; kept the last verified record.`);
  await new Promise(resolve => setTimeout(resolve, 600));
}
if (!Object.values(snapshots).some(value => value.year === year && Array.isArray(value.races) && value.races.length)) throw new Error('No verified current-season schedule is available for deployment');

if (changed) await fs.writeFile(snapshotPath, JSON.stringify(snapshots) + '\n');
if (process.env.GITHUB_OUTPUT) await fs.appendFile(process.env.GITHUB_OUTPUT, `generated=${changed > 0}\n`);
