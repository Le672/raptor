import { referencedPassengerOperator } from "./nonbureau-operator";
import { isGuangdongIntercity, requiresBureauAliasRoute, type BureauRouteStop } from "./rail-bureau";
import type { Coordinate } from "./train-position";
import { correctedScheduleStation } from "./rail-station-identity";

export type NationalStation = [code: string, name: string, longitude: number, latitude: number];
type Stop = [station: number, arrival: number, departure: number];
type Trip = [code: string, days: number, stops: Stop[], paths: number[], trainNo?: string];
type ServiceDay = [date: string, tripCount: number, officialCatalogCount: number | null];

export type NationalTimetable = {
  schema: 1;
  feedDate: string;
  feedUrl: string;
  days: ServiceDay[];
  stations: NationalStation[];
  trains: Trip[];
  paths: (Coordinate[] | string)[];
  pathSegments?: string[];
  pathProvenance?: Record<string, { source: "osm-inferred"; networkVersion: string; corridor: string; confidence?: "low" }>;
  rosterCoverage?: { date: string; missingTimetableCount: number | null; missingTimetableSample: string[] }[];
  officialSupplement?: { attempted: number; added: number; failed: number };
  freshness?: { feedAgeDays: number; feedOlderThanTwoDays: boolean };
};
export const nationalCategories = {
  high: { label: "高铁 G／X", color: "#71efbc" },
  emu: { label: "动车 D", color: "#65c8ff" },
  classic: { label: "普速及其他", color: "#ffc477" },
  intercity: { label: "城际 C", color: "#a5bbff" },
  suburban: { label: "市郊 S", color: "#d2aeff" },
  tourist: { label: "旅游 Y", color: "#ffd893" },
} as const;
export type NationalCategory = keyof typeof nationalCategories;
export type NationalTrain = {
  id: string;
  code: string;
  date: string;
  category: NationalCategory;
  from: string;
  to: string;
  fromCode?: string;
  toCode?: string;
  bureauRoute?: readonly BureauRouteStop[];
  previous: string;
  next: string;
  nextAt: number;
  stopped: boolean;
  point: Coordinate | null;
  path: Coordinate[] | null;
  progress: number;
  pathInferred?: boolean;
  pathLowConfidence?: boolean;
  // A null point keeps a service in the list without inventing its map position.
  trainNo?: string;
  stationCode?: string;
  guangdongIntercity?: boolean;
};
type MeasuredPath = { points: Coordinate[]; distances: number[] };
type MeasuredPathCache = { entries: Map<number, MeasuredPath | null>; points: number };
// Sized above the observed seven-day rolling 20-minute active peak (about
// 1.67 million points), without allowing all inactive journeys to accumulate.
const MAX_MEASURED_PATHS = 8192;
const MAX_MEASURED_POINTS = 2_000_000;
const pathsBySnapshot = new WeakMap<NationalTimetable, MeasuredPathCache>();

export function parseNationalTimetable(data: unknown): NationalTimetable {
  const value = data as NationalTimetable;
  if (value?.schema !== 1 || !/^\d{4}-\d{2}-\d{2}$/.test(value.feedDate)
    || !/^https:\/\/github\.com\/wensimehrp\/chinese-railway-gtfs\/releases\/tag\/gtfs-[\d-]+$/.test(value.feedUrl)
    || !Array.isArray(value.days) || !value.days.length || value.days.length > 7
    || !value.days.every(day => Array.isArray(day) && /^\d{4}-\d{2}-\d{2}$/.test(day[0]) && Number.isInteger(day[1]))
    || !Array.isArray(value.trains) || !value.trains.length || value.trains.length > 25000
    || !Array.isArray(value.stations) || !Array.isArray(value.paths)
    || value.rosterCoverage !== undefined && (!Array.isArray(value.rosterCoverage) || !value.rosterCoverage.every(day => day && typeof day.date === "string" && (day.missingTimetableCount === null || Number.isInteger(day.missingTimetableCount) && day.missingTimetableCount >= 0) && Array.isArray(day.missingTimetableSample) && day.missingTimetableSample.every(code => typeof code === "string")))
    || value.officialSupplement !== undefined && (!value.officialSupplement || ![value.officialSupplement.attempted, value.officialSupplement.added, value.officialSupplement.failed].every(count => Number.isInteger(count) && count >= 0))) throw new Error("全国时刻表格式异常");
  if (value.freshness !== undefined && (!value.freshness || !Number.isInteger(value.freshness.feedAgeDays) || value.freshness.feedAgeDays < 0 || typeof value.freshness.feedOlderThanTwoDays !== "boolean")) throw new Error("全国时刻表日期信息异常");
  const stations=value.stations.map(correctedScheduleStation);
  return stations.some((row,i)=>row!==value.stations[i])?{...value,stations}:value;
}

