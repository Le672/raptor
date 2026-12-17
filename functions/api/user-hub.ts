import { readAdminAnalytics } from "../_utils/admin-analytics";
import {readDomainVisits} from '../_utils/domain-visits';
import {getCurrentUser, getAuthToken, sameOriginMutation} from '../_utils/auth';

type Row=Record<string,unknown>;
type SQL={bind(...args:unknown[]):SQL; first():Promise<Row|null>; all():Promise<{results?:Row[]}>; run():Promise<{meta?:{changes?:number}}>};
type DB={prepare(query:string):SQL};
type Context={request:Request;env:{DB?:DB;JWT_SECRET?:string}};
const accentSet=['slate','rose','teal','violet'];
const mediaHosts=new Map([['ln.yukino.bond','轻小说'],['novel.yukino.bond','小说'],['cinema.yukino.bond','影视'],['comic.yukino.bond','动画']]);
function reply(body:unknown,status=200){
 return Response.json(body,{status,headers:{'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Cross-Origin-Resource-Policy':'same-origin'}});
}
const fail=(error:string,status:number)=>reply({error},status);
const str=(x:unknown,max:number)=>typeof x==='string'&&x.trim().length<=max&&!/[\u0000-\u0009\u000b\u000c\u000e-\u001f\u007f]/.test(x)?x.trim():null;
function itemLink(x:unknown){
 if(typeof x!=='string'||x.length>500)return null;
 try{
  const url=new URL(x), site=mediaHosts.get(url.hostname);
  if(!site||url.protocol!=='https:'||url.port||url.username||url.password||url.pathname==='/'||/^\/(?:api|login|register|admin|assets)(?:\/|$)/i.test(url.pathname))return null;
  url.search='';url.hash='';
  return {url:url.href,site};
 }catch{return null;}
}
async function body(request:Request):Promise<Row|null>{
 if(request.headers.get('content-type')?.split(';')[0].trim()!=='application/json')return null;
 const r=request.body?.getReader();if(!r)return null;
 try{
  const decoder=new TextDecoder('utf-8',{fatal:true});
  let n=0,s='';
  for(;;){const {done,value}=await r.read();if(done)break;n+=value.length;if(n>8192)return null;s+=decoder.decode(value,{stream:true});}
  const data=JSON.parse(s+decoder.decode());
  return data&&typeof data==='object'&&!Array.isArray(data)?data:null;
 }catch{return null;}finally{await r.cancel().catch(()=>{});}
}
const profileSQL='CREATE TABLE IF NOT EXISTS user_hub_profile (user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, display_name TEXT NOT NULL, bio TEXT NOT NULL, accent TEXT NOT NULL, sync INTEGER NOT NULL DEFAULT 0 CHECK(sync IN(0,1)))';
const itemSQL='CREATE TABLE IF NOT EXISTS user_hub_item (user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, url TEXT NOT NULL, site TEXT NOT NULL, title TEXT NOT NULL, position TEXT NOT NULL, percent INTEGER NOT NULL CHECK(percent BETWEEN 0 AND 100), favorite INTEGER NOT NULL CHECK(favorite IN(0,1)), updated_at INTEGER NOT NULL, PRIMARY KEY(user_id,url))';
const initializations=new WeakMap<DB,Promise<unknown>>();
async function initialize(db:DB){
 let pending=initializations.get(db);
 if(!pending){pending=(async()=>{await db.prepare(profileSQL).run();await db.prepare(itemSQL).run();})();initializations.set(db,pending);}
 try{await pending;}catch(e){initializations.delete(db);throw e;}
}
const number=(n:unknown)=>typeof n==='number'&&Number.isSafeInteger(n)&&n>=0?n:null;
const counts=[
 ['accounts','账号','SELECT count(*) AS n FROM users'],
 ['posts','已发布文章','SELECT count(*) AS n FROM posts WHERE published=1'],
 ['comments','文章评论','SELECT count(*) AS n FROM comments'],
 ['resources','资源条目','SELECT count(*) AS n FROM box_items'],
 ['votes','F1 投票','SELECT count(*) AS n FROM f1_leclerc_votes'],
 ['sync','已启用同步的账号','SELECT count(*) AS n FROM user_hub_profile WHERE sync=1'],
 ['profiles','已设置个人资料','SELECT count(*) AS n FROM user_hub_profile'],
 ['savedItems','云收藏条目','SELECT count(*) AS n FROM user_hub_item WHERE favorite=1'],
 ['inProgress','云进度条目','SELECT count(*) AS n FROM user_hub_item WHERE percent>0'],
 ['drafts','文章草稿','SELECT count(*) AS n FROM posts WHERE published=0'],
 ['visits','主站累计访问量','SELECT visits AS n FROM site_visit_total WHERE id=1'],
] as const;
const speedBase='https://speed.yukino.bond/api/speed/';
async function speedStats(request:Request,days:7|30){
 const token=getAuthToken(request);
 const load=async(path:string,headers:Record<string,string>={})=>{
   try{
     const response=await fetch(speedBase+path,{headers,redirect:'manual',signal:AbortSignal.timeout(6000)});
     return response.ok?await response.json():null;
   }catch{return null;}
 };
 const [total,detail]=await Promise.all([load('totals'),token?load('analytics?days='+days,{Authorization:'Bearer '+token}):null]);
 return {
   total:total?.source==='anonymous-client-reports'&&number(total.bytes)!==null&&number(total.sessions)!==null
     ?{bytes:total.bytes,sessions:total.sessions}:null,
   detail:Array.isArray(detail?.days)&&Array.isArray(detail?.distribution)?detail:null,
 };
}
async function stats(db:DB){
 const metrics=await Promise.all(counts.map(async([key,label,sql])=>{
   try{return {key,label,value:number((await db.prepare(sql).first())?.n)};}catch{return {key,label,value:null};}
 }));
 let trend:null|{day:string;visits:number}[]=null;
 try{
   const today=new Date(Date.now()+8*3600000).toISOString().slice(0,10);
   const start=Date.parse(today+'T00:00:00+08:00')-6*86400000;
   const {results}=await db.prepare("SELECT date(created_at/1000,'unixepoch','+8 hours') AS day, count(*) AS visits FROM site_visit_events WHERE created_at>=? GROUP BY day ORDER BY day").bind(start).all();
   trend=(results??[]).flatMap(row=>typeof row.day==='string'&&/^\d{4}-\d\d-\d\d$/.test(row.day)&&number(row.visits)!==null?[{day:row.day,visits:Number(row.visits)}]:[]);
 }catch{/* Do not invent older or unavailable records. */}
 const sites=await readDomainVisits(db);
 return {metrics,trend,sites,updatedAt:new Date().toISOString()};
}
export async function onRequest({request,env}:Context){
 const url=new URL(request.url), action=url.searchParams.get('action')??'';
 const read=request.method==='GET';
 if(!read&&!['PUT','DELETE'].includes(request.method))return fail('请求方法不支持',405);
 if(!read&&!sameOriginMutation(request,true))return fail('请在个人中心提交变更',403);
 if(!env.DB)return fail('个人中心暂不可用',503);
 const db=env.DB;
 try{
  const user=await getCurrentUser(request,env);
  if(!user)return fail('请先登录',401);
  if(read&&action==='stats'){
   if(user.role!=='admin')return fail('仅管理员可查看',403);
   return reply(await stats(db));
  }
  if(read&&(action==='analytics'||action==='speed-stats')){
   if(user.role!=='admin')return fail('仅管理员可查看',403);
   const days=url.searchParams.get('days')==='30'?30:7;
   return reply(action==='speed-stats'?await speedStats(request,days):await readAdminAnalytics(db,days,url.searchParams.get('site')));
  }
  const owner=user.userId;
  if(read&&action===''){
   await initialize(db);
   const p=await db.prepare('SELECT display_name,bio,accent,sync FROM user_hub_profile WHERE user_id=?').bind(owner).first();
   const {results}=await db.prepare('SELECT url,site,title,position,percent,favorite,updated_at FROM user_hub_item WHERE user_id=? ORDER BY updated_at DESC LIMIT 200').bind(owner).all();
   return reply({profile:{displayName:p?.display_name??user.name,bio:p?.bio??'',accent:p?.accent??'slate',sync:p?.sync===1},
    items:(results??[]).filter(x=>itemLink(x.url)).map(x=>({...x,favorite:x.favorite===1}))});
  }
  if((request.method==='PUT'&&['profile','item'].includes(action))||(request.method==='DELETE'&&action==='item')){
   const data=await body(request);
   if(!data)return fail('请求格式不正确',400);
   if(action==='profile'){
    const name=str(data.displayName,48), bio=str(data.bio,260), accent=data.accent, sync=data.sync;
    if(!name||bio===null||typeof accent!=='string'||!accentSet.includes(accent)||typeof sync!=='boolean')return fail('请检查昵称、简介与同步设置',400);
    await initialize(db);
    await db.prepare('INSERT INTO user_hub_profile(user_id,display_name,bio,accent,sync) VALUES (?,?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET display_name=excluded.display_name,bio=excluded.bio,accent=excluded.accent,sync=excluded.sync').bind(owner,name,bio,accent,sync?1:0).run();
    return reply({ok:true});
   }
   const link=itemLink(data.url);if(!link)return fail('请填入 Yukino 小说或影视站的 HTTPS 作品地址',400);
   await initialize(db);
   if(request.method==='DELETE'){
    await db.prepare('DELETE FROM user_hub_item WHERE user_id=? AND url=?').bind(owner,link.url).run();
    return reply({ok:true});
   }
   const title=str(data.title,120), position=str(data.position,100), percent=number(data.percent);
   if(!title||position===null||percent===null||percent>100||typeof data.favorite!=='boolean')return fail('请检查标题与进度（0–100）',400);
   const profile=await db.prepare('SELECT sync FROM user_hub_profile WHERE user_id=?').bind(owner).first();
   if(profile?.sync!==1)return fail('请先主动开启云收藏与进度',409);
   const written=await db.prepare(`INSERT INTO user_hub_item(user_id,url,site,title,position,percent,favorite,updated_at)
    SELECT ?,?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM user_hub_profile WHERE user_id=? AND sync=1)
    AND (EXISTS(SELECT 1 FROM user_hub_item WHERE user_id=? AND url=?) OR (SELECT count(*) FROM user_hub_item WHERE user_id=?)<200)
    ON CONFLICT(user_id,url) DO UPDATE SET title=excluded.title,position=excluded.position,percent=excluded.percent,favorite=excluded.favorite,updated_at=excluded.updated_at`)
    .bind(owner,link.url,link.site,title,position,percent,data.favorite?1:0,Date.now(),owner,owner,link.url,owner).run();
   return written.meta?.changes===1?reply({ok:true}):fail('收藏已达 200 条，或同步已关闭',409);
  }
  return fail('未找到这个操作',404);
 }catch{return fail('暂时无法读取或保存，请重试',503);}
}
