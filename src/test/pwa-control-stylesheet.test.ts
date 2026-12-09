import { describe, expect, it, vi } from "vitest";
import { onRequest } from "../../functions/_middleware";

const asset = "https://cr.yukino.bond/yukino-app-assets/control-ab0123456789cd.css";
const pass = (url: string, response: Response, method = "GET") =>
  onRequest({ request: new Request(url, { method }), next: vi.fn(async () => response) });

describe("install control stylesheet routing", () => {
  it("does not serve or cache the HTML fallback as fingerprinted CSS", async () => {
    const fallback = new Response("<!doctype html>", {
      headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "public, max-age=31536000, immutable" },
    });
    const response = await pass(asset, fallback);
    expect(response.status).toBe(404);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(response.headers.get("Cloudflare-CDN-Cache-Control")).toBe("no-store");
    expect(await response.text()).not.toContain("<!doctype html>");
    expect((await pass(asset.replace("control-", "control-v2-"), fallback)).status).toBe(404);
  });

  it("serves valid GET and HEAD CSS and preserves conditional 304 responses", async () => {
    const css = new Response("button{}", { headers: { "Content-Type": "text/css; charset=utf-8" } });
    const head = new Response(null, { headers: { "Content-Type": "text/css" } });
    const cached = new Response(null, { status: 304 });
    expect(await pass(asset, css)).toBe(css);
    expect(await pass(asset, head, "HEAD")).toBe(head);
    expect(await pass(asset, cached)).toBe(cached);
  });

  it("does not intercept ordinary HTML navigation or unrelated assets", async () => {
    const html = new Response("<!doctype html>", { headers: { "Content-Type": "text/html" } });
    expect(await pass("https://cr.yukino.bond/transfer", html)).toBe(html);
    expect(await pass("https://cr.yukino.bond/yukino-app-assets/control-not-a-key.css", html)).toBe(html);
  });
});
