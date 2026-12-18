import test from 'node:test';
import assert from 'node:assert/strict';
import { candidates, collect, dutyName } from './build-rail-bureaus.mjs';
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
