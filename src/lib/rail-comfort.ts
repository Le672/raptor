export type RailComfort = { label: string; score: number };

// A coarse ordering by rolling-stock generation, not an official or measured
// comfort rating. Axle/formation, seating class and individual vehicle are not rated.
const bands = {
  cr450: { label: "CR450 系列", score: 100 },
  cr400x: { label: "CR400 第三代智能动车", score: 96 },
  cr400s: { label: "CR400 第二代智能动车", score: 90 },
  cr400z: { label: "CR400 第一代智能动车", score: 84 },
  cr400: { label: "CR400 标准动车组", score: 78 },
  cr300: { label: "CR300 系列", score: 72 },
  cr200: { label: "CR200J 系列", score: 66 },
  crh6: { label: "CRH6 城际系列", score: 60 },
  crh380: { label: "CRH380 系列", score: 54 },
  crh1: { label: "CRH1 系列", score: 46 },
  crh2: { label: "CRH2 系列", score: 46 },
  crh3: { label: "CRH3 系列", score: 46 },
  crh5: { label: "CRH5 系列", score: 46 },
  coach25: { label: "25 型普速客车", score: 35 },
} satisfies Record<string, RailComfort>;

function modelBand(model: string): RailComfort | null {
  if (/^CR450(?:AF|BF)?(?=$|[^A-Z\d])/.test(model)) return bands.cr450;
  const cr400 = model.match(/^CR400(?:AF|BF)(?:-([A-Z]+))?(?=$|[^A-Z\d])/);
  if (cr400) {
    const suffix = cr400[1] || "";
    if (/^(?:[ABEG])?X$/.test(suffix)) return bands.cr400x;
    if (/^(?:[ABEG])?S$/.test(suffix)) return bands.cr400s;
    if (/^(?:[ABEG])?Z$|^C$/.test(suffix)) return bands.cr400z;
    if (/^(?:|A|B|E|G|AE)$/.test(suffix)) return bands.cr400;
    return null;
  }
  if (/^CR300(?:AF|BF)?(?=$|[^A-Z\d])/.test(model)) return bands.cr300;
  if (/^CR200J(?:\d+)?(?=$|[^A-Z\d])/.test(model)) return bands.cr200;
  const harmony = model.match(/^CRH(380|[12356])[A-Z]*(?=$|[^A-Z\d])/);
  if (harmony) {
    return ({ "380": bands.crh380, "1": bands.crh1, "2": bands.crh2, "3": bands.crh3, "5": bands.crh5, "6": bands.crh6 } as Record<string, RailComfort>)[harmony[1]];
  }
  if (/^(?:YZ|YW|RW|RZ|CA)?25(?:G|K|T|B|Z)(?=$|[^A-Z\d])/.test(model)) return bands.coach25;
  return null;
}

export function trainComfort(value: string | null | undefined): RailComfort | null {
  if (!value?.trim()) return null;
  const models = value.normalize("NFKC").toUpperCase().replace(/[‐‑‒–—−]/g, "-").trim().split(/[/+、]/);
  return lowestBand(models.map(model => modelBand(model.trim())));
}

function lowestBand(ratings: (RailComfort | null)[]) {
  let lowest: RailComfort | null = null;
  for (const rating of ratings) {
    if (!rating) return null;
    if (!lowest || rating.score < lowest.score) lowest = rating;
  }
  return lowest;
}

export function tripComfort(legs: readonly { trainsetModel: string | null }[]): RailComfort | null {
  return lowestBand(legs.map(leg => trainComfort(leg.trainsetModel)));
}
