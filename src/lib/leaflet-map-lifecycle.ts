import type { Handler, Map } from "leaflet";

export function removeLeafletMap(map: Map): void {
  // Leaflet 1.9 removes the wheel listener but leaves its 40 ms debounce pending.
  // Cancel it before removing the panes that setZoomAround would otherwise access.
  const wheel = map.scrollWheelZoom as (Handler & { _timer?: ReturnType<typeof setTimeout> }) | undefined;
  if (wheel?._timer !== undefined) clearTimeout(wheel._timer);
  map.remove();
}
