import { setDefaultResultOrder } from 'node:dns';
setDefaultResultOrder('ipv4first');
const base = (process.env.PIXIV_BASE_URL || 'https://pixiv.yukino.bond').replace(/\/$/, '');
const assert = (condition, message) => { if (!condition) throw new Error(message); };
async function response(path) {
  let last;
  const attempts = path === '/' ? 6 : 3;
  for (let attempt = 0; attempt < attempts; attempt++) {
    try {
      const result = await fetch(base + path, { signal: AbortSignal.timeout(45000) });
      if(result.status===429 && attempt<attempts-1){
        const retry=result.headers.get('Retry-After');
        const seconds=retry&&/^\d+$/.test(retry)?Number(retry):Math.ceil((Date.parse(retry||'')-Date.now())/1000);
        const wait=Number.isFinite(seconds)&&seconds>0?seconds:30*(attempt+1);
        // Never shorten a server-requested pause or turn a long quota lockout into a loop.
        if(wait>120)return result;
        await result.body?.cancel();
        await new Promise(resolve=>setTimeout(resolve,wait*1000));
        continue;
      }
      if (result.status >= 500 && attempt < attempts - 1) { await result.body?.cancel(); throw new Error(`HTTP ${result.status}`); }
      return result;
    }
    catch (error) { last = error; if (attempt < attempts - 1) await new Promise(resolve => setTimeout(resolve, 2000 * (attempt + 1))); }
  }
  throw last;
}
async function json(path) {
  const result = await response(path), data = await result.json();
  assert(result.ok && !data.error, `Pixiv verification failed for ${path.split('?')[0]}: ${data.error || result.status}`);
  return data;
}
// Verify a coherent document/asset generation. A new Pages/Worker release can be
// visible on the document before its hashed assets reach the same edge. Retry
// the whole snapshot once, not individual assets in a tight loop.
class AssetSmokeFailure extends Error {
  constructor(message, retryable = false) { super(message); this.retryable = retryable; }
}
async function verifyApplicationAssets() {
  const deadline = Date.now() + 45000;
  const origin = new URL(base).origin;
  async function fetchAsset(url, kind, accept) {
    const remaining = deadline - Date.now();
    if (remaining <= 0) throw new AssetSmokeFailure(`${kind} unavailable: ${url} (HTTP unavailable; MIME unavailable; deadline exceeded)`);
    let result;
    try {
      result = await fetch(url, { signal: AbortSignal.timeout(Math.min(10000, remaining)), redirect: 'manual' });
    } catch (error) {
      throw new AssetSmokeFailure(`${kind} unavailable: ${url} (HTTP unavailable; MIME unavailable; ${error.name})`, true);
    }
    const mime = result.headers.get('content-type') || '(missing)';
    const challenge = result.headers.get('cf-mitigated') === 'challenge';
    const retryable = !challenge && !result.headers.has('retry-after') &&
      (result.status === 404 || result.status >= 500 || result.ok);
    const detail = `${url} (HTTP ${result.status}; MIME ${mime})`;
    if (!result.ok || challenge || !accept.test(mime)) {
      await result.body?.cancel().catch(() => {});
      throw new AssetSmokeFailure(`${kind} unavailable: ${detail}`, retryable);
    }
    return { result, detail, retryable };
  }
  async function pass() {
    const documentURL = new URL('/', base).href;
    const { result: document, detail, retryable } = await fetchAsset(documentURL, 'Pixiv document', /^text\/html(?:;|$)/i);
    let html;
    try { html = await document.text(); }
    catch { throw new AssetSmokeFailure(`Pixiv document unavailable: ${detail} (body unreadable)`, retryable); }
    if (!html.includes('Pixiv 画廊')) throw new AssetSmokeFailure(`Pixiv document missing: ${detail}`, retryable);
    const assets = [...new Set([...html.matchAll(/(?:src|href)=["']([^"']+\.(?:js|css)(?:\?[^"']*)?)["']/gi)].map(match => match[1]))];
    if (!assets.length) throw new AssetSmokeFailure(`Built application assets missing: ${detail}`, retryable);
    for (const asset of assets) {
      const url = new URL(asset, documentURL);
      if (url.origin !== origin) throw new AssetSmokeFailure(`Unexpected external application asset: ${url.href}`);
      const mime = url.pathname.endsWith('.css') ? /^text\/css(?:;|$)/i : /^(?:text|application)\/(?:javascript|ecmascript)(?:;|$)/i;
      const { result } = await fetchAsset(url.href, 'Application asset', mime);
      await result.body?.cancel().catch(() => {});
    }
    return assets.length;
  }
  try { return await pass(); }
  catch (error) {
    if (!(error instanceof AssetSmokeFailure) || !error.retryable || Date.now() + 3000 >= deadline) throw error;
    console.warn(`Deployment assets not yet coherent; rechecking once in 3 seconds. ${error.message}`);
    await new Promise(resolve => setTimeout(resolve, 3000));
    return await pass();
  }
}
if(process.env.PIXIV_VERIFY_UI_ONLY==='1'){
  const assets=await verifyApplicationAssets();
  for(const path of ['/search?q=風景','/favorites','/settings','/cn/','/en/','/jp/']){
    const result=await response(path);
    assert(result.ok&&(await result.text()).includes('Pixiv 画廊'),'Direct navigation failed for '+path);
  }
  const rejected=await response('/api/image?url=https%3A%2F%2F127.0.0.1%2Fprivate.jpg');
  assert(rejected.status===400,'Image boundary failed');
  console.log(JSON.stringify({verified:base,assets,deepLinks:true,invalidImageRejected:true,liveProviders:'not queried in deployment smoke check'}));
  process.exit(0);
}
const home = await response('/');
assert(home.ok && (await home.text()).includes('Pixiv 画廊'), 'Pixiv document is missing');
const ranking = await json('/api/ranking?mode=daily&page=1');
assert(ranking.items?.length > 0 && /^\d{8}$/.test(ranking.date), 'Live ranking/date missing');
const search = await json('/api/search?' + new URLSearchParams({ q: '風景', page: '1', type: 'illustrations', scope: 's_tag', order: 'date_d' }));
assert(search.items?.length > 0 && search.total > 0, 'Live Pixiv search is empty');
const detail = await json('/api/artworks/' + ranking.items[0].id);
assert(detail.images?.length > 0 && detail.userId, 'Artwork images or artist missing');
const artist = await json('/api/users/' + detail.userId + '?page=1');
assert(artist.items?.length > 0 && artist.user?.id === detail.userId, 'Live artist gallery missing');
const img = await response('/api/image?' + new URLSearchParams({ url: detail.images[0].original, download: '1' }));
assert(img.ok && /^image\//.test(img.headers.get('content-type') || ''), 'Original image proxy failed');
const bytes = new Uint8Array(await img.arrayBuffer());
assert(bytes.length > 1000, 'Original image is empty');
if (img.headers.get('content-type')?.startsWith('image/jpeg')) assert(bytes[0] === 255 && bytes[1] === 216 && bytes.at(-2) === 255 && bytes.at(-1) === 217, 'Original JPEG transfer is incomplete');
for (const path of ['/search?q=風景', '/artworks/' + detail.id, '/users/' + detail.userId, '/favorites', '/settings']) {
  const result = await response(path);
  assert(result.ok && (await result.text()).includes('Pixiv 画廊'), 'Direct navigation failed for ' + path);
}
const rejected = await response('/api/image?url=https%3A%2F%2F127.0.0.1%2Fprivate.jpg');
assert(rejected.status === 400, 'Image proxy accepts an invalid target');
console.log(JSON.stringify({ verified: base, rankingDate: ranking.date, ranked: ranking.items.length, search: search.items.length, total: search.total, artwork: detail.id, images: detail.images.length, artistWorks: artist.items.length, originalImage: img.headers.get('content-type'), deepLinks: true, invalidImageRejected: true }));
