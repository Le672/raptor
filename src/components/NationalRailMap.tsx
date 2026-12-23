import { removeLeafletMap } from "../lib/leaflet-map-lifecycle";
import { useEffect, useRef } from "react";
import L from "leaflet";
import { wgs84togcj02 } from "coordtransform";
import { gcjToWgs84 } from "../lib/rail-gps";
import { containsBounds, loadNationalRasterIndex, regionalTracks } from "../lib/rail-national-tracks";
import type { MapBounds } from "../lib/rail-national-tracks";
import { nationalTrainColor } from "../lib/rail-national";
import type { NationalStation, NationalTrain } from "../lib/rail-national";
import { DETAIL_ZOOM, dwellForTrain, movingTrainBody, platformTrainBody, symbolLength } from "../lib/rail-national-detail";
import type { RailViewport, StationDwell, StationGeometry } from "../lib/rail-national-detail";
import type { TrainEquipment } from "../lib/rail-equipment";
import { equipmentKey } from "../hooks/useNationalRailDetail";
import type { Coordinate } from "../lib/train-position";
import railTrackColors from "../data/rail-track-colors.json";
import "leaflet/dist/leaflet.css";

type Dot = { x: number; y: number; trains: NationalTrain[]; body?: L.Point[] };
type StopDot = { point: L.Point; station: NationalStation };
const nationalBounds = L.latLngBounds([17, 73], [54, 135]);
const latLng = ([longitude, latitude]: Coordinate): L.LatLngTuple => {
  const [x, y] = wgs84togcj02(longitude, latitude);
  return [y, x];
};

function railwayLabel(context: CanvasRenderingContext2D, label: string, x: number, y: number, color: string) {
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.lineWidth = 3.5;
  context.strokeStyle = "#102531";
  context.strokeText(label, x, y);
  context.fillStyle = color;
  context.fillText(label, x, y);
}

function trainStroke(context: CanvasRenderingContext2D, points: L.Point[], width: number, color: string, coaches?: number, schematic = false) {
  context.beginPath();
  points.forEach(({ x, y }, i) => { if (i) context.lineTo(x, y); else context.moveTo(x, y); });
  context.lineCap = "round";
  context.lineJoin = "round";
  context.strokeStyle = "#132a34";
  context.lineWidth = width + 2.6;
  context.stroke();
  context.strokeStyle = color;
  context.lineWidth = width;
  if (schematic) context.setLineDash([4, 3]);
  context.stroke();
  context.setLineDash([]);
  if (!coaches || schematic) return;
  const offsets = [0];
  for (let i = 1; i < points.length; i++) offsets.push(offsets[i - 1] + points[i].distanceTo(points[i - 1]));
  const total = offsets.at(-1)!;
  if (total / coaches < 4) return;
  context.strokeStyle = "#1a3540";
  context.lineWidth = 1;
  for (let index = 1, segment = 1; index < coaches; index++) {
    const target = index * total / coaches;
    while (offsets[segment] < target) segment++;
    const length = offsets[segment] - offsets[segment - 1];
    if (!length) continue;
    const a = points[segment - 1], b = points[segment];
    const center = a.add(b.subtract(a).multiplyBy((target - offsets[segment - 1]) / length));
    const normal = L.point(-(b.y - a.y), b.x - a.x).multiplyBy(width / 2 / length);
    context.beginPath();
    context.moveTo(center.x - normal.x, center.y - normal.y);
    context.lineTo(center.x + normal.x, center.y + normal.y);
    context.stroke();
  }
}

const stationPoints = new WeakMap<NationalStation, L.LatLngTuple>();
function stationLatLng(station: NationalStation) {
  const cached = stationPoints.get(station);
  if (cached) return cached;
  const value = latLng([station[2], station[3]]);
  stationPoints.set(station, value);
  return value;
}