export const beijingDay = (now: number) => new Date(now + 8 * 3600_000).toISOString().slice(0, 10);
// China Railway's second-phase timetable starts at Beijing midnight, Dec 28.
export const NEW_TRAIN_PREFIX_DATE = "2026-12-28";
export function categoryOf(code: string, departureDate: string): NationalCategory {
  const prefix = code.toUpperCase().charAt(0);
  const highPrefix = departureDate < NEW_TRAIN_PREFIX_DATE ? /^[GX]$/ : /^[XGTK]$/;
  if (highPrefix.test(prefix)) return "high";
  if (prefix === "D") return "emu";
  if (prefix === "C") return "intercity";
  if (prefix === "S") return "suburban";
  if (prefix === "Y") return "tourist";
  return "classic";
}

// Keep high-speed colors visually distinct by speed tier, without changing
// NationalCategory semantics used by equipment and the timetable.
const newHighSpeedColors: Readonly<Record<string, string>> = {
  T: "#37cdb3", // 300 km/h: teal
  K: "#b4de81", // 200–250 km/h: light green
};

/** Service markers use the originating day, including trains crossing midnight. */
export function nationalTrainColor(code: string, departureDate: string, category = categoryOf(code, departureDate)): string {
  const prefix = code.normalize("NFKC").trim().toUpperCase().charAt(0);
  if (departureDate >= NEW_TRAIN_PREFIX_DATE && category === "high" && newHighSpeedColors[prefix]) return newHighSpeedColors[prefix];
  return nationalCategories[category].color;
}

const nationalTrainPrefixes = ["X", "G", "T", "K", "D", "C", "S", "Z", "N", "V", "Y", "L", "A"] as const;
const regularPrefixes = new Set<string>(nationalTrainPrefixes);

export function trainPrefixOf(code: string): string {
  const canonical = code.normalize("NFKC").trim().toUpperCase();
  return /^[A-Z](?=\d)/.exec(canonical)?.[0] ?? (/^\d/.test(canonical) ? "numeric" : "other");
}

/** Prefix filters do not change the map's departure-day classification. */
export function nationalCategoryOptions(date: string, codes: Iterable<string> = []): { id: string; label: string; color: string }[] {
  const newRules = date >= NEW_TRAIN_PREFIX_DATE;
  const labels: Record<string, string> = {
    G: newRules ? "高速 G · 350" : "高铁 G", X: newRules ? "高速 X · >350" : "高铁 X", D: newRules ? "动集 D · ≤200" : "动车 D", C: newRules ? "城际 C · ≤200" : "城际 C", S: newRules ? "市郊 S · ≤160" : "市郊 S",
    T: newRules ? "高速 T · 300" : "特快 T", K: newRules ? "高速 K · 200–250" : "快速 K",
    Z: newRules ? "普速 Z · 160" : "直达 Z", N: newRules ? "普速 N · 140" : "N", V: newRules ? "普速 V · 120" : "V", Y: "旅游 Y", L: "临客 L",
    numeric: "纯数字车次", other: "其他",
  };
  const additional = new Set<string>();
  for (const code of codes) {
    const prefix = trainPrefixOf(code);
    if (/^[A-Z]$/.test(prefix) && !regularPrefixes.has(prefix)) additional.add(prefix);
  }
  return [...nationalTrainPrefixes, ...[...additional].sort(), "numeric", "other"].map(id => ({
    id, label: labels[id] ?? id,
    color: /^[A-Z]$/.test(id) ? nationalTrainColor(id, date) : nationalCategories.classic.color,
  }));
}

