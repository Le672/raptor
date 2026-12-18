import { APPS } from './pwa/sites.mjs';
import { isPagePath, splitLocalePath } from './i18n/routes.mjs';

const PORTAL = 'https://www.yukino.bond';
const RETURN_HOSTS = new Set([
  ...APPS.map(app => app.host), 'yukino.bond', 'user.yukino.bond', 'videodl.yukino.bond',
]);
const INVALID_RAW = /[\\\u0000-\u0020\u007f]/u;
const INVALID_PATH = /[\\\u0000-\u001f\u007f]/u;

function isReturnPage(pathname) {
  // Validate decoded path variants without changing the address used for navigation.
  let path = pathname;
  for (let i = 0; i < 4; i++) {
    if (!path.startsWith('/') || path.startsWith('//') || INVALID_PATH.test(path)) return false;
    const normal = new URL(path, PORTAL);
    if (normal.origin !== PORTAL || !isPagePath(normal.pathname)) return false;
    if (/^\/(?:login|logout|register|auth)(?:\/|$)/i.test(splitLocalePath(normal.pathname).pathname)) return false;
    if (!/%[0-9a-f]{2}/i.test(path)) return true;
    try { path = decodeURIComponent(path); } catch { return false; }
  }
  return false;
}

export function safeAuthReturn(value) {
  if (typeof value !== 'string' || value.length > 4096 || INVALID_RAW.test(value) || !/^https:\/\//i.test(value)) return null;
  try {
    const target = new URL(value);
    if (target.protocol !== 'https:' || target.port || target.username || target.password ||
        !RETURN_HOSTS.has(target.hostname) || !isReturnPage(target.pathname)) return null;
    return target.href;
  } catch { return null; }
}

export function safeLocalAuthReturn(value) {
  if (typeof value !== 'string' || value.length > 4096 || INVALID_RAW.test(value) ||
      !value.startsWith('/') || value.startsWith('//')) return null;
  return isReturnPage(new URL(value, PORTAL).pathname) ? value : null;
}

export function portalLoginHref(page, { interactive = false } = {}) {
  const destination = safeAuthReturn(page);
  const locale = destination ? splitLocalePath(new URL(destination).pathname).base : '';
  const login = new URL(locale + '/login', PORTAL);
  if (destination) login.searchParams.set('returnTo', destination);
  if (interactive) login.searchParams.set('interactive', '1');
  return login.href;
}