type ProjectionCache = { zoom: number; trains: WeakMap<Coordinate, L.Point>; stations: WeakMap<NationalStation, L.Point> };
function drawStations(context: CanvasRenderingContext2D, stations: NationalStation[], focus: string | null, size: L.Point, zoom: number,
  projection: (station: NationalStation) => L.Point, nearby: (x: number, y: number) => boolean) {
  if (zoom < 6) return [];
  const dots: StopDot[] = [], labelCells = new Set<string>();
  for (const station of stations) {
    if (!nearby(station[2], station[3])) continue;
    const point = projection(station);
    const { x, y } = point;
    if (x < 0 || y < 0 || x > size.x || y > size.y) continue;
    const active = station[0] === focus;
    context.beginPath();
    context.arc(x, y, active ? 4 : 2.2, 0, 2 * Math.PI);
    context.fillStyle = active ? "#ffd597" : "#b7cacf";
    context.fill();
    const key = `${Math.floor(x / 70)}/${Math.floor(y / 17)}`;
    if (active || zoom >= 9 && !labelCells.has(key)) {
      labelCells.add(key);
      context.font = active ? "700 13px system-ui" : "500 11px system-ui";
      railwayLabel(context, station[1], x, y + 11, active ? "#ffd597" : "#d3dce1");
    }
    dots.push({ point, station });
  }
  return dots;
}

function drawDots(instance: L.Map, canvas: HTMLCanvasElement, trains: NationalTrain[], stations: NationalStation[],
  selected: string | undefined, geometry: StationGeometry | null | undefined, stationCode: string | null, arrivals: StationDwell[],
  equipment: Record<string, TrainEquipment | null>, cache: ProjectionCache): { dots: Dot[]; stops: StopDot[] } {
  const { x: width, y: height } = instance.getSize();
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
  }
  const context = canvas.getContext("2d");
  if (!context) return { dots: [], stops: [] };
  context.setTransform(dpr, 0, 0, dpr, 0, 0);
  context.clearRect(0, 0, width, height);

  const zoom = instance.getZoom(), size = zoom >= 10 ? 0 : zoom >= 7 ? 15 : 23;
  const origin = instance.getPixelOrigin().subtract(instance.layerPointToContainerPoint([0, 0]));
  const bounds = zoom >= 8 ? instance.getBounds().pad(.35) : null;
  const west = bounds ? bounds.getWest() - .015 : -Infinity, east = bounds ? bounds.getEast() + .015 : Infinity;
  const south = bounds ? bounds.getSouth() - .015 : -Infinity, north = bounds ? bounds.getNorth() + .015 : Infinity;
  const nearby = (x: number, y: number) => x >= west && x <= east && y >= south && y <= north;
  const projectStation = (station: NationalStation) => {
    let point = cache.stations.get(station);
    if (!point) {
      point = instance.project(stationLatLng(station), zoom).round();
      cache.stations.set(station, point);
    }
    return point.subtract(origin);
  };
  const stops = drawStations(context, stations, stationCode, L.point(width, height), zoom, projectStation, nearby);
  const cells = new Map<string, Dot>();
  const dots: Dot[] = [];
  let focus: Dot | undefined;
  for (const train of trains) {
    if (!train.point || !nearby(train.point[0], train.point[1])) continue;
    let position = cache.trains.get(train.point);
    if (!position) {
      position = instance.project(latLng(train.point), zoom).round();
      cache.trains.set(train.point, position);
    }
    const x = position.x - origin.x, y = position.y - origin.y;
    const margin = zoom >= DETAIL_ZOOM.lengths ? 160 : 16;
    if (x < -margin || x > width + margin || y < -margin || y > height + margin) continue;
    const dot = { x, y, trains: [train] };
    if (train.id === selected) {
      focus = dot;
    } else if (!size) {
      dots.push(dot);
    } else {
      const key = `${Math.floor(x / size)}/${Math.floor(y / size)}`;
      const cell = cells.get(key);
      if (cell) {
        cell.trains.push(train);
        cell.x += (x - cell.x) / cell.trains.length;
        cell.y += (y - cell.y) / cell.trains.length;
      } else cells.set(key, dot);
    }
  }
  dots.push(...cells.values());
  if (focus) dots.push(focus);
  for (const dot of dots) {
    let { x, y } = dot;
    const group = dot.trains;
    const train = group[0], active = train.id === selected, count = group.length;
    const color = count === 1 ? nationalTrainColor(train.code, train.date, train.category) : "#d0edf7";
    if (count === 1 && zoom >= DETAIL_ZOOM.lengths) {
      const length = symbolLength(train, equipment[equipmentKey(train)]);
      const assignment = train.stopped && train.stationCode === stationCode ? dwellForTrain(train, arrivals) : undefined;
      const berthed = assignment?.platform && geometry ? platformTrainBody(geometry, assignment.platform, length.meters) : null;
      const path = berthed?.line || movingTrainBody(train, length.meters);
      if (path) {
        const body = path.map(point => instance.latLngToContainerPoint(latLng(point)));
        const mid = body[0].add(body.at(-1)!).divideBy(2);
        x = dot.x = mid.x; y = dot.y = mid.y;
        dot.body = body;
        const meterPerPixel = instance.distance(instance.containerPointToLatLng(mid), instance.containerPointToLatLng(mid.add([1, 0])));
        trainStroke(context, body, Math.min(14, Math.max(2.8, 3.4 / meterPerPixel)), color, length.coaches, berthed ? !berthed.track : !train.path);
      }
      if ((dot.body || assignment?.platform) && (active || zoom >= DETAIL_ZOOM.station)) {
        context.font = "700 11px system-ui";
        const label = assignment?.platform ? `${train.code} · ${assignment.platform}` : train.code;
        railwayLabel(context, label, x, y - 12, "#f4fbff");
      }
      if (dot.body) continue;
    }
    const radius = active ? 7 : count === 1 ? 3.7 : count < 10 ? 8 : 10;
    context.beginPath();
    context.arc(x, y, radius, 0, 2 * Math.PI);
    context.fillStyle = color;
    context.strokeStyle = "#122b37";
    context.lineWidth = active ? 2.6 : 1.2;
    context.fill();
    context.stroke();
    if (count > 1 || active) {
      context.font = active ? "700 12px system-ui" : "700 9px system-ui";
      context.textAlign = "center";
      context.textBaseline = "middle";
      if (active) {
        context.strokeStyle = "#102531";
        context.lineWidth = 4;
        context.strokeText(train.code, x, y - 16);
        context.fillStyle = "#f4fbff";
        context.fillText(train.code, x, y - 16);
      } else {
        context.fillStyle = "#152d3b";
        context.fillText(String(count), x, y + .5);
      }
    }
  }
  return { dots, stops };
}

