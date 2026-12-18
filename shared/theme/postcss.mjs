// Convert CSS pigment, not geometry. Skip map/art/game colors, existing
// explicit dark rules, image resources, and foreground status accents.
import values from 'postcss-value-parser';
const functional=new Set(['rgb','rgba']);
const rgbHex=nums=>'#'+nums.map(x=>Math.round(x).toString(16).padStart(2,'0')).join('');
function hexColor(word){
  if(/^white$/i.test(word))return [255,255,255];
  if(/^black$/i.test(word))return [0,0,0];
  let s=word.match(/^#([0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i)?.[1];
  if(!s)return;
  if(s.length<5)s=[...s].map(x=>x+x).join('');
  return s.match(/../g).map(x=>parseInt(x,16));
}
function mapped(input, role){
  const [r,g,b,a]=input, hi=Math.max(r,g,b),lo=Math.min(r,g,b),mean=(r+g+b)/3;
  const subtle=hi-lo<=76, pale=lo>=177, soft=lo>=120&&subtle;
  let result;
  if(role==='ink'){
    if(mean>202||!subtle&&mean>165)return;
    result=[r,g,b].map(x=>Math.min(248,Math.max(150,248+(x-mean)*.56-mean*.52)));
  }else if(role==='shadow'){
    if(mean>150&&!pale)return;
    result=[1,6,14,Math.min(a??155,155)];
  }else if(role==='line'){
    if(!pale&&!soft)return;
    result=[53+(r-mean)*.24,70+(g-mean)*.24,91+(b-mean)*.24];
  }else{
    if(!pale&&!soft)return;
    const lum=Math.max(0,(mean-150)*.05)+Math.max(0,mean-242)*.87;
    result=[15+lum+(r-mean)*.27,23+lum+(g-mean)*.27,38+lum+(b-mean)*.27];
  }
  if(a!==undefined&&result.length===3)result.push(a);
  return rgbHex(result);
}
function colorRole(prop){
  if(/^--/.test(prop)){
    if(/(?:train|track|tile|leaflet|map|gauge|chart|route|canvas|brand|status|heatmap|danger|success|warning|progress|avatar|speed-color)/i.test(prop))return null;
    if(/(?:ink|text|muted|faint|foreground|placeholder|accent|primary|link)/i.test(prop))return 'ink';
    if(/(?:border|line|outline|divider|stroke)/i.test(prop))return 'line';
    if(/shadow/i.test(prop))return 'shadow';
    if(/(?:bg|page|surface|panel|soft|paper|card|wash|base|backdrop)/i.test(prop))return 'surface';
    return null;
  }
  if(/^(?:color|text-decoration(?:-color)?|caret-color)$/.test(prop))return 'ink';
  if(/^(?:background(?:-color|-image)?)$/.test(prop))return 'surface';
  if(/^(?:border(?!.*(?:width|radius|style|image|spacing|collapse))|outline(?:-color)?$|column-rule(?:-color)?$)/.test(prop))return 'line';
  if(/^(?:box|text)-shadow$/.test(prop))return 'shadow';
  return null;
}
export function transformThemeColors(){
  return {
    postcssPlugin:'yukino-theme-colors',
    OnceExit(root){
      root.walkDecls(decl=>{
        const role=colorRole(decl.prop);
        if(!role||!decl.value||decl.value.includes('light-dark('))return;
        const selector=decl.parent?.selector||'';
        if(/prefers-color-scheme|forced-colors/.test(decl.parent?.parent?.params||'')||/(?:\.dark\b|\[data-(?:theme|yukino-theme)=|\.leaflet-(?:tile|overlay|map|marker)|\.map-tile|\.maplibregl-canvas|\.cm-(?:content|line)|\.monaco-editor|\.hljs|video\b|canvas\b)/i.test(selector))return;
        if(role==='surface'&&/(?:status-hour|heartbeat-dot|signal-dot|legend-dot|track-key|rail-key|gauge|series-dot|swatch)/i.test(selector))return;
        const ast=values(decl.value);
        let changed=false;
        ast.walk(node=>{
          if(node.type==='function'&&!functional.has(node.value.toLowerCase()))return /gradient|^var$/.test(node.value)?undefined:false;
          const original=values.stringify(node);
          let rgb=node.type==='word'?hexColor(node.value):null;
          if(node.type==='function'){
            const args=node.nodes.filter(n=>n.type==='word').map(n=>n.value);
            if(args.length>=3&&args.length<=4&&args.every(x=>/^\d*\.?\d+%?$/.test(x))){
              rgb=args.map((v,i)=>i===3?(v.endsWith('%')?Math.min(100,parseFloat(v))*2.55:Math.min(1,Number(v))*255):Math.min(255,v.endsWith('%')?parseFloat(v)*2.55:Number(v)));
            }
          }
          const alternate=rgb&&mapped(rgb,role);
          if(!alternate)return;
          changed=true;node.type='word';node.value='light-dark('+original+','+alternate+')';delete node.nodes;
          return false;
        });
        if(changed){
          if(decl.prop.startsWith('--')){decl.cloneBefore();decl.value=ast.toString();}
          else decl.cloneAfter({value:ast.toString()});
        }
      });
    }
  };
}
