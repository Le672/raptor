import {readFile,writeFile} from 'node:fs/promises';
import {resolve,dirname} from 'node:path';
import {createHash} from 'node:crypto';
import postcss from 'postcss';
import {transformThemeColors} from '../shared/theme/postcss.mjs';

export async function prepareStaticTheme(directory,html){
  const processed=new Map(), root=resolve(directory);
  const links=[...html.matchAll(/<link\b[^>]*\bhref=(["'])(\/[a-z0-9-]+\.css)\1[^>]*>/gi)];
  for(const [, , href] of links){
    if(processed.has(href))continue;
    const source=resolve(root,'.'+href);
    let input;
    try{input=await readFile(source,'utf8');}catch{continue;}
    const {css}=await postcss([transformThemeColors()]).process(input,{from:source});
    if(input===css)continue;
    const version=createHash('sha256').update(css).digest('hex').slice(0,12);
    const target=href.replace(/\.css$/i,'.theme-'+version+'.css');
    const output=resolve(root,'.'+target);
    if(dirname(output)!==root)throw new Error('Unexpected static theme path');
    await writeFile(output,css);
    processed.set(href,target);
  }
  return html.replace(/<link\b[^>]*\bhref=(["'])(\/[a-z0-9-]+\.css)\1[^>]*>/gi,(tag,quote,href)=>processed.has(href)?tag.replace(quote+href+quote,quote+processed.get(href)+quote):tag);
}
