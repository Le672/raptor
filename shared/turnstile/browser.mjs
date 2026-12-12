export async function requestHumanProof(mount, action, configUrl, signal) {
  const shortTimeout = () => AbortSignal.any([AbortSignal.timeout(6500), ...(signal ? [signal] : [])]);
  const unavailable = () => new Error('人机验证暂时无法连接，请检查网络后重试。');
  let config;
  try {
    const response = await fetch(configUrl, {cache:'no-store',credentials:'omit',signal:shortTimeout()});
    // A browser asset can propagate before its API. The server remains the enforcement point.
    if (response.status === 404 || response.ok && !response.headers.get('Content-Type')?.includes('application/json')) return undefined;
    if (!response.ok) throw unavailable();
    config = await response.json();
  } catch { throw unavailable(); }
  if (config.action !== action || config.required && !config.enabled) throw unavailable();
  if (!config.enabled) return undefined;
  if (!mount || typeof config.siteKey !== 'string') throw unavailable();
  const api = window;
  if (!api.turnstile?.render) {
    if (!api.__yukinoTurnstileScript) api.__yukinoTurnstileScript = new Promise((resolve,reject) => {
      const script = document.createElement('script');
      script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
      script.async = true;
      const timeout = setTimeout(() => fail(),7000);
      const fail = () => {
        clearTimeout(timeout);
        script.remove();
        reject(unavailable());
      };
      script.onload = () => { clearTimeout(timeout); api.turnstile?.render ? resolve() : fail(); };
      script.onerror = fail;
      document.head.append(script);
    }).catch(error => {delete api.__yukinoTurnstileScript; throw error;});
    await api.__yukinoTurnstileScript;
  }
  if (signal?.aborted) throw unavailable();
  return await new Promise((resolve,reject) => {
    let widget, settled=false;
    const done = (token,err) => {
      if (settled) return;
      settled=true;clearTimeout(timeout);
      signal?.removeEventListener('abort',cancel);
      if (widget !== undefined) try { api.turnstile.remove(widget); } catch { /* no reusable proofs */ }
      if (err) reject(err); else resolve(token);
    };
    const cancel = () => done(undefined,unavailable());
    const timeout = setTimeout(() => {
      console.warn('[turnstile]',action,'widget-timeout');
      done(undefined,new Error('人机验证未能完成，请重新验证后再提交。'));
    },90000);
    signal?.addEventListener('abort',cancel,{once:true});
    try {
      widget = api.turnstile.render(mount,{sitekey:config.siteKey,action,appearance:'always',execution:'execute',size:mount.getBoundingClientRect().width<300?'compact':'flexible',language:'auto','response-field':false,
        callback:token=>done(token), 'error-callback':code=>{
          const safeCode=/^\d{1,8}$/.test(String(code))?String(code):'unknown';
          console.warn('[turnstile]',action,'widget-error',safeCode);
          done(undefined,new Error('人机验证失败，请重新验证后再提交。'));
        }, 'expired-callback':cancel, 'timeout-callback':cancel});
      if (settled) api.turnstile.remove(widget);
      else api.turnstile.execute(widget);
    } catch { cancel(); }
  });
}
