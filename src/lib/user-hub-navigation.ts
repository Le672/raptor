import { portalLoginHref, safeAuthReturn } from "./auth-return";
const host = "user.yukino.bond";
const main = "https://www.yukino.bond";

export function hubSection(hostname: string, path: string): "personal" | "admin" | null {
  const route = path.replace(/\/+$/, "") || "/";
  if (route === "/user/admin" || route === "/admin") return "admin";
  if (route === "/user" || hostname === host && route === "/") return "personal";
  return null;
}

export function hubLoginHref(hostname: string, section: "personal" | "admin", page?: string) {
  if (page && safeAuthReturn(page)) return portalLoginHref(page, { interactive: true });
  const admin = section === "admin";
  return main + "/login?" + (hostname === host
    ? "returnTo=" + encodeURIComponent("https://" + host + (admin ? "/admin" : "/"))
    : "next=" + encodeURIComponent(admin ? "/admin" : "/user")) + "&interactive=1";
}
