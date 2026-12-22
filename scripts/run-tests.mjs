import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const vitest = resolve(root, 'node_modules/vitest/vitest.mjs');
// Node 25+ exposes native Web Storage globally, unlike the Node 22 CI runtime.
// Let jsdom supply its own Storage instead of leaking Node's experimental globals.
const compatibility = process.allowedNodeEnvironmentFlags.has('--no-experimental-webstorage')
  ? ['--no-experimental-webstorage'] : [];
const inheritedOptions = [process.env.NODE_OPTIONS, ...compatibility].filter(Boolean).join(' ');
const opts = { stdio: 'inherit', env: { ...process.env, NODE_OPTIONS: inheritedOptions } };
const nativeDirectories = [
  'cinema/test', 'comic/test', 'fiction/test', 'jm/packages/page', 'jm/packages/worker',
  'novel/test', 'pixiv/test', 'scripts', 'shared/test', 'speed/test', 'videodl/test', 'vps-content',
];
// These two .mjs files use Vitest, not node:test, and have a dedicated Node config.
const speedVitest = new Set(['speed/test/engine.test.mjs', 'speed/test/recovery.test.mjs']);
const native = nativeDirectories.flatMap(dir =>
  readdirSync(resolve(root, dir), { withFileTypes: true })
    .filter(file => file.isFile() && file.name.endsWith('.test.mjs'))
    .map(file => dir + '/' + file.name)
).filter(file => !speedVitest.has(file)).sort();

function run(name, args, cwd = root) {
  console.log('\n=== ' + name + ' ===');
  const result = spawnSync(process.execPath, args, { ...opts, cwd });
  if (result.error) console.error(result.error);
  return result.status === 0;
}
const args = process.argv.slice(2);
if (args.some(arg => !arg.startsWith('-'))) {
  // Preserve npm test -- <portal-test> for focused work.
  process.exitCode = run('Portal (selected tests)', [vitest, 'run', ...args]) ? 0 : 1;
} else {
  const reporter = args.length ? args : ['--reporter=dot'];
  const results = [
    ['Portal', run('Portal', [vitest, 'run', ...reporter])],
    ['Speed', run('Speed', [vitest, 'run', ...reporter], resolve(root, 'speed'))],
    ['Age of Nations', run('Age of Nations', [vitest, 'run', '--config', 'games/age-of-nations/vitest.config.ts', ...reporter])],
    ['Fog Harbor Files', run('Fog Harbor Files', [vitest, 'run', '--config', 'games/fog-harbor-files/vitest.config.ts', ...reporter])],
    ['Node suites', run('Node suites (' + native.length + ' files)', ['--test', '--test-reporter=spec', ...native])],
  ];
  console.log('\n=== Unit and integration test summary ===');
  for (const [name, ok] of results) console.log((ok ? 'PASS ' : 'FAIL ') + name);
  console.log('Browser E2E specs use their own Playwright configurations under games/*/playwright.config.mjs.');
  process.exitCode = results.every(([, ok]) => ok) ? 0 : 1;
}
