import { memo, useId, useLayoutEffect, useRef } from "react";
import type { TimelineSample } from "@/lib/status-timeline";
import { getHeartbeat } from "@/lib/status-heartbeat";
import "./ServiceHeartbeat.css";

const pulse = "M0 29 H42 Q46 29 50 25 T58 29 H69 L74 35 L81 9 L89 47 L97 29 H112 Q120 29 125 23 Q131 17 138 25 Q142 29 150 29 H192";

export const ServiceHeartbeat = memo(function ServiceHeartbeat({ sample, source, motion = false, phase = 0 }: {
  sample: TimelineSample; source: string; motion?: boolean; phase?: number;
}) {
  const patternId = 'status-ecg-' + useId().replace(/:/g, '');
  const { band, period, label } = getHeartbeat(sample);
  const trace = useRef<SVGRectElement>(null);
  useLayoutEffect(() => {
    if (!motion || period === null) return;
    // One pattern tile per beat. Native playback needs no per-frame React work.
    const wave = trace.current?.animate?.(
      [{ transform: 'translateX(0)' }, { transform: 'translateX(-192px)' }],
      { duration: period * 1000, delay: -phase * 400, iterations: Infinity, easing: 'linear' },
    );
    return () => wave?.cancel();
  }, [motion, period, phase]);
  return <div className={`status-ecg status-ecg-${band}`}>
    <div className="status-ecg-label"><span>心跳</span><span>{source} · {label}</span></div>
    <svg width="100%" height="58" aria-hidden="true" focusable="false">
      {period === null
        ? <line x1="0" x2="100%" y1="29" y2="29" className="status-ecg-wave"/>
        : <>
          <defs><pattern id={patternId} width="192" height="58" patternUnits="userSpaceOnUse">
            <path d={pulse} className="status-ecg-wave" />
          </pattern></defs>
          <rect height="58" fill={`url(#${patternId})`} ref={trace} className="status-ecg-trace" />
        </>}
    </svg>
  </div>;
});
