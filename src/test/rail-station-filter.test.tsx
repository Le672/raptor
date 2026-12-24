import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import NationalRail from "../components/NationalRail";
import type { NationalStation, NationalTimetable, NationalTrain } from "../lib/rail-national";

vi.mock("../components/NationalRailMap", () => ({ NationalRailMap: ({ stations, trains }: {
  stations: NationalStation[]; trains: NationalTrain[];
}) => <><output data-testid="map-stations">{stations.map(([code]) => code).join(" ")}</output>
<output data-testid="map-trains">{trains.map(({ code }) => code).join(" ")}</output></> }));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const date = "2026-12-18", yesterday = "2026-12-17", todaySecond = 43200;
const fixture: NationalTimetable = {
  schema: 1, feedDate: date,
  feedUrl: "https://github.com/wensimehrp/chinese-railway-gtfs/releases/tag/gtfs-20261218-010000",
  days: [[yesterday, 1, 1], [date, 31, 31]],
  stations: [["VNP", "北京南", 116.37, 39.87], ["CUW", "重庆北", 106.55, 29.60], ["AAA", "无记录", 112, 31],
    ["QJN", "不是潜江", 113, 32], ["KHN", "花湖", 115, 30]],
  paths: [],
  trains: [
    ...Array.from({ length: 30 }, (_, i): NationalTimetable["trains"][number] => [
      `G${100 + i}`, 2, [[0, todaySecond - 120, todaySecond - 120], [4, todaySecond + 1800, todaySecond + 1800]], [],
    ]),
    ["V100", 1, [[2, 86300, 86300], [1, 90000, 90100], [1, 90200, 90200], [3, 173000, 173000]], []],
  ],
};

it("uses formal grades only for exact documented identities, not traffic or station names", async () => {
  const { railwayStationGrade, scheduledStationServiceCounts } = await import("../lib/rail-national-stations");
  expect(railwayStationGrade(fixture.stations[0])?.grade).toBe(0);
  expect(railwayStationGrade(fixture.stations[3])).toBeUndefined();
  expect(railwayStationGrade(["AAA", "北京南", 116, 39])).toBeUndefined();
  expect(railwayStationGrade(["FYX", "富裕", 124.45, 47.80])).toMatchObject({ grade: 3, reference: false });
  expect(railwayStationGrade(["FYX", "非富裕", 124.45, 47.80])).toBeUndefined();
  expect(railwayStationGrade(fixture.stations[1])).toMatchObject({ grade: 1, reference: false });
  expect(scheduledStationServiceCounts(fixture, date)).toEqual([30, 1, 0, 0, 30]);
});

it("filters only map station markers; searched hidden stations still appear when manually located", async () => {
  vi.spyOn(Date, "now").mockReturnValue(Date.parse(date + "T12:00:00+08:00"));
  vi.stubGlobal("fetch", vi.fn(async (path: string) => Response.json(path === "/api/rail-bureaus"
    ? { source: "12306", rows: [] } : fixture)));
  render(<NationalRail onPosition={() => {}} />);
  const filter = await screen.findByRole("combobox", { name: "车站标记" });
  expect(await screen.findByText("G100", { selector: "strong" })).toBeVisible();
  expect(filter).toHaveValue("daily30");
  expect(screen.getByTestId("map-stations")).toHaveTextContent(/^VNP KHN$/);
  expect(screen.getByTestId("map-trains")).toHaveTextContent(/G100/);
  expect(screen.getByRole("option", { name: /五等站.*0/ })).toBeDisabled();
  expect(screen.getByRole("option", { name: /站等未确认.*2/ })).toBeEnabled();
  expect(screen.getByText("站等覆盖 3 / 5 站")).toBeVisible();
  fireEvent.change(filter, { target: { value: "grade-unknown" } });
  expect(screen.getByTestId("map-stations")).toHaveTextContent(/^AAA QJN$/);
  fireEvent.change(filter, { target: { value: "grade-1" } });
  expect(screen.getByTestId("map-stations")).toHaveTextContent(/^CUW$/);
  fireEvent.change(filter, { target: { value: "hidden" } });
  expect(screen.getByTestId("map-stations")).toBeEmptyDOMElement();
  fireEvent.change(screen.getByRole("textbox", { name: "搜索车次或车站" }), { target: { value: "重庆北" } });
  fireEvent.click(screen.getByRole("button", { name: /^重庆北$/ }));
  expect(screen.getByTestId("map-stations")).toHaveTextContent(/^CUW$/);
  expect(screen.getByTestId("map-trains")).toHaveTextContent(/G100/);
  fireEvent.click(screen.getByRole("button", { name: "全国视图" }));
  expect(screen.getByTestId("map-stations")).toBeEmptyDOMElement();
});

 it("classifies exact preloaded station grades and documented statuses independently", async () => {
  const lib = await import("../lib/rail-national-stations");
  const stations: NationalStation[] = [["CXW","重庆西",106,29],["ICW","成都东",104,30],["WZE","万州北",108,30],["FXA","佛山西",113,23],["FOQ","佛山西",113,23],["XJA","香港西九龙",114,22],["AAA","重庆西",106,29],["WZE","不是万州北",108,30]];
  expect(lib.railwayStationGrade(stations[0])).toMatchObject({grade:0,reference:false});
  expect(lib.railwayStationGrade(stations[1])).toMatchObject({grade:0,reference:true});
  expect(lib.railwayStationGrade(stations[2])).toBeUndefined();
  const model=lib.stationDisplayModel({...fixture,stations,trains:[]}, date);
  expect(model.byMode.get("grade-status-undetermined-reference")?.map(s=>s[0])).toEqual(["WZE"]);
  expect(model.byMode.get("grade-status-guangdong-intercity-grade-unpublished")?.map(s=>s[0])).toEqual(["FXA"]);
  expect(model.byMode.get("grade-status-mtr-grade-unpublished")?.map(s=>s[0])).toEqual(["XJA"]);
  expect(model.byMode.get("grade-unknown")?.map(s=>s[1])).toEqual(["重庆西","不是万州北"]);
  expect(model.knownGradeCount + model.identifiedStatusCount + model.unknownGradeCount).toBe(stations.length);
  expect(model.knownGradeCount).toBe(3);
  expect(model.identifiedStatusCount).toBe(3);
  expect(model.unknownGradeCount).toBe(2);
  expect(lib.railwayStationGradeStatus(["WZE","万州北",108,30])).toMatchObject({status:"undetermined-reference"});
  expect(lib.railwayStationGradeStatus(["WZE","非万州北",108,30])).toBeUndefined();
  expect(lib.railwayStationGradeStatus(["FOQ","佛山西",113,23])).toBeUndefined();
 });


