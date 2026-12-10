import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { StatusNodesPanel, countNodeServices } from '../components/StatusNodes';

it('counts all unique services and does not display individual data snapshots publicly',()=>{
  const sample=(url:string,state:'reachable'|'error'|'unknown')=>({name:url,url,state,latency:40,code:state==='error'?502:200});
  const services=[sample('https://first.yukino.bond/','reachable'),sample('https://first.yukino.bond/','error'),sample('https://second.yukino.bond/','unknown'),sample('https://third.yukino.bond/','reachable'),sample('https://fourth.yukino.bond/','reachable')];
  expect(countNodeServices(services)).toEqual({total:4,reachable:2,error:1,unknown:1,incidents:0});
  render(<StatusNodesPanel unavailable={false} result={[{id:'singapore',health:'current',checkedAt:'2026-12-10T14:00:00Z',services,snapshots:{}}]}/>);
  expect(screen.getByRole('heading',{name:'全站检测摘要'})).toBeTruthy();
  expect(screen.getByText('已检测 4 项')).toBeTruthy();
  expect(screen.queryAllByText(/数据快照验收|CR 地图快照|全国时刻表|F1 数据/)).toHaveLength(0);
});