import { removeLeafletMap } from "../lib/leaflet-map-lifecycle";
import L from "leaflet";
import { LocateFixed, Map as MapIcon, Maximize2, Satellite } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import "leaflet/dist/leaflet.css";
import { wgs84togcj02 } from "coordtransform";
import { nationalLegPoint } from "../lib/rail-national-position";
import type { Coordinate, JourneyPosition, TrainJourney } from "../lib/train-position";
import { gcjToWgs84 } from "../lib/rail-gps";
import type { GpsMatch, LocationFix, Wgs84RailwayRoute } from "../lib/rail-gps";
import { loadRailNetworkManifest, loadRailNetworkOverview } from "../lib/rail-network";
import { loadNationalRasterIndex, regionalTracks } from "../lib/rail-national-tracks";
import railTrackColors from "../data/rail-track-colors.json";
import { DETAIL_ZOOM } from "../lib/rail-national-detail";

const basemaps = {
  amap: { name: "高德地图", coordinateSystem: "GCJ02", subdomains: "1234",
    url: "https://wprd0{s}.is.autonavi.com/appmaptile?x={x}&y={y}&z={z}&size=1&scl=1&style=8&lang=zh_cn", maxNativeZoom: 18,
    attribution: '&copy; <a href="https://www.amap.com/" target="_blank" rel="noreferrer">高德地图</a>' },
  satellite: { name: "Sentinel-2 卫星图", coordinateSystem: "WGS84", subdomains: "abc",
    url: "https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2025_3857/default/g/{z}/{y}/{x}.jpg", maxNativeZoom: 14,
    attribution: '<a href="https://s2maps.eu" target="_blank" rel="noreferrer">Sentinel-2 cloudless</a> by <a href="https://eox.at" target="_blank" rel="noreferrer">EOX IT Services GmbH</a> (Contains modified Copernicus Sentinel data 2025) · <a href="https://maps.eox.at" target="_blank" rel="noreferrer">EOX::Maps</a>' },
} as const;
type MapCoordinates = "GCJ02" | "WGS84";
const displayedPoint = (point: Coordinate, system: MapCoordinates): Coordinate => system === "GCJ02" ? wgs84togcj02(...point) : point;
const displayLatLng = (point: Coordinate, system: MapCoordinates): L.LatLngTuple => {
  const projected = displayedPoint(point, system); return [projected[1], projected[0]];
};
const tooltip = (text: string) => { const element = document.createElement("span"); element.textContent = text; return element; };
const noStations: (Coordinate | null)[] = [];

