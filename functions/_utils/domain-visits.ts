import {VISIT_SITES} from '../../shared/analytics/sites.mjs';

type SQL={bind(...values:unknown[]):SQL;run():Promise<{meta?:{changes?:number}}>;all():Promise<{results?:Record<string,unknown>[]}>};
export type DomainVisitDB={prepare(sql:string):SQL};
const ready=new WeakMap<object,Promise<void>>();
export async function prepareDomainVisits(db:DomainVisitDB){
  let work=ready.get(db);
  if(!work){work=(async()=>{
    await db.prepare('CREATE TABLE IF NOT EXISTS domain_visit_total (site TEXT PRIMARY KEY, views INTEGER NOT NULL, started_at TEXT NOT NULL, last_at INTEGER NOT NULL)').run();
    await db.prepare('CREATE TABLE IF NOT EXISTS domain_visit_day (site TEXT NOT NULL, day TEXT NOT NULL, views INTEGER NOT NULL, PRIMARY KEY(site,day))').run();
    await db.prepare('CREATE TABLE IF NOT EXISTS domain_visit_events (id TEXT NOT NULL, site TEXT NOT NULL, day TEXT NOT NULL, PRIMARY KEY(id,site))').run();
    await db.prepare(`CREATE TRIGGER IF NOT EXISTS domain_visit_increment AFTER INSERT ON domain_visit_events BEGIN
      INSERT INTO domain_visit_total(site,views,started_at,last_at) VALUES (new.site,1,strftime('%Y-%m-%dT%H:%M:%fZ','now'),unixepoch()*1000)
      ON CONFLICT(site) DO UPDATE SET views=views+1,last_at=excluded.last_at;
      INSERT INTO domain_visit_day(site,day,views) VALUES (new.site,new.day,1)
      ON CONFLICT(site,day) DO UPDATE SET views=views+1;
    END`).run();
    await db.prepare('DELETE FROM domain_visit_events WHERE day < ?').bind(new Date(Date.now()-7*86400000).toISOString().slice(0,10)).run();
    await db.prepare('DELETE FROM domain_visit_day WHERE day < ?').bind(new Date(Date.now()-90*86400000).toISOString().slice(0,10)).run();
  })();ready.set(db,work);}
  try{await work;}catch(error){ready.delete(db);throw error;}
}

export async function readDomainVisits(db:DomainVisitDB){
  let rows:Record<string,unknown>[]=[];
  const day=new Date(Date.now()+8*3600000).toISOString().slice(0,10);
  try{
    rows=(await db.prepare(`SELECT t.site,t.views,t.started_at,t.last_at,coalesce(d.views,0) AS today
      FROM domain_visit_total t LEFT JOIN domain_visit_day d ON t.site=d.site AND d.day=?`).bind(day).all()).results??[];
  }catch{/* No collector records yet. Keep the coverage gap explicit. */}
  return VISIT_SITES.map(({site,name})=>{
    const row=rows.find(r=>r.site===site);
    const count=(value:unknown)=>typeof value==='number'&&Number.isSafeInteger(value)&&value>=0?value:null;
    return {site,name,views:count(row?.views),today:count(row?.today),startedAt:typeof row?.started_at==='string'?row.started_at:null,
      lastAt:typeof row?.last_at==='number'&&Number.isFinite(row.last_at)?row.last_at:null};
  });
}
