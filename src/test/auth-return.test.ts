import { expect, it } from "vitest";
import { portalLoginHref, safeAuthReturn, safeLocalAuthReturn } from "../lib/auth-return";

it.each([
  "https://yukino.bond/en/notes?q=two%20words#intro",
  "https://cr.yukino.bond/jp/transfer?from=%E5%B9%BF%E5%B7%9E%E5%8D%97#plan-2",
  "https://f1.yukino.bond/?tab=results#race",
  "https://status.yukino.bond/#checks",
  "https://videodl.yukino.bond/?tab=video",
  "https://user.yukino.bond/en/admin#stats",
  "https://cinema.yukino.bond/watch/example?resume=1#player",
  "https://speed.yukino.bond/?region=jp",
  "https://mail.yukino.bond/",
])("keeps exact origin, pathname, query and hash for %s", page => {
  const url = new URL(portalLoginHref(page));
  expect(url.origin).toBe("https://www.yukino.bond");
  expect(url.pathname.split("/").at(-1)).toBe("login");
  expect(safeAuthReturn(url.searchParams.get("returnTo"))).toBe(page);
});

it.each([
  "https://unknown.yukino.bond/", "https://cr.yukino.bond.evil.test/", "http://cr.yukino.bond/",
  "https://cr.yukino.bond:444/", "https://user@cr.yukino.bond/", "https://www.yukino.bond/en/login",
  "https://www.yukino.bond/%2561pi/secret", "https://www.yukino.bond/%2f%2fevil.test/",
  "https://www.yukino.bond/%5c%5cevil.test/",
])("rejects untrusted, auth, API and malformed destinations: %s", target => {
  expect(safeAuthReturn(target)).toBeNull();
  expect(new URL(portalLoginHref(target)).searchParams.get("returnTo")).toBeNull();
});

it("keeps existing local next links scoped to page routes", () => {
  expect(safeLocalAuthReturn("/uses?filter=two%20words#device")).toBe("/uses?filter=two%20words#device");
  for (const next of ["//evil.test", "/%2f%2fevil.test", "/%5cevil.test", "/en/register", "/api/reset"]) {
    expect(safeLocalAuthReturn(next)).toBeNull();
  }
});