it("keeps station status filters separate from railway rank and train filtering", async () => {
  const stations: NationalStation[] = [...fixture.stations, ["WZE","万州北",108,30],["FXA","佛山西",113,23],["FOQ","佛山西",113,23],["XJA","香港西九龙",114,22]];
  vi.spyOn(Date, "now").mockReturnValue(Date.parse(date + "T12:00:00+08:00"));
  vi.stubGlobal("fetch", vi.fn(async (path: string) => Response.json(path === "/api/rail-bureaus"
    ? { source: "12306", rows: [] } : {...fixture, stations})));
  render(<NationalRail onPosition={() => {}} />);
  const filter = await screen.findByRole("combobox", { name: "车站标记" });
  expect(await screen.findByText("G100", { selector: "strong" })).toBeVisible();
  expect(screen.getByText("站等覆盖 4 / 9 站")).toBeVisible();
  expect(screen.getByText("已有明确状态 3 · 未确认 2")).toBeVisible();
  for (const [mode, code] of [["grade-status-undetermined-reference","WZE"],["grade-status-guangdong-intercity-grade-unpublished","FXA"],["grade-status-mtr-grade-unpublished","XJA"]]) {
    fireEvent.change(filter, { target: {value: mode} });
    expect(screen.getByTestId("map-stations")).toHaveTextContent(new RegExp("^"+code+"$"));
    expect(screen.getByTestId("map-trains")).toHaveTextContent(/G100/);
  }
  fireEvent.change(filter, {target:{value:"grade-unknown"}});
  expect(screen.getByTestId("map-stations")).toHaveTextContent(/^AAA QJN$/);
});

it("supersedes old Kunming South rank with the 2026 national railway regulator report", async () => {
  const { railwayStationGrade } = await import("../lib/rail-national-stations");
  expect(railwayStationGrade(["KOM","昆明南",102.86,24.87])).toEqual({
    name:"昆明南",grade:1,source:"https://www.nra.gov.cn/images/P020260703623743684752.pdf#page=7",reference:false
  });
  expect(railwayStationGrade(["KOM","其他",102.86,24.87])).toBeUndefined();
});

it("retains Gaoping rank while preferring its government source", async () => {
  const { railwayStationGrade } = await import("../lib/rail-national-stations");
  expect(railwayStationGrade(["GGN","高坪",109,30])).toMatchObject({grade:4,reference:false,source:"https://wlt.hubei.gov.cn/bmdt/xydt/202010/t20201002_2940010.shtml"});
  const official=(await import("../data/rail-station-grades.json")).default;
  const references=(await import("../data/rail-station-grade-references.json")).default;
  const identities=[...official,...references].map(row=>row[0]+"/"+row[1]);
  expect(new Set(identities).size).toBe(identities.length);
  expect(references.some(row=>row[0]==="GGN" || row[0]==="KOM")).toBe(false);
});

it("loads the second nationwide station grade evidence batch without conflating identities or sources", async () => {
  const lib=await import("../lib/rail-national-stations");
  const official=(await import("../data/rail-station-grades.json")).default;
  const references=(await import("../data/rail-station-grade-references.json")).default;
  const statuses=(await import("../data/rail-station-grade-status.json")).default;
  const identities=[...official,...references,...statuses].map(row=>row[0]+"/"+row[1]);
  expect(new Set(identities).size).toBe(identities.length);
  expect(official.length).toBeGreaterThanOrEqual(172); expect(official.length + references.length).toBeGreaterThanOrEqual(1907); expect(statuses.length).toBeGreaterThanOrEqual(152);
  expect(lib.railwayStationGrade(["NDC","呼和浩特东",111,40])).toMatchObject({grade:1,reference:false});
  expect(lib.railwayStationGrade(["IAC","乌海",106,39])).toMatchObject({grade:2,reference:false});
  expect(lib.railwayStationGrade(["IAC","乌海东",106,39])).toBeUndefined();
  expect(lib.railwayStationGrade(["BEC","白云鄂博",110,41])).toMatchObject({grade:2,reference:false});
  expect(lib.railwayStationGrade(["QNZ","全州南",111,26])).toMatchObject({grade:2,reference:false});
  expect(lib.railwayStationGrade(["BDC","包头东",110,40])).toMatchObject({grade:1,reference:false});
  expect(lib.railwayStationGrade(["NZQ","福田",114,22])).toMatchObject({grade:1,reference:true,source:"https://gz.people.com.cn/n2/2020/1018/c194849-34356718.html"});
  expect(lib.railwayStationGrade(["DMV","大同南",113,40])).toMatchObject({grade:1,reference:true});
  expect(lib.railwayStationGrade(["OHH","苏州北",120,31])).toMatchObject({grade:1,reference:true});
  expect(lib.railwayStationGrade(["EGY","西安西",108,34])).toMatchObject({grade:4,reference:false});
  expect(lib.railwayStationGrade(["EGY","莲湖",108,34])).toBeUndefined();
  expect(lib.railwayStationGrade(["ZXC","正镶白旗",115,42])?.source).toMatch(/^https:\/\/www\.xlgl\.gov\.cn/);
});

it("loads reviewed station grades and separate passenger-halt statuses without conflating identities", async () => {
  const lib = await import("../lib/rail-national-stations");
  const official = (await import("../data/rail-station-grades.json")).default;
  const references = (await import("../data/rail-station-grade-references.json")).default;
  const statuses = (await import("../data/rail-station-grade-status.json")).default;
  const keys = [...official, ...references, ...statuses].map(([code, name]) => code + "/" + name);
  expect(new Set(keys).size).toBe(keys.length);
  expect(official.length).toBeGreaterThanOrEqual(252);
  expect(official.length + references.length).toBeGreaterThanOrEqual(1939);
  // Three formerly undetermined station records (DYC, KBF, LUF) are now direct numeric grades.
  expect(statuses.length).toBeGreaterThanOrEqual(160);
  for (const [code, name, grade, reference] of [
    ["SYM","石林西",4,false], ["WIM","瓦窑田",5,false], ["ART","阿尔山",3,false],
    ["TQT","太阳升",3,false], ["HYW","红花园",5,false], ["NTR","南屯",5,false],
    ["UQW","梁平",3,false], ["YYX","雅鲁",4,false], ["KOB","克东",4,false],
    ["YJW","迎祥街",5,false], ["JAB","鸡西西",2,false], ["JTB","金山屯",4,false],
    ["NXG","南昌西",1,true], ["HEQ","衡山西",2,true],
  ] as const) {
    expect(lib.railwayStationGrade([code,name,0,0])).toMatchObject({grade,reference});
    expect(lib.railwayStationGrade([code,`非${name}`,0,0])).toBeUndefined();
  }
  for (const [code,name] of [["TQX","图强"],["LNB","兰岗"],["YNB","永安乡"],["YDM","尹地"],
    ["XFM","小月旧"],["YHM","羊臼河"],["XEM","小村"],["LGM","龙骨甸"],["PGX","盘古"]] as const) {
    expect(lib.railwayStationGrade([code,name,0,0])).toBeUndefined();
    expect(lib.railwayStationGradeStatus([code,name,0,0])).toMatchObject({status:"passenger-halt-reference"});
    expect(lib.railwayStationGradeStatus([code,`非${name}`,0,0])).toBeUndefined();
  }
  expect(lib.railwayStationGrade(["HIM","黑井",0,0])).toBeUndefined();
  expect(lib.railwayStationGradeStatus(["HIM","黑井",0,0])).toMatchObject({status:"passenger-halt-reference"});
  expect(lib.railwayStationGradeStatus(["HIM","非黑井",0,0])).toBeUndefined();
  const stations: NationalStation[] = [["PGX","盘古",123,52],["WIM","瓦窑田",104,25],["AAA","无记录",0,0]];
  const model=lib.stationDisplayModel({...fixture,stations,trains:[]},date);
  expect(model.byMode.get("grade-status-passenger-halt-reference")?.map(s=>s[0])).toEqual(["PGX"]);
  expect(model.byMode.get("grade-5")?.map(s=>s[0])).toEqual(["WIM"]);
  expect(model.knownGradeCount + model.identifiedStatusCount + model.unknownGradeCount).toBe(stations.length);
});

