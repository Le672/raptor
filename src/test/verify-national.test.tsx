import {test,expect,vi} from "vitest";
import {act,render} from "@testing-library/react";
import NationalRail from "../components/NationalRail";
vi.mock("../components/NationalRailMap",()=>({NationalRailMap:()=>null}));
vi.mock("../hooks/useNationalRailDetail",()=>({useNationalRailDetail:()=>({equipment:{}})}));
const calls=vi.hoisted(()=>vi.fn(async()=>({operator:"上海局"})));
vi.mock("../lib/rail-equipment",()=>({getOfficialEquipment:calls}));
test("national view resolves identity without any clicks and updates filter",async()=>{
 vi.useFakeTimers();vi.setSystemTime(new Date("2026-12-12T12:00:00+08:00"));
 const date="2026-12-12",trainNo="24000000G10A";
 const schedule={schema:1,days:[[date,1,1]],feedDate:date,feedUrl:"https://github.com/wensimehrp/chinese-railway-gtfs/releases/tag/gtfs-2026-12-12",stations:[["AAA","北京南",116,40],["BBB","上海虹桥",121,31]],paths:[],trains:[["G1",1,[[0,20000,20000],[1,60000,60000]],[],trainNo]]};
 vi.stubGlobal("fetch", async (url:string)=>Response.json(url==="/api/rail-national"?schedule:{source:"12306",rows:calls.mock.calls.length?[{date,code:"G1",trainNo,bureau:"上海局"}]:[]}));
 const view=render(<NationalRail onPosition={vi.fn()}/>);
 try {
 await act(async()=>{await vi.advanceTimersByTimeAsync(0)});
 await act(async()=>{await vi.advanceTimersByTimeAsync(15000)});
 expect(calls).toHaveBeenCalledExactlyOnceWith("G1",date);
 expect(view.getByText(/已确认 1\/1/)).toBeTruthy();
 expect(view.getByRole("option",{name:/上海局/})).toBeTruthy();
 }finally{view.unmount();vi.useRealTimers();vi.unstubAllGlobals()}
});