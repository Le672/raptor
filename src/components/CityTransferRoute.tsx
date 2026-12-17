import { useEffect, useRef, useState } from "react";
import type { TransferLink } from "../lib/rail-station-groups";
import type { UrbanRoute } from "../lib/urban-rail-types";
import { loadUrbanRail, UrbanRailPlanner } from "../lib/urban-rail";
import { cityCoordinateSources, cityMapUrl, planCityTransfer, resolveCityPoint, transferFeasibility } from "../lib/city-transit";
import type { CityTransitMode, CityTransitResult } from "../lib/city-transit";
import { UrbanRailRoute } from "./UrbanRailRoute";

export type CityTransferRouteProps = { link: TransferLink; availableMinutes?: number; mode?: CityTransitMode; railwayReserveMinutes?: number; onResolved?: (route: UrbanRoute) => void };

export function CityTransferRoute({ link, availableMinutes, mode = "auto", railwayReserveMinutes = 20, onResolved }: CityTransferRouteProps) {
  const [state, setState] = useState<{ key: string; result?: CityTransitResult; error?: string }>({ key: "" });
  const callback = useRef(onResolved); callback.current = onResolved;
  const key = JSON.stringify([link.kind, link.from.code, link.from.name, link.from.officialName, link.from.city, link.to.code, link.to.name, link.to.officialName, link.to.city, mode]);
  useEffect(() => {
    if (link.kind !== "city") return;
    const controller = new AbortController();
    const run = async () => {
      let metro: UrbanRailPlanner | null = null;
      if (mode !== "bus") {
        try {
          metro = await loadUrbanRail();
          if (!metro.hasAccess(link.from) || !metro.hasAccess(link.to)) {
            const sources = await cityCoordinateSources();
            const extra = [link.from, link.to].flatMap(station => {
              const point = resolveCityPoint(station, sources.anchors, sources.coordinates);
              return point ? [{ ...point, name: station.name, code: station.code }] : [];
            });
            metro = new UrbanRailPlanner({ ...metro.network, anchors: [...metro.network.anchors.filter(anchor => !extra.some(point => point.code === anchor.code || point.name === anchor.name)), ...extra] });
          }
        } catch { metro = null; }
      }
      const result = await planCityTransfer(link.from, link.to, metro, mode, controller.signal);
      if (controller.signal.aborted) return;
      setState({ key, result });
      if (result.route) callback.current?.(result.route);
    };
    void run().catch(error => { if (!controller.signal.aborted) setState({ key, error: error instanceof Error ? error.message : "同城交通资料暂不可用" }); });
    return () => controller.abort();
  }, [key]);
  if (link.kind !== "city") return null;
  const current = state.key === key ? state : undefined;
  const route = current?.result?.route;
  const feasible = route ? transferFeasibility(route.minutes, availableMinutes, railwayReserveMinutes) : null;
  return <section className="rail-city-transfer" aria-label="同城异站交通" aria-live="polite">
    {!current && <p role="status">{mode === "bus" ? "查询已收录公交站序…" : "优先查询城市轨道，未找到时查询公交…"}</p>}
    {current?.error && <p role="status">{current.error}；未生成交通路线，请打开地图核实。</p>}
    {current?.result && !route && <p>{current.result.reason}</p>}
    {route && <>
      <UrbanRailRoute route={route} title={route.sourceUrl ? "公交接驳（公布线路，耗时估算）" : route.id.startsWith("amap:") ? "公交接驳（高德路线，耗时参考）" : route.rides.some(ride => ride.mode === "bus") ? "公交接驳（开放站序估算）" : "城市轨道接驳（优先）"}/>
      <p role={feasible === false ? "alert" : undefined}>交通预估 {Math.ceil(route.minutes)} 分钟 + 铁路进站预留 {railwayReserveMinutes} 分钟{availableMinutes != null ? `；可用 ${Math.floor(availableMinutes)} 分钟` : "；可用换乘时间未知"}。{feasible === false ? "时间不足：此衔接不可行。" : "不保证赶上列车，请核实当日运营与路况。"}</p>
    </>}
    <p><a href={cityMapUrl(link.from, link.to)} target="_blank" rel="noopener noreferrer">在百度地图核实 {link.from.name} → {link.to.name}</a></p>
    <small>没有查到可核实的路线，不表示当地没有公交。所选日期的实际班次、路况及票价仍需核实。© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap contributors（ODbL）</a></small>
  </section>;
}