it("recognizes new station grade evidence, references and official-source passenger halts without conflating similar stations", async () => {
 const lib = await import("../lib/rail-national-stations");
 for (const [code,name,grade,reference] of [
  ["LFN","武汉东",3,false], ["NQO","那曲",3,false], ["XDY","西安东",0,true],
  ["HPP","邯郸东",1,true],
  ["ERP","新杖子",4,false],
 ] as const) expect(lib.railwayStationGrade([code,name,0,0])).toMatchObject({grade,reference});
 for (const [code,name] of [["BDO","不冻泉"],["YSO","雁石坪"]] as const) {
  expect(lib.railwayStationGrade([code,name,0,0])).toBeUndefined();
  expect(lib.railwayStationGradeStatus([code,name,0,0])).toMatchObject({status:"passenger-halt-reference"});
 }

  for (const [code,name,grade,source] of [
    ["FCQ", "肇庆东", 2, "https://mjt.dushiquan.net/train/station/3495/"],
    ["FBQ", "广宁", 3, "https://bkso.baidu.com/item/%E5%B9%BF%E5%AE%81%E7%AB%99/13236014?fromModule=lemma_inlink"],
    ["WRQ", "阳江", 2, "https://jt.dushiquan.net/train/station/3186/"],
  ] as const) {
    expect(lib.railwayStationGrade([code,name,0,0])).toMatchObject({grade,reference:true,source});
    expect(lib.railwayStationGrade([code,`非${name}`,0,0])).toBeUndefined();
  }
 expect(lib.railwayStationGrade(["NDI","武汉东",0,0])).toBeUndefined();
 expect(lib.railwayStationGrade(["XDY","浐灞",0,0])).toBeUndefined();
 expect(lib.railwayStationGrade(["NCG","南昌",0,0])).toBeUndefined();
 expect(lib.railwayStationGrade(["HVQ","衡阳东",0,0])).toBeUndefined();
 expect(lib.railwayStationGrade(["WHN","武汉",0,0])).toBeUndefined();
});


it("adds independently sourced station ranks with exact code and name", async () => {
  const lib = await import("../lib/rail-national-stations");
  for (const [code,name,grade,source,reference] of [
  [
    "DRH",
    "德清",
    3,
    "https://custom.huzhou.gov.cn/DFS/file/2022/12/02/2022120215210472896fja4.pdf#page=10",
    false
  ],
  [
    "DIP",
    "德州东",
    1,
    "https://news.iqilu.com/shandong/shandonggedi/20260519/5915326.shtml",
    true
  ],
  [
    "IVP",
    "承德南",
    1,
    "https://www.gaotie.com.cn/chezhan/chengdenanzhan.html",
    true
  ],
  [
    "ASE",
    "安顺西",
    1,
    "https://train.hao86.com/%E5%AE%89%E9%A1%BA%E8%A5%BF/",
    true
  ],
  [
    "PEQ",
    "普宁",
    2,
    "https://www.gaotie.com.cn/chezhan/puningzhan.html",
    true
  ],
  [
    "GBP",
    "高碑店",
    2,
    "https://bkso.baidu.com/item/%E9%AB%98%E7%A2%91%E5%BA%97%E7%AB%99/6863810?fromModule=lemma_inlink",
    true
  ],
  [
    "HVZ",
    "合浦",
    3,
    "https://mjt.dushiquan.net/train/station/1025/",
    true
  ]
] as const) {
    expect(lib.railwayStationGrade([code,name,0,0])).toMatchObject({grade,source,reference});
    expect(lib.railwayStationGrade([code,`非${name}`,0,0])).toBeUndefined();
    expect(lib.railwayStationGradeStatus([code,name,0,0])).toBeUndefined();
  }
});


it("strictly matches further public rank references and Funing East government record", async () => {
  const lib = await import("../lib/rail-national-stations");
  for (const [code,name,grade,source,reference] of [
  [
    "FDU",
    "阜宁东",
    2,
    "https://www.funing.gov.cn/attach/0/0124ab7764e74c499f47b53a3e71eb02.pdf#page=15",
    false
  ],
  [
    "DOP",
    "定州东",
    2,
    "https://tool.huiruisoft.com/train/station/22516.html",
    true
  ],
  [
    "TOU",
    "桐城东",
    2,
    "https://jt.dushiquan.net/train/station/2663/",
    true
  ],
  [
    "FNU",
    "阜宁南",
    2,
    "https://www.laoyancheng.com/point/400.html",
    true
  ],
  [
    "PPT",
    "四平东",
    1,
    "https://www.gaotie.com.cn/chezhan/sipingdong.html",
    true
  ],
  [
    "YAE",
    "雅安",
    2,
    "https://jt.dushiquan.net/train/station/3150/",
    true
  ]
] as const) {
    expect(lib.railwayStationGrade([code,name,0,0])).toMatchObject({grade,source,reference});
    expect(lib.railwayStationGrade([code,`非${name}`,0,0])).toBeUndefined();
    expect(lib.railwayStationGradeStatus([code,name,0,0])).toBeUndefined();
  }
  expect(lib.railwayStationGrade(["MPH","泗阳",0,0])).toBeUndefined();
});


