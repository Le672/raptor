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
import { rosterCoverage, mergeRecordedBureaus } from './build-rail-bureaus.mjs';
test('retains verified history but records only exact official dated evidence, never a guessed operator',()=>{
 const now=1797929422311;
 const timetable={schema:1,days:[['2026-12-21'],['2026-12-22']],trains:[
   ['Z21',2,[],[],'2400000Z210Y'],['G1',3,[],[],'24000000100A'],['G1',3,[],[],'24000000100A'],
   ['G2',1,[],[],'24000000200A'],['G2',2,[],[],'24000000200B'],['G3',2,[],[],'24000000300A'],['G3',2,[],[],'24000000300B'],
 ]};
 const prior={schema:1,generatedAt:now-1000,eligible:6,rows:[['G1','24000000100A','北京局',now-1000],['G9','24000000900A','广州局',now-2000]]};
 const evidence=(code,trainNo,queryDate,raw)=>({code,trainNo,queryDate,checkedAt:now,endpoint:'https://kyfw.12306.cn/wxxcx/wechat/bigScreen/queryTrainBureau',response:{status:true,data:{bureau_code_name:raw,bureau_code:'O'}}});
 const covered=rosterCoverage(timetable);
 assert.deepEqual(covered,{validIdentities:6,eligible:4,excludedAmbiguous:2,invalidRows:0,duplicateRows:1});
 const result=mergeRecordedBureaus(timetable,prior,[
   evidence('Z21','2400000Z210Y','2026-12-22','青藏公司'),
   evidence('G2','24000000200B','2026-12-21','上海'), // wrong identity/date
   evidence('G3','24000000300A','2026-12-22','上海'), // ambiguous same date
   evidence('G2','24000000200A','2026-12-21','未知'), // unrecognized official value
 ],{now});
 assert.equal(result.eligible,4); assert.equal(result.updated,1); assert.equal(result.retained,1); assert.equal(result.unknown,2);
 assert.equal(result.rejectedEvidence,3); assert.equal(result.rows.length,2);
 assert.deepEqual(result.archivedRows,[prior.rows[1]]);
 assert.equal(result.rows.find(r=>r[0]==='Z21')[2],'青藏局');
 assert.deepEqual(result.rows.find(r=>r[0]==='Z21').slice(3),[now,{queryDate:'2026-12-22',rawBureau:'青藏公司',bureauCode:'O',source:'12306',endpoint:'https://kyfw.12306.cn/wxxcx/wechat/bigScreen/queryTrainBureau'}]);
 assert.deepEqual(result.rows.find(r=>r[0]==='G1'),prior.rows[0]);
 const second=mergeRecordedBureaus(timetable,result,[evidence('Z21','2400000Z210Y','2026-12-22','青藏公司')],{now:now+100});
 assert.equal(second.updated,0); assert.equal(second.generatedAt,result.generatedAt); assert.deepEqual(second.rows,result.rows); assert.deepEqual(second.archivedRows,result.archivedRows);
 const reappeared={...timetable,trains:[...timetable.trains,['G9',2,[],[],'24000000900A']]};
 const third=mergeRecordedBureaus(reappeared,result,[],{now:now+100});
 assert.deepEqual(third.rows.find(r=>r[0]==='G9'),prior.rows[1]); assert.equal(third.updated,0);
});