const pointOf = (station?: NationalStation): Coordinate | null => station ? [station[2], station[3]] : null;

// Limit each row before decoding; no bitwise accumulation because an E7
// longitude's zigzag value can exceed signed 32-bit.
const MAX_PATH_POINTS = 200_000;
const MAX_ENCODED_PATH_LENGTH = 1_000_000;

function decodeCanonicalPath(row: unknown): Coordinate[] | null {
  if (Array.isArray(row)) {
    if (row.length < 2 || row.length > MAX_PATH_POINTS) return null;
    const points: Coordinate[] = [];
    for (const pair of row) {
      if (!Array.isArray(pair) || pair.length !== 2 || !pair.every(value => typeof value === "number" && Number.isFinite(value))
        || Math.abs(pair[0]) > 1_800_000 || Math.abs(pair[1]) > 900_000) return null;
      points.push([pair[0] / 10000, pair[1] / 10000]);
    }
    return points;
  }
  if (typeof row !== "string" || !row.startsWith("E7:") || row.length > MAX_ENCODED_PATH_LENGTH) return null;
  const encoded = row;
  let index = 3;
  function readDelta(): number | null {
    let value = 0, multiplier = 1;
    for (let count = 0; count < 7 && index < encoded.length; count++) {
      const chunk = encoded.charCodeAt(index++) - 63;
      if (chunk < 0 || chunk > 63) return null;
      value += (chunk % 32) * multiplier;
      if (chunk < 32) {
        if (count > 0 && chunk === 0) return null; // non-canonical overlong varint
        return value % 2 ? -(value + 1) / 2 : value / 2;
      }
      multiplier *= 32;
    }
    return null;
  }
  let lon = 0, lat = 0;
  const points: Coordinate[] = [];
  while (index < row.length) {
    if (points.length >= MAX_PATH_POINTS) return null;
    const dx = readDelta(), dy = readDelta();
    if (dx === null || dy === null) return null;
    lon += dx;
    lat += dy;
    if (!Number.isSafeInteger(lon) || !Number.isSafeInteger(lat)
      || lon < 650_000_000 || lon > 1_450_000_000 || lat < 100_000_000 || lat > 580_000_000) return null;
    // Match the legacy packed-coordinate arithmetic exactly.
    points.push([lon / 1000 / 10000, lat / 1000 / 10000]);
  }
  return points.length >= 2 ? points : null;
}

// Segment IDs are dictionary-local and cannot refer to a path or another
// segment. Decode only the segments a visible path needs, with a bounded LRU.
const MAX_PATH_SEGMENTS = 250_000;
const MAX_CACHED_SEGMENTS = 4096;
const MAX_CACHED_SEGMENT_POINTS = 200_000;
type SegmentCache = { entries: Map<number, Coordinate[] | null>; points: number };
const segmentsBySnapshot = new WeakMap<NationalTimetable, SegmentCache>();

function getSegment(data: NationalTimetable, id: number): Coordinate[] | null {
  const dictionary = data.pathSegments;
  if (!Array.isArray(dictionary) || dictionary.length > MAX_PATH_SEGMENTS
    || !Number.isSafeInteger(id) || id < 0 || id >= dictionary.length) return null;
  let cache = segmentsBySnapshot.get(data);
  if (!cache) {
    cache = { entries: new Map(), points: 0 };
    segmentsBySnapshot.set(data, cache);
  }
  if (cache.entries.has(id)) {
    const saved = cache.entries.get(id)!;
    cache.entries.delete(id);
    cache.entries.set(id, saved);
    return saved;
  }
  const row = dictionary[id];
  const points = typeof row === "string" && row.startsWith("E7:") ? decodeCanonicalPath(row) : null;
  const count = points?.length ?? 0;
  while (cache.entries.size >= MAX_CACHED_SEGMENTS || cache.points + count > MAX_CACHED_SEGMENT_POINTS) {
    const oldest = cache.entries.keys().next().value;
    if (oldest === undefined) break;
    cache.points -= cache.entries.get(oldest)?.length ?? 0;
    cache.entries.delete(oldest);
  }
  cache.entries.set(id, points);
  cache.points += count;
  return points;
}