const OSM_ATTRIBUTION = '<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">铁路数据 © OpenStreetMap contributors</a>';

function railBounds(view: L.LatLngBounds): MapBounds {
  const [west, south] = gcjToWgs84([view.getWest(), view.getSouth()]);
  const [east, north] = gcjToWgs84([view.getEast(), view.getNorth()]);
  return [west, south, east, north];
}

function pickDistance(dot: Dot, point: L.Point): number {
  let distance = point.distanceTo([dot.x, dot.y]);
  const path = dot.body;
  if (!path) return distance;
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1], b = path[i], dx = b.x - a.x, dy = b.y - a.y;
    const length = dx * dx + dy * dy;
    if (!length) continue;
    const fraction = Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / length));
    distance = Math.min(distance, point.distanceTo([a.x + dx * fraction, a.y + dy * fraction]));
  }
  return distance;
}

export function NationalRailMap({ trains, stations, selected, onSelect, reset, focus, onMapNotice, onTrackStyles, onView,
  geometry, arrivals, equipment }: {
  trains: NationalTrain[];
  stations: NationalStation[];
  selected?: NationalTrain;
  onSelect: (id: string) => void;
  reset: number;
  focus: { point: Coordinate; zoom?: number } | null;
  onMapNotice: (notice: string) => void;
  onTrackStyles: (classified: boolean) => void;
  onView: (view: RailViewport) => void;
  geometry: StationGeometry | null | undefined;
  arrivals: StationDwell[];
  equipment: Record<string, TrainEquipment | null>;
}) {
  const host = useRef<HTMLDivElement>(null);
  const overlay = useRef<HTMLCanvasElement>(null);
  const map = useRef<L.Map | null>(null);
  const line = useRef<L.Polyline | null>(null);
  const stationsLayer = useRef<L.LayerGroup | null>(null);
  const rendered = useRef<{ dots: Dot[]; stops: StopDot[] }>({ dots: [], stops: [] });
  const stationCode = useRef<string | null>(null);
  const current = useRef({ trains, stations, selected, onSelect, onMapNotice, onView, onTrackStyles, geometry, arrivals, equipment });
  const queueDraw = useRef(() => {});
  const refreshStations = useRef(() => {});
  const notifyMap = useRef(() => {});
  current.current = { trains, stations, selected, onSelect, onMapNotice, onView, onTrackStyles, geometry, arrivals, equipment };

  useEffect(() => {
    if (!host.current || !overlay.current) return;
    const canvas = overlay.current;
    const instance = L.map(host.current, { minZoom: 2, maxZoom: 20, zoomSnap: .5, preferCanvas: true, scrollWheelZoom: true });
    map.current = instance;
    instance.attributionControl.setPrefix(false);
    L.control.scale({ imperial: false, position: "bottomleft" }).addTo(instance);
    stationsLayer.current = L.layerGroup().addTo(instance);
    // A separate renderer keeps the same paint order as the raster tiles:
    // unverified lines first, then verified classes. Train overlays stay above.
    const tracksPane = instance.createPane("railNationalTracksPane");
    tracksPane.style.zIndex = "350";
    const trackRenderer = L.canvas({ pane: "railNationalTracksPane" });
    let frame = 0, zooming = false, active = true, networkFailed = false, neutralOverview = false;
    let raster: L.TileLayer | undefined, rasterFailed = false, regional: L.FeatureGroup | undefined;
    let trackWorker: Worker | undefined, workerUnavailable = false;
    let warmed: MapBounds | undefined;
    type TrackJob = { id: number; bounds: MapBounds; classifiedOnly: boolean };
    let cachedTracks: MapBounds | undefined, requested: TrackJob | undefined;
    let cachedClassified = false;
    let refreshId = 0, refreshTimer: number | undefined;
    let projections: ProjectionCache;
    notifyMap.current = () => current.current.onMapNotice(
      networkFailed && raster && !neutralOverview ? "精细线路图暂不可用，已保留速度配色。"
        : networkFailed || rasterFailed && instance.getZoom() < DETAIL_ZOOM.tracks ? "铁路图层加载失败，已保留可用线路。"
        : neutralOverview ? "线路分类数据暂不可用，当前显示灰色铁路网。" : "",
    );
    const draw = () => {
      frame = 0;
      if (zooming) return;
      const value = current.current;
      const zoom = instance.getZoom();
      if (projections?.zoom !== zoom) projections = { zoom, trains: new WeakMap(), stations: new WeakMap() };
      rendered.current = drawDots(instance, canvas, value.trains, value.stations, value.selected?.id, value.geometry,
        stationCode.current, value.arrivals, value.equipment, projections);
    };
    queueDraw.current = () => { if (!frame) frame = requestAnimationFrame(draw); };
    instance.on("move resize", () => {
      if (raster?.options.opacity === 0 && cachedTracks && !containsBounds(cachedTracks, railBounds(instance.getBounds()))) raster.setOpacity(1);
      queueDraw.current();
    });
    instance.on("zoomstart", () => { zooming = true; canvas.style.visibility = "hidden"; });
    instance.on("zoomend", () => { zooming = false; canvas.style.visibility = ""; queueDraw.current(); });
    const applyTracks = ({ id, points, ends, types, classified }: {
      id: number; points?: Float64Array; ends?: Uint32Array; types?: Uint8Array; classified?: boolean;
    }) => {
      if (!active || requested?.id !== id) return;
      const { bounds, classifiedOnly } = requested;
      requested = undefined;
      if (instance.getZoom() < DETAIL_ZOOM.tracks) return;
      if (!points || !ends?.length || classified !== true && !rasterFailed && !neutralOverview) {
        raster?.setOpacity(1);
        networkFailed = !points || !ends || classified !== true && !rasterFailed && !neutralOverview;
        notifyMap.current();
        if (classifiedOnly && (rasterFailed || neutralOverview)) scheduleRefresh();
        return;
      }
      const lines = railTrackColors.map(() => [] as L.LatLngTuple[][]);
      for (let from = 0, index = 0; index < ends.length; index++) {
        const path: L.LatLngTuple[] = [];
        for (; from < ends[index]; from += 2) path.push([points[from], points[from + 1]]);
        (lines[types?.[index] ?? 0] || lines[0]).push(path);
      }
      regional?.remove();
      regional = L.featureGroup(lines.map((paths, index) => paths.length ? L.polyline(paths, {
        weight: index > 0 ? 1.45 : 1.15, color: railTrackColors[index].color,
        opacity: railTrackColors[index].alpha / 255, renderer: trackRenderer, interactive: false, attribution: OSM_ATTRIBUTION,
      }) : null).filter((layer): layer is L.Polyline => layer !== null)).addTo(instance);
      cachedTracks = bounds;
      cachedClassified = classified === true;
      current.current.onTrackStyles(cachedClassified || (!!raster && !neutralOverview));
      raster?.setOpacity(containsBounds(bounds, railBounds(instance.getBounds())) ? 0 : 1);
      networkFailed = false;
      notifyMap.current();
    };
    const fallbackTracks = ({ id, bounds, classifiedOnly }: TrackJob) => {
      void regionalTracks(bounds, classifiedOnly).then(result => applyTracks({ id, ...result }), () => applyTracks({ id }));
    };
    const ensureTrackWorker = () => {
      if (!trackWorker && !workerUnavailable) {
        try {
          trackWorker = new Worker(new URL("../lib/rail-national-tracks.worker.ts", import.meta.url), { type: "module" });
          trackWorker.onmessage = ({ data }) => {
            if (requested?.id !== data.id) return;
            if (data.error) fallbackTracks(requested);
            else applyTracks(data);
          };
          trackWorker.onerror = () => {
            trackWorker?.terminate();
            trackWorker = undefined;
            workerUnavailable = true;
            if (requested) fallbackTracks(requested);
          };
        } catch { workerUnavailable = true; }
      }
    };
    const requestTracks = (view: MapBounds, padded: MapBounds) => {
      if (cachedTracks && containsBounds(cachedTracks, view)) {
        requested = undefined;
        if (regional && !instance.hasLayer(regional)) regional.addTo(instance);
        current.current.onTrackStyles(cachedClassified || Boolean(raster && !neutralOverview));
        raster?.setOpacity(0);
        if (networkFailed) { networkFailed = false; notifyMap.current(); }
        return;
      }
      raster?.setOpacity(1);
      if (requested && containsBounds(requested.bounds, view)) return;
      const job = { id: ++refreshId, bounds: padded, classifiedOnly: !rasterFailed && !neutralOverview };
      requested = job;
      ensureTrackWorker();
      if (trackWorker) trackWorker.postMessage(job);
      else fallbackTracks(job);
    };
    const refresh = () => {
      const bounds = instance.getBounds(), zoom = instance.getZoom();
      const viewBounds = railBounds(bounds);
      let closest: string | null = null, nearest = 2100;
      if (zoom >= DETAIL_ZOOM.station) {
        const center = instance.getCenter();
        for (const station of current.current.stations) {
          if (!/^[A-Z]{3}$/.test(station[0])) continue;
          const position = stationLatLng(station);
          if (!bounds.contains(position)) continue;
          const distance = center.distanceTo(position);
          if (distance < nearest) { closest = station[0]; nearest = distance; }
        }
      }
      stationCode.current = closest;
      current.current.onView({ zoom, bounds: viewBounds, station: closest });
      queueDraw.current();
      if (zoom >= DETAIL_ZOOM.tracks) requestTracks(viewBounds, railBounds(bounds.pad(.35)));
      else {
        requested = undefined;
        const lowData = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData;
        if (zoom === DETAIL_ZOOM.tracks - 1 && !document.hidden && !lowData && (!warmed || !containsBounds(warmed, viewBounds))) {
          warmed = railBounds(bounds.pad(.15));
          ensureTrackWorker();
          trackWorker?.postMessage({ id: 0, warm: true, bounds: warmed });
        }
        regional?.remove();
        if (raster) current.current.onTrackStyles(!neutralOverview);
        raster?.setOpacity(1);
        if (networkFailed) { networkFailed = false; notifyMap.current(); }
      }
    };
    const scheduleRefresh = () => {
      window.clearTimeout(refreshTimer);
      refreshTimer = window.setTimeout(refresh, 180);
    };
    refreshStations.current = scheduleRefresh;
    instance.on("moveend", scheduleRefresh);
    instance.on("click", (event: L.LeafletMouseEvent) => {
      let distance = 13, nearest: Dot | undefined;
      for (const dot of rendered.current.dots) {
        const delta = pickDistance(dot, event.containerPoint);
        if (delta <= distance) { distance = delta; nearest = dot; }
      }
      if (nearest) {
        if (nearest.trains.length === 1) current.current.onSelect(nearest.trains[0].id);
        else instance.setView(instance.containerPointToLatLng([nearest.x, nearest.y]), Math.min(instance.getMaxZoom(), instance.getZoom() + 2));
        return;
      }
      let stop: StopDot | undefined, hit = 10;
      for (const item of rendered.current.stops) {
        const gap = item.point.distanceTo(event.containerPoint);
        if (gap < hit) { hit = gap; stop = item; }
      }
      if (stop) instance.setView(stationLatLng(stop.station), Math.max(instance.getZoom(), DETAIL_ZOOM.station + 1));
    });
    instance.fitBounds(nationalBounds, { padding: [14, 14] });
    void loadNationalRasterIndex().then(index => {
      if (!active) return;
      neutralOverview = !index.classified;
      if (index.classified && !cachedClassified) {
        cachedTracks = undefined;
        regional?.remove();
      }
      current.current.onTrackStyles(index.classified || Boolean(regional && instance.hasLayer(regional) && cachedClassified));
      notifyMap.current();
      const available = new Set(index.tiles);
      raster = L.tileLayer("", { minZoom: 2, maxZoom: instance.getMaxZoom(), maxNativeZoom: 9,
        opacity: regional && instance.hasLayer(regional) && cachedTracks && containsBounds(cachedTracks, railBounds(instance.getBounds())) ? 0 : 1,
        noWrap: true, zIndex: 220, attribution: OSM_ATTRIBUTION, className: "rail-national-overview" });
      raster.getTileUrl = ({ z, x, y }) => {
        const key = `${z}-${x}-${y}`;
        return available.has(key) ? `${index.root}/${key}.png` : L.Util.emptyImageUrl;
      };
      raster.addTo(instance);
      if (networkFailed && instance.getZoom() >= DETAIL_ZOOM.tracks) scheduleRefresh();
    }).catch(() => {
      if (!active) return;
      rasterFailed = true;
      notifyMap.current();
      if (networkFailed && instance.getZoom() >= DETAIL_ZOOM.tracks) scheduleRefresh();
    });
    const resize = new ResizeObserver(() => { instance.invalidateSize({ pan: false }); queueDraw.current(); scheduleRefresh(); });
    resize.observe(host.current);
    scheduleRefresh();
    return () => {
      active = false;
      resize.disconnect();
      cancelAnimationFrame(frame);
      window.clearTimeout(refreshTimer);
      trackWorker?.terminate();
      removeLeafletMap(instance);
      map.current = null;
      line.current = null;
      stationsLayer.current = null;
      queueDraw.current = () => {};
      refreshStations.current = () => {};
      notifyMap.current = () => {};
    };
  }, []);

  useEffect(() => { queueDraw.current(); }, [trains, stations, selected?.id, geometry, arrivals, equipment]);
  useEffect(() => { refreshStations.current(); }, [stations]);
  useEffect(() => {
    const layer = stationsLayer.current;
    if (!layer) return;
    layer.clearLayers();
    for (const [, kind, ref, name, , points] of geometry?.platforms || []) {
      const coordinates = points.map(latLng);
      const options: L.PathOptions = { color: "#e2bb87", weight: kind === "area" ? 1 : 3, opacity: .9,
        fillColor: "#ac915d", fillOpacity: .46, attribution: OSM_ATTRIBUTION };
      const platform = (kind === "area" ? L.polygon(coordinates, options) : L.polyline(coordinates, options)).addTo(layer);
      const label = document.createElement("span");
      label.textContent = [ref, name].filter(Boolean).join(" · ") || "未标编号的站台";
      platform.bindTooltip(label, { sticky: true, className: "rail-national-platform-label" });
    }
  }, [geometry]);
  const path = selected?.path;
  const lowConfidence = selected?.pathLowConfidence === true;
  const graphMatched = selected?.pathInferred === true && !lowConfidence;
  useEffect(() => {
    line.current?.remove();
    line.current = map.current && path ? L.polyline(path.map(latLng), {
      color: lowConfidence ? "#ffca80" : "#90f4ff", weight: 3, opacity: graphMatched ? .92 : .65, interactive: false,
      smoothFactor: 0, dashArray: graphMatched ? undefined : "5 7",
    }).addTo(map.current) : null;
  }, [path, graphMatched, lowConfidence]);
  useEffect(() => { if (reset) map.current?.fitBounds(nationalBounds, { padding: [14, 14] }); }, [reset]);
  useEffect(() => { if (focus && map.current) map.current.setView(latLng(focus.point), Math.max(focus.zoom ?? 8, map.current.getZoom())); }, [focus]);

  return (
    <div className="rail-national-map-shell">
      <div ref={host} className="rail-national-map" aria-label="全国列车运行地图" />
      <canvas ref={overlay} aria-hidden="true" />
    </div>
  );
}
