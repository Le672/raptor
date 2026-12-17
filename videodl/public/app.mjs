import {requestJSON} from './request.mjs';
import {requestHumanProof} from './human-check.mjs';
import {parseVideo,publicArchiveFiles,publicCommonsFile} from './resolve.mjs';
const get=id=>document.getElementById(id);
const result=get('result'), title=get('result-title'), kind=get('kind'), message=get('message'), actions=get('actions'), player=get('player');
let request;
const report=(detail)=>{if(typeof CustomEvent==='function')globalThis.dispatchEvent?.(new CustomEvent('yukino-feature',{detail}));};
function action(label,url){
 const a=document.createElement('a');a.textContent=label;a.href=url;a.target='_blank';a.rel='noopener noreferrer';actions.append(a);
}
function preview(data){
 const button=document.createElement('button');button.type='button';button.textContent='加载官方预览';
 button.onclick=()=>{
   report('official-preview');
   const frame=document.createElement('iframe');frame.src=data.embed;frame.title=data.platform+' 官方播放器';
   frame.allow='fullscreen; picture-in-picture; encrypted-media';frame.allowFullscreen=true;frame.className=data.portrait?'portrait':'';
   frame.referrerPolicy='strict-origin-when-cross-origin';player.replaceChildren(frame);button.remove();
 };
 actions.append(button);
}
const engines=new Set(['哔哩哔哩','YouTube','TikTok','Vimeo','Dailymotion','抖音']);
function directLookup(data){
 const button=document.createElement('button');
 button.type='button';button.textContent='查找视频直链';
 actions.append(button);
 button.onclick=async()=>{
   request?.abort();const active=new AbortController();request=active;button.disabled=true;let submitted=false;
   kind.textContent='人机验证中';
   message.textContent='正在连接验证服务，验证完成后提交直链查询。';
   try{
     const humanToken=await requestHumanProof(get('resolver-verification'),'video_resolve','/api/human-check',active.signal);
     if(active.signal.aborted)return;
     kind.textContent='查询直链中';
     message.textContent='正在提交直链查询，请稍候。';
     report('resolve-request'); submitted=true;
     const {response:submit,data:job}=await requestJSON('/api/resolve',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({url:data.original,humanToken}),signal:active.signal});

     if(submit.status===429){
       report('resolve-unavailable');
       kind.textContent='直链查询暂缓';
       message.textContent=job.reason==='visitor_cooldown'&&Number.isInteger(job.retryAfter)&&job.retryAfter>=1&&job.retryAfter<=45
         ? '直链查询太频繁，请等 '+job.retryAfter+' 秒再试。官方预览仍可用。'
         : job.error||'直链队列暂时繁忙，仍可加载官方预览。';
       return;
     }
     if(!submit.ok)throw Error(job.error||'暂时无法解析');
     const deadline=Date.now()+70000;
     for(let attempt=0;attempt<22&&!active.signal.aborted&&Date.now()<deadline;attempt++){
       await new Promise(r=>setTimeout(r,3000));
       if(active.signal.aborted)return;
       const {response:status,data:result}=await requestJSON('/api/job?id='+encodeURIComponent(job.id),{signal:active.signal},Math.min(12000,Math.max(1,deadline-Date.now())));
       if(!status.ok)throw Error(result.error||'暂时无法读取解析结果');
       message.textContent=result.state==='pending'?'解析任务已排队，正在等待工作进程。':'正在向原站查询文件，官方预览仍可使用。';
       if(result.state==='ready'){
         report('resolve-ready');
         const split=result.formats.some(file=>file.kind==='video');
         kind.textContent=split?'源站直链 · 音画分离':'源站直链';
         message.textContent=split?'原站分别提供画面和声音。下面是两个独立文件，不是带声音的完整 MP4；本站不合并、不转发。':'已确认源站返回视频文件，点击可直接打开。链接可能过期；如果浏览器先播放，可用播放器的保存选项。';
         for(const file of result.formats){
           const label=file.kind==='video'?'仅视频 · ':file.kind==='audio'?'仅音频 · ':'';
           action(label+(file.height?file.height+'p ':'')+file.ext.toUpperCase()+' 直链',file.url);
         }
         button.remove();return;
       }
       if(result.state==='unavailable'){
         if(result.reason==='resolver_offline')throw Error('直链解析服务暂未连接。仍可打开原站或加载官方预览。');
         if(result.reason==='resolver_timeout')throw Error('直链解析没有及时完成，可以重试或打开原站。');
         if(result.reason==='source_unreachable')throw Error('找到候选文件，但没有通过访客直连验证，所以不显示下载链接。');
         if(result.reason==='login_required')throw Error('原站要求登录或验证身份。请在原站完成验证并查看下载选项。');
         if(result.reason==='restricted')throw Error('这条视频需要密码或访问权限。请在原站查看。');
         if(result.reason==='source_refused')throw Error('原站拒绝了本次公开查询，暂时无法获取直链。可使用官方预览或稍后再试。');
         if(result.reason==='no_candidate')throw Error('这次解析没有拿到候选视频文件。可以打开原站查看可用选项。');
         throw Error('这次没有找到通过验证的下载文件，可以打开原站。');
       }
     }
     throw Error('解析等候超时，可以重试或打开原站。');
   }catch(e){
     if(!active.signal.aborted){if(submitted)report('resolve-unavailable');kind.textContent='未取得直链';message.textContent=e.message||'暂时无法找到直链，可以打开原站。';}
   }finally{if(!active.signal.aborted)button.disabled=false;}
 };
 return button.onclick;
}

