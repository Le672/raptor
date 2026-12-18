import { GUANGZHOU_METRO, railBureauCompany } from "./rail-bureau";

// Legal operating company names for confirmed independent operators.
// https://tjj.gz.gov.cn/gkmlpt/content/10/10781/post_10781229.html
// https://www.td.gov.hk/sc/transport_in_hong_kong/public_transport/railways/index.html
// https://www.cncico.com/channel/coreMembers
// https://gzw.weihai.gov.cn/art/2021/7/27/art_15268_2629126.html
const passengerOperatorCompanies: ReadonlyMap<string, string> = new Map([
  [GUANGZHOU_METRO, "广东城际铁路运营有限公司"],
  ["港铁", "香港铁路有限公司"],
  ["金温铁道", "浙江金温铁道开发有限公司"],
  ["桃威铁路", "威海桃威铁路有限公司"],
]);

export function passengerOperatorCompany(operator: string | undefined): string | undefined {
  return operator ? passengerOperatorCompanies.get(operator) ?? railBureauCompany(operator) : undefined;
}

// Independent passenger operators, not infrastructure owners. MTR marks its
// own services with an orange dot, distinct from the pink Flexi-trip star.
// https://www.highspeed.mtr.com.hk/sc/ticket/timetable.html
const mtrThroughDec27 = new Set("G5624 G5820 G5636 G5822 G5626 G6582 G5638 G5812 G5628 G5640 G5816 G5630 G6584 G5818 G5642 G5632 G5858 G5644 G5808 G5620 G5646 G5810 G5860 G5622 G5806 G5634 G5828 G6586 G5648 G5814 G5830 G5650 G5862 G5832 G5652 G6588 G5824 G5654 G5826 G5819 G5625 G5637 G5821 G5627 G5639 G5811 G5629 G6581 G5815 G5641 G5631 G5817 G5643 G5633 G5857 G6583 G5645 G5807 G5621 G5647 G5809 G5859 G5623 G5805 G5635 G5827 G5649 G5813 G5829 G5651 G5861 G5831 G5653 G5823 G5655 G5825 G6587".split(" "));
const mtrFromDec28 = new Set("T5780 T5718 T5792 T5720 T5782 T5682 T5794 T5710 T5784 T5796 T5714 T5786 T5684 T5716 T5798 T5788 T5756 T5800 T5706 T5776 T5802 T5708 T5758 T5778 T5704 T5790 T5726 T5686 T5804 T5712 T5728 T5806 T5760 T5812 T5730 T5808 T5688 T5810 T5724 T5717 T5781 T5793 T5719 T5783 T5795 T5709 T5785 T5681 T5713 T5797 T5787 T5715 T5799 T5789 T5755 T5683 T5801 T5705 T5777 T5803 T5707 T5757 T5779 T5703 T5791 T5725 T5805 T5711 T5727 T5807 T5685 T5759 T5729 T5809 T5721 T5723 T5687".split(" "));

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

export function referencedPassengerOperator(train: PassengerIdentity): string | undefined {
  if (!train.trainNo || train.date < "2026-12-14") return;
  const mtr = train.date < "2026-12-28" ? mtrThroughDec27 : mtrFromDec28;
  if (mtr.has(train.code) && (train.from === "香港西九龙" || train.to === "香港西九龙")) return "港铁";
  const entry = assignments[train.code + "/" + train.trainNo];
  if (entry && entry[0] === train.from && entry[1] === train.to) return entry[2];
}
