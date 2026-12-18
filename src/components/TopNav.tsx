import { useEffect, useRef, useState } from "react";
import { ArrowUpRight, BookMarked, BookOpen, ChevronRight, CircleHelp, Clock3, Code2, Upload, PenTool, FileText, Film, Flag, FlaskConical, FolderDown, Gamepad2, Gauge, Globe2, Home, PlayCircle, Laptop, LayoutGrid, Link2, Mail, Menu, Newspaper, Palette, Radio, Rss, Search, Settings2, ShieldCheck, TrainFront, Users, UserRound, type LucideIcon } from "lucide-react";
import { useLocation } from "react-router-dom";
import { SiteLink as Link } from "@/components/SiteLink";
import { useSiteNavigate } from "@/hooks/useSiteNavigate";
import { HomeLink } from "@/components/HomeLink";
import { useAuthStore } from "@/hooks/useAuthStore";
import { api } from "@/lib/api";
import { QuickSearch } from "@/components/QuickSearch";
import { siteNavigation } from "@/data/navigation";
import { isRailHost, isRailPath } from "@/lib/rail-navigation";
import { SUBDOMAIN_ROUTES, isPortalHost, isLocalHost } from "@/lib/site-routing";
import "@/styles/chrome-refresh.css";
import {localizedHref,splitLocalePath} from '../../shared/i18n/routes.mjs';
import { portalLoginHref, safeLocalAuthReturn } from "@/lib/auth-return";
import { hubSection } from "@/lib/user-hub-navigation";

const navigationIcons: Record<string, LucideIcon> = {
  "/": Home, "/notes": FileText, "/tools": Code2, "/draw": PenTool, "/drop": Upload, "/mail": Mail, "/links": LayoutGrid,
  "/games": Gamepad2, "/jm": BookOpen, "/novel": BookMarked, "/comic": Film,
  "/pixiv": Palette,
  "/cinema": Film, "/videodl": PlayCircle, "/news": Newspaper, "/focus": Clock3, "/cr": TrainFront,
  "/f1": Flag, "/speed": Gauge, "/ip": Globe2, "/box": FolderDown,
  "/blog": BookOpen, "/uses": Laptop, "/lab": FlaskConical, "/friends": Users,
  "/rss": Rss, "/status": Radio, "/changelog": Settings2, "/about-me": CircleHelp,
};
const desktopNavigation = () => window.matchMedia?.("(min-width: 901px)").matches ?? false;

