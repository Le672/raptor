// Legacy D1 rail_bureau_observations were populated by undated duty data; preserve but do not publish them as dated evidence.
import type { PortalDatabase } from "../_utils/db";
import { beijingDay } from "../../src/lib/rail-national";
import { buildBureauIndex, buildBureauReferences, validateBureauObservation, bureauKey, type BureauSnapshot, type OfficialBureauObservation, type BureauReferenceRow } from "../../src/lib/rail-bureau";

import { bundledBureauSnapshot } from "../_utils/rail-bureau-snapshot";

const SNAPSHOT = "https://raw.githubusercontent.com/Le672/raptor/rail-bureau-data/bureaus.json";
type ParsedSnapshot = BureauSnapshot & { rows: OfficialBureauObservation[] };
let previous: { until: number; value: ParsedSnapshot | null } | undefined;
function parseSnapshot(value: unknown, now: number): ParsedSnapshot {
  const data = value as {schema?:number;generatedAt:number;eligible:number;rows?:unknown[];archivedRows?:unknown[];datedRows?:unknown[];legacyAuditRows?:unknown[];datedConflicts?:string[]} | null;
  if(data?.schema!==1 || !Number.isSafeInteger(data.generatedAt) || data.generatedAt<=0 || data.generatedAt>now ||
     !Number.isSafeInteger(data.eligible) || data.eligible<1 || data.eligible>25000 || !Array.isArray(data.rows) || data.rows.length>data.eligible) throw Error();
  const raw=[...data.rows,...(Array.isArray(data.archivedRows)?data.archivedRows:[]),...(Array.isArray(data.datedRows)?data.datedRows:[]),...(Array.isArray(data.legacyAuditRows)?data.legacyAuditRows:[])];
  const candidates:OfficialBureauObservation[]=[], referencesRaw:BureauReferenceRow[]=[];
  const contested=new Set(Array.isArray(data.datedConflicts)?data.datedConflicts:[]), datedReferences=new Map<string,OfficialBureauObservation>();
  for(const row of raw) {
    if(!Array.isArray(row)||!Number.isSafeInteger(row[3])||row[3]<=0||row[3]>now) continue;
    const meta=row[4];
    const record=meta&&{date:meta.queryDate,queryDate:meta.queryDate,code:row[0],trainNo:row[1],bureau:row[2],observedAt:row[3],rawBureau:meta.rawBureau,source:meta.source,endpoint:meta.endpoint,bureauCode:meta.bureauCode};
    // Dated proof is only current with the exact service date and normal freshness;
    // historical references remain usable by exact identity even when older.
    const reference=record&&validateBureauObservation(record,row[3]);
    const current=record&&validateBureauObservation(record,now);
    if(reference&&!contested.has(bureauKey(reference))){
      const key=bureauKey(reference),previous=datedReferences.get(key);
      if(previous&&previous.bureau!==reference.bureau){datedReferences.delete(key);contested.add(key);}
      else if(!previous||previous.observedAt<reference.observedAt) datedReferences.set(key,reference);
      if(current)candidates.push(current);
    } else if(row.length===4) referencesRaw.push([row[0],row[1],row[2],row[3],"legacy"]);
  }
  const dated=[...buildBureauIndex(candidates.filter(row=>!contested.has(bureauKey(row))),now).values()];
  for(const [key,row] of datedReferences) if(!contested.has(key)) referencesRaw.push([row.code,row.trainNo,row.bureau,row.observedAt,"dated",row.queryDate]);

  const confirmedByDate:Record<string,number>={};
  for(const row of dated) confirmedByDate[row.date]=(confirmedByDate[row.date]??0)+1;
  const references:BureauReferenceRow[]=[...buildBureauReferences(referencesRaw)].map(([key,ref])=>{
    const [code,trainNo]=key.split("/");
    return ref.evidence==="dated"?[code,trainNo,ref.bureau,ref.observedAt,"dated",ref.queryDate]:[code,trainNo,ref.bureau,ref.observedAt,"legacy"];
  });
  const legacy=references.filter(r=>r[4]==="legacy").length;
  return {date:beijingDay(data.generatedAt),eligible:data.eligible,confirmed:dated.length,confirmedByDate,legacy,historical:references.length,references,rows:dated};
}
async function readSnapshot(now: number): Promise<ParsedSnapshot | null> {
  if (previous && now < previous.until) return previous.value;
  try {
    const upstream = await fetch(SNAPSHOT, {
      signal: AbortSignal.timeout(6000), redirect: "error",
      cf: { cacheEverything: true, cacheTtlByStatus: { "200-299": 1800, "400-599": 0 } },
    } as RequestInit);
    if (!upstream.ok || Number(upstream.headers.get("content-length")) > 25000000) throw Error();
    const body = await upstream.text();
    if (body.length > 25000000) throw Error();
    const value = parseSnapshot(JSON.parse(body), now);
    previous = { until: now + 1800000, value };
    return value;
  } catch {
    let value = previous?.value ?? null;

    if (!value && bundledBureauSnapshot) {
      try { value = parseSnapshot(JSON.parse(bundledBureauSnapshot), now); } catch { /* invalid or expired */ }
    }
    previous = { until: now + 5 * 60000, value };
    return value;
  }
}

export async function onRequestGet(_context: { env: { DB?: PortalDatabase } }) {
  const snapshot = await readSnapshot(Date.now());
  // Only exact dated proof populates rows. Legacy sources remain isolated in reference metadata.
  const {rows=[], ...meta}=snapshot??{};
  const currentRows=rows.filter(row=>Boolean(validateBureauObservation(row)));
  const confirmedByDate:Record<string,number>={};
  for(const row of currentRows)confirmedByDate[row.date]=(confirmedByDate[row.date]??0)+1;
  return Response.json({ source: "12306", rows:currentRows, snapshot:snapshot?{...meta,confirmed:currentRows.length,confirmedByDate}:null }, { headers: { "Cache-Control": "public, max-age=300", "X-Content-Type-Options": "nosniff" } });
}