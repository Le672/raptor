const platforms = [
  ['哔哩哔哩','bilibili.com','www.bilibili.com','m.bilibili.com','b23.tv'],
  ['YouTube','www.youtube.com','youtube.com','m.youtube.com','youtu.be'],
  ['TikTok','www.tiktok.com','tiktok.com','vm.tiktok.com','vt.tiktok.com'],
  ['Vimeo','vimeo.com','www.vimeo.com','player.vimeo.com'],
  ['抖音','douyin.com','www.douyin.com','v.douyin.com'],
  ['快手','www.kuaishou.com','kuaishou.com','v.kuaishou.com','www.gifshow.com'],
  ['小红书','www.xiaohongshu.com','xiaohongshu.com','xhslink.com','www.xhslink.com'],
  ['微博','weibo.com','www.weibo.com','m.weibo.cn','video.weibo.com'],
  ['腾讯视频','v.qq.com','m.v.qq.com'],
  ['爱奇艺','www.iqiyi.com','m.iqiyi.com','iqiyi.com'],
  ['优酷','www.youku.com','v.youku.com','m.youku.com','youku.com'],
  ['芒果 TV','www.mgtv.com','m.mgtv.com','mgtv.com'],
  ['Netflix','www.netflix.com','netflix.com'],['Instagram','www.instagram.com','instagram.com'],
  ['X','x.com','www.x.com','twitter.com','www.twitter.com'],
  ['Facebook','www.facebook.com','facebook.com','fb.watch'],
  ['Twitch','www.twitch.tv','twitch.tv','clips.twitch.tv'],
  ['Dailymotion','www.dailymotion.com','dailymotion.com','dai.ly'],
  ['Internet Archive','archive.org'],['Wikimedia Commons','upload.wikimedia.org','commons.wikimedia.org'],
];
export const slug = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/;
const media = /\.(mp4|webm|ogv)$/i;
const strip = /[，。！？；、）】》」"'<>]+$/u;
const tracking = /^(utm_.+|si|spm_id_from|vd_source|share_source|share_medium|share_plat|share_session_id)$/i;

export function parseVideo(input){
  if(typeof input!=='string'||input.length>4096) throw Error('请粘贴一条有效的分享链接。');
  const text=input.match(/https?:\/\/[^\s<>，。！？；、）】》」]+/iu)?.[0]?.replace(strip,'');
  let u;
  try {u=new URL(text);}catch{throw Error('没找到视频链接，请粘贴原站分享链接。');}
  if(u.protocol!=='https:'||u.username||u.password||u.port) throw Error('只接受支持平台的 HTTPS 链接。');
  const host=u.hostname, path=u.pathname;
  const platform=platforms.find(([, ...hosts])=>hosts.includes(host))?.[0];
  if(!platform) throw Error('这个平台还没接入。请使用视频所在平台的原始分享链接。');
  for(const key of [...u.searchParams.keys()]) if(tracking.test(key)) u.searchParams.delete(key);
  const original=u.href, link={platform,kind:'link',original};
  if(platform==='YouTube'){
    const id=host==='youtu.be'?path.slice(1):path==='/watch'?u.searchParams.get('v'):path.match(/^\/(?:shorts|live|embed)\/([^/]+)\/?$/)?.[1];
    if(/^[\w-]{11}$/.test(id??'')) return {...link,kind:'embed',embed:'https://www.youtube-nocookie.com/embed/'+id};
  }
  if(platform==='哔哩哔哩'){
    const match=path.match(/^\/video\/(BV[\w]{10}|av\d{1,18})\/?$/i);
    if(match){
      const id=match[1], page=Number(u.searchParams.get('p')??1);
      const query=new URLSearchParams({[id.toLowerCase().startsWith('bv')?'bvid':'aid']:id.toLowerCase().startsWith('bv')?id:id.slice(2),autoplay:'0'});
      if(Number.isSafeInteger(page)&&page>0&&page<10000)query.set('page',String(page));
      return {...link,kind:'embed',embed:'https://player.bilibili.com/player.html?'+query};
    }
  }
  if(platform==='TikTok'){
    const id=path.match(/^\/@[\w.]+\/video\/(\d{8,24})\/?$/)?.[1];
    if(id) return {...link,kind:'embed',embed:'https://www.tiktok.com/player/v1/'+id,portrait:true};
  }
  if(platform==='Vimeo'){
    const id=path.match(/^\/(?:video\/)?(\d{1,15})\/?$/)?.[1];
    if(id&&!u.searchParams.has('h'))return {...link,kind:'embed',embed:'https://player.vimeo.com/video/'+id+'?dnt=1'};
  }
  if(platform==='Dailymotion'){
    const id=path.match(host==='dai.ly'?/^\/([A-Za-z0-9]+)\/?$/:/^\/video\/([A-Za-z0-9]+)\/?$/)?.[1];
    if(id)return {...link,kind:'embed',embed:'https://www.dailymotion.com/embed/video/'+id};
  }
  if(host==='archive.org'){
    const id=path.match(/^\/details\/([^/]+)\/?$/)?.[1];
    if(id&&slug.test(id))return {...link,kind:'archive',id,embed:'https://archive.org/embed/'+id};
  }
  if(host==='upload.wikimedia.org'&&path.startsWith('/wikipedia/commons/')&&media.test(path))return {...link,kind:'direct',direct:original};
  return link;
}

export function archiveLinks(id,body){
  const m=body?.metadata, files=body?.files;
  if(!slug.test(id)||m?.mediatype!=='movies'||m?.['access-restricted-item']==='true'||!Array.isArray(files))return [];
  let license;
  try {license=new URL(m.licenseurl);}catch{return [];}
  if(!['https:','http:'].includes(license.protocol)||license.hostname!=='creativecommons.org'||!/^\/(?:licenses|publicdomain)\//.test(license.pathname))return [];
  return files.filter(f=>typeof f?.name==='string'&&f.name.length<240&&!/[\\/]/.test(f.name)&&media.test(f.name)&&f.private!=='true'&&f.private!==true)
    .slice(0,12).map(f=>({name:f.name,url:'https://archive.org/download/'+encodeURIComponent(id)+'/'+encodeURIComponent(f.name)}));
}

export async function publicArchiveFiles(id, signal, request=fetch){
  if(!slug.test(id))throw Error('无效条目');
  const response=await request('https://archive.org/metadata/'+encodeURIComponent(id),{signal,credentials:'omit',redirect:'error'});
  if(!response.ok)throw Error('无法读取公开资料');
  return archiveLinks(id,await response.json());
}