it("adds explicitly published ranks while leaving conflicting and redeveloped stations unresolved", async () => {
  const lib = await import("../lib/rail-national-stations");
  for (const [code,name,grade,source] of [
  [
    "CYE",
    "朝阳湖",
    4,
    "https://www.jiemian.com/article/11730028.html"
  ],
  [
    "DEE",
    "大邑",
    3,
    "https://mjt.dushiquan.net/train/station/503/"
  ],
  [
    "SDU",
    "舒城东",
    3,
    "https://jt.dushiquan.net/train/station/2456/"
  ],
  [
    "SXA",
    "邵阳西",
    3,
    "https://mjt.dushiquan.net/train/station/2336/"
  ],
  [
    "DKA",
    "洞口",
    3,
    "https://jt.dushiquan.net/train/station/585/"
  ]
] as const) {
    expect(lib.railwayStationGrade([code,name,0,0])).toMatchObject({grade,source,reference:true});
    expect(lib.railwayStationGrade([code,`非${name}`,0,0])).toBeUndefined();
    expect(lib.railwayStationGradeStatus([code,name,0,0])).toBeUndefined();
  }
  for (const [code,name] of [["CZE","崇州"],["PJE","蒲江"],["YQA","杨桥"]] as const) expect(lib.railwayStationGrade([code,name,0,0])).toBeUndefined();
});

it("recognizes the source-backed northern passenger station grades without copying other stations' ranks", async () => {
 const lib=await import("../lib/rail-national-stations");
 for(const [code,name,grade,source,reference] of [
  [
    "PDV",
    "平遥古城",
    3,
    "https://m.thepaper.cn/newsDetail_forward_33565391",
    false
  ],
  [
    "PXT",
    "铁岭西",
    1,
    "https://mjt.dushiquan.net/train/station/2656/",
    true
  ],
  [
    "HXT",
    "海城西",
    2,
    "https://tool.huiruisoft.com/train/station/53502.html",
    true
  ],
  [
    "TIP",
    "天津南",
    2,
    "https://www.gaotie.com.cn/chezhan/tianjinnan.html",
    true
  ],
  [
    "CPT",
    "昌图西",
    2,
    "https://mjt.dushiquan.net/train/station/310/",
    true
  ],
  [
    "KXT",
    "开原西",
    2,
    "https://jt.dushiquan.net/train/station/1415/",
    true
  ],
  [
    "GBT",
    "公主岭南",
    2,
    "https://www.gaotie.com.cn/chezhan/gongzhulingnan.html",
    true
  ],
  [
    "WXT",
    "瓦房店西",
    2,
    "https://www.gaotie.com.cn/chezhan/wafangdianxizhan.html",
    true
  ],
  [
    "TST",
    "通远堡西",
    3,
    "https://jt.dushiquan.net/train/station/2691/",
    true
  ],
  [
    "JDV",
    "介休东",
    3,
    "https://tool.huiruisoft.com/train/station/26481.html",
    true
  ],
  [
    "IXV",
    "忻州西",
    1,
    "https://jt.dushiquan.net/train/station/3097/",
    true
  ]
] as const){
  expect(lib.railwayStationGrade([code,name,0,0])).toMatchObject({grade,reference,source});
  expect(lib.railwayStationGrade([code,`非${name}`,0,0])).toBeUndefined();
  expect(lib.railwayStationGradeStatus([code,name,0,0])).toBeUndefined();
 }
 expect(lib.railwayStationGrade(["YGT","营口东",0,0])).toMatchObject({grade:1,reference:true,source:"https://www.yingkou.gov.cn/govxxgk/zfb/2017-08-29/d4be5b22-1c0b-4415-9c79-65c5c291663a.html"});
 for(const [code,name] of [["IQP","雄安"],["IPV","原平西"],["GAT","盖州西"],["VYT","松原"],["IQC","乌拉特前旗"]] as const) expect(lib.railwayStationGrade([code,name,0,0])).toBeUndefined();
});

it("adds the independent public station evidence and promotes matching prior references",async()=>{
 const lib=await import("../lib/rail-national-stations");
 for(const [code,name,grade,source,reference] of [
  [
    "JYH",
    "缙云",
    2,
    "https://zjjcmspublic.oss-cn-hangzhou-zwynet-d01-a.internet.cloud.zj.gov.cn/jcms_files/jcms1/web3658/site/attach/0/da1e7f826177478fa15a6ee80352d5c0.pdf#page=22",
    false
  ],
  [
    "WOX",
    "完工",
    4,
    "https://cbrhq.gov.cn/OpennessContent/show/304703.html",
    false
  ],
  [
    "THB",
    "汤旺河",
    4,
    "https://www.yctwx.gov.cn/twxrmzf/c101248/202404/348069.shtml",
    false
  ],
  [
    "LBM",
    "龙塘坝",
    4,
    "https://www.thepaper.cn/newsDetail_forward_26346524",
    false
  ],
  [
    "HTY",
    "合阳北",
    4,
    "https://m.thepaper.cn/baijiahao_30622249",
    false
  ],
  [
    "SNW",
    "三江",
    4,
    "https://m.thepaper.cn/newsDetail_forward_31068036",
    false
  ],
  [
    "JLS",
    "将乐",
    4,
    "https://www.jiangle.gov.cn/zfxxgkzl/zfxxgkml/shgysyjsqk/202304/P020230421434664303449.pdf#page=23",
    false
  ],
  [
    "AGM",
    "野象谷",
    4,
    "https://m.thepaper.cn/newsDetail_forward_32168065",
    false
  ],
  [
    "XBW",
    "夏坝",
    4,
    "https://m.thepaper.cn/newsDetail_forward_30923659",
    false
  ],
  [
    "JRN",
    "建始",
    3,
    "https://www.shplanning.com.cn/archive/download/id/1283.html#page=3",
    true
  ]
] as const){
  expect(lib.railwayStationGrade([code,name,0,0])).toMatchObject({grade,reference,source});
  expect(lib.railwayStationGrade([code,`非${name}`,0,0])).toBeUndefined();
  expect(lib.railwayStationGradeStatus([code,name,0,0])).toBeUndefined();
 }
});

