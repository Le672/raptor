import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { createHeartbeatSweep, getHeartbeat } from "@/lib/status-heartbeat";
import { ServiceHeartbeat } from '@/components/ServiceHeartbeat';
import { indexStatusResults } from '@/components/StatusNodes';

describe('status heartbeat', () => {
  it('uses the same latency bands as history, slowing the pulse as latency rises', () => {
    const beats = [999, 1000, 2000, 4000].map(latency => getHeartbeat({state:'reachable',latency}));
    expect(beats.map(x => x.band)).toEqual(['fast','fair','slow','very-slow']);
    expect(beats.map(x => x.period)).toEqual([1.4, 2.2, 3.1, 4.4]);
  });

  it('glows by painting new points, starting with an empty buffer', () => {
    const sweep = createHeartbeatSweep(40);
    expect(sweep.points.filter(Boolean)).toHaveLength(0);
    const fast = getHeartbeat({state:'reachable',latency:42});
    for(let i=0;i<10;i++) sweep.write(fast);
    expect(sweep.points.filter(Boolean)).toHaveLength(10);
    expect(sweep.points[5]?.band).toBe('fast');
    sweep.write(getHeartbeat({state:'error',latency:42}));
    expect(sweep.points[10]).toEqual({offset:0,band:'error'});
    expect(sweep.points[5]?.band).toBe('fast');
  });

  it('records a distinct upward spike followed by a dip and then a recovery', () => {
    const sweep = createHeartbeatSweep(80);
    const healthy = getHeartbeat({state:'reachable',latency:45});
    for (let i=0;i<34;i++) sweep.write(healthy);
    const y = sweep.points.slice(0,34).map(point=>point?.offset);
    const peak=y.indexOf(4), dip=y.indexOf(-3);
    expect(peak).toBeGreaterThan(y.indexOf(1));
    expect(dip).toBeGreaterThan(peak);
    expect(y.slice(dip+1)).toContain(2);
    expect(y.at(-1)).toBe(0);
  });

  it('leaves a gap ahead after wrapping and mounts a blank full-width canvas', () => {
    const sweep = createHeartbeatSweep(40);
    const fast = getHeartbeat({state:'reachable',latency:42});
    for(let i=0;i<42;i++) sweep.write(fast);
    expect(sweep.points.slice(2,5)).toEqual([null,null,null]);
    expect(sweep.points[38]?.band).toBe('fast');
    const {container} = render(<ServiceHeartbeat sample={{state:'reachable',latency:380}} source="加拿大节点" />);
    expect(container.querySelector('canvas.status-ecg-plot')).not.toBeNull();
    expect(container.querySelector('svg, pattern')).toBeNull();
  });

  it('keeps failures and unknowns flat rather than inventing pulses', () => {
    expect(getHeartbeat({state:'error',latency:1})).toMatchObject({band:'error',period:null});
    expect(getHeartbeat({state:'unknown',latency:1})).toMatchObject({band:'unknown',period:null});
    expect(getHeartbeat({state:'opaque',latency:1})).toMatchObject({band:'unknown',period:null});
    expect(getHeartbeat({state:'reachable',latency:-1})).toMatchObject({band:'no-latency',period:null});
    const {container} = render(<ServiceHeartbeat sample={{state:'error',latency:1}} source="新加坡节点" />);
    expect(container.querySelector('.status-ecg-trace')).toBeNull();
    expect(container.textContent).toContain('新加坡节点 · 故障');
  });

  it('uses the worse current node, but prioritizes local and excludes stale nodes', () => {
    const nodes = [
      {id:'singapore',health:'current',checkedAt:null,snapshots:{},services:[{url:'x',name:'x',state:'reachable',latency:2980,code:200}]},
      {id:'canada',health:'stale',checkedAt:null,snapshots:{},services:[{url:'x',name:'x',state:'error',latency:5,code:500}]},
    ] satisfies Parameters<typeof indexStatusResults>[1];
    const service = {url:'x',state:'reachable',latency:35} as const;
    expect(indexStatusResults({},nodes)(service)).toMatchObject({source:'新加坡节点',sample:{latency:2980}});
    const local = {x:{sample:{state:'opaque',latency:23}}} as const;
    expect(indexStatusResults(local,nodes)(service)).toMatchObject({source:'本机',sample:{latency:23}});
    const strict = {confirmedLocalOnly:true};
    expect(indexStatusResults(local,nodes,strict)(service)).toMatchObject({source:'新加坡节点',sample:{latency:2980}});
    expect(indexStatusResults(local,[],strict)(service)).toMatchObject({source:'站点报告',sample:{latency:35}});
    const uncertain = {x:{sample:{state:'unknown',latency:75}}} as const;
    expect(indexStatusResults(uncertain,nodes,strict)(service)).toMatchObject({source:'新加坡节点'});
    const confirmedError = {x:{sample:{state:'error',latency:40}}} as const;
    expect(indexStatusResults(confirmedError,nodes,strict)(service)).toMatchObject({source:'本机',sample:{state:'error'}});
    const confirmedReachable = {x:{sample:{state:'reachable',latency:40}}} as const;
    expect(indexStatusResults(confirmedReachable,nodes,strict)(service)).toMatchObject({source:'本机',sample:{state:'reachable'}});
  });
});
