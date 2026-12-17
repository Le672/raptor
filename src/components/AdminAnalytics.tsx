import { useEffect, useState } from 'react';
import { Activity, BarChart3, Gauge, Globe2, TrainFront } from 'lucide-react';

type Bucket = {label:string;count:number};
type Analytics = {
 start:string;site:string|null;visitDays:Bucket[]|null;telemetryAvailable:boolean;
 visitors:{countries:Bucket[];networks:Bucket[]};
 rail:{calls:number;meanMs:number|null;modes:Bucket[];outcomes:Bucket[];corridors:Bucket[];days:Bucket[]|null};
 portal:Bucket[];features?:{site:string;action:string;count:number}[];
};
type SpeedBucket={label:string;bytes:number;sessions:number;finished?:number};
type Speed={total:{bytes:number;sessions:number}|null;detail:{days:SpeedBucket[];distribution:SpeedBucket[]}|null};
const format=new Intl.NumberFormat('zh-CN').format;
const region=new Intl.DisplayNames(['zh-CN'],{type:'region'});
const railTitles:Record<string,string>={query:'余票查询',hubs:'中转候选',journey:'车次时刻',delays:'正晚点',fare:'铁路票价',equipment:'车型及担当',board:'站台大屏','board-row':'大屏单条','journey-board':'车次到发','rail-national':'全国运行图','national-station':'经停站','rail-bureaus':'路局资料',stations:'国铁站库','city-transit':'市内接驳','urban-fare':'市内费用',invalid:'无效类型'};
const outcomes:Record<string,string>={ok:'成功 / 缓存命中',rejected:'请求未通过',limited:'限流 / 暂停',error:'接口异常'};
const featureTitles:Record<string,string>={search:'搜索', 'play-start':'开始播放', 'chapter-open':'打开章节','resolve-request':'提交直链查询','resolve-ready':'找到直链','resolve-unavailable':'未取得直链','official-preview':'打开官方预览'};
const portalTitles:Record<string,string>={news:'新闻',weather:'天气',feed:'RSS',f1:'F1','f1-vote':'F1 投票',ip:'IP 查询',status:'状态页',posts:'文章',resources:'资源'};
const bytes=(value:number)=>{
 let n=value, unit=0;const units=['B','KB','MB','GB','TB','PB'];
 while(n>=1000&&unit<units.length-1){n/=1000;unit++;}
 return new Intl.NumberFormat('zh-CN',{maximumFractionDigits:2}).format(n)+' '+units[unit];
};
const country=(code:string)=>/^[A-Z]{2}$/.test(code)?region.of(code)||code:'未知地区';
function Bars({rows, names, display=format, empty='这段时间没有可用记录。'}:{
 rows:Bucket[]|null|undefined;names?:(s:string)=>string;display?:(n:number)=>string;empty?:string;
}){
 const max=Math.max(1,...(rows||[]).map(row=>row.count));
 if(!rows?.length)return <p className="hub-empty">{empty}</p>;
 return <ul className="hub-bars hub-analytics-bars">{rows.map(row=><li key={row.label}>
  <span>{names?.(row.label)??row.label}</span>
  <meter min={0} max={max} value={row.count} aria-label={names?.(row.label)??row.label}/>
  <strong>{display(row.count)}</strong>
 </li>)}</ul>;
}
const dayName=(d:string)=>d.slice(5);
function fromSpeed(rows:SpeedBucket[]|undefined,metric:'bytes'|'sessions'|'finished'):Bucket[]|undefined{
 return rows?.map(row=>({label:row.label,count:row[metric]||0}));
}
async function getAnalytics<T>(query:URLSearchParams,signal:AbortSignal):Promise<T>{
 const res=await fetch('/api/user-hub?'+query,{signal,credentials:'same-origin',cache:'no-store'});
 if(!res.ok)throw Error('暂时无法读取此数据');
 return res.json();
}
export function AdminAnalytics({sites,epoch}:{sites?:{site:string;name:string}[];epoch:number}){
 const [days,setDays]=useState('7'),[site,setSite]=useState(''),[data,setData]=useState<Analytics|null>(null),[speed,setSpeed]=useState<Speed|null>(null);
 const [availability,setAvailability]=useState<'loading'|'ready'|'error'>('loading');
 const [speedAvailability,setSpeedAvailability]=useState<'loading'|'ready'|'error'>('loading');
 useEffect(()=>{
  const controller=new AbortController(), signal=AbortSignal.any([controller.signal,AbortSignal.timeout(10000)]);
  setAvailability('loading');setData(null);
  const params=new URLSearchParams({action:'analytics',days}); if(site)params.set('site',site);
  void getAnalytics<Analytics>(params,signal).then(value=>{if(!value?.visitors||!value.rail||!Array.isArray(value.portal))throw Error();if(!controller.signal.aborted){setData(value);setAvailability('ready');}}).catch(()=>{if(!controller.signal.aborted)setAvailability('error');});
  return()=>controller.abort();
 },[days,site,epoch]);
 useEffect(()=>{
  const controller=new AbortController(), signal=AbortSignal.any([controller.signal,AbortSignal.timeout(10000)]);
  setSpeedAvailability('loading');setSpeed(null);
  void getAnalytics<Speed>(new URLSearchParams({action:'speed-stats',days}),signal).then(value=>{if(!controller.signal.aborted){setSpeed(value);setSpeedAvailability('ready');}}).catch(()=>{if(!controller.signal.aborted)setSpeedAvailability('error');});
  return()=>controller.abort();
 },[days,epoch]);
 return <div className="hub-analytics">
  <section className="portal-card hub-card hub-analytics-head" aria-labelledby="hub-analytics-title">
   <div><h2 id="hub-analytics-title" className="hub-label"><BarChart3 size={18} aria-hidden="true"/>流量与功能用量</h2><p>{data?'从 '+data.start+' 起 · 北京时间':'访问、测速及铁路查询'}</p></div>
   <div className="hub-analytics-filters">
    <label>时间范围 <select value={days} onChange={e=>setDays(e.target.value)}><option value="7">近 7 天</option><option value="30">近 30 天</option></select></label>
    <label>访问站点 <select value={site} onChange={e=>setSite(e.target.value)}><option value="">全站</option>{sites?.map(s=><option key={s.site} value={s.site}>{s.name}</option>)}</select></label>
   </div>
  </section>
  {availability==='error'&&<p className="hub-feedback" role="alert">访问与接口统计暂时无法读取。</p>}
  <section className="portal-card hub-card" aria-labelledby="hub-audience">
   <h2 id="hub-audience" className="hub-label"><Globe2 size={18} aria-hidden="true"/>访客分布</h2>
   {availability==='loading'?<p role="status">读取访问统计…</p>:data&&<>
    <div className="hub-analytics-grid"><div><h3>每天浏览次数</h3><Bars rows={data.visitDays} names={dayName}/></div><div><h3>国家或地区</h3><Bars rows={data.visitors.countries} names={country}/></div></div>
    <details><summary>查看匿名 IP 网段</summary><Bars rows={data.visitors.networks} empty="没有达到展示门槛的网段。"/><p>只保留 IPv4 /24、IPv6 /48，少于 3 次不展示。浏览次数不等于独立访客。</p></details>
   </>}
  </section>
  <section className="portal-card hub-card" aria-labelledby="hub-rail-analytics">
   <h2 id="hub-rail-analytics" className="hub-label"><TrainFront size={18} aria-hidden="true"/>CR 铁路查询</h2>
   {data&&!data.telemetryAvailable&&<p className="hub-empty">新统计尚无记录。</p>}
   {data?.telemetryAvailable&&<><div className="hub-analytics-kpis"><strong>{format(data.rail.calls)} 次接口请求</strong><span>{data.rail.meanMs===null?'暂无耗时':`平均 ${format(data.rail.meanMs)} ms`}</span></div>
    <div className="hub-analytics-grid"><div><h3>查询类型</h3><Bars rows={data.rail.modes} names={name=>railTitles[name]||name}/></div><div><h3>请求结果</h3><Bars rows={data.rail.outcomes} names={name=>outcomes[name]||name}/></div></div>
    <details><summary>每天查询与热门区间</summary><div className="hub-analytics-grid"><div><h3>每天请求</h3><Bars rows={data.rail.days} names={dayName}/></div><div><h3>热门区间（车站代码）</h3><Bars rows={data.rail.corridors}/></div></div></details>
    <p>一次中转或余票监控可能发出多个请求，不能当作一次手动搜索；不含浏览器缓存、未到达接口的请求。</p>
   </>}
  </section>
  <section className="portal-card hub-card" aria-labelledby="hub-speed-analytics">
   <h2 id="hub-speed-analytics" className="hub-label"><Gauge size={18} aria-hidden="true"/>Speed 测速流量</h2>
   {speedAvailability==='loading'&&<p role="status">读取测速报告…</p>}
   {speed?.total&&<div className="hub-analytics-kpis"><strong>{bytes(speed.total.bytes)} 累计流量</strong><span>{format(speed.total.sessions)} 个有流量的任务</span></div>}
   {speed?.detail?<><div className="hub-analytics-grid">
    <div><h3>每天流量</h3><Bars rows={fromSpeed(speed.detail.days,'bytes')} names={dayName} display={bytes}/></div>
    <div><h3>单次任务流量分布</h3><Bars rows={fromSpeed(speed.detail.distribution,'sessions')}/></div>
   </div><details><summary>每天测速次数与完成次数</summary><div className="hub-analytics-grid"><Bars rows={fromSpeed(speed.detail.days,'sessions')} names={dayName}/><Bars rows={fromSpeed(speed.detail.days,'finished')} names={dayName}/></div></details>
    <p>按任务开始日期统计客户端报告的流量，不是你的 VPS 出站账单。</p>
    </>:speedAvailability!=='loading'&&<p className="hub-empty">{speed?.total?'测速累计已接入；细分接口尚不可用。':'测速数据源暂不可用。'}</p>}
  </section>
  <section className="portal-card hub-card" aria-labelledby="hub-others-analytics">
   <h2 id="hub-others-analytics" className="hub-label"><Activity size={18} aria-hidden="true"/>其他功能用量</h2>
   {data&&<Bars rows={data.portal} names={name=>portalTitles[name]||name}/>}
   <h3>独立子站功能</h3>
   {data&&<Bars rows={data.features?.map(row=>({label:(sites?.find(s=>s.site===row.site)?.name||row.site)+' · '+(featureTitles[row.action]||row.action),count:row.count}))} empty="尚无新功能事件。"/>}
   <p>仅统计已接入的功能动作，不记录搜索词、链接、作品、邮件正文或个人观看历史。</p>
  </section>
 </div>;
}