export function RailMap({ journey, route, stations, legs, position, fix, match, gpsEnabled }: {
  journey: TrainJourney | null; route: Wgs84RailwayRoute | null; position: JourneyPosition | null;
  legs?: (Wgs84RailwayRoute|null)[];
  stations?: (Coordinate | null)[]; // WGS84, in timetable order; missing stations keep their null slot.
  fix: LocationFix | null; match: GpsMatch | null; gpsEnabled: boolean;
}) {
  const host = useRef<HTMLDivElement>(null), map = useRef<L.Map | null>(null);
  const tracks = useRef<L.LayerGroup | null>(null), markers = useRef<L.LayerGroup | null>(null);
  const networkTracks = useRef<L.LayerGroup | null>(null);
  const [network, setNetwork] = useState<Awaited<ReturnType<typeof loadRailNetworkOverview>> | null>(null);
  const [showNetwork, setShowNetwork] = useState(true);
  const [operatingReady, setOperatingReady] = useState(false);
  const [operatingSnapshot, setOperatingSnapshot] = useState("");
  const [networkError, setNetworkError] = useState(false);
  const [mode, setMode] = useState<"rail" | "streets" | "satellite">("rail");
  const [tileRevision, setTileRevision] = useState(0);
  const source = mode === "rail" ? null : basemaps[mode === "satellite" ? "satellite" : "amap"];
  const system = source?.coordinateSystem ?? "GCJ02";
  const displaySystem = useRef<MapCoordinates>(system);
  const latLng = useMemo(() => (point: Coordinate) => displayLatLng(point, system), [system]);
  const fittedData = useRef<{ key: string; route: Wgs84RailwayRoute | null; stops: (Coordinate | null)[] } | null>(null);
  const manualViewport = useRef(false);
  const [following, setFollowing] = useState(false);
  const [tileError, setTileError] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const gpsCentered = useRef(false);
  const stopPoints = stations ?? route?.stops ?? noStations;
  const availableStops = useMemo(() => stopPoints.filter((point): point is Coordinate => point !== null), [stopPoints]);
  useEffect(() => { if (!gpsEnabled) gpsCentered.current = false; }, [gpsEnabled]);
  const partialRoutes = useMemo(() => (legs??[]).filter((leg):leg is Wgs84RailwayRoute=>Boolean(leg)),[legs]);
  const boundsPoints=useMemo(()=>[...(route?.points??partialRoutes.flatMap(leg=>leg.points)),...availableStops],[route,partialRoutes,availableStops]);
  const activeLeg=position?.previousIndex!=null?legs?.[position.previousIndex]:null;
  const hasRailPosition=position?.phase==="running"?Boolean(activeLeg??route):Boolean(route||partialRoutes.length);
  const lowConfidence=position?.phase==="running"&&Boolean(activeLeg?activeLeg.lowConfidence:route?.lowConfidence);
  const plannedPoint=useMemo(()=>position?nationalLegPoint({route,stations:stopPoints,legs,warning:null},position):null,[route,stopPoints,legs,position]);
  const liveFix = gpsEnabled && fix && Date.now() - fix.timestamp >= -5000 && Date.now() - fix.timestamp <= 30000 ? fix : null;
  const trainPoint = liveFix && match?.coordinate ? match.coordinate : plannedPoint;
  const point: Coordinate | null = liveFix ? [liveFix.longitude, liveFix.latitude] : plannedPoint;
  const pointRef = useRef(point); pointRef.current = point;
  useEffect(() => {
    if (!host.current) return;
    const instance = L.map(host.current, { center: displayLatLng([111, 29.5], displaySystem.current), zoom: 5, minZoom: 2, maxZoom: 19, zoomSnap: .5,
      preferCanvas: true, attributionControl: true, zoomControl: false, scrollWheelZoom: true });
    map.current = instance;
    instance.attributionControl.setPrefix(false);
    const canvas = instance.getContainer();
    const zoom = L.control.zoom({ zoomInTitle: "放大一级", zoomOutTitle: "缩小一级" }).addTo(instance);
    const zoomControls = zoom.getContainer();
    const stopFollowing = () => { manualViewport.current = true; setFollowing(false); };
    const onWheel = (event: WheelEvent) => { if (L.DomEvent.getWheelDelta(event) !== 0) stopFollowing(); };
    const onKey = (event: KeyboardEvent) => {
      if (["+", "-", "=", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(event.key)) stopFollowing();
    };
    const onZoom = (event: L.LeafletEvent) => { if ("pinch" in event && event.pinch) stopFollowing(); };
    // Listen only inside the map; Leaflet owns all actual gesture handling.
    canvas.addEventListener("wheel", onWheel, { capture: true, passive: true });
    canvas.addEventListener("keydown", onKey, true);
    zoomControls?.addEventListener("click", stopFollowing, true);
    instance.on("dragstart dblclick", stopFollowing);
    instance.on("zoom", onZoom);
    L.control.scale({ imperial: false, position: "bottomleft" }).addTo(instance);
    networkTracks.current = L.layerGroup().addTo(instance);
    tracks.current = L.layerGroup().addTo(instance); markers.current = L.layerGroup().addTo(instance);
    instance.on("dragstart", () => setFollowing(false));
    const resize = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(() => instance.invalidateSize({ pan: false }));
    resize?.observe(host.current);
    return () => {
      resize?.disconnect();
      canvas.removeEventListener("wheel", onWheel, true);
      canvas.removeEventListener("keydown", onKey, true);
      zoomControls?.removeEventListener("click", stopFollowing, true);
      instance.off("dragstart dblclick", stopFollowing);
      instance.off("zoom", onZoom);
      removeLeafletMap(instance); map.current = null; tracks.current = null; markers.current = null; networkTracks.current = null;
    };
  }, []);
  useEffect(() => {
    const instance = map.current;
    if (!instance || mode === "rail") return;
    let active = true, revision = 0;
    const refresh = () => {
      const current = ++revision, bounds = instance.getBounds();
      const southwest: Coordinate = [bounds.getWest(), bounds.getSouth()], northeast: Coordinate = [bounds.getEast(), bounds.getNorth()];
      const a = system === "GCJ02" ? gcjToWgs84(southwest) : southwest;
      const b = system === "GCJ02" ? gcjToWgs84(northeast) : northeast;
      void loadRailNetworkOverview({ bounds: [a[0],a[1],b[0],b[1]], zoom: instance.getZoom() })
        .then(value => { if (active && revision === current) { setNetwork(value); setNetworkError(false); } })
        .catch(() => { if (active && revision === current) setNetworkError(true); });
    };
    instance.on("moveend", refresh); refresh();
    return () => { active = false; instance.off("moveend", refresh); };
  }, [system, mode]);
  useEffect(() => {
    const group = networkTracks.current;
    if (!group || mode === "rail") return;
    group.clearLayers();
    if (network && showNetwork) L.polyline(network.lines.map(line => line.map(latLng)), {
      color: "#777e69", opacity: .55, weight: 1.3, interactive: false,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap contributors</a>',
    }).addTo(group).bringToBack();
  }, [network, showNetwork, latLng, mode]);
  // Railway-only mode shares the versioned, filtered nationwide display tiles.
  // Keep route overlays and geographic basemap modes completely separate.
  useEffect(() => {
    const instance = map.current, group = networkTracks.current;
    if (!instance || !group || mode !== "rail") return;
    group.clearLayers(); setOperatingReady(false); setNetworkError(false);
    if (!showNetwork) return;
    let active = true, revision = 0;
    let raster: L.TileLayer | undefined, detail: L.FeatureGroup | undefined;
    const attribution = '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap contributors</a>';
    const refresh = () => {
      const id = ++revision;
      if (detail) { group.removeLayer(detail); detail = undefined; }
      raster?.setOpacity(1);
      if (instance.getZoom() < DETAIL_ZOOM.tracks) return;
      const bounds = instance.getBounds().pad(.15);
      const a = gcjToWgs84([bounds.getWest(), bounds.getSouth()]);
      const b = gcjToWgs84([bounds.getEast(), bounds.getNorth()]);
      void regionalTracks([a[0], a[1], b[0], b[1]], true).then(result => {
        if (!active || id !== revision || !result.classified) return;
        const lines = railTrackColors.map(() => [] as L.LatLngTuple[][]);
        for (let from = 0, i = 0; i < result.ends.length; i++) {
          const path: L.LatLngTuple[] = [];
          for (; from < result.ends[i]; from += 2) path.push([result.points[from], result.points[from + 1]]);
          lines[result.types[i]]?.push(path);
        }
        detail = L.featureGroup(lines.flatMap((paths, i) => paths.length ? [L.polyline(paths, {
          color: railTrackColors[i].color, opacity: railTrackColors[i].alpha / 255, weight: i ? 1.45 : 1.15,
          interactive: false, attribution,
        })] : [])).addTo(group);
        detail.bringToBack(); raster?.setOpacity(0);
        setOperatingReady(true); setNetworkError(false);
      }).catch(() => { if (active && id === revision && !raster) setNetworkError(true); });
    };
    instance.on("moveend", refresh);
    void loadNationalRasterIndex(true).then(index => {
      if (!active) return;
      const available = new Set(index.tiles);
      raster = L.tileLayer("", { minZoom: 2, maxZoom: 19, maxNativeZoom: 9, noWrap: true,
        zIndex: 220, attribution, opacity: detail ? 0 : 1, className: "rail-national-overview" });
      raster.getTileUrl = ({ z, x, y }) => { const key = `${z}-${x}-${y}`; return available.has(key) ? `${index.root}/${key}.png` : L.Util.emptyImageUrl; };
      raster.addTo(group); setOperatingReady(true); setNetworkError(false);
    }).catch(() => { if (active && !detail) setNetworkError(true); });
    void loadRailNetworkManifest().then(manifest => { if (active) setOperatingSnapshot(manifest.snapshotAt); }).catch(() => {});
    refresh();
    return () => { active = false; instance.off("moveend", refresh); if (detail) group.removeLayer(detail); if (raster) group.removeLayer(raster); };
  }, [mode, showNetwork]);
  useEffect(() => {
    const instance = map.current;
    if (!instance) return;
    setTileError(false);
    // Keep the same physical view when switching between GCJ-02 and WGS84 basemaps.
    if (displaySystem.current !== system) {
      const center = instance.getCenter();
      const raw: Coordinate = [center.lng, center.lat];
      const wgsCenter = displaySystem.current === "GCJ02" ? gcjToWgs84(raw) : raw;
      displaySystem.current = system;
      instance.setView(displayLatLng(wgsCenter, system), instance.getZoom(), { animate: false });
    }
    if (!source) return;
    const layer = L.tileLayer(source.url, { maxZoom: 19, maxNativeZoom: source.maxNativeZoom,
      attribution: source.attribution, subdomains: source.subdomains, keepBuffer: 1, updateWhenIdle: true,
      referrerPolicy: "strict-origin-when-cross-origin" });
    let success = 0, failed = 0, active = true, timeout: ReturnType<typeof setTimeout> | undefined;
    layer.on("loading", () => {
      success = 0; failed = 0; clearTimeout(timeout);
      timeout = setTimeout(() => { if (active && !success) setTileError(true); }, 15000);
    });
    layer.on("tileload", () => { if (!active) return; success++; if (success > failed) setTileError(false); });
    layer.on("tileerror", () => { if (!active) return; failed++; if (failed > success && failed >= 2) setTileError(true); });
    layer.on("load", () => { clearTimeout(timeout); });
    layer.addTo(instance);
    return () => { active = false; clearTimeout(timeout); layer.remove(); layer.off(); };
  }, [source, system, tileRevision]);
  useEffect(() => {
    const instance = map.current, group = tracks.current;
    if (!instance || !group) return;
    group.clearLayers();
    if (!journey) return;
    for(const line of (partialRoutes.length?partialRoutes:route?[route]:[])){
      L.polyline(line.points.map(latLng), { color:"#fffefb",opacity:.85,weight:7,interactive:false }).addTo(group);
      L.polyline(line.points.map(latLng), { color:line.lowConfidence?"#a97830":"#315c42",dashArray:line.lowConfidence?"5 4":undefined,weight:3,interactive:false }).addTo(group);
    }
    journey.stops.forEach((stop, index) => {
      if (!stopPoints[index]) return;
      L.circleMarker(latLng(stopPoints[index]!), { radius: 5, color: "#315c42", fillColor: "#fffefb", fillOpacity: 1, weight: 2 })
        .bindTooltip(tooltip(stop.station), { direction: "top", permanent: journey.stops.length <= 8 }).addTo(group);
    });
    const bounds = boundsPoints;
    const key = `${journey.train}/${journey.date}`;
    if (fittedData.current && fittedData.current.key !== key) manualViewport.current = false;
    const alreadyFitted = fittedData.current?.key === key && fittedData.current.route === route && fittedData.current.stops === stopPoints;
    if (bounds.length && !manualViewport.current && !gpsCentered.current && !alreadyFitted) instance.fitBounds(L.latLngBounds(bounds.map(latLng)), { padding: [26, 30], maxZoom: 11, animate: false });
    fittedData.current = { key, route, stops: stopPoints };
  }, [route,journey,stopPoints,boundsPoints,partialRoutes,latLng]);
  useEffect(() => {
    const instance = map.current, group = markers.current;
    if (!instance || !group) return;
    group.clearLayers();
    if (journey && position?.nextIndex !== null && position?.nextIndex !== undefined && stopPoints[position.nextIndex]) {
      const next = position.nextIndex;
      L.circleMarker(latLng(stopPoints[next]!), { radius: 7, color: "#92702c", fillColor: "#f0c86c", fillOpacity: 1, weight: 2 })
        .bindTooltip(tooltip(`下一停靠站：${journey.stops[next].station}${!hasRailPosition ? "（时刻表）" : ""}`), { direction: "top" }).addTo(group);
    }
    if (liveFix) {
      const raw = latLng([liveFix.longitude, liveFix.latitude]);
      L.circle(raw, { radius: liveFix.accuracy, color: "#367ba7", fillColor: "#66a6cf", fillOpacity: 0.12, weight: 1, interactive: false }).addTo(group);
      L.circleMarker(raw, { radius: 7, color: "white", fillColor: "#2678b0", fillOpacity: 1, weight: 3 })
        .bindTooltip(tooltip(`设备实时位置 · 精度 ±${Math.round(liveFix.accuracy)} 米`)).addTo(group);
    }
    // A coarse or unmatched GPS fix must never suppress the separate train marker.
    if (trainPoint) {
      const basis = liveFix && match?.coordinate ? match.approximate ? `GPS 铁路近似位置 · 误差 ±${Math.round(liveFix.accuracy)} 米` : "GPS 匹配的铁路位置" : position?.currentIndex!=null?"按已核实停站坐标与时刻表显示":lowConfidence?"铁路网推算（低置信，非实时定位）":"沿铁路网推定路径的预估位置";
      L.circleMarker(latLng(trainPoint), { radius: 9, color: "#fffefb", fillColor: "#315c42", fillOpacity: .95, weight: 3 })
        .bindTooltip(tooltip(`${journey?.codes.join(" / ") || "列车"} · ${basis}`), { permanent: true, direction: "top", offset: [0,-10], className: "rail-train-map-label" }).addTo(group);
    }
    if (liveFix && !gpsCentered.current && !manualViewport.current) {
      gpsCentered.current = true;
      instance.setView(latLng([liveFix.longitude, liveFix.latitude]), Math.max(12, instance.getZoom()), { animate: false });
      setFollowing(true);
    } else if (following && point) instance.panTo(latLng(point), { animate: false });
  }, [route, journey, stopPoints, position, liveFix, match, plannedPoint, trainPoint, following, point?.[0], point?.[1], latLng,hasRailPosition,lowConfidence]);
  const locate = () => { const target = pointRef.current; if (target && map.current) { map.current.setView(latLng(target), Math.max(12, map.current.getZoom())); setFollowing(true); } };
  const overview = () => { manualViewport.current = true; setFollowing(false); const bounds = boundsPoints; if (map.current && bounds.length) map.current.fitBounds(L.latLngBounds(bounds.map(latLng)), { padding: [26, 30], maxZoom: 11 }); };

  return <div className={`rail-map-shell${expanded ? " is-expanded" : ""}`}>
    <div className="rail-map-toolbar">
      <div className="rail-map-modes" role="group" aria-label="地图图层">
        <button type="button" aria-pressed={mode === "rail"} onClick={() => setMode("rail")}><MapIcon size={14} />铁路线路图</button>
        <button type="button" aria-pressed={mode === "streets"} onClick={() => setMode("streets")}><MapIcon size={14} />2D 地图</button>
        <button type="button" aria-pressed={mode === "satellite"} onClick={() => setMode("satellite")}><Satellite size={14} />卫星图</button>
      </div>
      <div className="rail-map-view-actions">
        <label className="rail-map-network-toggle"><input type="checkbox" checked={showNetwork} onChange={event => setShowNetwork(event.target.checked)} />铁路网</label>
        <button type="button" onClick={overview} disabled={!route && !availableStops.length}>全程</button>
        <button type="button" onClick={locate} disabled={!point} aria-pressed={following}><LocateFixed size={14} />当前位置</button>
        <button type="button" disabled={!trainPoint} onClick={() => { if (trainPoint && map.current) { manualViewport.current = true; setFollowing(false); map.current.setView(latLng(trainPoint), Math.max(12, map.current.getZoom())); } }}>列车位置</button>
        <button type="button" onClick={() => setExpanded(!expanded)} aria-label={expanded ? "收起地图区域" : "展开地图区域"}><Maximize2 size={14} /></button>
      </div>
    </div>
    <div ref={host} className="rail-map-canvas" role="region" aria-label="完整交互地图，显示铁路路线、停站和当前位置" />
    {tileError && source && <div className="rail-map-tile-error" role="status"><span>{source.name} 底图加载失败或超时，可重试或切换地图来源。</span>
      <button type="button" onClick={() => setTileRevision(value => value + 1)}>重试底图</button>
      <button type="button" onClick={() => setMode("rail")}>切回铁路线路图</button>
    </div>}
    <div className="rail-map-legend"><span><i className="is-gps" />设备位置与精度范围</span><span><i className="is-train" />{match?.coordinate ? match.approximate ? "GPS 铁路近似位置" : route?.inferred ? "GPS 匹配推定路径" : "GPS 匹配铁路位置" : position?.currentIndex!=null&&plannedPoint?"已核实停站位置":lowConfidence?"低置信铁路预估位置":hasRailPosition&&plannedPoint?"沿铁路网预估位置":"本车次停靠站"}</span><span><i className="is-next" />下一停靠站{!hasRailPosition && "（时刻表）"}</span>{(mode === "rail" ? operatingReady : network) && showNetwork && <span><i className="is-network" />{mode === "rail" ? "运营铁路网（本站缓存）" : "铁路网（本站缓存）"}</span>}</div>
    {((mode === "rail" ? operatingReady : network) || route?.source === "server-cache" || route?.source==="national-cache" || partialRoutes.length>0) && <p className="rail-map-note">铁路线路快照 {((mode === "rail" ? operatingSnapshot : network?.manifest.snapshotAt) || route?.snapshotAt || partialRoutes[0]?.snapshotAt || "").slice(0,10)} · 缓存包含国铁、地方铁路、城际及香港高铁段，不含地铁等城市轨道交通。{mode === "rail" && "按全线最高速度着色，灰色为暂无速度资料的运营线路；车辆段、动车所等场内轨道已隐藏。"}{(route?.inferred||partialRoutes.length>0) && "绿色/橙色路径按本车次停站顺序沿真实轨道推定，实际运行径路可能不同；未核对区间不画直线。"} © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap contributors</a>。</p>}
    {networkError && <p className="rail-map-note" role="status">铁路网缓存暂未加载成功，停站表和设备定位仍可使用。</p>}
    {journey && !route && <p className="rail-map-note">已显示 {availableStops.length} / {journey.stops.length} 个停靠站。已核对区间按真实铁路径路估算；未核对区间不绘制连线或列车位置。停站与下一站仍以官方时刻表为准。开启 GPS 可查看设备实测位置。补充站点坐标 © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap contributors</a>。</p>}
    {mode === "satellite" && <p className="rail-map-note">Sentinel-2 2025 年合成卫星影像，约 10 米分辨率；放大后不增加影像细节。</p>}
  </div>;
}
