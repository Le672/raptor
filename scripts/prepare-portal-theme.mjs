import {build} from 'esbuild';
import postcss from 'postcss';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {dirname,resolve} from 'node:path';
import {transformThemeColors} from '../shared/theme/postcss.mjs';
const out=resolve(process.argv[2]||'dist');
const items=['rail-privacy.html','metro-atelier/index.html','age-of-nations/privacy.html','fog-harbor-files/privacy.html'];
const built=await build({entryPoints:['shared/theme/static.mjs'],bundle:true,format:'iife',platform:'browser',target:'es2020',minify:true,write:false});
const cssSource=await readFile('shared/theme/controls.css','utf8');
const css=(await postcss([transformThemeColors()]).process(cssSource+'\n[data-site-appearance-host]{position:fixed;top:max(.5rem,env(safe-area-inset-top));right:max(.5rem,env(safe-area-inset-right));z-index:99}[data-site-appearance-host]>details>summary{display:grid;width:36px;height:36px}[data-site-appearance-host] .yukino-theme-options{position:absolute;top:100%;right:0;padding:.4rem;border:1px solid var(--yk-border,#dce6ef);border-radius:.625rem}',{from:undefined})).css;
const digest=createHash('sha256').update(built.outputFiles[0].contents).update(css).digest('hex').slice(0,12);
const prefix='/yukino-shell/static-appearance-'+digest;
await mkdir(resolve(out,'yukino-shell'),{recursive:true});
await writeFile(resolve(out,'.'+prefix+'.js'),built.outputFiles[0].contents);
await writeFile(resolve(out,'.'+prefix+'.css'),css);
for(const item of items){
  const target=resolve(out,item);
  let html;try{html=await readFile(target,'utf8');}catch(e){if(e.code==='ENOENT')continue;throw e;}
  for(const [original,tag,contents] of [...html.matchAll(/(<style[^>]*>)([\s\S]*?)<\/style>/gi)]){
    const result=await postcss([transformThemeColors()]).process(contents,{from:undefined});
    html=html.replace(original,tag+result.css+'</style>');
  }
  if(item==='metro-atelier/index.html'){
    const p=resolve(dirname(target),'style.css');
    const input=await readFile(p,'utf8');
    const result=await postcss([transformThemeColors()]).process(input,{from:p});
    const version='style-'+createHash('sha256').update(result.css).digest('hex').slice(0,12)+'.css';
    await writeFile(resolve(dirname(target),version),result.css);
    html=html.replace('href="style.css"','href="'+version+'"');
  }
  html=html.replace(/<\/head>/i,'<link rel="stylesheet" href="'+prefix+'.css"><script defer src="'+prefix+'.js"></script></head>')
    .replace(/<\/body>/i,'<div data-site-appearance-host></div></body>');
  await writeFile(target,html);
}