get('resolve').addEventListener('submit',async event=>{
 event.preventDefault();request?.abort();request=undefined;
 result.hidden=false;actions.replaceChildren();player.replaceChildren();kind.textContent='';title.textContent='解析结果';
 let data;
 try{data=parseVideo(get('share-url').value);}catch(error){message.textContent=error.message;return;}
 title.textContent=data.platform;
 action('打开原站',data.original);
 if(data.embed)preview(data);
 const startLookup=engines.has(data.platform)&&(data.embed||(data.platform==='抖音'&&new URL(data.original).pathname.startsWith('/video/')))?directLookup(data):null;
 if(data.kind==='direct'){
   kind.textContent='源站直链';message.textContent='视频由原站提供；浏览器也可能先打开视频，再让你保存。';
   action('打开视频直链',data.direct);return;
 }
 if(data.kind==='commons'){
   kind.textContent='查询公开文件';
   message.textContent='正在向 Wikimedia Commons 查询公开原档与授权。';
   const active=new AbortController();request=active;
   try{
     const file=await publicCommonsFile(data.title,AbortSignal.any([active.signal,AbortSignal.timeout(8000)]));
     if(active.signal.aborted)return;
     kind.textContent=file?'源站直链':'仅原站打开';
     message.textContent=file?'原档由 Wikimedia Commons 提供。使用或转载请查看原页的作者与授权说明。':'没有找到可确认授权的公开视频原档。';
     if(file){action(file.ext.toUpperCase()+' 原始文件',file.url);action('查看授权：'+file.license,file.licenseURL);}
   }catch{
     if(!active.signal.aborted){kind.textContent='仅原站打开';message.textContent='暂时无法读取 Wikimedia 的文件资料，可以打开原站。';}
   }
   return;
 }
 if(data.kind!=='archive'){
   kind.textContent=data.embed?'官方预览':'仅原站打开';
   message.textContent=data.embed?'可加载官方播放器，也可单独检查是否有可用直链。':'此平台的链接已识别。可打开原站；若有「查找视频直链」按钮，可检查此链接。';
   if(data.platform==='哔哩哔哩'&&startLookup)await startLookup();
   return;
 }
 kind.textContent='查询公开文件';message.textContent='正在向 Internet Archive 查询资料，不拉取视频。';
 const active=new AbortController();request=active;
 try{
   let files;
   try {files=await publicArchiveFiles(data.id,AbortSignal.any([active.signal,AbortSignal.timeout(7000)]));}
   catch {
     if(active.signal.aborted)return;
     const response=await fetch('/api/archive?id='+encodeURIComponent(data.id),{signal:active.signal});
     if(!response.ok)throw Error();
     ({files}=await response.json());
   }
   if(active.signal.aborted)return;
   kind.textContent=files.length?'源站直链':'官方预览';
   message.textContent=files.length?'以下链接直接由 Internet Archive 提供。':'未找到明确开放授权且可直下的视频文件。';
   for(const file of files)action(file.name,file.url);
 }catch{if(!active.signal.aborted){kind.textContent='官方预览';message.textContent='暂时无法查询直链，可以打开原站。';}}
});
