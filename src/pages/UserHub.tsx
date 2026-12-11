import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { BarChart3, BookOpen, Compass, Film, Pencil, Star, UserRound } from 'lucide-react';
import { useAuthStore } from '@/hooks/useAuthStore';
import './user-hub.css';

type Profile={displayName:string;bio:string;accent:string;sync:boolean};
type ItemInput={url:string;title:string;position:string;percent:number;favorite:boolean};
type Item=ItemInput&{site:string;updated_at:number};
type Hub={profile:Profile;items:Item[]};
type Metric={key:string;label:string;value:number|null};
type Stats={metrics:Metric[];trend:{day:string;visits:number}[]|null;updatedAt:string};
const emptyItem:ItemInput={url:'',title:'',position:'',percent:0,favorite:true};
const number=new Intl.NumberFormat('zh-CN').format;
const onUserHost=()=>window.location.hostname==='user.yukino.bond';
const profileURL=()=>onUserHost()?'/':'/user';
const adminURL=()=>onUserHost()?'/admin':'/user/admin';
async function hubRequest<T>(action='',method='GET',body?:unknown,signal?:AbortSignal):Promise<T>{
 const res=await fetch('/api/user-hub'+(action?'?action='+action:''),{
  method,signal,cache:'no-store',credentials:'same-origin',...(body===undefined?{}:{headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})
 });
 const value=await res.json().catch(()=>null);
 if(!res.ok||!value)throw new Error(typeof value?.error==='string'?value.error:'暂时无法连接个人中心，请重试。');
 return value;
}
function LoginNote(){
 const returnTo=onUserHost()?window.location.origin+window.location.pathname:null;
 const route=returnTo?'/login?returnTo='+encodeURIComponent(returnTo):'/login?next='+encodeURIComponent(window.location.pathname);
 return <section className="portal-card hub-card"><h2>登录后继续</h2><p>使用现有的 Yukino 账号，不需要重新注册。</p><a className="hub-primary" href={'https://www.yukino.bond'+route}>登录 Yukino</a></section>;
}
export default function UserHub({admin=false}:{admin?:boolean}){
 const user=useAuthStore(s=>s.user), checking=useAuthStore(s=>s.isLoading);
 return <div className="portal-page hub-page">
  <header className="portal-heading hub-hero">
   <a href="https://www.yukino.bond/" className="hub-brand"><Compass size={17}/> YUKINO</a>
   <div className="hub-hero-row"><div><p className="hub-kicker">{admin?'OPERATIONS / PRIVATE':'YOUR SPACE / PRIVATE'}</p><h1>{admin?'全站统计':'个人中心'}</h1><p>{admin?'站点运营数据。仅管理员可见。':'昵称、收藏与进度，都在这里。'}</p></div><div className="hub-emblem" aria-hidden="true">{admin?<BarChart3 size={38}/>:<UserRound size={38}/>}</div></div>
   {user&&<nav className="hub-tabs" aria-label="个人中心导航"><a aria-current={!admin?'page':undefined} href={profileURL()}>我的空间</a>{user.role==='admin'&&<a aria-current={admin?'page':undefined} href={adminURL()}>管理员统计</a>}</nav>}
  </header>
  {checking?<section className="portal-card hub-card" role="status">正在确认登录状态…</section>:!user?<LoginNote/>:admin?(user.role==='admin'?<Dashboard key={user.id}/>:<section className="portal-card hub-card" role="alert"><h2>仅管理员可查看</h2><a href={profileURL()}>返回我的空间</a></section>):<Personal key={user.id}/>}
 </div>;
}
function Personal(){
 const [data,setData]=useState<Hub|null>(null),[draft,setDraft]=useState<Profile|null>(null),[item,setItem]=useState<ItemInput>(emptyItem);
 const [edit,setEdit]=useState(''),[filter,setFilter]=useState('all'),[notice,setNotice]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false),[refresh,setRefresh]=useState(0);
 useEffect(()=>{
  const active=new AbortController();
  void hubRequest<Hub>('', 'GET',undefined,active.signal).then(value=>{setData(value);setDraft(value.profile);setError('');}).catch(e=>{if(!active.signal.aborted)setError(e.message);});
  return ()=>active.abort();
 },[refresh]);
 async function save(event:FormEvent,action:string,body:unknown,method='PUT'){
  event.preventDefault();if(busy)return;setBusy(true);setError('');setNotice('');
  try{
   await hubRequest(action,method,body);
   const value=await hubRequest<Hub>();setData(value);setDraft(value.profile);
   if(action==='profile')setNotice('资料已保存。');
   else{setNotice(method==='DELETE'?'记录已移除。':'收藏与进度已保存。');setItem(emptyItem);setEdit('');}
  }catch(e){setError(e instanceof Error?e.message:'保存失败。');}
  finally{setBusy(false);}
 }
 if(!data||!draft)return <section className="portal-card hub-card" role={error?'alert':'status'}>{error||'正在加载个人空间…'} {error&&<button className="hub-secondary" onClick={()=>{setError('');setRefresh(n=>n+1);}}>重试</button>}</section>;
 const visible=data.items.filter(i=>filter==='all'||(filter==='fav'?i.favorite:filter==='books'?['轻小说','小说'].includes(i.site):!['轻小说','小说'].includes(i.site)));
 return <>
  <div aria-live="polite" className="hub-feedback">{error?<p role="alert">{error}</p>:notice}</div>
  <div className="hub-columns">
   <section className="portal-card hub-card">
    <div className="hub-profile-title"><div className={'hub-avatar '+draft.accent} aria-hidden="true">{Array.from(draft.displayName.trim()||'雪')[0]}</div><div><p className="hub-kicker">PROFILE</p><h2>个人资料</h2></div></div>
    <form className="hub-form" onSubmit={e=>void save(e,'profile',draft)}>
     <label>昵称<input required maxLength={48} value={draft.displayName} onChange={e=>setDraft({...draft,displayName:e.target.value})}/></label>
     <label>简介<textarea maxLength={260} rows={3} value={draft.bio} onChange={e=>setDraft({...draft,bio:e.target.value})}/></label>
     <label>头像颜色<select value={draft.accent} onChange={e=>setDraft({...draft,accent:e.target.value})}><option value="slate">雾蓝</option><option value="rose">莓红</option><option value="teal">青绿</option><option value="violet">淡紫</option></select></label>
     <label className="hub-check"><input type="checkbox" checked={draft.sync} onChange={e=>setDraft({...draft,sync:e.target.checked})}/> 启用新收藏与进度同步</label>
     <small>资料与记录仅自己可见。旧浏览器记录不会读取或导入。关闭同步会保留已保存的记录。</small>
     <button className="hub-primary" disabled={busy}>保存资料</button>
    </form>
   </section>
   <section className="portal-card hub-card">
    <p className="hub-kicker">LIBRARY</p><h2>{edit?'编辑收藏与进度':'添加收藏与进度'}</h2>
    {!data.profile.sync?<p>在左侧勾选同步并保存，才会开始记录。旧记录不会上传。</p>:<form className="hub-form" onSubmit={e=>void save(e,'item',item)}>
     <label>作品标题<input required maxLength={120} value={item.title} onChange={e=>setItem({...item,title:e.target.value})}/></label>
     <label>Yukino 小说或影视作品链接<input type="url" required maxLength={500} readOnly={Boolean(edit)} placeholder="https://novel.yukino.bond/book/…" value={item.url} onChange={e=>setItem({...item,url:e.target.value})}/></label>
     <div className="hub-fields"><label>当前章节／集数／时间点<input maxLength={100} placeholder="第 5 章 / 23:18" value={item.position} onChange={e=>setItem({...item,position:e.target.value})}/></label><label>进度 %<input type="number" min={0} max={100} step={1} required value={item.percent} onChange={e=>setItem({...item,percent:Number(e.target.value)})}/></label></div>
     <label className="hub-check"><input type="checkbox" checked={item.favorite} onChange={e=>setItem({...item,favorite:e.target.checked})}/> 加入收藏</label>
     <div className="hub-actions"><button className="hub-primary" disabled={busy}>保存记录</button>{edit&&<button type="button" className="hub-secondary" onClick={()=>{setEdit('');setItem(emptyItem);}}>取消编辑</button>}</div>
    </form>}
   </section>
  </div>
  <section className="portal-card hub-card">
   <div className="hub-section-head"><div><p className="hub-kicker">CONTINUE WHERE YOU LEFT OFF</p><h2>我的收藏与进度</h2></div><label>筛选<select value={filter} onChange={e=>setFilter(e.target.value)}><option value="all">全部</option><option value="fav">仅收藏</option><option value="books">小说</option><option value="videos">影视</option></select></label></div>
   {!visible.length?<p className="hub-empty">{data.items.length?'这个分类还没有记录。':'还没有新记录。添加第一部小说或影片吧。'}</p>:<ul className="hub-list">{visible.map(x=><li key={x.url}>
    <div className="hub-item-icon" aria-hidden="true">{['轻小说','小说'].includes(x.site)?<BookOpen size={18}/>:<Film size={18}/>}</div>
    <div className="hub-item-body"><a href={x.url} target="_blank" rel="noreferrer">{x.title}</a> {x.favorite&&<Star size={14} aria-label="已收藏"/>}<span>{x.site}{x.position?' · '+x.position:''}</span><progress max={100} value={x.percent} aria-label={x.title+'的进度'}/><span>{x.percent}%</span></div>
    <div className="hub-actions"><button type="button" className="hub-secondary" aria-label={'编辑 '+x.title} disabled={!data.profile.sync||busy} onClick={()=>{setEdit(x.url);setItem(x);}}><Pencil size={14}/> 编辑</button><form onSubmit={e=>{e.preventDefault();if(window.confirm('移除这条收藏和进度？'))void save(e,'item',{url:x.url},'DELETE');}}><button className="hub-secondary" disabled={busy}>移除</button></form></div>
   </li>)}</ul>}
  </section>
 </>;
}
const statusURL='https://status.yukino.bond/';
type Status={checkedAt:string;services:{name:string;state:string;url:string}[]};
function Dashboard(){
 const [stats,setStats]=useState<Stats|null>(null),[status,setStatus]=useState<Status|null>(null),[err,setErr]=useState(''),[statusErr,setStatusErr]=useState(false),[epoch,setEpoch]=useState(0);
 const reload=useCallback(()=>{setErr('');setStatusErr(false);setEpoch(i=>i+1);},[]);
 useEffect(()=>{
  const ctl=new AbortController();const signal=AbortSignal.any([ctl.signal,AbortSignal.timeout(15000)]);
  void hubRequest<Stats>('stats','GET',undefined,signal).then(setStats).catch(e=>{if(!ctl.signal.aborted)setErr(e.message);});
  void fetch(statusURL+'api/status',{credentials:'omit',signal:AbortSignal.any([ctl.signal,AbortSignal.timeout(40000)])}).then(async r=>{if(!r.ok)throw Error();const d=await r.json();if(!Array.isArray(d.services)||!Number.isFinite(Date.parse(d.checkedAt)))throw Error();setStatus(d);}).catch(()=>{if(!ctl.signal.aborted)setStatusErr(true);});
  return()=>ctl.abort();
 },[epoch]);
 const max=Math.max(1,...(stats?.trend??[]).map(d=>d.visits));
 const states=[['reachable','可访问'],['error','异常'],['unknown','未确认']] as const;
 return <>
  <div className="hub-section-head"><p>{stats?'统计更新：'+new Date(stats.updatedAt).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai'}):'正在读取统计…'}</p><button className="hub-secondary" onClick={reload}>刷新数据</button></div>
  {err&&<p className="hub-feedback" role="alert">{err}</p>}
  {stats&&<>
   <section className="hub-metrics" aria-label="站点指标">{stats.metrics.map(m=><div key={m.key} className="portal-card hub-card"><span>{m.label}</span><strong>{m.value===null?'无数据':number(m.value)}</strong></div>)}</section>
   <section className="portal-card hub-card"><p className="hub-kicker">MAIN SITE TRAFFIC · UTC+8</p><h2>主站最近访问记录</h2><p>只展示数据库仍保留的日期；没有记录的日期不补成零。最近一天可能尚未结束。</p>
    {!stats.trend?.length?<p className="hub-empty">暂无可用历史。</p>:<ul className="hub-bars">{stats.trend.map(d=><li key={d.day}><span>{d.day.slice(5)}</span><meter min={0} max={max} value={d.visits} aria-label={d.day+'浏览量'}/><strong>{number(d.visits)}</strong></li>)}</ul>}
   </section>
  </>}
  <section className="portal-card hub-card"><p className="hub-kicker">SERVICE HEALTH</p><div className="hub-section-head"><h2>全站服务状态</h2><a href={statusURL}>打开状态页 ↗</a></div>
   {statusErr&&<p role="alert">状态源暂时无法读取，不代表服务都异常。</p>}
   {status?<><p>检测时间：{new Date(status.checkedAt).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai'})}</p><ul className="hub-bars">{states.map(([key,label])=>{const count=status.services.filter(x=>x.state===key).length;return <li key={key} data-state={key}><span>{label}</span><meter min={0} max={Math.max(1,status.services.length)} value={count} aria-label={label}/><strong>{count}</strong></li>;})}</ul><details><summary>查看各项服务</summary><ul className="hub-health">{status.services.map((s,i)=><li key={i}><span>{s.name}</span><strong>{states.find(([key])=>key===s.state)?.[1]??'未确认'}</strong></li>)}</ul></details></>:!statusErr?<p role="status">正在读取状态…</p>:null}
  </section>
  <section className="portal-card hub-card"><h2>数据覆盖</h2><p>网站目前未采集每个子域名的独立访问历史，未接入的功能不会展示推测值。管理员只看聚合指标，不查看个人收藏或观看内容。</p><a href="https://www.yukino.bond/admin">原管理台：文章、资源与设备 ↗</a></section>
 </>;
}
