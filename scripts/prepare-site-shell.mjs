import postcss from 'postcss';
import {transformThemeColors} from '../shared/theme/postcss.mjs';
import {build} from 'esbuild';
import {isAppWindow,observeAppWindow,applyAppWindowLayout} from '../shared/pwa/display-mode.mjs';
import { readFile, writeFile, mkdir, copyFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import * as icons from 'lucide-react';
import { siteNavigation } from '../shared/shell/navigation.mjs';

const root=fileURLToPath(new URL('../',import.meta.url));
const iconNames={
  '/mail':'Mail','/':'Home','/notes':'FileText','/tools':'Code2','/drop':'Upload','/draw':'PenTool',
  '/links':'LayoutGrid','/games':'Gamepad2','/jm':'BookOpen','/pixiv':'Palette','/ln':'BookMarked',
  '/novel':'BookMarked','/comic':'Film','/cinema':'Film','/news':'Newspaper','/focus':'Clock3',
  '/cr':'TrainFront','/videodl':'PlayCircle','/f1':'Flag','/speed':'Gauge','/ip':'Globe2','/box':'FolderDown','/blog':'BookOpen',
  '/uses':'Laptop','/lab':'FlaskConical','/friends':'Users','/rss':'Rss','/status':'Radio',
  '/changelog':'Settings2','/about-me':'CircleHelp',
};
const svg=name=>renderToStaticMarkup(createElement(icons[name]||icons.Link2,{size:17,strokeWidth:1.6,'aria-hidden':true,className:'nav-section-icon'}));
export async function prepareSiteShell(directory,{inject=true,siteId=null}={}){
  const dir=resolve(directory);await mkdir(resolve(dir,'yukino-shell'),{recursive:true});
  const navigation=siteNavigation.map(n=>({...n,icon:svg(iconNames[n.to]),href:n.href||(n.to==='/notes'?'https://www.yukino.bond/notes':n.to==='/'?'https://www.yukino.bond/':'https://'+(n.to==='/about-me'?'about':n.to.slice(1))+'.yukino.bond/')}));
  const languageBundle=await build({entryPoints:[resolve(root,'shared/shell/runtime.mjs')],bundle:true,write:false,format:'iife',globalName:'YukinoHeaderRuntime',platform:'browser',target:'es2020',minify:true});
  const runtime=languageBundle.outputFiles[0].text+'\n'+(await readFile(resolve(root,'shared/shell/client.js'),'utf8')).replace('__YUKINO_NAVIGATION__',JSON.stringify(navigation)).replace('__YUKINO_SITE__',JSON.stringify(siteId)).replace('__YUKINO_APP_WINDOW__',`const isAppWindow=${isAppWindow.toString()};const observeAppWindow=${observeAppWindow.toString()};const applyAppWindowLayout=${applyAppWindowLayout.toString()};`);
  const rawCss=(await readFile(resolve(root,'src/styles/chrome-refresh.css'),'utf8'))+'\n'+await readFile(resolve(root,'shared/shell/independent.css'),'utf8')+'\n'+await readFile(resolve(root,'shared/shell/design.css'),'utf8')+'\n'+await readFile(resolve(root,'shared/theme/controls.css'),'utf8');
  const css=(await postcss([transformThemeColors()]).process(rawCss,{from:undefined})).css;
  const hash=createHash('sha256').update(runtime+css).digest('hex').slice(0,12);
  const script=`/yukino-shell/shell-${hash}.js`,style=`/yukino-shell/shell-${hash}.css`;
  await writeFile(resolve(dir,'.'+script),runtime);await writeFile(resolve(dir,'.'+style),css);
  await copyFile(resolve(root,'public/favicon.png'),resolve(dir,'yukino-shell/avatar.png'));
  if(inject){const file=resolve(dir,'index.html');let html=await readFile(file,'utf8');html=html.replace(/<link[^>]*data-yukino-shell[^>]*>|<script[^>]*data-yukino-shell[^>]*><\/script>/g,'');await writeFile(file,html.replace('</head>',`<link rel="stylesheet" href="${style}" data-yukino-shell><script src="${script}" defer data-yukino-shell></script></head>`));}
  return {script,style,files:[script,style,'/yukino-shell/avatar.png']};
}
