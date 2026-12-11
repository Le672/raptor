import {cp,mkdir} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {prepareSiteShell} from '../scripts/prepare-site-shell.mjs';
const dist=fileURLToPath(new URL('./dist/',import.meta.url));
await mkdir(dist,{recursive:true});
await cp(new URL('./public/',import.meta.url),dist,{recursive:true});
await cp(new URL('../src/styles/toolbox.css',import.meta.url),new URL('./dist/toolbox.css',import.meta.url));
await cp(new URL('../shared/turnstile/browser.mjs',import.meta.url),new URL('./dist/human-check.mjs',import.meta.url));
await prepareSiteShell(dist,{siteId:'videodl'});
