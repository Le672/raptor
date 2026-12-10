import { test, expect, vi } from 'vitest';
import { latencyBand, browserTargets, runBrowserChecks, hourOf } from '../lib/status-timeline';
test('classifies latency independently of errors and unobserved data',()=>{
  const s=(latency:number)=>({state:'reachable' as const,latency});
  expect([999,1000,1999,2000,3999,4000].map(x=>latencyBand(s(x)))).toEqual(['fast','fair','slow','slow','slow','very-slow'].map((v,i)=>i===2?'fair':v));
  expect(latencyBand({state:'error',latency:30})).toBe('error');
  expect(latencyBand({state:'reachable',latency:null})).toBe('no-latency');
  expect(latencyBand(null)).toBe('missing');
  expect(latencyBand({state:'unknown',latency:null})).toBe('unknown');
  expect(latencyBand({state:'opaque',latency:1000})).toBe('fair');
});
test('deduplicates public status targets and refuses external and credentialed URLs',()=>{
  expect(browserTargets(['https://cr.yukino.bond/','https://cr.yukino.bond/','https://user@cr.yukino.bond/','https://evil.yukino.bond.example/','http://www.yukino.bond/','https://localhost/','https://jm-api-yukino.3584643854.workers.dev/v1/search'])).toEqual(['https://cr.yukino.bond/','https://jm-api-yukino.3584643854.workers.dev/v1/search']);
});
test('sends anonymous HEAD checks and keeps a CORS-limited response distinct',async()=>{
  const seen: unknown[]=[];
  const fake=vi.fn().mockResolvedValue({type:'opaque',status:0,ok:false});
  await runBrowserChecks(['https://cr.yukino.bond/','https://f1.yukino.bond/'],(url,sample)=>seen.push([url,sample.state]),new AbortController().signal,fake);
  expect(seen).toEqual([['https://cr.yukino.bond/','opaque'],['https://f1.yukino.bond/','opaque']]);
  expect(fake.mock.calls[0][1]).toMatchObject({method:'HEAD',credentials:'omit',cache:'no-store',referrerPolicy:'no-referrer'});
});
test('timestamps records in one-hour UTC intervals',()=>expect(hourOf(2*3600000+1)).toBe(2*3600000));