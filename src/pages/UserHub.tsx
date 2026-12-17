import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Activity, ArrowLeft, ArrowRight, BarChart3, BookOpen, Boxes, FileText, Film, LayoutGrid, LockKeyhole, LogIn, LogOut, Monitor, Pencil, Plus, RefreshCw, ShieldCheck, Star, UserRound } from 'lucide-react';
import { useAuthStore } from '@/hooks/useAuthStore';
import { api } from '@/lib/api';
import { HomeLink } from '@/components/HomeLink';
import { useDocumentMeta } from '@/hooks/useDocumentMeta';
import { hubLoginHref } from '@/lib/user-hub-navigation';
import { AdminAnalytics } from '@/components/AdminAnalytics';
import './user-hub.css';

type Profile={displayName:string;bio:string;accent:string;sync:boolean};
type ItemInput={url:string;title:string;position:string;percent:number;favorite:boolean};
type Item=ItemInput&{site:string;updated_at:number};
type Hub={profile:Profile;items:Item[]};
type Metric={key:string;label:string;value:number|null};
type SiteCount={site:string;name:string;views:number|null;today:number|null;startedAt:string|null;lastAt:number|null};
type Stats={sites?:SiteCount[];metrics:Metric[];trend:{day:string;visits:number}[]|null;updatedAt:string};
const emptyItem:ItemInput={url:'',title:'',position:'',percent:0,favorite:true};
const number=new Intl.NumberFormat('zh-CN').format;
const onUserHost=()=>window.location.hostname==='user.yukino.bond';
const profileURL=()=>onUserHost()?'/':'/user';
const adminURL=()=>onUserHost()?'/admin':'/admin';
async function hubRequest<T>(action='',method='GET',body?:unknown,signal?:AbortSignal):Promise<T>{
 const res=await fetch('/api/user-hub'+(action?'?action='+action:''),{
  method,signal,cache:'no-store',credentials:'same-origin',...(body===undefined?{}:{headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})
 });
 const value=await res.json().catch(()=>null);
 if(!res.ok||!value)throw new Error(typeof value?.error==='string'?value.error:'暂时无法连接个人中心，请重试。');
 return value;
}
const workspaceLinks = [
 {title:'文章管理',description:'撰写、编辑和发布博客文章',href:'https://www.yukino.bond/admin/posts',Icon:FileText},
 {title:'资源管理',description:'管理资源列表与下载链接',href:'https://www.yukino.bond/admin/box',Icon:Boxes},
 {title:'设备与环境',description:'编辑设备、软件和页面介绍',href:'https://uses.yukino.bond/',Icon:Monitor},
] as const;
function LoginNote({admin}:{admin:boolean}){
 const features=admin
  ? [{Icon:BarChart3,title:'运营数据',caption:'访问趋势与站点指标'},{Icon:Activity,title:'服务状态',caption:'快速定位异常项目'},{Icon:LayoutGrid,title:'内容管理',caption:'文章、资源与设备'}]
  : [{Icon:UserRound,title:'个人资料',caption:'昵称、简介和头像颜色'},{Icon:BookOpen,title:'收藏与进度',caption:'记录小说章节或影片看到哪儿'},{Icon:ShieldCheck,title:'私有空间',caption:'只在开启同步后保存新记录'}];
 return <div className="hub-welcome">
  <section className="portal-card glass-panel hub-card hub-login" aria-labelledby="hub-login-title">
   <div className="hub-card-icon"><LockKeyhole size={20} aria-hidden="true"/></div>
   <h2 id="hub-login-title">{admin?'登录管理台':'欢迎回来'}</h2>
   <p>{admin?'使用现有管理员账号，查看统计并管理站点内容。':'使用现有 Yukino 账号，继续整理你的资料和收藏。'}</p>
   <a className="primary-button hub-primary" data-yukino-direct-login href={hubLoginHref(window.location.hostname,admin?'admin':'personal',window.location.href)}><LogIn size={17} aria-hidden="true"/>登录 Yukino<ArrowRight size={15} aria-hidden="true"/></a>
  </section>
  <ul className="portal-card glass-panel hub-card hub-feature-list" aria-label={admin?'管理台功能':'个人中心功能'}>{features.map(({Icon,title,caption})=><li key={title}><span className="hub-card-icon"><Icon size={18} aria-hidden="true"/></span><div><strong>{title}</strong><p>{caption}</p></div></li>)}</ul>
 </div>;
}
export default function UserHub({admin=false}:{admin?:boolean}){
 const user=useAuthStore(s=>s.user), checking=useAuthStore(s=>s.isLoading);
 const title=admin?'全站统计':'个人中心';
 const description=admin?'在同一个管理台查看站点指标、服务状态和内容。':'整理个人资料、收藏与阅读观看进度。';
 useDocumentMeta(title,description);
 return <div className="portal-page hub-page">
  <header className="portal-heading hub-hero">
   <div className="hub-heading-links"><HomeLink className="text-link"><ArrowLeft size={14} aria-hidden="true"/>返回主页</HomeLink><span className="hub-access"><LockKeyhole size={13} aria-hidden="true"/>{admin?'管理员专用':'仅自己可见'}</span></div>
   <p className="eyebrow">{admin?'SITE MANAGEMENT':'PERSONAL SPACE'}</p>
   <h1 className="font-display">{title}</h1><p>{description}</p>
  </header>
  {user&&!checking&&<nav className="hub-tabs filter-chips" aria-label="个人中心导航"><a className="pill-button" aria-current={!admin?'page':undefined} href={profileURL()}><UserRound size={16} aria-hidden="true"/>我的空间</a>{user.role==='admin'&&<a className="pill-button" aria-current={admin?'page':undefined} href={adminURL()}><BarChart3 size={16} aria-hidden="true"/>管理台</a>}</nav>}
  {checking?<section className="portal-card hub-card" role="status">正在确认登录状态…</section>:!user?<LoginNote admin={admin}/>:admin?(user.role==='admin'?<Dashboard key={user.id}/>:<section className="portal-card hub-card" role="alert"><h2>仅管理员可查看</h2><a href={profileURL()}>返回我的空间</a></section>):<Personal key={user.id}/>}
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
 if(!data||!draft)return <section className="portal-card hub-card" role={error?'alert':'status'}>{error||'正在加载个人空间…'} {error&&<button className="pill-button hub-secondary" onClick={()=>{setError('');setRefresh(n=>n+1);}}>重试</button>}</section>;
 const visible=data.items.filter(i=>filter==='all'||(filter==='fav'?i.favorite:filter==='books'?['轻小说','小说'].includes(i.site):!['轻小说','小说'].includes(i.site)));
 return <>
  <div aria-live="polite" className="hub-feedback">{error?<p role="alert">{error}</p>:notice}</div>
  <div className="hub-columns">
   <section className="portal-card hub-card">
    <div className="hub-profile-title"><div className={'hub-avatar '+draft.accent} aria-hidden="true">{Array.from(draft.displayName.trim()||'雪')[0]}</div><div><h2>个人资料</h2></div></div>
    <form className="hub-form" onSubmit={e=>void save(e,'profile',draft)}>
     <label>昵称<input required maxLength={48} value={draft.displayName} onChange={e=>setDraft({...draft,displayName:e.target.value})}/></label>
     <label>简介<textarea maxLength={260} rows={3} value={draft.bio} onChange={e=>setDraft({...draft,bio:e.target.value})}/></label>
     <label>头像颜色<select value={draft.accent} onChange={e=>setDraft({...draft,accent:e.target.value})}><option value="slate">雾蓝</option><option value="rose">莓红</option><option value="teal">青绿</option><option value="violet">淡紫</option></select></label>
     <label className="hub-check"><input type="checkbox" checked={draft.sync} onChange={e=>setDraft({...draft,sync:e.target.checked})}/> 启用新收藏与进度同步</label>
     <small>资料与记录仅自己可见。旧浏览器记录不会读取或导入。关闭同步会保留已保存的记录。</small>
     <button className="primary-button hub-primary" disabled={busy}>保存资料</button>
    </form>
   </section>
   <section className="portal-card hub-card">
    <h2 className="hub-label"><Plus size={18} aria-hidden="true"/>{edit?'编辑收藏与进度':'添加收藏与进度'}</h2>
    {!data.profile.sync?<p>在个人资料中启用同步并保存，就能添加新记录。</p>:<form className="hub-form" onSubmit={e=>void save(e,'item',item)}>
     <label>作品标题<input required maxLength={120} value={item.title} onChange={e=>setItem({...item,title:e.target.value})}/></label>
     <label>Yukino 小说或影视作品链接<input type="url" required maxLength={500} readOnly={Boolean(edit)} placeholder="https://novel.yukino.bond/book/…" value={item.url} onChange={e=>setItem({...item,url:e.target.value})}/></label>
     <div className="hub-fields"><label>当前章节／集数／时间点<input maxLength={100} placeholder="第 5 章 / 23:18" value={item.position} onChange={e=>setItem({...item,position:e.target.value})}/></label><label>进度 %<input type="number" min={0} max={100} step={1} required value={item.percent} onChange={e=>setItem({...item,percent:Number(e.target.value)})}/></label></div>
     <label className="hub-check"><input type="checkbox" checked={item.favorite} onChange={e=>setItem({...item,favorite:e.target.checked})}/> 加入收藏</label>
     <div className="hub-actions"><button className="primary-button hub-primary" disabled={busy}>保存记录</button>{edit&&<button type="button" className="pill-button hub-secondary" onClick={()=>{setEdit('');setItem(emptyItem);}}>取消编辑</button>}</div>
    </form>}
   </section>
  </div>
  <section className="portal-card hub-card">
   <div className="hub-section-head"><div><h2 className="hub-label"><BookOpen size={18} aria-hidden="true"/>我的收藏与进度</h2></div><label>筛选<select value={filter} onChange={e=>setFilter(e.target.value)}><option value="all">全部</option><option value="fav">仅收藏</option><option value="books">小说</option><option value="videos">影视</option></select></label></div>
   {!visible.length?<p className="hub-empty"><BookOpen size={18} aria-hidden="true"/>{data.items.length?'这个分类还没有记录。':'还没有新记录。添加第一部小说或影片吧。'}</p>:<ul className="hub-list">{visible.map(x=><li key={x.url}>
    <div className="hub-item-icon" aria-hidden="true">{['轻小说','小说'].includes(x.site)?<BookOpen size={18}/>:<Film size={18}/>}</div>
    <div className="hub-item-body"><a href={x.url} target="_blank" rel="noreferrer">{x.title}</a> {x.favorite&&<Star size={14} aria-label="已收藏"/>}<span>{x.site}{x.position?' · '+x.position:''}</span><progress max={100} value={x.percent} aria-label={x.title+'的进度'}/><span>{x.percent}%</span></div>
    <div className="hub-actions"><button type="button" className="pill-button hub-secondary" aria-label={'编辑 '+x.title} disabled={!data.profile.sync||busy} onClick={()=>{setEdit(x.url);setItem(x);}}><Pencil size={14}/> 编辑</button><form onSubmit={e=>{e.preventDefault();if(window.confirm('移除这条收藏和进度？'))void save(e,'item',{url:x.url},'DELETE');}}><button className="pill-button hub-secondary" disabled={busy}>移除</button></form></div>
   </li>)}</ul>}
  </section>
 </>;
}
const statusURL='https://status.yukino.bond/';
type Status={checkedAt:string;services:{name:string;state:string;url:string}[]};
function Dashboard(){
 const user=useAuthStore(state=>state.user), logout=useAuthStore(state=>state.logout);
 const [signingOut,setSigningOut]=useState(false),[logoutError,setLogoutError]=useState('');
 async function signOut(){
  if(signingOut)return;
  setSigningOut(true);setLogoutError('');
  try{await api.logout();logout();}
  catch{setLogoutError('退出失败，请重试。');}
  finally{setSigningOut(false);}
 }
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
  <section className="portal-card glass-panel hub-card" aria-labelledby="hub-workspace">
   <div className="hub-section-head"><h2 className="hub-label" id="hub-workspace"><LayoutGrid size={18} aria-hidden="true"/>管理工作区</h2><button type="button" className="pill-button hub-secondary" onClick={()=>void signOut()} disabled={signingOut}><LogOut size={15} aria-hidden="true"/>{signingOut?'退出中…':'退出登录'}</button></div>
   <p>{user?.name&&<>当前账号：<strong>{user.name}</strong> · </>}管理员</p>{logoutError&&<p className="hub-feedback" role="alert">{logoutError}</p>}
   <div className="hub-workspace">{workspaceLinks.map(({title,description,href,Icon})=><a className="hub-workspace-link" key={title} href={href}><span className="hub-card-icon"><Icon size={18} aria-hidden="true"/></span><span><strong>{title}</strong><small>{description}</small></span><ArrowRight size={15} aria-hidden="true"/></a>)}</div>
  </section>
  <div className="hub-section-head hub-stats-toolbar"><p>{stats?'统计更新：'+new Date(stats.updatedAt).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai'}):'正在读取统计…'}</p><button className="pill-button hub-secondary" onClick={reload}><RefreshCw size={15} aria-hidden="true"/>刷新数据</button></div>
  {err&&<p className="hub-feedback" role="alert">{err}</p>}
  {stats&&<>
   <section className="hub-metrics" aria-label="站点指标">{stats.metrics.map(m=><div key={m.key} className="portal-card hub-card"><span>{m.label}</span><strong>{m.value===null?'无数据':number(m.value)}</strong></div>)}</section>
   <AdminAnalytics sites={stats.sites} epoch={epoch}/>
   {stats.sites&&<section className="portal-card hub-card"><h2 className="hub-label">各子域访问统计</h2><p>已收到 {stats.sites.filter(site=>site.views!==null).length}/{stats.sites.length} 个站点的访问记录。从本次启用后累计，不代表独立访客数。尚未收到记录的站点显示“无数据”。</p><ul className="hub-status-list">{stats.sites.map(site=><li key={site.site}><span><strong>{site.name}</strong><small style={{display:'block',overflowWrap:'anywhere'}}>{site.site}</small></span><span>今日 {site.today===null?'—':number(site.today)} · 累计 {site.views===null?'无数据':number(site.views)}</span></li>)}</ul></section>}
   <section className="portal-card hub-card"><h2 className="hub-label"><BarChart3 size={18} aria-hidden="true"/>主站访问趋势</h2><p>只展示数据库仍保留的日期；没有记录的日期不补成零。最近一天可能尚未结束。</p>
    {!stats.trend?.length?<p className="hub-empty">暂无可用历史。</p>:<ul className="hub-bars">{stats.trend.map(d=><li key={d.day}><span>{d.day.slice(5)}</span><meter min={0} max={max} value={d.visits} aria-label={d.day+'浏览量'}/><strong>{number(d.visits)}</strong></li>)}</ul>}
   </section>
  </>}
  <section className="portal-card hub-card"><div className="hub-section-head"><h2 className="hub-label"><Activity size={18} aria-hidden="true"/>全站服务状态</h2><a href={statusURL}>打开状态页</a></div>
   {statusErr&&<p role="alert">状态源暂时无法读取，不代表服务都异常。</p>}
   {status?<><p>检测时间：{new Date(status.checkedAt).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai'})}</p><ul className="hub-bars">{states.map(([key,label])=>{const count=status.services.filter(x=>x.state===key).length;return <li key={key} data-state={key}><span>{label}</span><meter min={0} max={Math.max(1,status.services.length)} value={count} aria-label={label}/><strong>{count}</strong></li>;})}</ul><details><summary>查看各项服务</summary><ul className="hub-health">{status.services.map((s,i)=><li key={i}><span>{s.name}</span><strong>{states.find(([key])=>key===s.state)?.[1]??'未确认'}</strong></li>)}</ul></details></>:!statusErr?<p role="status">正在读取状态…</p>:null}
  </section>
  <p className="hub-coverage"><ShieldCheck size={16} aria-hidden="true"/>访问统计从各站接入之日开始，不回填历史；不展示任何个人收藏或观看明细。</p>
 </>;
}
