import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { SiteLink as Link } from "@/components/SiteLink";
import { useSiteNavigate as useNavigate } from "@/hooks/useSiteNavigate";
import { Eye, EyeOff, LogIn, Mail, LockKeyhole } from "lucide-react";
import { useAuthStore } from "@/hooks/useAuthStore";
import { api } from "@/lib/api";
import { useDocumentMeta } from "@/hooks/useDocumentMeta";
import { requestHumanProof } from "../../shared/turnstile/browser.mjs";
import { safeAuthReturn, safeLocalAuthReturn } from "@/lib/auth-return";
import "./login.css";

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
  const next = safeLocalAuthReturn(params.get("next"));
  const restoreSession = params.get("interactive") !== "1" && Boolean(returnTo || next);
  const [checkingSession, setCheckingSession] = useState(restoreSession);
  const navigateRef = useRef(navigate);
  navigateRef.current = navigate;
  useEffect(() => {
    // A user-initiated account login must stay on the form even if a session exists.
    // Only an automatic gate can restore an existing session and continue.
    if (!restoreSession) { setCheckingSession(false); return; }
    let active = true;
    setCheckingSession(true);
    // The server validates stored Bearer sessions and migrates their remaining
    // lifetime to the HttpOnly cookie before returning to a content site.
    api.getMe().then(result => {
      if (!active) return;
      setUser(result.user);
      if (returnTo) window.location.replace(returnTo);
      else if (next) navigateRef.current(next, { replace: true });
    }).catch(() => {}).finally(() => { if (active) setCheckingSession(false); });
    return () => { active = false; };
  }, [restoreSession, returnTo, next, setUser, token]);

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
      if (returnTo) { window.location.replace(returnTo); return; }
      navigate(next || (res.user.role === "admin" ? "/admin" : "/"), { replace: true });
    } catch (err: any) {
      setError(err.message || "登录失败");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="portal-login">
      <section className="portal-login__scene" aria-labelledby="portal-login-title">
        <div className="portal-login__intro">
          <div className="portal-login__orbit" aria-hidden="true">
            <span /><span /><span />
          </div>
          <div className="portal-login__welcome">
            <div className="portal-login__brand font-display">
              <img src="/icon-192.png" width={40} height={40} alt="" />
              Yukino.
            </div>
            <h1 id="portal-login-title" className="font-display">欢迎回来</h1>
          </div>
        </div>

        <div className="portal-login__main">
          <form className="portal-login__form" onSubmit={handleSubmit}>
            <fieldset disabled={loading} className="portal-login__methods" aria-label="登录方式">
              {([["mail", "邮箱账号"], ["local", "原主站账号"]] as const).map(([value, label]) => (
                <button key={value} type="button" aria-pressed={source === value}
                  onClick={() => { if (value !== source) { setSource(value); setPassword(""); setShowPassword(false); setError(""); } }}>{label}</button>
              ))}
            </fieldset>

            {error && <div className="portal-login__error" role="alert">{error}</div>}

            <div className="portal-login__field">
              <label htmlFor="login-email">{source === "mail" ? "邮箱账号" : "邮箱"}</label>
              <div className="portal-login__input">
                <Mail size={18} aria-hidden="true" />
                <input
                  type={source === "mail" ? "text" : "email"}
                  inputMode="email"
                  autoCapitalize="none"
                  spellCheck={false}
                  aria-describedby={source === "mail" ? "login-domain" : undefined}
                  id="login-email"
                  autoComplete="username"
                  value={source === "mail" ? account : legacyEmail}
                  onChange={e => source === "mail"
                    ? setAccount(e.target.value.trim().replace(/@yukino\.bond$/i, ""))
                    : setLegacyEmail(e.target.value)}
                  placeholder={source === "mail" ? "账号名" : undefined}
                  required
                />
                {source === "mail" && <span id="login-domain">@yukino.bond</span>}
              </div>
            </div>

            <div className="portal-login__field">
              <label htmlFor="login-password">密码</label>
              <div className="portal-login__input">
                <LockKeyhole size={18} aria-hidden="true" />
                <input type={showPassword ? "text" : "password"} id="login-password"
                  autoComplete="current-password" value={password}
                  onChange={e => setPassword(e.target.value)} required />
                <button type="button" className="portal-login__password-toggle" aria-pressed={showPassword}
                  aria-label={showPassword ? "隐藏密码" : "显示密码"} title={showPassword ? "隐藏密码" : "显示密码"}
                  onClick={() => setShowPassword(value => !value)}>
                  {showPassword ? <EyeOff size={19} aria-hidden="true" /> : <Eye size={19} aria-hidden="true" />}
                </button>
              </div>
            </div>

            <div ref={verification} className="portal-login__verification" />
            <button className="portal-login__submit" disabled={loading || checkingSession} type="submit">
              <LogIn size={18} aria-hidden="true" />
              {checkingSession ? "检查登录状态…" : loading ? "登录中…" : "登录"}
            </button>
            <Link className="portal-login__register" to="/register">注册账号</Link>
          </form>
        </div>
      </section>
    </div>
  );
}
