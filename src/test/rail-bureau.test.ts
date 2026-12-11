import {expect,it} from "vitest";
import {bureauFromOperator, buildBureauIndex, bureauKey} from "../lib/rail-bureau";
it("reads actual official bureau names, never infers from a station, depot or train number",()=>{
 expect(bureauFromOperator("上海局 · 上海客运段")).toBe("上海局");
 expect(bureauFromOperator("中国铁路广州局集团有限公司")).toBe("广州局");
 expect(bureauFromOperator("北京南 · 上海虹桥")).toBeNull();
 expect(bureauFromOperator("上海客运段")).toBeNull();
});
it("keeps route and operating date distinct and drops contradictory records",()=>{
 const row={date:"2026-12-11",code:"G1",trainNo:"24000000G10A",bureau:"上海局"};
 const other={...row,date:"2026-12-10",bureau:"北京局"};
 const index=buildBureauIndex([row,row,other,{...row,trainNo:"24000000G10B",bureau:"广州局"}]);
 expect(index.get(bureauKey(row))).toBe("上海局");
 expect(index.get(bureauKey(other))).toBe("北京局");
 expect(buildBureauIndex([row,{...row,bureau:"北京局"}]).get(bureauKey(row))).toBeUndefined();
});
