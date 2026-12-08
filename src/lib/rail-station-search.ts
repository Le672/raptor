import { pinyin, polyphonic } from "pinyin-pro";
import type { Station } from "./rail-tickets";

const normalize = (value: string) => value.toLowerCase().replace(/u:/g, "v").replace(/ü/g, "v").replace(/[\s'’-]/g, "");
const cache = new WeakMap<Station, string[]>();
function syllables(station: Station): string[] {
  const cached = cache.get(station);
  if (cached) return cached;
  const name = (station.code.startsWith("URB:") ? station.pinyin : station.officialName || station.name).replace(/[（(].*?[）)]/g, "").replace(/\s/g, "");
  const official = /^[a-z\s'ü:]+$/i.test(station.pinyin) ? normalize(station.pinyin) : "";
  let parts = pinyin(name, { toneType: "none", type: "array", nonZh: "removed", v: true }).map(normalize);
  if (official && parts.join("") !== official) {
    const choices = polyphonic(name, { toneType: "none", type: "array", nonZh: "removed", v: true });
    const select = (index: number, offset: number): string[] | null => {
      if (index === choices.length) return offset === official.length ? [] : null;
      for (const raw of choices[index]) {
        const part = normalize(raw);
        if (!official.startsWith(part, offset)) continue;
        const tail = select(index + 1, offset + part.length);
        if (tail) return [part, ...tail];
      }
      return null;
    };
    parts = select(0, 0) || [];
  }
  cache.set(station, parts);
  return parts;
}
function mixedMatch(parts: string[], query: string, prefix: boolean) {
  const visited = new Set<string>();
  const match = (index: number, offset: number): boolean => {
    if (offset === query.length) return prefix || index === parts.length;
    if (index === parts.length || visited.has(`${index}/${offset}`)) return false;
    visited.add(`${index}/${offset}`);
    return [...new Set([parts[index], parts[index][0]])].some(part => query.startsWith(part, offset) && match(index + 1, offset + part.length) || prefix && part.startsWith(query.slice(offset)));
  };
  return parts.length > 0 && match(0, 0);
}
export function stationMatches(station: Station, input: string, exact = false) {
  const query = normalize(input);
  if (!query) return !exact;
  const names = [station.name, station.officialName || "", station.code].map(normalize);
  if (names.some(name => exact ? name === query : name.includes(query))) return true;
  if (!/^[a-zv]+$/.test(query)) return !exact && normalize(station.city || "").includes(query);
  const official = normalize(station.pinyin);
  return (exact ? official === query : official.startsWith(query)) || mixedMatch(syllables(station), query, !exact);
}
export function stationCandidates(stations: Station[], input: string, limit = 80) {
  const tokens = /^[a-zü:'\s-]+$/i.test(input) ? [input] : input.trim().split(/\s+/).filter(Boolean);
  return stations.filter(station => tokens.every(token => stationMatches(station, token))).sort((left, right) => Number(stationMatches(right, input, true)) - Number(stationMatches(left, input, true))).slice(0, limit);
}
export function resolveStation(stations: Station[], input: string) {
  const query = normalize(input);
  if (!query) return undefined;
  const named = stations.find(station => [station.name, station.officialName || "", station.code].some(name => normalize(name) === query));
  if (named) return named;
  const matches = stations.filter(station => stationMatches(station, input, true));
  return matches.length === 1 ? matches[0] : undefined;
}
export function stationSearchHint(stations: Station[], input: string) {
  const matches = stations.filter(station => stationMatches(station, input, true));
  return matches.length > 1 ? `“${input.trim()}”对应多个车站（${matches.slice(0, 8).map(station => station.name).join("、")}），请从候选中选择中文站名。` : `未找到车站“${input.trim()}”，请从候选中选择官方站名。`;
}
