import { expect, it } from "vitest";
import { passengerOperatorCompany, referencedPassengerOperator } from "../lib/nonbureau-operator";

it("distinguishes the official MTR service from other Hong Kong trains and switches on the timetable date", () => {
  const outbound = { trainNo: "12000G562400", code: "G5624", date: "2026-12-18", from: "香港西九龙", to: "深圳北" };
  expect(referencedPassengerOperator(outbound)).toBe("港铁");
  expect(referencedPassengerOperator({ ...outbound, code: "G5612" })).toBeUndefined();
  expect(referencedPassengerOperator({ ...outbound, date: "2026-10-10", code: "G5612" })).toBe("港铁");
  expect(referencedPassengerOperator({ ...outbound, code: "G5633", from: "深圳北", to: "香港西九龙" })).toBe("港铁");
  expect(referencedPassengerOperator({ ...outbound, code: "G5643", from: "光明城", to: "香港西九龙" })).toBeUndefined();
  expect(referencedPassengerOperator({ ...outbound, code: "G6588", to: "广州南" })).toBeUndefined();
  expect(referencedPassengerOperator({ ...outbound, to: "北京西" })).toBeUndefined();
  expect(referencedPassengerOperator({ ...outbound, from: "深圳北", to: "香港西九龙" })).toBeUndefined();
  expect(referencedPassengerOperator({ ...outbound, date: "2026-12-28", code: "T5685", from: "广州南", to: "香港西九龙" })).toBeUndefined();
  expect(referencedPassengerOperator({ ...outbound, code: "G6502" })).toBeUndefined();
  expect(referencedPassengerOperator({ ...outbound, from: "福田" })).toBeUndefined();
  expect(referencedPassengerOperator({ ...outbound, date: "2026-12-28" })).toBeUndefined();
  expect(referencedPassengerOperator({ ...outbound, date: "2026-12-28", code: "T5780" })).toBe("港铁");
  expect(referencedPassengerOperator({ ...outbound, date: "2026-12-28", code: "T5602" })).toBeUndefined();
});

it("uses exact snapshot identities and keeps alternating or unknown services out of exclusive groups", () => {
  expect(referencedPassengerOperator({ code: "V1396", trainNo: "5a000V139600", date: "2026-12-18", from: "温州", to: "太原" })).toBe("金温铁道");
  expect(referencedPassengerOperator({ code: "V1396", trainNo: "5a000V139601", date: "2026-12-18", from: "温州", to: "太原" })).toBeUndefined();
  expect(referencedPassengerOperator({ code: "V398", trainNo: "490000V39800", date: "2026-12-18", from: "威海", to: "西安" })).toBe("桃威铁路");
  expect(referencedPassengerOperator({ code: "V411", trainNo: "240000V41100", date: "2026-12-18", from: "北京丰台", to: "威海" })).toBeUndefined();
});

it("shows registered company names for established operator groups and none for unconfirmed ones", () => {
  expect(passengerOperatorCompany("广州地铁")).toBe("广东城际铁路运营有限公司");
  expect(passengerOperatorCompany("港铁")).toBe("香港铁路有限公司");
  expect(passengerOperatorCompany("金温铁道")).toBe("浙江金温铁道开发有限公司");
  expect(passengerOperatorCompany("桃威铁路")).toBe("威海桃威铁路有限公司");
  expect(passengerOperatorCompany("all")).toBeUndefined();
  expect(passengerOperatorCompany("unknown")).toBeUndefined();
  expect(passengerOperatorCompany("虚构局")).toBeUndefined();
  expect(passengerOperatorCompany(undefined)).toBeUndefined();
});

const regularBureaus = "哈尔滨 沈阳 北京 太原 呼和浩特 郑州 武汉 西安 济南 上海 南昌 广州 南宁 成都 昆明 兰州 乌鲁木齐".split(" ");
it.each(regularBureaus)("displays the registered company name for %s局", (name) => {
  expect(passengerOperatorCompany(name + "局")).toBe("中国铁路" + name + "局集团有限公司");
});
it("uses the official Qinghai–Tibet Group name without 局", () => {
  expect(passengerOperatorCompany("青藏局")).toBe("中国铁路青藏集团有限公司");
});

it("uses the 11 October orange-dot schedule and its exact new Guangzhou identities only through 27 December", () => {
  const fixtures = [
    ["G6584", "6x000G658408", "香港西九龙", "广州南"],
    ["G6586", "6x000G65860D", "香港西九龙", "广州南"],
    ["G6587", "6c000G658708", "广州南", "香港西九龙"],
    ["G6588", "6x000G65880G", "香港西九龙", "广州南"],
  ] as const;
  for (const [code, trainNo, from, to] of fixtures) {
    const train = { code, trainNo, from, to, date: "2026-12-23" };
    expect(referencedPassengerOperator(train)).toBe("港铁");
    expect(referencedPassengerOperator({ ...train, date: "2026-12-27" })).toBe("港铁");
    expect(referencedPassengerOperator({ ...train, date: "2026-12-28" })).toBeUndefined();
    expect(referencedPassengerOperator({ ...train, trainNo: "incorrect" })).toBeUndefined();
    expect(referencedPassengerOperator({ ...train, from: to, to: from })).toBeUndefined();
  }
  for (const code of ["G5612", "G5614", "G5618", "G5658", "G5857", "G6582", "G6583"]) {
    const terminal = code.startsWith("G58") ? "福田" : code.startsWith("G65") ? "广州南" : "深圳北";
    const even = Number(code.at(-1)) % 2 === 0;
    expect(referencedPassengerOperator({
      code, trainNo: "candidate", date: "2026-12-23",
      from: even ? "香港西九龙" : terminal, to: even ? terminal : "香港西九龙",
    })).toBeUndefined();
  }
});