it("adds the north and northwest station grades verified after the twenty-second pass",async()=>{
 const lib=await import("../lib/rail-national-stations");
 for(const [code,name,grade,source,reference] of [
  [
    "XIR",
    "新和",
    3,
    "https://www.aksxw.com/sy/rdxw/gn/202606/t20260604_34749047.html",
    false
  ],
  [
    "GMP",
    "高碑店东",
    2,
    "https://mjt.dushiquan.net/train/station/782/",
    true
  ],
  [
    "UDP",
    "滦河",
    2,
    "https://www.qa114.com/mobile/content/article/detail?categoryName=original&id=53287",
    true
  ],
  [
    "FOP",
    "霸州西",
    3,
    "https://jt.dushiquan.net/train/station/169/",
    true
  ],
  [
    "IRP",
    "兴隆县西",
    3,
    "https://train.hao86.com/%E5%85%B4%E9%9A%86%E5%8E%BF%E8%A5%BF/",
    true
  ],
  [
    "ZRK",
    "淄博北",
    1,
    "https://www.ndjsjt.com/index/Index/image_detail/id/2167.html",
    true
  ],
  [
    "BCR",
    "巴楚",
    3,
    "https://bkso.baidu.com/item/%E5%B7%B4%E6%A5%9A%E7%AB%99/7922815?fromModule=lemma_inlink",
    true
  ],
  [
    "ATR",
    "阿图什",
    4,
    "https://mjt.dushiquan.net/train/station/61/",
    true
  ],
  [
    "YIR",
    "英吉沙",
    3,
    "https://sj.scpo.cn/detail/196325",
    true
  ],
  [
    "PEY",
    "蒲城东",
    3,
    "https://tool.huiruisoft.com/train/station/40486.html",
    true
  ],
  [
    "ZHY",
    "子长",
    2,
    "https://jt.dushiquan.net/train/station/3590/",
    true
  ],
  [
    "JTJ",
    "景泰",
    3,
    "https://mjt.dushiquan.net/train/station/1316/",
    true
  ],
  [
    "MBJ",
    "民乐",
    3,
    "https://jt.dushiquan.net/train/station/1838/",
    true
  ],
  [
    "JAJ",
    "泾川",
    4,
    "https://jt.dushiquan.net/train/station/1303/",
    true
  ]
] as const){
  expect(lib.railwayStationGrade([code,name,0,0])).toMatchObject({grade,source,reference});
  expect(lib.railwayStationGrade([code,`非${name}`,0,0])).toBeUndefined();
  expect(lib.railwayStationGradeStatus([code,name,0,0])).toBeUndefined();
 }
 expect(lib.railwayStationGrade(["VTR","和田",0,0])).toMatchObject({grade:2,reference:true,source:"https://www.gaotie.com.cn/chezhan/hetianzhan.html"});
 for(const [code,name] of [["OKP","下花园北"],["LBK","莱西"],["KLY","黄陵"]] as const) expect(lib.railwayStationGrade([code,name,0,0])).toBeUndefined();
});

it("applies the direct sourced northern, Zhengzhou and Ankang station evidence while resolving former ungraded statuses",async()=>{
 const lib=await import("../lib/rail-national-stations");
 for(const [code,name,grade,source] of [
  [
    "BFF",
    "宝丰",
    2,
    "https://www.baofeng.gov.cn/upload/files/2025/11/%E6%9D%A8%E5%BA%84%E9%95%87%E5%9B%BD%E5%9C%9F%E7%A9%BA%E9%97%B4%E6%80%BB%E4%BD%93%E8%A7%84%E5%88%92%EF%BC%882021-2035%E5%B9%B4%EF%BC%89%E5%85%AC%E7%A4%BA%E7%89%88ppt.pdf#page=30"
  ],
  [
    "YSB",
    "亚布力西",
    4,
    "https://www.hrbtv.net/folder137/2025-01-20/994419.html"
  ],
  [
    "YQQ",
    "阳春",
    4,
    "https://m.thepaper.cn/newsDetail_forward_30059002"
  ],
  [
    "UYK",
    "临沂东",
    3,
    "https://m.thepaper.cn/newsDetail_forward_32149624"
  ],
  [
    "JZY",
    "绛帐",
    4,
    "https://m.thepaper.cn/newsDetail_forward_19769593"
  ],
  [
    "KCR",
    "库车",
    2,
    "https://xj.people.com.cn/n2/2026/0225/c186332-41508453.html"
  ],
  [
    "FZG",
    "抚州",
    2,
    "https://leaders.people.com.cn/n1/2025/0430/c460374-40471762.html"
  ],
  [
    "HSO",
    "海石湾",
    2,
    "https://qh.people.com.cn/n2/2024/0210/c346783-40744716.html"
  ],
  [
    "DYC",
    "东胜西",
    3,
    "https://cg.95306.cn/baseinfor/notice/informationShow?id=876fd480dd9a73d99e69c24ec3a607b2"
  ],
  [
    "EBC",
    "兴和北",
    3,
    "https://www.thepaper.cn/newsDetail_forward_25479961"
  ],
  [
    "KXJ",
    "环县",
    3,
    "https://www.gsdfszw.org.cn/gsxnj/qys_306/hxnj/202410/P020241025627551774577.pdf#page=182"
  ],
  [
    "JKP",
    "蓟州北",
    2,
    "https://xinwen.bjd.com.cn/content/s679d61b9e4b068c68f0f400e.html"
  ],
  [
    "AKY",
    "安康",
    1,
    "https://www.toutiao.com/article/7160527728297705996/"
  ],
  [
    "BEY",
    "白河县",
    3,
    "https://www.toutiao.com/article/7160527728297705996/"
  ],
  [
    "DZY",
    "大竹园",
    4,
    "https://www.toutiao.com/article/7160527728297705996/"
  ],
  [
    "EKY",
    "小河镇",
    4,
    "https://www.toutiao.com/article/7160527728297705996/"
  ],
  [
    "GAY",
    "高滩",
    4,
    "https://www.toutiao.com/article/7160527728297705996/"
  ],
  [
    "MGY",
    "毛坝关",
    4,
    "https://www.toutiao.com/article/7160527728297705996/"
  ],
  [
    "MLY",
    "麻柳",
    4,
    "https://www.toutiao.com/article/7160527728297705996/"
  ],
  [
    "SHY",
    "蜀河",
    4,
    "https://www.toutiao.com/article/7160527728297705996/"
  ],
  [
    "XBY",
    "旬阳北",
    3,
    "https://www.toutiao.com/article/7160527728297705996/"
  ],
  [
    "XUY",
    "旬阳",
    3,
    "https://www.toutiao.com/article/7160527728297705996/"
  ],
  [
    "ZVY",
    "紫阳",
    3,
    "https://www.toutiao.com/article/7160527728297705996/"
  ],
  [
    "SXY",
    "石泉县",
    3,
    "https://m.thepaper.cn/newsDetail_forward_27719332"
  ],
  [
    "ZZF",
    "郑州",
    0,
    "https://henan.people.com.cn/n2/2020/0411/c356896-33942086.html"
  ],
  [
    "ZAF",
    "郑州东",
    0,
    "https://henan.people.com.cn/n2/2020/0411/c356896-33942086.html"
  ],
  [
    "KBF",
    "开封北",
    1,
    "https://henan.people.com.cn/n2/2020/0411/c356896-33942086.html"
  ],
  [
    "XVF",
    "许昌东",
    1,
    "https://henan.people.com.cn/n2/2020/0411/c356896-33942086.html"
  ],
  [
    "LUF",
    "兰考南",
    2,
    "https://henan.people.com.cn/n2/2020/0411/c356896-33942086.html"
  ],
  [
    "MIF",
    "民权北",
    2,
    "https://henan.people.com.cn/n2/2020/0411/c356896-33942086.html"
  ],
  [
    "EBF",
    "许昌北",
    2,
    "https://henan.people.com.cn/n2/2020/0411/c356896-33942086.html"
  ],
  [
    "CGF",
    "长葛北",
    3,
    "https://henan.people.com.cn/n2/2020/0411/c356896-33942086.html"
  ],
  [
    "YZF",
    "禹州",
    3,
    "https://henan.people.com.cn/n2/2020/0411/c356896-33942086.html"
  ],
  [
    "JXF",
    "郏县",
    3,
    "https://henan.people.com.cn/n2/2020/0411/c356896-33942086.html"
  ],
  [
    "YIF",
    "鄢陵",
    3,
    "https://henan.people.com.cn/n2/2020/0411/c356896-33942086.html"
  ],
  [
    "FGF",
    "扶沟南",
    3,
    "https://henan.people.com.cn/n2/2020/0411/c356896-33942086.html"
  ],
  [
    "EHF",
    "西华",
    3,
    "https://henan.people.com.cn/n2/2020/0411/c356896-33942086.html"
  ],
  [
    "HVF",
    "淮阳南",
    3,
    "https://henan.people.com.cn/n2/2020/0411/c356896-33942086.html"
  ],
  [
    "SKF",
    "沈丘北",
    3,
    "https://henan.people.com.cn/n2/2020/0411/c356896-33942086.html"
  ],
  [
    "JLF",
    "贾鲁河",
    4,
    "https://henan.people.com.cn/n2/2020/0411/c356896-33942086.html"
  ],
  [
    "LCF",
    "绿博园",
    4,
    "https://henan.people.com.cn/n2/2020/0411/c356896-33942086.html"
  ],
  [
    "YEF",
    "运粮河",
    4,
    "https://henan.people.com.cn/n2/2020/0411/c356896-33942086.html"
  ],
  [
    "SFF",
    "宋城路",
    4,
    "https://henan.people.com.cn/n2/2020/0411/c356896-33942086.html"
  ],
  [
    "NEF",
    "南曹",
    4,
    "https://henan.people.com.cn/n2/2020/0411/c356896-33942086.html"
  ],
  [
    "EZF",
    "新郑机场",
    4,
    "https://henan.people.com.cn/n2/2020/0411/c356896-33942086.html"
  ],
  [
    "NOS",
    "南平市",
    2,
    "https://ggzy.np.gov.cn/npztbold/AttachStorage/ZTBFileStorage/202306/J079/d7c161a7-0026-46f6-8648-6a2cc2255d05/%E5%8D%97%E5%B9%B3%E5%B8%82%E5%BB%BA%E9%98%B3%E5%8C%BA%E9%AB%98%E6%A0%87%E5%87%86%E5%86%9C%E7%94%B0%E5%8F%8A%E5%86%9C%E4%B8%9A%E7%BB%BC%E5%90%88%E6%8F%90%E5%8D%87%E9%A1%B9%E7%9B%AE%E5%8F%AF%E8%A1%8C%E6%80%A7%E7%A0%94%E7%A9%B6%E6%8A%A5%E5%91%8A.pdf#page=32"
  ],
  [
    "CJX",
    "成吉思汗",
    4,
    "https://www.sina.cn/news/detail/5120948923797021.html"
  ],
  [
    "HHX",
    "虎尔虎拉",
    4,
    "https://www.sina.cn/news/detail/5346356709294850.html"
  ],
  [
    "HRB",
    "海林",
    3,
    "https://weibo.com/2/detail/5356848574108956"
  ],
  [
    "TYB",
    "汤原",
    3,
    "https://m.weibo.cn/2/detail/5364362890971782"
  ],
  [
    "WHB",
    "苇河",
    3,
    "https://weibo.com/2/detail/5367026774445139"
  ]
] as const){
  expect(lib.railwayStationGrade([code,name,0,0])).toMatchObject({grade,reference:false,source});
  expect(lib.railwayStationGrade([code,`非${name}`,0,0])).toBeUndefined();
  expect(lib.railwayStationGradeStatus([code,name,0,0])).toBeUndefined();
 }
});

