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
