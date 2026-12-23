import { GUANGZHOU_METRO, MTR_OPERATOR, railBureauCompany } from "./rail-bureau";

// Legal operating company names for confirmed independent operators.
// https://tjj.gz.gov.cn/gkmlpt/content/10/10781/post_10781229.html
// https://www.td.gov.hk/sc/transport_in_hong_kong/public_transport/railways/index.html
// https://www.cncico.com/channel/coreMembers
// https://gzw.weihai.gov.cn/art/2021/7/27/art_15268_2629126.html
const passengerOperatorCompanies: ReadonlyMap<string, string> = new Map([
  [GUANGZHOU_METRO, "广东城际铁路运营有限公司"],
  [MTR_OPERATOR, "香港铁路有限公司"],
  ["金温铁道", "浙江金温铁道开发有限公司"],
  ["桃威铁路", "威海桃威铁路有限公司"],
]);

export function passengerOperatorCompany(operator: string | undefined): string | undefined {
  return operator ? passengerOperatorCompanies.get(operator) ?? railBureauCompany(operator) : undefined;
}

// Orange-dot "Vibrant Express" departures in the two official MTR short-haul
// timetables. They describe scheduled operation, not a guarantee of today's fleet.
// https://www.highspeed.mtr.com.hk/res/pdf/short-haul-train-timetable.pdf
// https://www.highspeed.mtr.com.hk/res/pdf/short-haul-train-timetable-new.pdf
const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
const shortHaul = (prefix: string, ...groups: [string, number[]][]) => new Map(
  groups.flatMap(([terminal, numbers]) => numbers.map(n => [prefix + n, terminal] as const)),
);
const mtrThroughOct10 = shortHaul("G",
  ["福田", [...range(5805, 5832), ...range(5857, 5862)]],
  ["广州南", range(6581, 6583)],
  // The official station-pair planner confirms G5633/G5643 also originate at 深圳北.
  // https://www.highspeed.mtr.com.hk/tc/trip-planner.html?id=SZB2WEK&sortBy=EDT
  ["深圳北", [5612, 5614, 5618, ...range(5620, 5655), 5658]],
);
// Official 11 October 2026 timetable, all 74 orange-dot services read from
// pages 1 and 2; pink Flexi-trip stars alone do not indicate MTR operation.
// Currently published until 27 December 2026 by MTR.
const mtrThroughDec27 = shortHaul("G",
  ["福田", [...range(5805, 5832), ...range(5858, 5862)]],
  ["深圳北", range(5620, 5655)],
  ["广州南", [6581, 6584, 6586, 6587, 6588]],
);
// Newly verified Guangzhou South services matched to the dated national roster.
const mtrNewGuangzhouIdentities: ReadonlyMap<string, string> = new Map([
  ["G6584", "6x000G658408"],
  ["G6586", "6x000G65860D"],
  ["G6587", "6c000G658708"],
  ["G6588", "6x000G65880G"],
]);
const mtrFromDec28 = shortHaul("T",
  ["福田", [...range(5703, 5730), ...range(5755, 5760)]],
  ["深圳北", range(5776, 5811)],
  ["广州南", [5681, 5682, 5683, 5684, 5686, 5687, 5688]],
);

// Manually corroborated assignments matched against the dated national roster.
// Never inherit one service's attribution merely from its train number prefix.
// Jinwen: https://www.cncico.com/channel/coreMembers
// Jintai: https://wap.sasac.gov.cn/n2588025/n2588124/c19372646/content.html
// Taowei: https://www.weihai.gov.cn/art/2026/10/12/art_74508_6667330.html
// Renumbered trains: https://www.weihai.gov.cn/art/2026/11/24/art_58956_6763067.html
const assignments: Readonly<Record<string, readonly [string, string, string]>> = {
  "C471/500000C47101": ["永康南", "台州西", "金温铁道"],
  "C472/5j0000C47200": ["台州西", "永康南", "金温铁道"],
  "C473/500000C47302": ["永康南", "台州西", "金温铁道"],
  "C474/5j0000C47401": ["台州西", "永康南", "金温铁道"],
  "C475/500000C47501": ["永康南", "台州西", "金温铁道"],
  "C476/5j0000C47602": ["台州西", "永康南", "金温铁道"],
  "C477/500000C47710": ["永康南", "台州西", "金温铁道"],
  "C478/5j0000C47801": ["台州西", "永康南", "金温铁道"],
  "V1050/5a000V105000": ["温州", "青岛北", "金温铁道"],
  "V1052/49000V105200": ["青岛北", "温州", "金温铁道"],
  "V1066/49000V106600": ["威海", "武昌", "桃威铁路"],
  "V1068/39000V106800": ["武昌", "威海", "桃威铁路"],
  "V1256/5a000V125600": ["温州", "成都龙泉驿", "金温铁道"],
  "V1258/76000V125800": ["成都龙泉驿", "温州", "金温铁道"],
  "V1396/5a000V139600": ["温州", "太原", "金温铁道"],
  "V1398/27000V139800": ["太原", "温州", "金温铁道"],
  "V326/650000V32600": ["广州白云", "温州", "金温铁道"],
  "V328/5a0000V32800": ["温州", "广州白云", "金温铁道"],
  "V396/410000V39600": ["西安", "威海", "桃威铁路"],
  "V398/490000V39800": ["威海", "西安", "桃威铁路"],
  "V942/780000V94200": ["贵阳", "温州", "金温铁道"],
  "V944/5a0000V94400": ["温州", "贵阳", "金温铁道"],
};

type PassengerIdentity = { code: string; date: string; trainNo?: string; from: string; to: string };

export function isScheduledMtrService(train: PassengerIdentity): boolean {
  if (!train.trainNo || !/^\d{4}-\d{2}-\d{2}$/.test(train.date) || train.date < "2026-04-15") return false;
  const currentG = train.date >= "2026-10-11" && train.date < "2026-12-28";
  if (currentG) {
    const expectedId = mtrNewGuangzhouIdentities.get(train.code);
    if (expectedId && train.trainNo !== expectedId) return false;
  }
  const mtr = train.date < "2026-10-11" ? mtrThroughOct10
    : train.date < "2026-12-28" ? mtrThroughDec27 : mtrFromDec28;
  const terminal = mtr.get(train.code);
  if (!terminal) return false;
  const outbound = Number(train.code.at(-1)) % 2 === 0;
  return outbound ? train.from === "香港西九龙" && train.to === terminal
    : train.from === terminal && train.to === "香港西九龙";
}

export function referencedPassengerOperator(train: PassengerIdentity): string | undefined {
  if (isScheduledMtrService(train)) return MTR_OPERATOR;
  if (!train.trainNo || train.date < "2026-12-14") return;
  const entry = assignments[train.code + "/" + train.trainNo];
  if (entry && entry[0] === train.from && entry[1] === train.to) return entry[2];
}
