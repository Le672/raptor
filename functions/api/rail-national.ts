const SNAPSHOT = "https://raw.githubusercontent.com/Le672/raptor/rail-national-data/schedule.json";
const MAX_BYTES = 24 * 1024 * 1024;

export async function onRequestGet() {
  try {
    const source = await fetch(SNAPSHOT, {
      signal: AbortSignal.timeout(25000),
      cf: { cacheEverything: true, cacheTtlByStatus: { "200-299": 120, "400-599": 0 } },
    } as RequestInit);
    if (!source.ok || !source.body || Number(source.headers.get("content-length")) > MAX_BYTES) throw new Error("snapshot unavailable");
    // Do not buffer the entire snapshot in Workers. The declared length may
    // be absent, incorrect, or compressed; count the actual forwarded bytes.
    let bytes = 0;
    const body = source.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        bytes += chunk.byteLength;
        if (bytes > MAX_BYTES) throw new Error("snapshot exceeds the size limit");
        controller.enqueue(chunk);
      },
    }));
    return new Response(body, { headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "public, max-age=120, stale-if-error=3600",
      "X-Content-Type-Options": "nosniff",
    } });
  } catch {
    return Response.json({ error: "全国时刻表暂不可用，请稍后重试。" }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
