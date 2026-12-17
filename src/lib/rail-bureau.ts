const bureaus = ["哈尔滨","沈阳","北京","太原","呼和浩特","郑州","武汉","西安","济南","上海","南昌","广州","南宁","成都","昆明","兰州","乌鲁木齐","青藏"];
export function bureauFromOperator(value: unknown): string | null {
  if (typeof value !== "string" || value.length > 100) return null;
  const match = value.split("·", 1)[0].trim().replace(/^中国铁路/, "").replace(/集团(?:有限)?公司$/, "").replace(/铁路局$/, "局");
  if (["广铁集团", "广铁", "广州铁路"].includes(match)) return "广州局";
  if (["青藏铁路", "青藏集团"].includes(match)) return "青藏局";
  return match.endsWith("局") && bureaus.includes(match.slice(0, -1)) ? match : null;
}
export type BureauIdentity = { date: string; code: string; trainNo?: string };
export const bureauKey = (value: BureauIdentity) => `${value.date}/${value.code}/${value.trainNo ?? ""}`;
export function buildBureauIndex(input: unknown): Map<string, string> {
  const index = new Map<string, string>(), ambiguous = new Set<string>();
  if (!Array.isArray(input) || input.length > 30000) return index;
  for (const row of input) {
    if (!row || typeof row.date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(row.date)
      || typeof row.code !== "string" || !/^[A-Z]?\d{1,5}$/.test(row.code)
      || typeof row.trainNo !== "string" || !/^[A-Z0-9]{6,24}$/i.test(row.trainNo)) continue;
    const bureau = bureauFromOperator(row.bureau), key = bureauKey(row);
    if (!bureau || ambiguous.has(key)) continue;
    if (index.has(key) && index.get(key) !== bureau) { index.delete(key); ambiguous.add(key); }
    else index.set(key, bureau);
  }
  return index;
}

export type BureauSnapshot = { date: string; eligible: number; confirmed: number; references: [string, string, string][] };
export function bureauReferenceKey(value: BureauIdentity) { return `${value.code}/${value.trainNo || ""}`; }
export function buildBureauReferences(input: unknown) {
  const index = new Map<string, string>(), conflicts = new Set<string>();
  if (!Array.isArray(input) || input.length > 25000) return index;
  for (const row of input) {
    if (!Array.isArray(row) || typeof row[0] !== "string" || typeof row[1] !== "string" ||
        !/^(?:[A-Z]\d{1,4}[A-Z]?|\d{4})$/.test(row[0]) || !/^[A-Z0-9]{6,24}$/i.test(row[1])) continue;
    const key = `${row[0]}/${row[1]}`, bureau = bureauFromOperator(row[2]);
    if (!bureau || conflicts.has(key)) continue;
    if (index.has(key) && index.get(key) !== bureau) { index.delete(key); conflicts.add(key); }
    else index.set(key, bureau);
  }
  return index;
}
