import type { Station } from "./rail-tickets";
import type { UrbanRoute } from "./urban-rail-types";

type Terminal = { code: string; name: string };
type DirectBus = {
  city: string; line: string; terminals: readonly [Terminal, Terminal];
  operator: string; sourceUrl: string; rideMinutes: number; hours?: string; publishedFare?: string;
};

const north = { code: "HUA", name: "惠州北" };
const directBuses: readonly DirectBus[] = [
  {
    city: "惠州", line: "54路", terminals: [north, { code: "KNA", name: "惠州南" }],
    operator: "惠州交投巴士", sourceUrl: "https://static.nfnews.com/content/202504/18/c11200052.html",
    rideMinutes: 100, hours: "06:30–20:30", publishedFare: "发布资料标注全程 7 元",
  },
  {
    city: "惠州", line: "L3路", terminals: [north, { code: "BOA", name: "博罗" }],
    operator: "惠州市汽车运输集团", sourceUrl: "https://www.fz0752.com/fontHtml/html/issue/00098159_1.html",
    rideMinutes: 95,
  },
];

const clean = (name: string) => name.trim().replace(/(?:高铁)?站$/, "");
const matches = (station: Station, terminal: Terminal) =>
  station.code === terminal.code && [station.name, station.officialName].some(name => name && clean(name) === terminal.name);

// Only published terminal-to-terminal pairs. Never infer an intermediate stop,
// operating date, departure, or a price from these static line announcements.
export function publishedCityBus(from: Station, to: Station): UrbanRoute | null {
  if (from.code === to.code) return null;
  for (const bus of directBuses) {
    if ([from, to].some(station => station.city && station.city.trim().replace(/市$/, "") !== bus.city)) continue;
    const boarding = bus.terminals.find(terminal => matches(from, terminal));
    const alighting = bus.terminals.find(terminal => matches(to, terminal));
    if (!boarding || !alighting) continue;
    const start = boarding.name + "高铁站", end = alighting.name + "高铁站";
    const walkingMinutes = 12, waitingMinutes = 20;
    const lineId = `published-bus:${bus.city}/${bus.line}`;
    return {
      id: `${lineId}/${from.code}/${to.code}`, rides: [{ lineId, line: bus.line, mode: "bus", from: start, to: end,
        stops: [start, end], endpointsOnly: true, minutes: bus.rideMinutes, operator: bus.operator, hours: bus.hours }],
      minutes: bus.rideMinutes + walkingMinutes + waitingMinutes, walkingMinutes, waitingMinutes, transferMinutes: 0,
      fare: null, estimated: true, operationVerified: false, sourceUrl: bus.sourceUrl,
      note: `按公开线路公告提供两端直达接驳；未列中间站。乘车、步行及候车均为计划预估，不是时刻表或实测。${bus.publishedFare ? bus.publishedFare + "，未核实所选日期，不计入总价。" : "票价未知。"}请核实当日开行和进站时间。`,
    };
  }
  return null;
}
