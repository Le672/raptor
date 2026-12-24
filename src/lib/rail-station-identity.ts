import registry from "../data/rail-station-identity-overrides.json";
import type { Coordinate } from "./train-position";
type Anchor={name:string;coordinate:Coordinate;candidates:number[]};
type Identity={name:string;coordinate:number[];previousGraphCoordinate?:number[];previousCandidates?:number[];candidates?:number[];incorrectFeedCoordinate?:number[];coordinateOnly?:boolean};
const records=registry.records as Record<string,Identity>;
const same=(a:number[],b:number[])=>a.length===b.length&&a.every((n,i)=>n===b[i]);
export function stationIdentityCoordinate(code:string,name:string):Coordinate|null {
  const row=records[code];
  return row?.name===name?row.coordinate as Coordinate:null;
}
export function catalogueOnlyStationIdentityCoordinate(code:string,name:string):Coordinate|null|undefined {
  return records[code]?.coordinateOnly?stationIdentityCoordinate(code,name):undefined;
}
export function correctedGraphStationIndex(stations:Record<string,Anchor>, version:string,sha256:string):Record<string,Anchor> {
  if(version!==registry.graphVersion||sha256!==registry.graphSha256)return stations;
  const result={...stations};
  for(const [code,row] of Object.entries(records)){
    if(row.coordinateOnly||!row.previousGraphCoordinate||!row.previousCandidates||!row.candidates)continue;
    const old=stations[code];
    if(!old||old.name!==row.name||!same(old.coordinate,row.previousGraphCoordinate)||!same(old.candidates,row.previousCandidates))continue;
    if(row.incorrectFeedCoordinate&&same(old.coordinate,row.coordinate))continue;
    result[code]={name:row.name,coordinate:row.coordinate as Coordinate,candidates:row.candidates};
  }
  return result;
}
export function correctedScheduleStation(row:[string,string,number,number]):[string,string,number,number] {
  const match=records[row[0]];
  if(!match?.incorrectFeedCoordinate||row[1]!==match.name)return row;
  const [x,y]=match.incorrectFeedCoordinate;
  if(Math.abs(row[2]-x)>0.0001||Math.abs(row[3]-y)>0.0001)return row;
  return [row[0],row[1],...match.coordinate as Coordinate];
}