it('inherits grade only for verified same-physical ring terminal aliases used as final stop after the canonical station',async()=>{
 const {default:evidence}=await import('../data/rail-station-grade-aliases.json');
 const lib=await import('../lib/rail-national-stations');
 for(const row of evidence.aliasRows){
  const stations:NationalStation[]=[[row.code,row.name,row.lon,row.lat],[row.canonicalCode,row.canonicalName,row.lon,row.lat]];
  const train=row.trips[0];
  const stops=train.stops.map(s=>{let idx=stations.findIndex(v=>v[0]===s.code&&v[1]===s.name);if(idx===-1){idx=stations.length;stations.push([s.code,s.name,0,0]);}return [idx,s.arrival,s.departure] as [number,number,number];});
  const data={...fixture,stations,trains:[[train.code,train.dateMask,stops,[]] as NationalTimetable['trains'][number]]};
  expect(lib.railwayStationGrade(stations[0],data)).toEqual(lib.railwayStationGrade(stations[1]));
  expect(lib.railwayStationGrade(stations[0])).toBeUndefined();
  expect(lib.railwayStationGrade([row.code,row.name,row.lon+0.01,row.lat],data)).toBeUndefined();
  expect(lib.railwayStationGrade(stations[0],{...data,trains:[[train.code,train.dateMask,stops.slice().reverse(),[]]]})).toBeUndefined();
 }
 expect(lib.railwayStationGradeStatus(['QOL','青沟子',0,0])?.status).toBe('passenger-halt-reference');
});

it('preserves technical station grades while confirming evidenced passenger halts and source upgrades', async()=>{
 const lib=await import('../lib/rail-national-stations');
 for(const [code,name] of [['DHB','东海'],['KBB','凯北'],['QIB','青龙'],['ULB','兰岭'],['YMB','杨木'],['BJJ','白芨沟'],['HMW','花土坡']]){
  expect(lib.railwayStationGrade([code,name,0,0])).toBeUndefined();
  expect(lib.railwayStationGradeStatus([code,name,0,0])?.status).toBe('passenger-halt-reference');
  expect(lib.railwayStationGradeStatus([code,'错误',0,0])).toBeUndefined();
 }
 for(const [code,name,grade] of [['AKW','迤那',5],['JEQ','靖州',4],['DJW','豆沙关',5],['AEW','盐津',4],['VZW','高炉子',5],['HBV','河边',4],['XZB','兴隆镇',3],['NIR','尼勒克',3],['HDX','赫尔洪得',4],['DYX','大雁',4],['SQB','山市',4]] as const) expect(lib.railwayStationGrade([code,name,0,0])).toMatchObject({grade,reference:false});
 expect(lib.railwayStationGrade(['WPB','乌伊岭',0,0])).toBeDefined();
 expect(lib.railwayStationGrade(['JHX','金河',0,0])).toBeDefined();
 expect(lib.railwayStationGradeStatus(['TQX','图强',0,0])?.source).toBe('https://k.sina.com.cn/article_1893892941_70e2834d020025boz.html');
 expect(lib.railwayStationGradeStatus(['PGX','盘古',0,0])?.source).toBe('https://m.thepaper.cn/newsDetail_forward_10342742');
});

