// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createPortalDb } from "./fixtures/portal-db";
import { ensureF1Schema } from "../../functions/_utils/f1-schema";

let db: ReturnType<typeof createPortalDb>, endpoint: typeof import("../../functions/api/f1/radio-text");
let run: ReturnType<typeof vi.fn>, env: any;
const entry = {session:9839,driver:1,date:"2025-12-07T14:00:00+00:00"};
let address: string, sessionEnd: string;
const post = (body: any = entry) => endpoint.onRequestPost({request:new Request("https://f1.yukino.bond/api/f1/radio-text",{method:"POST",body:JSON.stringify(body)}),env});
const get = () => endpoint.onRequestGet({request:new Request(`https://f1.yukino.bond/api/f1/radio-text?${new URLSearchParams({session:String(entry.session),driver:String(entry.driver),date:entry.date})}`),env});
beforeEach(async () => {
  vi.resetModules(); vi.useFakeTimers({toFake:["Date"]}); vi.setSystemTime(new Date("2026-10-08T12:00:00Z"));
  db = createPortalDb();
  address = "https://livetiming.formula1.com/static/2025/Race/TeamRadio/VER.mp3"; sessionEnd = "2025-12-07T15:00:00Z";
  run = vi.fn(async (model: string) => model.includes("whisper") ? {text:"Box, box. Switch to hard tyres.",transcription_info:{language:"en"}} : {choices:[{message:{content:"进站，进站。换上硬胎。"}}]});
  env = {DB:db,AI:{run}};
  vi.stubGlobal("fetch",vi.fn(async (url: string) => {
    if (url.includes("/sessions?")) return Response.json([{session_key:entry.session,date_end:sessionEnd}]);
    if (url.includes("/team_radio?")) return Response.json([{driver_number:entry.driver,date:entry.date,recording_url:address}]);
    return new Response(new Uint8Array([73,68,51,1,2,3]),{headers:{"Content-Type":"audio/mpeg"}});
  }));
  endpoint = await import("../../functions/api/f1/radio-text");
});
afterEach(() => { db.sqlite.close(); vi.useRealTimers(); vi.unstubAllGlobals(); });

