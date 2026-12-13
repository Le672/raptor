import {splitLocalePath,localePath} from '../../shared/i18n/routes.mjs';
// Shared by the portal, the independent speed deployment and their edge routers.
export const MAIN_ORIGIN = 'https://www.yukino.bond';
export const SITE_SECTIONS = [
  ['/tools', 'tools'], ['/draw', 'draw'], ['/drop', 'drop'], ['/blog', 'blog'], ['/box', 'box'], ['/links', 'links'],
  ['/about-me', 'about'], ['/uses', 'uses'], ['/changelog', 'changelog'],
  ['/friends', 'friends'], ['/rss', 'rss'], ['/lab', 'lab'], ['/status', 'status'],
  ['/games', 'games'], ['/focus', 'focus'], ['/news', 'news'], ['/cr', 'cr'],
  ['/f1', 'f1'], ['/speed', 'speed'], ['/ip', 'ip'], ['/jm', 'jm'], ['/pixiv', 'pixiv'], ['/ln', 'ln'], ['/novel', 'novel'], ['/comic', 'comic'], ['/cinema', 'cinema'], ['/mail', 'mail'],
];
export const PORTAL_HOSTS = ['yukino.bond', 'www.yukino.bond', 'user.yukino.bond', ...SITE_SECTIONS.filter(([, name]) => !['jm', 'pixiv', 'ln', 'novel', 'comic', 'cinema', 'mail'].includes(name)).map(([, name]) => name + '.yukino.bond')];
export const SUBDOMAIN_ROUTES = Object.fromEntries(SITE_SECTIONS.filter(([, name]) => !['speed', 'jm', 'pixiv', 'ln', 'novel', 'comic', 'cinema', 'mail'].includes(name)).map(([path, name]) => [name, path]));
const RAIL_PATHS = ['/ticket', '/transfer', '/live', '/arrivalinfo', '/national'];
const independent = ['speed', 'jm', 'pixiv', 'ln', 'novel', 'comic', 'cinema', 'mail'];
const MAIN_PAGES = /^\/(?:notes|login|register|admin)(?:\/|$)/;
const reserved = path => /^\/(?:api|assets|rail-network|\.well-known)(?:\/|$)/.test(path) || /\.[a-z0-9]+$/i.test(path);
export function isPortalHost(hostname) { return PORTAL_HOSTS.includes(hostname.toLowerCase()); }
export function isMainHost(hostname) { return ['www.yukino.bond', 'yukino.bond'].includes(hostname.toLowerCase()); }
export function isLocalHost(hostname) { return ['localhost', '127.0.0.1', '[::1]'].includes(hostname); }
function canonicalUnlocalizedPageUrl(input) {
  const url = new URL(input);
  if (!isPortalHost(url.hostname) || !['http:', 'https:'].includes(url.protocol) || reserved(url.pathname)) return null;
  const path = url.pathname.replace(/\/+$/, '') || '/';
  const standaloneGame = /^\/(?:games\/)?(age-of-nations|fog-harbor-files|metro-atelier)(\/.*)?$/.exec(path);
  if (standaloneGame) {
    url.protocol = 'https:'; url.port = ''; url.hostname = 'games.yukino.bond';
    url.pathname = '/' + standaloneGame[1] + (standaloneGame[2] || '/');
    return url.href;
  }
  // A subsite's own root is its landing page; an explicit link to '/' means the main homepage.
  const section = SITE_SECTIONS.find(([prefix]) => path === prefix || path.startsWith(prefix + '/'));
  const name = RAIL_PATHS.includes(path) ? 'cr' : section?.[1];
  url.protocol = 'https:'; url.port = '';
  if (name) url.hostname = name + '.yukino.bond';
  else if (url.hostname === 'user.yukino.bond' && (path === '/' || path === '/admin')) { /* Stay on the private account host. */ }
  else if (isMainHost(url.hostname) || MAIN_PAGES.test(path)) url.hostname = 'www.yukino.bond';
  url.pathname = section && (path === section[0] || independent.includes(name)) ? path.slice(section[0].length) || '/' : path;
  return url.href;
}
export function siteHref(path, hostname = typeof window === 'undefined' ? 'localhost' : window.location.hostname) {
  if (!isPortalHost(hostname)) return path;
  const url = new URL(path, MAIN_ORIGIN);
  const target = canonicalPageUrl(url.href) || url.href;
  const parsed = new URL(target);
  return parsed.hostname === hostname && parsed.protocol === 'https:' ? parsed.pathname + parsed.search + parsed.hash : target;
}

export function canonicalPageUrl(input) {
  const url=new URL(input),locale=splitLocalePath(url.pathname);url.pathname=locale.pathname;
  const target=canonicalUnlocalizedPageUrl(url.href);if(!target)return null;
  const result=new URL(target);if(locale.language)result.pathname=localePath(result.pathname,locale.language);return result.href;
}
