import { memo } from "react";
import type { TimelineSample } from "@/lib/status-timeline";
import { getHeartbeat } from "@/lib/status-heartbeat";
import "./ServiceHeartbeat.css";

const flat = "M0 16 H96";
const pulse = "M0 16 H18 Q21 16 24 13 T30 16 H36 L40 20 L45 4 L50 27 L55 16 H63 Q67 16 70 11 Q73 8 77 13 Q80 16 84 16 H96";

export const ServiceHeartbeat = memo(function ServiceHeartbeat({ sample, source }: { sample: TimelineSample; source: string }) {
  const { band, period, label } = getHeartbeat(sample);
  const d = period === null ? flat : pulse;
  return <div className={`status-ecg status-ecg-${band}`}>
    <svg width="96" height="32" viewBox="0 0 96 32" aria-hidden="true" focusable="false">
      <path d={d} className="status-ecg-wave" />
      {period !== null && <path d={d} pathLength="100" className="status-ecg-trace" style={{ animationDuration: period + "s" }} />}
    </svg>
    <span>{source} · {label}</span>
  </div>;
});
