import { memo, useId, useLayoutEffect, useRef } from "react";
import type { TimelineSample } from "@/lib/status-timeline";
import { getHeartbeat } from "@/lib/status-heartbeat";
import "./ServiceHeartbeat.css";

const tile = 192;
const pixel = (x: number, y: number) => `M${x} ${y}h3v3h-3z`;
const shape = [[0, 28], [42, 28], [50, 24], [58, 28], [69, 28], [74, 34], [81, 8], [89, 44], [97, 28], [111, 28], [125, 20], [139, 28], [191, 28]];
const dots = Array.from({length: tile / 4}, (_, i) => {
  const x = i * 4;
  const j = shape.findIndex(([next]) => next > x);
  const [a, b] = [shape[j - 1], shape[j]];
  const y = Math.round((a[1] + (b[1] - a[1]) * (x - a[0]) / (b[0] - a[0])) / 4) * 4;
  return pixel(x, y);
}).join('');

export const ServiceHeartbeat = memo(function ServiceHeartbeat({ sample, source, phase = 0 }: {
  sample: TimelineSample; source: string; phase?: number;
}) {
  const id = 'status-ecg-' + useId().replace(/:/g, '');
  const { band, period, label } = getHeartbeat(sample);
  const movingHead = useRef<SVGRectElement>(null);
  useLayoutEffect(() => {
    if (period === null) return;
    const sweep = movingHead.current?.animate?.(
      [{ transform: 'translateX(0%)' }, { transform: 'translateX(116%)' }],
      { duration: period * 1000, delay: -phase * 400, iterations: Infinity, easing: 'linear' },
    );
    return () => sweep?.cancel();
  }, [period, phase]);
  const cadence = period === null ? band === 'unknown' ? 12 : 4 : tile;
  const fill = `url(#${id})`;
  return <div className={`status-ecg status-ecg-${band}`}>
    <div className="status-ecg-label"><span>心跳</span><span>{source} · {label}</span></div>
    <svg width="100%" height="58" aria-hidden="true" focusable="false">
      <defs>
        <pattern id={id} width={cadence} height="58" patternUnits="userSpaceOnUse">
          <path d={period === null ? pixel(0, 28) : dots} fill="currentColor" />
        </pattern>
        {period !== null && <>
          <linearGradient id={id + '-light'}>
            <stop offset="0" stopColor="white" stopOpacity="0" />
            <stop offset=".8" stopColor="white" />
            <stop offset="1" stopColor="white" stopOpacity="0" />
          </linearGradient>
          <mask id={id + '-mask'} x="0" y="0" width="100%" height="58" maskUnits="userSpaceOnUse">
            <rect ref={movingHead} className="status-ecg-scan-head" x="-16%" width="16%" height="58" fill={`url(#${id}-light)`} />
          </mask>
        </>}
      </defs>
      <rect className={period === null ? 'status-ecg-static' : 'status-ecg-wave-fixed'} width="100%" height="58" fill={fill} />
      {period !== null && <rect className="status-ecg-scan-overlay" width="100%" height="58" fill={fill} mask={`url(#${id}-mask)`} />}
    </svg>
  </div>;
});
