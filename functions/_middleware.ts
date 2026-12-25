import { recordRailUsage, trackedAPI, type AnalyticsDB } from "./_utils/admin-analytics";
import { canonicalPageUrl } from '../speed/src/site-routing.mjs';
import {localeRequest,localeResponse,shellAccount,shellTheme} from '../shared/i18n/worker.mjs';
import {splitLocalePath} from '../shared/i18n/routes.mjs';

interface SubdomainMeta {
  title: string;
  description: string;
  icon?: string;
  iconType?: string;
  appleIcon?: string;
}

const SUBDOMAIN_META: Record<string, SubdomainMeta> = {
  'cr.yukino.bond': {
    title: '铁路出行 | Yukino',
    description: '全国铁路车次查询、车站大屏、联程换乘与城轨衔接工具。',
    icon: '/rail-icon.svg',
    iconType: 'image/svg+xml',
    appleIcon: '/rail-icon.png',
  },
};

type EdgeHTMLRewriterElement = {
  setInnerContent: (content: string) => void;
  setAttribute: (name: string, value: string) => void;
  removeAttribute: (name: string) => void;
};

type EdgeHTMLRewriter = {
  on: (selector: string, handlers: { element: (el: EdgeHTMLRewriterElement) => void }) => EdgeHTMLRewriter;
  transform: (response: Response) => Response;
};

function applySubdomainMeta(response: Response, hostname: string): Response {
  const meta = SUBDOMAIN_META[hostname];
  const contentType = response.headers.get('Content-Type') || '';
  if (!meta || !/^text\/html(?:\s*;|$)/i.test(contentType)) return response;
  const Rewriter = (globalThis as { HTMLRewriter?: new () => EdgeHTMLRewriter }).HTMLRewriter;
  if (!Rewriter) return response;
  let rewriter = new Rewriter()
    .on('title', { element(el) { el.setInnerContent(meta.title); } })
    .on('meta[name="description"]', { element(el) { el.setAttribute('content', meta.description); } })
    .on('meta[property="og:title"]', { element(el) { el.setAttribute('content', meta.title); } })
    .on('meta[property="og:description"]', { element(el) { el.setAttribute('content', meta.description); } });
  if (meta.icon) {
    const icon = meta.icon;
    const iconType = meta.iconType;
    rewriter = rewriter.on('link[rel="icon"]', {
      element(el) {
        el.setAttribute('href', icon);
        if (iconType) el.setAttribute('type', iconType);
        el.removeAttribute('sizes');
      },
    });
  }
  if (meta.appleIcon) {
    const appleIcon = meta.appleIcon;
    rewriter = rewriter.on('link[rel="apple-touch-icon"]', {
      element(el) { el.setAttribute('href', appleIcon); },
    });
  }
  return rewriter.transform(response);
}

export async function onRequest({ request, next, env, waitUntil }: { request: Request; next: (input?:Request|string) => Promise<Response>; env?: {DB?: AnalyticsDB}; waitUntil?: (work:Promise<unknown>)=>void }) {
  if (new URL(request.url).hostname === 'dev.yukino.bond') return new Response('此子域名已关闭。', { status: 410, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' } });
  const appearance=shellTheme(request);if(appearance)return appearance;
  const identity=await shellAccount(request);if(identity)return identity;
  const localized=localeRequest(request);if(localized.response)return localized.response;
  const forward=async()=>{
    const started=Date.now(), response=await next(localized.request);
    if(env?.DB&&waitUntil&&['GET','POST'].includes(request.method)&&trackedAPI(new URL(request.url))){
      waitUntil(recordRailUsage(env.DB,request,response.status,Date.now()-started).catch(()=>{}));
    }
    return response;
  };
  if (!['GET', 'HEAD'].includes(request.method)) return forward();
  const url = new URL(request.url);
  if (/^\/yukino-app-assets\/control-(?:v2-)?[a-f0-9]{14}\.css$/.test(url.pathname)) {
    const response = await forward();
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
  const response = localeResponse(await forward(),request,localized.language);
  const pagePath=splitLocalePath(url.pathname).pathname;
  if (url.hostname === 'user.yukino.bond' && /^\/(?:admin)?$/.test(pagePath) || /^\/user(?:\/admin)?\/?$/.test(pagePath)) {
    const privatePage = new Response(response.body, response);
    privatePage.headers.set('X-Robots-Tag','noindex, nofollow');
    privatePage.headers.set('Cache-Control','private, no-store');
    return privatePage;
  }
  return applySubdomainMeta(response, url.hostname);
}
