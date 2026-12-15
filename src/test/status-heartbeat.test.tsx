import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { getHeartbeat } from "@/lib/status-heartbeat";
import { ServiceHeartbeat } from '@/components/ServiceHeartbeat';
import { indexStatusResults } from '@/components/StatusNodes';

describe('status heartbeat', () => {
  it('uses the same latency bands as history, slowing the pulse as latency rises', () => {
    const beats = [999, 1000, 2000, 4000].map(latency => getHeartbeat({state:'reachable',latency}));
    expect(beats.map(x => x.band)).toEqual(['fast','fair','slow','very-slow']);
    expect(beats.map(x => x.period)).toEqual([1.4, 2.2, 3.1, 4.4]);
  });

  it('renders a full-width chart with independent repeated waveforms and a fixed label', () => {
    const {container} = render(<>
      <ServiceHeartbeat sample={{state:'reachable',latency:380}} source="加拿大节点" />
      <ServiceHeartbeat sample={{state:'reachable',latency:2400}} source="新加坡节点" />
    </>);
    const charts = [...container.querySelectorAll('.status-ecg')];
    const ids = charts.map(chart => chart.querySelector('pattern')?.id);
    expect(ids[0]).toBeTruthy();
    expect(ids[0]).not.toEqual(ids[1]);
    charts.forEach((chart,i) => {
      expect(chart.querySelector('svg')?.getAttribute('width')).toBe('100%');
      const track = chart.querySelector<SVGRectElement>('.status-ecg-wave-fixed');
      expect(track?.getAttribute('fill')).toBe('url(#' + ids[i] + ')');
      expect(chart.querySelector('.status-ecg-scan-head')).not.toBeNull();
      expect(track?.getAttribute('height')).toBe('58');
    });
  });

  it('does not animate failures, unknowns, opaque responses or missing latency', () => {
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
