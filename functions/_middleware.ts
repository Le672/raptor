import { canonicalPageUrl } from '../speed/src/site-routing.mjs';
export async function onRequest({ request, next }: { request: Request; next: () => Promise<Response> }) {
  if (new URL(request.url).hostname === 'dev.yukino.bond') return new Response('此子域名已关闭。', { status: 410, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' } });
  if (!['GET', 'HEAD'].includes(request.method)) return next();
  const url = new URL(request.url);
  if (/^\/yukino-app-assets\/control-(?:v2-)?[a-f0-9]{14}\.css$/.test(url.pathname)) {
    const response = await next();
    // A missing static file can fall through to the HTML app shell. Never
    // allow that response to inherit the fingerprinted asset's CDN lifetime.
    if (response.status === 304 || response.ok && /^text\/css(?:\s*;|$)/i.test(response.headers.get('Content-Type') || '')) return response;
    return new Response(null, { status: 404, headers: {
      'Cache-Control': 'no-store', 'CDN-Cache-Control': 'no-store', 'Cloudflare-CDN-Cache-Control': 'no-store',
    } });
  }
  const target = canonicalPageUrl(url.href);
  // Legacy speed pages must read their old origin's pending reports before leaving it.
  if (target && target !== url.href && !(new URL(target).hostname === 'speed.yukino.bond' && url.hostname !== 'speed.yukino.bond')) {
    return new Response(null, { status: 308, headers: { Location: target, 'Cache-Control': 'public, max-age=300' } });
  }
  const response = await next();
  if (url.hostname === 'user.yukino.bond' && /^\/(?:admin)?$/.test(url.pathname) || /^\/user(?:\/admin)?\/?$/.test(url.pathname)) {
    const privatePage = new Response(response.body, response);
    privatePage.headers.set('X-Robots-Tag','noindex, nofollow');
    privatePage.headers.set('Cache-Control','private, no-store');
    return privatePage;
  }
  return response;
}
