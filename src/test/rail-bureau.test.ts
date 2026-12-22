import {expect,it} from "vitest";
import {bureauFromOperator, buildBureauIndex, bureauKey, isGuangdongIntercity, displayRailOperator, resolveNationalRailOperator} from "../lib/rail-bureau";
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

it("separates Guangdong's municipal intercity services from Guangzhou Railway Group", () => {
 const route = ["肇庆", "佛山西", "番禺", "惠州北"];
 expect(displayRailOperator("广州局", isGuangdongIntercity("C4731", route))).toBe("广州地铁");
 expect(displayRailOperator(undefined, isGuangdongIntercity("S4814", ["深圳机场", "新塘南", "白云机场北"]))).toBe("广州地铁");
 expect(displayRailOperator("广州局", isGuangdongIntercity("C7515", ["番禺", "沥林北", "惠州北"]))).toBe("广州地铁");
 expect(displayRailOperator("广州局", isGuangdongIntercity("C7515", ["广州南", "珠海"]))).toBe("广州局");
 expect(displayRailOperator("广州局", isGuangdongIntercity("S47", route))).toBe("广州局");
 expect(displayRailOperator("广州局", isGuangdongIntercity("G6502", route))).toBe("广州局");
 expect(displayRailOperator("广州局", isGuangdongIntercity("C4701", ["广州白云", "长沙"]))).toBe("广州局");
 expect(displayRailOperator("上海局", true)).toBe("上海局");
 expect(bureauFromOperator("广东城际铁路运营有限公司")).toBe("广州地铁");
});

it("groups documented Guangdong Intercity under Guangzhou Metro without replacing the 12306 bureau", () => {
 const trip = {date:"2026-12-18", code:"C4721", trainNo:"6C0000C47211", guangdongIntercity:true};
 const daily = new Map([[bureauKey(trip), "广州局"]]);
 expect(resolveNationalRailOperator(trip, daily, new Map())).toEqual({official:"广州局", operator:"广州地铁"});
 expect(resolveNationalRailOperator(trip, new Map(), new Map())).toEqual({official:undefined, operator:"广州地铁"});
 expect(resolveNationalRailOperator({...trip, guangdongIntercity:false}, daily, new Map())).toEqual({official:"广州局", operator:"广州局"});
 expect(resolveNationalRailOperator({...trip, trainNo:"6C0000C47212",guangdongIntercity:false}, daily, new Map())).toEqual({official:undefined, operator:undefined});
});

it("recognizes the official 青藏公司 alias and preserves exact suffix-bearing train codes",()=>{
 expect(bureauFromOperator("青藏公司")).toBe("青藏局");
 const row={date:"2026-12-22",code:"G123A",trainNo:"2400000G123A",bureau:"青藏公司"};
 expect(buildBureauIndex([row]).get(bureauKey(row))).toBe("青藏局");
});
