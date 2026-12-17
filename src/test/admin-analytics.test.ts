// @vitest-environment node
import { expect, it } from "vitest";
import { createPortalDb } from "./fixtures/portal-db";
import { ipNetwork, recordRailUsage, recordVisitor, readAdminAnalytics } from "../../functions/_utils/admin-analytics";

it("only produces coarse networks, never full client IPs", () => {
  expect(ipNetwork("203.0.113.154")).toBe("203.0.113.0/24");
  expect(ipNetwork("2001:db8:ace:1234:dead:beef::1")).toBe("2001:db8:ace::/48");
  expect(ipNetwork("::ffff:192.0.2.17")).toBe("192.0.2.0/24");
  expect(ipNetwork("127.0.0.1, 192.0.2.1")).toBeNull();
  expect(ipNetwork("999.0.2.255")).toBeNull();
});

it("aggregates actual rail API requests and deduped visitor networks without mixing sites", async () => {
  const db = createPortalDb();
  const now = new Date("2026-12-17T12:00:00Z").valueOf();
  try {
    for (let i = 0; i < 4; i++) {
      const client = new Request("https://www.yukino.bond/api/domain-visits", {headers: {"CF-Connecting-IP": "203.0.113.154", "CF-IPCountry": "CA"}});
      await recordVisitor(db, "cr.yukino.bond", client, now);
    }
    const query = new Request("https://cr.yukino.bond/api/rail?mode=query&from=GZQ&to=SZQ&ignored=private");
    await recordRailUsage(db, query, 200, 400, now);
    await recordRailUsage(db, query, 429, 20, now);
    await recordRailUsage(db, new Request("https://cr.yukino.bond/api/rail-bureaus?anything=secret"), 200, 20, now);
    const analytics = await readAdminAnalytics(db, 7, "cr.yukino.bond", now);
    expect(analytics.visitors.countries).toContainEqual({label:"CA", count:4});
    expect(analytics.visitors.networks).toContainEqual({label:"203.0.113.0/24", count:4});
    expect(analytics.rail.modes).toContainEqual({label:"query", count:2});
    expect(analytics.rail.corridors).toContainEqual({label:"GZQ → SZQ", count:1});
    expect(analytics.rail.outcomes).toContainEqual({label:"limited", count:1});
    expect(await readAdminAnalytics(db, 7, "f1.yukino.bond", now)).toMatchObject({visitors:{countries:[]}});
    expect(JSON.stringify(analytics)).not.toMatch(/203\.0\.113\.154|private|secret/);
  } finally { db.sqlite.close(); }
});

it("dedupes privacy-preserving feature counters and refuses cross-site or arbitrary labels", async () => {
 const {onRequest}=await import("../../functions/api/domain-visits");
 const db=createPortalDb(), id=crypto.randomUUID();
 const post=(origin:string, action:unknown)=>onRequest({env:{DB:db}, request:new Request("https://www.yukino.bond/api/domain-visits",{
  method:"POST",headers:{Origin:origin,"Content-Type":"application/json"},body:JSON.stringify({id,action}),
 })});
 try {
   expect((await post("https://videodl.yukino.bond","resolve-ready")).status).toBe(204);
   expect((await post("https://videodl.yukino.bond","resolve-ready")).status).toBe(204);
   expect((await post("https://cinema.yukino.bond","resolve-ready")).status).toBe(400);
   expect((await post("https://videodl.yukino.bond","https://example.test/private")).status).toBe(400);
   expect((await readAdminAnalytics(db,7,null)).features).toEqual([{site:"videodl.yukino.bond",action:"resolve-ready",count:1}]);
   expect(db.sqlite.prepare("SELECT name FROM sqlite_master WHERE name='domain_visit_events'").get()).toBeUndefined();
 }finally{db.sqlite.close();}
});
