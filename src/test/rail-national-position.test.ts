import {describe,expect,it,vi} from "vitest";
import fixture from "./fixtures/c4756-position.json";
import {parseNationalTimetable} from "../lib/rail-national";
import {nationalJourneyRailway,nationalLegPoint} from "../lib/rail-national-position";
import {matchGpsJourneyLeg,railwayToWgs84} from "../lib/rail-gps";
import {coordinateAt,locateJourney,type TrainJourney} from "../lib/train-position";
const data=parseNationalTimetable(fixture), trip=data.trains[0],date="2026-12-23",midnight=Date.parse(date+"T00:00:00+08:00");
function journey():TrainJourney{return {train:trip[0],trainNo:trip[4],date,codes:[trip[0]],model:null,owner:null,checkedAt:midnight,source:"12306",stops:trip[2].map(([idx,a,b])=>({station:data.stations[idx][1],telecode:data.stations[idx][0],trainCode:trip[0],arrival:"",departure:"",arrivalAt:midnight+a*1000,departureAt:midnight+b*1000,day:0}))};}
describe("real C4756 exact date and ordered stop network",()=>{
 it("stopped at Xiaojinkou 15:58, moving toward Yunshan 16:02, 23 of 24 legs, no marker on missing first segment",()=>{
 const x=journey(),map=nationalJourneyRailway(data,x)!;
 expect(map.legs?.filter(Boolean)).toHaveLength(23);expect(map.legs?.[0]).toBeNull();
 expect(map.stations[1]).toEqual([114.41321,23.15435]);expect(map.stations[2]).toEqual([114.41254,23.11269]);
 const stop=locateJourney(x,Date.parse(date+"T15:58:00+08:00"));expect(stop.phase).toBe("stopped");expect(stop.nextIndex).toBe(2);expect(nationalLegPoint(map,stop)).toEqual(map.stations[1]);
 const now=Date.parse(date+"T16:02:00+08:00"),run=locateJourney(x,now),point=nationalLegPoint(map,run)!;
 expect(point[0]).toBeGreaterThan(114.39);expect(point[0]).toBeLessThan(114.44);expect(point[1]).toBeGreaterThan(23.10);expect(point[1]).toBeLessThan(23.17);
 const leg=railwayToWgs84(map.legs![1]!);const [longitude,latitude]=coordinateAt(leg,leg.lengthKm/2);
 expect(matchGpsJourneyLeg(x,leg,run,{longitude,latitude,accuracy:20,timestamp:now,speed:20,heading:null},now)?.position?.nextIndex).toBe(2);
 expect(nationalLegPoint(map,locateJourney(x,Date.parse(date+"T15:54:00+08:00")))).toBeNull();
 });
 it("rejects wrong date, trainno, same-name different station code, reordered stations, duplicate identity",()=>{
 const x=journey();expect(nationalJourneyRailway(data,{...x,date:"2026-12-26"})).toBeNull();expect(nationalJourneyRailway(data,{...x,trainNo:"wrong"})).toBeNull();expect(nationalJourneyRailway(data,{...x,trainNo:undefined})).toBeNull();
 const y=structuredClone(x);y.stops[2].telecode="ZZZ";expect(nationalJourneyRailway(data,y)).toBeNull();
 const z=structuredClone(x);[z.stops[1],z.stops[2]]=[z.stops[2],z.stops[1]];expect(nationalJourneyRailway(data,z)).toBeNull();
 expect(nationalJourneyRailway({...data,trains:[...data.trains,...data.trains]},x)).toBeNull();
 });
 it("rejects off-region path; never replaces it with a straight line",()=>{
 const x=journey(),wrong=structuredClone(data);wrong.paths[0]=[[1165000,401000],[1166000,402000]];
 const map=nationalJourneyRailway(wrong,x)!;expect(map.legs?.[1]).toBeNull();expect(nationalLegPoint(map,locateJourney(x,Date.parse(date+"T16:02:00+08:00")))).toBeNull();
 });
 it("uses actual data via only first-party API",async()=>{
 vi.resetModules();const fn=vi.fn().mockImplementation(async(url:string)=>{if(url!=="/api/rail-national")throw Error(url);return Response.json(fixture)});vi.stubGlobal("fetch",fn);
 try{const {loadRailway}=await import("../lib/rail-position-data");expect((await loadRailway(journey())).legs?.filter(Boolean)).toHaveLength(23);expect(fn).toHaveBeenCalledTimes(1);}finally{vi.unstubAllGlobals();}
 });
});
