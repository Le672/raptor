import { wgs84togcj02 } from "coordtransform";
import { catalogueOnlyStationIdentityCoordinate, stationIdentityCoordinate } from "./rail-station-identity";
import type { Coordinate, JourneyPosition, TrainJourney } from "./train-position";

/** Geographic simulation only. This never becomes a railway route or a GPS matching input. */
export function stationSimulationPoint(stations: (Coordinate | null)[], position: JourneyPosition): Coordinate | null {
  if (position.currentIndex !== null) return stations[position.currentIndex] ?? null;
  return null; // No geographic chord for an unverified running segment.
}

/** A local OSM snapshot fills only missing coordinates, with exact official name + telecode matching. */
export async function supplementStationCoordinates(journey: TrainJourney, stations: (Coordinate | null)[]): Promise<(Coordinate | null)[]> {
  if (stations.length === journey.stops.length && stations.every(Boolean)) return stations;
  const snapshot = (await import("../data/rail-station-coordinates.json")).default;
  const byCode = snapshot.stations as Record<string, { name: string; coordinate: number[] }>;
  return journey.stops.map((stop, index) => {
    if (stations[index]) return stations[index];
    const catalogue=catalogueOnlyStationIdentityCoordinate(stop.telecode,stop.station);
    if(catalogue!==undefined)return catalogue?wgs84togcj02(...catalogue):null;
    const verified=stationIdentityCoordinate(stop.telecode,stop.station);
    if(verified)return wgs84togcj02(...verified);
    const entry = Object.prototype.hasOwnProperty.call(byCode, stop.telecode) ? byCode[stop.telecode] : undefined;
    if (!entry || entry.name !== stop.station || entry.coordinate.length !== 2 || !entry.coordinate.every(Number.isFinite) ||
        Math.abs(entry.coordinate[0]) > 180 || Math.abs(entry.coordinate[1]) > 90) return null;
    return wgs84togcj02(entry.coordinate[0], entry.coordinate[1]);
  });
}

/** Independent station catalogue, exact code and normalized name, WGS84 only. */
export async function verifiedStationCoordinates(journey:TrainJourney):Promise<(Coordinate|null)[]> {
 const snapshot=(await import("../data/rail-station-coordinates.json")).default;
 const entries=snapshot.stations as Record<string,{name:string;coordinate:number[]}>;
 const norm=(x:string)=>x.normalize("NFKC").replace(/\s+/g,"");
 return journey.stops.map(stop=>{
  const catalogue=catalogueOnlyStationIdentityCoordinate(stop.telecode,stop.station);
  if(catalogue!==undefined)return catalogue;
  const verified=stationIdentityCoordinate(stop.telecode,stop.station);
  if(verified)return verified;
  const found=entries[stop.telecode];
  return found && stop.telecode && norm(found.name)===norm(stop.station) && found.coordinate.length===2 && found.coordinate.every(Number.isFinite) && found.coordinate[0]>=65&&found.coordinate[0]<=145&&found.coordinate[1]>=10&&found.coordinate[1]<=58 ? found.coordinate as Coordinate:null;
 });
}
