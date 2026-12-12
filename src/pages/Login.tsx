import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { SiteLink as Link } from "@/components/SiteLink";
import { useSiteNavigate as useNavigate } from "@/hooks/useSiteNavigate";
import { ArrowLeft, LogIn } from "lucide-react";
import { HomeLink } from "@/components/HomeLink";
import { useAuthStore } from "@/hooks/useAuthStore";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";
import { useDocumentMeta } from "@/hooks/useDocumentMeta";
import { requestHumanProof } from "../../shared/turnstile/browser.mjs";
import { safeAuthReturn } from "@/lib/auth-return";

export default function Login() {
  useDocumentMeta("登录", "使用 Yukino Mail 账号或原主站账号登录。");
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const { setUser, setToken, token } = useAuthStore();
  const verification = useRef<HTMLDivElement>(null);
  const [account, setAccount] = useState("");
  const [legacyEmail, setLegacyEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [source, setSource] = useState<"mail" | "local">("mail");
  const [showPassword, setShowPassword] = useState(false);
  const returnTo = safeAuthReturn(params.get("returnTo"));
  const [checkingSession, setCheckingSession] = useState(Boolean(returnTo));
  useEffect(() => {
    if (!returnTo) { setCheckingSession(false); return; }
    let active = true;
    setCheckingSession(true);
    // The server validates stored Bearer sessions and migrates their remaining
    // lifetime to the HttpOnly cookie before returning to a content site.
    api.getMe().then(result => {
      if (!active) return;
      setUser(result.user);
      window.location.assign(returnTo);
    }).catch(() => {}).finally(() => { if (active) setCheckingSession(false); });
    return () => { active = false; };
  }, [returnTo, setUser, token]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;
    setError("");
    if (source === "mail" && (!account.trim() || /[@\s]/.test(account))) {
      setError("请输入 @yukino.bond 前的账号名。");
      return;
    }
    const email = source === "mail" ? account + "@yukino.bond" : legacyEmail;
    setLoading(true);

    try {
      const humanToken = await requestHumanProof(verification.current,"portal_login",location.hostname.endsWith("yukino.bond") ? "https://www.yukino.bond/api/human-check" : "/api/human-check");
      const res = await api.login(email.trim().toLowerCase(), password, source, humanToken);
      setToken(res.token);
      setUser(res.user);
      if (returnTo) { window.location.assign(returnTo); return; }
      const next = params.get("next");
      navigate(next?.startsWith("/") && !next.startsWith("//") && !next.includes("\\") && !/[\x00-\x1f\x7f]/.test(next)
        ? next : res.user.role === "admin" ? "/admin" : "/");
    } catch (err: any) {
      setError(err.message || "登录失败");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex min-h-[calc(100svh-5rem)] w-full px-3 py-4 sm:px-6">
      <div className="glass-panel grid w-full min-w-0 content-center rounded-3xl p-4 sm:p-8 lg:grid-cols-2 lg:gap-x-16 lg:p-16">
        <div className="flex items-center gap-3 lg:col-span-2">
          <HomeLink
            className="inline-flex items-center gap-1.5 rounded-full border border-white/40 bg-white/30 px-3 py-1.5 text-xs text-stone-600 backdrop-blur-xl transition hover:border-white/60 hover:text-stone-900"
          >
            <ArrowLeft className="size-3.5" />
            返回首页
          </HomeLink>
        </div>

        <div className="mt-8 space-y-2">
          <h1 className="font-display text-3xl text-stone-900">欢迎回来</h1>
          <p className="text-sm leading-6 text-stone-500">
            {source === "mail" ? "使用 Yukino Mail 的邮箱账号和密码登录，无需重复注册。" : "使用原主站账号登录，保留已有管理员权限。"}
          </p>
          {returnTo && <p className="text-sm leading-6 text-stone-500">{checkingSession ? "正在检查已有登录状态…" : "登录后会自动回到你刚才打开的页面。"}</p>}
        </div>

        <form className="mt-8 min-w-0 space-y-5" onSubmit={handleSubmit}>
          <fieldset disabled={loading} className="flex gap-2 rounded-2xl bg-white/30 p-1.5" aria-label="登录方式">
            {([ ["mail", "邮箱账号"], ["local", "原主站账号"] ] as const).map(([value, label]) => (
              <button key={value} type="button" aria-pressed={source === value}
                className={cn("flex-1 rounded-xl px-3 py-2 text-sm transition", source === value ? "bg-stone-900 text-white" : "text-stone-600 hover:bg-white/50")}
                onClick={() => { if (value !== source) { setSource(value); setPassword(""); setShowPassword(false); setError(""); } }}>{label}</button>
            ))}
          </fieldset>
          {error && (
            <div className="rounded-2xl border border-red-200/40 bg-red-50/40 px-4 py-3 text-sm text-red-700 backdrop-blur-xl">
              {error}
            </div>
          )}

          <div className="space-y-2">
            <label htmlFor="login-email" className="text-sm font-medium text-stone-700">{source === "mail" ? "邮箱账号" : "邮箱"}</label>
            <div className="flex min-w-0 items-center rounded-2xl border border-white/40 bg-white/30 focus-within:ring-2 focus-within:ring-stone-400">
            <input
              className="min-w-0 flex-1 bg-transparent px-3 py-3 text-sm text-stone-800 focus:outline-none"
              type={source === "mail" ? "text" : "email"}
              autoCapitalize="none"
              spellCheck={false}
              aria-describedby={source === "mail" ? "login-domain" : undefined}
              id="login-email"
              autoComplete="username"
              value={source === "mail" ? account : legacyEmail}
              onChange={e => source === "mail"
                ? setAccount(e.target.value.trim().replace(/@yukino\.bond$/i, ""))
                : setLegacyEmail(e.target.value)}
              placeholder={source === "mail" ? "账号名" : "原主站账号的邮箱"}
              required
            />
            {source === "mail" && <span id="login-domain" className="shrink-0 pr-3 text-sm text-stone-600">@yukino.bond</span>}
            </div>
          </div>

          <div className="space-y-2">
            <label htmlFor="login-password" className="text-sm font-medium text-stone-700">密码</label>
            <input
              className="w-full rounded-2xl border border-white/40 bg-white/30 px-4 py-3 text-sm text-stone-800 placeholder:text-stone-400 backdrop-blur-xl focus:border-white/60 focus:outline-none focus:ring-2 focus:ring-white/30"
              type={showPassword ? "text" : "password"}
              id="login-password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={source === "mail" ? "邮箱账号的密码" : "原主站账号的密码"}
              required
            />
            <button type="button" className="text-xs text-stone-500 underline" aria-pressed={showPassword} onClick={() => setShowPassword(value => !value)}>{showPassword ? "隐藏密码" : "显示密码"}</button>
          </div>

          <div ref={verification} />
          <button
            className={cn(
              "inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-stone-900/80 px-5 py-3 text-sm text-white backdrop-blur-xl transition hover:-translate-y-0.5",
              loading && "opacity-60",
            )}
            disabled={loading || checkingSession}
            type="submit"
          >
            <LogIn className="size-4" />
            {loading ? "登录中..." : "登录"}
          </button>
        </form>

        <p className="mt-6 text-center lg:col-start-2 text-sm text-stone-500">
          还没有账号？{" "}
          <Link className="text-stone-900 underline" to="/register">
            注册一个
          </Link>
        </p>
      </div>
    </div>
  );
}
