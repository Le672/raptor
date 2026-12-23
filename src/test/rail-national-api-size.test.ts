import { afterEach, describe, expect, it, vi } from "vitest";
import { onRequestGet } from "../../functions/api/rail-national";

const MiB = 1024 * 1024;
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

afterEach(() => vi.unstubAllGlobals());

describe("national snapshot delivery size cap", () => {
  it("streams old snapshots and expanded snapshots up to exactly 24 MiB", async () => {
    for (const mib of [1, 19, 24]) {
      vi.stubGlobal("fetch", vi.fn(async () => snapshotStream(mib, mib * MiB)));
      const response = await onRequestGet();
      expect(response.status).toBe(200);
      expect(await readBytes(response)).toBe(mib * MiB);
    }
  });
  it("allows a bounded 25-second cold fetch for the larger exact snapshot", async () => {
    const timeout = vi.spyOn(AbortSignal, "timeout");
    vi.stubGlobal("fetch", vi.fn(async () => snapshotStream(1, MiB)));
    try {
      const response = await onRequestGet();
      expect(response.status).toBe(200);
      expect(timeout).toHaveBeenCalledWith(25000);
      expect(await readBytes(response)).toBe(MiB);
    } finally {
      timeout.mockRestore();
    }
  });
  it("rejects oversized declared lengths before returning success", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => snapshotStream(25, 25 * MiB)));
    const response = await onRequestGet();
    expect(response.status).toBe(503);
  });
  it("rejects a stream crossing the limit even if length is absent or misleading", async () => {
    for (const length of [undefined, MiB]) {
      vi.stubGlobal("fetch", vi.fn(async () => snapshotStream(25, length)));
      const response = await onRequestGet();
      await expect(readBytes(response)).rejects.toThrow(/snapshot exceeds/);
    }
  });
});
