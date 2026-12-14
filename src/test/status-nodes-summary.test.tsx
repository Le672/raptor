import { STATUS_TARGETS } from "../lib/status";
import { render, screen, within } from '@testing-library/react';
import { expect, it } from 'vitest';
import { StatusNodesPanel, countNodeServices, sortServicesByResult } from '../components/StatusNodes';

it('counts all unique services and does not display individual data snapshots publicly',()=>{
  const sample=(url:string,state:'reachable'|'error'|'unknown')=>({name:url,url,state,latency:40,code:state==='error'?502:200});
  const services=[sample('https://first.yukino.bond/','reachable'),sample('https://first.yukino.bond/','error'),sample('https://second.yukino.bond/','unknown'),sample('https://third.yukino.bond/','reachable'),sample('https://fourth.yukino.bond/','reachable')];
  expect(countNodeServices(services)).toEqual({total:4,reachable:2,error:1,unknown:1,incidents:0});
  render(<StatusNodesPanel unavailable={false} result={[{id:'singapore',health:'current',checkedAt:'2026-12-10T14:00:00Z',services,snapshots:{}}]}/>);
  expect(screen.getByRole('heading',{name:'全站检测摘要'})).toBeTruthy();
  expect(screen.getByText('已检测 4 项')).toBeTruthy();
  expect(screen.queryAllByText(/数据快照验收|CR 地图快照|全国时刻表|F1 数据/)).toHaveLength(0);
});
it('lists only each node’s unique affected services inside its separate disclosure',()=>{
  const services=[
    {url:'https://good.yukino.bond/',name:'正常项目',state:'reachable' as const,latency:95,code:200},
    {url:'https://bad.yukino.bond/',name:'故障项目',state:'error' as const,latency:800,code:502},
    {url:'https://bad.yukino.bond/',name:'故障项目',state:'unknown' as const,latency:70,code:null},
    {url:'https://unknown.yukino.bond/',name:'未确认项目',state:'unknown' as const,latency:900,code:null},
  ];
  render(<StatusNodesPanel result={[{id:'canada',health:'current',checkedAt:'2026-12-10T14:00:00Z',services,snapshots:{}}]} unavailable={false}/>);
  const disclosure=screen.getByText('查看加拿大节点的问题（2 项）').closest('details');
  expect(disclosure?.open).toBe(false);
  expect(Array.from(disclosure?.querySelectorAll('li')??[],row=>row.textContent)).toEqual([expect.stringContaining('故障项目'),expect.stringContaining('未确认项目')]);
  expect(disclosure?.textContent).not.toContain('正常项目');
});
it('uses local results first, otherwise the worst current node, then sorts same states by slowest latency',()=>{
  const entry=(url:string, state:'reachable'|'error'|'unknown',latency:number)=>({url,name:url,state,latency,code:null});
  const services=[entry('local-fast','error',9000),entry('node-slow','reachable',50),entry('local-no-response','reachable',80),entry('node-down','reachable',15),entry('node-medium','reachable',35),entry('local-slow','reachable',2),entry('ignore-stale','reachable',20)];
  const checkedAt='2026-12-10T14:00:00Z';
  const regional=[
    {id:'singapore' as const,health:'current' as const,checkedAt,snapshots:{},services:[entry('node-slow','reachable',200),entry('node-down','error',9),entry('local-fast','error',3000),entry('node-medium','reachable',700)]},
    {id:'canada' as const,health:'current' as const,checkedAt,snapshots:{},services:[entry('node-slow','reachable',4200),entry('node-down','reachable',200)]},
  ];
  const stale={...regional[1],health:'stale' as const,services:[entry('ignore-stale','error',99999)]};
  const local={'local-fast':{sample:{state:'opaque' as const,latency:33}},'local-no-response':{sample:{state:'unknown' as const,latency:null}},'local-slow':{sample:{state:'reachable' as const,latency:5000}}};
  expect(sortServicesByResult(services,local,[...regional,stale]).map(s=>s.url)).toEqual(['node-down','local-no-response','local-slow','node-slow','node-medium','local-fast','ignore-stale']);
});

it("names missing checks without counting them as outages", () => {
  const services = STATUS_TARGETS.filter(t => !/https:\/\/(user|videodl)\./.test(t.url) && !/\/lab\/api\/(monitors|hooks|links)$/.test(t.url))
    .map(({name,url}) => ({name,url,state:"reachable" as const,latency:1,code:200}));
  const panel = render(<StatusNodesPanel unavailable={false} result={[{id:"canada",health:"current",checkedAt:new Date().toISOString(),services,snapshots:{}}]} />);
  expect(panel.getByText(/缺少 8 项检测/)).toBeTruthy();
  expect(panel.getByText("VideoDL 解析进程")).toBeTruthy();
  expect(panel.getByText("个人中心统计权限")).toBeTruthy();
  expect(panel.getByText("短链工坊 · 接口路由")).toBeTruthy();
  expect(panel.getByText("0 返回错误")).toBeTruthy();
});

it("includes the external status page exactly once in the regional checklist", () => {
  const urls = STATUS_TARGETS.map(target => target.url);
  expect(urls).toContain("https://status.yukino.bond/");
  expect(new Set(urls).size).toBe(urls.length);
});

it('shows the local summary before both regions and keeps opaque responses separate',()=>{
  const targets=['ok','bad','unknown','opaque'].map(url=>({url,name:url}));
  const point=(state:'reachable'|'error'|'unknown'|'opaque')=>({checkedAt:Date.parse('2026-12-14T10:00:00Z'),sample:{state,latency:50}});
  const view=render(<StatusNodesPanel result={[]} unavailable={false} localTargets={targets} localPoints={{ok:point('reachable'),bad:point('error'),unknown:point('unknown'),opaque:point('opaque'),removed:point('error')}}/>);
  const panel=view.getByRole('region',{name:'全站检测摘要'});
  expect(within(panel).getAllByRole('heading',{level:3}).map(node=>node.textContent)).toEqual(['本机摘要','新加坡节点','加拿大节点']);
  const local=within(panel).getByRole('heading',{name:'本机摘要'}).closest('article')!;
  expect(within(local).getByText('已检测 4 项')).toBeTruthy();
  for(const text of ['1 可访问','1 返回错误','1 暂未确认','1 已响应（状态不可读）']) expect(within(local).getByText(text)).toBeTruthy();
  expect(local.querySelector('time')?.dateTime).toBe('2026-12-14T10:00:00.000Z');
  const issues=within(local).getByText('查看本机的问题（2 项）').closest('details')!;
  expect(issues.open).toBe(false);
  expect([...issues.querySelectorAll('li')].map(row=>row.textContent)).toEqual([expect.stringContaining('bad'),expect.stringContaining('unknown')]);
});
it('offers a manual check when this browser has no local records',()=>{
  const view=render(<StatusNodesPanel result={[]} unavailable={false}/>);
  const local=view.getByRole('heading',{name:'本机摘要'}).closest('article')!;
  expect(within(local).getByText('尚未测速，点击「重新检测」开始')).toBeTruthy();
  expect(local.querySelector('time')).toBeNull();
  expect(local.querySelector('details')).toBeNull();
});
