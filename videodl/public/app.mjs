import {parseVideo} from './resolve.mjs';
const get=id=>document.getElementById(id);
const result=get('result'), title=get('result-title'), kind=get('kind'), message=get('message'), actions=get('actions'), player=get('player');
let request;
function action(label,url){
 const a=document.createElement('a');a.textContent=label;a.href=url;a.target='_blank';a.rel='noopener noreferrer';actions.append(a);
}
function preview(data){
 const button=document.createElement('button');button.type='button';button.textContent='加载官方预览';
 button.onclick=()=>{
   const frame=document.createElement('iframe');frame.src=data.embed;frame.title=data.platform+' 官方播放器';
   frame.allow='fullscreen; picture-in-picture; encrypted-media';frame.allowFullscreen=true;frame.className=data.portrait?'portrait':'';
   frame.referrerPolicy='strict-origin-when-cross-origin';player.replaceChildren(frame);button.remove();
 };
 actions.append(button);
}
get('resolve').addEventListener('submit',async event=>{
 event.preventDefault();request?.abort();request=undefined;
 result.hidden=false;actions.replaceChildren();player.replaceChildren();kind.textContent='';title.textContent='解析结果';
 let data;
 try{data=parseVideo(get('share-url').value);}catch(error){message.textContent=error.message;return;}
 title.textContent=data.platform;
 action('打开原站',data.original);
 if(data.embed)preview(data);
 if(data.kind==='direct'){
   kind.textContent='源站直链';message.textContent='视频由原站提供；浏览器也可能先打开视频，再让你保存。';
   action('打开视频直链',data.direct);return;
 }
 if(data.kind!=='archive'){
   kind.textContent=data.embed?'官方预览':'仅原站打开';
   message.textContent=data.embed?'点击加载官方播放器。此链接未提供可用直链。':'此平台的链接已识别，当前不提供站内播放或直链。';
   return;
 }
 kind.textContent='查询公开文件';message.textContent='正在向 Internet Archive 查询资料，不拉取视频。';
 const active=new AbortController();request=active;
 try{
   const response=await fetch('/api/archive?id='+encodeURIComponent(data.id),{signal:active.signal});
   if(!response.ok)throw Error();
   const {files}=await response.json();
   if(active.signal.aborted)return;
   kind.textContent=files.length?'源站直链':'官方预览';
   message.textContent=files.length?'以下链接直接由 Internet Archive 提供。':'未找到明确开放授权且可直下的视频文件。';
   for(const file of files)action(file.name,file.url);
 }catch{if(!active.signal.aborted){kind.textContent='官方预览';message.textContent='暂时无法查询直链，可以打开原站。';}}
});
