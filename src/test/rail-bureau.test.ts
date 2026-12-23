import {expect,it} from "vitest";
import {bureauFromOperator, buildBureauIndex, buildBureauReferences, bureauKey, isGuangdongIntercity, resolveNationalRailOperator, OFFICIAL_BUREAU_ENDPOINT} from "../lib/rail-bureau";
const now=Date.parse("2026-12-23T08:00:00Z");
const trip={date:"2026-12-23",code:"S4776",trainNo:"6t000S477602",guangdongIntercity:true};
function evidence(overrides: Record<string, unknown> = {}) {
 return {...trip,bureau:"广州局",rawBureau:"广州",queryDate:trip.date,observedAt:now-1000,source:"12306",endpoint:OFFICIAL_BUREAU_ENDPOINT,...overrides};
}
it("accepts explicit official operating company names and rejects depot/route guesses",()=>{
 expect(bureauFromOperator("上海局 · 上海客运段")).toBe("上海局");
 expect(bureauFromOperator("中国铁路广州局集团有限公司")).toBe("广州局");
 expect(bureauFromOperator("广东城际铁路运营有限公司")).toBe("广州地铁");
 expect(bureauFromOperator("香港铁路有限公司")).toBe("港铁");
 expect(bureauFromOperator("青藏公司")).toBe("青藏局");
 expect(bureauFromOperator("上海客运段")).toBeNull();
});
it("legacy, wrong-date, mismatched raw and source/endpoint missing cannot establish dated assignment",()=>{
 const good=evidence();
 const index=buildBureauIndex([good,{...good,date:"2026-12-22",queryDate:"2026-12-22"},{...good,trainNo:"6t000S477605"}],now);
 expect(index.get(bureauKey(trip))?.bureau).toBe("广州局");
 expect(index.size).toBe(3);
 for(const bad of [{...trip,bureau:"广州局"},evidence({queryDate:"2026-12-22"}),evidence({rawBureau:"上海"}),evidence({source:"unknown"}),evidence({endpoint:"https://example.com"}),evidence({observedAt:now+1})]) expect(buildBureauIndex([bad],now).size).toBe(0);
 expect(buildBureauIndex([good,evidence({bureau:"上海局",rawBureau:"上海"})],now).size).toBe(0);
});
it("S4776 dated assignment cannot be inherited from an older four-field cache",()=>{
 const old=buildBureauReferences([["S4776","6t000S477602","广州局",now-86400000]]);
 const r=resolveNationalRailOperator(trip,new Map(),old);
 expect(r).toMatchObject({operator:"广州地铁",operatorEvidence:"independent-schedule",historical:"广州局",historicalObservedAt:now-86400000});
 expect(r.official).toBeUndefined();
 const non=resolveNationalRailOperator({...trip,guangdongIntercity:false},new Map(),old);
 expect(non.operator).toBeUndefined();
 expect(non.historical).toBe("广州局");
 const proof=buildBureauIndex([evidence({bureau:"上海局",rawBureau:"上海"})],now);
 expect(resolveNationalRailOperator(trip,proof,old)).toMatchObject({operator:"广州地铁",official:"上海局",officialQueryDate:trip.date});
 expect(resolveNationalRailOperator({...trip,guangdongIntercity:false},proof,old,true)).toMatchObject({operator:"港铁",official:"上海局",operatorEvidence:"independent-schedule"});
});
it("distinguishes same-name national rail and intercity station codes",()=>{
 const route=["惠州北","云山","佛山西","肇庆"];
 expect(isGuangdongIntercity("S4776",route,["KBA","KZQ","FXA","ZQA"])).toBe(true);
 expect(isGuangdongIntercity("S4776",route,["HUA","KZQ","FOQ","ZVQ"])).toBe(false);
 expect(isGuangdongIntercity("G6502",route,["KBA","KZQ","FXA","ZQA"])).toBe(false);
 expect(isGuangdongIntercity("S4776",route,["KBA","KZQ"])).toBe(false);
});