it('classifies all 128 dual-source exact passenger halt identities without assigning a numeric grade or overriding technical grades',async()=>{
 const lib=await import('../lib/rail-national-stations');
 const {default:evidence}=await import('../data/rail-station-passenger-halt-evidence.json');
 expect(evidence.rows).toHaveLength(128);
 for(const row of evidence.rows){const station:NationalStation=[row.code,row.name,row.coordinates[0],row.coordinates[1]];
  expect(lib.railwayStationGrade(station)).toBeUndefined();
  expect(lib.railwayStationGradeStatus(station)).toEqual({status:'passenger-halt-reference',source:row.officialSource});
  expect(lib.railwayStationGradeStatus([row.code,'不正确',0,0])).toBeUndefined();
 }
 for(const row of evidence.advisoryOnly){expect(lib.railwayStationGrade([row.code,row.name,0,0])).toBeUndefined();const verified=evidence.rows.find(known=>known.code===row.code&&known.name===row.name);expect(lib.railwayStationGradeStatus([row.code,row.name,0,0])).toEqual(verified?{status:"passenger-halt-reference",source:verified.officialSource}:undefined);}
});

it('uses precise new ranks and preserves reference-only technical grade corrections and two reconciled passenger halt identities',async()=>{
 const lib=await import('../lib/rail-national-stations');
 for(const [code,name,grade,reference] of [['HVU','杭州西',0,false],['SRH','宿州东',2,true],['LHA','隆回',3,false],['NRH','绩溪北',2,false],['PXQ','恩平',3,false],['PBP','平泉北',2,false],['PQP','平泉',2,false],['QVH','青田',2,true]] as const)expect(lib.railwayStationGrade([code,name,0,0])).toMatchObject({grade,reference});
 for(const [code,name] of [['JOX','劲松'],['XXX','新天']]){expect(lib.railwayStationGrade([code,name,0,0])).toBeUndefined();expect(lib.railwayStationGradeStatus([code,name,0,0])?.status).toBe('passenger-halt-reference');expect(lib.railwayStationGradeStatus([code,'错误',0,0])).toBeUndefined();}
});

it('adds seven precise new station identities without promoting the reviewed reference-only sources to official',async()=>{
 const lib=await import('../lib/rail-national-stations');
 for(const [code,name,grade,reference] of [['UBE','荔波',3,true],['QXE','黔西',3,true],['XHH','杭州南',0,false],['VZH','湖州',1,true],['XQH','新桥',3,false],['VON','黄州',2,false],['VJW','广安',2,false]] as const){expect(lib.railwayStationGrade([code,name,0,0])).toMatchObject({grade,reference});expect(lib.railwayStationGrade([code,'错误',0,0])).toBeUndefined();}
});

it('adds seven exact sourced grades and upgrades two previously referenced third-class stations without inflating the rank',async()=>{
 const lib=await import('../lib/rail-national-stations');for(const [code,name,grade,reference] of [['LZE','阆中',3,false],['DGY','丹凤',3,false],['HMY','神木',3,false],['OLY','商洛',2,false],['HUN','花园',3,false],['JUK','嘉祥',3,true],['MGH','明光',3,true],['QAY','岐山',3,false],['TGY','潼关',3,false]] as const){expect(lib.railwayStationGrade([code,name,0,0])).toMatchObject({grade,reference});expect(lib.railwayStationGrade([code,'错误',0,0])).toBeUndefined();}
});

it('matches three additional grade identities and two source-backed revisions without altering neighbouring stations',async()=>{
 const lib=await import('../lib/rail-national-stations');
 for(const [code,name,grade] of [['GPP','广平',3],['MAH','马鞍山',2],['LJX','龙江',3],['VVX','恒地营',4],['LHX','拉哈',3]] as const){expect(lib.railwayStationGrade([code,name,0,0])).toMatchObject({grade,reference:false});expect(lib.railwayStationGrade([code,'错误',0,0])).toBeUndefined();}
});

it('matches nine new exact station grades and five stronger-source grades or revisions',async()=>{
 const lib=await import('../lib/rail-national-stations');
 for(const [code,name,grade,reference] of [["CRO","察尔汗",1,false],["QYS","泉州",1,false],["HYT","花园口",3,false],["OYN","信阳东",1,false],["SCF","三门峡南",1,false],["WKT","五棵树",4,false],["XPX","新林",4,true],["NCD","宁城",3,true],["TID","台安",4,true],["MGB","孟家岗",4,true],["VTR","和田",2,true],["SYL","三源浦",4,true],["DLD","大林",4,true],["DXV","定襄",3,true]] as const){
  expect(lib.railwayStationGrade([code,name,0,0])).toMatchObject({grade,reference});
  expect(lib.railwayStationGrade([code,'错误站名',0,0])).toBeUndefined();
 }
});

it('checks seven new and five reviewed precise station grades while preserving historical reference labels',async()=>{
 const lib=await import('../lib/rail-national-stations');
 for(const [code,name,grade,reference] of [["ZZY","子洲",4,false],["EHQ","新化",3,true],["YEB","依兰",3,false],["UNY","礼泉南",3,false],["FPY","富平",3,false],["CUL","长白山",3,true],["TVW","潼南",3,false],["SPF","商丘南",3,false],["BNN","野三关",3,false],["EUG","兴国",3,false],["RWQ","岳阳南",4,true],["SAY","三原",3,false]] as const){
  expect(lib.railwayStationGrade([code,name,0,0])).toMatchObject({grade,reference});
  expect(lib.railwayStationGrade([code,'错误站名',0,0])).toBeUndefined();
 }
});

it('checks the additional exact station grades with reference boundaries',async()=>{
 const lib=await import('../lib/rail-national-stations');
 for(const [code,name,grade,reference] of [["CNG","茶陵南",4,false],["AAP","百里峡",4,false],["ARG","安仁",4,false],["QVP","奇峰塔",4,false],["DFZ","道州",3,false],["EXP","兴隆县",3,false],["KCN","潢川",2,false],["LXK","莱西南",3,true],["TOK","桃村北",3,false],["AER","阿克陶",3,false],["YBS","云霄",4,false],["YGT","营口东",1,true],["DYG","大余",4,false],["SIN","松滋西",3,false],["XQB","新青",3,true],["WWB","五营",3,true],["VXB","红星",4,true],["KHX","克一河",4,true],["BLT","八里甸子",4,false],["XST","小市",3,true],["CTY","朝天南",4,false],["DLB","带岭",3,false],["YVH","颍上",3,false],["SYB","绥阳",3,true]] as const){expect(lib.railwayStationGrade([code,name,0,0])).toMatchObject({grade,reference});expect(lib.railwayStationGrade([code,'错误名称',0,0])).toBeUndefined();}
});

