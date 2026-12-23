import { afterEach, describe, expect, it, vi } from "vitest";
import type { PortalDatabase } from "../../functions/_utils/db";
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); vi.doUnmock("../../functions/_utils/rail-bureau-snapshot"); });
describe("official bureau provenance", () => {
  it("separates exact dated evidence from every undated cache and legacy D1 record", async () => {
    vi.resetModules(); vi.useFakeTimers({ toFake: ["Date"] });
    const now = Date.parse("2026-12-23T08:00:00Z"); vi.setSystemTime(now);
    const prepare = vi.fn(() => { throw new Error("Legacy data must not be read or changed"); });
    const DB = { prepare } as unknown as PortalDatabase;
    const endpoint="https://kyfw.12306.cn/wxxcx/wechat/bigScreen/queryTrainBureau";
    const dated=["G1","24000000G10A","北京局",now-2000,{queryDate:"2026-12-22",rawBureau:"北京",source:"12306",endpoint,bureauCode:"P"}];
    const legacy=["S4776","6t000S477602","广州局",now-2000];
    const archived=["G2","24000000G20B","上海局",now-2000];
    const upstream=vi.fn().mockResolvedValue(Response.json({schema:1,generatedAt:now-1000,eligible:3,rows:[dated,legacy],archivedRows:[archived]}));
    vi.stubGlobal("fetch",upstream);
    const {onRequestGet}=await import("../../functions/api/rail-bureaus");
    const response=await onRequestGet({env:{DB}}), result=await response.json();
    expect(result.rows).toEqual([expect.objectContaining({date:"2026-12-22",queryDate:"2026-12-22",code:"G1",trainNo:"24000000G10A",bureau:"北京局",source:"12306",endpoint})]);
    expect(result.snapshot.confirmed).toBe(1);
    expect(result.snapshot.references).toEqual(expect.arrayContaining([["S4776","6t000S477602","广州局",now-2000,"legacy"],["G2","24000000G20B","上海局",now-2000,"legacy"]]));
    expect(result.snapshot.confirmedByDate).toEqual({"2026-12-22":1});
    expect(prepare).not.toHaveBeenCalled();
  });
});

it("cold origin fallback containing old-cache rows never makes them official, including archives",async()=>{
 vi.resetModules();vi.useFakeTimers({toFake:["Date"]});const now=Date.parse("2026-12-23T08:00:00Z");vi.setSystemTime(now);
 const old={schema:1,generatedAt:now-1000,eligible:2,rows:[["S4776","6t000S477602","广州局",now-2000]],archivedRows:[["G1","24000000G10A","上海局",now-3000]]};
 vi.doMock("../../functions/_utils/rail-bureau-snapshot",()=>({bundledBureauSnapshot:JSON.stringify(old)}));
 vi.stubGlobal("fetch",vi.fn().mockRejectedValue(Error("origin unavailable")));
 const {onRequestGet}=await import("../../functions/api/rail-bureaus");
 const result=await (await onRequestGet({env:{}})).json();
 expect(result.rows).toEqual([]);
 expect(result.snapshot.confirmed).toBe(0);
 expect(result.snapshot.references).toEqual(expect.arrayContaining([["S4776","6t000S477602","广州局",now-2000,"legacy"],["G1","24000000G10A","上海局",now-3000,"legacy"]]));
});

it("expired snapshot remains a regular identity reference without promoting a stale proof",async()=>{
 vi.resetModules();vi.useFakeTimers({toFake:["Date"]});const now=Date.parse("2026-12-23T08:00:00Z");vi.setSystemTime(now);
 const oldAt=now-42*86400000,endpoint="https://kyfw.12306.cn/wxxcx/wechat/bigScreen/queryTrainBureau";
 const old={schema:1,generatedAt:oldAt,eligible:3,rows:[],legacyAuditRows:[["G1","24000000G10A","北京局",oldAt]],datedRows:[["G2","24000000G20B","上海局",oldAt,{queryDate:"2026-11-11",rawBureau:"上海",source:"12306",endpoint}]],datedConflicts:[]};
 vi.stubGlobal("fetch",vi.fn().mockResolvedValue(Response.json(old)));
 const {onRequestGet}=await import("../../functions/api/rail-bureaus");
 const result=await(await onRequestGet({env:{}})).json();
 expect(result.rows).toEqual([]);
 expect(result.snapshot.references).toEqual(expect.arrayContaining([["G1","24000000G10A","北京局",oldAt,"legacy"],["G2","24000000G20B","上海局",oldAt,"dated","2026-11-11"]]));
});