describe("verified team radio transcription and translation", () => {
  it("transcribes a verified official recording, translates to Chinese, and reuses persistent cache", async () => {
    const initial = await (await get()).json(); expect(initial.status).toBe("empty");
    const result = await (await post()).json();
    expect(result).toMatchObject({status:"ready",transcript:"Box, box. Switch to hard tyres.",translation:"进站，进站。换上硬胎。",language:"en",error:""});
    expect(run.mock.calls[0][1]).toMatchObject({audio:"SUQzAQID",task:"transcribe"});
    expect(run.mock.calls[1][0]).toBe("@cf/qwen/qwen3-30b-a3b-fp8");
    expect(run.mock.calls[1][1].messages[0].content).toContain("box/box box = 进站");
    await post(); expect(run).toHaveBeenCalledTimes(2);
    expect((await (await get()).json()).transcript).toBe(result.transcript);
  });
  it("blocks unauthenticated new inference when F1 verification is enabled without hiding ready text", async () => {
    expect((await post()).status).toBe(200);
    env.F1_TURNSTILE_MODE = "required";
    env.TURNSTILE_SITE_KEY = "fixture-site-key";
    env.TURNSTILE_SECRET_KEY = "fixture-secret-key";
    expect((await post()).status).toBe(200);
    run.mockClear();
    const fresh = await post({...entry,date:"2025-12-07T14:01:00+00:00"});
    expect(fresh.status).toBe(403);
    expect(run).not.toHaveBeenCalled();
  });
  it("requires the expected Cloudflare action and verified F1 hostname before new work", async () => {
    env.F1_TURNSTILE_MODE = "required";
    env.TURNSTILE_SITE_KEY = "fixture-site-key";
    env.TURNSTILE_SECRET_KEY = "fixture-secret-key";
    const upstream = vi.mocked(fetch).getMockImplementation()!;
    let identity = {action:"f1_transcribe",hostname:"blog.yukino.bond"};
    vi.mocked(fetch).mockImplementation(async (url: any, init?: any) => {
      if (url === "https://challenges.cloudflare.com/turnstile/v0/siteverify") {
        expect(new Headers(init.headers).get("content-type")).toBe("application/json");
        expect(JSON.parse(init.body)).toEqual({secret:"fixture-secret-key",response:"proof"});
        return Response.json({success:true,...identity});
      }
      return upstream(url,init);
    });
    const configuration = await endpoint.onRequestGet({request:new Request("https://f1.yukino.bond/api/f1/radio-text?humanConfig=1"),env});
    expect(await configuration.json()).toEqual({action:"f1_transcribe",enabled:true,required:true,siteKey:"fixture-site-key"});
    expect(configuration.headers.get("Cache-Control")).toBe("no-store");
    expect((await post({...entry,humanToken:"proof"})).status).toBe(403);
    expect(run).not.toHaveBeenCalled();
    identity = {action:"login",hostname:"f1.yukino.bond"};
    expect((await post({...entry,humanToken:"proof"})).status).toBe(403);
    expect(run).not.toHaveBeenCalled();
    identity = {action:"f1_transcribe",hostname:"f1.yukino.bond"};
    expect((await post({...entry,humanToken:"proof"})).status).toBe(200);
    expect(run).toHaveBeenCalledTimes(2);
  });
  it("preserves original text when translation fails and retries only the translation", async () => {
    run.mockImplementation(async (model: string) => { if(model.includes("whisper")) return {text:"Stay out.",transcription_info:{language:"en"}}; throw new Error("private provider diagnostic"); });
    const partial = await (await post()).json();
    expect(partial.transcript).toBe("Stay out."); expect(partial.translation).toBe(""); expect(partial.error).toContain("已保留");
    run.mockImplementation(async () => ({response:"留在赛道上。"}));
    expect((await (await post()).json()).translation).toBe("留在赛道上。");
    expect(run.mock.calls.filter(([model])=>model.includes("whisper"))).toHaveLength(1);
  });
  it("uses a database lease so simultaneous requests cannot duplicate inference", async () => {
    let release!: (value: any) => void, started!: () => void;
    const began = new Promise<void>(resolve=>{started=resolve;});
    run.mockImplementationOnce(() => {started(); return new Promise(resolve=>{release=resolve;});});
    const first = post(); await began;
    const second = await post(); expect(second.status).toBe(202); expect((await second.json()).status).toBe("working");
    release({text:"Push now.",transcription_info:{language:"en"}}); await first;
    expect(run.mock.calls.filter(([model])=>model.includes("whisper"))).toHaveLength(1);
  });
  it("does not transcribe a current session without the existing live-data subscription", async () => {
    sessionEnd = "2026-10-08T13:00:00Z";
    expect((await post()).status).toBe(403); expect(run).not.toHaveBeenCalled();
  });
  it("rejects nonofficial media URLs from the provider and never fetches arbitrary client URLs", async () => {
    address = "https://internal.example.test/private.mp3";
    expect((await post({...entry,recording_url:"http://localhost/private.mp3"})).status).toBe(404);
    expect(run).not.toHaveBeenCalled(); expect(vi.mocked(fetch).mock.calls.some(([url])=>String(url).includes("private.mp3"))).toBe(false);
  });
  it("rejects oversized audio before model inference", async () => {
    const original = vi.mocked(fetch).getMockImplementation()!;
    vi.mocked(fetch).mockImplementation(async (url: any,init?: any) => String(url).includes("/TeamRadio/") ? new Response("audio",{headers:{"Content-Length":String(4*1024*1024+1)}}) : original(url,init));
    expect((await post()).status).toBe(413); expect(run).not.toHaveBeenCalled();
  });
  it("does not invent text when recognition finds no speech", async () => {
    run.mockResolvedValue({text:""});
    expect((await post()).status).toBe(422); expect((await (await get()).json()).transcript).toBe("");
  });
  it("reports a missing AI binding and protects the daily inference budget", async () => {
    env.AI = undefined; expect((await post()).status).toBe(503);
    env.AI = {run}; await ensureF1Schema(db);
    await db.prepare("INSERT INTO f1_radio_limits (bucket,calls) VALUES ('day:2026-10-08',200)").run();
    expect((await post()).status).toBe(429); expect(run).not.toHaveBeenCalled();
  });
  it("rejects malformed identities and credential-bearing or redirected media addresses", async () => {
    expect((await post({...entry,session:true})).status).toBe(400);
    expect(endpoint.trustedRadioUrl("https://name:password@livetiming.formula1.com/audio.mp3")).toBeNull();
    expect(endpoint.trustedRadioUrl("https://livetiming.formula1.com.evil.test/audio.mp3")).toBeNull();
  });
  it("reports upstream rate limits without replacing them with a generic recognition error", async () => {
    vi.mocked(fetch).mockResolvedValue(new Response("rate limited",{status:429}));
    const response = await post();
    expect(response.status).toBe(429); expect((await response.json()).error).toContain("OpenF1 请求频率受限");
    expect(run).not.toHaveBeenCalled();
  });
  it("uses Workers-compatible manual mode and refuses recording redirects before inference", async () => {
    const original = vi.mocked(fetch).getMockImplementation()!;
    vi.mocked(fetch).mockImplementation(async (url: any,init?: any) => String(url).includes("/TeamRadio/") ? new Response(null,{status:302,headers:{Location:"https://internal.example.test/private.mp3"}}) : original(url,init));
    expect((await post()).status).toBe(503); expect(run).not.toHaveBeenCalled();
    const mediaCall=vi.mocked(fetch).mock.calls.find(([url])=>String(url).includes("/TeamRadio/"));
    expect(mediaCall?.[1]?.redirect).toBe("manual");
    expect(vi.mocked(fetch).mock.calls.some(([url])=>String(url).includes("internal.example.test"))).toBe(false);
  });
  it("preserves a previous recognition when improving an older translation", async () => {
    await ensureF1Schema(db);
    const oldKey=`${entry.session}:${entry.driver}:${new Date(entry.date).toISOString()}`;
    await db.prepare("INSERT INTO f1_radio_text (recording_key,transcript,translation,language,status,updated_at) VALUES (?, ?, ?, 'en', 'ready', ?)").bind(oldKey,"Hold your head up high, mate.","保持你的头高,伴侣。",new Date().toISOString()).run();
    run.mockResolvedValue({choices:[{message:{content:"<think>translation reasoning</think>抬起头来，伙计。"}}]});
    const result=await (await post()).json();
    expect(result.transcript).toBe("Hold your head up high, mate."); expect(result.translation).toBe("抬起头来，伙计。");
    expect(run).toHaveBeenCalledTimes(1); expect(fetch).not.toHaveBeenCalled();
    await post(); expect(run).toHaveBeenCalledTimes(1);
  });
  it("uses the translation fallback when the contextual model is unavailable", async () => {
    run.mockImplementation(async (model: string) => {
      if(model.includes("whisper")) return {text:"Box now.",transcription_info:{language:"en"}};
      if(model.includes("qwen")) throw new Error("temporarily unavailable");
      return {translated_text:"现在进站。"};
    });
    expect((await (await post()).json()).translation).toBe("现在进站。");
    expect(run.mock.calls.map(([model])=>model)).toEqual(["@cf/openai/whisper-large-v3-turbo","@cf/qwen/qwen3-30b-a3b-fp8","@cf/meta/m2m100-1.2b"]);
  });
});