it("matches eight precise additional station identities, two source upgrades and the Lintong correction",async()=>{
 const lib=await import("../lib/rail-national-stations");
 for(const [code,name,grade,reference] of [["EMQ", "溆浦南", 3, false], ["DWT", "登沙河", 3, false], ["LVU", "龙泉市", 3, false], ["QYU", "庆元", 3, false], ["LIY", "临潼", 4, true], ["ASY", "永寿", 3, false]] as const){expect(lib.railwayStationGrade([code,name,0,0])).toMatchObject({grade,reference});expect(lib.railwayStationGrade([code,"错误",0,0])).toBeUndefined();}
 for(const [code,name,status] of [["AHT", "叆河", "passenger-halt-reference"], ["VGT", "天桥沟", "passenger-halt-reference"], ["SIL", "水洞", "passenger-halt-reference"], ["GSL", "果松", "passenger-halt-reference"], ["HBL", "黄柏", "passenger-halt-reference"]] as const){expect(lib.railwayStationGradeStatus([code,name,0,0])).toMatchObject({status});expect(lib.railwayStationGrade([code,name,0,0])).toBeUndefined();expect(lib.railwayStationGradeStatus([code,"错误",0,0])).toBeUndefined();}
});

it("uses the exact Luhua technical grade and four passenger-use statuses",async()=>{const lib=await import("../lib/rail-national-stations");expect(lib.railwayStationGrade(["LWJ","绿化",0,0])).toMatchObject({grade:2,reference:false});expect(lib.railwayStationGrade(["LWJ","错误",0,0])).toBeUndefined();for(const [code,name,status] of [["HIM", "黑井", "passenger-halt-reference"], ["JJW", "江津", "passenger-halt-reference"], ["SMM", "三家寨", "passenger-halt-reference"], ["YWX", "原林", "passenger-halt-reference"]] as const){expect(lib.railwayStationGradeStatus([code,name,0,0])).toMatchObject({status});expect(lib.railwayStationGrade([code,name,0,0])).toBeUndefined();expect(lib.railwayStationGradeStatus([code,"错误",0,0])).toBeUndefined();}});

it("keeps three newly reviewed technical grades as references and two passenger halt statuses exact",async()=>{const lib=await import("../lib/rail-national-stations");for(const [code,name,grade] of [["COW", "长寿北", 2], ["JZH", "金寨", 4], ["AJM", "元江", 4]] as const){expect(lib.railwayStationGrade([code,name,0,0])).toMatchObject({grade,reference:true});expect(lib.railwayStationGrade([code,"错误",0,0])).toBeUndefined();}for(const [code,name,status] of [["WAM", "威箐", "passenger-halt-reference"], ["JPW", "甲猫", "passenger-halt-reference"]] as const){expect(lib.railwayStationGradeStatus([code,name,0,0])).toMatchObject({status});expect(lib.railwayStationGrade([code,name,0,0])).toBeUndefined();expect(lib.railwayStationGradeStatus([code,"错误",0,0])).toBeUndefined();}});

it("matches four precise grade records and one passenger halt without conflating station identities",async()=>{const lib=await import("../lib/rail-national-stations");for(const [code,name,grade,reference] of [["MJM", "墨江", 4, false], ["MHM", "磨憨", 2, true], ["HKH", "黄山", 2, false], ["NDG", "南城", 4, false]] as const){expect(lib.railwayStationGrade([code,name,0,0])).toMatchObject({grade,reference});expect(lib.railwayStationGrade([code,"错误",0,0])).toBeUndefined();}for(const [code,name,status] of [["WTO", "乌图美仁", "passenger-halt-reference"]] as const){expect(lib.railwayStationGradeStatus([code,name,0,0])).toMatchObject({status});expect(lib.railwayStationGrade([code,name,0,0])).toBeUndefined();expect(lib.railwayStationGradeStatus([code,"错误",0,0])).toBeUndefined();}});

it("uses Zhuangqiao class three as a historical sourced reference only",async()=>{const lib=await import("../lib/rail-national-stations");expect(lib.railwayStationGrade(["ZQH","庄桥",0,0])).toMatchObject({grade:3,reference:true});expect(lib.railwayStationGrade(["ZQH","庄桥地铁",0,0])).toBeUndefined();});

it("uses the two newly documented exact grades OLH and SVS, distinct from old same-name stations",async()=>{const lib=await import("../lib/rail-national-stations");for(const [code,name,grade] of [["OLH","乐清东",4],["SVS","三明",3]] as const){expect(lib.railwayStationGrade([code,name,0,0])).toMatchObject({grade,reference:false});expect(lib.railwayStationGrade([code,"错误",0,0])).toBeUndefined();}});

it("uses exact two new Badong and Niuheliang station grades with their proper evidence levels",async()=>{const lib=await import("../lib/rail-national-stations");for(const [code,name,grade,reference] of [["BBN", "巴东", 2, true], ["LKT", "牛河梁", 3, false]] as const){expect(lib.railwayStationGrade([code,name,0,0])).toMatchObject({grade,reference});expect(lib.railwayStationGrade([code,"错误",0,0])).toBeUndefined();}});

it("uses Hongqiqu class three only for its verified exact station identity",async()=>{const lib=await import("../lib/rail-national-stations");expect(lib.railwayStationGrade(["HQF","红旗渠",0,0])).toMatchObject({grade:3,reference:false});expect(lib.railwayStationGrade(["HQF","错误",0,0])).toBeUndefined();});

it("keeps Weihai North class three as a historical exact station reference",async()=>{const lib=await import("../lib/rail-national-stations");expect(lib.railwayStationGrade(["WHK","威海北",0,0])).toMatchObject({grade:3,reference:true});expect(lib.railwayStationGrade(["WHK","威海",0,0])).toBeUndefined();});

it("uses Nanpeng class four only for the documented operating railway station",async()=>{const lib=await import("../lib/rail-national-stations");expect(lib.railwayStationGrade(["NAE","南彭",106.59724,29.36276])).toMatchObject({grade:4,reference:true});expect(lib.railwayStationGrade(["NAE","南彭地铁",0,0])).toBeUndefined();});

it("records Yangxin passenger halt as a reference without pretending it is a technical grade",async()=>{const lib=await import("../lib/rail-national-stations");const station:[string,string,number,number]=["YVK","阳信",117.61257,37.56865];expect(lib.railwayStationGradeStatus(station)).toMatchObject({status:"passenger-halt-reference"});expect(lib.railwayStationGrade(station)).toBeUndefined();expect(lib.railwayStationGradeStatus(["YVK","阳信南",0,0])).toBeUndefined();});
