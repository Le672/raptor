import { readRailBureaus } from "../_utils/rail-bureaus";
import type { PortalDatabase } from "../_utils/db";
import { beijingDay } from "../../src/lib/rail-national";
import { buildBureauReferences, type BureauSnapshot } from "../../src/lib/rail-bureau";

import { bundledBureauSnapshot } from "../_utils/rail-bureau-snapshot";

const SNAPSHOT = "https://raw.githubusercontent.com/Le672/raptor/rail-bureau-data/bureaus.json";
let previous: { until: number; value: BureauSnapshot | null } | undefined;
function parseSnapshot(value: unknown, now: number): BureauSnapshot {
  const data = value as { schema?: number; generatedAt: number; eligible: number; rows?: unknown[] } | null;
  const maxAge = 21 * 86400000;
  if (data?.schema !== 1 || !Number.isSafeInteger(data.generatedAt) || data.generatedAt > now ||
      now - data.generatedAt > maxAge || !Number.isSafeInteger(data.eligible) || data.eligible < 1 ||
      data.eligible > 25000 || !Array.isArray(data.rows) || data.rows.length > data.eligible) throw Error();
  const ids = buildBureauReferences(data.rows.filter(row => Array.isArray(row) && Number.isSafeInteger(row[3]) && row[3] <= now && now - row[3] <= maxAge));
  const references: BureauSnapshot["references"] = [...ids].map(([key, bureau]) => {
    const [code, trainNo] = key.split("/");
    return [code, trainNo, bureau];
  });
  if (!references.length) throw Error();
  return { date: beijingDay(data.generatedAt), eligible: data.eligible, confirmed: references.length, references };
}

async function readSnapshot(now: number): Promise<BureauSnapshot | null> {
  if (previous && now < previous.until) return previous.value;
  try {
    const upstream = await fetch(SNAPSHOT, {
      signal: AbortSignal.timeout(6000), redirect: "error",
      cf: { cacheEverything: true, cacheTtlByStatus: { "200-299": 1800, "400-599": 0 } },
    } as RequestInit);
    if (!upstream.ok || Number(upstream.headers.get("content-length")) > 2500000) throw Error();
    const body = await upstream.text();
    if (body.length > 2500000) throw Error();
    const value = parseSnapshot(JSON.parse(body), now);
    previous = { until: now + 1800000, value };
    return value;
  } catch {
    let value = previous?.value ?? null;
    if (value && Date.parse(value.date + "T00:00:00+08:00") < now - 21 * 86400000) value = null;
    if (!value && bundledBureauSnapshot) {
      try { value = parseSnapshot(JSON.parse(bundledBureauSnapshot), now); } catch { /* invalid or expired */ }
    }
    previous = { until: now + 5 * 60000, value };
    return value;
  }
}

export async function onRequestGet({ env }: { env: { DB?: PortalDatabase } }) {
  const now = Date.now(), today = beijingDay(now);
  const [snapshotResult, observed] = await Promise.allSettled([
    readSnapshot(now), env.DB ? readRailBureaus(env.DB, today) : Promise.resolve([]),
  ]);
  const snapshot = snapshotResult.status === "fulfilled" ? snapshotResult.value :
    previous?.value && Date.parse(previous.value.date + "T00:00:00+08:00") >= now - 21 * 86400000 ? previous.value : null;
  const rows = observed.status === "fulfilled" ? observed.value : [];
  if (!snapshot && snapshotResult.status === "rejected" && observed.status === "rejected") {
    return Response.json({ error: "担当铁路局资料暂不可用" }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
  return Response.json({ source: "12306", rows, snapshot }, { headers: { "Cache-Control": "public, max-age=300", "X-Content-Type-Options": "nosniff" } });
}