function decodeSegmentPath(data: NationalTimetable, row: string): Coordinate[] | null {
  if (row.length > MAX_ENCODED_PATH_LENGTH) return null;
  let index = 2, count = 0;
  const points: Coordinate[] = [];
  while (index < row.length) {
    if (++count > MAX_PATH_POINTS) return null;
    // Unlike E7 coordinate deltas, S references are unsigned varints.
    let ref = 0, multiplier = 1, complete = false;
    for (let n = 0; n < 7 && index < row.length; n++) {
      const chunk = row.charCodeAt(index++) - 63;
      if (chunk < 0 || chunk > 63) return null;
      ref += (chunk % 32) * multiplier;
      if (chunk < 32) {
        if (n > 0 && chunk === 0) return null;
        complete = true;
        break;
      }
      multiplier *= 32;
    }
    if (!complete || !Number.isSafeInteger(ref)) return null;
    const segment = getSegment(data, Math.floor(ref / 2));
    if (!segment) return null;
    const reverse = ref % 2 === 1;
    const start = reverse ? segment[segment.length - 1] : segment[0];
    const previous = points.at(-1);
    if (previous && (previous[0] !== start[0] || previous[1] !== start[1])) return null;
    // Only omit the repeated joint, not legitimate repeated points inside a
    // segment. Copy every coordinate so reversed paths cannot alter the cache.
    const skip = previous ? 1 : 0;
    if (points.length + segment.length - skip > MAX_PATH_POINTS) return null;
    for (let i = skip; i < segment.length; i++) {
      const [x, y] = segment[reverse ? segment.length - 1 - i : i];
      points.push([x, y]);
    }
  }
  return points.length >= 2 ? points : null;
}

function measurePath(points: Coordinate[]): MeasuredPath | null {
  const distances = [0];
  for (let i = 1; i < points.length; i++) {
    const [x, y] = points[i], [ax, ay] = points[i - 1];
    distances.push(distances[i - 1] + Math.hypot((x - ax) * Math.cos((y + ay) * Math.PI / 360), y - ay));
  }
  return distances.at(-1)! > 0 ? { points, distances } : null;
}

function getPath(data: NationalTimetable, id: number): MeasuredPath | null {
  if (!Number.isSafeInteger(id) || id < 0 || id >= data.paths.length) return null;
  let cache = pathsBySnapshot.get(data);
  if (!cache) {
    cache = { entries: new Map(), points: 0 };
    pathsBySnapshot.set(data, cache);
  }
  if (cache.entries.has(id)) {
    const saved = cache.entries.get(id)!;
    cache.entries.delete(id);
    cache.entries.set(id, saved);
    return saved;
  }
  const row = data.paths[id];
  let result: MeasuredPath | null = null;
  // Alias source must be a direct canonical row at a lower ID, never another
  // alias. This also bounds recursion depth and prevents all cycles.
  const alias = typeof row === "string" && row.length <= 20 ? /^(P|R):(0|[1-9][0-9]*)$/.exec(row) : null;
  if (alias && alias[0] === row) {
    const sourceId = Number(alias[2]);
    if (Number.isSafeInteger(sourceId) && sourceId < id) {
      const sourceRow = data.paths[sourceId];
      if (Array.isArray(sourceRow) || (typeof sourceRow === "string" && (sourceRow.startsWith("E7:") || sourceRow.startsWith("S:")))) {
        const source = getPath(data, sourceId);
        if (source) result = alias[1] === "P" ? source
          : measurePath(source.points.slice().reverse().map(([x, y]): Coordinate => [x, y]));
      }
    }
  } else {
    const points = typeof row === "string" && row.startsWith("S:") ? decodeSegmentPath(data, row) : decodeCanonicalPath(row);
    if (points) result = measurePath(points);
  }
  // Count shared alias geometry conservatively: actual retained memory may
  // be smaller. Eviction does not mutate coordinates returned to consumers.
  const count = result?.points.length ?? 0;
  while (cache.entries.size >= MAX_MEASURED_PATHS || cache.points + count > MAX_MEASURED_POINTS) {
    const oldest = cache.entries.keys().next().value;
    if (oldest === undefined) break;
    cache.points -= cache.entries.get(oldest)?.points.length ?? 0;
    cache.entries.delete(oldest);
  }
  cache.entries.set(id, result);
  cache.points += count;
  return result;
}

