import {cp,mkdir,readFile,writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {prepareSiteShell} from '../scripts/prepare-site-shell.mjs';
import {prepareStaticTheme} from '../scripts/prepare-static-theme.mjs';
const dist=fileURLToPath(new URL('./dist/',import.meta.url));
await mkdir(dist,{recursive:true});
await cp(new URL('./public/',import.meta.url),dist,{recursive:true});
await cp(new URL('../src/styles/toolbox.css',import.meta.url),new URL('./dist/toolbox.css',import.meta.url));
await cp(new URL('../shared/turnstile/browser.mjs',import.meta.url),new URL('./dist/human-check.mjs',import.meta.url));
await prepareSiteShell(dist,{siteId:'videodl'});

const entry=new URL('./dist/index.html',import.meta.url);
await writeFile(entry,await prepareStaticTheme(dist,await readFile(entry,'utf8')));