export function TopNav() {
  const { user, logout } = useAuthStore();
  const navigate = useSiteNavigate();
  const location = useLocation();
  const hostname = window.location.hostname;
  const hub = hubSection(hostname, location.pathname);
  const ownPath = isPortalHost(hostname) ? SUBDOMAIN_ROUTES[hostname.split('.')[0]] : null;
  const activePath = location.pathname === '/' && ownPath ? ownPath : location.pathname;
  const railActive = isRailHost() && isRailPath(location.pathname);
  const isActive = (path: string) => !hub && (path === "/cr" && railActive || !(path === "/" && isRailHost()) && (activePath === path || path !== "/" && activePath.startsWith(path + "/")));
  const currentSection = siteNavigation.find(item => !item.href && isActive(item.to));
  const currentPage = hub === "personal" ? "个人中心" : hub === "admin" ? "全站统计" : currentSection?.label || (activePath.startsWith("/admin") ? "管理台" : activePath === "/login" ? "登录" : activePath === "/register" ? "注册" : "小站");
  const [searchOpen, setSearchOpen] = useState(false);
  const [accountOpen,setAccountOpen]=useState(false);
  const accountRef=useRef<HTMLDivElement>(null);
  const accountTrigger=useRef<HTMLButtonElement>(null);
  const loginHref = isLocalHost(hostname)
    ? "/login?" + new URLSearchParams({next: safeLocalAuthReturn(location.pathname + location.search + location.hash) || "/", interactive: "1"})
    : portalLoginHref(window.location.href, { interactive: true });
  const accountHref=(href:string)=>localizedHref(href,splitLocalePath(window.location.pathname).language||'original');
  useEffect(()=>setAccountOpen(false),[location.pathname,location.search]);
  useEffect(()=>{const outside=(event:PointerEvent)=>{if(!accountRef.current?.contains(event.target as Node))setAccountOpen(false);};const key=(event:KeyboardEvent)=>{if(event.key==='Escape'&&accountOpen){setAccountOpen(false);accountTrigger.current?.focus();}};document.addEventListener('pointerdown',outside);document.addEventListener('keydown',key);return()=>{document.removeEventListener('pointerdown',outside);document.removeEventListener('keydown',key);};},[accountOpen]);
  const [loggingOut, setLoggingOut] = useState(false);
  const [logoutError, setLogoutError] = useState("");
  const [navigationHidden, setNavigationHidden] = useState(false);
  const [railMenuOpen, setRailMenuOpen] = useState(false);
  const railMenuButton = useRef<HTMLButtonElement>(null);
  useEffect(() => setRailMenuOpen(false), [location.pathname, location.search]);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => {
    try { return localStorage.getItem('yukino.sidebar.collapsed') === 'true'; } catch { return false; }
  });
  useEffect(() => {
    document.documentElement.classList.toggle('yukino-sidebar-collapsed', sidebarCollapsed);
    try { localStorage.setItem('yukino.sidebar.collapsed', String(sidebarCollapsed)); } catch { /* Storage may be disabled. */ }
    return () => document.documentElement.classList.remove('yukino-sidebar-collapsed');
  }, [sidebarCollapsed]);
  const headerRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const header = headerRef.current;
    if (!header) return;
    setNavigationHidden(false);
    let previousY = Math.max(0, window.scrollY), direction = 0, distance = 0, frame = 0;
    const measureBrandRow = () => {
      const inner = header.querySelector<HTMLElement>(".nav-inner");
      const brand = header.querySelector<HTMLElement>(".brand");
      const tools = header.querySelector<HTMLElement>(".nav-tools");
      if (!inner || !brand || !tools) return;
      const bottom = Math.max(brand.getBoundingClientRect().bottom, tools.getBoundingClientRect().bottom);
      const padding = parseFloat(getComputedStyle(inner).paddingBottom) || 0;
      header.style.setProperty("--brand-row-height", `${Math.ceil(bottom - header.getBoundingClientRect().top + padding)}px`);
      if (desktopNavigation()) setNavigationHidden(false);
    };
    const updateScroll = () => {
      frame = 0;
      const y = Math.max(0, window.scrollY), delta = y - previousY;
      previousY = y;
      if (desktopNavigation()) { distance = 0; direction = 0; setNavigationHidden(false); return; }
      if (y <= 32) { distance = 0; direction = 0; setNavigationHidden(false); return; }
      if (!delta) return;
      const nextDirection = Math.sign(delta);
      distance = nextDirection === direction ? distance + Math.abs(delta) : Math.abs(delta);
      direction = nextDirection;
      if (distance < 12) return;
      distance = 0;
      const focused = document.activeElement;
      const keyboardFocus = focused instanceof HTMLElement && header.contains(focused) && focused.matches(":focus-visible");
      if (searchOpen || accountOpen || keyboardFocus || header.querySelector('[data-language-trigger][aria-expanded="true"]')) setNavigationHidden(false);
      else if (y > 96 || direction < 0) setNavigationHidden(direction > 0);
    };
    const onScroll = () => { if (!frame) frame = requestAnimationFrame(updateScroll); };
    measureBrandRow();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measureBrandRow);
    observer?.observe(header);
    window.addEventListener("resize", measureBrandRow);
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", measureBrandRow);
      window.removeEventListener("scroll", onScroll);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [location.pathname, searchOpen, accountOpen]);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setSearchOpen(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  const handleLogout = async () => {
    if (loggingOut) return;
    setLoggingOut(true); setLogoutError("");
    try { await api.logout(); logout(); navigate("/"); }
    catch { setLogoutError("退出失败，请重试"); }
    finally { setLoggingOut(false); }
  };
  return (
    <>
    <header ref={headerRef} className={`site-header collection-header${railActive ? " rail-compact-header" : ""}${railMenuOpen ? " is-rail-menu-open" : ""}${navigationHidden && !railMenuOpen ? " is-navigation-hidden" : ""}`} onKeyDown={event => {
      if (event.key === "Escape" && railMenuOpen) { setRailMenuOpen(false); railMenuButton.current?.focus(); }
    }} onFocusCapture={event => {
      if (event.target instanceof HTMLElement && event.target.matches(":focus-visible")) setNavigationHidden(false);
    }}>
      <div className="nav-inner">
        <div className="brand-lockup">
          <HomeLink className="brand" aria-label="Yukino.">
            <img className="brand-mark" src="/favicon.png" alt="" width="40" height="40" decoding="async" />
            <span className="brand-wordmark" translate="no">Yukino<span className="brand-dot">.</span><small>PERSONAL SPACE</small></span>
          </HomeLink>
        </div>
        <button type="button" className="sidebar-toggle" onClick={() => setSidebarCollapsed(value => !value)} aria-label={sidebarCollapsed ? '展开侧栏' : '收起侧栏'} title={sidebarCollapsed ? '展开侧栏' : '收起侧栏'} aria-expanded={!sidebarCollapsed} aria-controls="portal-navigation"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16m4-11 3 3-3 3"/></svg></button>
        <div className="collection-breadcrumb" aria-label="当前位置"><span translate="no">Yukino Portal</span><ChevronRight size={13} aria-hidden="true" /><strong>{currentPage}</strong></div>
        <button className="search-toggle header-search" onClick={() => setSearchOpen(true)} aria-label="搜索站内内容">
          <Search size={17} /><span>搜索文章、工具与站点</span><kbd>Ctrl K</kbd>
        </button>
        <div className="nav-tools">
          {railActive && <button ref={railMenuButton} className="rail-menu-toggle" type="button" aria-controls="portal-navigation" aria-expanded={railMenuOpen} aria-label="站点菜单" onClick={() => { setNavigationHidden(false); setRailMenuOpen(value => !value); }}><Menu size={17} aria-hidden="true" /></button>}
          <div className="nav-account" ref={accountRef} onKeyDown={event=>{if(['ArrowDown','ArrowUp','Home','End'].includes(event.key)){event.preventDefault();if(!accountOpen){setAccountOpen(true);requestAnimationFrame(()=>accountRef.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus());return;}const items=Array.from(accountRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]:not(:disabled)')||[]),at=items.indexOf(document.activeElement as HTMLElement),next=event.key==='Home'?0:event.key==='End'?items.length-1:(at+(event.key==='ArrowUp'?-1:1)+items.length)%items.length;items[next]?.focus();}}}>
            <button ref={accountTrigger} type="button" className="account-avatar" aria-label="账户菜单" aria-haspopup="menu" aria-expanded={accountOpen} translate="no" onClick={()=>setAccountOpen(value=>!value)}>
              {user ? <span>{Array.from(user.name).length<=5?user.name:Array.from(user.name).slice(0,2).join('')}</span> : <UserRound size={19} aria-hidden="true"/>}
            </button>
            {accountOpen&&<div className="header-popover account-popover" role="menu" aria-label="账户选项">
              {user ? <>
                <span className="account-name" translate="no">{user.name}</span>
                <a role="menuitem" href={accountHref('https://user.yukino.bond/')}>个人中心</a>
                {user.role==='admin'&&<a role="menuitem" href={accountHref('https://user.yukino.bond/admin')}>管理台</a>}
                <button role="menuitem" onClick={handleLogout} disabled={loggingOut}>{loggingOut?'退出中…':'退出'}</button>
                {logoutError&&<span role="alert">{logoutError}</span>}
              </> : <>
                <a role="menuitem" data-yukino-direct-login href={loginHref}>登录</a>
                <a role="menuitem" href={accountHref('https://www.yukino.bond/register')}>注册</a>
              </>}
            </div>}
          </div>
        </div>
        <div className="collection-navigation-area">
          <p className="collection-nav-label">探索小站 <span>EXPLORE</span></p>
          <nav id="portal-navigation" className="site-navigation" aria-label="主导航" aria-hidden={navigationHidden && !railMenuOpen || undefined}>
            {siteNavigation.map(item => {
              const Icon = navigationIcons[item.to] || Link2;
              const content = <><Icon className="nav-section-icon" size={17} strokeWidth={1.6} aria-hidden="true" /><span>{item.label}</span>{item.href && <ArrowUpRight className="nav-external-icon" size={11} aria-hidden="true" />}</>;
              return item.href ? <a key={item.to} aria-label={item.label} href={item.href} target="_blank" rel="noreferrer" tabIndex={navigationHidden && !railMenuOpen ? -1 : undefined} onClick={() => setRailMenuOpen(false)} title={`${item.description}，打开新标签页`}>{content}</a> :
                <Link key={item.to} aria-label={item.label} to={isRailHost() && item.to === "/cr" ? "/ticket" : item.to} tabIndex={navigationHidden && !railMenuOpen ? -1 : undefined} onClick={() => setRailMenuOpen(false)} title={item.description} className={isActive(item.to) ? "active" : undefined} aria-current={isActive(item.to) ? "page" : undefined}>{content}</Link>;
            })}

          </nav>
          <div className="collection-sidebar-note"><ShieldCheck size={15} strokeWidth={1.4} aria-hidden="true" /><span>保持好奇，慢慢记录。<small>CODE, NOTES & EVERYDAY LIFE</small></span></div>
        </div>
      </div>
    </header>
    <QuickSearch open={searchOpen} onClose={() => setSearchOpen(false)} />
    </>
  );
}