function interpolate(a: Coordinate, b: Coordinate, progress: number): Coordinate {
  return [a[0] + (b[0] - a[0]) * progress, a[1] + (b[1] - a[1]) * progress];
}

function pointOnPath(path: NonNullable<ReturnType<typeof getPath>>, fraction: number): Coordinate {
  const target = path.distances.at(-1)! * fraction;
  const i = firstGreater(path.distances.length, index => path.distances[index] > target);
  if (i >= path.points.length) return path.points.at(-1)!;
  const before = path.distances[i - 1];
  return interpolate(path.points[i - 1], path.points[i], (target - before) / (path.distances[i] - before));
}

function firstGreater(length: number, predicate: (index: number) => boolean) {
  let first = 0, end = length;
  while (first < end) {
    const mid = (first + end) >>> 1;
    if (predicate(mid)) end = mid;
    else first = mid + 1;
  }
  return first;
}

export function nationalTrainsAt(data: NationalTimetable, now: number): NationalTrain[] {
  const today = beijingDay(now);
  if (!data.days.some(([day]) => day === today)) return [];
  const days = data.days.map(([date], index) => {
    const midnight = Date.parse(date + "T00:00:00+08:00");
    return { midnight, seconds: (now - midnight) / 1000, mask: 1 << index, date };
  }).filter(day => day.seconds >= 0);
  const result: NationalTrain[] = [];
  data.trains.forEach(([code, mask, stops, paths, trainNo], index) => {
    // Limit the stop lookup to candidate intercity services.
    const guangdongIntercity = /^[CS](?:4[789]|75)/.test(code) &&
      isGuangdongIntercity(code, stops.map(stop => data.stations[stop[0]]?.[1]), stops.map(stop => data.stations[stop[0]]?.[0]));
    for (const day of days) {
      const time = day.seconds;
      if (!(mask & day.mask) || time < stops[0][2] || time >= stops.at(-1)![1]) continue;
      const current = firstGreater(stops.length, i => stops[i][2] > time);
      const stopped = time >= stops[current][1];
      const fromStop = stopped ? current : current - 1, nextStop = stopped ? current + 1 : current;
      const from = data.stations[stops[fromStop][0]], to = data.stations[stops[nextStop][0]];
      const a = pointOf(from);
      const path = stopped ? null : getPath(data, paths[fromStop]);
      const fraction = stopped ? 0 : (time - stops[fromStop][2]) / (stops[nextStop][1] - stops[fromStop][2]);
      const point = stopped ? a : path ? pointOnPath(path, fraction) : null;
      const provenance = path ? data.pathProvenance?.[paths[fromStop]] : undefined;
      const pathInferred = provenance?.source === "osm-inferred";
      const firstStation = data.stations[stops[0][0]]?.[1] || "—", lastStation = data.stations[stops.at(-1)![0]]?.[1] || "—";
      const highSpeedMtr = code.startsWith("T") && referencedPassengerOperator({ code, date: day.date, from: firstStation, to: lastStation, trainNo }) === "港铁";
      result.push({
        id: `${day.date}/${index}`, code, date: day.date, category: highSpeedMtr ? "high" : categoryOf(code, day.date), guangdongIntercity, stopped, point, path: path?.points ?? null,
        from: firstStation, to: lastStation, fromCode: data.stations[stops[0][0]]?.[0], toCode: data.stations[stops.at(-1)![0]]?.[0],
        bureauRoute: requiresBureauAliasRoute({date:day.date,code,trainNo}) ? stops.map(([station,arrival,departure])=>[data.stations[station]?.[0]||"",data.stations[station]?.[1]||"",arrival,departure] as BureauRouteStop) : undefined,
        previous: from?.[1] || "—", next: to?.[1] || "—", nextAt: day.midnight + stops[nextStop][1] * 1000,
        progress: fraction, pathInferred, pathLowConfidence: pathInferred && provenance?.confidence === "low", trainNo, stationCode: stopped ? from?.[0] : undefined,
      });
    }
  });
  return result;
}

export function nationalPathPoints(data: NationalTimetable, id: number): Coordinate[] | null { return getPath(data,id)?.points ?? null; }
