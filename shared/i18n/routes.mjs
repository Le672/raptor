export const localeSegments = Object.freeze({zh:'cn',en:'en',ja:'jp'});
const languages = {cn:'zh',en:'en',jp:'ja'};
export function splitLocalePath(pathname) {
  const match = /^\/(cn|en|jp)(?=\/|$)/.exec(pathname);
  return match ? {language:languages[match[1]],base:'/'+match[1],pathname:pathname.slice(match[0].length)||'/'} : {language:null,base:'',pathname};
}
export function isPagePath(pathname) {
  const path=splitLocalePath(pathname).pathname;
  return !/^\/(?:api|v1|assets|yukino-shell|yukino-app-assets|rail-network|\.well-known|media|static|attachments|raw|download|upload|file|pasta)(?:\/|$)/.test(path)&&!/^\/lab\/(?:api|hook|s|static)(?:\/|$)/.test(path)&&! /\.[a-z0-9]{1,12}$/i.test(path);
}
export function localePath(pathname,language) {
  const path=splitLocalePath(pathname).pathname;
  return (localeSegments[language]?'/'+localeSegments[language]:'')+(path.startsWith('/')?path:'/'+path);
}
export function languageCookie(cookie='') {return cookie.match(/(?:^|;\s*)yukino_language=(original|zh|en|ja)(?:;|$)/)?.[1]||'original';}
export function localizedHref(input,language,base) {
  const url=new URL(input,base||'https://www.yukino.bond/');
  if(!['http:','https:'].includes(url.protocol)||url.username||url.password||!(url.hostname==='yukino.bond'||url.hostname.endsWith('.yukino.bond'))||!isPagePath(url.pathname))return url.href;
  url.pathname=localePath(url.pathname,language);return url.href;
}
export function browserLocaleBase() {return typeof location==='undefined'?'':splitLocalePath(location.pathname).base;}
