import {describe,it,expect} from "vitest";
import {correctedScheduleStation,stationIdentityCoordinate} from "../lib/rail-station-identity";
import {verifiedStationCoordinates,supplementStationCoordinates} from "../lib/rail-station-coordinates";
import {resolveCityPoint} from "../lib/city-transit";
import type {TrainJourney} from "../lib/train-position";
import {wgs84togcj02} from "coordtransform";
const current:[number,number]=[110.2624679,21.4008526];
const row:[string,string,number,number]=["SXZ","遂溪",110.26247,21.40085];
const journey:TrainJourney={train:"V1",date:"2026-12-24",codes:["V1"],model:null,owner:null,checkedAt:0,stops:[{station:"遂溪",telecode:"SXZ",trainCode:"V1",arrival:"",departure:"",arrivalAt:0,departureAt:0,day:0}]};
describe("precise Suixi station catalogue",()=>{
 it("keeps the correct live timetable and corrects both independent journey coordinate fallbacks",async()=>{
   expect(stationIdentityCoordinate("SXZ","遂溪")).toEqual(current);
   expect(stationIdentityCoordinate("SXZ","遂溪南")).toBeNull();
   expect(correctedScheduleStation(row)).toBe(row);
   expect(await verifiedStationCoordinates(journey)).toEqual([current]);
   expect(await supplementStationCoordinates(journey,[null])).toEqual([wgs84togcj02(...current)]);
 });
 it("uses the real existing station for ground transfers even on an old dictionary; leaves unrelated codes alone",()=>{
   const stale={SXZ:{name:"遂溪",coordinate:[110.2371545,21.3334454]},OTHER:{name:"另站",coordinate:[120,30]}};
   expect(resolveCityPoint({code:"SXZ",name:"遂溪",pinyin:""},[],stale)).toEqual({lon:current[0],lat:current[1]});
   expect(resolveCityPoint({code:"SXZ",name:"遂溪南",pinyin:""},[],stale)).toBeNull();
   expect(resolveCityPoint({code:"SXZ",name:"遂溪",officialName:"遂溪南",pinyin:""},[],stale)).toBeNull();
   expect(resolveCityPoint({code:"OTHER",name:"另站",pinyin:""},[],stale)).toEqual({lon:120,lat:30});
 });
});

describe("precise Jixi Donghai station catalogue",()=>{
 it("uses exact 12306 DHB rather than the unrelated R1 station in Quanzhou without changing scheduled coordinates",async()=>{
  const point:[number,number]=[131.3072726,45.2883303];
  const scheduled:[string,string,number,number]=["DHB","东海",131.30727,45.28833];
  const trip={...journey,stops:[{...journey.stops[0],station:"东海",telecode:"DHB"}]};
  expect(stationIdentityCoordinate("DHB","东海")).toEqual(point);
  expect(correctedScheduleStation(scheduled)).toBe(scheduled);
  expect(await verifiedStationCoordinates(trip)).toEqual([point]);
  expect(resolveCityPoint({code:"DHB",name:"东海",pinyin:""},[],{DHB:{name:"东海",coordinate:[118.6724576,24.8627251]}})).toEqual({lon:point[0],lat:point[1]});
 });
});
