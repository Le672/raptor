import { VISIT_SITES, allowedFeatureEvent } from "../../shared/analytics/sites.mjs";

type SQL = { bind(...args: unknown[]): SQL; all(): Promise<{results?: Record<string, unknown>[]}>; run(): Promise<unknown> };
export type AnalyticsDB = { prepare(query: string): SQL };
const DAY = 86_400_000;
const bjDay = (time: number) => new Date(time + 8 * 3600_000).toISOString().slice(0, 10);
const tables = new WeakMap<AnalyticsDB, Promise<void>>();
const trackedRail = new Set(["stations", "query", "journey", "delays", "fare", "hubs", "equipment", "board", "board-row", "journey-board", "national-station"]);
const otherRail = new Set(["rail-bureaus", "rail-national", "city-transit", "urban-fare"]);
const usageModes: Record<string, string> = {
  "/api/news": "news", "/api/weather": "weather", "/api/feed": "feed",
  "/api/f1": "f1", "/api/f1/leclerc-vote": "f1-vote",
  "/api/ip": "ip", "/api/status": "status", "/api/posts": "posts", "/api/box": "resources",
};
const siteSet = new Set(VISIT_SITES.map(x => x.site));
export const validAnalyticsSite = (value: string | null) => value && siteSet.has(value) ? value : null;

export function ipNetwork(raw: string | null): string | null {
  if (!raw || raw.length > 52 || /[^\da-f:.]/i.test(raw)) return null;
  if (raw.toLowerCase().startsWith("::ffff:") && raw.includes(".")) return ipNetwork(raw.slice(7));
  if (raw.includes(".")) {
    const parts = raw.split(".");
    return parts.length === 4 && parts.every(x => /^(?:0|[1-9]\d{0,2})$/.test(x) && Number(x) <= 255)
      ? parts.slice(0, 3).join(".") + ".0/24" : null;
  }
  if (!raw.includes(":")) return null;
  const [left, right, extra] = raw.toLowerCase().split("::");
  if (extra !== undefined) return null;
  const sides = (part?: string) => part ? part.split(":") : [];
  const front = sides(left), back = sides(right);
  if ([...front, ...back].some(x => !/^[0-9a-f]{1,4}$/.test(x))) return null;
  if (right === undefined ? front.length !== 8 : front.length + back.length >= 8) return null;
  const groups = right === undefined ? front : [...front, ...Array(8 - front.length - back.length).fill("0"), ...back];
  const prefix = groups.slice(0, 3).map(x => parseInt(x, 16).toString(16));
  // Do not present unspecified or loopback network blocks as useful visitor geography.
  return prefix.every(x => x === "0") ? null : prefix.join(":") + "::/48";
}

async function ensure(db: AnalyticsDB, now: number) {
  let work = tables.get(db);
  if (!work) {
    work = (async () => {
      await db.prepare("CREATE TABLE IF NOT EXISTS analytics_day (day TEXT NOT NULL, site TEXT NOT NULL, kind TEXT NOT NULL, dim TEXT NOT NULL, outcome TEXT NOT NULL DEFAULT '', count INTEGER NOT NULL, duration INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(day,site,kind,dim,outcome))").run();
      await db.prepare("DELETE FROM analytics_day WHERE day < ?").bind(bjDay(now - 30 * DAY)).run();
    })();
    tables.set(db, work);
  }
  try { await work; } catch (error) { tables.delete(db); throw error; }
}
async function add(db: AnalyticsDB, day: string, site: string, kind: string, dim: string, outcome = "", elapsed = 0) {
  await db.prepare(`INSERT INTO analytics_day(day,site,kind,dim,outcome,count,duration) VALUES(?,?,?,?,?,1,?)
    ON CONFLICT(day,site,kind,dim,outcome) DO UPDATE SET count=count+1,duration=duration+excluded.duration`)
    .bind(day, site, kind, dim, outcome, elapsed).run();
}
export async function recordVisitor(db: AnalyticsDB, site: string, request: Request, now = Date.now()) {
  if (!validAnalyticsSite(site)) return;
  const cf = (request as Request & {cf?: {country?: string}}).cf;
  const country = cf?.country || request.headers.get("CF-IPCountry") || "";
  const network = ipNetwork(request.headers.get("CF-Connecting-IP"));
  await ensure(db, now);
  await Promise.all([
    add(db, bjDay(now), site, "country", /^[A-Z]{2}$/.test(country) && country !== "XX" ? country : "unknown"),
    ...(network ? [add(db, bjDay(now), site, "network", network)] : []),
  ]);
}

const featureTables = new WeakMap<AnalyticsDB,Promise<void>>();
export async function recordFeature(db: AnalyticsDB, site: string, id: string, action: string, now = Date.now()) {
  if (!validAnalyticsSite(site) || !allowedFeatureEvent(site,action)) return;
  await ensure(db, now);
  let work=featureTables.get(db);
  if(!work){
    work=(async()=>{
      await db.prepare("CREATE TABLE IF NOT EXISTS analytics_feature_ids(site TEXT NOT NULL,id TEXT NOT NULL,day TEXT NOT NULL,action TEXT NOT NULL,PRIMARY KEY(site,id))").run();
      await db.prepare("CREATE INDEX IF NOT EXISTS analytics_feature_ids_day ON analytics_feature_ids(day)").run();
      await db.prepare(`CREATE TRIGGER IF NOT EXISTS analytics_feature_add AFTER INSERT ON analytics_feature_ids BEGIN
        INSERT INTO analytics_day(day,site,kind,dim,outcome,count,duration) VALUES(new.day,new.site,'feature',new.action,'',1,0)
        ON CONFLICT(day,site,kind,dim,outcome) DO UPDATE SET count=count+1;
      END`).run();
      await db.prepare("DELETE FROM analytics_feature_ids WHERE day < ?").bind(bjDay(now-2*DAY)).run();
    })();featureTables.set(db,work);
  }
  try{await work;}catch(error){featureTables.delete(db);throw error;}
  await db.prepare("INSERT OR IGNORE INTO analytics_feature_ids(site,id,day,action) VALUES(?,?,?,?)").bind(site,id,bjDay(now),action).run();
}

