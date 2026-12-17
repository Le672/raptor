import { expect, it, vi } from "vitest";
import { onRequestGet as bus } from "../../functions/api/city-transit";
import { onRequestPost as fare } from "../../functions/api/urban-fare";

const scope = "https://cr.yukino.bond";
const busUrl = scope + "/api/city-transit?from=HUA&fromName=惠州北&to=KNA&toName=惠州南&city=惠州";
it("requires an authenticated account before returning a published or cached bus route", async () => {
  const response = await bus({ request: new Request(busUrl) });
  expect(response.status).toBe(401);
  expect(response.headers.get("Cache-Control")).toContain("no-store");
  expect(await response.json()).not.toHaveProperty("route");
});
it("requires a session for the detail fare endpoint before querying a provider", async () => {
  const fetchSpy = vi.spyOn(globalThis, "fetch");
  try {
    const response = await fare({ request: new Request(scope + "/api/urban-fare", {
      method: "POST", headers: { "Content-Type": "application/json", Origin: scope }, body: "{}",
    }) });
    expect(response.status).toBe(401);
    expect(response.headers.get("Cache-Control")).toContain("no-store");
    expect(fetchSpy).not.toHaveBeenCalled();
  } finally { fetchSpy.mockRestore(); }
});

import { railAuthenticated } from "./rail-auth-fixture";
it("allows a validated session but does not expose the same route in an anonymous response", async () => {
  const authorized = await bus(await railAuthenticated(new Request(busUrl)));
  expect(authorized.status).toBe(200);
  expect(authorized.headers.get("Cache-Control")).toBe("private, no-store");
  expect((await authorized.json()).route.rides[0].line).toBe("54路");
  const anonymous = await bus({ request: new Request(busUrl, { headers: { Authorization: "Bearer unsigned" } }) });
  expect(anonymous.status).toBe(401);
});
