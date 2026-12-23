import { nationalPathPoints, parseNationalTimetable } from "./rail-national";
import type { NationalTimetable, NationalStation } from "./rail-national";
import { coordinateAt, distanceKm } from "./train-position";
import { railApiUrl } from "./rail-api";
import type { Coordinate, JourneyPosition, RailwayMapData, RailwayRoute, TrainJourney } from "./train-position";
const normalizeName=(name:string)=>name.normalize("NFKC").replace(/\s+/g,"");
const validCoordinate=(lon:number,lat:number)=>Number.isFinite(lon)&&Number.isFinite(lat)&&lon>=65&&lon<=145&&lat>=10&&lat<=58;
const stationPoint=(station:NationalStation|undefined):Coordinate|null=>station&&validCoordinate(station[2],station[3])?[station[2],station[3]]:null;
function sameStation(station:NationalStation|undefined,stop:TrainJourney["stops"][number]){
 return Boolean(station&&stop.telecode&&station[0]===stop.telecode&&normalizeName(station[1])===normalizeName(stop.station));
}
export function nationalJourneyStations(data:NationalTimetable,journey:TrainJourney):(Coordinate|null)[]{
 return journey.stops.map(stop=>{const matched=data.stations.filter(station=>sameStation(station,stop));return matched.length===1?stationPoint(matched[0]):null;});
}
function routeLeg(points:Coordinate[],from:Coordinate,to:Coordinate,data:NationalTimetable,id:number):RailwayRoute|null{
 if(points.length<2||distanceKm(points[0],from)>1.5||distanceKm(points.at(-1)!,to)>1.5||!points.every(([x,y])=>validCoordinate(x,y)))return null;
 const distances=[0];for(let i=1;i<points.length;i++)distances.push(distances[i-1]+distanceKm(points[i-1],points[i]));
 const lengthKm=distances.at(-1)!;if(!Number.isFinite(lengthKm)||lengthKm<=0)return null;
 const provenance=data.pathProvenance?.[id];
 return {points,distances,stopDistances:[0,lengthKm],stops:[from,to],lengthKm,coordinateSystem:"WGS84",source:"national-cache",inferred:provenance?.source==="osm-inferred",lowConfidence:provenance?.confidence==="low",snapshotAt:data.feedDate,networkVersion:provenance?.networkVersion};
}
function continuousRoute(legs:(RailwayRoute|null)[],stations:(Coordinate|null)[]):RailwayRoute|null{
 if(legs.some(leg=>!leg)||stations.some(station=>!station)||!legs.length)return null;
 const points:Coordinate[]=[],distances:number[]=[],stopDistances=[0];let length=0;
 for(const leg of legs as RailwayRoute[]){
  const prev=points.at(-1),start=leg.points[0];
  if(prev&&(prev[0]!==start[0]||prev[1]!==start[1]))return null;
  for(let i=prev?1:0;i<leg.points.length;i++){points.push(leg.points[i]);distances.push(length+leg.distances[i]);}
  length+=leg.lengthKm;stopDistances.push(length);
 }
 return {points,distances,stopDistances,stops:stations as Coordinate[],lengthKm:length,coordinateSystem:"WGS84",source:"national-cache",inferred:legs.some(l=>l?.inferred),lowConfidence:legs.some(l=>l?.lowConfidence),snapshotAt:legs[0]?.snapshotAt,networkVersion:legs[0]?.networkVersion};
}
export function nationalJourneyRailway(data:NationalTimetable,journey:TrainJourney):RailwayMapData|null{
 const day=data.days.findIndex(row=>row[0]===journey.date);
 if(day<0||data.days.filter(row=>row[0]===journey.date).length!==1||journey.stops.length<2||!journey.trainNo)return null;
 const midnight=Date.parse(journey.date+"T00:00:00+08:00");
 const candidates=data.trains.filter(([code,mask,stops,,trainNo])=>code===journey.train&&Boolean(mask&(1<<day))&&trainNo===journey.trainNo&&stops.length===journey.stops.length&&stops.every(([index,a,b],i)=>sameStation(data.stations[index],journey.stops[i])&&midnight+a*1000===journey.stops[i].arrivalAt&&midnight+b*1000===journey.stops[i].departureAt));
 if(candidates.length!==1)return null;
 const trip=candidates[0],stations=trip[2].map(([id])=>stationPoint(data.stations[id]));
 const legs=stations.slice(0,-1).map((from,index)=>{const to=stations[index+1],id=trip[3][index],points=nationalPathPoints(data,id);return from&&to&&points?routeLeg(points,from,to,data,id):null;});
 const route=continuousRoute(legs,stations),available=legs.filter(Boolean).length;
 return {route,stations,legs,coordinateSystem:"WGS84",warning:route?null:`同一始发日全国运行图已核对全站序：已提供 ${available}/${legs.length} 个铁路区间；缺失区间不显示列车位置，不连接断点。位置为时刻表推定，非实时GPS。`};
}
export function nationalLegPoint(map:RailwayMapData,position:JourneyPosition):Coordinate|null{
 if(position.currentIndex!==null)return map.stations[position.currentIndex]??null;
 if(position.previousIndex===null||position.nextIndex!==position.previousIndex+1)return null;
 const progress=Math.max(0,Math.min(1,position.progress)),leg=map.legs?.[position.previousIndex];
 if(leg)return coordinateAt(leg,leg.lengthKm*progress);
 if(map.route&&map.legs===undefined){const a=map.route.stopDistances[position.previousIndex],b=map.route.stopDistances[position.nextIndex];if(Number.isFinite(a)&&Number.isFinite(b)&&b>a)return coordinateAt(map.route,a+(b-a)*progress);}
 return null;
}
export function positionEndpoint(path:"rail-national"|"rail-bureaus"):string{return railApiUrl(new URLSearchParams()).replace(/\/api\/rail\?.*$/,"/api/"+path);}
let current:{until:number;data:NationalTimetable}|null=null,pending:Promise<NationalTimetable>|null=null;
export async function loadNationalPositionData():Promise<NationalTimetable>{
 if(current&&current.until>Date.now())return current.data;if(pending)return pending;
 pending=(async()=>{const response=await fetch(positionEndpoint("rail-national"),{signal:AbortSignal.timeout(35000)});if(!response.ok)throw Error("全国时刻表暂不可用");const data=parseNationalTimetable(await response.json());current={until:Date.now()+60000,data};return data;})();
 try{return await pending;}finally{pending=null;}
}
