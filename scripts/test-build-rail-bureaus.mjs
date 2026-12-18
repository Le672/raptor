import test from 'node:test';
import assert from 'node:assert/strict';
import { candidates, collect, dutyName, datedBureauName, rosterQueryDates } from './build-rail-bureaus.mjs';
const row=(code,id)=>[code,1,[],[],id];
test('prefers unknown to treating duplicated codes or train numbers as the same service',()=>{
  const input={schema:1,trains:[row('G1','24000000G10A'),row('G1','24000000G10B'),row('G5','24000000G50A'),row('G5','24000000G50A'),row('G6','invalid!')]};
  assert.deepEqual(candidates(input),[['G5','24000000G50A']]);
  assert.equal(dutyName({status:0,httpCode:200,content:{status:0,data:{bureauName:'中国铁路广州局集团有限公司',deptName:'乘务段'}}}),'广州局');
  assert.equal(dutyName({status:0,httpCode:200,content:{status:0,data:{deptName:'上海段'}}}),null);
});
test('stops on an upstream refusal and retains only matched verified observations',async()=>{
  const roster=[['G1','24000000G10A'],['G2','24000000G20B'],['G3','24000000G30A'],['G4','24000000G40A']];
  let clock=1_798_000_000_000;const requested=[];
  const previous={rows:[['G2','24000000G20A','北京局',clock-1000],['G4','24000000G40A','上海局',clock-1000]]};
  const batch=await collect(roster,previous,{now:()=>clock,pause:async n=>{clock+=n},lookup:async code=>{requested.push(code);return code==='G1'?{name:'上海局'}:{stop:'upstream-refused-or-throttled'};}});
  assert.deepEqual(requested,['G1','G2']);
  assert.equal(batch.updated,1);assert.equal(batch.rows.length,2);assert.ok(!batch.rows.some(row=>row[0]==='G2'));assert.equal(batch.stopped,'upstream-refused-or-throttled');
});

test('a catch-up pass queries only missing exact IDs and retains the verified cache', async () => {
  const roster=[['G1','24000000G10A'],['G2','24000000G20B'],['G3','24000000G30A']];
  const now=1_798_000_000_000, requested=[];
  const previous={rows:[['G1','24000000G10A','北京局',now-1000],['G2','24000000G20A','北京局',now-1000]]};
  const batch=await collect(roster,previous,{missingOnly:true,now:()=>now,pause:async()=>{},lookup:async code=>{
    requested.push(code);return {name:code==='G2'?'上海局':null};
  }});
  assert.deepEqual(requested,['G2','G3']);
  assert.equal(batch.eligible,3);
  assert.equal(batch.rows.length,2);
  assert.equal(batch.attempted,2);
  assert.equal(batch.updated,1);
  assert.equal(batch.rows[0][3],now-1000);
});

test('uses the dated 12306 bureau field, rejecting invalid responses', () => {
  assert.equal(datedBureauName({status:true,data:{bureau_code_name:'上海',bureau_code:'H'}}),'上海局');
  assert.equal(datedBureauName({status:true,data:{bureau_code_name:'中国铁路青藏集团有限公司'}}),'青藏局');
  assert.equal(datedBureauName({status:true,data:{bureau_code_name:'济南'}}),'济南局');
  assert.equal(datedBureauName({status:false,data:{bureau_code_name:'上海'}}),null);
  assert.equal(datedBureauName({status:true,data:{deptName:'上海客运段'}}),null);
  assert.equal(datedBureauName({status:true,data:{bureau_code_name:'不限'}}),null);
});

test('selects a roster operating date instead of pretending every train runs today', () => {
 const roster={schema:1,days:[['2026-12-17'],['2026-12-18'],['2026-12-19']],trains:[
  ['V1258',5,[],[],'76000V125800'],
  ['G1',6,[],[],'24000000G10A'],
  ['G2',4,[],[],'24000000G20A'],
 ]};
 assert.deepEqual([...rosterQueryDates(roster,'2026-12-18')],[
  ['V1258/76000V125800','2026-12-17'],['G1/24000000G10A','2026-12-18'],['G2/24000000G20A','2026-12-19'],
 ]);
});

test('passes full identity to fetch the correct 12306 running date and refreshes cached rows', async () => {
 const clock=1_798_000_000_000;
 const row=['V1258','76000V125800'];
 const seen=[];
 const batch=await collect([row],{rows:[[...row,'北京局',clock-1000]]},{now:()=>clock,lookup:async (code,trainNo)=>{
  seen.push([code,trainNo]);return {name:'上海局'};
 }});
 assert.deepEqual(seen,[row]);
 assert.deepEqual(batch.rows,[[...row,'上海局',clock]]);
});
