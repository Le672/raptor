import { cp, mkdir, writeFile } from 'node:fs/promises';
import { basename, resolve } from 'node:path';

import { prepareSiteShell } from './prepare-site-shell.mjs';
const sites = [['speed', 'speed/dist'], ['status', 'dist'], ['tools', 'dist'], ['draw', 'dist'], ['drop']];
const speedMode = process.env.SPEED_BACKEND || '';
const speedDbId = process.env.SPEED_D1_DATABASE_ID || '';
const speedMigrationVerified = process.env.SPEED_MIGRATION_VERIFIED || '';
if (speedMode && !['origin','drain','d1'].includes(speedMode)) throw new Error('Unknown Speed backend selection');
if (speedMode === 'd1' && (!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(speedDbId) || speedMigrationVerified !== '1')) {
  throw new Error('Speed D1 cutover requires a verified dedicated database');
}
const selected = process.argv.find(arg => arg.startsWith('--site='))?.slice(7);
if (selected && !sites.some(([name]) => name === selected)) throw new Error(`Unknown frontend: ${selected}`);
for (const [site, source] of sites) {
  if (selected && selected !== site) continue;
  const root = resolve('.wrangler/edge-frontend', site);
  await mkdir(root, { recursive: true });
  if (source) await cp(source, resolve(root, 'assets'), {
    recursive: true,
    filter: path => !['rail-network', 'f1', 'f1-player', '_redirects', '_worker.js'].includes(basename(path)) && !path.endsWith('.map'),
  });
  await mkdir(resolve(root, 'assets'), { recursive: true });
  const shell = await prepareSiteShell(resolve(root, 'assets'), { inject: false, siteId: site });
  await writeFile(resolve(root, 'wrangler.json'), JSON.stringify({
    name: site === 'draw' ? 'yukino-draw' : 'yukino-' + site + '-edge',
    main: '../../../vps-content/edge-frontend.mjs',
    compatibility_date: '2026-11-03',
    workers_dev: false,
    vars: { SHELL_SCRIPT: shell.script, SHELL_STYLE: shell.style,
      ...(site === 'speed' && speedMode ? { SPEED_BACKEND: speedMode, SPEED_MIGRATION_VERIFIED: speedMigrationVerified } : {}),
    },
    ...(site === 'speed' && speedMode === 'd1' ? { d1_databases: [
      { binding: 'SPEED_DB', database_name: 'yukino-speed-stats', database_id: speedDbId },
    ] } : {}),
    preview_urls: false,
    assets: {
      directory: './assets',
      binding: 'ASSETS',
      not_found_handling: site === 'drop' ? 'none' : 'single-page-application',
      run_worker_first: true,
    },
  }, null, 2));
}
