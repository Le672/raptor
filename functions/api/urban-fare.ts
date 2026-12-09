import { isUrbanFareQuery, lookupUrbanFare } from "../../src/lib/urban-fares";

const maximumBytes = 16384;
function reply(body: unknown, status = 200) {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } });
}

export async function onRequestPost({ request }: { request: Request }) {
  if (request.headers.get("Content-Type")?.split(";")[0].trim().toLowerCase() !== "application/json") return reply({ error: "请使用application/json。" }, 415);
  if (Number(request.headers.get("Content-Length")) > maximumBytes) return reply({ error: "票价请求过大。" }, 413);
  const reader = request.body?.getReader();
  if (!reader) return reply({ error: "缺少票价请求。" }, 400);
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      size += chunk.value.byteLength;
      if (size > maximumBytes) { await reader.cancel(); return reply({ error: "票价请求过大。" }, 413); }
      chunks.push(chunk.value);
    }
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
    const value: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    if (!isUrbanFareQuery(value) || Object.keys(value).some(key => !["city", "date", "route"].includes(key))) return reply({ error: "请提供city、date及含id/rides的完整route；不接受外部来源地址或自定票价。" }, 400);
    return reply(lookupUrbanFare(value));
  } catch { return reply({ error: "票价请求不是有效JSON或读取失败。" }, 400); }
  finally { reader.releaseLock(); }
}