export function trackedAPI(url: URL): "rail" | "portal" | null {
  return url.pathname === "/api/rail" || otherRail.has(url.pathname.slice(5)) && url.pathname.startsWith("/api/") ? "rail"
    : Object.prototype.hasOwnProperty.call(usageModes, url.pathname) ? "portal" : null;
}
export async function recordRailUsage(db: AnalyticsDB, request: Request, status: number, ms: number, now = Date.now()) {
  const url = new URL(request.url);
  const type = trackedAPI(url);
  if (!type) return;
  const mode = url.pathname === "/api/rail" ? url.searchParams.get("mode") || "query" : url.pathname.slice(5);
  const dim = type === "portal" ? usageModes[url.pathname] : trackedRail.has(mode) || otherRail.has(mode) ? mode : "invalid";
  const outcome = status === 429 || status === 423 ? "limited" : status >= 500 ? "error" : status >= 400 ? "rejected" : "ok";
  const site = type === "rail" ? "cr.yukino.bond" : validAnalyticsSite("https:" === url.protocol ? url.hostname : null) || "www.yukino.bond";
  const day = bjDay(now);
  await ensure(db, now);
  const from = url.searchParams.get("from"), to = url.searchParams.get("to");
  const corridor = type === "rail" && status === 200 && mode === "query" && /^[A-Z]{3}$/.test(from || "") && /^[A-Z]{3}$/.test(to || "") && from !== to
    ? from + " → " + to : null;
  await Promise.all([add(db, day, site, type, dim, outcome, Math.round(Math.min(120_000, Math.max(0, ms)))),
    ...(corridor ? [add(db, day, site, "corridor", corridor)] : [])]);
}

type Metric = {label: string; count: number};
const positive = (value: unknown) => typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : 0;
export async function readAdminAnalytics(db: AnalyticsDB, days: number, site: string | null, now = Date.now()) {
  const start = bjDay(now - ((days === 30 ? 30 : 7) - 1) * DAY);
  const filter = validAnalyticsSite(site);
  const query = async (sql: string, args: unknown[]) => {
    try { return (await db.prepare(sql).bind(...args).all()).results ?? []; }
    catch { return null; }
  };
  const [visitDays, groups, railDays, featureRows] = await Promise.all([
    query("SELECT day AS label, SUM(views) AS count FROM domain_visit_day WHERE day>=? AND (? IS NULL OR site=?) GROUP BY day ORDER BY day", [start, filter, filter]),
    query(`SELECT kind,dim,outcome,SUM(count) AS count,SUM(duration) AS duration FROM analytics_day
      WHERE day>=? AND kind <> 'feature' AND (kind NOT IN ('country','network','portal') OR ? IS NULL OR site=?)
      GROUP BY kind,dim,outcome HAVING kind <> 'network' OR SUM(count)>=3
      ORDER BY count DESC`, [start, filter, filter]),
    query("SELECT day AS label, SUM(count) AS count FROM analytics_day WHERE day>=? AND kind='rail' GROUP BY day ORDER BY day", [start]),
    query("SELECT site,dim AS action,SUM(count) AS count FROM analytics_day WHERE day>=? AND kind='feature' AND (? IS NULL OR site=?) GROUP BY site,dim ORDER BY site,count DESC", [start,filter,filter]),

  ]);
  const list = (rows: Record<string, unknown>[] | null): Metric[] => (rows || []).flatMap(x => typeof x.label === "string" ? [{label:x.label,count:positive(x.count)}] : []);
  const aggregate = (kind: string, key: "dim" | "outcome" = "dim", limit = 20) => {
    const out = new Map<string, number>();
    for (const row of groups || []) if (row.kind === kind && typeof row[key] === "string") {
      out.set(row[key], (out.get(row[key]) || 0) + positive(row.count));
    }
    return [...out].sort((a,b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, limit).map(([label, count]) => ({label,count}));
  };
  const rail = (groups || []).filter(row => row.kind === "rail");
  const calls = rail.reduce((sum,row) => sum + positive(row.count),0);
  return {
    start, site: filter, visitDays: visitDays && list(visitDays), telemetryAvailable: groups !== null,
    visitors: { countries: aggregate("country"), networks: aggregate("network") },
    rail: { calls, meanMs: calls ? Math.round(rail.reduce((sum,row) => sum + positive(row.duration),0) / calls) : null,
      modes: aggregate("rail"), outcomes: aggregate("rail","outcome"), corridors: aggregate("corridor"), days: railDays && list(railDays) },
    portal: aggregate("portal"),
    features:(featureRows||[]).flatMap(x=>typeof x.site==="string"&&typeof x.action==="string"&&validAnalyticsSite(x.site)&&allowedFeatureEvent(x.site,x.action)?[{site:x.site,action:x.action,count:positive(x.count)}]:[]),
  };
}
