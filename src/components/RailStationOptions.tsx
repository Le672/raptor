import type { Station } from "../lib/rail-tickets";
import { stationCandidates } from "../lib/rail-station-search";

export function RailStationOptions({ stations, value }: { stations: Station[]; value: string }) {
  return <>{stationCandidates(stations, value).map(station => <option key={station.code} value={station.name}>{station.pinyin} · {value}</option>)}</>;
}
