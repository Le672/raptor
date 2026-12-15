import { latencyBand, type TimelineSample } from "./status-timeline";

const periods = { fast: 1.4, fair: 2.2, slow: 3.1, "very-slow": 4.4 } as const;

export function getHeartbeat(sample: TimelineSample) {
  if (sample.state === "error") return { band: "error", period: null, label: "故障" } as const;
  if (sample.state === "opaque") return { band: "unknown", period: null, label: "跨域状态未确认" } as const;
  if (sample.state === "unknown") return { band: "unknown", period: null, label: "未确认" } as const;
  if (sample.latency === null || !Number.isFinite(sample.latency) || sample.latency < 0) {
    return { band: "no-latency", period: null, label: "可访问，暂无延迟" } as const;
  }
  const band = latencyBand(sample);
  const period = band in periods ? periods[band as keyof typeof periods] : null;
  return { band, period, label: sample.latency + " ms" };
}

type Beat = ReturnType<typeof getHeartbeat>;
type Pixel = {offset:number; band:Beat['band']};
const pulse = [0,1,1,0,-1,1,4,1,-3,-1,0,0,1,2,1,0] as const;

/** Circular recording buffer. Samples are only generated when the pen reaches a column. */
export function createHeartbeatSweep(columns:number) {
  const points: (Pixel|null)[]=Array(columns).fill(null);
  const gap = Math.min(columns-1, Math.max(2, Math.round(columns * .085)));
  let cursor=0, elapsed=0, previousPulse=false;
  return {
    points,
    get cursor(){return cursor;},
    write(beat:Beat){
      const active=beat.period!==null;
      if(active!==previousPulse) elapsed=0;
      const offset=active ? pulse[(elapsed+29)%34] ?? 0 : 0;
      points[cursor]=beat.band==='unknown' && elapsed%3===2 ? null : {offset,band:beat.band};
      for(let i=1;i<=gap;i++) points[(cursor+i)%columns]=null;
      cursor=(cursor+1)%columns;
      elapsed++;
      previousPulse=active;
    },
  };
}
