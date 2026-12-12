// @vitest-environment node
import {afterEach,beforeEach,expect,it} from 'vitest';
import {createPortalDb} from './fixtures/portal-db';
import {onRequest} from '../../functions/api/domain-visits';
import {readDomainVisits} from '../../functions/_utils/domain-visits';

let DB:ReturnType<typeof createPortalDb>;
beforeEach(()=>{DB=createPortalDb();});
afterEach(()=>DB.sqlite.close());
const post=(origin:string,id:string=crypto.randomUUID())=>onRequest({env:{DB},request:new Request('https://www.yukino.bond/api/domain-visits',{
  method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify({id}),
})});

it('counts visits by trusted subdomain and deduplicates a retry without recording paths or identities',async()=>{
  const id:string=crypto.randomUUID();
  expect((await post('https://news.yukino.bond',id)).status).toBe(204);
  await post('https://news.yukino.bond',id);
  await post('https://ln.yukino.bond');
  const sites=await readDomainVisits(DB);
  expect(sites.find(s=>s.site==='news.yukino.bond')).toMatchObject({views:1,today:1});
  expect(sites.find(s=>s.site==='ln.yukino.bond')).toMatchObject({views:1,today:1});
  expect(sites.find(s=>s.site==='videodl.yukino.bond')?.views).toBeNull();
  const columns=DB.sqlite.prepare('PRAGMA table_info(domain_visit_events)').all().map((r:any)=>r.name);
  expect(columns).toEqual(['id','site','day']);
});

it('rejects unrelated and forged origins, missing origins, and invalid identifiers before writing',async()=>{
  for(const origin of ['https://outside.invalid','https://news.yukino.bond.attacker.invalid','https://api.yukino.bond','https://news.yukino.bond/path','http://news.yukino.bond','']){
    expect((await post(origin)).status).toBe(403);
  }
  expect((await post('https://news.yukino.bond','invalid')).status).toBe(400);
  expect(DB.sqlite.prepare("SELECT name FROM sqlite_master WHERE name='domain_visit_events'").get()).toBeUndefined();
});

it('keeps site totals after event cleanup and does not expose statistics on the public collector',async()=>{
  await post('https://yukino.bond');
  DB.sqlite.exec('DELETE FROM domain_visit_events');
  expect((await readDomainVisits(DB)).find(s=>s.site==='www.yukino.bond')?.views).toBe(1);
  const response=await onRequest({env:{DB},request:new Request('https://www.yukino.bond/api/domain-visits',{headers:{Origin:'https://www.yukino.bond'}})});
  expect(response.status).toBe(405);
});
