import { expect, it } from "vitest";
import { resolveStation, stationCandidates, stationMatches, stationSearchHint } from "../lib/rail-station-search";
const south = { name: "广州南", code: "IZQ", pinyin: "guangzhounan" };
const west = { name: "广州新塘", code: "XWQ", pinyin: "guangzhouxintang" };
it.each(["gzn", "guangzhounan", "gznan", "GZN", "Guang Zhou Nan", "广州南", "izq"])("resolves Guangzhou South from %s", query => {
  expect(resolveStation([south, west], query)?.code).toBe("IZQ");
});
it("offers initials and mixed prefixes without choosing ambiguous stations", () => {
  const ganzhou = { name: "赣州南", code: "GZG", pinyin: "ganzhounan" };
  expect(stationCandidates([south, west], "gznan")).toEqual([south]);
  expect(stationCandidates([south, west], "Guang Zhou Nan")).toEqual([south]);
  expect(stationMatches(south, "gzh") ).toBe(true);
  expect(resolveStation([south, ganzhou], "gzn")).toBeUndefined();
  expect(resolveStation([south, ganzhou], "guangzhounan")).toEqual(south);
  expect(resolveStation([south], "gzhnan")).toBeUndefined();
  const guzhen = { name: "固镇南", code: "GZU", pinyin: "guzhennan" };
  expect(stationCandidates([south, guzhen], "gznan")).toEqual([south, guzhen]);
  expect(stationSearchHint([south, guzhen], "gznan")).toContain("广州南、固镇南");
});
it("retains official polyphonic spelling and distinct intercity stations", () => {
  const chongqing = { name: "重庆北", code: "CUW", pinyin: "chongqingbei" };
  expect(resolveStation([chongqing], "cqb")).toEqual(chongqing);
  const main = { name: "惠州北", code: "HUA", pinyin: "huizhoubei" };
  const local = { name: "惠州北（城际）", code: "KBA", pinyin: "huizhoubei" };
  expect(resolveStation([main, local], "hzb")).toBeUndefined();
  expect(resolveStation([main, local], "惠州北（城际）")).toEqual(local);
});
