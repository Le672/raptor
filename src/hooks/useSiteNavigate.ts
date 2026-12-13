import { createPath, resolvePath, useLocation, useNavigate, type NavigateOptions, type To } from 'react-router-dom';
import { siteHref } from '@/lib/site-routing';
import {localizedHref,splitLocalePath} from '../../shared/i18n/routes.mjs';
export function useSiteNavigate() {
  const navigate = useNavigate(), location = useLocation();
  return (to: To | number, options?: NavigateOptions) => {
    if (typeof to === 'number') return navigate(to);
    const href = siteHref(createPath(resolvePath(to, location.pathname)));
    if (/^https?:\/\//.test(href)) { const target=localizedHref(href,splitLocalePath(window.location.pathname).language||'original');if (options?.replace) window.location.replace(target); else window.location.assign(target); return; }
    return navigate(href, options);
  };
}
