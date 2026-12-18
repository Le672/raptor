import { preloadRegionalTracks, regionalTracks } from "./rail-national-tracks";
import type { MapBounds } from "./rail-national-tracks";

let latest = 0;
self.addEventListener("message", async ({ data }: MessageEvent<{ id: number; bounds: MapBounds; warm?: boolean }>) => {
  if (data.warm) { void preloadRegionalTracks(data.bounds).catch(() => {}); return; }
  latest = data.id;
  try {
    const { points, ends, types } = await regionalTracks(data.bounds);
    if (latest === data.id) self.postMessage({ id: data.id, points, ends, types }, { transfer: [points.buffer, ends.buffer, types.buffer] });
  } catch {
    if (latest === data.id) self.postMessage({ id: data.id, error: true });
  }
});
