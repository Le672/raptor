import {describe,it,expect} from "vitest";
import registry from "../data/rail-station-identity-overrides.json";
import { correctedGraphStationIndex, correctedScheduleStation, stationIdentityCoordinate } from "../lib/rail-station-identity";
describe("verified station identity",()=>{
 it("replaces exactly the known incorrect subway position",()=>{
  expect(correctedScheduleStation(["SOP","顺义",116.65118,40.12886])).toEqual(["SOP","顺义",116.6394446,40.1249003]);
  expect(correctedScheduleStation(["SOP","顺义西",116.65118,40.12886])).toEqual(["SOP","顺义西",116.65118,40.12886]);
 });
 it("does not select a remote same-name facility or reuse graph node ids on a later graph",()=>{
  const row=registry.records.XDB;
  const old={XDB:{name:row.name,coordinate:row.previousGraphCoordinate as [number,number],candidates:row.previousCandidates}, ABC:{name:"甲",coordinate:[100,30] as [number,number],candidates:[1]}};
  expect(correctedGraphStationIndex(old,"future",registry.graphSha256)).toBe(old);
  const result=correctedGraphStationIndex(old,registry.graphVersion,registry.graphSha256);
  expect(result.XDB.coordinate).toEqual(row.coordinate);
  expect(result.XDB.candidates).toEqual(row.candidates);
  expect(result.ABC).toBe(old.ABC);
  expect(old.XDB.coordinate).toEqual(row.previousGraphCoordinate);
  expect(stationIdentityCoordinate("XDB","向阳")).toEqual(row.coordinate);
  expect(stationIdentityCoordinate("XDB","向阳镇")).toBeNull();
 });
});
