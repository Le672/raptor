import { afterEach, describe, expect, it, vi } from "vitest";
import { createHash, webcrypto } from "node:crypto";
import { onRequestGet } from "../../functions/api/rail-national";

const MiB = 1024 * 1024;
const context = { request: new Request("https://cr.yukino.bond/api/rail-national"), waitUntil: () => {} };
function snapshotStream(mib: number, contentLength?: number) {
  const chunk = new Uint8Array(MiB);
  let remaining = mib;
  return new Response(new ReadableStream<Uint8Array>({
    pull(controller) {
      if (!remaining--) controller.close();
      else controller.enqueue(chunk);
    }
  }), { headers: contentLength === undefined ? {} : { "content-length": String(contentLength) } });
}
async function readBytes(response: Response) {
  const reader = response.body!.getReader();
  let size = 0;
  try {
    for (;;) {
      const next = await reader.read();
      if (next.done) return size;
      size += next.value.byteLength;
    }
  } finally {
    reader.releaseLock();
  }
}
function legacy(mib: number, declared?: number) {
  return vi.fn(async (url: string, _options?: RequestInit) => url.endsWith("manifest.json")
    ? new Response(null, { status: 404 }) : snapshotStream(mib, declared));
}
function versioned(mib: number, actual = mib, declared?: number, wrongHash = false) {
  const h = createHash("sha256");
  const zero = new Uint8Array(MiB);
  for (let i = 0; i < mib; i++) h.update(zero);
  const now = new Date().toISOString();
  const manifest = { schema: 1, checkedAt: now, previous: null, current: {
    commit: "a".repeat(40), sha256: wrongHash ? "b".repeat(64) : h.digest("hex"),
    bytes: mib * MiB, feedDate: "2026-12-23", publishedAt: now,
  } };
  return vi.fn(async (url: string, _options?: RequestInit) => url.endsWith("manifest.json")
    ? Response.json(manifest) : snapshotStream(actual, declared));
}
afterEach(() => vi.unstubAllGlobals());

describe("national snapshot delivery size cap", () => {
  it("serves legacy old snapshots and expanded snapshots up to exactly 24 MiB", async () => {
    for (const mib of [1, 19, 24]) {
      vi.stubGlobal("fetch", legacy(mib, mib * MiB));
      const response = await onRequestGet(context);
      expect(response.status).toBe(200);
      expect(response.headers.get("X-Rail-Snapshot-Status")).toBe("legacy-unversioned");
      expect(await readBytes(response)).toBe(mib * MiB);
    }
  });
  it("verifies the current manifest hash before returning exactly 24 MiB", async () => {
    vi.stubGlobal("crypto", webcrypto);
    for (const declared of [undefined, MiB, 24 * MiB]) {
      const fetcher = versioned(24, 24, declared);
      vi.stubGlobal("fetch", fetcher);
      const response = await onRequestGet(context);
      expect(response.status).toBe(200);
      expect(response.headers.get("X-Rail-Snapshot-Status")).toBe("verified-current");
      expect(await readBytes(response)).toBe(24 * MiB);
      expect(fetcher).toHaveBeenCalledTimes(2);
    }
  });
  it("uses a bounded shared 28-second deadline below the 35-second client budget", async () => {
    const timeout = vi.spyOn(AbortSignal, "timeout");
    const fetcher = legacy(1, MiB);
    vi.stubGlobal("fetch", fetcher);
    try {
      const response = await onRequestGet(context);
      expect(response.status).toBe(200);
      expect(timeout).toHaveBeenCalledExactlyOnceWith(28000);
      expect(fetcher.mock.calls).toHaveLength(2);
      expect(fetcher.mock.calls[0][1]?.signal).toBe(fetcher.mock.calls[1][1]?.signal);
      expect(await readBytes(response)).toBe(MiB);
    } finally { timeout.mockRestore(); }
  });
  it("rejects oversized declared lengths and oversized manifests before returning success", async () => {
    vi.stubGlobal("fetch", legacy(25, 25 * MiB));
    expect((await onRequestGet(context)).status).toBe(503);
    const fetcher = versioned(25, 25, 25 * MiB);
    vi.stubGlobal("fetch", fetcher);
    expect((await onRequestGet(context)).status).toBe(503);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
  it("rejects streams crossing the limit before HTTP 200 even when length is absent or misleading", async () => {
    for (const length of [undefined, MiB]) {
      vi.stubGlobal("fetch", legacy(25, length));
      expect((await onRequestGet(context)).status).toBe(503);
      vi.stubGlobal("fetch", versioned(24, 25, length));
      expect((await onRequestGet(context)).status).toBe(503);
    }
  });
  it("rejects same-sized substituted data and cannot cache it as successful current content", async () => {
    vi.stubGlobal("crypto", webcrypto);
    const put = vi.fn();
    vi.stubGlobal("caches", { default: { match: async () => undefined, put } });
    vi.stubGlobal("fetch", versioned(1, 1, MiB, true));
    expect((await onRequestGet(context)).status).toBe(503);
    expect(put).not.toHaveBeenCalled();
  });
});
