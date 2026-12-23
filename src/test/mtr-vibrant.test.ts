import { describe, expect, it } from "vitest";
import { applyMtrLivery, mtrLiveryModel, MTR_MODEL } from "../lib/mtr-vibrant";
import { matchRailGoModel } from "../lib/railgo";

const context = { date: "2026-09-30", fromCode: "IOQ", toCode: "XJA" };
const train = (code: string, trainsetModel: string | null = "CRH380A", trainsetOwner: string | null = null) => ({ code, trainsetModel, trainsetOwner, departure: "14:23" });

describe("MTR Vibrant Express identification", () => {
  it("selects only published orange-dot services on each timetable revision", () => {
    const range = (a: number, b: number) => Array.from({length: b-a+1}, (_, i) => a+i);
    const groups = [
      {date:"2026-10-11", end:"2026-12-27", prefix:"G", futian:[...range(5805,5832),...range(5858,5862)], shenzhen:range(5620,5655), guangzhou:[6581,6584,6586,6587,6588], count:74},
      {date:"2026-12-28", end:"2027-01-02", prefix:"T", futian:[...range(5703,5730),...range(5755,5760)], shenzhen:range(5776,5811), guangzhou:[5681,5682,5683,5684,5686,5687,5688], count:77}
    ];
    for (const edition of groups) {
      expect(edition.futian.length + edition.shenzhen.length + edition.guangzhou.length).toBe(edition.count);
      for (const [numbers, terminal] of [[edition.futian,"NZQ"],[edition.shenzhen,"IOQ"],[edition.guangzhou,"IZQ"]] as const) {
        for (const number of numbers) for (const date of [edition.date,edition.end]) {
          const code=edition.prefix+number, [fromCode,toCode]=number%2?[terminal,"XJA"]:["XJA",terminal];
          expect(mtrLiveryModel(train(code),{date,fromCode,toCode}),code+"/"+date).toBe(MTR_MODEL);
        }
      }
    }
  });
  it("does not use stale G codes across timetable changes or future T codes before they start", () => {
    for (const [code, date, fromCode,toCode] of [
      ["G5857","2026-12-23","NZQ","XJA"], ["G6582","2026-12-23","XJA","IZQ"], ["G6583","2026-12-23","IZQ","XJA"],
      ["G5621","2026-12-28","IOQ","XJA"], ["T5777","2026-12-27","IOQ","XJA"], ["G5621","2026-12-32","IOQ","XJA"]
    ]) expect(mtrLiveryModel(train(code),{date,fromCode,toCode}),code+"/"+date).toBe("CRH380A");
  });

  it("keeps unmarked, historical, reversed and unrelated services unchanged", () => {
    for (const code of ["G6585", "G5679", "G5680", "G5865", "G5866", "G5603", "G2949", "G5833"]) {
      expect(mtrLiveryModel(train(code), context)).toBe("CRH380A");
    }
    for (const patch of [{date:"2026-06-30"}, {date:"bad"}, {fromCode:"XJA",toCode:"IOQ"}, {fromCode:"VNP"}, {fromCode:"IOQ",toCode:"IOQ"}]) {
      expect(mtrLiveryModel(train("G5621"), { ...context, ...patch })).toBe("CRH380A");
    }
    expect(mtrLiveryModel(train("G5821"), context)).toBe("CRH380A");
  });

  it("uses confirmed operator evidence beyond the snapshot and preserves explicit coupling", () => {
    for (const owner of ["港铁公司", "港鐵公司", "MTR", "MTR Corporation Limited", "石岗车厂"]) {
      expect(mtrLiveryModel(train("G9999", "CRH380A", owner), {date:"2026-06-30"})).toBe(MTR_MODEL);
    }
    expect(mtrLiveryModel(train("G5621", "CRH380A 重联", "港铁公司"), context)).toBe(MTR_MODEL + " 重联");
  });

  it("respects live replacement models, non-MTR owners and conflicting evidence", () => {
    expect(mtrLiveryModel(train("G5621", "CRH3C"), context)).toBe("CRH3C");
    expect(mtrLiveryModel(train("G5621", "CRH380A", "广州动车段"), context)).toBe("CRH380A");
    const result = {...context,trains:[train("G5621")]};
    const row = {number:"G5621",fromStationTelecode:"IOQ",toStationTelecode:"XJA",fromDepart:"14:23",rundays:["20260930"],car:"CRH380A",carOwner:"港铁公司"};
    expect(matchRailGoModel(result,[row],"now").trains[0].trainsetModel).toBe(MTR_MODEL);
    expect(matchRailGoModel(result,[row,{...row,car:"CRH3C"}],"now").trains[0].trainsetModel).toBe("CRH380A");
    expect(matchRailGoModel(result,[row,{...row,carOwner:"广州动车段"}],"now").trains[0].trainsetModel).toBe("CRH380A");
    expect(matchRailGoModel(result,[{...row,car:"",carOwner:"广州动车段"}],"now").trains[0].trainsetModel).toBe("CRH380A");
    expect(matchRailGoModel(result,[{...row,car:"",carOwner:""}],"now").trains[0].trainsetModel).toBe(MTR_MODEL);
  });

  it("fills only confirmed returned services and retains result metadata", () => {
    const result = {...context,checkedAt:"12306",trains:[train("G5621",null),train("G5603",null)]};
    expect(applyMtrLivery(result)).toMatchObject({checkedAt:"12306",trains:[{trainsetModel:MTR_MODEL},{trainsetModel:null}]});
    expect(applyMtrLivery({...context,trains:[train("G5603")]}).trains[0].trainsetModel).toBe("CRH380A");
  });
});
