import {beforeEach,test,expect,vi} from 'vitest';
import {onRequest} from '../../functions/api/user-hub';
import {getCurrentUser} from '../../functions/_utils/auth';

vi.mock('../../functions/_utils/auth',async original=>({
 ...await original<typeof import('../../functions/_utils/auth')>(),
 getCurrentUser:vi.fn(),
}));
const auth=vi.mocked(getCurrentUser);
let calls:string[], params:unknown[][];
function request(method='GET',action='',body?:unknown,origin='https://user.yukino.bond'){
 return new Request('https://user.yukino.bond/api/user-hub'+(action?'?action='+action:''),{
  method,headers:{Origin:origin,...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})
 });
}
function db(){
 const prepare=(sql:string)=>{calls.push(sql);return {
  bind(...p:unknown[]){params.push(p);return this},
  async first(){return sql.includes('user_hub_profile')?null:{n:12}},
  async all(){return {results:[]}},
  async run(){return {meta:{changes:1}}},
 };};
 return {prepare};
}
const viewer={userId:42,name:'Reader',email:'secret@example.com',role:'user'};
beforeEach(()=>{calls=[];params=[];auth.mockReset();});
test('rejects signed-out and ordinary users before privileged table queries', async()=>{
 const env={DB:db()};
 auth.mockResolvedValueOnce(null);
 expect((await onRequest({request:request('GET','stats'),env})).status).toBe(401);
 auth.mockResolvedValueOnce(viewer);
 expect((await onRequest({request:request('GET','stats'),env})).status).toBe(403);
 for(const action of ['analytics','speed-stats']){
  auth.mockResolvedValueOnce(null).mockResolvedValueOnce(viewer);
  expect((await onRequest({request:request('GET',action),env})).status).toBe(401);
  expect((await onRequest({request:request('GET',action),env})).status).toBe(403);
 }
 expect(calls).toEqual([]);
});
test('starts empty, uses signed-in owner, and never returns email',async()=>{
 auth.mockResolvedValue(viewer);
 const res=await onRequest({request:request(),env:{DB:db()}});
 expect(res.headers.get('Cache-Control')).toContain('no-store');
 expect(res.headers.get('Access-Control-Allow-Origin')).toBeNull();
 expect(await res.json()).toEqual({profile:{displayName:'Reader',bio:'',accent:'slate',sync:false},items:[]});
 expect(params).toContainEqual([42]);
});
test('does not accept writes from another origin or identify the account by client input',async()=>{
 auth.mockResolvedValue(viewer);
 const body={displayName:'Reader',bio:'Hi',accent:'rose',sync:true,userId:9};
 expect((await onRequest({request:request('PUT','profile',body,'https://novel.yukino.bond'),env:{DB:db()}})).status).toBe(403);
 expect(calls).toEqual([]);
 const res=await onRequest({request:request('PUT','profile',body),env:{DB:db()}});
 expect(res.status).toBe(200);
 expect(params).toContainEqual([42,'Reader','Hi','rose',1]);
 expect(params.flat()).not.toContain(9);
});
test('does not publish external media URLs or add cloud records without opt-in', async()=>{
 auth.mockResolvedValue(viewer);
 const payload={title:'Test', url:'https://cinema.yukino.bond.example.com/1', position:'第一集',percent:50,favorite:true};
 expect((await onRequest({request:request('PUT','item',payload),env:{DB:db()}})).status).toBe(400);
 expect((await onRequest({request:request('PUT','item',{...payload,url:'https://cinema.yukino.bond/title/test-1'}),env:{DB:db()}})).status).toBe(409);
 expect(calls.some(s=>s.includes('INSERT INTO user_hub_item'))).toBe(false);
});
test('admin returns only aggregate numbers and permitted history',async()=>{
 auth.mockResolvedValue({...viewer,role:'admin'});
 const res=await onRequest({request:request('GET','stats'),env:{DB:db()}});
 expect(res.status).toBe(200);
 const result=await res.json() as {metrics:{key:string;value:number}[];trend:unknown[]};
 expect(result.metrics.find(x=>x.key==='visits')?.value).toBe(12);
 expect(result.trend).toEqual([]);
 expect(JSON.stringify(result)).not.toContain(viewer.email);
 expect(calls.join(' ')).not.toMatch(/SELECT ui?\.\*|SELECT email|SELECT url/);
});
